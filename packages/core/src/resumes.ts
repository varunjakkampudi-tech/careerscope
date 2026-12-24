/**
 * Resume upload lifecycle: quota-checked reservation, encrypted storage, queuing a parse command,
 * and recording the result. Uses `storage.ts` and `file-storage.ts`, `resume-parser.ts` for parsing,
 * and the outbox in `database.ts`. Every query is scoped by `owner_id`.
 */

import { rollback } from './rollback.js';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Database } from './database.js';
import type { Command } from './commands.js';
import { Conflict } from './errors.js';
import {
  maximumResumeBytes,
  resumeUploadMetadataSchema,
  type ResumeObject,
  type ResumeObjectStore,
} from './storage.js';
import { detectFormat } from '@careerscope/resume';
import {
  resumeFieldCorrectionsSchema,
  resumeSkillCorrectionsSchema,
  resumeSkillKey,
  type DerivedResume,
  type ResumeFieldCorrection,
  type ResumeSkillCorrection,
} from '@careerscope/shared';
import { commandSchema } from './commands.js';
import { ParsedContentCipher } from './parsed-content-crypto.js';
import { parsedResumeSchema, parseResumeIsolated, ResumeDocumentError } from './resume-parser.js';
import type { Handler } from './dispatch.js';

/** Result of parsing: parsed text and derived fields, or a rejection. Only `processing_failed` marks the command execution failed. */
const parseOutcomeSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('parsed'), parsed: parsedResumeSchema }).strict(),
  z
    .object({
      status: z.literal('rejected'),
      errorCode: z.enum(['invalid_document', 'processing_failed']),
    })
    .strict(),
]);
export type ResumeParseOutcome = z.infer<typeof parseOutcomeSchema>;

/**
 * Owner-supplied correction text is stored in Postgres text columns, which
 * cannot hold a NUL, and an unpaired surrogate only survives encoding as a
 * replacement character. The shared correction schemas accept both, so they
 * are refused here as a validation error instead of failing (or silently
 * mangling) the write.
 */
const hasUnstorableText = (value: string) =>
  value.includes('\0') ||
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);

const refuseUnstorableText = (values: ReadonlyArray<string | null>) => {
  if (values.some((value) => value !== null && hasUnstorableText(value)))
    throw new z.ZodError([
      { code: 'custom', path: [], message: 'Text contains characters that cannot be stored' },
    ]);
};

const identifier = z.string().uuid();
const keySchema = z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/);
const bucketSchema = z.string().regex(/^[a-z][a-z0-9-]{1,61}[a-z0-9]$/);
const versionSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine((value) => value !== 'null');

/** A `resume_uploads` row. Status moves `uploading`, then `queued`; `cancelling` and `cancelled` end an unfinished upload. */
export type ResumeUploadRecord = z.infer<typeof resumeUploadMetadataSchema> & {
  id: string;
  ownerId: string;
  bucket: string;
  targetRole: string | null;
  versionGroupId: string;
  versionNumber: number;
  objectVersion: string | null;
  commandId: string | null;
  status: 'uploading' | 'queued' | 'cancelling' | 'cancelled';
  createdAt: Date;
  updatedAt: Date;
};

/** Column list that maps `resume_uploads` snake_case columns onto `ResumeUploadRecord` fields. */
const columns = `id, owner_id AS "ownerId", bucket, sha256, bytes,
  content_type AS "contentType", target_role AS "targetRole",
  version_group_id AS "versionGroupId", version_number AS "versionNumber",
  object_version AS "objectVersion", command_id AS "commandId",
  status, created_at AS "createdAt", updated_at AS "updatedAt"`;

/** A quota or capacity limit was hit; a `Conflict`, so the API reports it as a refusal rather than a server fault. */
export class ResumeStorageLimit extends Conflict {}

/**
 * Postgres persistence for uploads and parse results, scoped to the owning user.
 *
 * When a `ParsedContentCipher` is supplied (production wiring supplies one
 * wherever resume storage is configured), parsed text is encrypted at rest in
 * `parsed_text_encrypted` and `parsed.text` is stored empty. Without a cipher
 * the legacy plaintext layout is written, which keeps isolated tests and the
 * dead-letter path working; encrypted rows read without a cipher fail closed
 * instead of returning ciphertext as if it were text. Legacy plaintext rows
 * stay readable either way until a backfill re-encrypts them.
 */
export class ResumeUploadRepository {
  constructor(
    private readonly database: Database,
    private readonly parsedContentCipher?: ParsedContentCipher,
  ) {}

  /** The stored parse outcome for an upload, or null if the worker has not recorded one yet. */
  async result(ownerId: string, uploadId: string): Promise<ResumeParseOutcome | null> {
    const result = await this.database.pool.query<{
      status: string;
      parsed: unknown;
      parsedTextEncrypted: string | null;
      errorCode: string | null;
    }>(
      `SELECT status, parsed, parsed_text_encrypted AS "parsedTextEncrypted",
              error_code AS "errorCode"
       FROM resume_results WHERE owner_id = $1 AND upload_id = $2`,
      [identifier.parse(ownerId), identifier.parse(uploadId)],
    );
    const record = result.rows[0];
    if (!record) return null;
    if (record.status !== 'parsed')
      return parseOutcomeSchema.parse({ status: record.status, errorCode: record.errorCode });
    const parsed = record.parsed as { text?: unknown } | null;
    if (record.parsedTextEncrypted !== null) {
      if (!this.parsedContentCipher)
        throw new Error('Parsed resume text is encrypted but no cipher is configured');
      const text = this.parsedContentCipher.decrypt(ownerId, uploadId, record.parsedTextEncrypted);
      return parseOutcomeSchema.parse({
        status: 'parsed',
        parsed: { ...(parsed as object), text },
      });
    }
    return parseOutcomeSchema.parse({ status: 'parsed', parsed: record.parsed });
  }

  /** The owner's per-field corrections for one parsed resume, in field order. */
  async corrections(ownerId: string, uploadId: string): Promise<ResumeFieldCorrection[]> {
    const result = await this.database.pool.query<{
      field: string;
      decision: string;
      value: string | null;
    }>(
      `SELECT field, decision, value FROM resume_field_corrections
       WHERE owner_id = $1 AND upload_id = $2 ORDER BY field`,
      [identifier.parse(ownerId), identifier.parse(uploadId)],
    );
    return resumeFieldCorrectionsSchema.parse(result.rows);
  }

  /**
   * Replaces the owner's full correction set for one parsed resume in one
   * transaction. Returns null when the upload is not the owner's or has no
   * parsed result to correct, so the API can answer 404 without revealing
   * which. The parsed result itself is never rewritten.
   */
  async saveCorrections(
    ownerId: string,
    uploadId: string,
    input: unknown,
  ): Promise<ResumeFieldCorrection[] | null> {
    identifier.parse(ownerId);
    identifier.parse(uploadId);
    const corrections = resumeFieldCorrectionsSchema.parse(input);
    refuseUnstorableText(corrections.map((correction) => correction.value));
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize correction saves with search creation and recomputation, so a
      // run either snapshots the corrected view or is rescored by the recompute
      // enqueued below (Stage 7.02).
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ownerId]);
      const parsed = await client.query(
        `SELECT 1 FROM resume_results
         WHERE owner_id = $1 AND upload_id = $2 AND status = 'parsed' FOR UPDATE`,
        [ownerId, uploadId],
      );
      if (!parsed.rowCount) {
        await rollback(client);
        return null;
      }
      await client.query(
        'DELETE FROM resume_field_corrections WHERE owner_id = $1 AND upload_id = $2',
        [ownerId, uploadId],
      );
      for (const correction of corrections) {
        await client.query(
          `INSERT INTO resume_field_corrections (owner_id, upload_id, field, decision, value)
           VALUES ($1, $2, $3, $4, $5)`,
          [ownerId, uploadId, correction.field, correction.decision, correction.value],
        );
      }
      await this.enqueueRecomputeIfLatest(client, ownerId, uploadId);
      await client.query('COMMIT');
      return corrections;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /** The owner's per-skill corrections for one parsed resume, in skill order. */
  async skillCorrections(ownerId: string, uploadId: string): Promise<ResumeSkillCorrection[]> {
    const result = await this.database.pool.query<{
      skill: string;
      decision: string;
      replacement: string | null;
    }>(
      `SELECT skill, decision, replacement FROM resume_skill_corrections
       WHERE owner_id = $1 AND upload_id = $2 ORDER BY skill`,
      [identifier.parse(ownerId), identifier.parse(uploadId)],
    );
    return resumeSkillCorrectionsSchema.parse(result.rows);
  }

  /**
   * Replaces the owner's full per-skill correction set for one parsed resume
   * (Stage 7.02). Every corrected skill must be one the parser actually found
   * in this resume, so a correction can never invent or withdraw a skill the
   * resume did not contribute. Returns null when the upload is not the
   * owner's or has no parsed result, like field corrections.
   */
  async saveSkillCorrections(
    ownerId: string,
    uploadId: string,
    input: unknown,
  ): Promise<ResumeSkillCorrection[] | null> {
    identifier.parse(ownerId);
    identifier.parse(uploadId);
    const corrections = resumeSkillCorrectionsSchema.parse(input);
    refuseUnstorableText(
      corrections.flatMap((correction) => [correction.skill, correction.replacement]),
    );
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ownerId]);
      const parsed = await client.query<{ derived: DerivedResume | null }>(
        `SELECT parsed->'derived' AS derived FROM resume_results
         WHERE owner_id = $1 AND upload_id = $2 AND status = 'parsed' FOR UPDATE`,
        [ownerId, uploadId],
      );
      if (!parsed.rowCount) {
        await rollback(client);
        return null;
      }
      const derived = parsed.rows[0]?.derived;
      const parsedSkills = new Set(
        [...(derived?.techStack ?? []), ...(derived?.recentSkills ?? [])].map(resumeSkillKey),
      );
      if (corrections.some((correction) => !parsedSkills.has(resumeSkillKey(correction.skill))))
        throw new Conflict(
          'A skill correction must name a skill parsed from this resume',
          'SKILL_NOT_PARSED',
        );
      await client.query(
        'DELETE FROM resume_skill_corrections WHERE owner_id = $1 AND upload_id = $2',
        [ownerId, uploadId],
      );
      for (const correction of corrections) {
        await client.query(
          `INSERT INTO resume_skill_corrections (owner_id, upload_id, skill, decision, replacement)
           VALUES ($1, $2, $3, $4, $5)`,
          [ownerId, uploadId, correction.skill, correction.decision, correction.replacement],
        );
      }
      await this.enqueueRecomputeIfLatest(client, ownerId, uploadId);
      await client.query('COMMIT');
      return corrections;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * When the resume is the latest parsed one matching reads, enqueue a
   * durable recompute in the caller's transaction so stored matches rescore
   * against the corrected view (after a correction save) or against the
   * next parsed resume, or none (after that resume is deleted). Older
   * resumes shape no snapshot, so they enqueue nothing; with no
   * recomputable searches there is nothing to rescore. Callers deleting
   * the resume must call this before the result row goes, while it is
   * still recognisable as the latest parsed one.
   */
  private async enqueueRecomputeIfLatest(
    client: { query: (text: string, values?: unknown[]) => Promise<{ rowCount: number | null }> },
    ownerId: string,
    uploadId: string,
  ): Promise<void> {
    const isLatest = await client.query(
      `SELECT 1 FROM (SELECT upload_id FROM resume_results
       WHERE owner_id = $1 AND status = 'parsed'
       ORDER BY created_at DESC, upload_id DESC LIMIT 1) AS newest
       WHERE newest.upload_id = $2`,
      [ownerId, uploadId],
    );
    if (!isLatest.rowCount) return;
    const searches = await client.query(
      `SELECT 1 FROM search_runs WHERE owner_id = $1
       AND status IN ('queued', 'running', 'completed', 'partial') LIMIT 1`,
      [ownerId],
    );
    if (!searches.rowCount) return;
    const recompute: Command = {
      id: randomUUID(),
      type: 'search.recompute',
      version: 1,
      aggregateId: uploadId,
      ownerId,
      occurredAt: new Date().toISOString(),
      correlationId: uploadId,
    };
    await client.query('INSERT INTO outbox_events (id, command) VALUES ($1, $2::jsonb)', [
      recompute.id,
      JSON.stringify(recompute),
    ]);
  }

  /** Whether the owning upload has a successful parse settlement, without reading extracted data. */
  async hasParsedResult(ownerId: string, uploadId: string): Promise<boolean> {
    const result = await this.database.pool.query<{ settled: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM resume_results WHERE owner_id = $1 AND upload_id = $2 AND status = 'parsed'
      ) AS settled`,
      [identifier.parse(ownerId), identifier.parse(uploadId)],
    );
    return result.rows[0]?.settled === true;
  }

  /**
   * Records the parse result and finishes the command execution in one transaction. Returns false,
   * changing nothing, if the fence or live lease was lost. Throws `Conflict` if the upload is no longer
   * in `queued` status or the command does not match it.
   */
  async settleParse(input: Command, fence: number, outcome: ResumeParseOutcome): Promise<boolean> {
    const command = commandSchema.parse(input);
    if (command.type !== 'resume.parse') throw new Conflict('Unsupported resume completion type');
    z.number().int().positive().parse(fence);
    const parsed = parseOutcomeSchema.parse(outcome);
    const execution =
      parsed.status === 'rejected' && parsed.errorCode === 'processing_failed'
        ? 'failed'
        : 'completed';
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize parsed-resume changes with match recomputations for this owner.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [command.ownerId]);
      const owned = await client.query(
        `UPDATE command_executions SET status = $4
        WHERE id = $1 AND fence = $2 AND status = 'running' AND lease_until > now()
        AND EXISTS (SELECT 1 FROM outbox_events WHERE id = $1 AND command = $3::jsonb) RETURNING id`,
        [command.id, fence, JSON.stringify(command), execution],
      );
      if (!owned.rowCount) {
        await rollback(client);
        return false;
      }
      // With a cipher, the extracted text leaves the JSONB document entirely:
      // `parsed.text` is stored empty and the envelope column carries it.
      const storedParsed =
        parsed.status === 'parsed' && this.parsedContentCipher
          ? { ...parsed.parsed, text: '' }
          : parsed.status === 'parsed'
            ? parsed.parsed
            : null;
      const parsedTextEncrypted =
        parsed.status === 'parsed' && this.parsedContentCipher
          ? this.parsedContentCipher.encrypt(
              command.ownerId,
              command.aggregateId,
              parsed.parsed.text,
            )
          : null;
      const inserted = await client.query(
        `INSERT INTO resume_results (upload_id, owner_id, command_id, status, parsed, parsed_text_encrypted, error_code)
        SELECT id, owner_id, command_id, $4, $5::jsonb, $6, $7 FROM resume_uploads
        WHERE id = $1 AND owner_id = $2 AND command_id = $3 AND status = 'queued' RETURNING upload_id`,
        [
          command.aggregateId,
          command.ownerId,
          command.id,
          parsed.status,
          storedParsed ? JSON.stringify(storedParsed) : null,
          parsedTextEncrypted,
          parsed.status === 'rejected' ? parsed.errorCode : null,
        ],
      );
      if (!inserted.rowCount) throw new Conflict('Upload is not eligible for parse completion');
      if (parsed.status === 'parsed') {
        const recompute: Command = {
          id: randomUUID(),
          type: 'search.recompute',
          version: 1,
          aggregateId: command.aggregateId,
          ownerId: command.ownerId,
          occurredAt: new Date().toISOString(),
          correlationId: command.aggregateId,
          causationId: command.id,
        };
        await client.query('INSERT INTO outbox_events (id, command) VALUES ($1, $2::jsonb)', [
          recompute.id,
          JSON.stringify(recompute),
        ]);
      }
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /** The upload for this user, or null. Both ids are validated as UUIDs before the query. */
  async get(ownerId: string, id: string): Promise<ResumeUploadRecord | null> {
    const result = await this.database.pool.query<ResumeUploadRecord>(
      `SELECT ${columns} FROM resume_uploads WHERE owner_id = $1 AND id = $2`,
      [identifier.parse(ownerId), identifier.parse(id)],
    );
    return result.rows[0] ?? null;
  }

  /**
   * Creates the upload row, or returns the existing one for the same idempotency `key`. A new upload
   * first checks storage quotas under a global advisory lock and a user row lock: 1000 uploads and
   * 1 GiB overall, 50 uploads and 100 MiB per user. A reused key with different metadata is a `Conflict`.
   */
  async reserve(
    ownerId: string,
    key: string,
    bucket: string,
    input: unknown,
    version: { targetRole?: string | null; versionGroupId?: string | null } = {},
  ): Promise<ResumeUploadRecord> {
    identifier.parse(ownerId);
    keySchema.parse(key);
    bucketSchema.parse(bucket);
    const metadata = resumeUploadMetadataSchema.parse(input);
    const targetRole =
      version.targetRole == null
        ? null
        : z
            .string()
            .trim()
            .min(1)
            .max(80)
            .refine(
              (value) =>
                !hasUnstorableText(value) &&
                !Array.from(value).some((character) => {
                  const code = character.charCodeAt(0);
                  return code <= 0x1f || code === 0x7f;
                }),
            )
            .parse(version.targetRole);
    const requestedGroup =
      version.versionGroupId == null ? null : identifier.parse(version.versionGroupId);
    if (requestedGroup && !targetRole)
      throw new Conflict('A target role is required to add a resume version');
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [ownerId]);
      await client.query('SELECT pg_advisory_xact_lock(734205, 1)');
      const existingKey = await client.query(
        `SELECT ${columns} FROM resume_uploads WHERE owner_id = $1 AND idempotency_key = $2`,
        [ownerId, key],
      );
      const existing = existingKey.rows[0] as ResumeUploadRecord | undefined;
      if (existing) {
        if (
          existing.bucket !== bucket ||
          existing.sha256 !== metadata.sha256 ||
          existing.bytes !== metadata.bytes ||
          existing.contentType !== metadata.contentType ||
          existing.targetRole !== targetRole ||
          (requestedGroup !== null && existing.versionGroupId !== requestedGroup)
        ) {
          throw new Conflict(
            'Upload idempotency key reused with different metadata',
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        await client.query('COMMIT');
        return existing;
      } else {
        const globalUsage = await client.query<{ count: string; bytes: string }>(
          'SELECT count(*) AS count, COALESCE(sum(bytes), 0) AS bytes FROM resume_uploads',
        );
        if (
          Number(globalUsage.rows[0]!.count) >= 1000 ||
          Number(globalUsage.rows[0]!.bytes) + metadata.bytes > 1024 * 1024 * 1024
        ) {
          throw new ResumeStorageLimit('Resume storage limit reached');
        }
        const usage = await client.query<{ count: string; bytes: string }>(
          'SELECT count(*) AS count, COALESCE(sum(bytes), 0) AS bytes FROM resume_uploads WHERE owner_id = $1',
          [ownerId],
        );
        if (
          Number(usage.rows[0]!.count) >= 50 ||
          Number(usage.rows[0]!.bytes) + metadata.bytes > 100 * 1024 * 1024
        ) {
          throw new ResumeStorageLimit('Resume storage limit reached');
        }
      }
      const id = randomUUID();
      let versionGroupId: string = id;
      let versionNumber = 1;
      if (requestedGroup) {
        const group = await client.query<{ targetRole: string; nextVersionNumber: number }>(
          `SELECT target_role AS "targetRole", next_version_number AS "nextVersionNumber"
           FROM resume_version_groups WHERE owner_id = $1 AND id = $2 FOR UPDATE`,
          [ownerId, requestedGroup],
        );
        const pending = await client.query(
          `SELECT 1 FROM resume_uploads upload
           LEFT JOIN resume_results result
             ON result.upload_id = upload.id AND result.owner_id = upload.owner_id
           WHERE upload.owner_id = $1 AND upload.version_group_id = $2
             AND (upload.status IN ('uploading', 'cancelling')
               OR (upload.status = 'queued' AND result.upload_id IS NULL))
           LIMIT 1`,
          [ownerId, requestedGroup],
        );
        const latestParsed = await client.query<{ targetRole: string }>(
          `SELECT upload.target_role AS "targetRole" FROM resume_uploads upload
           JOIN resume_results result
             ON result.upload_id = upload.id AND result.owner_id = upload.owner_id
           WHERE upload.owner_id = $1 AND upload.version_group_id = $2
             AND upload.status = 'queued' AND result.status = 'parsed'
           ORDER BY upload.version_number DESC LIMIT 1 FOR UPDATE OF upload`,
          [ownerId, requestedGroup],
        );
        if (
          !group.rowCount ||
          group.rows[0]!.targetRole.toLowerCase() !== targetRole?.toLowerCase() ||
          !latestParsed.rowCount ||
          latestParsed.rows[0]!.targetRole.toLowerCase() !== targetRole?.toLowerCase() ||
          pending.rowCount
        ) {
          throw new Conflict('Resume version series is unavailable', 'RESUME_VERSION_CONFLICT');
        }
        versionGroupId = requestedGroup;
        versionNumber = group.rows[0]!.nextVersionNumber;
        await client.query(
          `UPDATE resume_version_groups SET next_version_number = next_version_number + 1
           WHERE owner_id = $1 AND id = $2`,
          [ownerId, requestedGroup],
        );
      } else if (targetRole) {
        await client.query(
          `INSERT INTO resume_version_groups (owner_id, id, target_role)
           VALUES ($1, $2, $3)`,
          [ownerId, id, targetRole],
        );
      }
      const inserted = await client.query<ResumeUploadRecord>(
        `INSERT INTO resume_uploads
         (id, owner_id, idempotency_key, bucket, sha256, bytes, content_type, target_role, version_group_id, version_number)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (owner_id, idempotency_key) DO NOTHING RETURNING ${columns}`,
        [
          id,
          ownerId,
          key,
          bucket,
          metadata.sha256,
          metadata.bytes,
          metadata.contentType,
          targetRole,
          versionGroupId,
          versionNumber,
        ],
      );
      let record = inserted.rows[0];
      if (!record) {
        const existing = await client.query<ResumeUploadRecord>(
          `SELECT ${columns} FROM resume_uploads WHERE owner_id = $1 AND idempotency_key = $2`,
          [ownerId, key],
        );
        record = existing.rows[0];
        if (
          !record ||
          record.bucket !== bucket ||
          record.sha256 !== metadata.sha256 ||
          record.bytes !== metadata.bytes ||
          record.contentType !== metadata.contentType ||
          record.targetRole !== targetRole ||
          (requestedGroup !== null && record.versionGroupId !== requestedGroup)
        ) {
          throw new Conflict(
            'Upload idempotency key reused with different metadata',
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
      }
      await client.query('COMMIT');
      return record;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Deletes a processed upload and its result. The row is locked and `removeObject` runs before the
   * deletes in the same transaction, so a failure leaves the database row in place. Throws `Conflict` if no result exists yet.
   *
   * Deleting the latest parsed resume changes what matching reads, so the
   * same transaction enqueues a durable `search.recompute` (when
   * recomputable searches exist) and stored matches rescore against the
   * next parsed resume, or none, instead of staying scored against the
   * deleted one. The owner advisory lock is taken first, matching search
   * creation, profile saves, correction saves, parse settlement and
   * recompute completion, so a concurrent snapshot either commits before
   * the deletion (and is rescored by the enqueued recompute) or reads the
   * post-deletion resume set.
   */
  async deleteSettled(
    ownerId: string,
    id: string,
    removeObject: (record: ResumeUploadRecord) => Promise<void>,
  ): Promise<boolean> {
    identifier.parse(ownerId);
    identifier.parse(id);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ownerId]);
      const locked = await client.query<ResumeUploadRecord>(
        `SELECT ${columns} FROM resume_uploads WHERE owner_id = $1 AND id = $2 FOR UPDATE`,
        [ownerId, id],
      );
      const record = locked.rows[0];
      if (!record) {
        await rollback(client);
        return false;
      }
      // A cancelled upload never produced a result. Its cancellation marker stays in
      // storage so a late upload cannot publish over it, so only the row is removed.
      if (record.status !== 'cancelled') {
        const result = await client.query<{ status: string }>(
          'SELECT status FROM resume_results WHERE owner_id = $1 AND upload_id = $2',
          [ownerId, id],
        );
        if (!result.rowCount) throw new Conflict('Resume processing has not settled');
        // Enqueue before removing the object or the rows: any later failure
        // rolls the command back with the deletion, so no recompute is ever
        // owed for a resume that is still there, and none is lost for one
        // that is gone. A rejected result shaped no matches, and the helper
        // itself stays silent for an older parsed resume.
        if (result.rows[0]?.status === 'parsed')
          await this.enqueueRecomputeIfLatest(client, ownerId, id);
        await removeObject(record);
        await client.query('DELETE FROM resume_results WHERE owner_id = $1 AND upload_id = $2', [
          ownerId,
          id,
        ]);
      }
      // A profile that imported from this resume must not keep pointing at
      // it: clear the source metadata in the same transaction so profile
      // reads never present a deleted resume as the import source. The
      // imported profile values themselves are the candidate's and stay.
      // The profile revision is not bumped: a stale form still carrying the
      // deleted resume id is refused by the profile route's availability
      // check, which is the clearer signal to reload.
      await client.query(
        `UPDATE candidate_profiles
         SET data = jsonb_set(
               jsonb_set(data, '{resumeId}', 'null'::jsonb),
               '{resumeImportFields}', '[]'::jsonb)
         WHERE owner_id = $1 AND data->>'resumeId' = $2`,
        [ownerId, id],
      );
      await client.query('DELETE FROM resume_uploads WHERE owner_id = $1 AND id = $2', [
        ownerId,
        id,
      ]);
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Cancels an upload that has not been queued. The row moves to `cancelling` first, then
   * `cancelObject` records the cancellation in storage, then it becomes `cancelled`. Repeating the
   * call is safe and returns the cancelled record.
   */
  async cancelUpload(
    ownerId: string,
    id: string,
    bucket: string,
    cancelObject: (record: ResumeUploadRecord) => Promise<void>,
  ): Promise<ResumeUploadRecord | null> {
    identifier.parse(ownerId);
    identifier.parse(id);
    bucketSchema.parse(bucket);
    const claimed = await this.database.pool.query<ResumeUploadRecord>(
      `UPDATE resume_uploads SET status = 'cancelling', updated_at = now()
       WHERE owner_id = $1 AND id = $2 AND bucket = $3 AND status IN ('uploading', 'cancelling')
       RETURNING ${columns}`,
      [ownerId, id, bucket],
    );
    const record = claimed.rows[0];
    if (!record) {
      const existing = await this.get(ownerId, id);
      if (!existing || (existing.status === 'cancelled' && existing.bucket === bucket))
        return existing;
      throw new Conflict('Upload cannot be cancelled', 'UPLOAD_NOT_CANCELLABLE');
    }
    await cancelObject(record);
    await this.database.pool.query(
      "UPDATE resume_uploads SET status = 'cancelled', updated_at = now() WHERE owner_id = $1 AND id = $2 AND status = 'cancelling'",
      [ownerId, id],
    );
    return this.get(ownerId, id);
  }

  /**
   * Moves an upload with a stored object to `queued` and inserts its `resume.parse` command into the
   * outbox in the same transaction. Idempotent for the same `objectVersion`; a different version or a cancelled upload is a `Conflict`.
   */
  async queueStoredUpload(
    ownerId: string,
    id: string,
    objectVersion: string,
  ): Promise<ResumeUploadRecord | null> {
    identifier.parse(ownerId);
    identifier.parse(id);
    versionSchema.parse(objectVersion);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await client.query<ResumeUploadRecord>(
        `SELECT ${columns} FROM resume_uploads WHERE owner_id = $1 AND id = $2 FOR UPDATE`,
        [ownerId, id],
      );
      const record = locked.rows[0];
      if (!record) {
        await rollback(client);
        return null;
      }
      if (record.status === 'queued') {
        if (record.objectVersion !== objectVersion)
          throw new Conflict('Upload object version changed', 'UPLOAD_VERSION_CONFLICT');
        await client.query('COMMIT');
        return record;
      }
      if (record.status !== 'uploading') throw new Conflict('Upload cancelled', 'UPLOAD_CANCELLED');
      const command: Command = {
        id: randomUUID(),
        type: 'resume.parse',
        version: 1,
        aggregateId: id,
        ownerId,
        occurredAt: new Date().toISOString(),
        correlationId: id,
      };
      await client.query('INSERT INTO outbox_events (id, command) VALUES ($1, $2::jsonb)', [
        command.id,
        JSON.stringify(command),
      ]);
      const updated = await client.query<ResumeUploadRecord>(
        `UPDATE resume_uploads SET status = 'queued', object_version = $3, command_id = $4, updated_at = now()
         WHERE owner_id = $1 AND id = $2 RETURNING ${columns}`,
        [ownerId, id, objectVersion, command.id],
      );
      await client.query('COMMIT');
      return updated.rows[0]!;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }
}

/** The subset of `ResumeObjectStore` the coordinator needs. */
export type UploadStorage = Pick<
  ResumeObjectStore,
  'bucket' | 'initialize' | 'put' | 'get' | 'recoverVersion'
>;

/** The file failed basic validation (size or container signature) before anything was stored. */
export class InvalidResumeUpload extends Error {}

/** Orchestrates a resume upload across the database and the object store. */
export class ResumeUploadCoordinator {
  private initialization: Promise<void> | undefined;

  constructor(
    private readonly uploads: ResumeUploadRepository,
    private readonly storage: UploadStorage,
  ) {}

  private async initialize(signal: AbortSignal) {
    this.initialization ??= this.storage.initialize(AbortSignal.timeout(15000)).catch((error) => {
      this.initialization = undefined;
      throw error;
    });
    await this.initialization;
    signal.throwIfAborted();
  }

  private object(record: ResumeUploadRecord): ResumeObject {
    if (record.bucket !== this.storage.bucket)
      throw new Conflict('Upload storage configuration changed');
    return {
      ownerId: record.ownerId,
      resumeId: record.id,
      sha256: record.sha256,
      bytes: record.bytes,
      contentType: record.contentType,
    };
  }

  /**
   * Validates the bytes (size, PDF or DOCX signature), reserves the upload, stores the encrypted
   * object, verifies it reads back, and queues parsing. Safe to retry with the same `key`: an object
   * already stored is reused through `recoverVersion`. The whole call has a 45 second deadline.
   */
  async upload(
    ownerId: string,
    key: string,
    body: Uint8Array,
    signal?: AbortSignal,
    versionMetadata?: { targetRole?: string | null; versionGroupId?: string | null },
  ) {
    const deadline = AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);
    deadline.throwIfAborted();
    identifier.parse(ownerId);
    keySchema.parse(key);
    if (body.byteLength === 0 || body.byteLength > maximumResumeBytes) {
      throw new InvalidResumeUpload('Resume must contain between 1 byte and 5 MiB');
    }
    const data = Buffer.from(body);
    const format = detectFormat(data);
    if (!format)
      throw new InvalidResumeUpload('Resume must have a PDF or DOCX container signature');
    const metadata = resumeUploadMetadataSchema.parse({
      sha256: createHash('sha256').update(data).digest('hex'),
      bytes: data.length,
      contentType:
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const record = await this.uploads.reserve(
      ownerId,
      key,
      this.storage.bucket,
      metadata,
      versionMetadata,
    );
    if (record.status === 'queued') return record;
    if (record.status !== 'uploading') throw new Conflict('Upload cancelled', 'UPLOAD_CANCELLED');
    const object = this.object(record);
    await this.initialize(deadline);
    let version = await this.storage.recoverVersion(object, deadline);
    if (!version) {
      try {
        version = await this.storage.put(object, data, deadline);
      } catch (error) {
        deadline.throwIfAborted();
        version = await this.storage.recoverVersion(object, deadline);
        if (!version) throw error;
      }
    }
    await this.storage.get(object, version, deadline);
    deadline.throwIfAborted();
    return this.uploads.queueStoredUpload(ownerId, record.id, version);
  }

  /** Finishes an upload stuck in `uploading` whose object was stored, for example after a crash before it was queued. */
  async reconcile(ownerId: string, id: string, signal?: AbortSignal) {
    const deadline = AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);
    deadline.throwIfAborted();
    const record = await this.uploads.get(ownerId, id);
    if (!record || record.status !== 'uploading') return record;
    const object = this.object(record);
    await this.initialize(deadline);
    const version = await this.storage.recoverVersion(object, deadline);
    deadline.throwIfAborted();
    return version ? this.uploads.queueStoredUpload(ownerId, id, version) : record;
  }
}

/**
 * Queue handler for `resume.parse`. It checks the command against the durable command and the stored
 * upload, reads and parses the object in the isolated parser, and settles the result under the fence.
 * A document the parser rejects is recorded as `invalid_document`; other errors propagate so the command retries.
 */
export function resumeParseHandler(
  database: Database,
  storage: Pick<ResumeObjectStore, 'bucket' | 'get'>,
  parse: typeof parseResumeIsolated = parseResumeIsolated,
  parsedContentCipher?: ParsedContentCipher,
): Handler {
  const uploads = new ResumeUploadRepository(database, parsedContentCipher);
  return async (command, fence, signal) => {
    signal.throwIfAborted();
    if (command.type !== 'resume.parse') throw new Conflict('Unsupported resume command');
    if (!isDeepStrictEqual(command, await database.command(command.id))) {
      throw new Conflict('Resume command does not match durable command');
    }
    const record = await uploads.get(command.ownerId, command.aggregateId);
    if (
      !record ||
      record.commandId !== command.id ||
      !record.objectVersion ||
      record.bucket !== storage.bucket
    ) {
      throw new Conflict('Resume command does not match stored upload');
    }
    const data = await storage.get(
      {
        ownerId: record.ownerId,
        resumeId: record.id,
        sha256: record.sha256,
        bytes: record.bytes,
        contentType: record.contentType,
      },
      record.objectVersion,
      signal,
    );
    let outcome: ResumeParseOutcome;
    try {
      const parsed = await parse(data, record.createdAt.getTime(), signal);
      if ((parsed.format === 'pdf') !== (record.contentType === 'application/pdf'))
        throw new ResumeDocumentError();
      outcome = { status: 'parsed', parsed };
    } catch (error) {
      if (!(error instanceof ResumeDocumentError)) throw error;
      outcome = { status: 'rejected', errorCode: 'invalid_document' };
    }
    signal.throwIfAborted();
    return uploads.settleParse(command, fence, outcome);
  };
}

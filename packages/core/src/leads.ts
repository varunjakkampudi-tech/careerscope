/**
 * Saved leads: the user's pipeline over jobs found by searches. Handles save, revision-guarded
 * updates with history, application evidence, tags and liveness checks. Jobs come from `jobs.ts`
 * data in `search_jobs`; every query is scoped by `owner_id`.
 */

import { rollback } from './rollback.js';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database } from './database.js';
import { collectedJobReadSchema, type CollectedJob } from './jobs.js';
import { canonicalCompany, canonicalLocation, canonicalTitle } from '@careerscope/shared';
import { Conflict } from './errors.js';

/** Pipeline statuses a user can set; `applied` and later statuses require candidate-reported application evidence. */
export const leadStatusSchema = z.enum([
  'saved',
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'withdrawn',
  'archived',
]);
/**
 * Write-path text guards, as in `interviews.ts`: single-line fields refuse
 * control characters and multi-line fields keep tab/newline only. Postgres
 * text and jsonb cannot store a NUL at all, so without these a control
 * character in a candidate-typed field reached the database and failed as a
 * 500 instead of a validation 400. Read schemas stay permissive so a legacy
 * stored row can never make a lead unreadable.
 */
const noControlCharacters = (value: string) => !/\p{Cc}/u.test(value);
const noStrayControlCharacters = (value: string) => !/\p{Cc}/u.test(value.replace(/[\t\n\r]/g, ''));

// This is a candidate-reported claim, not an employer/ATS acknowledgement.
// Free-text method/source labels preserve what the candidate actually enters
// without asserting a provider capability or a verified submission event.
const applicationEvidenceFields = z
  .object({
    method: z.string().trim().min(1).max(120),
    appliedAt: z.string().datetime({ offset: true }),
    confirmation: z.enum(['unknown', 'received', 'not_received']),
    source: z.string().trim().max(160),
    confidence: z.enum(['unknown', 'low', 'medium', 'high']),
  })
  .strict();
const notFutureApplication = (value: { appliedAt: string }) =>
  new Date(value.appliedAt).getTime() <= Date.now();
export const applicationEvidenceSchema = applicationEvidenceFields.refine(notFutureApplication, {
  path: ['appliedAt'],
  message: 'Application time cannot be in the future',
});
const writeApplicationEvidenceSchema = applicationEvidenceFields
  .extend({
    method: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine(noControlCharacters, 'Text must not contain control characters'),
    source: z
      .string()
      .trim()
      .max(160)
      .refine(noControlCharacters, 'Text must not contain control characters'),
  })
  .refine(notFutureApplication, {
    path: ['appliedAt'],
    message: 'Application time cannot be in the future',
  });
export type ApplicationEvidence = z.infer<typeof applicationEvidenceSchema>;
/** Record that an employer acknowledged an application; stored separately from the candidate's own claim. */
export const employerApplicationAcknowledgementSchema = z
  .object({
    receivedAt: z.string().datetime({ offset: true }),
    source: z.string().trim().min(1).max(160),
    reference: z.string().max(240).nullable(),
  })
  .strict();
export type EmployerApplicationAcknowledgement = z.infer<
  typeof employerApplicationAcknowledgementSchema
>;
/**
 * Candidate-reported withdrawal (9.07): why the candidate says they withdrew.
 * CareerScope records it only — it never notifies the employer or withdraws
 * anything externally, consistent with no auto-apply.
 */
export const withdrawalReasonSchema = z.enum([
  'accepted_other_offer',
  'role_not_fit',
  'compensation',
  'location_or_remote',
  'process_too_slow',
  'no_longer_interested',
  'other',
]);
export const withdrawalSchema = z
  .object({
    reason: withdrawalReasonSchema,
    note: z.string().trim().max(500),
  })
  .strict();
const writeWithdrawalSchema = withdrawalSchema.extend({
  note: z
    .string()
    .trim()
    .max(500)
    .refine(noStrayControlCharacters, 'Text must not contain control characters'),
});
export type Withdrawal = z.infer<typeof withdrawalSchema>;
/**
 * Write-path body for 9.09: the candidate records an acknowledgement they
 * received (for example an employer confirmation email). CareerScope does
 * not ingest employer/ATS acknowledgements and never verifies the claim
 * with the employer; the record stays separate from the candidate's own
 * application evidence. A future `receivedAt` is refused on write only —
 * the read schema above stays permissive so an existing stored row can
 * never make a lead unreadable.
 */
export const recordEmployerAcknowledgementSchema = employerApplicationAcknowledgementSchema
  .extend({
    source: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .refine(noControlCharacters, 'Text must not contain control characters'),
    // Trimmed like the source, with a blank reference meaning none: the
    // idempotent-repeat check compares the stored reference exactly, so
    // " REF-1 " must not insert a second row for the same acknowledgement.
    reference: z
      .string()
      .max(240)
      .refine(noControlCharacters, 'Text must not contain control characters')
      .transform((value) => value.trim() || null)
      .nullable(),
  })
  .refine((value) => new Date(value.receivedAt).getTime() <= Date.now(), {
    path: ['receivedAt'],
    message: 'Acknowledgement time cannot be in the future',
  });
/** Body for saving a lead: the id of a job from a completed or partial run. */
export const saveLeadSchema = z.object({ jobId: z.string().uuid() }).strict();
/**
 * Manual save-from-URL clipper (Batch 128, competitor gap): the candidate
 * pastes a posting link they found themselves and types the title/company.
 * Saving does not fetch, scrape or verify that page, so nothing here
 * is presented as provider data; the URL must be HTTPS without credentials.
 */
export const manualLeadSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .refine(noControlCharacters, 'Text must not contain control characters'),
    company: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .refine(noControlCharacters, 'Text must not contain control characters'),
    location: z
      .string()
      .trim()
      .max(500)
      .refine(noControlCharacters, 'Text must not contain control characters')
      .default(''),
    url: z
      .string()
      .trim()
      .url()
      .max(4096)
      .refine((value) => {
        // The refinement also runs for values the base URL check already
        // refused (a scheme-less "jobs.example.test/roles/1" paste is the
        // common case), so parsing must fail as a validation issue, never
        // throw out of safeParse as a server fault. Whitespace and
        // backslashes are refused too: the URL parser percent-encodes a
        // literal space and treats a backslash as a path separator, so the
        // stored text would not be the URL that actually opens (the same
        // rule profile links already enforce).
        if (/[\s\\]/.test(value)) return false;
        try {
          const url = new URL(value);
          return (
            url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
          );
        } catch {
          return false;
        }
      }, 'Job links must use HTTPS without credentials'),
    description: z
      .string()
      .trim()
      .max(10000)
      .refine(noStrayControlCharacters, 'Text must not contain control characters')
      .default(''),
  })
  .strict();
export type ManualLeadInput = z.infer<typeof manualLeadSchema>;
/** Stable idempotency key for a manual save: same role/company/link saves once. */
export function manualLeadFingerprint(input: ManualLeadInput): string {
  const url = new URL(input.url);
  url.hash = '';
  // No blanket lowercasing: canonical title/company are already lowercased
  // and URL parsing normalises scheme/host case, but a path or query can
  // be case-sensitive (short links, requisition ids), so lowercasing the
  // whole key collapsed two different postings into one saved lead and
  // silently returned the first on the second save.
  const key = [canonicalTitle(input.title), canonicalCompany(input.company), url.toString()].join(
    '|',
  );
  return `manual:${createHash('sha256').update(key).digest('hex')}`;
}
/** Builds the stored job snapshot for a manual save; match stays null (not scored). */
export function manualLeadJob(input: ManualLeadInput) {
  return collectedJobReadSchema.parse({
    fingerprint: manualLeadFingerprint(input),
    title: input.title,
    company: input.company,
    location: input.location,
    description: input.description,
    source: 'manual',
    sourceUrl: input.url,
    applyUrl: input.url,
    postedAt: null,
    match: null,
  });
}
/** Up to 12 unique (case-insensitive) tags of at most 32 characters, with no commas or control characters. */
export const leadTagsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .refine((tag) => Array.from(tag).length <= 32, 'Tags must contain at most 32 characters')
      .refine((tag) => !tag.includes(','), 'Tags cannot contain commas')
      .refine((tag) => !/\p{Cc}/u.test(tag), 'Tags cannot contain control characters'),
  )
  .max(12)
  .superRefine((tags, context) => {
    const seen = new Set<string>();
    tags.forEach((tag, index) => {
      const key = tag.toLowerCase();
      if (seen.has(key))
        context.addIssue({ code: 'custom', path: [index], message: 'Tags must be unique' });
      seen.add(key);
    });
  });
/** Full replacement of a lead's editable fields, guarded by the `revision` the client last saw. */
export const updateLeadSchema = z
  .object({
    revision: z.number().int().min(1).max(2_147_483_646),
    notes: z
      .string()
      .max(10000)
      .refine(noStrayControlCharacters, 'Text must not contain control characters'),
    status: leadStatusSchema,
    applicationEvidence: writeApplicationEvidenceSchema.nullable().optional(),
    withdrawal: writeWithdrawalSchema.nullable().optional(),
    tags: leadTagsSchema.optional(),
  })
  .strict();
/**
 * Lead list query (9.02): one status page, optionally narrowed by `q` - a
 * bounded, trimmed substring matched case-insensitively against the owner's
 * notes, the posting title/company and tags. An empty `q` is no filter.
 */
export const leadListSchema = z
  .object({
    status: leadStatusSchema.default('saved'),
    before: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(25),
    // A control character (for example a NUL from %00) cannot be a text
    // parameter at all: it reached Postgres and failed as a 500 instead
    // of a validation 400, as on the write paths above.
    q: z
      .string()
      .trim()
      .max(120)
      .refine(noControlCharacters, 'Text must not contain control characters')
      .optional(),
  })
  .strict();
/** Bulk archive body (9.02): 1-50 unique lead ids; only saved leads archive. */
export const bulkArchiveLeadsSchema = z
  .object({
    ids: z
      .array(z.string().uuid())
      .min(1)
      .max(50)
      .refine((ids) => new Set(ids).size === ids.length, 'Lead ids must be unique'),
  })
  .strict();
/** Statuses that count as applications for the export. */
const applicationExportStatuses: readonly LeadRecord['status'][] = [
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'withdrawn',
];
const historySchema = z
  .object({
    before: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
  })
  .strict();

/** Result of checking whether a job's apply link still responds. */
export const livenessStatusSchema = z.enum(['unknown', 'live', 'stale']);

/** A saved lead as returned to callers, after `hydrate` has re-validated it. */
export type LeadRecord = {
  id: string;
  data: CollectedJob;
  notes: string;
  status: z.infer<typeof leadStatusSchema>;
  applicationEvidence: ApplicationEvidence | null;
  /** Candidate-reported withdrawal reason; only set while status is `withdrawn`. */
  withdrawal: Withdrawal | null;
  employerAcknowledgement: EmployerApplicationAcknowledgement | null;
  tags: string[];
  /** Owner-defined custom stage (9.05); null when unassigned. */
  customStageId: string | null;
  customStageName: string | null;
  // A checked fact, distinct from `status` (the user's own pipeline stage) and
  // from createdAt/updatedAt (age). 'unknown' until an HTTP check has run; only
  // 'live' or 'stale' after an unambiguous result.
  livenessStatus: z.infer<typeof livenessStatusSchema>;
  livenessCheckedAt: Date | null;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  /** When the pipeline status last changed (9.10); note edits do not move it. */
  statusChangedAt: Date;
};
/** One revision of a lead: what changed and the status before and after. Notes content is not copied into history. */
export type LeadHistoryRecord = {
  revision: number;
  previousStatus: LeadRecord['status'] | null;
  status: LeadRecord['status'];
  notesChanged: boolean;
  applicationEvidenceChanged: boolean;
  applicationEvidence: LeadRecord['applicationEvidence'];
  withdrawalChanged: boolean;
  withdrawal: Withdrawal | null;
  /** Set only on a revision the candidate approved from pasted text (12.16). */
  statusSource: 'candidate-approved-from-pasted-text' | null;
  tagsChanged: boolean;
  tags: string[];
  createdAt: Date;
};
/** The lead was changed by someone else since the caller read it; the API maps it to a 409 so the client can reload. */
export class LeadRevisionConflict extends Conflict {
  constructor(message: string) {
    super(message, 'LEAD_REVISION_CONFLICT');
  }
}
/**
 * An acknowledgement was offered for a lead that is not in an application
 * status (saved/archived): there is no application for an employer to have
 * acknowledged. The API maps it to a 409; record the application first.
 */
export class AcknowledgementStatusConflict extends Conflict {
  constructor(message: string) {
    super(message, 'ACKNOWLEDGEMENT_REQUIRES_APPLICATION');
  }
}
/** Column list that maps `saved_leads` to `LeadRecord`, including the latest employer acknowledgement as a subselect. */
const columns =
  'id, data, notes, tags, status, custom_stage_id AS "customStageId", (SELECT name FROM application_stages stage WHERE stage.id = saved_leads.custom_stage_id AND stage.owner_id = saved_leads.owner_id) AS "customStageName", application_evidence AS "applicationEvidence", withdrawal, revision, created_at AS "createdAt", updated_at AS "updatedAt", status_changed_at AS "statusChangedAt",' +
  ' liveness_status AS "livenessStatus", liveness_checked_at AS "livenessCheckedAt",' +
  ` (SELECT jsonb_build_object('receivedAt', ack.received_at, 'source', ack.source, 'reference', ack.reference)
     FROM employer_application_acknowledgements ack
     WHERE ack.owner_id = saved_leads.owner_id AND ack.lead_id = saved_leads.id
     ORDER BY ack.received_at DESC, ack.id DESC LIMIT 1) AS "employerAcknowledgement"`;
/** Same as `columns`, with a table alias for queries that join other tables. */
const qualifiedColumns = (alias: string) =>
  `${alias}.id, ${alias}.data, ${alias}.notes, ${alias}.tags, ${alias}.status, ${alias}.custom_stage_id AS "customStageId", (SELECT name FROM application_stages stage WHERE stage.id = ${alias}.custom_stage_id AND stage.owner_id = ${alias}.owner_id) AS "customStageName", ${alias}.application_evidence AS "applicationEvidence", ${alias}.withdrawal, ${alias}.revision,` +
  ` ${alias}.created_at AS "createdAt", ${alias}.updated_at AS "updatedAt", ${alias}.status_changed_at AS "statusChangedAt",` +
  ` ${alias}.liveness_status AS "livenessStatus", ${alias}.liveness_checked_at AS "livenessCheckedAt",` +
  ` (SELECT jsonb_build_object('receivedAt', ack.received_at, 'source', ack.source, 'reference', ack.reference)
     FROM employer_application_acknowledgements ack
     WHERE ack.owner_id = ${alias}.owner_id AND ack.lead_id = ${alias}.id
     ORDER BY ack.received_at DESC, ack.id DESC LIMIT 1) AS "employerAcknowledgement"`;

/**
 * Re-validates a row on every read instead of trusting the stored JSON. `save()` validates on
 * write, but that is a write-path invariant: a direct write, migration or backfill touching
 * `saved_leads.data` would otherwise reach every caller of get, list, save and update unfiltered.
 * `strip()` drops unknown keys, so only the current schema's fields leave this module.
 */
function hydrate(row: LeadRecord): LeadRecord {
  return {
    ...row,
    data: collectedJobReadSchema.parse(row.data),
    tags: leadTagsSchema.parse(row.tags),
    applicationEvidence:
      row.applicationEvidence === null
        ? null
        : applicationEvidenceSchema.parse(row.applicationEvidence),
    withdrawal: row.withdrawal === null ? null : withdrawalSchema.parse(row.withdrawal),
    employerAcknowledgement:
      row.employerAcknowledgement === null
        ? null
        : employerApplicationAcknowledgementSchema.parse(row.employerAcknowledgement),
  };
}

/** Field-by-field equality, so an unchanged resubmission is detected and creates no new revision. */
function sameApplicationEvidence(
  left: ApplicationEvidence | null,
  right: ApplicationEvidence | null,
): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.method === right.method &&
    left.appliedAt === right.appliedAt &&
    left.confirmation === right.confirmation &&
    left.source === right.source &&
    left.confidence === right.confidence
  );
}

function sameWithdrawal(left: Withdrawal | null, right: Withdrawal | null): boolean {
  if (left === null || right === null) return left === right;
  return left.reason === right.reason && left.note === right.note;
}

/** Postgres access for saved leads. All methods take `ownerId` and never return another user's rows. */
export class LeadRepository {
  constructor(private readonly database: Database) {}

  /** Resolves the user's saved lead (matched by fingerprint) for a job from a search run, newest run first. */
  async getByJob(ownerId: string, jobId: string): Promise<LeadRecord | null> {
    const result = await this.database.pool.query<LeadRecord>(
      `SELECT ${qualifiedColumns('lead')}
       FROM saved_leads lead
       JOIN search_jobs job ON job.owner_id = lead.owner_id
         AND job.data->>'fingerprint' = lead.fingerprint
       JOIN search_runs run ON run.id = job.run_id AND run.owner_id = job.owner_id
       WHERE lead.owner_id = $1 AND job.id = $2
       ORDER BY run.created_at DESC, lead.created_at DESC
       LIMIT 1`,
      [ownerId, jobId],
    );
    return result.rows[0] ? hydrate(result.rows[0]) : null;
  }

  /** One lead by id, or null. */
  async get(ownerId: string, id: string): Promise<LeadRecord | null> {
    const result = await this.database.pool.query<LeadRecord>(
      `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND id = $2`,
      [ownerId, id],
    );
    return result.rows[0] ? hydrate(result.rows[0]) : null;
  }

  /**
   * One page of leads in a status, newest first, with a keyset cursor
   * (`before`) rather than an offset. `q` (9.02) narrows the same
   * owner/status scope by a case-insensitive substring over notes, title,
   * company and tags; LIKE wildcards in `q` are escaped, never patterns.
   */
  async list(ownerId: string, input: unknown) {
    const { status, before, limit, q } = leadListSchema.parse(input);
    const pattern = q ? `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%` : null;
    const result = await this.database.pool.query<LeadRecord>(
      `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND status = $2
       AND ($3::uuid IS NULL OR (created_at, id) <
         (SELECT created_at, id FROM saved_leads WHERE owner_id = $1 AND id = $3))
       AND ($5::text IS NULL OR notes ILIKE $5 ESCAPE '\\'
         OR data->>'title' ILIKE $5 ESCAPE '\\'
         OR data->>'company' ILIKE $5 ESCAPE '\\'
         OR EXISTS (SELECT 1 FROM unnest(tags) AS tag WHERE tag ILIKE $5 ESCAPE '\\'))
       ORDER BY created_at DESC, id DESC LIMIT $4`,
      [ownerId, status, before ?? null, limit + 1, pattern],
    );
    const items = result.rows.slice(0, limit).map(hydrate);
    return { items, nextCursor: result.rows.length > limit ? items.at(-1)!.id : null };
  }

  /**
   * Owner leads for CSV export (9.08), most recently updated first.
   * `applications` keeps the original application-status scope; `all`
   * additionally includes saved and archived leads so the candidate can
   * take their whole pipeline with them. Owner scope never changes.
   */
  async listLeadsForExport(
    ownerId: string,
    scope: 'applications' | 'all' = 'applications',
  ): Promise<LeadRecord[]> {
    const statuses = scope === 'all' ? [...leadStatusSchema.options] : applicationExportStatuses;
    const result = await this.database.pool.query<LeadRecord>(
      `SELECT ${columns} FROM saved_leads
       WHERE owner_id = $1 AND status = ANY($2::text[])
       ORDER BY updated_at DESC, id DESC`,
      [ownerId, statuses],
    );
    return result.rows.map(hydrate);
  }

  /** Page of a lead's history (25 per page, newest first), or null if the lead is not the user's. */
  async history(ownerId: string, id: string, input: unknown) {
    const { before } = historySchema.parse(input);
    if (!(await this.get(ownerId, id))) return null;
    const result = await this.database.pool.query<LeadHistoryRecord>(
      `SELECT revision, previous_status AS "previousStatus", status,
       notes_changed = 1 AS "notesChanged", application_evidence_changed AS "applicationEvidenceChanged",
       application_evidence AS "applicationEvidence", withdrawal_changed AS "withdrawalChanged",
       withdrawal, status_source AS "statusSource", tags_changed AS "tagsChanged", tags,
       created_at AS "createdAt"
       FROM lead_history WHERE owner_id = $1 AND lead_id = $2
       AND ($3::integer IS NULL OR revision < $3) ORDER BY revision DESC LIMIT 26`,
      [ownerId, id, before ?? null],
    );
    const items = result.rows.slice(0, 25).map((item) => ({
      ...item,
      tags: leadTagsSchema.parse(item.tags),
      applicationEvidence:
        item.applicationEvidence === null
          ? null
          : applicationEvidenceSchema.parse(item.applicationEvidence),
      withdrawal: item.withdrawal === null ? null : withdrawalSchema.parse(item.withdrawal),
    }));
    return { items, nextCursor: result.rows.length > 25 ? items.at(-1)!.revision : null };
  }

  /** Saves a job from a completed or partial run as a lead. Idempotent per fingerprint: saving the same job again returns the existing lead. */
  async save(ownerId: string, input: unknown): Promise<LeadRecord | null> {
    const { jobId } = saveLeadSchema.parse(input);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize lead creation with resume recomputation for this owner. This makes the source
      // snapshot read below happen either wholly before or wholly after a recompute transaction.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ownerId]);
      const source = await client.query<{ data: unknown }>(
        `SELECT jsonb_set(job.data, '{match}', COALESCE(latest_job.data->'match', 'null'::jsonb), true) AS data
         FROM search_jobs job JOIN search_runs run ON run.id = job.run_id
           AND run.owner_id = job.owner_id
         JOIN LATERAL (
           SELECT candidate_job.data FROM search_jobs candidate_job
           JOIN search_runs candidate_run ON candidate_run.id = candidate_job.run_id
             AND candidate_run.owner_id = candidate_job.owner_id
           WHERE candidate_job.owner_id = $1 AND candidate_job.fingerprint = job.fingerprint
             AND candidate_run.status IN ('completed', 'partial')
           ORDER BY candidate_run.created_at DESC, candidate_run.id DESC LIMIT 1
         ) latest_job ON true
         WHERE job.owner_id = $1 AND job.id = $2 AND run.status IN ('completed', 'partial')`,
        [ownerId, jobId],
      );
      if (!source.rows[0]) {
        await rollback(client);
        return null;
      }
      const data = collectedJobReadSchema.parse(source.rows[0].data);
      const inserted = await client.query<LeadRecord>(
        `INSERT INTO saved_leads (id, owner_id, fingerprint, data) VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (owner_id, fingerprint) DO NOTHING RETURNING ${columns}`,
        [randomUUID(), ownerId, data.fingerprint, JSON.stringify(data)],
      );
      let lead = inserted.rows[0];
      if (lead) {
        await client.query(
          `INSERT INTO lead_history (id, owner_id, lead_id, revision, status, notes_changed,
           previous_status, application_evidence_changed, application_evidence, withdrawal_changed,
           withdrawal, tags_changed, tags)
           VALUES ($1, $2, $3, 1, 'saved', 0, NULL, false, NULL, false, NULL, false, ARRAY[]::text[])`,
          [randomUUID(), ownerId, lead.id],
        );
      } else {
        lead = (
          await client.query<LeadRecord>(
            `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND fingerprint = $2`,
            [ownerId, data.fingerprint],
          )
        ).rows[0];
      }
      await client.query('COMMIT');
      return lead ? hydrate(lead) : null;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Saves a candidate-entered posting (Batch 128 clipper). Idempotent per
   * manual fingerprint; saving fetches no page and invents no match score.
   */
  async saveManual(ownerId: string, input: unknown): Promise<LeadRecord> {
    const data = manualLeadJob(manualLeadSchema.parse(input));
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ownerId]);
      const inserted = await client.query<LeadRecord>(
        `INSERT INTO saved_leads (id, owner_id, fingerprint, data) VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (owner_id, fingerprint) DO NOTHING RETURNING ${columns}`,
        [randomUUID(), ownerId, data.fingerprint, JSON.stringify(data)],
      );
      let lead = inserted.rows[0];
      if (lead) {
        await client.query(
          `INSERT INTO lead_history (id, owner_id, lead_id, revision, status, notes_changed,
           previous_status, application_evidence_changed, application_evidence, withdrawal_changed,
           withdrawal, tags_changed, tags)
           VALUES ($1, $2, $3, 1, 'saved', 0, NULL, false, NULL, false, NULL, false, ARRAY[]::text[])`,
          [randomUUID(), ownerId, lead.id],
        );
      } else {
        lead = (
          await client.query<LeadRecord>(
            `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND fingerprint = $2`,
            [ownerId, data.fingerprint],
          )
        ).rows[0];
      }
      await client.query('COMMIT');
      return hydrate(lead!);
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Applies a revision-guarded edit under a row lock and appends a history row. Throws
   * `LeadRevisionConflict` if the revision is stale. An unchanged submission returns the current lead
   * without a new revision. Application evidence cannot be removed once recorded.
   */
  async update(ownerId: string, id: string, input: unknown): Promise<LeadRecord | null> {
    const changes = updateLeadSchema.parse(input);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const current = (
        await client.query<LeadRecord>(
          `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND id = $2 FOR UPDATE`,
          [ownerId, id],
        )
      ).rows[0];
      if (!current) {
        await rollback(client);
        return null;
      }
      if (current.revision !== changes.revision)
        throw new LeadRevisionConflict('Lead revision changed');
      if (changes.tags !== undefined && !['saved', 'archived'].includes(current.status)) {
        throw new z.ZodError([
          {
            code: 'custom',
            path: ['tags'],
            message: 'Tags can only be edited while a lead is saved or archived',
          },
        ]);
      }
      const applicationEvidence =
        changes.applicationEvidence === undefined
          ? current.applicationEvidence
          : changes.applicationEvidence;
      const tags = changes.tags ?? current.tags;
      // Withdrawal (9.07): a reason is required to enter `withdrawn`, kept
      // while withdrawn (editable), and cleared on leaving it. A reason
      // offered with any other status is refused rather than silently kept,
      // so the record never claims a withdrawal that is not the status.
      if (changes.status !== 'withdrawn' && changes.withdrawal) {
        throw new z.ZodError([
          {
            code: 'custom',
            path: ['withdrawal'],
            message: 'A withdrawal reason requires the withdrawn status',
          },
        ]);
      }
      if (changes.status === 'withdrawn' && changes.withdrawal === null) {
        throw new z.ZodError([
          {
            code: 'custom',
            path: ['withdrawal'],
            message: 'A withdrawal reason cannot be removed while withdrawn',
          },
        ]);
      }
      const withdrawal: Withdrawal | null =
        changes.status !== 'withdrawn' ? null : (changes.withdrawal ?? current.withdrawal);
      if (changes.status === 'withdrawn' && current.status !== 'withdrawn' && !withdrawal) {
        throw new z.ZodError([
          {
            code: 'custom',
            path: ['withdrawal'],
            message: 'A candidate-reported withdrawal reason is required for this status',
          },
        ]);
      }
      if (current.applicationEvidence && changes.applicationEvidence === null) {
        throw new z.ZodError([
          {
            code: 'custom',
            path: ['applicationEvidence'],
            message: 'Candidate-reported application evidence cannot be removed from history',
          },
        ]);
      }
      // Statuses that represent an application lifecycle step and therefore need candidate-reported evidence.
      const progressedStatuses: LeadRecord['status'][] = [
        'applied',
        'interviewing',
        'offer',
        'rejected',
        'withdrawn',
      ];
      // Archiving or restoring a lead is an organizational action, not a claim
      // that the candidate never applied. Preserve an existing application
      // report across those status changes; only a newly supplied claim must
      // accompany an application lifecycle status.
      if (
        !current.applicationEvidence &&
        applicationEvidence &&
        !progressedStatuses.includes(changes.status)
      ) {
        throw new z.ZodError([
          {
            code: 'custom',
            path: ['status'],
            message: 'Candidate-reported application evidence requires an application status',
          },
        ]);
      }
      if (
        progressedStatuses.includes(changes.status) &&
        !current.applicationEvidence &&
        !applicationEvidence &&
        current.status !== changes.status
      ) {
        throw new z.ZodError([
          {
            code: 'custom',
            path: ['applicationEvidence'],
            message: 'Candidate-reported application evidence is required for this status',
          },
        ]);
      }
      if (
        current.notes === changes.notes &&
        current.status === changes.status &&
        sameApplicationEvidence(current.applicationEvidence, applicationEvidence) &&
        sameWithdrawal(current.withdrawal, withdrawal) &&
        current.tags.length === tags.length &&
        current.tags.every((tag, index) => tag === tags[index])
      ) {
        await client.query('COMMIT');
        return hydrate(current);
      }
      const updated = await client.query<LeadRecord>(
        `UPDATE saved_leads SET notes = $3, status = $4, application_evidence = $5::jsonb, tags = $6::text[],
         withdrawal = $7::jsonb,
         revision = revision + 1, updated_at = now(),
         -- Only moved when the stage actually changes, so editing a note does
         -- not make a cold application look freshly worked.
         status_changed_at = CASE WHEN status <> $4 THEN now() ELSE status_changed_at END
         WHERE owner_id = $1 AND id = $2 RETURNING ${columns}`,
        [
          ownerId,
          id,
          changes.notes,
          changes.status,
          applicationEvidence === null ? null : JSON.stringify(applicationEvidence),
          tags,
          withdrawal === null ? null : JSON.stringify(withdrawal),
        ],
      );
      await client.query(
        `INSERT INTO lead_history (id, owner_id, lead_id, revision, status, notes_changed,
         previous_status, application_evidence_changed, application_evidence, withdrawal_changed,
         withdrawal, tags_changed, tags)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::jsonb, $12, $13::text[])`,
        [
          randomUUID(),
          ownerId,
          id,
          updated.rows[0]!.revision,
          changes.status,
          Number(current.notes !== changes.notes),
          current.status,
          Number(!sameApplicationEvidence(current.applicationEvidence, applicationEvidence)),
          applicationEvidence === null ? null : JSON.stringify(applicationEvidence),
          !sameWithdrawal(current.withdrawal, withdrawal),
          withdrawal === null ? null : JSON.stringify(withdrawal),
          Number(
            current.tags.length !== tags.length ||
              current.tags.some((tag, index) => tag !== tags[index]),
          ),
          tags,
        ],
      );
      await client.query('COMMIT');
      return hydrate(updated.rows[0]!);
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Bulk archive (9.02): archives the caller's `saved` leads among `ids`
   * (1-50 unique) in one transaction. Only saved leads move - a lead in an
   * application status, already archived, or not the caller's is skipped
   * and reported, never confirmed or disturbed. Each archived lead gets
   * revision+1, a moved status_changed_at and one history row, exactly as
   * the single-lead update path records an archive. Both lists keep the
   * caller's id order.
   */
  async bulkArchive(
    ownerId: string,
    input: unknown,
  ): Promise<{ archived: string[]; skipped: string[] }> {
    const { ids } = bulkArchiveLeadsSchema.parse(input);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query<{
        id: string;
        revision: number;
        tags: string[];
        applicationEvidence: ApplicationEvidence | null;
      }>(
        `UPDATE saved_leads SET status = 'archived', revision = revision + 1,
           updated_at = now(), status_changed_at = now()
         WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND status = 'saved'
         RETURNING id, revision, tags, application_evidence AS "applicationEvidence"`,
        [ownerId, ids],
      );
      for (const lead of updated.rows) {
        await client.query(
          `INSERT INTO lead_history (id, owner_id, lead_id, revision, status, notes_changed,
           previous_status, application_evidence_changed, application_evidence, withdrawal_changed,
           withdrawal, tags_changed, tags)
           VALUES ($1, $2, $3, $4, 'archived', 0, 'saved', false, $5::jsonb, false, NULL, false, $6::text[])`,
          [
            randomUUID(),
            ownerId,
            lead.id,
            lead.revision,
            lead.applicationEvidence === null ? null : JSON.stringify(lead.applicationEvidence),
            lead.tags,
          ],
        );
      }
      await client.query('COMMIT');
      const archivedIds = new Set(updated.rows.map((lead) => lead.id));
      return {
        archived: ids.filter((id) => archivedIds.has(id)),
        skipped: ids.filter((id) => !archivedIds.has(id)),
      };
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Records an employer acknowledgement the candidate received (9.09) and
   * returns the lead with the latest acknowledgement attached. Owner-scoped:
   * a lead that is not the owner's returns null (the API answers 404, never
   * confirming another owner's lead exists). Only application statuses
   * (applied/interviewing/offer/rejected/withdrawn) can carry an
   * acknowledgement — a saved or archived lead has no application to
   * acknowledge, so it throws `AcknowledgementStatusConflict` (409).
   * Acknowledgements are append-only rows; the newest `receivedAt` is the
   * one reads expose, so recording an older acknowledgement late keeps it
   * as history without displacing the newer one, and recording one never
   * changes the lead's status, revision or candidate-reported application
   * evidence. An exact repeat (same received instant, source and
   * reference) is idempotent: the insert is skipped, so a retried request
   * cannot duplicate the row. The lead row lock serialises writers for
   * the lead, which makes the existence check race-free without a schema
   * change.
   */
  async recordAcknowledgement(
    ownerId: string,
    leadId: string,
    input: unknown,
  ): Promise<LeadRecord | null> {
    const acknowledgement = recordEmployerAcknowledgementSchema.parse(input);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const current = (
        await client.query<LeadRecord>(
          `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND id = $2 FOR UPDATE`,
          [ownerId, leadId],
        )
      ).rows[0];
      if (!current) {
        await rollback(client);
        return null;
      }
      if (!applicationExportStatuses.includes(current.status))
        throw new AcknowledgementStatusConflict(
          'Record the application before recording an employer acknowledgement',
        );
      await client.query(
        `INSERT INTO employer_application_acknowledgements
           (id, owner_id, lead_id, received_at, source, reference)
         SELECT $1, $2, $3, $4::timestamptz, $5::text, $6::text
         WHERE NOT EXISTS (
           SELECT 1 FROM employer_application_acknowledgements ack
           WHERE ack.owner_id = $2 AND ack.lead_id = $3
             AND ack.received_at = $4::timestamptz
             AND ack.source = $5::text
             AND ack.reference IS NOT DISTINCT FROM $6::text
         )`,
        [
          randomUUID(),
          ownerId,
          leadId,
          acknowledgement.receivedAt,
          acknowledgement.source,
          acknowledgement.reference,
        ],
      );
      const updated = (
        await client.query<LeadRecord>(
          `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND id = $2`,
          [ownerId, leadId],
        )
      ).rows[0]!;
      await client.query('COMMIT');
      return hydrate(updated);
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Status proposals for one lead (12.16), newest first, or null when the
   * lead is not the owner's. Classification only — the pasted text was
   * never stored, so there is nothing raw to return.
   */
  async listStatusProposals(
    ownerId: string,
    leadId: string,
  ): Promise<{ items: LeadStatusProposal[]; truncated: boolean } | null> {
    if (!(await this.get(ownerId, leadId))) return null;
    // One row past the page: proposals accumulate with every paste, so the
    // 20-row bound must say when older proposals were left out instead of
    // presenting a partial history as the whole of it. The pending
    // proposal is always the newest, so it is never the one hidden.
    const result = await this.database.pool.query<LeadStatusProposal>(
      `SELECT id, lead_id AS "leadId", proposed_status AS "proposedStatus", confidence,
              signals, snippet_hash AS "snippetHash", snippet_length AS "snippetLength",
              base_status AS "baseStatus", base_revision AS "baseRevision", state,
              created_at AS "createdAt", decided_at AS "decidedAt"
       FROM lead_status_proposals
       WHERE owner_id = $1 AND lead_id = $2
       ORDER BY created_at DESC, id DESC LIMIT 21`,
      [ownerId, leadId],
    );
    return { items: result.rows.slice(0, 20), truncated: result.rows.length > 20 };
  }

  /**
   * Classifies pasted application text and stores a pending proposal
   * (12.16). The lead is not touched: only an explicit candidate approval
   * in `decideStatusProposal` changes its status. A new proposal supersedes
   * any still-pending one for the lead. Unclear or same-status text is a
   * 409 and stores nothing; a foreign lead is null (404).
   */
  async createStatusProposal(
    ownerId: string,
    leadId: string,
    input: unknown,
  ): Promise<LeadStatusProposal | null> {
    const { text } = pasteStatusProposalSchema.parse(input);
    const classification = classifyPastedStatusText(text);
    if (!classification.proposedStatus || !classification.confidence)
      throw new StatusProposalUnclear('No clear status signal in the pasted text');
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const current = (
        await client.query<LeadRecord>(
          `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND id = $2 FOR UPDATE`,
          [ownerId, leadId],
        )
      ).rows[0];
      if (!current) {
        await rollback(client);
        return null;
      }
      if (current.status === classification.proposedStatus)
        throw new Conflict(
          'The pasted text matches the current status',
          'STATUS_PROPOSAL_SAME_STATUS',
        );
      await client.query(
        `UPDATE lead_status_proposals SET state = 'superseded', decided_at = now()
         WHERE owner_id = $1 AND lead_id = $2 AND state = 'pending'`,
        [ownerId, leadId],
      );
      const created = await client.query<LeadStatusProposal>(
        `INSERT INTO lead_status_proposals
           (id, owner_id, lead_id, proposed_status, confidence, signals,
            snippet_hash, snippet_length, base_status, base_revision)
         VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9, $10)
         RETURNING id, lead_id AS "leadId", proposed_status AS "proposedStatus", confidence,
           signals, snippet_hash AS "snippetHash", snippet_length AS "snippetLength",
           base_status AS "baseStatus", base_revision AS "baseRevision", state,
           created_at AS "createdAt", decided_at AS "decidedAt"`,
        [
          randomUUID(),
          ownerId,
          leadId,
          classification.proposedStatus,
          classification.confidence,
          classification.signals,
          pastedStatusTextHash(text),
          text.length,
          current.status,
          current.revision,
        ],
      );
      await client.query('COMMIT');
      return created.rows[0]!;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * The candidate approves or rejects a pending proposal (12.16). Approval
   * is the only path that moves the lead, and only while the lead is still
   * at the revision the proposal was made against — a lead edited since is
   * a 409, never silently overwritten. The history row is labelled
   * `candidate-approved-from-pasted-text`; a lead with no application
   * evidence yet records candidate-reported evidence naming the pasted-text
   * approval as its source, and leaving `withdrawn` clears the withdrawal
   * reason exactly as the manual update path does. Rejection touches only
   * the proposal. Returns the lead and the decided proposal, or null when
   * the lead or proposal is not the owner's.
   */
  async decideStatusProposal(
    ownerId: string,
    leadId: string,
    proposalId: string,
    input: unknown,
  ): Promise<{ lead: LeadRecord; proposal: LeadStatusProposal } | null> {
    const { decision } = decideStatusProposalSchema.parse(input);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const current = (
        await client.query<LeadRecord>(
          `SELECT ${columns} FROM saved_leads WHERE owner_id = $1 AND id = $2 FOR UPDATE`,
          [ownerId, leadId],
        )
      ).rows[0];
      if (!current) {
        await rollback(client);
        return null;
      }
      const proposal = (
        await client.query<LeadStatusProposal>(
          `SELECT id, lead_id AS "leadId", proposed_status AS "proposedStatus", confidence,
                  signals, snippet_hash AS "snippetHash", snippet_length AS "snippetLength",
                  base_status AS "baseStatus", base_revision AS "baseRevision", state,
                  created_at AS "createdAt", decided_at AS "decidedAt"
           FROM lead_status_proposals
           WHERE owner_id = $1 AND lead_id = $2 AND id = $3 FOR UPDATE`,
          [ownerId, leadId, proposalId],
        )
      ).rows[0];
      if (!proposal) {
        await rollback(client);
        return null;
      }
      if (proposal.state !== 'pending')
        throw new Conflict('This proposal was already decided', 'STATUS_PROPOSAL_DECIDED');
      if (decision === 'reject') {
        const rejected = await client.query<LeadStatusProposal>(
          `UPDATE lead_status_proposals SET state = 'rejected', decided_at = now()
           WHERE id = $1
           RETURNING id, lead_id AS "leadId", proposed_status AS "proposedStatus", confidence,
             signals, snippet_hash AS "snippetHash", snippet_length AS "snippetLength",
             base_status AS "baseStatus", base_revision AS "baseRevision", state,
             created_at AS "createdAt", decided_at AS "decidedAt"`,
          [proposalId],
        );
        await client.query('COMMIT');
        return { lead: hydrate(current), proposal: rejected.rows[0]! };
      }
      if (current.revision !== proposal.baseRevision)
        throw new Conflict(
          'The lead changed since this proposal was made',
          'STATUS_PROPOSAL_STALE',
        );
      const applicationEvidence: ApplicationEvidence =
        current.applicationEvidence ??
        applicationEvidenceSchema.parse({
          method: 'Candidate-approved from pasted application text',
          appliedAt: new Date().toISOString(),
          confirmation: proposal.proposedStatus === 'applied' ? 'received' : 'unknown',
          source: 'Pasted text approved by candidate',
          confidence: proposal.confidence,
        });
      const updated = await client.query<LeadRecord>(
        `UPDATE saved_leads SET status = $3, application_evidence = $4::jsonb,
           withdrawal = NULL, revision = revision + 1, updated_at = now(),
           status_changed_at = now()
         WHERE owner_id = $1 AND id = $2 RETURNING ${columns}`,
        [ownerId, leadId, proposal.proposedStatus, JSON.stringify(applicationEvidence)],
      );
      await client.query(
        `INSERT INTO lead_history (id, owner_id, lead_id, revision, status, notes_changed,
         previous_status, application_evidence_changed, application_evidence, withdrawal_changed,
         withdrawal, status_source, tags_changed, tags)
         VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8::jsonb, $9, NULL,
                 'candidate-approved-from-pasted-text', false, $10::text[])`,
        [
          randomUUID(),
          ownerId,
          leadId,
          updated.rows[0]!.revision,
          proposal.proposedStatus,
          current.status,
          Number(!sameApplicationEvidence(current.applicationEvidence, applicationEvidence)),
          JSON.stringify(applicationEvidence),
          current.withdrawal !== null,
          current.tags,
        ],
      );
      const approved = await client.query<LeadStatusProposal>(
        `UPDATE lead_status_proposals SET state = 'approved', decided_at = now()
         WHERE id = $1
         RETURNING id, lead_id AS "leadId", proposed_status AS "proposedStatus", confidence,
           signals, snippet_hash AS "snippetHash", snippet_length AS "snippetLength",
           base_status AS "baseStatus", base_revision AS "baseRevision", state,
           created_at AS "createdAt", decided_at AS "decidedAt"`,
        [proposalId],
      );
      await client.query('COMMIT');
      return { lead: hydrate(updated.rows[0]!), proposal: approved.rows[0]! };
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Possible duplicate applications for one lead (9.12): other owner leads
   * with the same canonical title+company and a compatible location, in an
   * application status. Non-blocking warning data only; null when the lead
   * is not the owner's.
   */
  async possibleDuplicateApplications(ownerId: string, id: string) {
    const target = await this.get(ownerId, id);
    if (!target) return null;
    // No row cap: a capped scan would silently miss an older duplicate and
    // present that as "no duplicate application". Only application-status
    // leads can warn, and only the fields the check reads are selected, so
    // the unbounded scan stays narrow.
    const result = await this.database.pool.query<{
      id: string;
      status: LeadRecord['status'];
      statusChangedAt: Date;
      title: string;
      company: string;
      location: string;
      isRemote: boolean;
    }>(
      `SELECT id, status, status_changed_at AS "statusChangedAt",
              COALESCE(data->>'title', '') AS title,
              COALESCE(data->>'company', '') AS company,
              COALESCE(data->>'location', '') AS location,
              COALESCE((data->>'isRemote')::boolean, false) AS "isRemote"
       FROM saved_leads
       WHERE owner_id = $1 AND id <> $2
         AND status IN ('applied', 'interviewing', 'offer', 'rejected', 'withdrawn')
       ORDER BY updated_at DESC, id DESC`,
      [ownerId, id],
    );
    return findPossibleDuplicateApplications(
      target,
      result.rows.map(({ title, company, location, isRemote, ...row }) => ({
        ...row,
        data: { title, company, location, isRemote },
      })),
    );
  }

  /**
   * Work queue for the liveness checker: leads across all users, never-checked first and then
   * oldest-checked, bounded by `limit` so a run cannot become an unbounded scan. Archived and
   * rejected leads are excluded because the user has moved past them and re-checking wastes outbound
   * requests. A lead checked within `staleAfterHours` is not due, so a confirmed-live lead is not
   * re-fetched on every run for no new information.
   */
  async dueForLivenessCheck(
    limit: number,
    staleAfterHours = 24,
  ): Promise<Array<{ ownerId: string; id: string; applyUrl: string }>> {
    const result = await this.database.pool.query<{
      ownerId: string;
      id: string;
      applyUrl: string;
    }>(
      `SELECT owner_id AS "ownerId", id, data->>'applyUrl' AS "applyUrl"
       FROM saved_leads
       WHERE status NOT IN ('archived', 'rejected')
       AND (liveness_checked_at IS NULL
         OR liveness_checked_at < now() - ($2 || ' hours')::interval)
       ORDER BY liveness_checked_at ASC NULLS FIRST
       LIMIT $1`,
      [limit, staleAfterHours],
    );
    return result.rows;
  }

  /**
   * Always stamps liveness_checked_at, even for an 'unknown' (ambiguous)
   * result - otherwise a URL that errors consistently would sort first in
   * dueForLivenessCheck() forever and starve every other lead's turn.
   */
  async recordLivenessCheck(
    ownerId: string,
    id: string,
    livenessStatus: z.infer<typeof livenessStatusSchema>,
  ): Promise<void> {
    await this.database.pool.query(
      `UPDATE saved_leads SET liveness_status = $3, liveness_checked_at = now()
       WHERE owner_id = $1 AND id = $2`,
      [ownerId, id, livenessStatus],
    );
  }
}

/**
 * Candidate-approved status updates from pasted text (12.16). The candidate
 * pastes application email text they received; a deterministic classifier
 * proposes a lead status from matched phrases, and nothing changes until
 * the candidate explicitly approves or rejects the proposal. CareerScope
 * never reads a mailbox, never applies anywhere, and never stores the
 * pasted text: a proposal keeps only the classification, the matched
 * signal ids, a SHA-256 of the normalised text and its length, so the
 * candidate can recognise a repeat paste without the email being retained.
 */
export const proposedLeadStatuses = ['applied', 'interviewing', 'offer', 'rejected'] as const;
export type ProposedLeadStatus = (typeof proposedLeadStatuses)[number];
export const statusProposalConfidences = ['high', 'medium', 'low'] as const;
export type StatusProposalConfidence = (typeof statusProposalConfidences)[number];
export const statusProposalStates = ['pending', 'approved', 'rejected', 'superseded'] as const;
export type StatusProposalState = (typeof statusProposalStates)[number];

/** Pasted text bound; mirrored by the API body schema. The text itself is never stored. */
export const pastedStatusTextMaxLength = 8000;
export const pasteStatusProposalSchema = z
  .object({ text: z.string().trim().min(10).max(pastedStatusTextMaxLength) })
  .strict();
export const decideStatusProposalSchema = z
  .object({ decision: z.enum(['approve', 'reject']) })
  .strict();

type StatusSignal = {
  id: string;
  status: ProposedLeadStatus;
  weight: 1 | 2 | 3;
  pattern: RegExp;
  /**
   * Status a negated match proposes instead, for wording that is itself a
   * terminal outcome ("not shortlisted", "not inviting you to interview").
   * Absent means a negated match is suppressed entirely: "no offer" or
   * "not pleased to offer" must never propose `offer`, but neither states
   * a rejection on its own, so the text classifies as unclear/other.
   */
  negatedStatus?: ProposedLeadStatus;
  negatedId?: string;
  negatedWeight?: 1 | 2 | 3;
};

const negationCues = new Set([
  'not',
  'no',
  'never',
  'cannot',
  "can't",
  "couldn't",
  "won't",
  "wouldn't",
  "don't",
  "doesn't",
  "didn't",
  "isn't",
  "aren't",
  "wasn't",
  "weren't",
  'unable',
  'without',
  'failed',
]);

/**
 * Whether the match at `index` is negated by its own clause: a negation
 * cue within the eight words before it, not crossing a clause boundary
 * or a contrast ("but", "however", ...), so "not a large company, but
 * you have been shortlisted" stays positive. "Not only/just" and
 * "no doubt" are intensifiers, not negations.
 */
function isNegatedAt(text: string, index: number): boolean {
  const before = text.slice(0, index);
  const boundary = Math.max(
    ...['.', '!', '?', ';', ':', ',', '\n'].map((mark) => before.lastIndexOf(mark)),
  );
  const clause = before
    .slice(boundary + 1)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .split(/\b(?:but|however|although|though)\b/)
    .at(-1)!;
  const words = clause.match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
  const window = words.slice(-8);
  return window.some((word, position) => {
    if (!negationCues.has(word)) return false;
    const next = window[position + 1];
    if (word === 'not' && (next === 'only' || next === 'just' || next === 'merely')) return false;
    if (word === 'no' && next === 'doubt') return false;
    return true;
  });
}

/**
 * Matches of one signal phrase split by negation. A phrase counts as
 * positive evidence only through an unnegated match; a negated match is
 * reported separately so the caller can suppress it or, for terminal
 * wording, count it toward the negated status. Shared with the email
 * classifier so both tables apply the same negation rule.
 *
 * Pasted mail is normalised first: curly apostrophes become straight ones
 * (so "won’t be proceeding" matches), and whitespace runs collapse to one
 * space, because mail clients wrap lines mid-phrase and mid-negation —
 * "not been\nshortlisted" is a rejection, not an invitation, and a
 * non-breaking space inside "offer letter" is still that phrase. A blank
 * line stays a paragraph boundary for the negation check.
 */
export function signalMatchesWithNegation(
  pattern: RegExp,
  text: string,
): { unnegated: boolean; negated: boolean } {
  const normalised = text
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, (run) => (/\n[^\S\n]*\n/.test(run) || run.includes('\u2029') ? '\n' : ' '));
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  let unnegated = false;
  let negated = false;
  for (const match of normalised.matchAll(new RegExp(pattern.source, flags))) {
    if (isNegatedAt(normalised, match.index)) negated = true;
    else unnegated = true;
    if (match[0].length === 0) break;
  }
  return { unnegated, negated };
}

// Fixed phrase table, strongest first within each status. Signal ids are
// what gets stored and shown back; the pasted wording never is.
const statusSignals: readonly StatusSignal[] = [
  {
    id: 'rejection:not-moving-forward',
    status: 'rejected',
    weight: 3,
    pattern: /\bnot (?:be )?moving forward\b/i,
  },
  {
    id: 'rejection:other-candidates',
    status: 'rejected',
    weight: 3,
    pattern: /\bmove forward with (?:other|another) candidates?\b/i,
  },
  {
    id: 'rejection:regret-to-inform',
    status: 'rejected',
    weight: 3,
    pattern: /\bregret to inform\b/i,
  },
  {
    id: 'rejection:not-selected',
    status: 'rejected',
    weight: 3,
    pattern: /\bnot (?:been )?selected\b/i,
  },
  {
    id: 'rejection:not-proceeding',
    status: 'rejected',
    weight: 3,
    pattern: /\b(?:will not|won't|not) be proceeding\b/i,
  },
  {
    id: 'rejection:position-filled',
    status: 'rejected',
    weight: 2,
    pattern: /\bposition has been filled\b/i,
  },
  { id: 'rejection:unsuccessful', status: 'rejected', weight: 2, pattern: /\bunsuccessful\b/i },
  {
    id: 'rejection:keep-on-file',
    status: 'rejected',
    weight: 1,
    pattern: /\bkeep your (?:resume|profile|details) on file\b/i,
  },
  {
    id: 'rejection:unable-to-offer',
    status: 'rejected',
    weight: 3,
    pattern:
      /\b(?:(?:unable|not able|not in a position) to|cannot|can't) (?:offer|extend an offer)\b/i,
  },
  { id: 'offer:pleased-to-offer', status: 'offer', weight: 3, pattern: /\bpleased to offer\b/i },
  { id: 'offer:offer-letter', status: 'offer', weight: 3, pattern: /\boffer letter\b/i },
  {
    id: 'offer:extend-offer',
    status: 'offer',
    weight: 3,
    pattern: /\bextend(?:ing)? (?:you )?an offer\b/i,
  },
  {
    id: 'offer:offer-of-employment',
    status: 'offer',
    weight: 3,
    pattern: /\boffer of employment\b/i,
  },
  { id: 'offer:joining-date', status: 'offer', weight: 1, pattern: /\bjoining date\b/i },
  {
    id: 'interview:schedule-interview',
    status: 'interviewing',
    weight: 3,
    pattern: /\bschedule (?:an?|your) interview\b/i,
    negatedStatus: 'rejected',
    negatedId: 'rejection:interview-not-scheduled',
  },
  {
    id: 'interview:invited-to-interview',
    status: 'interviewing',
    weight: 3,
    // "You are invited to interview" and "invitation to interview" are
    // the same invitation as "inviting you to an interview".
    pattern: /\binvit(?:e|ed|ing|ation) (?:you )?(?:to|for) (?:an? )?interview\b/i,
    negatedStatus: 'rejected',
    negatedId: 'rejection:not-invited-to-interview',
  },
  {
    id: 'interview:interview-invitation',
    status: 'interviewing',
    weight: 3,
    pattern: /\binterview invitation\b/i,
  },
  { id: 'interview:next-round', status: 'interviewing', weight: 2, pattern: /\bnext round\b/i },
  {
    id: 'interview:technical-round',
    status: 'interviewing',
    weight: 2,
    pattern: /\b(?:technical|hr|managerial) round\b/i,
  },
  {
    id: 'interview:shortlisted',
    status: 'interviewing',
    weight: 2,
    pattern: /\bshortlisted\b/i,
    // "Not shortlisted" is a definitive outcome, like "not selected".
    negatedStatus: 'rejected',
    negatedId: 'rejection:not-shortlisted',
    negatedWeight: 3,
  },
  {
    id: 'applied:application-received',
    status: 'applied',
    weight: 3,
    pattern: /\bapplication (?:has been |was )?received\b/i,
  },
  {
    id: 'applied:received-your-application',
    status: 'applied',
    weight: 3,
    pattern: /\breceived your application\b/i,
  },
  {
    id: 'applied:thank-you-for-applying',
    status: 'applied',
    weight: 3,
    pattern: /\bthank you for applying\b/i,
  },
  {
    id: 'applied:successfully-applied',
    status: 'applied',
    weight: 3,
    pattern: /\bsuccessfully applied\b/i,
  },
  {
    id: 'applied:application-submitted',
    status: 'applied',
    weight: 2,
    pattern: /\bapplication (?:has been )?submitted\b/i,
  },
];

export type PastedStatusClassification = {
  /** Null when no signal matched or the top statuses tie: no proposal is made. */
  proposedStatus: ProposedLeadStatus | null;
  confidence: StatusProposalConfidence | null;
  signals: string[];
  scores: Record<ProposedLeadStatus, number>;
  /**
   * Matched signal ids grouped by the status each one scored, including
   * runner-up statuses. `signals` alone only names the winning status
   * (or every match on a tie), so a caller that reports per-status
   * results from `scores` — the email classifier's detected events —
   * needs this to explain a non-winning status instead of reporting
   * empty signals for a score this table produced.
   */
  signalsByStatus: Record<ProposedLeadStatus, string[]>;
};

/**
 * Deterministic classification of pasted application text. Each matched
 * phrase adds its weight to one status; the winner needs a clear margin
 * over the runner-up, so a rejection that mentions an interview round is
 * still a rejection, and a genuinely mixed message proposes nothing
 * rather than guessing. Confidence follows score and margin only.
 *
 * Negated phrases never count toward the status they name: "not
 * shortlisted" and "not inviting you to interview" propose `rejected`,
 * while "no offer", "not pleased to offer" and "not received your
 * application" are suppressed and propose nothing on their own. A
 * negated phrase the same message defers ("not inviting you to
 * interview yet", "cannot schedule an interview, please choose
 * another slot") is not a terminal outcome either, so it proposes
 * nothing instead of a confident rejection.
 */
export function classifyPastedStatusText(text: string): PastedStatusClassification {
  const scores: Record<ProposedLeadStatus, number> = {
    applied: 0,
    interviewing: 0,
    offer: 0,
    rejected: 0,
  };
  const matched: StatusSignal[] = [];
  const deferredOutcome =
    /\b(?:yet|for now|currently|still under review|(?:choose|pick|select) another|reschedul\w*)\b/i.test(
      text,
    );
  for (const signal of statusSignals) {
    const { unnegated, negated } = signalMatchesWithNegation(signal.pattern, text);
    if (unnegated) {
      scores[signal.status] += signal.weight;
      matched.push(signal);
    } else if (negated && signal.negatedStatus && !deferredOutcome) {
      scores[signal.negatedStatus] += signal.negatedWeight ?? signal.weight;
      matched.push({
        ...signal,
        id: signal.negatedId ?? signal.id,
        status: signal.negatedStatus,
      });
    }
  }
  const signalsByStatus: Record<ProposedLeadStatus, string[]> = {
    applied: [],
    interviewing: [],
    offer: [],
    rejected: [],
  };
  for (const signal of matched) signalsByStatus[signal.status].push(signal.id);
  const ranked = [...proposedLeadStatuses].sort((a, b) => scores[b] - scores[a]);
  const top = ranked[0]!;
  const runnerUp = ranked[1]!;
  if (scores[top] === 0 || scores[top] === scores[runnerUp])
    return {
      proposedStatus: null,
      confidence: null,
      signals: matched.map((s) => s.id),
      scores,
      signalsByStatus,
    };
  const margin = scores[top] - scores[runnerUp];
  const confidence: StatusProposalConfidence =
    scores[top] >= 3 && margin >= 2 ? 'high' : scores[top] >= 2 && margin >= 1 ? 'medium' : 'low';
  return {
    proposedStatus: top,
    confidence,
    signals: signalsByStatus[top],
    scores,
    signalsByStatus,
  };
}

/** SHA-256 of the normalised pasted text; the text itself is never stored or logged. */
export function pastedStatusTextHash(text: string): string {
  const normalised = text.trim().replace(/\s+/g, ' ').toLowerCase();
  return createHash('sha256').update(normalised).digest('hex');
}

/** One stored status proposal (12.16): classification only, never the pasted text. */
export type LeadStatusProposal = {
  id: string;
  leadId: string;
  proposedStatus: ProposedLeadStatus;
  confidence: StatusProposalConfidence;
  signals: string[];
  snippetHash: string;
  snippetLength: number;
  baseStatus: LeadRecord['status'];
  baseRevision: number;
  state: StatusProposalState;
  createdAt: Date;
  decidedAt: Date | null;
};

/** The pasted text carried no clear status signal; the API maps it to 409 and stores nothing. */
export class StatusProposalUnclear extends Conflict {
  constructor(message: string) {
    super(message, 'STATUS_PROPOSAL_UNCLEAR');
  }
}

/** One possible duplicate application warning entry (9.12). */
export type PossibleDuplicateApplication = {
  id: string;
  title: string;
  company: string;
  location: string;
  status: LeadRecord['status'];
  statusChangedAt: Date;
  reason: 'same-canonical-title-company';
};

const applicationStatuses: readonly LeadRecord['status'][] = [
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'withdrawn',
];

/**
 * Pure duplicate detection: same canonical title and company, location
 * compatible (same canonical city, either remote, or either unstated), and
 * the other lead already reached an application status. Exact canonical
 * match only — no fuzzy scoring, no blocking.
 */
/** The lead fields duplicate detection reads; a full `LeadRecord` satisfies it. */
export type DuplicateCandidateLead = Pick<LeadRecord, 'id' | 'status' | 'statusChangedAt'> & {
  data: Pick<LeadRecord['data'], 'title' | 'company' | 'location' | 'isRemote'>;
};

export function findPossibleDuplicateApplications(
  target: DuplicateCandidateLead,
  others: readonly DuplicateCandidateLead[],
): PossibleDuplicateApplication[] {
  const title = canonicalTitle(target.data.title);
  const company = canonicalCompany(target.data.company);
  if (!title || !company) return [];
  const place = canonicalLocation(target.data.location);
  return others
    .filter((other) => other.id !== target.id)
    .filter((other) => applicationStatuses.includes(other.status))
    .filter(
      (other) =>
        canonicalTitle(other.data.title) === title &&
        canonicalCompany(other.data.company) === company,
    )
    .filter((other) => {
      if (target.data.isRemote || other.data.isRemote) return true;
      const otherPlace = canonicalLocation(other.data.location);
      return !place || !otherPlace || place === otherPlace;
    })
    .map((other) => ({
      id: other.id,
      title: other.data.title,
      company: other.data.company,
      location: other.data.location,
      status: other.status,
      statusChangedAt: other.statusChangedAt,
      reason: 'same-canonical-title-company' as const,
    }));
}

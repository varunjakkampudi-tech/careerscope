/**
 * Postgres access for search runs and the command pipeline: creating and cancelling searches, the
 * transactional outbox, fenced leases for workers, and atomic completion. Used by the API (create,
 * cancel, read) and the search worker (claim, renew, settle). Schema is in `schema.ts`.
 */

import { rollback } from './rollback.js';
import { logFailure } from './failure.js';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, desc, eq, inArray, isNull, or, lt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import {
  applyAllResumeCorrections,
  matchBreakdownSchema,
  resumeFieldCorrectionsSchema,
  resumeSkillCorrectionsSchema,
  type DerivedResume,
} from '@careerscope/shared';
import { createSearchSchema, type Command, type CreateSearchInput } from './commands.js';
import * as tables from './schema.js';
import {
  collectedJobsSchema,
  collectionStatus,
  sourceOutcomeSchema,
  sourceOutcomesSchema,
  sourceProgressDetailSchema,
  sourceProgressFromOutcome,
  type CollectedJob,
  type SourceOutcome,
  type CollectedJobInput,
} from './jobs.js';
import { matchingProfile, writableProfileSchema, type MatchingProfile } from './profile.js';
import type { RecentSourceOutcome } from './source-health.js';
import { logger } from './runtime.js';

import { Conflict } from './errors.js';
export { Conflict } from './errors.js';

const defaultStatementTimeoutMs = 10_000;
const defaultConnectionTimeoutMs = 5000;
/** Idle-in-transaction timeout is fixed; the statement override never changes it. */
const idleInTransactionTimeoutMs = 10_000;

/**
 * Per-statement and idle-transaction timeout from DATABASE_STATEMENT_TIMEOUT_MS. The default is 10
 * seconds; the integration suite raises it because shared hosts can be slow. In production an
 * override above the default is not honoured: it is capped at 10 seconds with a logged warning.
 * Throws unless the value is an integer from 1000 to 600000.
 */
export function resolveStatementTimeoutMs(
  raw: string | undefined,
  deploymentEnvironment: string,
): number {
  if (!raw) return defaultStatementTimeoutMs;
  const value = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || !Number.isInteger(value) || value < 1000 || value > 600_000) {
    throw new Error('DATABASE_STATEMENT_TIMEOUT_MS must be an integer from 1000 to 600000');
  }
  if (deploymentEnvironment === 'production' && value > defaultStatementTimeoutMs) {
    logger.warn(
      { requested: value, applied: defaultStatementTimeoutMs },
      'DATABASE_STATEMENT_TIMEOUT_MS above the default is ignored in production',
    );
    return defaultStatementTimeoutMs;
  }
  return value;
}

/**
 * Pool connect timeout. Production keeps 5 seconds; the integration run and CI raise it through
 * DATABASE_CONNECT_TIMEOUT_MS because a freshly created database on a loaded host can be slow.
 */
export function resolveConnectionTimeoutMs(
  raw: string | undefined,
  deploymentEnvironment = 'development',
): number {
  if (!raw) return defaultConnectionTimeoutMs;
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error('DATABASE_CONNECT_TIMEOUT_MS must be an integer from 1000 to 120000');
  }
  const value = Number(raw);
  if (value < 1000 || value > 120_000) {
    throw new Error('DATABASE_CONNECT_TIMEOUT_MS must be an integer from 1000 to 120000');
  }
  if (deploymentEnvironment === 'production' && value > defaultConnectionTimeoutMs) {
    logger.warn(
      { requested: value, applied: defaultConnectionTimeoutMs },
      'DATABASE_CONNECT_TIMEOUT_MS above the default is ignored in production',
    );
    return defaultConnectionTimeoutMs;
  }
  return value;
}

/**
 * Owns the connection pool (8 connections, statement and idle-in-transaction timeouts) and exposes
 * Drizzle as `db`. Multi-step state changes use explicit transactions on a dedicated client.
 */
export class Database {
  readonly pool: pg.Pool;
  readonly db;

  constructor(url: string) {
    // `||` so an empty DEPLOYMENT_ENVIRONMENT cannot bypass the production caps.
    const deploymentEnvironment =
      process.env.DEPLOYMENT_ENVIRONMENT ||
      (process.env.NODE_ENV === 'production' ? 'production' : 'development');
    const timeoutMs = resolveStatementTimeoutMs(
      process.env.DATABASE_STATEMENT_TIMEOUT_MS,
      deploymentEnvironment,
    );
    this.pool = new pg.Pool({
      connectionString: url,
      max: 8,
      connectionTimeoutMillis: resolveConnectionTimeoutMs(
        process.env.DATABASE_CONNECT_TIMEOUT_MS,
        deploymentEnvironment,
      ),
      statement_timeout: timeoutMs,
      idle_in_transaction_session_timeout: idleInTransactionTimeoutMs,
    });
    // An idle connection can be ended by the server at any time (restart, failover, or DROP DATABASE
    // ... WITH (FORCE)). Without a listener the pool's 'error' event is an uncaught exception. The pool
    // discards the ended client and opens a new one on the next query, so the event only needs logging.
    this.pool.on('error', (error) => logFailure(error, {}, 'Idle database connection ended'));
    this.db = drizzle({ client: this.pool, schema: tables });
  }

  /**
   * Creates a queued run and its outbox command in one transaction, or returns the existing run for a
   * repeated idempotency `key`. The matching profile and latest parsed resume are snapshotted so
   * scoring stays consistent for the whole run. Throws `Conflict` if the key was reused with different
   * input, or if profile discovery is requested without saved target roles.
   */
  async createSearch(ownerId: string, key: string, input: CreateSearchInput) {
    // Parsed here even though the route parses too. `input` is the schema's input
    // type, where `origin` is optional; the stored `request` and the hash must
    // use the output type, so the request is canonicalised here instead of
    // trusting the caller:
    //   - `request` is stored and must always carry `origin`.
    //   - `requestHash` drives idempotency. `sources` is sorted by the schema,
    //     so two spellings of the same request hash the same and do not raise a
    //     false IDEMPOTENCY_KEY_REUSED conflict.
    // Re-parsing an already-parsed request changes nothing, so the API path is
    // unaffected.
    const request = createSearchSchema.parse(input);
    const requestHash = createHash('sha256').update(JSON.stringify(request)).digest('hex');
    return this.db.transaction(async (transaction) => {
      // 7.12: serialize search creation with profile saves, resume parses and
      // recomputations for this owner. Either the search exists before a
      // matching profile change (and that save enqueues its recompute) or it
      // snapshots the already-committed new profile - never a stale profile
      // with no recompute behind it.
      await transaction.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`);
      const id = randomUUID();
      const [profile] = await transaction
        .select()
        .from(tables.profiles)
        .where(eq(tables.profiles.ownerId, ownerId))
        .limit(1);
      // Snapshotted alongside the rest of the profile: the most recent
      // successfully-parsed resume's derived skills/titles/years, or null when
      // none exists. The SQL itself projects only the `derived` sub-key of the
      // parsed JSONB document - the raw resume text in `parsed.text` never
      // leaves Postgres for this query, let alone this process.
      const [latestResume] = await transaction
        .select({
          uploadId: tables.resumeResults.uploadId,
          derived: sql<DerivedResume | null>`${tables.resumeResults.parsed}->'derived'`,
        })
        .from(tables.resumeResults)
        .where(
          and(eq(tables.resumeResults.ownerId, ownerId), eq(tables.resumeResults.status, 'parsed')),
        )
        .orderBy(desc(tables.resumeResults.createdAt), desc(tables.resumeResults.uploadId))
        .limit(1);
      // Matching reads the owner's corrected view (Stage 7.02): field and
      // per-skill corrections shape the snapshot, never the raw parse alone.
      let derivedResume = latestResume?.derived ?? null;
      if (derivedResume && latestResume) {
        const fieldRows = await transaction
          .select({
            field: tables.resumeFieldCorrections.field,
            decision: tables.resumeFieldCorrections.decision,
            value: tables.resumeFieldCorrections.value,
          })
          .from(tables.resumeFieldCorrections)
          .where(
            and(
              eq(tables.resumeFieldCorrections.ownerId, ownerId),
              eq(tables.resumeFieldCorrections.uploadId, latestResume.uploadId),
            ),
          );
        const skillRows = await transaction
          .select({
            skill: tables.resumeSkillCorrections.skill,
            decision: tables.resumeSkillCorrections.decision,
            replacement: tables.resumeSkillCorrections.replacement,
          })
          .from(tables.resumeSkillCorrections)
          .where(
            and(
              eq(tables.resumeSkillCorrections.ownerId, ownerId),
              eq(tables.resumeSkillCorrections.uploadId, latestResume.uploadId),
            ),
          );
        derivedResume = applyAllResumeCorrections(
          derivedResume,
          resumeFieldCorrectionsSchema.parse(fieldRows),
          resumeSkillCorrectionsSchema.parse(skillRows),
        );
      }
      const inserted = await transaction
        .insert(tables.searches)
        .values({
          id,
          ownerId,
          request,
          matchingProfile: profile ? matchingProfile(profile.data, derivedResume) : null,
          profileRevision: profile?.revision ?? null,
          requestHash,
          idempotencyKey: key,
        })
        .onConflictDoNothing()
        .returning();
      if (!inserted[0]) {
        const [existing] = await transaction
          .select()
          .from(tables.searches)
          .where(
            and(eq(tables.searches.ownerId, ownerId), eq(tables.searches.idempotencyKey, key)),
          );
        if (!existing || existing.requestHash !== requestHash)
          throw new Conflict(
            'Idempotency key reused with different input',
            'IDEMPOTENCY_KEY_REUSED',
          );
        return existing;
      }
      if (
        request.useProfileTitles &&
        !inserted[0].matchingProfile?.preferences.titles.some(
          (title) => title.trim().length >= 2 && title.trim().length <= 160,
        )
      )
        throw new Conflict(
          'Save target roles before starting profile discovery',
          'MISSING_TARGET_ROLES',
        );
      const command: Command = {
        id: randomUUID(),
        type: 'search.collect',
        version: 1,
        aggregateId: id,
        ownerId,
        occurredAt: new Date().toISOString(),
        correlationId: id,
      };
      await transaction.insert(tables.outbox).values({ id: command.id, command });
      await transaction
        .insert(tables.events)
        .values({ id: randomUUID(), runId: id, ownerId, type: 'SearchQueued' });
      return inserted[0];
    });
  }

  /**
   * The latest parsed resume's derived data with the owner's field and skill
   * corrections applied, or null when there is no parsed resume (or its
   * stored derived data is null). `knownDerived` lets a caller that already
   * read the derived row skip re-reading it; settlement passes nothing so the
   * value is read inside its transaction, under the owner advisory lock.
   */
  private async correctedDerivedResume(
    query: (text: string, values: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>,
    ownerId: string,
    sourceUploadId: string | null,
    knownDerived?: DerivedResume | null,
  ): Promise<DerivedResume | null> {
    if (!sourceUploadId) return null;
    let derived = knownDerived;
    if (derived === undefined) {
      const resumeResult = await query(
        `SELECT parsed->'derived' AS derived FROM resume_results
         WHERE owner_id = $1 AND upload_id = $2 AND status = 'parsed'`,
        [ownerId, sourceUploadId],
      );
      derived = (resumeResult.rows[0]?.derived as DerivedResume | null | undefined) ?? null;
    }
    if (!derived) return null;
    // Sequential, not Promise.all: settlement passes one transaction client,
    // and a single pg client must not run concurrent queries.
    const fieldRows = await query(
      `SELECT field, decision, value FROM resume_field_corrections
       WHERE owner_id = $1 AND upload_id = $2`,
      [ownerId, sourceUploadId],
    );
    const skillRows = await query(
      `SELECT skill, decision, replacement FROM resume_skill_corrections
       WHERE owner_id = $1 AND upload_id = $2`,
      [ownerId, sourceUploadId],
    );
    return applyAllResumeCorrections(
      derived,
      resumeFieldCorrectionsSchema.parse(fieldRows.rows),
      resumeSkillCorrectionsSchema.parse(skillRows.rows),
    );
  }

  /**
   * Current owner-scoped scoring inputs and stored jobs for the recomputation
   * worker (resume parse and, since 7.12, profile/preference edits). Each
   * search is rescored against the CURRENT saved profile plus the latest
   * derived resume, stamped with the current profile revision - not the
   * snapshot stored when the search was created, which is exactly what a
   * profile edit makes stale. Only when no profile exists does a search
   * keep its stored snapshot and revision.
   */
  async resumeRecomputeSnapshot(ownerId: string) {
    const resumeResult = await this.pool.query<{
      uploadId: string;
      derived: DerivedResume | null;
    }>(
      `SELECT upload_id AS "uploadId", parsed->'derived' AS derived FROM resume_results
         WHERE owner_id = $1 AND status = 'parsed' ORDER BY created_at DESC, upload_id DESC LIMIT 1`,
      [ownerId],
    );
    const sourceUploadId = resumeResult.rows[0]?.uploadId ?? null;
    // Rescore against the corrected view, exactly as search creation snapshots
    // it (Stage 7.02); the raw parse alone never drives matching.
    const derived = await this.correctedDerivedResume(
      (text, values) => this.pool.query(text, values),
      ownerId,
      sourceUploadId,
      resumeResult.rows[0]?.derived ?? null,
    );
    const profileResult = await this.pool.query<{
      revision: number;
      profile: Parameters<typeof matchingProfile>[0];
    }>(`SELECT revision, data AS profile FROM candidate_profiles WHERE owner_id = $1`, [ownerId]);
    // A stored profile that no longer parses cannot build a matching
    // snapshot; fall back to each search's stored snapshot rather than
    // failing every recompute for the owner.
    const storedProfile = profileResult.rows[0] ?? null;
    const parsedProfile = storedProfile
      ? writableProfileSchema.safeParse(storedProfile.profile)
      : null;
    const currentProfile =
      storedProfile && parsedProfile?.success
        ? { revision: storedProfile.revision, profile: parsedProfile.data }
        : null;
    const searches = await this.pool.query<{
      id: string;
      createdAt: Date;
      status: 'queued' | 'running' | 'completed' | 'partial';
      profileRevision: number | null;
      matchingProfile: MatchingProfile | null;
    }>(
      `SELECT id, created_at AS "createdAt", status, profile_revision AS "profileRevision",
              matching_profile AS "matchingProfile" FROM search_runs
       WHERE owner_id = $1 AND status IN ('queued', 'running', 'completed', 'partial')
       ORDER BY created_at, id`,
      [ownerId],
    );
    if (searches.rows.length === 0) return { sourceUploadId, searches: [] };
    const jobs = await this.pool.query<{
      runId: string;
      fingerprint: string;
      data: CollectedJob;
    }>(
      `SELECT run_id AS "runId", fingerprint, data FROM search_jobs
       WHERE owner_id = $1 AND run_id = ANY($2::uuid[]) ORDER BY run_id, fingerprint`,
      [ownerId, searches.rows.map((search) => search.id)],
    );
    const jobsByRun = new Map<string, typeof jobs.rows>();
    for (const job of jobs.rows) {
      const runJobs = jobsByRun.get(job.runId) ?? [];
      runJobs.push(job);
      jobsByRun.set(job.runId, runJobs);
    }
    return {
      sourceUploadId,
      searches: searches.rows.map((search) => ({
        ...search,
        ...(currentProfile
          ? {
              profileRevision: currentProfile.revision,
              matchingProfile: matchingProfile(currentProfile.profile, derived),
            }
          : {
              matchingProfile: search.matchingProfile
                ? { ...search.matchingProfile, derived }
                : null,
            }),
        jobs: jobsByRun.get(search.id) ?? [],
      })),
    };
  }

  /** Applies a fully computed resume refresh only while its durable command lease is current. */
  async completeResumeRecompute(
    command: Command,
    fence: number,
    result: {
      sourceUploadId: string | null;
      searches: Array<{
        id: string;
        profileRevision: number | null;
        matchingProfile: MatchingProfile | null;
        jobs: Array<{ fingerprint: string; match: unknown }>;
      }>;
    },
  ) {
    if (command.type !== 'search.recompute') throw new Conflict('Unsupported recompute type');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Match the lock used by successful parse settlement. The snapshot may have gone stale
      // while jobs were rescored, so retry it if a newer parsed resume committed in the meantime.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [command.ownerId]);
      const latestResume = await client.query<{ uploadId: string }>(
        `SELECT upload_id AS "uploadId" FROM resume_results
         WHERE owner_id = $1 AND status = 'parsed' ORDER BY created_at DESC, upload_id DESC LIMIT 1`,
        [command.ownerId],
      );
      if ((latestResume.rows[0]?.uploadId ?? null) !== result.sourceUploadId) {
        await client.query('ROLLBACK');
        return false;
      }
      // Corrections have no revision of their own, so the derived resume the
      // result was scored against is compared with the owner's current
      // corrected view (read under the same advisory lock correction saves
      // take). Without this, a correction's own recompute could settle first
      // and an older in-flight recompute would then overwrite its matches
      // with pre-correction scores and nothing would rescore them again.
      const currentDerived =
        result.searches.length > 0
          ? await this.correctedDerivedResume(
              (text, values) => client.query(text, values),
              command.ownerId,
              result.sourceUploadId,
            )
          : null;
      if (
        result.searches.some(
          (search) =>
            search.matchingProfile &&
            !isDeepStrictEqual(search.matchingProfile.derived, currentDerived),
        )
      ) {
        await client.query('ROLLBACK');
        return false;
      }
      // 7.12: refuse a result computed against a superseded profile revision.
      // The save that moved the revision enqueued its own recompute in the
      // same transaction, so the newer command wins and this stale attempt
      // changes nothing. With no saved profile there is nothing newer, and
      // the stored-snapshot result may still settle.
      const currentProfile = await client.query<{ revision: number; profile: unknown }>(
        'SELECT revision, data AS profile FROM candidate_profiles WHERE owner_id = $1',
        [command.ownerId],
      );
      // Mirror the snapshot: an unparsable stored profile falls back to the
      // stored search snapshots, so it must not also block their settlement.
      const parsedCurrentProfile = currentProfile.rows[0]
        ? writableProfileSchema.safeParse(currentProfile.rows[0].profile)
        : null;
      const currentRevision =
        currentProfile.rows[0] && parsedCurrentProfile?.success
          ? currentProfile.rows[0].revision
          : null;
      if (
        currentRevision !== null &&
        result.searches.some((search) => search.profileRevision !== currentRevision)
      ) {
        await client.query('ROLLBACK');
        return false;
      }
      // The revision label alone is not the fence: a result stamped with the
      // current revision but scored against different matching inputs (a torn
      // snapshot, or a matching-relevant write that moved the data without
      // moving the label the result carries) must not settle over the newer
      // inputs. Rebuild the exact snapshot the worker should have scored
      // against - current profile plus current corrected derived resume, the
      // same construction `resumeRecomputeSnapshot` uses - and refuse any
      // search whose stored snapshot differs. The handler re-snapshots, so
      // the newest inputs win instead of this attempt.
      if (currentRevision !== null && parsedCurrentProfile?.success) {
        const expectedMatchingProfile = matchingProfile(parsedCurrentProfile.data, currentDerived);
        if (
          result.searches.some(
            (search) => !isDeepStrictEqual(search.matchingProfile, expectedMatchingProfile),
          )
        ) {
          await client.query('ROLLBACK');
          return false;
        }
      }
      // Per-run fence, for the paths the owner-level checks cannot see (no
      // saved profile, or a stored profile that no longer parses, so
      // `currentRevision` is null): a run already stamped with a newer
      // profile revision than this result carries was refreshed by a newer
      // recompute, and settling would downgrade its revision and overwrite
      // its matches with older-scored ones. Refuse the whole attempt; the
      // handler re-snapshots at the newest revision.
      if (result.searches.length > 0) {
        const downgraded = await client.query(
          `SELECT 1 FROM search_runs r
           JOIN jsonb_to_recordset($2::jsonb) AS x(id uuid, profile_revision integer)
             ON x.id = r.id
           WHERE r.owner_id = $1 AND r.profile_revision IS NOT NULL
             AND (x.profile_revision IS NULL OR x.profile_revision < r.profile_revision)
           LIMIT 1`,
          [
            command.ownerId,
            JSON.stringify(
              result.searches.map((search) => ({
                id: search.id,
                profile_revision: search.profileRevision,
              })),
            ),
          ],
        );
        if (downgraded.rows.length > 0) {
          await client.query('ROLLBACK');
          return false;
        }
      }
      const owned = await client.query(
        `UPDATE command_executions SET status = 'completed'
         WHERE id = $1 AND fence = $2 AND status = 'running' AND lease_until > now()
         AND EXISTS (SELECT 1 FROM outbox_events WHERE id = $1 AND command = $3::jsonb)
         RETURNING id`,
        [command.id, fence, JSON.stringify(command)],
      );
      if (!owned.rowCount) {
        await rollback(client);
        return false;
      }
      // A joined update needs at most one input per target. Validate before writing projections.
      const runIds = new Set<string>();
      const searches = result.searches.map((search) => {
        if (runIds.has(search.id)) throw new Conflict('Duplicate recompute run');
        runIds.add(search.id);
        const fingerprints = new Set<string>();
        return {
          id: search.id,
          profile_revision: search.profileRevision,
          matching_profile: search.matchingProfile,
          jobs: search.jobs.map(({ fingerprint, match }) => {
            if (fingerprints.has(fingerprint)) throw new Conflict('Duplicate recompute job');
            fingerprints.add(fingerprint);
            return { fingerprint, match: match == null ? null : matchBreakdownSchema.parse(match) };
          }),
        };
      });
      await client.query(
        `WITH incoming_runs AS MATERIALIZED (
           SELECT * FROM jsonb_to_recordset($2::jsonb)
             AS x(id uuid, profile_revision integer, matching_profile jsonb, jobs jsonb)
         ), updated_runs AS (
           UPDATE search_runs r SET matching_profile = COALESCE(x.matching_profile, 'null'::jsonb),
             profile_revision = x.profile_revision
           FROM incoming_runs x
           WHERE r.id = x.id AND r.owner_id = $1
             AND r.status IN ('queued', 'running', 'completed', 'partial')
           RETURNING r.id
         ), incoming_jobs AS (
           SELECT x.id AS run_id, j.fingerprint, COALESCE(j.match, 'null'::jsonb) AS match
           FROM incoming_runs x JOIN updated_runs u ON u.id = x.id
           CROSS JOIN LATERAL jsonb_to_recordset(x.jobs) AS j(fingerprint text, match jsonb)
         ), updated_jobs AS (
           UPDATE search_jobs j SET data = jsonb_set(j.data, '{match}', x.match, true)
           FROM incoming_jobs x
           WHERE j.owner_id = $1 AND j.run_id = x.run_id AND j.fingerprint = x.fingerprint
           RETURNING j.run_id, j.fingerprint, x.match
         ), affected AS (
           SELECT DISTINCT fingerprint FROM updated_jobs
         ), latest AS (
           SELECT DISTINCT ON (j.fingerprint) j.fingerprint, r.id
           FROM affected a JOIN search_jobs j ON j.fingerprint = a.fingerprint AND j.owner_id = $1
           JOIN search_runs r ON r.id = j.run_id AND r.owner_id = j.owner_id
           WHERE r.status IN ('completed', 'partial')
           ORDER BY j.fingerprint, r.created_at DESC, r.id DESC
         )
         UPDATE saved_leads l SET data = jsonb_set(l.data, '{match}', j.match, true)
         FROM updated_jobs j JOIN latest r ON r.fingerprint = j.fingerprint AND r.id = j.run_id
         WHERE l.owner_id = $1 AND l.fingerprint = j.fingerprint`,
        [command.ownerId, JSON.stringify(searches)],
      );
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
   * Lightweight cancellation probe (8.09): true only when the owner's run
   * is marked `cancelled`. The search worker polls this while collecting
   * so a candidate cancellation aborts in-flight provider requests
   * promptly instead of waiting out source timeouts. Ownership is part
   * of the query, so another owner's run reads as not cancelled.
   */
  async isSearchCancelled(ownerId: string, id: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT 1 FROM search_runs WHERE id = $1 AND owner_id = $2 AND status = 'cancelled'`,
      [id, ownerId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /** The run if it belongs to `ownerId`, otherwise undefined; ownership is part of the query. */
  async getSearch(ownerId: string, id: string) {
    return this.db.query.searches.findFirst({
      where: and(eq(tables.searches.ownerId, ownerId), eq(tables.searches.id, id)),
    });
  }

  /**
   * Cancels a queued or running search owned by `ownerId`. In one transaction it marks the command
   * execution completed and bumps its fence, so a worker still holding the old fence cannot settle,
   * then sets the run to `cancelled`. Returns the current run, or undefined if not owned.
   */
  async cancelSearch(ownerId: string, id: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owned = await client.query(
        'SELECT id FROM search_runs WHERE id = $1 AND owner_id = $2',
        [id, ownerId],
      );
      if (!owned.rowCount) {
        await rollback(client);
        return undefined;
      }
      const commands = await client.query<{ id: string }>(
        `SELECT id FROM outbox_events WHERE command->>'aggregateId' = $1
        AND command->>'ownerId' = $2 AND command->>'type' = 'search.collect'`,
        [id, ownerId],
      );
      if (commands.rows.length !== 1) throw new Conflict('Search command missing');
      await client.query(
        `INSERT INTO command_executions (id, status, fence, attempts, lease_until)
        VALUES ($1, 'completed', 1, 0, now())
        ON CONFLICT (id) DO UPDATE SET status = 'completed',
          fence = command_executions.fence + 1, lease_until = now()
        WHERE command_executions.status = 'running'`,
        [commands.rows[0]!.id],
      );
      const updated = await client.query(
        `UPDATE search_runs SET status = 'cancelled'
        WHERE id = $1 AND owner_id = $2 AND status IN ('queued', 'running') RETURNING id`,
        [id, ownerId],
      );
      if (!updated.rowCount) {
        await rollback(client);
        return this.getSearch(ownerId, id);
      }
      await client.query(
        `INSERT INTO run_events (id, run_id, owner_id, type) VALUES ($1, $2, $3, 'SearchCancelled')`,
        [randomUUID(), id, ownerId],
      );
      await client.query('COMMIT');
      return this.getSearch(ownerId, id);
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Deletes one settled search run owned by `ownerId` (8.05 search-history
   * delete), with its `search_jobs` (job feedback cascades from them) and
   * `run_events` — both hold `ON DELETE no action` foreign keys to
   * `search_runs`, so children go first in one transaction, exactly as the
   * retention job does. Saved leads are untouched: a lead stores its own
   * data snapshot, not a foreign key to `search_jobs`. Returns false when
   * the run is not the owner's (the API answers 404). A queued/running run
   * is refused with a `SEARCH_STILL_ACTIVE` conflict (409) — cancel it
   * first — as is a settled run whose outbox command is still unpublished
   * or running, so a worker can never settle into a deleted run.
   */
  async deleteSearch(ownerId: string, id: string): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owned = await client.query<{ status: string }>(
        'SELECT status FROM search_runs WHERE id = $1 AND owner_id = $2 FOR UPDATE',
        [id, ownerId],
      );
      if (!owned.rowCount) {
        await rollback(client);
        return false;
      }
      if (['queued', 'running'].includes(owned.rows[0]!.status))
        throw new Conflict('Cancel the search before deleting it', 'SEARCH_STILL_ACTIVE');
      const pending = await client.query(
        `SELECT 1 FROM outbox_events o
         LEFT JOIN command_executions e ON e.id = o.id
         WHERE o.command->>'aggregateId' = $1 AND o.command->>'ownerId' = $2
         AND (o.published_at IS NULL OR e.status = 'running')`,
        [id, ownerId],
      );
      if (pending.rowCount)
        throw new Conflict('Search is still being processed', 'SEARCH_STILL_ACTIVE');
      await client.query('DELETE FROM search_jobs WHERE owner_id = $1 AND run_id = $2', [
        ownerId,
        id,
      ]);
      await client.query('DELETE FROM run_events WHERE owner_id = $1 AND run_id = $2', [
        ownerId,
        id,
      ]);
      await client.query('DELETE FROM search_runs WHERE owner_id = $1 AND id = $2', [ownerId, id]);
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
   * Clears the owner's settled search history (8.05): every completed,
   * partial, failed or cancelled run, with the same child-first deletion
   * and outbox guard as `deleteSearch`. Queued/running runs and runs with
   * an unpublished or running command are kept, never silently dropped;
   * the return value is how many runs were actually deleted.
   */
  async clearSearchHistory(ownerId: string): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // One eligibility rule for all three deletes (see the retention job):
      // defining it twice is how a jobs delete once ran on a looser rule
      // than the runs delete.
      const eligibleRunsCte = `
        eligible_runs AS (
          SELECT r.id FROM search_runs r
          WHERE r.owner_id = $1
          AND r.status IN ('completed', 'partial', 'failed', 'cancelled')
          AND NOT EXISTS (
            SELECT 1 FROM outbox_events o
            LEFT JOIN command_executions e ON e.id = o.id
            WHERE o.command->>'aggregateId' = r.id::text
            AND (o.published_at IS NULL OR e.status = 'running')
          )
        )`;
      await client.query(
        `WITH ${eligibleRunsCte}
         DELETE FROM search_jobs WHERE owner_id = $1 AND run_id IN (SELECT id FROM eligible_runs)`,
        [ownerId],
      );
      await client.query(
        `WITH ${eligibleRunsCte}
         DELETE FROM run_events WHERE owner_id = $1 AND run_id IN (SELECT id FROM eligible_runs)`,
        [ownerId],
      );
      const runs = await client.query(
        `WITH ${eligibleRunsCte}
         DELETE FROM search_runs WHERE owner_id = $1 AND id IN (SELECT id FROM eligible_runs)`,
        [ownerId],
      );
      await client.query('COMMIT');
      return runs.rowCount ?? 0;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Outbox rows the publisher should send: never published, or published more than two minutes ago
   * with no execution that is finished or still leased (a lost or dropped message). Oldest first, 20 at a time.
   */
  async unpublished(types?: readonly Command['type'][], excludeIds: readonly string[] = []) {
    if (types?.length === 0) return [];
    return this.db
      .select()
      .from(tables.outbox)
      .where(
        and(
          types ? inArray(sql<string>`${tables.outbox.command}->>'type'`, [...types]) : undefined,
          excludeIds.length
            ? sql`${tables.outbox.id} NOT IN (${sql.join(
                excludeIds.map((id) => sql`${id}::uuid`),
                sql`, `,
              )})`
            : undefined,
          or(
            isNull(tables.outbox.publishedAt),
            and(
              lt(tables.outbox.publishedAt, new Date(Date.now() - 120_000)),
              sql`NOT EXISTS (SELECT 1 FROM command_executions WHERE command_executions.id = ${tables.outbox.id}
        AND (status IN ('completed', 'failed') OR lease_until > now()))`,
            ),
          ),
        ),
      )
      .orderBy(tables.outbox.createdAt)
      .limit(20);
  }

  /**
   * Operational backlog signal: durable work waiting to be published, work
   * currently leased, and leases that expired without settling. Expired leases
   * are redelivered, but a persistent count means execution is not progressing.
   */
  async backlog() {
    const { rows } = await this.pool.query<{
      unpublished: string;
      running: string;
      expired: string;
      oldest_seconds: string | null;
      oldest_running_seconds: string | null;
    }>(
      `SELECT
         count(*) FILTER (WHERE o.published_at IS NULL) AS unpublished,
         count(*) FILTER (WHERE e.status = 'running') AS running,
         count(*) FILTER (WHERE e.status = 'running' AND e.lease_until < now()) AS expired,
         max(extract(epoch FROM now() - o.created_at)) FILTER (WHERE o.published_at IS NULL)
           AS oldest_seconds,
         max(extract(epoch FROM now() - o.created_at)) FILTER (WHERE e.status = 'running')
           AS oldest_running_seconds
       FROM outbox_events o
       LEFT JOIN command_executions e ON e.id = o.id`,
    );
    const row = rows[0];
    return {
      unpublished: Number(row?.unpublished ?? 0),
      running: Number(row?.running ?? 0),
      expiredLeases: Number(row?.expired ?? 0),
      oldestUnpublishedSeconds: row?.oldest_seconds === null ? null : Number(row?.oldest_seconds),
      oldestRunningSeconds:
        row?.oldest_running_seconds == null ? null : Number(row.oldest_running_seconds),
    };
  }

  /** Marks an outbox row as sent. Publishing is at-least-once; consumers de-duplicate through fences. */
  async published(id: string) {
    await this.db
      .update(tables.outbox)
      .set({ publishedAt: new Date() })
      .where(eq(tables.outbox.id, id));
  }

  /**
   * The last `limit` recorded outcomes for one source, most recent first,
   * across every user - a source silently returning nothing is a job-board
   * change, not a per-user fact, so this looks system-wide rather than
   * scoping to whoever happened to run the search that noticed it.
   */
  async recentSourceStatuses(source: string, limit = 5): Promise<string[]> {
    const { rows } = await this.pool.query<{ status: string }>(
      `SELECT elem->>'status' AS status
       FROM search_runs, jsonb_array_elements(source_outcomes) elem
       WHERE source_outcomes IS NOT NULL AND elem->>'source' = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [source, limit],
    );
    return rows.map((row) => row.status);
  }

  /**
   * The last `limit` recorded outcomes for one source, most recent first,
   * across every user, with error codes and run times - the history the
   * source-suspension policy (5.15) is derived from. The limit is generous
   * because permission-pending and suspended records are skipped by the
   * policy and must not crowd real failures out of the window.
   */
  async recentSourceOutcomes(source: string, limit = 25): Promise<RecentSourceOutcome[]> {
    const { rows } = await this.pool.query<{
      status: string;
      errorCode: string | null;
      createdAt: Date;
    }>(
      `SELECT elem->>'status' AS status, elem->>'errorCode' AS "errorCode",
              created_at AS "createdAt"
       FROM search_runs, jsonb_array_elements(source_outcomes) elem
       WHERE source_outcomes IS NOT NULL AND elem->>'source' = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      [source, limit],
    );
    return rows;
  }

  /** The durable command for an id, used by consumers to check a queue message against stored state. */
  async command(id: string) {
    const record = await this.db.query.outbox.findFirst({ where: eq(tables.outbox.id, id) });
    return record?.command;
  }

  /** `running`, `completed` or `failed` for a command, or undefined if it has never been claimed. */
  async executionStatus(id: string) {
    const record = await this.db.query.executions.findFirst({
      where: eq(tables.executions.id, id),
    });
    return record?.status;
  }

  /** Extends the lease for the holder of `fence`. False means the lease expired or was taken over, so the caller must stop. */
  async renew(id: string, fence: number, leaseSeconds = 60) {
    const result = await this.pool.query(
      `UPDATE command_executions
      SET lease_until = now() + $3 * interval '1 second'
      WHERE id = $1 AND fence = $2 AND status = 'running' AND lease_until > now()
      RETURNING id`,
      [id, fence, leaseSeconds],
    );
    return result.rowCount === 1;
  }

  /** Expires the lease immediately so another worker can claim the command. Only the current fence holder has effect. */
  async release(id: string, fence: number) {
    await this.pool.query(
      `UPDATE command_executions SET lease_until = now()
      WHERE id = $1 AND fence = $2 AND status = 'running'`,
      [id, fence],
    );
  }

  /**
   * Takes the lease on a command. Returns the new fence (attempt counter), or null when the command
   * is already finished or another worker holds an unexpired lease. A takeover increments the fence,
   * which invalidates the previous holder's `renew` and `settle`.
   */
  async claim(id: string, leaseSeconds = 60): Promise<number | null> {
    const result = await this.pool.query<{ fence: number }>(
      `
      INSERT INTO command_executions (id, status, fence, lease_until, attempts)
      SELECT id, 'running', 1, now() + $2 * interval '1 second', 1
      FROM outbox_events WHERE id = $1
      ON CONFLICT (id) DO UPDATE SET fence = command_executions.fence + 1,
        attempts = command_executions.attempts + 1, status = 'running',
        lease_until = now() + $2 * interval '1 second'
      WHERE command_executions.status = 'running' AND command_executions.lease_until < now()
      RETURNING fence`,
      [id, leaseSeconds],
    );
    return result.rows[0]?.fence ?? null;
  }

  /** Moves the run from queued to running if `fence` still owns a live lease on this exact command. False if ownership was lost. */
  async startSearch(command: Command, fence: number): Promise<boolean> {
    if (command.type !== 'search.collect') throw new Conflict('Unsupported start type');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owned = await client.query(
        `SELECT id FROM command_executions WHERE id = $1 AND fence = $2 AND status = 'running'
         AND lease_until > now() AND EXISTS (SELECT 1 FROM outbox_events WHERE id = $1 AND command = $3::jsonb)
         FOR UPDATE`,
        [command.id, fence, JSON.stringify(command)],
      );
      if (!owned.rowCount) {
        await rollback(client);
        return false;
      }
      const updated = await client.query(
        `UPDATE search_runs SET status = 'running' WHERE id = $1 AND owner_id = $2 AND status = 'queued' RETURNING id`,
        [command.aggregateId, command.ownerId],
      );
      if (updated.rowCount) {
        await client.query(
          "INSERT INTO run_events (id, run_id, owner_id, type) VALUES ($1, $2, $3, 'SearchStarted')",
          [randomUUID(), command.aggregateId, command.ownerId],
        );
      } else {
        const active = await client.query(
          "SELECT id FROM search_runs WHERE id = $1 AND owner_id = $2 AND status = 'running'",
          [command.aggregateId, command.ownerId],
        );
        if (!active.rowCount) throw new Conflict('Search cannot start');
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

  /** Settles the command and stores jobs as `completed`. */
  async complete(
    command: Command,
    fence: number,
    jobs: CollectedJobInput[] = [],
  ): Promise<boolean> {
    return this.settle(command, fence, jobs, 'completed');
  }

  /** Settles the command as `failed` with no jobs. Returns false if the lease or fence was lost. */
  async fail(command: Command, fence: number) {
    if (command.type === 'search.recompute') {
      const result = await this.pool.query(
        `UPDATE command_executions SET status = 'failed'
         WHERE id = $1 AND fence = $2 AND status = 'running' AND lease_until > now()
         AND EXISTS (SELECT 1 FROM outbox_events WHERE id = $1 AND command = $3::jsonb)
         RETURNING id`,
        [command.id, fence, JSON.stringify(command)],
      );
      return result.rowCount === 1;
    }
    return this.settle(command, fence, [], 'failed');
  }

  /**
   * Settles a run with per-source outcomes. Throws `Conflict` unless every job matches an outcome
   * that accepted jobs for its source. The run status (`completed`, `partial`, `failed`) is derived
   * from the outcomes.
   */
  async completeCollection(
    command: Command,
    fence: number,
    jobs: CollectedJobInput[],
    sourceOutcomes: SourceOutcome[],
    expectedResumeDerived?: DerivedResume | null,
    expectedProfileRevision?: number | null,
  ) {
    const validated = collectedJobsSchema.parse(jobs);
    const outcomes = sourceOutcomesSchema.parse(sourceOutcomes);
    if (
      outcomes.some(
        (outcome) =>
          validated.filter((job) => job.source === outcome.source).length > outcome.accepted,
      ) ||
      validated.some(
        (job) => !outcomes.some((outcome) => outcome.source === job.source && outcome.accepted > 0),
      ) ||
      validated.some((job) =>
        job.sourceLinks?.some(
          (link) =>
            !outcomes.some((outcome) => outcome.source === link.source && outcome.accepted > 0),
        ),
      )
    )
      throw new Conflict('Jobs do not match source outcomes');
    return this.settle(
      command,
      fence,
      validated,
      collectionStatus(validated, outcomes),
      outcomes,
      expectedResumeDerived,
      expectedProfileRevision,
    );
  }

  /**
   * Inserts collected jobs for a run, refreshing the stored payload when the
   * same fingerprint arrives again (incremental per-source results first, the
   * final deduplicated set at settlement). A sighting is recorded only on the
   * first insert, in the same transaction as the job itself.
   */
  private async insertCollectedJobs(
    client: {
      query: (
        text: string,
        params?: unknown[],
      ) => Promise<{ rows: never[]; rowCount: number | null }>;
    },
    command: Command,
    jobs: CollectedJobInput[],
  ) {
    // Within one batch the first occurrence of a fingerprint wins: a duplicate
    // row in the same collection must not overwrite the stored payload or
    // posting metadata. A later call (settlement over partial rows) still
    // refreshes via the upsert below.
    const seen = new Set<string>();
    for (const job of jobs) {
      if (seen.has(job.fingerprint)) continue;
      seen.add(job.fingerprint);
      const inserted = (await client.query(
        `INSERT INTO search_jobs (id, run_id, owner_id, fingerprint, data)
        VALUES ($1, $2, $3, $4, $5::jsonb)
        ON CONFLICT (run_id, fingerprint) DO UPDATE SET data = EXCLUDED.data
        RETURNING (xmax = 0) AS inserted`,
        [randomUUID(), command.aggregateId, command.ownerId, job.fingerprint, JSON.stringify(job)],
      )) as { rows: Array<{ inserted: boolean }> };
      if (!inserted.rows[0]?.inserted) continue;
      // Seen-at is the run's creation time, not insertion time: a reordered
      // batch (an older run settling after a newer one on redelivery) must
      // not regress title/company/last_run_id to its stale copy. Descriptive
      // fields only move forward; first_seen/first_posted only move back to
      // the earliest evidence.
      await client.query(
        `INSERT INTO job_sightings
           (owner_id, fingerprint, title, company, first_seen_at, last_seen_at,
            first_posted_at, last_posted_at, last_run_id)
         VALUES ($1, $2, $3, $4,
           COALESCE((SELECT created_at FROM search_runs WHERE id = $6), now()),
           COALESCE((SELECT created_at FROM search_runs WHERE id = $6), now()),
           $5, $5, $6)
         ON CONFLICT (owner_id, fingerprint) DO UPDATE SET
           first_seen_at = LEAST(job_sightings.first_seen_at, EXCLUDED.first_seen_at),
           last_seen_at = GREATEST(job_sightings.last_seen_at, EXCLUDED.last_seen_at),
           sightings = job_sightings.sightings + 1,
           title = CASE WHEN EXCLUDED.last_seen_at >= job_sightings.last_seen_at
                        THEN EXCLUDED.title ELSE job_sightings.title END,
           company = CASE WHEN EXCLUDED.last_seen_at >= job_sightings.last_seen_at
                          THEN EXCLUDED.company ELSE job_sightings.company END,
           first_posted_at = CASE
             WHEN EXCLUDED.first_seen_at < job_sightings.first_seen_at
               THEN EXCLUDED.first_posted_at
             ELSE job_sightings.first_posted_at END,
           last_posted_at = GREATEST(EXCLUDED.last_posted_at, job_sightings.last_posted_at),
           repost_count = job_sightings.repost_count + CASE
             WHEN EXCLUDED.last_posted_at IS NOT NULL
              AND job_sightings.last_posted_at IS NOT NULL
              AND EXCLUDED.last_posted_at > job_sightings.last_posted_at
             THEN 1 ELSE 0 END,
           last_run_id = CASE WHEN EXCLUDED.last_seen_at >= job_sightings.last_seen_at
                              THEN EXCLUDED.last_run_id ELSE job_sightings.last_run_id END`,
        [
          command.ownerId,
          job.fingerprint,
          job.title,
          job.company,
          job.postedAt,
          command.aggregateId,
        ],
      );
    }
  }

  /**
   * Incremental results (8.07): persists one finished source's jobs while the
   * run is still running, so polling clients see them before settlement.
   * Fence-checked like settlement; returns false, changing nothing, if the
   * lease or fence was lost or the run is no longer running. The final
   * settlement upserts the deduplicated set over these rows.
   */
  async appendPartialCollection(
    command: Command,
    fence: number,
    jobs: CollectedJobInput[],
    outcome: SourceOutcome,
  ): Promise<boolean> {
    const validated = collectedJobsSchema.parse(jobs);
    const parsedOutcome = sourceOutcomeSchema.parse(outcome);
    if (command.type !== 'search.collect') throw new Conflict('Unsupported partial type');
    if (validated.some((job) => job.source !== parsedOutcome.source))
      throw new Conflict('Partial jobs do not match source outcome');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owned = await client.query(
        `SELECT id FROM command_executions WHERE id = $1 AND fence = $2 AND status = 'running'
         AND lease_until > now() AND EXISTS (SELECT 1 FROM outbox_events WHERE id = $1 AND command = $3::jsonb)
         FOR UPDATE`,
        [command.id, fence, JSON.stringify(command)],
      );
      if (!owned.rowCount) {
        await rollback(client);
        return false;
      }
      const run = await client.query<{ sourceOutcomes: SourceOutcome[] | null }>(
        `SELECT source_outcomes AS "sourceOutcomes" FROM search_runs
         WHERE id = $1 AND owner_id = $2 AND status = 'running' FOR UPDATE`,
        [command.aggregateId, command.ownerId],
      );
      if (!run.rowCount) {
        await rollback(client);
        return false;
      }
      await this.insertCollectedJobs(client, command, validated);
      const outcomes = [
        ...(run.rows[0]!.sourceOutcomes ?? []).filter(
          (existing) => existing.source !== parsedOutcome.source,
        ),
        parsedOutcome,
      ];
      await client.query(
        `UPDATE search_runs SET source_outcomes = $3::jsonb WHERE id = $1 AND owner_id = $2`,
        [command.aggregateId, command.ownerId, JSON.stringify(outcomes)],
      );
      // A retried attempt re-runs the source and appends again: jobs upsert
      // and the stored outcome is replaced above, so the progress event must
      // be idempotent too. An identical event for this run is a redelivery,
      // not a new fact, and is not recorded twice; a changed outcome (the
      // retry found more, or failed where the first attempt succeeded) is a
      // new fact and still records, with later events winning on read.
      await client.query(
        `INSERT INTO run_events (id, run_id, owner_id, type, detail)
         SELECT $1, $2, $3, 'SearchSourceCompleted', $4::jsonb
         WHERE NOT EXISTS (
           SELECT 1 FROM run_events
           WHERE run_id = $2 AND owner_id = $3 AND type = 'SearchSourceCompleted'
             AND detail = $4::jsonb
         )`,
        [
          randomUUID(),
          command.aggregateId,
          command.ownerId,
          JSON.stringify(sourceProgressFromOutcome(parsedOutcome)),
        ],
      );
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
   * Per-source progress (8.06): records that one source started, under the
   * same fence and running-run checks as incremental persistence. Returns
   * false, changing nothing, if the lease or fence was lost or the run is
   * no longer running. The detail carries only the source id and state.
   */
  async recordSourceStarted(
    command: Command,
    fence: number,
    source: SourceOutcome['source'],
  ): Promise<boolean> {
    if (command.type !== 'search.collect') throw new Conflict('Unsupported progress type');
    const detail = sourceProgressDetailSchema.parse({ source, state: 'started' });
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owned = await client.query(
        `SELECT id FROM command_executions WHERE id = $1 AND fence = $2 AND status = 'running'
         AND lease_until > now() AND EXISTS (SELECT 1 FROM outbox_events WHERE id = $1 AND command = $3::jsonb)
         FOR UPDATE`,
        [command.id, fence, JSON.stringify(command)],
      );
      if (!owned.rowCount) {
        await rollback(client);
        return false;
      }
      const run = await client.query(
        `SELECT id FROM search_runs WHERE id = $1 AND owner_id = $2 AND status = 'running' FOR UPDATE`,
        [command.aggregateId, command.ownerId],
      );
      if (!run.rowCount) {
        await rollback(client);
        return false;
      }
      // Same idempotency as the completion event: a retried attempt starts
      // the source again, but the run's event log records that start once.
      await client.query(
        `INSERT INTO run_events (id, run_id, owner_id, type, detail)
         SELECT $1, $2, $3, 'SearchSourceStarted', $4::jsonb
         WHERE NOT EXISTS (
           SELECT 1 FROM run_events
           WHERE run_id = $2 AND owner_id = $3 AND type = 'SearchSourceStarted'
             AND detail = $4::jsonb
         )`,
        [randomUUID(), command.aggregateId, command.ownerId, JSON.stringify(detail)],
      );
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
   * Single completion path. One transaction checks the fence and live lease and that the stored
   * command is identical, updates the run, inserts jobs (idempotent per run and fingerprint),
   * upserts sightings and writes the run event. Returns false, changing nothing, if ownership was lost.
   */
  private async settle(
    command: Command,
    fence: number,
    jobs: CollectedJobInput[],
    status: 'completed' | 'partial' | 'failed',
    outcomes: SourceOutcome[] | null = null,
    expectedResumeDerived?: DerivedResume | null,
    expectedProfileRevision?: number | null,
  ): Promise<boolean> {
    const validated = collectedJobsSchema.parse(jobs);
    if (command.type !== 'search.collect') throw new Conflict('Unsupported completion type');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (command.type === 'search.collect') {
        // Serialize collection settlement with resume parses and recomputations. If the worker
        // collected against an older resume or profile revision, persist a
        // compensating recompute in this transaction. The profile check is
        // not redundant with the recompute a profile save enqueues: that
        // recompute can settle before these jobs exist (it snapshots a
        // queued/running run with no jobs yet and stamps the new revision
        // on it), after which settlement would insert jobs scored against
        // the old profile under the new revision and nothing would ever
        // rescore them. `undefined` means the caller did not snapshot a
        // revision (legacy/internal callers); `null` means the run was
        // collected with no saved profile, so a first profile created
        // mid-collection also owes a recompute.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [command.ownerId]);
        if (expectedResumeDerived !== undefined || expectedProfileRevision !== undefined) {
          const latestResume = await client.query<{
            uploadId: string;
            derived: DerivedResume | null;
          }>(
            `SELECT upload_id AS "uploadId", parsed->'derived' AS derived FROM resume_results
             WHERE owner_id = $1 AND status = 'parsed'
             ORDER BY created_at DESC, upload_id DESC LIMIT 1`,
            [command.ownerId],
          );
          const latest = latestResume.rows[0];
          // Compare corrected views on both sides (Stage 7.02): the worker
          // collected against the corrected snapshot, so the latest resume is
          // corrected the same way before deciding a recompute is owed.
          let latestDerived = latest?.derived ?? null;
          if (latestDerived && latest) {
            const fieldRows = await client.query(
              `SELECT field, decision, value FROM resume_field_corrections
               WHERE owner_id = $1 AND upload_id = $2`,
              [command.ownerId, latest.uploadId],
            );
            const skillRows = await client.query(
              `SELECT skill, decision, replacement FROM resume_skill_corrections
               WHERE owner_id = $1 AND upload_id = $2`,
              [command.ownerId, latest.uploadId],
            );
            latestDerived = applyAllResumeCorrections(
              latestDerived,
              resumeFieldCorrectionsSchema.parse(fieldRows.rows),
              resumeSkillCorrectionsSchema.parse(skillRows.rows),
            );
          }
          let profileMoved = false;
          if (expectedProfileRevision !== undefined) {
            const currentProfile = await client.query<{ revision: number }>(
              'SELECT revision FROM candidate_profiles WHERE owner_id = $1',
              [command.ownerId],
            );
            profileMoved = (currentProfile.rows[0]?.revision ?? null) !== expectedProfileRevision;
          }
          if (
            profileMoved ||
            (expectedResumeDerived !== undefined &&
              JSON.stringify(latestDerived) !== JSON.stringify(expectedResumeDerived))
          ) {
            const recompute: Command = {
              id: randomUUID(),
              type: 'search.recompute',
              version: 1,
              aggregateId: latest?.uploadId ?? command.aggregateId,
              ownerId: command.ownerId,
              occurredAt: new Date().toISOString(),
              correlationId: command.correlationId,
              causationId: command.id,
            };
            await client.query('INSERT INTO outbox_events (id, command) VALUES ($1, $2::jsonb)', [
              recompute.id,
              JSON.stringify(recompute),
            ]);
          }
        }
      }
      const owned = await client.query(
        `UPDATE command_executions SET status = $4
        WHERE id = $1 AND fence = $2 AND status = 'running' AND lease_until > now()
        AND EXISTS (SELECT 1 FROM outbox_events WHERE id = $1 AND command = $3::jsonb)
        RETURNING id`,
        // With outcomes the execution is always `completed`: the work finished, and `status` (which may be
        // `partial` or `failed`) describes the result on the run, not the execution.
        [command.id, fence, JSON.stringify(command), outcomes ? 'completed' : status],
      );
      if (!owned.rowCount) {
        await rollback(client);
        return false;
      }
      // The run only changes from queued or running, so a cancelled run is never overwritten. When
      // outcomes are given, the run's requested sources must equal the outcome sources exactly (each
      // contains the other), so a result for a different source set is refused.
      const updated = await client.query(
        `UPDATE search_runs SET status = $3, source_outcomes = $4::jsonb
        WHERE id = $1 AND owner_id = $2 AND status IN ('queued', 'running')
        AND ($5::jsonb IS NULL OR (request->'sources' @> $5::jsonb AND request->'sources' <@ $5::jsonb))
        RETURNING id`,
        [
          command.aggregateId,
          command.ownerId,
          status,
          outcomes ? JSON.stringify(outcomes) : null,
          outcomes ? JSON.stringify(outcomes.map((outcome) => outcome.source)) : null,
        ],
      );
      if (!updated.rowCount) throw new Conflict('Search is not eligible for completion');
      await this.insertCollectedJobs(client, command, validated);
      // Incremental per-source persistence (8.07) stores each source's own
      // top-100 before cross-source deduplication and the final top-100 cut,
      // and a retried attempt unions its partial rows over the previous
      // attempt's. Upserting the final set alone would leave those
      // partial-only rows in the settled run: duplicate postings the final
      // dedupe merged away, and results beyond the settled cut, presented as
      // this run's results. A completed/partial settlement is authoritative
      // for the run's job set, so rows outside it are removed in the same
      // transaction (job feedback on them cascades, as on history delete).
      // A failed settlement keeps whatever partial rows exist: no result set
      // was settled, and the jobs a source did find stay visible.
      if (status !== 'failed') {
        // Partial batches counted a sighting for every fingerprint they first
        // inserted. Rows the final canonical set merged away or cut must give
        // that count back, or job_sightings permanently includes fingerprints
        // in no settled run and a replay from search_jobs can never agree
        // with live state. This run contributed exactly one sighting per
        // partial-only fingerprint, so decrement once (deleting at zero).
        const partialOnly = `SELECT fingerprint FROM search_jobs
           WHERE owner_id = $1 AND run_id = $2 AND fingerprint <> ALL($3::text[])`;
        const settleParams = [
          command.ownerId,
          command.aggregateId,
          validated.map((job) => job.fingerprint),
        ];
        await client.query(
          `DELETE FROM job_sightings
           WHERE owner_id = $1 AND sightings <= 1 AND fingerprint IN (${partialOnly})`,
          settleParams,
        );
        await client.query(
          `UPDATE job_sightings SET sightings = sightings - 1
           WHERE owner_id = $1 AND sightings > 1 AND fingerprint IN (${partialOnly})`,
          settleParams,
        );
        await client.query(
          `DELETE FROM search_jobs
           WHERE owner_id = $1 AND run_id = $2 AND fingerprint <> ALL($3::text[])`,
          settleParams,
        );
      }
      // A completed search can become the newest score source for an existing saved lead even
      // when no resume parse triggered a recomputation. Refresh that public match projection in
      // the same transaction, but only when this run wins the deterministic latest-run ordering.
      await client.query(
        `UPDATE saved_leads lead
         SET data = jsonb_set(lead.data, '{match}', COALESCE(source_job.data->'match', 'null'::jsonb), true)
         FROM search_jobs source_job
         WHERE source_job.owner_id = $1 AND source_job.run_id = $2
           AND lead.owner_id = $1 AND lead.fingerprint = source_job.fingerprint
           AND source_job.run_id = (
             SELECT latest_run.id FROM search_runs latest_run
             JOIN search_jobs latest_job ON latest_job.run_id = latest_run.id
               AND latest_job.owner_id = latest_run.owner_id
             WHERE latest_run.owner_id = $1 AND latest_job.fingerprint = source_job.fingerprint
               AND latest_run.status IN ('completed', 'partial')
             ORDER BY latest_run.created_at DESC, latest_run.id DESC LIMIT 1
           )`,
        [command.ownerId, command.aggregateId],
      );
      await client.query(
        `INSERT INTO run_events (id, run_id, owner_id, type) VALUES ($1, $2, $3, $4)`,
        [
          randomUUID(),
          command.aggregateId,
          command.ownerId,
          status === 'completed'
            ? 'SearchCompleted'
            : status === 'partial'
              ? 'SearchPartial'
              : 'SearchFailed',
        ],
      );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Closes the connection pool. */
  async close() {
    await this.pool.end();
  }
}

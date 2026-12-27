/**
 * Drizzle table definitions for the application database. `owner_id` columns reference `users`,
 * often through composite foreign keys, so rows cannot cross users. Check constraints repeat the
 * validation in `leads.ts`, `profile.ts` and the other repositories; SQL migrations live in `migrations/`.
 */

import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  boolean,
  customType,
  uniqueIndex,
  index,
  check,
  bigserial,
  date,
  foreignKey,
  primaryKey,
} from 'drizzle-orm/pg-core';
import type { Command, CreateSearch } from './commands.js';
import type { CollectedJob, SourceOutcome, SourceProgressDetail } from './jobs.js';
import type { WritableProfile, MatchingProfile } from './profile.js';
import type { z } from 'zod';
import type { parsedResumeSchema } from './resume-parser.js';
import type { ApplicationEvidence, Withdrawal } from './leads.js';
import type { OfferComponents } from '@careerscope/shared';
import type { ContentSection } from './content-cms.js';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Accounts. `passwordHash` is null for accounts created through email one-time codes. */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    email: text('email').unique(),
    passwordHash: text('password_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    ageScreenPassed: boolean('age_screen_passed'),
    // A second address that can receive a sign-in code when the primary mailbox is lost (2.17).
    // Set only after the address is verified, and the recovery sign-in is refused during the cooldown.
    recoveryEmail: text('recovery_email'),
    recoveryEmailVerifiedAt: timestamp('recovery_email_verified_at', { withTimezone: true }),
    // 'candidate', 'moderator', 'admin' or 'super_admin' (see admin.ts). Every privileged role
    // needs a confirmed authenticator (V12-4.1-012), enforced below.
    role: text('role').notNull().default('candidate'),
    // Set by an administrator suspending the account (16.04). A suspended account
    // cannot sign in and its live sessions stop resolving; null means active.
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    // The authenticator secret, encrypted at rest. It is set when enrolment starts and is active only once
    // totp_enabled_at is set by a verified code.
    totpSecretEnc: text('totp_secret_enc'),
    totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
    // The last accepted time step, so a code cannot be used twice.
    totpLastCounter: integer('totp_last_counter'),
  },
  (table) => [
    check(
      'users_role_valid',
      sql`${table.role} IN ('candidate', 'moderator', 'admin', 'super_admin')`,
    ),
    check(
      'users_admin_requires_totp',
      sql`${table.role} = 'candidate' OR ${table.totpEnabledAt} IS NOT NULL`,
    ),
    // A recovery address is never the account's own sign-in address, and one address can be the
    // recovery address of only one account. That it is also never another account's sign-in
    // address cannot be a constraint; `recovery-email.ts` enforces it when the address is stored,
    // when it is claimed as a sign-in address, and when a recovery code is issued.
    check(
      'users_recovery_email_not_primary',
      sql`${table.recoveryEmail} IS NULL OR ${table.email} IS NULL OR lower(${table.recoveryEmail}) <> lower(${table.email})`,
    ),
    uniqueIndex('users_recovery_email_unique')
      .on(sql`lower(${table.recoveryEmail})`)
      .where(sql`${table.recoveryEmail} IS NOT NULL`),
  ],
);

/** Append-only record of accepted terms, privacy notice and marketing consent, ordered by `sequence`. */
export const accountAcceptances = pgTable(
  'account_acceptances',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    document: text('document').notNull(),
    version: text('version').notNull(),
    accepted: boolean('accepted').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    sequence: bigserial('sequence', { mode: 'bigint' }).notNull().unique(),
  },
  (table) => [
    check(
      'account_acceptance_document_valid',
      sql`${table.document} IN ('terms', 'privacy_notice', 'marketing')`,
    ),
    check(
      'account_acceptance_version_nonempty',
      sql`length(btrim(${table.version})) BETWEEN 1 AND 128`,
    ),
    check(
      'account_acceptance_required_grant',
      sql`${table.document} = 'marketing' OR ${table.accepted}`,
    ),
    index('account_acceptance_owner_document_sequence').on(
      table.ownerId,
      table.document,
      table.sequence,
    ),
  ],
);

/** Login sessions. `tokenHash` is the digest of the current access token; the raw token is never stored. */
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    id: uuid('id').notNull().unique(),
    accessExpiresAt: timestamp('access_expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    deviceLabel: text('device_label'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    // User and expiry filters drive the account-session list and bounded
    // cleanup; token_hash is the current access-token digest.
    index('session_owner').on(table.ownerId),
    index('session_family_expiry').on(table.expiresAt),
  ],
);

/** Refresh-token digests per session. A consumed row is kept so replaying it can be detected. */
export const sessionRefreshTokens = pgTable(
  'session_refresh_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('session_refresh_hash_hex', sql`${table.tokenHash} ~ '^[a-f0-9]{64}$'`),
    index('session_refresh_family').on(table.sessionId),
    index('session_refresh_expiry').on(table.expiresAt),
  ],
);

/** One active one-time-code challenge per email hash (unique index); attempts are capped at five by a check constraint. */
export const emailOtpChallenges = pgTable(
  'email_otp_challenges',
  {
    id: uuid('id').primaryKey(),
    emailHash: text('email_hash').notNull(),
    digest: text('digest').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    intent: text('intent').notNull().default('sign-in'),
    termsVersion: text('terms_version'),
    privacyVersion: text('privacy_version'),
    marketingOptIn: boolean('marketing_opt_in').notNull().default(false),
    marketingVersion: text('marketing_version'),
    ageScreenPassed: boolean('age_screen_passed'),
  },
  (table) => [
    uniqueIndex('email_otp_email_hash').on(table.emailHash),
    check('email_otp_email_hash_hex', sql`${table.emailHash} ~ '^[a-f0-9]{64}$'`),
    check('email_otp_digest_hex', sql`${table.digest} ~ '^[a-f0-9]{64}$'`),
    check('email_otp_attempts_bounded', sql`${table.attempts} BETWEEN 0 AND 5`),
    check(
      'email_otp_intent_valid',
      sql`${table.intent} IN ('sign-in', 'sign-up', 'recovery-setup', 'recovery-sign-in')`,
    ),
    check(
      'email_otp_signup_acceptance_complete',
      sql`(${table.intent} = 'sign-up' AND ${table.termsVersion} IS NOT NULL AND ${table.privacyVersion} IS NOT NULL) OR (${table.intent} <> 'sign-up' AND ${table.termsVersion} IS NULL AND ${table.privacyVersion} IS NULL AND NOT ${table.marketingOptIn})`,
    ),
    check(
      'email_otp_marketing_version_required',
      sql`NOT ${table.marketingOptIn} OR ${table.marketingVersion} IS NOT NULL`,
    ),
    check('email_otp_expiry_after_creation', sql`${table.expiresAt} > ${table.createdAt}`),
    index('email_otp_expiration').on(table.expiresAt),
  ],
);

/** At most one pending email change per user, with a digest and attempt count for each of the two addresses. */
export const emailChangeRequests = pgTable(
  'email_change_requests',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    currentEmailHash: text('current_email_hash').notNull(),
    newEmail: text('new_email').notNull(),
    currentChallengeId: uuid('current_challenge_id').notNull().unique(),
    currentDigest: text('current_digest').notNull(),
    currentAttempts: integer('current_attempts').notNull().default(0),
    currentVerifiedAt: timestamp('current_verified_at', { withTimezone: true }),
    newChallengeId: uuid('new_challenge_id').notNull().unique(),
    newDigest: text('new_digest').notNull(),
    newAttempts: integer('new_attempts').notNull().default(0),
    newVerifiedAt: timestamp('new_verified_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('email_change_owner').on(table.ownerId),
    check('email_change_current_hash_hex', sql`${table.currentEmailHash} ~ '^[a-f0-9]{64}$'`),
    check('email_change_current_digest_hex', sql`${table.currentDigest} ~ '^[a-f0-9]{64}$'`),
    check('email_change_new_digest_hex', sql`${table.newDigest} ~ '^[a-f0-9]{64}$'`),
    check('email_change_current_attempts_bounded', sql`${table.currentAttempts} BETWEEN 0 AND 5`),
    check('email_change_new_attempts_bounded', sql`${table.newAttempts} BETWEEN 0 AND 5`),
    check('email_change_address_present', sql`length(btrim(${table.newEmail})) BETWEEN 3 AND 254`),
    check('email_change_expiry_after_creation', sql`${table.expiresAt} > ${table.createdAt}`),
    index('email_change_expiration').on(table.expiresAt),
  ],
);

/** Candidate profile per user. `data` is revision-guarded; `scheduledDiscoveryEnabled` is deliberately outside that revision. */
export const profiles = pgTable(
  'candidate_profiles',
  {
    ownerId: uuid('owner_id')
      .primaryKey()
      .references(() => users.id),
    data: jsonb('data').$type<WritableProfile>().notNull(),
    revision: integer('revision').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    // Unattended discovery is a separate trust decision from the user's
    // candidate and preference data, so it is its own column rather than part of
    // the revision-guarded `data` blob. Toggling it is not editing the profile
    // and must not collide with a profile save's optimistic-concurrency check.
    // Defaults to false, like every other setting that acts on the user's behalf
    // while they are not present.
    scheduledDiscoveryEnabled: boolean('scheduled_discovery_enabled').notNull().default(false),
  },
  (table) => [check('profile_revision_positive', sql`${table.revision} > 0`)],
);

/** Private, normalized candidate profile image. The owning account controls read and delete access. */
export const profilePhotos = pgTable(
  'profile_photos',
  {
    ownerId: uuid('owner_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    image: bytea('image').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('profile_photo_bytes_bounded', sql`octet_length(${table.image}) BETWEEN 12 AND 524288`),
  ],
);

/** Search runs. `request` and `matchingProfile` are snapshots taken at creation; (owner, idempotency key) is unique. */
export const searches = pgTable(
  'search_runs',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    request: jsonb('request').$type<CreateSearch>().notNull(),
    requestHash: text('request_hash').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status')
      .$type<'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'>()
      .notNull()
      .default('queued'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    matchingProfile: jsonb('matching_profile').$type<MatchingProfile>(),
    profileRevision: integer('profile_revision'),
    sourceOutcomes: jsonb('source_outcomes').$type<SourceOutcome[]>(),
  },
  (table) => [
    uniqueIndex('search_owner_key').on(table.ownerId, table.idempotencyKey),
    // Required, not an optimisation: a composite foreign key can only reference a
    // unique set of columns, so without this Postgres rejects the
    // (owner_id, run_id) references on run_events and search_jobs (error 42830).
    // `saved_leads` and `resume_uploads` carry the same index for the same reason.
    uniqueIndex('search_owner_id').on(table.ownerId, table.id),
    index('search_owner_created').on(table.ownerId, table.createdAt),
    check(
      'search_status_valid',
      sql`${table.status} IN ('queued', 'running', 'completed', 'partial', 'failed', 'cancelled')`,
    ),
    check(
      'search_outcomes_bounded',
      sql`${table.sourceOutcomes} IS NULL OR (jsonb_typeof(${table.sourceOutcomes}) = 'array'
        AND jsonb_array_length(${table.sourceOutcomes}) BETWEEN 1 AND 6
        AND octet_length(${table.sourceOutcomes}::text) <= 2048)`,
    ),
    check(
      'search_partial_has_outcomes',
      sql`${table.status} <> 'partial' OR ${table.sourceOutcomes} IS NOT NULL`,
    ),
  ],
);

/** Transactional outbox: commands written in the same transaction as the state change, then published to the queue. */
export const outbox = pgTable(
  'outbox_events',
  {
    id: uuid('id').primaryKey(),
    command: jsonb('command').$type<Command>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  // The publisher polls continuously against a table that only grows, matching
  // unpublished rows and then stale published ones, ordered by created_at.
  (table) => [index('outbox_published_created').on(table.publishedAt, table.createdAt)],
);

/** Lease and fence state per command. The fence increases on each takeover and guards every settle. */
export const executions = pgTable(
  'command_executions',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => outbox.id),
    status: text('status').notNull(),
    fence: integer('fence').notNull(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull(),
  },
  // Reclaiming expired leases and reporting backlog both scan status/lease_until.
  (table) => [index('execution_status_lease').on(table.status, table.leaseUntil)],
);

/** Per-run progress events, ordered by `sequence`. */
export const events = pgTable(
  'run_events',
  {
    id: uuid('id').primaryKey(),
    runId: uuid('run_id').notNull(),
    ownerId: uuid('owner_id').notNull(),
    type: text('type').notNull(),
    // Per-source progress detail (8.06) for SearchSourceStarted /
    // SearchSourceCompleted; null for run-level and legacy events, which
    // read as unknown rather than being backfilled with a guess.
    detail: jsonb('detail').$type<SourceProgressDetail>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    sequence: bigserial('sequence', { mode: 'bigint' }).notNull(),
  },
  (table) => [
    // One composite reference rather than two separate ones. Separate references
    // to search_runs.id and users.id would let the database hold an event whose
    // owner_id is not the owner of its run, with only the application preventing
    // it. As a composite key such a row cannot exist, as with lead_history and
    // resume_results. The users reference still holds transitively through
    // search_runs.owner_id.
    foreignKey({
      columns: [table.ownerId, table.runId],
      foreignColumns: [searches.ownerId, searches.id],
    }),
    index('event_owner_run_sequence').on(table.ownerId, table.runId, table.sequence),
    check(
      'event_detail_bounded',
      sql`${table.detail} IS NULL OR (jsonb_typeof(${table.detail}) = 'object'
        AND octet_length(${table.detail}::text) <= 512)`,
    ),
  ],
);

/** Jobs found by a run, unique per run and fingerprint. */
export const jobs = pgTable(
  'search_jobs',
  {
    id: uuid('id').primaryKey(),
    runId: uuid('run_id').notNull(),
    ownerId: uuid('owner_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    data: jsonb('data').$type<CollectedJob>().notNull(),
  },
  (table) => [
    // Same reasoning as run_events above: a job whose owner_id differs from its
    // run's owner_id is a foreign-key violation rather than a row the application
    // is trusted never to write.
    foreignKey({
      columns: [table.ownerId, table.runId],
      foreignColumns: [searches.ownerId, searches.id],
    }),
    uniqueIndex('run_job_fingerprint').on(table.runId, table.fingerprint),
    uniqueIndex('job_owner_id').on(table.ownerId, table.id),
    index('job_owner_run').on(table.ownerId, table.runId),
  ],
);

/** One feedback reason per user and job; deleted with the job. */
export const jobFeedback = pgTable(
  'job_feedback',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    jobId: uuid('job_id').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.ownerId, table.jobId],
      foreignColumns: [jobs.ownerId, jobs.id],
    }).onDelete('cascade'),
    uniqueIndex('job_feedback_owner_job').on(table.ownerId, table.jobId),
    index('job_feedback_created').on(table.createdAt),
    check(
      'job_feedback_reason_valid',
      sql`${table.reason} IN ('irrelevant', 'duplicate', 'incorrect', 'unavailable', 'suspicious')`,
    ),
  ],
);

/**
 * Custom application stages (9.05): owner-defined pipeline labels layered
 * over the built-in lead statuses. Deleting a stage unassigns its leads
 * (FK set null); the built-in status and evidence rules are untouched.
 */
export const applicationStages = pgTable(
  'application_stages',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('application_stages_name_bounded', sql`length(btrim(${table.name})) BETWEEN 1 AND 40`),
    check(
      'application_stages_name_not_reserved',
      sql`lower(btrim(${table.name})) NOT IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'archived')`,
    ),
    check('application_stages_position_bounded', sql`${table.position} BETWEEN 0 AND 100`),
    uniqueIndex('application_stages_owner_name_unique').on(
      table.ownerId,
      sql`lower(btrim(${table.name}))`,
    ),
    index('application_stages_owner_position_idx').on(table.ownerId, table.position),
  ],
);

/** Saved leads: a user's pipeline entries, unique per fingerprint, with revision, tags and application evidence. */
export const leads = pgTable(
  'saved_leads',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    fingerprint: text('fingerprint').notNull(),
    data: jsonb('data').$type<CollectedJob>().notNull(),
    notes: text('notes').notNull().default(''),
    // A job search is a pipeline, not a bookmark list.
    status: text('status')
      .$type<
        'saved' | 'applied' | 'interviewing' | 'offer' | 'rejected' | 'withdrawn' | 'archived'
      >()
      .notNull()
      .default('saved'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    // Stamped on every status change so "nothing has moved in three weeks" is a
    // question the data can answer.
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }).defaultNow().notNull(),
    // A fact the system checked (did applyUrl respond last time?), never inferred
    // from age. 'unknown' until a real HTTP check has run, and again after an
    // ambiguous check (timeout, 5xx, anything other than a clear 200 or a clear
    // 404/410) rather than asserting either way.
    livenessStatus: text('liveness_status')
      .$type<'unknown' | 'live' | 'stale'>()
      .notNull()
      .default('unknown'),
    livenessCheckedAt: timestamp('liveness_checked_at', { withTimezone: true }),
    applicationEvidence: jsonb('application_evidence').$type<ApplicationEvidence | null>(),
    // Candidate-reported withdrawal reason (9.07); set only while withdrawn.
    // Recording it never notifies the employer.
    withdrawal: jsonb('withdrawal').$type<Withdrawal | null>(),
    // Candidate-owned organization metadata, separate from the source posting.
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    // Owner-defined custom stage (9.05); organisation metadata only.
    customStageId: uuid('custom_stage_id').references(() => applicationStages.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    uniqueIndex('lead_owner_fingerprint').on(table.ownerId, table.fingerprint),
    uniqueIndex('lead_owner_id').on(table.ownerId, table.id),
    index('lead_owner_status_created').on(table.ownerId, table.status, table.createdAt, table.id),
    // The liveness checker's own work queue: leads never checked, or checked
    // longest ago, first - independent of status/created ordering.
    index('lead_liveness_checked').on(table.livenessCheckedAt),
    check('lead_revision_positive', sql`${table.revision} > 0`),
    check(
      'lead_status_valid',
      sql`${table.status} IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'archived')`,
    ),
    check(
      'lead_application_evidence_valid',
      sql`${table.applicationEvidence} IS NULL OR (
        jsonb_typeof(${table.applicationEvidence}) = 'object'
        AND ${table.applicationEvidence} ?& ARRAY['method', 'appliedAt', 'confirmation', 'source', 'confidence']
        AND (${table.applicationEvidence} - ARRAY['method', 'appliedAt', 'confirmation', 'source', 'confidence']::text[]) = '{}'::jsonb
        AND jsonb_typeof(${table.applicationEvidence}->'method') = 'string'
        AND length(btrim(${table.applicationEvidence}->>'method')) BETWEEN 1 AND 120
        AND jsonb_typeof(${table.applicationEvidence}->'appliedAt') = 'string'
        AND jsonb_typeof(${table.applicationEvidence}->'confirmation') = 'string'
        AND ${table.applicationEvidence}->>'confirmation' IN ('unknown', 'received', 'not_received')
        AND jsonb_typeof(${table.applicationEvidence}->'source') = 'string'
        AND length(btrim(${table.applicationEvidence}->>'source')) <= 160
        AND jsonb_typeof(${table.applicationEvidence}->'confidence') = 'string'
        AND ${table.applicationEvidence}->>'confidence' IN ('unknown', 'low', 'medium', 'high')
      )`,
    ),
    check(
      'lead_liveness_status_valid',
      sql`${table.livenessStatus} IN ('unknown', 'live', 'stale')`,
    ),
    check('lead_notes_bounded', sql`length(${table.notes}) <= 10000`),
    check(
      'lead_withdrawal_valid',
      sql`(${table.status} = 'withdrawn' OR ${table.withdrawal} IS NULL) AND (${table.withdrawal} IS NULL OR (
        jsonb_typeof(${table.withdrawal}) = 'object'
        AND ${table.withdrawal} ?& ARRAY['reason', 'note']
        AND (${table.withdrawal} - ARRAY['reason', 'note']::text[]) = '{}'::jsonb
        AND ${table.withdrawal}->>'reason' IN ('accepted_other_offer', 'role_not_fit', 'compensation', 'location_or_remote', 'process_too_slow', 'no_longer_interested', 'other')
        AND jsonb_typeof(${table.withdrawal}->'note') = 'string'
        AND length(${table.withdrawal}->>'note') <= 500
      ))`,
    ),
    check('lead_tags_valid', sql`public.careerscope_valid_lead_tags(${table.tags})`),
  ],
);

// Employer/ATS acknowledgements are authoritative external evidence and must
// never be folded into the candidate-entered applicationEvidence claim.
export const employerApplicationAcknowledgements = pgTable(
  'employer_application_acknowledgements',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    leadId: uuid('lead_id').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
    source: text('source').notNull(),
    reference: text('reference'),
  },
  (table) => [
    foreignKey({
      name: 'employer_ack_owner_lead_fk',
      columns: [table.ownerId, table.leadId],
      foreignColumns: [leads.ownerId, leads.id],
    }).onDelete('cascade'),
    index('employer_ack_owner_lead_received').on(table.ownerId, table.leadId, table.receivedAt),
    check('employer_ack_source_bounded', sql`length(btrim(${table.source})) BETWEEN 1 AND 160`),
    check(
      'employer_ack_reference_bounded',
      sql`${table.reference} IS NULL OR length(${table.reference}) <= 240`,
    ),
  ],
);

/** One row per lead revision, so status, notes, evidence and tag changes can be listed. */
export const leadHistory = pgTable(
  'lead_history',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    leadId: uuid('lead_id').notNull(),
    revision: integer('revision').notNull(),
    status: text('status')
      .$type<
        'saved' | 'applied' | 'interviewing' | 'offer' | 'rejected' | 'withdrawn' | 'archived'
      >()
      .notNull(),
    notesChanged: integer('notes_changed').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    previousStatus: text('previous_status').$type<
      'saved' | 'applied' | 'interviewing' | 'offer' | 'rejected' | 'withdrawn' | 'archived' | null
    >(),
    applicationEvidenceChanged: boolean('application_evidence_changed').notNull().default(false),
    applicationEvidence: jsonb('application_evidence').$type<ApplicationEvidence | null>(),
    withdrawalChanged: boolean('withdrawal_changed').notNull().default(false),
    withdrawal: jsonb('withdrawal').$type<Withdrawal | null>(),
    // Set only on a revision approved from pasted text (12.16); manual edits stay null.
    statusSource: text('status_source').$type<'candidate-approved-from-pasted-text' | null>(),
    tagsChanged: boolean('tags_changed').notNull().default(false),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
  },
  (table) => [
    foreignKey({
      columns: [table.ownerId, table.leadId],
      foreignColumns: [leads.ownerId, leads.id],
    }),
    uniqueIndex('lead_history_revision').on(table.ownerId, table.leadId, table.revision),
    check(
      'lead_history_status_valid',
      sql`${table.status} IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'archived')`,
    ),
    check(
      'lead_history_previous_status_valid',
      sql`${table.previousStatus} IS NULL OR ${table.previousStatus} IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'archived')`,
    ),
    check('lead_history_notes_changed_valid', sql`${table.notesChanged} IN (0, 1)`),
    check(
      'lead_history_withdrawal_valid',
      sql`(${table.status} = 'withdrawn' OR ${table.withdrawal} IS NULL) AND (${table.withdrawal} IS NULL OR (
        jsonb_typeof(${table.withdrawal}) = 'object'
        AND ${table.withdrawal} ?& ARRAY['reason', 'note']
        AND (${table.withdrawal} - ARRAY['reason', 'note']::text[]) = '{}'::jsonb
        AND ${table.withdrawal}->>'reason' IN ('accepted_other_offer', 'role_not_fit', 'compensation', 'location_or_remote', 'process_too_slow', 'no_longer_interested', 'other')
        AND jsonb_typeof(${table.withdrawal}->'note') = 'string'
        AND length(${table.withdrawal}->>'note') <= 500
      ))`,
    ),
    check(
      'lead_history_status_source_valid',
      sql`${table.statusSource} IS NULL OR ${table.statusSource} = 'candidate-approved-from-pasted-text'`,
    ),
    check('lead_history_tags_valid', sql`public.careerscope_valid_lead_tags(${table.tags})`),
    check(
      'lead_history_application_evidence_valid',
      sql`${table.applicationEvidence} IS NULL OR (
        jsonb_typeof(${table.applicationEvidence}) = 'object'
        AND ${table.applicationEvidence} ?& ARRAY['method', 'appliedAt', 'confirmation', 'source', 'confidence']
        AND (${table.applicationEvidence} - ARRAY['method', 'appliedAt', 'confirmation', 'source', 'confidence']::text[]) = '{}'::jsonb
        AND jsonb_typeof(${table.applicationEvidence}->'method') = 'string'
        AND length(btrim(${table.applicationEvidence}->>'method')) BETWEEN 1 AND 120
        AND jsonb_typeof(${table.applicationEvidence}->'appliedAt') = 'string'
        AND jsonb_typeof(${table.applicationEvidence}->'confirmation') = 'string'
        AND ${table.applicationEvidence}->>'confirmation' IN ('unknown', 'received', 'not_received')
        AND jsonb_typeof(${table.applicationEvidence}->'source') = 'string'
        AND length(btrim(${table.applicationEvidence}->>'source')) <= 160
        AND jsonb_typeof(${table.applicationEvidence}->'confidence') = 'string'
        AND ${table.applicationEvidence}->>'confidence' IN ('unknown', 'low', 'medium', 'high')
      )`,
    ),
  ],
);

/** Shape of an entry in `interview_rounds.contacts`. */
export type InterviewContact = {
  name: string;
  role: string | null;
  email: string | null;
};

/** Shape of an entry in `interview_rounds.checklist`. */
export type InterviewChecklistItem = {
  id: string;
  label: string;
  completed: boolean;
};

/** Interview rounds on a lead. A check constraint requires any reminder to be before the start time. */
export const interviewRounds = pgTable(
  'interview_rounds',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    leadId: uuid('lead_id').notNull(),
    title: text('title').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    timeZone: text('time_zone').notNull(),
    format: text('format').$type<'video' | 'phone' | 'onsite' | 'other'>().notNull(),
    status: text('status').$type<'scheduled' | 'completed' | 'cancelled'>().notNull(),
    contacts: jsonb('contacts').$type<InterviewContact[]>().notNull().default([]),
    checklist: jsonb('checklist').$type<InterviewChecklistItem[]>().notNull().default([]),
    notes: text('notes').notNull().default(''),
    reminderAt: timestamp('reminder_at', { withTimezone: true }),
    // Structured feedback (11.12) is candidate-recorded only; it never
    // represents an employer decision communicated to CareerScope.
    feedbackOutcome: text('feedback_outcome')
      .$type<'pending' | 'advanced' | 'rejected' | 'offer' | 'no_decision'>()
      .notNull()
      .default('pending'),
    feedbackOutcomeReason: text('feedback_outcome_reason').notNull().default(''),
    feedbackStrengths: text('feedback_strengths').notNull().default(''),
    feedbackImprovements: text('feedback_improvements').notNull().default(''),
    feedbackFollowUpAction: text('feedback_follow_up_action').notNull().default(''),
    feedbackFollowUpAt: timestamp('feedback_follow_up_at', { withTimezone: true }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.ownerId, table.leadId],
      foreignColumns: [leads.ownerId, leads.id],
    }),
    uniqueIndex('interview_round_owner_id').on(table.ownerId, table.id),
    index('interview_round_owner_lead_start').on(table.ownerId, table.leadId, table.startsAt),
    index('interview_round_due_reminder')
      .on(table.reminderAt, table.id)
      .where(sql`${table.status} = 'scheduled' AND ${table.reminderAt} IS NOT NULL`),
    check('interview_round_title_bounded', sql`length(btrim(${table.title})) BETWEEN 1 AND 120`),
    check('interview_round_timezone_bounded', sql`length(${table.timeZone}) BETWEEN 1 AND 128`),
    check(
      'interview_round_format_valid',
      sql`${table.format} IN ('video', 'phone', 'onsite', 'other')`,
    ),
    check(
      'interview_round_status_valid',
      sql`${table.status} IN ('scheduled', 'completed', 'cancelled')`,
    ),
    check('interview_round_contacts_array', sql`jsonb_typeof(${table.contacts}) = 'array'`),
    check('interview_round_checklist_array', sql`jsonb_typeof(${table.checklist}) = 'array'`),
    check('interview_round_notes_bounded', sql`length(${table.notes}) <= 10000`),
    check(
      'interview_round_feedback_outcome_valid',
      sql`${table.feedbackOutcome} IN ('pending', 'advanced', 'rejected', 'offer', 'no_decision')`,
    ),
    check(
      'interview_round_feedback_bounded',
      sql`length(${table.feedbackOutcomeReason}) <= 1000 AND length(${table.feedbackStrengths}) <= 2000 AND length(${table.feedbackImprovements}) <= 2000 AND length(${table.feedbackFollowUpAction}) <= 500`,
    ),
    check(
      'interview_round_feedback_follow_up_paired',
      sql`${table.feedbackFollowUpAt} IS NULL OR length(btrim(${table.feedbackFollowUpAction})) > 0`,
    ),
    check('interview_round_revision_positive', sql`${table.revision} > 0`),
    check(
      'interview_round_reminder_before_start',
      sql`${table.reminderAt} IS NULL OR ${table.reminderAt} < ${table.startsAt}`,
    ),
  ],
);

/** Resume uploads. The state check ties `queued` to an object version and command, and earlier states to neither. */
export const resumeUploads = pgTable(
  'resume_uploads',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    idempotencyKey: text('idempotency_key').notNull(),
    bucket: text('bucket').notNull(),
    sha256: text('sha256').notNull(),
    bytes: integer('bytes').notNull(),
    contentType: text('content_type').notNull(),
    targetRole: text('target_role'),
    versionGroupId: uuid('version_group_id').notNull(),
    versionNumber: integer('version_number').notNull().default(1),
    objectVersion: text('object_version'),
    commandId: uuid('command_id').references(() => outbox.id),
    status: text('status')
      .$type<'uploading' | 'queued' | 'cancelling' | 'cancelled'>()
      .notNull()
      .default('uploading'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('resume_upload_owner_key').on(table.ownerId, table.idempotencyKey),
    uniqueIndex('resume_upload_command').on(table.commandId),
    uniqueIndex('resume_upload_owner_id').on(table.ownerId, table.id),
    uniqueIndex('resume_upload_owner_group_version').on(
      table.ownerId,
      table.versionGroupId,
      table.versionNumber,
    ),
    index('resume_upload_owner_created').on(table.ownerId, table.createdAt, table.id),
    index('resume_upload_owner_role_created').on(table.ownerId, table.targetRole, table.createdAt),
    check(
      'resume_upload_target_role_valid',
      sql`${table.targetRole} IS NULL OR (length(btrim(${table.targetRole})) BETWEEN 1 AND 80 AND ${table.targetRole} = btrim(${table.targetRole}))`,
    ),
    check('resume_upload_version_number_valid', sql`${table.versionNumber} >= 1`),
    check('resume_upload_key_valid', sql`${table.idempotencyKey} ~ '^[a-zA-Z0-9_-]{8,128}$'`),
    check('resume_upload_bucket_valid', sql`${table.bucket} ~ '^[a-z][a-z0-9-]{1,61}[a-z0-9]$'`),
    check('resume_upload_sha_valid', sql`${table.sha256} ~ '^[a-f0-9]{64}$'`),
    check('resume_upload_bytes_valid', sql`${table.bytes} BETWEEN 1 AND 5242880`),
    check(
      'resume_upload_type_valid',
      sql`${table.contentType} IN ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')`,
    ),
    check(
      'resume_upload_state_valid',
      sql`
      (${table.status} IN ('uploading', 'cancelling', 'cancelled') AND ${table.objectVersion} IS NULL AND ${table.commandId} IS NULL)
      OR (${table.status} = 'queued' AND ${table.objectVersion} IS NOT NULL
        AND length(${table.objectVersion}) BETWEEN 1 AND 1024 AND ${table.objectVersion} <> 'null'
        AND ${table.commandId} IS NOT NULL)`,
    ),
  ],
);

/** Persistent counters prevent a deleted or rejected upload from reusing a version number. */
export const resumeVersionGroups = pgTable(
  'resume_version_groups',
  {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: uuid('id').notNull(),
    targetRole: text('target_role').notNull(),
    nextVersionNumber: integer('next_version_number').notNull().default(2),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.id] }),
    check(
      'resume_version_group_role_valid',
      sql`length(btrim(${table.targetRole})) BETWEEN 1 AND 80 AND ${table.targetRole} = btrim(${table.targetRole})`,
    ),
    check('resume_version_group_next_number_valid', sql`${table.nextVersionNumber} >= 2`),
  ],
);

export const interviewRoundDocuments = pgTable(
  'interview_round_documents',
  {
    ownerId: uuid('owner_id').notNull(),
    roundId: uuid('round_id').notNull(),
    uploadId: uuid('upload_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.ownerId, table.roundId],
      foreignColumns: [interviewRounds.ownerId, interviewRounds.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerId, table.uploadId],
      foreignColumns: [resumeUploads.ownerId, resumeUploads.id],
    }).onDelete('cascade'),
    uniqueIndex('interview_round_document_unique').on(table.ownerId, table.roundId, table.uploadId),
    index('interview_document_owner_upload').on(table.ownerId, table.uploadId),
  ],
);

// Notification preferences are separate from the candidate profile so they
// can evolve without changing matching inputs or profile revision semantics.
// A missing row means the launch defaults declared here and mirrored in
// `notification-delivery.ts`: in-app on, email off (opt-in per kind), quiet
// hours off, immediate delivery, English, Asia/Kolkata. Security notices are
// not represented: they always use in-app and email and cannot be disabled.
export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    ownerId: uuid('owner_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    interviewRemindersInAppEnabled: boolean('interview_reminders_in_app_enabled')
      .notNull()
      .default(true),
    interviewEmailEnabled: boolean('interview_email_enabled').notNull().default(false),
    jobMatchInAppEnabled: boolean('job_match_in_app_enabled').notNull().default(true),
    jobMatchEmailEnabled: boolean('job_match_email_enabled').notNull().default(false),
    applicationInAppEnabled: boolean('application_in_app_enabled').notNull().default(true),
    applicationEmailEnabled: boolean('application_email_enabled').notNull().default(false),
    recruiterInAppEnabled: boolean('recruiter_in_app_enabled').notNull().default(true),
    recruiterEmailEnabled: boolean('recruiter_email_enabled').notNull().default(false),
    locale: text('locale').notNull().default('en'),
    timeZone: text('time_zone').notNull().default('Asia/Kolkata'),
    quietHoursEnabled: boolean('quiet_hours_enabled').notNull().default(false),
    quietHoursStart: text('quiet_hours_start').notNull().default('22:00'),
    quietHoursEnd: text('quiet_hours_end').notNull().default('07:00'),
    digestMode: text('digest_mode').notNull().default('immediate'),
    digestTime: text('digest_time').notNull().default('08:00'),
    jobMatchThresholdPercent: integer('job_match_threshold_percent').notNull().default(70),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('notification_preferences_locale_check', sql`${table.locale} IN ('en', 'te', 'hi')`),
    check(
      'notification_preferences_time_zone_check',
      sql`length(btrim(${table.timeZone})) BETWEEN 1 AND 64`,
    ),
    check(
      'notification_preferences_quiet_hours_check',
      sql`${table.quietHoursStart} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND ${table.quietHoursEnd} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check(
      'notification_preferences_digest_check',
      sql`${table.digestMode} IN ('immediate', 'daily') AND ${table.digestTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check(
      'notification_preferences_threshold_check',
      sql`${table.jobMatchThresholdPercent} BETWEEN 0 AND 100`,
    ),
  ],
);

/**
 * Parse outcome per upload: either parsed content or a rejection code, enforced by a check constraint.
 * New parsed rows keep the extracted text only in `parsedTextEncrypted` (a `CSP1` envelope, see
 * `parsed-content-crypto.ts`) and store `parsed.text` empty; legacy rows hold plaintext text in
 * `parsed` and a null envelope, and stay readable until a backfill re-encrypts them. The derived
 * sub-document stays in `parsed` because matching snapshots project it in SQL.
 */
export const resumeResults = pgTable(
  'resume_results',
  {
    uploadId: uuid('upload_id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    commandId: uuid('command_id')
      .notNull()
      .references(() => outbox.id),
    status: text('status').$type<'parsed' | 'rejected'>().notNull(),
    parsed: jsonb('parsed').$type<z.infer<typeof parsedResumeSchema>>(),
    parsedTextEncrypted: text('parsed_text_encrypted'),
    errorCode: text('error_code').$type<'invalid_document' | 'processing_failed'>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.ownerId, table.uploadId],
      foreignColumns: [resumeUploads.ownerId, resumeUploads.id],
    }),
    uniqueIndex('resume_result_command').on(table.commandId),
    check(
      'resume_result_state_valid',
      sql`
      (${table.status} = 'parsed' AND ${table.parsed} IS NOT NULL AND ${table.errorCode} IS NULL
        AND jsonb_typeof(${table.parsed}) = 'object' AND octet_length(${table.parsed}::text) <= 1048576
        AND (${table.parsedTextEncrypted} IS NULL
          OR (length(${table.parsedTextEncrypted}) BETWEEN 1 AND 1048576
            AND ${table.parsedTextEncrypted} LIKE 'CSP1.%')))
      OR (${table.status} = 'rejected' AND ${table.parsed} IS NULL
        AND ${table.parsedTextEncrypted} IS NULL
        AND ${table.errorCode} IS NOT NULL AND ${table.errorCode} IN ('invalid_document', 'processing_failed'))`,
    ),
  ],
);

/**
 * The owner's per-field decisions about one parsed resume (accept/edit/reject, Stage 4.08).
 * Keyed by owner and upload with a composite foreign key, so a correction can never attach to
 * another owner's upload, and deleted with the upload. Only an `edited` decision carries a
 * value; the parsed result itself is never rewritten.
 */
export const resumeFieldCorrections = pgTable(
  'resume_field_corrections',
  {
    ownerId: uuid('owner_id').notNull(),
    uploadId: uuid('upload_id').notNull(),
    field: text('field').notNull(),
    decision: text('decision').$type<'accepted' | 'edited' | 'rejected'>().notNull(),
    value: text('value'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.uploadId, table.field] }),
    foreignKey({
      columns: [table.ownerId, table.uploadId],
      foreignColumns: [resumeUploads.ownerId, resumeUploads.id],
    }).onDelete('cascade'),
    check(
      'resume_field_correction_field_valid',
      sql`${table.field} IN ('fullName', 'email', 'phone', 'location', 'linkedin', 'github', 'portfolio', 'techStack', 'titles', 'yearsOfExperience', 'education', 'experience')`,
    ),
    check(
      'resume_field_correction_state_valid',
      sql`
      (${table.decision} = 'edited' AND ${table.value} IS NOT NULL AND length(${table.value}) BETWEEN 1 AND 4200)
      OR (${table.decision} IN ('accepted', 'rejected') AND ${table.value} IS NULL)`,
    ),
  ],
);

/**
 * The owner's per-skill decisions about one parsed resume (exclude/rename, Stage 7.02).
 * Same ownership shape as field corrections: composite foreign key to the owner's upload,
 * deleted with it. Only a `renamed` decision carries a replacement; the parsed result
 * itself is never rewritten, and matching reads the corrected effective view.
 */
export const resumeSkillCorrections = pgTable(
  'resume_skill_corrections',
  {
    ownerId: uuid('owner_id').notNull(),
    uploadId: uuid('upload_id').notNull(),
    skill: text('skill').notNull(),
    decision: text('decision').$type<'excluded' | 'renamed'>().notNull(),
    replacement: text('replacement'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.uploadId, table.skill] }),
    foreignKey({
      columns: [table.ownerId, table.uploadId],
      foreignColumns: [resumeUploads.ownerId, resumeUploads.id],
    }).onDelete('cascade'),
    check(
      'resume_skill_correction_state_valid',
      sql`
      length(${table.skill}) BETWEEN 1 AND 120
      AND ((${table.decision} = 'renamed' AND ${table.replacement} IS NOT NULL
            AND length(${table.replacement}) BETWEEN 1 AND 120)
        OR (${table.decision} = 'excluded' AND ${table.replacement} IS NULL))`,
    ),
  ],
);

// What a job board will not tell you, because it is paid by the employer.
//
// Every run records that it saw a posting. Over time that turns into evidence:
// how long a role has actually been open, how many times you have seen it, and
// whether the company quietly re-posted it to look fresh.
//
// Only facts are stored. "Ghost job" is an interpretation and is never written
// here -- the API reports what was observed and lets the reader conclude.
export const jobSightings = pgTable(
  'job_sightings',
  {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    fingerprint: text('fingerprint').notNull(),
    // Denormalised so the listing does not have to open every jsonb document.
    title: text('title').notNull(),
    company: text('company').notNull(),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
    // Distinct searches this posting has turned up in.
    sightings: integer('sightings').notNull().default(1),
    // The date the posting itself claims. Nullable: not every source gives one.
    firstPostedAt: timestamp('first_posted_at', { withTimezone: true }),
    lastPostedAt: timestamp('last_posted_at', { withTimezone: true }),
    // Incremented when the same posting comes back with a newer claimed date,
    // which is a company refreshing a stale listing rather than a new role.
    repostCount: integer('repost_count').notNull().default(0),
    lastRunId: uuid('last_run_id'),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.fingerprint] }),
    index('sighting_owner_last_seen').on(table.ownerId, table.lastSeenAt),
    index('sighting_owner_company').on(table.ownerId, table.company),
    check('sighting_count_positive', sql`${table.sightings} > 0`),
    check('sighting_reposts_valid', sql`${table.repostCount} >= 0`),
  ],
);

// The unified notification spine. One event row per notification, written by
// `enqueueNotification` in notifications.ts; the in-app feed reads these rows
// (an `in_app` delivery row marks feed visibility) and email drains through
// `notification_deliveries`. Payloads carry identifiers only, never copied
// titles, contacts or notes. `dedupeKey` makes generator passes idempotent;
// `readAt`/`retiredAt` are the feed read state.
export const notificationEvents = pgTable(
  'notification_events',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    kind: text('kind').notNull(),
    template: text('template').notNull(),
    locale: text('locale').notNull(),
    payload: jsonb('payload')
      .notNull()
      .default(sql`'{}'::jsonb`),
    dedupeKey: text('dedupe_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    retiredAt: timestamp('retired_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'notification_events_owner_id_fkey',
      columns: [table.ownerId],
      foreignColumns: [users.id],
    }).onDelete('cascade'),
    uniqueIndex('notification_event_owner_dedupe')
      .on(table.ownerId, table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL`),
    index('notification_event_owner_created').on(table.ownerId, table.createdAt, table.id),
    check(
      'notification_events_kind_check',
      sql`${table.kind} IN ('security', 'application', 'interview', 'job_match', 'recruiter', 'digest', 'marketing')`,
    ),
    check('notification_events_locale_check', sql`${table.locale} IN ('en', 'te', 'hi')`),
    check(
      'notification_events_payload_check',
      sql`jsonb_typeof(${table.payload}) = 'object' AND octet_length(${table.payload}::text) <= 4096`,
    ),
    check(
      'notification_events_dedupe_key_check',
      sql`${table.dedupeKey} IS NULL OR length(${table.dedupeKey}) BETWEEN 1 AND 200`,
    ),
  ],
);

/** One row per event and channel, claimed and retried by `NotificationOutbox`. Attempts are capped at five. */
export const notificationDeliveries = pgTable(
  'notification_deliveries',
  {
    eventId: uuid('event_id').notNull(),
    channel: text('channel').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    availableAt: timestamp('available_at', { withTimezone: true }).defaultNow().notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    lastError: text('last_error'),
  },
  (table) => [
    primaryKey({ name: 'notification_deliveries_pkey', columns: [table.eventId, table.channel] }),
    foreignKey({
      name: 'notification_deliveries_event_id_fkey',
      columns: [table.eventId],
      foreignColumns: [notificationEvents.id],
    }).onDelete('cascade'),
    index('notification_delivery_pending')
      .on(table.availableAt, table.eventId)
      .where(sql`${table.status} = 'pending'`),
    check(
      'notification_deliveries_channel_check',
      sql`${table.channel} IN ('in_app', 'email', 'web_push')`,
    ),
    check(
      'notification_deliveries_status_check',
      sql`${table.status} IN ('pending', 'sending', 'delivered', 'dead_letter', 'held', 'digested')`,
    ),
    check('notification_deliveries_attempts_check', sql`${table.attempts} BETWEEN 0 AND 5`),
  ],
);

/** Deliveries that exhausted their attempts, kept for inspection. */
export const notificationDeadLetters = pgTable(
  'notification_dead_letters',
  {
    eventId: uuid('event_id').notNull(),
    channel: text('channel').notNull(),
    attempts: integer('attempts').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: 'notification_dead_letters_pkey', columns: [table.eventId, table.channel] }),
    foreignKey({
      name: 'notification_dead_letters_event_id_channel_fkey',
      columns: [table.eventId, table.channel],
      foreignColumns: [notificationDeliveries.eventId, notificationDeliveries.channel],
    }).onDelete('cascade'),
    check('notification_dead_letters_attempts_check', sql`${table.attempts} BETWEEN 1 AND 5`),
  ],
);

/**
 * Support cases for an account whose mailbox is inaccessible (V12-4.1-014). Each case records who opened
 * it and why, and expires after a fixed window. Nothing here signs anyone in: the case only records and
 * time-limits an operator's identity check, and it is closed when the check ends.
 */
export const supportCases = pgTable(
  'support_cases',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    openedBy: text('opened_by').notNull(),
    openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => [
    check('support_cases_reason_present', sql`length(btrim(${table.reason})) BETWEEN 10 AND 500`),
    check('support_cases_window', sql`${table.expiresAt} > ${table.openedAt}`),
    index('support_cases_owner_open_idx').on(table.ownerId, table.expiresAt),
  ],
);

/**
 * Append-only audit log of privileged and moderation actions (Stage 16). Rows are built by
 * `buildAuditEntry` in `admin.ts`, which redacts secrets from `metadata` before insert, and a
 * database trigger (migration 0010) refuses every UPDATE, DELETE and TRUNCATE, so history
 * cannot be rewritten through the application connection. `actor_id` deliberately has no
 * foreign key: the record of who acted must survive erasure of the actor's account, and a
 * cascading or nulling reference would either delete or rewrite the row. `sequence` gives a
 * total order independent of clock resolution, as on `account_acceptances`.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey(),
    actorId: uuid('actor_id').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    sequence: bigserial('sequence', { mode: 'bigint' }).notNull().unique(),
  },
  (table) => [
    check(
      'audit_logs_actor_role_valid',
      sql`${table.actorRole} IN ('candidate', 'moderator', 'admin', 'super_admin')`,
    ),
    check('audit_logs_action_valid', sql`${table.action} ~ '^[a-z][a-z0-9_.-]{0,127}$'`),
    check('audit_logs_target_type_valid', sql`${table.targetType} ~ '^[a-z][a-z0-9_-]{0,63}$'`),
    check(
      'audit_logs_target_id_bounded',
      sql`${table.targetId} IS NULL OR length(${table.targetId}) BETWEEN 1 AND 256`,
    ),
    check(
      'audit_logs_metadata_bounded',
      sql`jsonb_typeof(${table.metadata}) = 'object' AND octet_length(${table.metadata}::text) <= 4096`,
    ),
    check(
      'audit_logs_request_id_bounded',
      sql`${table.requestId} IS NULL OR length(${table.requestId}) BETWEEN 1 AND 128`,
    ),
    index('audit_logs_actor_created_idx').on(table.actorId, table.createdAt),
    index('audit_logs_action_created_idx').on(table.action, table.createdAt),
    index('audit_logs_target_created_idx').on(table.targetType, table.targetId, table.createdAt),
  ],
);

/**
 * Moderation cases opened by candidate reports (Stage 16). The lifecycle is the state machine
 * in `admin.ts`: open -> in_review -> actioned/dismissed, with one reporter appeal returning
 * the case to review. Reporter, assignee and decider references null out on account erasure
 * so the case record itself survives; `subject_id` is text because subjects span jobs,
 * profiles, messages and accounts.
 */
export const moderationCases = pgTable(
  'moderation_cases',
  {
    id: uuid('id').primaryKey(),
    reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    subjectType: text('subject_type').notNull(),
    subjectId: text('subject_id').notNull(),
    reason: text('reason').notNull(),
    details: text('details').notNull().default(''),
    status: text('status').notNull().default('open'),
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decisionNote: text('decision_note'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    appealReason: text('appeal_reason'),
    appealCount: integer('appeal_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'moderation_cases_subject_type_valid',
      sql`${table.subjectType} IN ('job', 'profile', 'message', 'account', 'service', 'other')`,
    ),
    check(
      'moderation_cases_subject_id_bounded',
      sql`length(btrim(${table.subjectId})) BETWEEN 1 AND 256`,
    ),
    check(
      'moderation_cases_reason_valid',
      sql`${table.reason} IN ('spam', 'scam', 'harassment', 'incorrect', 'duplicate', 'suspicious', 'complaint', 'other')`,
    ),
    check('moderation_cases_details_bounded', sql`length(${table.details}) <= 2000`),
    check(
      'moderation_cases_status_valid',
      sql`${table.status} IN ('open', 'in_review', 'actioned', 'dismissed', 'appealed')`,
    ),
    check(
      'moderation_cases_decision_note_bounded',
      sql`${table.decisionNote} IS NULL OR length(${table.decisionNote}) <= 2000`,
    ),
    check(
      'moderation_cases_appeal_valid',
      sql`${table.appealCount} BETWEEN 0 AND 1
        AND (${table.appealCount} = 0 OR (${table.appealReason} IS NOT NULL AND length(btrim(${table.appealReason})) BETWEEN 1 AND 2000))`,
    ),
    index('moderation_cases_status_created_idx').on(table.status, table.createdAt),
    index('moderation_cases_reporter_created_idx').on(table.reporterId, table.createdAt),
    index('moderation_cases_subject_idx').on(table.subjectType, table.subjectId),
  ],
);

/**
 * Privacy (data-subject) requests: access, erasure and rectification (Stage 16). `due_at` is
 * 30 days after receipt (`privacyRequestDueAt` in `admin.ts`); the lifecycle is received ->
 * in_progress -> completed/rejected, or withdrawn by the requester. `owner_id` nulls out on
 * account erasure so proof that a request was handled survives the erasure it asked for.
 */
export const privacyRequests = pgTable(
  'privacy_requests',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    status: text('status').notNull().default('received'),
    details: text('details').notNull().default(''),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    handledBy: uuid('handled_by').references(() => users.id, { onDelete: 'set null' }),
    resolutionNote: text('resolution_note'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'privacy_requests_type_valid',
      sql`${table.type} IN ('access', 'erasure', 'rectification')`,
    ),
    check(
      'privacy_requests_status_valid',
      sql`${table.status} IN ('received', 'in_progress', 'completed', 'rejected', 'withdrawn')`,
    ),
    check('privacy_requests_details_bounded', sql`length(${table.details}) <= 2000`),
    check('privacy_requests_due_after_creation', sql`${table.dueAt} > ${table.createdAt}`),
    check(
      'privacy_requests_resolution_valid',
      sql`(${table.status} IN ('completed', 'rejected', 'withdrawn') AND ${table.resolvedAt} IS NOT NULL)
        OR (${table.status} IN ('received', 'in_progress') AND ${table.resolvedAt} IS NULL)`,
    ),
    check(
      'privacy_requests_resolution_note_bounded',
      sql`${table.resolutionNote} IS NULL OR length(${table.resolutionNote}) <= 2000`,
    ),
    index('privacy_requests_owner_created_idx').on(table.ownerId, table.createdAt),
    index('privacy_requests_status_due_idx').on(table.status, table.dueAt),
  ],
);

/**
 * Candidate verification attestation (16.05), claims-only: the candidate
 * confirms the profile details are their own and accurate, with an
 * optional bounded statement, and an administrator reviews that claim.
 * No identity documents are collected and `verified_claim` never means
 * identity was verified. One row per candidate; withdrawal clears the
 * statement and confirmations. Rows cascade with the account, which is
 * what DSAR erasure relies on; the decider reference nulls out if the
 * administrator's own account is erased.
 */
export const candidateVerifications = pgTable(
  'candidate_verifications',
  {
    ownerId: uuid('owner_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    statement: text('statement').notNull().default(''),
    confirmsOwnProfile: boolean('confirms_own_profile').notNull().default(false),
    confirmsAccurate: boolean('confirms_accurate').notNull().default(false),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'candidate_verifications_status_valid',
      sql`${table.status} IN ('pending', 'verified_claim', 'rejected', 'suspended', 'withdrawn')`,
    ),
    check('candidate_verifications_statement_bounded', sql`length(${table.statement}) <= 500`),
    check(
      'candidate_verifications_attestation_consistent',
      sql`(${table.status} = 'withdrawn' AND ${table.statement} = ''
          AND ${table.confirmsOwnProfile} = false AND ${table.confirmsAccurate} = false
          AND ${table.submittedAt} IS NULL AND ${table.decidedAt} IS NULL)
        OR (${table.status} <> 'withdrawn' AND ${table.confirmsOwnProfile} = true
          AND ${table.confirmsAccurate} = true AND ${table.submittedAt} IS NOT NULL)`,
    ),
    check(
      'candidate_verifications_decision_consistent',
      sql`(${table.status} IN ('verified_claim', 'rejected', 'suspended')
          AND ${table.decidedAt} IS NOT NULL)
        OR (${table.status} IN ('pending', 'withdrawn') AND ${table.decidedAt} IS NULL)`,
    ),
    index('candidate_verifications_status_submitted_idx').on(table.status, table.submittedAt),
  ],
);

/**
 * Recruiter/employer portal (Stage 13), feature-flagged off in the API. Employers must be
 * identity-verified before publishing; candidate consent rows are written only by the
 * candidate. No recruiter surface is reachable while the flag is off, and registration
 * remains disabled pending owner self-approved legal text (B-03).
 */
export const employers = pgTable(
  'employers',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    domain: text('domain').notNull(),
    verificationStatus: text('verification_status').notNull().default('unverified'),
    // Company profile (13.03): member-visible only, never a public page.
    // The website is stored only as an https URL (enforced in the API and
    // by the check below); the other fields are plain bounded text.
    description: text('description').notNull().default(''),
    industry: text('industry'),
    headquarters: text('headquarters'),
    website: text('website'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('employers_name_bounded', sql`length(btrim(${table.name})) BETWEEN 1 AND 200`),
    check('employers_domain_bounded', sql`length(btrim(${table.domain})) BETWEEN 3 AND 253`),
    check(
      'employers_verification_valid',
      sql`${table.verificationStatus} IN ('unverified', 'pending', 'verified', 'rejected', 'suspended')`,
    ),
    check('employers_description_bounded', sql`length(${table.description}) <= 2000`),
    check(
      'employers_industry_bounded',
      sql`${table.industry} IS NULL OR length(${table.industry}) <= 120`,
    ),
    check(
      'employers_headquarters_bounded',
      sql`${table.headquarters} IS NULL OR length(${table.headquarters}) <= 200`,
    ),
    check(
      'employers_website_https_bounded',
      sql`${table.website} IS NULL OR (length(${table.website}) <= 500 AND ${table.website} LIKE 'https://%')`,
    ),
    uniqueIndex('employers_domain_unique').on(table.domain),
  ],
);

export const employerMembers = pgTable(
  'employer_members',
  {
    employerId: uuid('employer_id')
      .notNull()
      .references(() => employers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    teamRole: text('team_role').notNull().default('viewer'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: 'employer_members_pkey', columns: [table.employerId, table.userId] }),
    check(
      'employer_members_role_valid',
      sql`${table.teamRole} IN ('viewer', 'recruiter', 'admin', 'owner')`,
    ),
    index('employer_members_user_idx').on(table.userId),
  ],
);

/**
 * Team member invitations (13.15), flagged off with the portal. An invite
 * grants nothing by itself: membership is created only when the invited
 * account accepts before expiry. One pending invite per employer/account.
 */
export const employerMemberInvitations = pgTable(
  'employer_member_invitations',
  {
    id: uuid('id').primaryKey(),
    employerId: uuid('employer_id')
      .notNull()
      .references(() => employers.id, { onDelete: 'cascade' }),
    invitedUserId: uuid('invited_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    teamRole: text('team_role').notNull().default('viewer'),
    status: text('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'employer_member_invitations_role_valid',
      sql`${table.teamRole} IN ('viewer', 'recruiter', 'admin', 'owner')`,
    ),
    check(
      'employer_member_invitations_status_valid',
      sql`${table.status} IN ('pending', 'accepted', 'declined', 'revoked', 'expired')`,
    ),
    check(
      'employer_member_invitations_expiry_after_creation',
      sql`${table.expiresAt} > ${table.createdAt}`,
    ),
    check(
      'employer_member_invitations_response_consistent',
      sql`(${table.status} = 'pending' AND ${table.respondedAt} IS NULL)
        OR (${table.status} <> 'pending' AND ${table.respondedAt} IS NOT NULL)`,
    ),
    uniqueIndex('employer_member_invitations_pending_unique')
      .on(table.employerId, table.invitedUserId)
      .where(sql`${table.status} = 'pending'`),
    index('employer_member_invitations_invited_idx').on(table.invitedUserId, table.status),
    index('employer_member_invitations_employer_idx').on(table.employerId, table.status),
  ],
);

export const employerPostings = pgTable(
  'employer_postings',
  {
    id: uuid('id').primaryKey(),
    employerId: uuid('employer_id')
      .notNull()
      .references(() => employers.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: text('status').notNull().default('draft'),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'set null' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('employer_postings_title_bounded', sql`length(btrim(${table.title})) BETWEEN 1 AND 200`),
    check('employer_postings_description_bounded', sql`length(${table.description}) <= 20000`),
    check(
      'employer_postings_status_valid',
      sql`${table.status} IN ('draft', 'pending_approval', 'published', 'paused', 'expired', 'rejected')`,
    ),
    check(
      'employer_postings_four_eyes',
      sql`${table.approvedBy} IS NULL OR ${table.submittedBy} IS NULL OR ${table.approvedBy} <> ${table.submittedBy}`,
    ),
    index('employer_postings_employer_status_idx').on(table.employerId, table.status),
  ],
);

/** Candidate-owned discoverability consent; recruiters can never write this row. */
export const candidateConsents = pgTable(
  'candidate_consents',
  {
    ownerId: uuid('owner_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    discoverable: boolean('discoverable').notNull().default(false),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'candidate_consents_withdrawal_wins',
      sql`${table.withdrawnAt} IS NULL OR ${table.discoverable} = false`,
    ),
  ],
);

export const recruiterInvitations = pgTable(
  'recruiter_invitations',
  {
    id: uuid('id').primaryKey(),
    employerId: uuid('employer_id')
      .notNull()
      .references(() => employers.id, { onDelete: 'cascade' }),
    candidateId: uuid('candidate_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('sent'),
    pipelineStage: text('pipeline_stage').notNull().default('invited'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'recruiter_invitations_status_valid',
      sql`${table.status} IN ('sent', 'accepted', 'declined', 'withdrawn', 'expired')`,
    ),
    check(
      'recruiter_invitations_stage_valid',
      sql`${table.pipelineStage} IN ('sourced', 'invited', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')`,
    ),
    uniqueIndex('recruiter_invitations_pair_unique').on(table.employerId, table.candidateId),
    index('recruiter_invitations_candidate_idx').on(table.candidateId, table.status),
  ],
);

/**
 * Verified referrals (Stage 14), feature-flagged off in the API. Referrers need verified
 * identity plus a verified company association; introductions need consent from both
 * sides; revocation deletes shared details and messages, keeping an audit stub.
 */
export const referrerProfiles = pgTable(
  'referrer_profiles',
  {
    ownerId: uuid('owner_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyName: text('company_name').notNull(),
    companyDomain: text('company_domain').notNull(),
    // Domain part of the claimed work email only; the full address is never stored.
    workEmailDomain: text('work_email_domain'),
    verificationStatus: text('verification_status').notNull().default('unverified'),
    associationVerified: boolean('association_verified').notNull().default(false),
    available: boolean('available').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'referrer_profiles_company_bounded',
      sql`length(btrim(${table.companyName})) BETWEEN 1 AND 200 AND length(btrim(${table.companyDomain})) BETWEEN 3 AND 253`,
    ),
    check(
      'referrer_profiles_work_email_domain_bounded',
      sql`${table.workEmailDomain} IS NULL OR length(btrim(${table.workEmailDomain})) BETWEEN 3 AND 253`,
    ),
    check(
      'referrer_profiles_verification_valid',
      sql`${table.verificationStatus} IN ('unverified', 'pending', 'verified', 'rejected', 'suspended')`,
    ),
    check(
      'referrer_profiles_availability_gated',
      sql`${table.available} = false OR (${table.verificationStatus} = 'verified' AND ${table.associationVerified} = true)`,
    ),
  ],
);

export const referralRequests = pgTable(
  'referral_requests',
  {
    id: uuid('id').primaryKey(),
    candidateId: uuid('candidate_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    referrerId: uuid('referrer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    message: text('message').notNull().default(''),
    candidateConsented: boolean('candidate_consented').notNull().default(false),
    referrerConsented: boolean('referrer_consented').notNull().default(false),
    outcome: text('outcome').notNull().default('unknown'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'referral_requests_status_valid',
      sql`${table.status} IN ('pending', 'accepted', 'declined', 'introduced', 'completed', 'withdrawn', 'revoked', 'expired')`,
    ),
    check('referral_requests_message_bounded', sql`length(${table.message}) <= 2000`),
    check('referral_requests_not_self', sql`${table.candidateId} <> ${table.referrerId}`),
    check(
      'referral_requests_outcome_valid',
      sql`${table.outcome} IN ('unknown', 'applied', 'interviewing', 'offer', 'hired', 'not_progressed')`,
    ),
    check(
      'referral_requests_revocation_erases',
      sql`${table.status} <> 'revoked' OR (${table.message} = '' AND ${table.candidateConsented} = false AND ${table.referrerConsented} = false AND ${table.revokedAt} IS NOT NULL)`,
    ),
    index('referral_requests_candidate_idx').on(table.candidateId, table.createdAt),
    index('referral_requests_referrer_idx').on(table.referrerId, table.status),
  ],
);

/**
 * Recruiter interview schedules (13.13), feature-flagged off in the API. A row
 * exists only for an accepted invitation; `details` (meeting link or place) is
 * participant-only, bounded, and never copied into audit metadata. Rows cascade
 * with the invitation, employer and candidate accounts.
 */
export const recruiterInterviewSchedules = pgTable(
  'recruiter_interview_schedules',
  {
    id: uuid('id').primaryKey(),
    invitationId: uuid('invitation_id')
      .notNull()
      .references(() => recruiterInvitations.id, { onDelete: 'cascade' }),
    employerId: uuid('employer_id')
      .notNull()
      .references(() => employers.id, { onDelete: 'cascade' }),
    candidateId: uuid('candidate_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    proposedBy: uuid('proposed_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    timeZone: text('time_zone').notNull(),
    format: text('format').notNull(),
    details: text('details').notNull().default(''),
    status: text('status').notNull().default('proposed'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'recruiter_schedules_window_valid',
      sql`${table.endsAt} > ${table.startsAt} AND ${table.endsAt} - ${table.startsAt} <= interval '8 hours'`,
    ),
    check(
      'recruiter_schedules_status_valid',
      sql`${table.status} IN ('proposed', 'confirmed', 'declined', 'cancelled')`,
    ),
    check(
      'recruiter_schedules_format_valid',
      sql`${table.format} IN ('video', 'phone', 'in_person')`,
    ),
    check(
      'recruiter_schedules_text_bounded',
      sql`length(btrim(${table.timeZone})) BETWEEN 1 AND 128 AND length(${table.details}) <= 500`,
    ),
    index('recruiter_schedules_invitation_idx').on(table.invitationId, table.startsAt),
    index('recruiter_schedules_candidate_idx').on(table.candidateId, table.startsAt),
  ],
);

/**
 * Referral message thread (14.06), feature-flagged off in the API. Messages exist
 * only between the two participants of an accepted/introduced request; revocation
 * deletes every row for the request, and rows cascade with the request and sender
 * accounts for erasure.
 */
export const referralMessages = pgTable(
  'referral_messages',
  {
    id: uuid('id').primaryKey(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => referralRequests.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('referral_messages_body_bounded', sql`length(btrim(${table.body})) BETWEEN 1 AND 2000`),
    index('referral_messages_request_idx').on(table.requestId, table.createdAt),
    index('referral_messages_sender_idx').on(table.senderId, table.createdAt),
  ],
);

/**
 * Recruiter message thread (13.11), feature-flagged off in the API. Messages
 * exist only between the invited candidate and the employer's team for an
 * accepted invitation; rows cascade with the invitation and sender accounts
 * for erasure.
 */
export const recruiterMessages = pgTable(
  'recruiter_messages',
  {
    id: uuid('id').primaryKey(),
    invitationId: uuid('invitation_id')
      .notNull()
      .references(() => recruiterInvitations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('recruiter_messages_body_bounded', sql`length(btrim(${table.body})) BETWEEN 1 AND 2000`),
    index('recruiter_messages_invitation_idx').on(table.invitationId, table.createdAt),
    index('recruiter_messages_sender_idx').on(table.senderId, table.createdAt),
  ],
);

/**
 * Saved resume-builder documents (Stage 10 persistence). Each save is an immutable
 * version inside a candidate-owned group; editing and saving again appends the next
 * version instead of overwriting history. The JSON document is validated by
 * `resumeDocumentSchema` before insert and bounded again here, so a direct database
 * write cannot store an unbounded or non-object document. Rows cascade with the
 * account, which is what DSAR erasure relies on.
 */
export const resumeBuilderDocuments = pgTable(
  'resume_builder_documents',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id').notNull(),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    templateId: text('template_id').notNull().default('classic'),
    document: jsonb('document').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'resume_builder_documents_title_bounded',
      sql`length(btrim(${table.title})) BETWEEN 1 AND 160`,
    ),
    check(
      'resume_builder_documents_template_valid',
      sql`${table.templateId} IN ('classic', 'modern', 'compact', 'minimal', 'executive')`,
    ),
    check('resume_builder_documents_version_positive', sql`${table.version} BETWEEN 1 AND 1000`),
    check(
      'resume_builder_documents_document_bounded',
      sql`jsonb_typeof(${table.document}) = 'object' AND octet_length(${table.document}::text) <= 131072`,
    ),
    uniqueIndex('resume_builder_documents_owner_group_version').on(
      table.ownerId,
      table.groupId,
      table.version,
    ),
    index('resume_builder_documents_owner_created_idx').on(table.ownerId, table.createdAt),
  ],
);

/**
 * Subjects hidden by an actioned moderation case (Stage 16 hide/restore). One row per
 * subject; a later dismissal of the same subject (appeal overturned) deletes the row and
 * restores visibility. `subject_id` is text for the same reason as `moderation_cases`:
 * for jobs it is the posting fingerprint, which is what market/search reads filter on.
 */
export const moderatedSubjects = pgTable(
  'moderated_subjects',
  {
    subjectType: text('subject_type').notNull(),
    subjectId: text('subject_id').notNull(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => moderationCases.id, { onDelete: 'cascade' }),
    hiddenBy: uuid('hidden_by').references(() => users.id, { onDelete: 'set null' }),
    hiddenAt: timestamp('hidden_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.subjectType, table.subjectId] }),
    check(
      'moderated_subjects_type_valid',
      sql`${table.subjectType} IN ('job', 'profile', 'message', 'account', 'service', 'other')`,
    ),
    check(
      'moderated_subjects_id_bounded',
      sql`length(btrim(${table.subjectId})) BETWEEN 1 AND 256`,
    ),
  ],
);

/**
 * Saved searches with optional alerts (Stage 12). A saved search is the candidate's own
 * named query plus a daily/weekly alert schedule; the notification generator matches it
 * against the candidate's own recent search results and enqueues job-match alerts on the
 * unified spine. Rows cascade with the account (DSAR erasure also deletes them explicitly).
 */
export const savedSearches = pgTable(
  'saved_searches',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    query: text('query').notNull(),
    schedule: text('schedule').notNull().default('daily'),
    alertEnabled: boolean('alert_enabled').notNull().default(true),
    lastAlertedAt: timestamp('last_alerted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('saved_searches_name_bounded', sql`length(btrim(${table.name})) BETWEEN 1 AND 80`),
    check('saved_searches_query_bounded', sql`length(btrim(${table.query})) BETWEEN 1 AND 200`),
    check('saved_searches_schedule_valid', sql`${table.schedule} IN ('daily', 'weekly', 'off')`),
    uniqueIndex('saved_searches_owner_name_unique').on(table.ownerId, sql`lower(${table.name})`),
    index('saved_searches_owner_created_idx').on(table.ownerId, table.createdAt),
  ],
);

/**
 * Candidate-captured job offers (Stages 11.14 / 15.08, decision tracking 9.11). Components are the annual
 * figures exactly as read off the offer letter; breakdowns are computed
 * deterministically on read, never stored, so arithmetic fixes apply to old rows.
 * Private to the owner; cascade with the account (DSAR erasure deletes explicitly).
 */
export const offers = pgTable(
  'offers',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    currency: text('currency').notNull().default('INR'),
    components: jsonb('components').$type<OfferComponents>().notNull(),
    // 9.11 decision tracking: candidate-reported only, never inferred or sent
    // to an employer. The lead link is optional and clears if the lead goes.
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    decisionStatus: text('decision_status')
      .$type<'pending' | 'negotiating' | 'accepted' | 'declined'>()
      .notNull()
      .default('pending'),
    decisionDeadline: date('decision_deadline'),
    negotiationNote: text('negotiation_note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('offers_label_bounded', sql`length(btrim(${table.label})) BETWEEN 1 AND 120`),
    check('offers_currency_code', sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check('offers_components_object', sql`jsonb_typeof(${table.components}) = 'object'`),
    check(
      'offers_decision_status_valid',
      sql`${table.decisionStatus} IN ('pending', 'negotiating', 'accepted', 'declined')`,
    ),
    check('offers_negotiation_note_bounded', sql`length(${table.negotiationNote}) <= 1000`),
    index('offers_owner_created_idx').on(table.ownerId, table.createdAt),
    index('offers_lead_idx').on(table.leadId),
  ],
);

/**
 * Fraud investigations (16.08) opened from a moderation case. Internal case
 * tooling only: an investigation never hides a subject or decides the
 * moderation case by itself, and its summary/evidence/decision text is
 * never shown to the reporter or subject and never copied into audit
 * metadata. Opener/decider references null out on account erasure so the
 * record survives anonymised; the row cascades with its moderation case.
 * At most one active (open/in_progress) investigation per case, enforced
 * by the partial unique index below as well as the API transaction.
 */
export const fraudInvestigations = pgTable(
  'fraud_investigations',
  {
    id: uuid('id').primaryKey(),
    moderationCaseId: uuid('moderation_case_id')
      .notNull()
      .references(() => moderationCases.id, { onDelete: 'cascade' }),
    status: text('status')
      .$type<'open' | 'in_progress' | 'decided' | 'closed'>()
      .notNull()
      .default('open'),
    summary: text('summary').notNull(),
    openedBy: uuid('opened_by').references(() => users.id, { onDelete: 'set null' }),
    outcome: text('outcome').$type<
      'confirmed_fraud' | 'not_fraud' | 'inconclusive' | 'referred' | null
    >(),
    decisionNote: text('decision_note'),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'fraud_investigations_status_valid',
      sql`${table.status} IN ('open', 'in_progress', 'decided', 'closed')`,
    ),
    check(
      'fraud_investigations_summary_bounded',
      sql`length(btrim(${table.summary})) BETWEEN 1 AND 1000`,
    ),
    check(
      'fraud_investigations_outcome_valid',
      sql`${table.outcome} IS NULL OR ${table.outcome} IN ('confirmed_fraud', 'not_fraud', 'inconclusive', 'referred')`,
    ),
    check(
      'fraud_investigations_decision_valid',
      sql`(${table.status} IN ('decided', 'closed') AND ${table.outcome} IS NOT NULL AND ${table.decidedAt} IS NOT NULL)
        OR (${table.status} IN ('open', 'in_progress') AND ${table.outcome} IS NULL AND ${table.decidedAt} IS NULL AND ${table.closedAt} IS NULL)`,
    ),
    check(
      'fraud_investigations_decision_note_bounded',
      sql`${table.decisionNote} IS NULL OR length(${table.decisionNote}) <= 2000`,
    ),
    check(
      'fraud_investigations_closed_valid',
      sql`(${table.status} = 'closed') = (${table.closedAt} IS NOT NULL)`,
    ),
    uniqueIndex('fraud_investigations_one_active_per_case')
      .on(table.moderationCaseId)
      .where(sql`${table.status} IN ('open', 'in_progress')`),
    index('fraud_investigations_status_created_idx').on(table.status, table.createdAt),
    index('fraud_investigations_case_idx').on(table.moderationCaseId, table.createdAt),
  ],
);

/**
 * Bounded evidence notes on a fraud investigation (16.08), append-only
 * through the API. Secret-shaped text is refused before insert
 * (`investigationText` in admin.ts); the author reference nulls out on
 * account erasure.
 */
export const fraudInvestigationEvidence = pgTable(
  'fraud_investigation_evidence',
  {
    id: uuid('id').primaryKey(),
    investigationId: uuid('investigation_id')
      .notNull()
      .references(() => fraudInvestigations.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'fraud_investigation_evidence_note_bounded',
      sql`length(btrim(${table.note})) BETWEEN 1 AND 2000`,
    ),
    index('fraud_investigation_evidence_investigation_idx').on(
      table.investigationId,
      table.createdAt,
    ),
  ],
);

/**
 * Candidate-approved status proposals from pasted text (12.16). Only the
 * classification is stored — proposed status, confidence, matched signal
 * ids, a SHA-256 of the normalised pasted text and its length — never the
 * pasted text itself. `base_revision` pins the lead revision the proposal
 * was made against, so approval can refuse a lead edited since. Rows are
 * owner-scoped through the composite lead foreign key and cascade with
 * the lead (DSAR erasure deletes leads explicitly).
 */
export const leadStatusProposals = pgTable(
  'lead_status_proposals',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    leadId: uuid('lead_id').notNull(),
    proposedStatus: text('proposed_status')
      .$type<'applied' | 'interviewing' | 'offer' | 'rejected'>()
      .notNull(),
    confidence: text('confidence').$type<'high' | 'medium' | 'low'>().notNull(),
    signals: text('signals').array().notNull(),
    snippetHash: text('snippet_hash').notNull(),
    snippetLength: integer('snippet_length').notNull(),
    baseStatus: text('base_status').notNull(),
    baseRevision: integer('base_revision').notNull(),
    state: text('state')
      .$type<'pending' | 'approved' | 'rejected' | 'superseded'>()
      .notNull()
      .default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'lead_status_proposals_owner_lead_fk',
      columns: [table.ownerId, table.leadId],
      foreignColumns: [leads.ownerId, leads.id],
    }).onDelete('cascade'),
    check(
      'lead_status_proposals_status_valid',
      sql`${table.proposedStatus} IN ('applied', 'interviewing', 'offer', 'rejected')`,
    ),
    check(
      'lead_status_proposals_confidence_valid',
      sql`${table.confidence} IN ('high', 'medium', 'low')`,
    ),
    check(
      'lead_status_proposals_signals_bounded',
      sql`cardinality(${table.signals}) BETWEEN 1 AND 12`,
    ),
    check(
      'lead_status_proposals_hash_valid',
      sql`${table.snippetHash} ~ '^[0-9a-f]{64}$' AND ${table.snippetLength} BETWEEN 10 AND 8000`,
    ),
    check(
      'lead_status_proposals_base_valid',
      sql`${table.baseStatus} IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'archived')
        AND ${table.baseRevision} > 0`,
    ),
    check(
      'lead_status_proposals_state_valid',
      sql`${table.state} IN ('pending', 'approved', 'rejected', 'superseded')
        AND (${table.state} = 'pending') = (${table.decidedAt} IS NULL)`,
    ),
    index('lead_status_proposals_owner_lead_idx').on(table.ownerId, table.leadId, table.createdAt),
  ],
);

/**
 * Candidate-owned skill study plan (15.11): one row per skill the candidate
 * chose to work on, with their own status, optional target date and note.
 * No learning-path content is generated or stored — the plan is the
 * candidate's own record against the missing-skill summary. Private to the
 * owner; cascade with the account (DSAR erasure also deletes explicitly,
 * and the rows are included in the owner's export). One entry per skill,
 * case-insensitive, enforced by the unique index below.
 */
export const skillStudyPlans = pgTable(
  'skill_study_plans',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    skill: text('skill').notNull(),
    status: text('status').$type<'planned' | 'learning' | 'done'>().notNull().default('planned'),
    targetDate: date('target_date'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('skill_study_plans_skill_bounded', sql`length(btrim(${table.skill})) BETWEEN 1 AND 80`),
    check(
      'skill_study_plans_status_valid',
      sql`${table.status} IN ('planned', 'learning', 'done')`,
    ),
    check(
      'skill_study_plans_note_bounded',
      sql`${table.note} IS NULL OR length(${table.note}) <= 1000`,
    ),
    uniqueIndex('skill_study_plans_owner_skill_unique').on(
      table.ownerId,
      sql`lower(${table.skill})`,
    ),
    index('skill_study_plans_owner_created_idx').on(table.ownerId, table.createdAt),
  ],
);

/**
 * Candidate-owned networking contacts (Batch 129): people the candidate
 * already knows, recorded by the candidate with their own notes and
 * follow-up dates. CareerScope never discovers, scrapes, messages or
 * verifies these people and never shares contacts with recruiters or
 * employers. Private to the owner; cascade with the account (DSAR erasure
 * also deletes explicitly, and rows are included in the owner's export).
 * One entry per name+company, case-insensitive, enforced below.
 */
export const networkContacts = pgTable(
  'network_contacts',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    company: text('company'),
    role: text('role'),
    relationship: text('relationship')
      .$type<'recruiter' | 'hiring_manager' | 'mentor' | 'peer' | 'referrer' | 'other'>()
      .notNull()
      .default('other'),
    email: text('email'),
    profileUrl: text('profile_url'),
    lastContactedOn: date('last_contacted_on'),
    nextFollowUpOn: date('next_follow_up_on'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('network_contacts_name_bounded', sql`length(btrim(${table.name})) BETWEEN 1 AND 160`),
    check(
      'network_contacts_relationship_valid',
      sql`${table.relationship} IN ('recruiter', 'hiring_manager', 'mentor', 'peer', 'referrer', 'other')`,
    ),
    check(
      'network_contacts_fields_bounded',
      sql`(${table.company} IS NULL OR length(${table.company}) <= 200)
        AND (${table.role} IS NULL OR length(${table.role}) <= 160)
        AND (${table.email} IS NULL OR length(${table.email}) <= 254)
        AND (${table.profileUrl} IS NULL OR length(${table.profileUrl}) <= 2048)
        AND (${table.note} IS NULL OR length(${table.note}) <= 2000)`,
    ),
    uniqueIndex('network_contacts_owner_name_company_unique').on(
      table.ownerId,
      sql`lower(${table.name})`,
      sql`lower(coalesce(${table.company}, ''))`,
    ),
    index('network_contacts_owner_follow_up_idx').on(table.ownerId, table.nextFollowUpOn),
  ],
);

/**
 * Durable AI usage ledger (10.14/16.17): append-only settled-attempt rows
 * (feature/model/outcome/token counts/cost metadata only — no prompt,
 * response or account identifiers), so AI spend survives restarts and is
 * visible across processes. The gateway stays disabled by default and
 * writes nothing until a settled attempt exists.
 */
export const aiUsageLedger = pgTable(
  'ai_usage_ledger',
  {
    id: uuid('id').primaryKey(),
    feature: text('feature').notNull(),
    model: text('model'),
    outcome: text('outcome').notNull(),
    attempts: integer('attempts').notNull(),
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    costMicroUsd: integer('cost_micro_usd').notNull(),
    costSource: text('cost_source').notNull(),
    spentAfterMicroUsd: integer('spent_after_micro_usd').notNull(),
    remainingAfterMicroUsd: integer('remaining_after_micro_usd').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('ai_usage_ledger_feature_bounded', sql`${table.feature} ~ '^[a-z0-9][a-z0-9-]{0,63}$'`),
    check(
      'ai_usage_ledger_outcome_valid',
      sql`${table.outcome} IN ('ok', 'disabled', 'invalid-config', 'invalid-request', 'input-too-large', 'budget-exhausted', 'unavailable', 'timeout', 'provider-error', 'invalid-response')`,
    ),
    check('ai_usage_ledger_attempts_bounded', sql`${table.attempts} BETWEEN 1 AND 10`),
    check(
      'ai_usage_ledger_cost_bounded',
      sql`${table.costMicroUsd} BETWEEN 0 AND 1000000
        AND ${table.spentAfterMicroUsd} BETWEEN 0 AND 1000000
        AND ${table.remainingAfterMicroUsd} BETWEEN 0 AND 1000000`,
    ),
    check(
      'ai_usage_ledger_cost_source_valid',
      sql`${table.costSource} IN ('provider', 'estimate', 'mixed', 'none')`,
    ),
    index('ai_usage_ledger_created_idx').on(table.createdAt),
  ],
);

/**
 * Content management entries (16.11). The plain columns are the editable
 * working copy; the `published_*` columns are the snapshot readers see.
 * Publishing copies the working copy into the snapshot in one transaction,
 * so a draft or in-review revision never changes public content, and
 * archiving withdraws the snapshot from public reads without deleting it.
 * The withdrawal is recorded in `snapshot_withdrawn`, set on archiving
 * and cleared only by publishing, so returning an archived entry to
 * draft never makes the withdrawn snapshot public again.
 * Scheduling copies the reviewed working copy into the `scheduled_*`
 * snapshot with a future `scheduled_publish_at`; public reads serve that
 * snapshot as the next version only once the time is reached, and until
 * then keep serving the published snapshot, so scheduling a revision
 * never takes the live version down early.
 * Author and editor references null out if that administrator's account is
 * erased; the entry itself is platform content, not personal data.
 */
export const contentEntries = pgTable(
  'content_entries',
  {
    id: uuid('id').primaryKey(),
    slug: text('slug').notNull(),
    status: text('status').notNull().default('draft'),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    metaTitle: text('meta_title').notNull(),
    metaDescription: text('meta_description').notNull(),
    sections: jsonb('sections').$type<ContentSection[]>().notNull(),
    publishedTitle: text('published_title'),
    publishedSummary: text('published_summary'),
    publishedMetaTitle: text('published_meta_title'),
    publishedMetaDescription: text('published_meta_description'),
    publishedSections: jsonb('published_sections').$type<ContentSection[]>(),
    publishedVersion: integer('published_version').notNull().default(0),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    snapshotWithdrawn: boolean('snapshot_withdrawn').notNull().default(false),
    scheduledTitle: text('scheduled_title'),
    scheduledSummary: text('scheduled_summary'),
    scheduledMetaTitle: text('scheduled_meta_title'),
    scheduledMetaDescription: text('scheduled_meta_description'),
    scheduledSections: jsonb('scheduled_sections').$type<ContentSection[]>(),
    scheduledPublishAt: timestamp('scheduled_publish_at', { withTimezone: true }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('content_entries_slug_unique').on(table.slug),
    check(
      'content_entries_slug_valid',
      sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(${table.slug}) <= 80`,
    ),
    check(
      'content_entries_status_valid',
      sql`${table.status} IN ('draft', 'in_review', 'scheduled', 'published', 'archived')`,
    ),
    check('content_entries_title_bounded', sql`length(btrim(${table.title})) BETWEEN 1 AND 160`),
    check(
      'content_entries_summary_bounded',
      sql`length(btrim(${table.summary})) BETWEEN 1 AND 400`,
    ),
    check(
      'content_entries_meta_bounded',
      sql`length(btrim(${table.metaTitle})) BETWEEN 1 AND 70
        AND length(btrim(${table.metaDescription})) BETWEEN 1 AND 200`,
    ),
    check(
      'content_entries_sections_bounded',
      sql`jsonb_typeof(${table.sections}) = 'array'
        AND jsonb_array_length(${table.sections}) BETWEEN 1 AND 20
        AND octet_length(${table.sections}::text) <= 262144`,
    ),
    check(
      'content_entries_snapshot_consistent',
      sql`(${table.publishedVersion} = 0 AND ${table.publishedAt} IS NULL
          AND ${table.publishedTitle} IS NULL AND ${table.publishedSummary} IS NULL
          AND ${table.publishedMetaTitle} IS NULL AND ${table.publishedMetaDescription} IS NULL
          AND ${table.publishedSections} IS NULL)
        OR (${table.publishedVersion} >= 1 AND ${table.publishedAt} IS NOT NULL
          AND ${table.publishedTitle} IS NOT NULL AND ${table.publishedSummary} IS NOT NULL
          AND ${table.publishedMetaTitle} IS NOT NULL
          AND ${table.publishedMetaDescription} IS NOT NULL
          AND ${table.publishedSections} IS NOT NULL
          AND jsonb_typeof(${table.publishedSections}) = 'array')`,
    ),
    check(
      'content_entries_snapshot_withdrawal_consistent',
      sql`(${table.status} <> 'archived' OR ${table.publishedVersion} = 0
          OR ${table.snapshotWithdrawn})
        AND (${table.status} <> 'published' OR NOT ${table.snapshotWithdrawn})`,
    ),
    check(
      'content_entries_schedule_consistent',
      sql`(${table.status} <> 'scheduled' AND ${table.scheduledPublishAt} IS NULL
          AND ${table.scheduledTitle} IS NULL AND ${table.scheduledSummary} IS NULL
          AND ${table.scheduledMetaTitle} IS NULL
          AND ${table.scheduledMetaDescription} IS NULL
          AND ${table.scheduledSections} IS NULL)
        OR (${table.status} = 'scheduled' AND ${table.scheduledPublishAt} IS NOT NULL
          AND ${table.scheduledTitle} IS NOT NULL
          AND ${table.scheduledSummary} IS NOT NULL
          AND ${table.scheduledMetaTitle} IS NOT NULL
          AND ${table.scheduledMetaDescription} IS NOT NULL
          AND ${table.scheduledSections} IS NOT NULL
          AND jsonb_typeof(${table.scheduledSections}) = 'array'
          AND jsonb_array_length(${table.scheduledSections}) BETWEEN 1 AND 20
          AND octet_length(${table.scheduledSections}::text) <= 262144)`,
    ),
    index('content_entries_status_updated_idx').on(table.status, table.updatedAt),
    index('content_entries_scheduled_publish_idx').on(table.scheduledPublishAt),
  ],
);

/**
 * Per-user daily AI spend counter (10.14): cost and settled-attempt counts
 * per account per UTC day, so one account cannot exhaust the shared US$1
 * hard cap. No prompt or response text is stored. Rows cascade with the
 * account, which is what DSAR erasure relies on.
 */
export const aiUserUsage = pgTable(
  'ai_user_usage',
  {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    usageDay: date('usage_day').notNull(),
    spentMicroUsd: integer('spent_micro_usd').notNull().default(0),
    settledAttempts: integer('settled_attempts').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: 'ai_user_usage_pkey', columns: [table.ownerId, table.usageDay] }),
    check(
      'ai_user_usage_spent_bounded',
      sql`${table.spentMicroUsd} BETWEEN 0 AND 1000000 AND ${table.settledAttempts} >= 0`,
    ),
  ],
);

/**
 * Durable global AI budget counter (10.14): singleton row holding settled
 * spend plus in-flight reservations against the configured cap (at most the
 * US$1 hard cap), reserved/settled atomically so the cap survives restarts
 * and holds across API processes. Seeded from the append-only ledger total
 * by its migration; metadata only, no prompt/response/account data.
 */
export const aiBudgetCounter = pgTable(
  'ai_budget_counter',
  {
    id: integer('id').primaryKey(),
    spentMicroUsd: integer('spent_micro_usd').notNull().default(0),
    settledAttempts: integer('settled_attempts').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('ai_budget_counter_singleton', sql`${table.id} = 1`),
    check(
      'ai_budget_counter_spent_bounded',
      sql`${table.spentMicroUsd} BETWEEN 0 AND 1000000 AND ${table.settledAttempts} >= 0`,
    ),
  ],
);

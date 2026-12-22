/**
 * The unified notification spine: one producer entry point
 * (`enqueueNotification`), the in-app feed, per-kind/channel preferences, and
 * the scheduled generators (interview reminders, job-match alerts,
 * application reminders, daily digests). Events and deliveries live in
 * `notification_events`/`notification_deliveries` (see
 * `notification-delivery.ts` for templates, channel selection, quiet hours
 * and the delivery outbox). Payloads carry identifiers only; no job title,
 * interview title, contact or note text is ever copied into a notification.
 * Called by the publisher worker (generation) and the API (feed, preferences,
 * email draining).
 */

import { rollback } from './rollback.js';
import { savedSearchAlertDue, savedSearchMatches } from './saved-searches.js';
import type { PoolClient } from 'pg';
import type { Database } from './database.js';
import {
  NotificationOutbox,
  defaultNotificationPreferences,
  emailSchedule,
  isValidTimeOfDay,
  isValidTimeZone,
  notificationChannels,
  renderNotification,
  type EnqueuedNotification,
  type NotificationChannel,
  type NotificationDeliveryPlan,
  type NotificationKind,
  type NotificationLocale,
  type NotificationPreferences,
  type NotificationTemplate,
  type ToggleableNotificationKind,
} from './notification-delivery.js';

/** One feed item. `roundId`/`leadId` are lifted from the payload for linking; both null for kinds without them. */
export type InAppNotification = {
  id: string;
  kind: NotificationKind;
  template: string;
  locale: NotificationLocale;
  payload: Record<string, string>;
  roundId: string | null;
  leadId: string | null;
  createdAt: Date;
  readAt: Date | null;
};

/** Up to 50 current notifications and the unread count among all current ones. */
export type InAppNotificationList = {
  items: InAppNotification[];
  unreadCount: number;
  /** Current feed size before the page bound; `truncated` when older items were left out. */
  totalCount: number;
  truncated: boolean;
};

/** Partial preference update; omitted fields keep their current values. */
export type NotificationPreferencesPatch = {
  kinds?: Partial<Record<ToggleableNotificationKind, Partial<{ inApp: boolean; email: boolean }>>>;
  locale?: NotificationLocale;
  timeZone?: string;
  quietHours?: Partial<{ enabled: boolean; start: string; end: string }>;
  digest?: Partial<{ mode: 'immediate' | 'daily'; time: string }>;
  jobMatchThresholdPercent?: number;
  /** Legacy alias for `kinds.interview.inApp`, kept for the original preference API. */
  interviewRemindersInAppEnabled?: boolean;
};

/** What a producer asks the spine to notify about. Locale and channels come from the owner's preferences. */
export type EnqueueNotificationInput = {
  ownerId: string;
  kind: NotificationKind;
  template: NotificationTemplate;
  payload?: Record<string, string>;
  /** Idempotency key per owner; a repeat returns the existing event instead of notifying again. */
  dedupeKey?: string;
};

/** Enqueue outcome, or null when the owner's preferences select no channel for the kind. */
export type EnqueueNotificationResult =
  | (EnqueuedNotification & {
      channels: NotificationChannel[];
    })
  | null;

type Queryable = Pick<PoolClient, 'query'>;

type PreferenceRow = {
  interviewRemindersInAppEnabled: boolean;
  interviewEmailEnabled: boolean;
  jobMatchInAppEnabled: boolean;
  jobMatchEmailEnabled: boolean;
  applicationInAppEnabled: boolean;
  applicationEmailEnabled: boolean;
  recruiterInAppEnabled: boolean;
  recruiterEmailEnabled: boolean;
  locale: NotificationLocale;
  timeZone: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  digestMode: 'immediate' | 'daily';
  digestTime: string;
  jobMatchThresholdPercent: number;
  marketingOptIn: boolean;
};

const preferenceColumns = `
  preference.interview_reminders_in_app_enabled AS "interviewRemindersInAppEnabled",
  preference.interview_email_enabled AS "interviewEmailEnabled",
  preference.job_match_in_app_enabled AS "jobMatchInAppEnabled",
  preference.job_match_email_enabled AS "jobMatchEmailEnabled",
  preference.application_in_app_enabled AS "applicationInAppEnabled",
  preference.application_email_enabled AS "applicationEmailEnabled",
  preference.recruiter_in_app_enabled AS "recruiterInAppEnabled",
  preference.recruiter_email_enabled AS "recruiterEmailEnabled",
  preference.locale, preference.time_zone AS "timeZone",
  preference.quiet_hours_enabled AS "quietHoursEnabled",
  preference.quiet_hours_start AS "quietHoursStart",
  preference.quiet_hours_end AS "quietHoursEnd",
  preference.digest_mode AS "digestMode", preference.digest_time AS "digestTime",
  preference.job_match_threshold_percent AS "jobMatchThresholdPercent"`;

function preferencesFromRow(row: PreferenceRow | undefined): NotificationPreferences {
  if (!row) return structuredClone(defaultNotificationPreferences);
  return {
    kinds: {
      interview: { inApp: row.interviewRemindersInAppEnabled, email: row.interviewEmailEnabled },
      jobMatch: { inApp: row.jobMatchInAppEnabled, email: row.jobMatchEmailEnabled },
      application: { inApp: row.applicationInAppEnabled, email: row.applicationEmailEnabled },
      recruiter: { inApp: row.recruiterInAppEnabled, email: row.recruiterEmailEnabled },
    },
    locale: row.locale,
    timeZone: row.timeZone,
    quietHours: {
      enabled: row.quietHoursEnabled,
      start: row.quietHoursStart,
      end: row.quietHoursEnd,
    },
    digest: { mode: row.digestMode, time: row.digestTime },
    jobMatchThresholdPercent: row.jobMatchThresholdPercent,
    marketingOptIn: row.marketingOptIn,
  };
}

/** Reads preferences (defaults when no row exists) plus the latest recorded marketing consent. */
async function readPreferences(
  queryable: Queryable,
  ownerId: string,
): Promise<NotificationPreferences> {
  const result = await queryable.query<PreferenceRow>(
    `SELECT ${preferenceColumns},
       COALESCE((
         SELECT acceptance.accepted FROM account_acceptances acceptance
         WHERE acceptance.owner_id = $1 AND acceptance.document = 'marketing'
         ORDER BY acceptance.sequence DESC LIMIT 1
       ), false) AS "marketingOptIn"
     FROM notification_preferences preference WHERE preference.owner_id = $1`,
    [ownerId],
  );
  if (result.rows[0]) return preferencesFromRow(result.rows[0]);
  const consent = await queryable.query<{ accepted: boolean }>(
    `SELECT accepted FROM account_acceptances
     WHERE owner_id = $1 AND document = 'marketing'
     ORDER BY sequence DESC LIMIT 1`,
    [ownerId],
  );
  const preferences = structuredClone(defaultNotificationPreferences);
  preferences.marketingOptIn = consent.rows[0]?.accepted ?? false;
  return preferences;
}

/** Rejects preference values the database checks or the scheduler cannot honour. */
function assertValidPreferences(preferences: NotificationPreferences): void {
  if (!['en', 'te', 'hi'].includes(preferences.locale))
    throw new Error('Invalid notification locale');
  if (!isValidTimeZone(preferences.timeZone)) throw new Error('Invalid notification time zone');
  if (
    !isValidTimeOfDay(preferences.quietHours.start) ||
    !isValidTimeOfDay(preferences.quietHours.end)
  )
    throw new Error('Invalid quiet hours');
  if (
    !['immediate', 'daily'].includes(preferences.digest.mode) ||
    !isValidTimeOfDay(preferences.digest.time)
  )
    throw new Error('Invalid digest settings');
  if (
    !Number.isInteger(preferences.jobMatchThresholdPercent) ||
    preferences.jobMatchThresholdPercent < 0 ||
    preferences.jobMatchThresholdPercent > 100
  )
    throw new Error('Invalid job-match threshold');
}

/**
 * Enqueues inside a caller transaction that already holds the owner lock.
 * Channel selection, locale, quiet hours and digest holding all resolve from
 * the preferences read in this transaction, so a concurrent preference change
 * either commits entirely before or entirely after the enqueue.
 */
async function enqueueWithClient(
  database: Database,
  client: PoolClient,
  input: EnqueueNotificationInput,
  now: Date,
): Promise<EnqueueNotificationResult> {
  const preferences = await readPreferences(client, input.ownerId);
  const channels = notificationChannels(input.kind, preferences);
  if (channels.length === 0) return null;
  // Fail before writing anything when the template has no fixed copy.
  renderNotification(preferences.locale, input.template);
  const plans: NotificationDeliveryPlan[] = channels.map((channel) =>
    channel === 'email'
      ? { channel, ...emailSchedule(input.kind, preferences, now) }
      : { channel, status: 'delivered', availableAt: now },
  );
  const enqueued = await new NotificationOutbox(database).enqueue(
    {
      ownerId: input.ownerId,
      kind: input.kind,
      template: input.template,
      locale: preferences.locale,
      payload: input.payload ?? {},
      dedupeKey: input.dedupeKey,
    },
    plans,
    client,
  );
  return { ...enqueued, channels };
}

/**
 * The one producer entry point for every notification kind. Serializes on the
 * same per-owner advisory lock as preference writes, resolves channels and
 * scheduling from the owner's preferences, and writes the event plus its
 * deliveries atomically. Returns null when no channel is selected.
 */
export async function enqueueNotification(
  database: Database,
  input: EnqueueNotificationInput,
  now: Date = new Date(),
): Promise<EnqueueNotificationResult> {
  const client = await database.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [input.ownerId]);
    const result = await enqueueWithClient(database, client, input, now);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Feed validity beyond retirement: interview reminders only while the round
 * is still scheduled with the same reminder instant, application reminders
 * only while the lead is still in the same status period. Epoch-text
 * comparisons keep microsecond precision that JavaScript dates would lose.
 */
const feedValidity = `
  AND (event.kind <> 'interview' OR EXISTS (
    SELECT 1 FROM interview_rounds round
    WHERE round.owner_id = event.owner_id
      AND round.id::text = event.payload->>'roundId'
      AND round.status = 'scheduled' AND round.starts_at > now()
      AND extract(epoch FROM round.reminder_at)::text = event.payload->>'reminderEpoch'
  ))
  AND (event.kind <> 'application' OR EXISTS (
    SELECT 1 FROM saved_leads lead
    WHERE lead.owner_id = event.owner_id
      AND lead.id::text = event.payload->>'leadId'
      AND lead.status NOT IN ('archived', 'rejected', 'withdrawn')
      AND extract(epoch FROM lead.status_changed_at)::text = event.payload->>'statusChangedEpoch'
  ))`;

/** Postgres access for the in-app feed and notification preferences. */
export class InAppNotificationRepository {
  constructor(private readonly database: Database) {}

  /** Current feed items, newest first. Retired, stale-validity and older-than-90-day items are excluded. */
  async list(ownerId: string): Promise<InAppNotificationList> {
    const result = await this.database.pool.query<
      InAppNotification & { unreadCount: string; totalCount: string }
    >(
      `SELECT event.id, event.kind, event.template, event.locale, event.payload,
              event.payload->>'roundId' AS "roundId", event.payload->>'leadId' AS "leadId",
              event.created_at AS "createdAt", event.read_at AS "readAt",
              COUNT(*) FILTER (WHERE event.read_at IS NULL) OVER () AS "unreadCount",
              COUNT(*) OVER () AS "totalCount"
       FROM notification_events event
       JOIN notification_deliveries delivery
         ON delivery.event_id = event.id AND delivery.channel = 'in_app'
       WHERE event.owner_id = $1
         AND event.retired_at IS NULL
         AND event.created_at > now() - interval '90 days'
         ${feedValidity}
       ORDER BY event.created_at DESC, event.id DESC
       LIMIT 50`,
      [ownerId],
    );
    const unreadCount = Number(result.rows[0]?.unreadCount ?? 0);
    const totalCount = Number(result.rows[0]?.totalCount ?? 0);
    const items = result.rows.map(
      ({ unreadCount: _unreadCount, totalCount: _totalCount, ...item }) => item,
    );
    // The page is the 50 newest items while unreadCount covers the whole
    // feed, so an older unread item can hold the badge above what this page
    // can clear. Disclose the bound instead of truncating silently.
    return { items, unreadCount, totalCount, truncated: totalCount > items.length };
  }

  /** Marks a current feed item read. False if it is not the user's, is retired, or no longer valid. */
  async markRead(ownerId: string, id: string): Promise<boolean> {
    const result = await this.database.pool.query(
      `UPDATE notification_events event
       SET read_at = COALESCE(event.read_at, now())
       WHERE event.owner_id = $1 AND event.id = $2
         AND event.retired_at IS NULL
         AND EXISTS (
           SELECT 1 FROM notification_deliveries delivery
           WHERE delivery.event_id = event.id AND delivery.channel = 'in_app'
         )
         ${feedValidity}
       RETURNING event.id`,
      [ownerId, id],
    );
    return result.rowCount === 1;
  }

  /** The owner's full preferences, with launch defaults when never saved. */
  async preferences(ownerId: string): Promise<NotificationPreferences> {
    return readPreferences(this.database.pool, ownerId);
  }

  /**
   * Merges and stores a partial preference update under the same per-owner
   * advisory lock producers take, so a change cannot race an enqueue. The
   * lock also covers the absent-row/default case a row lock cannot protect.
   */
  async updatePreferences(
    ownerId: string,
    patch: NotificationPreferencesPatch,
  ): Promise<NotificationPreferences> {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [ownerId]);
      const current = await readPreferences(client, ownerId);
      const next: NotificationPreferences = {
        ...current,
        kinds: {
          interview: { ...current.kinds.interview, ...patch.kinds?.interview },
          jobMatch: { ...current.kinds.jobMatch, ...patch.kinds?.jobMatch },
          application: { ...current.kinds.application, ...patch.kinds?.application },
          recruiter: { ...current.kinds.recruiter, ...patch.kinds?.recruiter },
        },
        locale: patch.locale ?? current.locale,
        timeZone: patch.timeZone ?? current.timeZone,
        quietHours: { ...current.quietHours, ...patch.quietHours },
        digest: { ...current.digest, ...patch.digest },
        jobMatchThresholdPercent:
          patch.jobMatchThresholdPercent ?? current.jobMatchThresholdPercent,
      };
      if (patch.interviewRemindersInAppEnabled !== undefined)
        next.kinds.interview.inApp = patch.interviewRemindersInAppEnabled;
      assertValidPreferences(next);
      await client.query(
        `INSERT INTO notification_preferences (
           owner_id, interview_reminders_in_app_enabled, interview_email_enabled,
           job_match_in_app_enabled, job_match_email_enabled,
           application_in_app_enabled, application_email_enabled,
           recruiter_in_app_enabled, recruiter_email_enabled,
           locale, time_zone, quiet_hours_enabled, quiet_hours_start, quiet_hours_end,
           digest_mode, digest_time, job_match_threshold_percent, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,now())
         ON CONFLICT (owner_id) DO UPDATE SET
           interview_reminders_in_app_enabled = EXCLUDED.interview_reminders_in_app_enabled,
           interview_email_enabled = EXCLUDED.interview_email_enabled,
           job_match_in_app_enabled = EXCLUDED.job_match_in_app_enabled,
           job_match_email_enabled = EXCLUDED.job_match_email_enabled,
           application_in_app_enabled = EXCLUDED.application_in_app_enabled,
           application_email_enabled = EXCLUDED.application_email_enabled,
           recruiter_in_app_enabled = EXCLUDED.recruiter_in_app_enabled,
           recruiter_email_enabled = EXCLUDED.recruiter_email_enabled,
           locale = EXCLUDED.locale, time_zone = EXCLUDED.time_zone,
           quiet_hours_enabled = EXCLUDED.quiet_hours_enabled,
           quiet_hours_start = EXCLUDED.quiet_hours_start,
           quiet_hours_end = EXCLUDED.quiet_hours_end,
           digest_mode = EXCLUDED.digest_mode, digest_time = EXCLUDED.digest_time,
           job_match_threshold_percent = EXCLUDED.job_match_threshold_percent,
           updated_at = now()`,
        [
          ownerId,
          next.kinds.interview.inApp,
          next.kinds.interview.email,
          next.kinds.jobMatch.inApp,
          next.kinds.jobMatch.email,
          next.kinds.application.inApp,
          next.kinds.application.email,
          next.kinds.recruiter.inApp,
          next.kinds.recruiter.email,
          next.locale,
          next.timeZone,
          next.quietHours.enabled,
          next.quietHours.start,
          next.quietHours.end,
          next.digest.mode,
          next.digest.time,
          next.jobMatchThresholdPercent,
        ],
      );
      await client.query('COMMIT');
      return next;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Whether in-app interview reminders are enabled; the default is true when never set. */
  async interviewReminderPreference(ownerId: string): Promise<boolean> {
    return (await this.preferences(ownerId)).kinds.interview.inApp;
  }

  /** Stores the legacy in-app interview reminder switch. */
  async setInterviewReminderPreference(ownerId: string, enabled: boolean): Promise<void> {
    await this.updatePreferences(ownerId, { interviewRemindersInAppEnabled: enabled });
  }
}

/**
 * Materializes due interview reminders on the spine. Stale reminders (round
 * rescheduled, cancelled, started or deleted) retire first; then due rounds
 * enqueue one event each, deduped by round and reminder instant so repeated
 * and concurrent publisher passes are idempotent. Channel selection follows
 * the owner's interview preferences at enqueue time.
 */
export async function publishDueInterviewReminders(database: Database): Promise<number> {
  await database.pool.query(
    `UPDATE notification_events event SET retired_at = now()
     WHERE event.id IN (
       SELECT stale.id FROM notification_events stale
       WHERE stale.kind = 'interview' AND stale.retired_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM interview_rounds round
           WHERE round.owner_id = stale.owner_id
             AND round.id::text = stale.payload->>'roundId'
             AND round.status = 'scheduled' AND round.starts_at > now()
             AND extract(epoch FROM round.reminder_at)::text = stale.payload->>'reminderEpoch'
         )
       ORDER BY stale.created_at, stale.id
       LIMIT 500
       FOR UPDATE OF stale SKIP LOCKED
     )`,
  );
  const due = await database.pool.query<{
    ownerId: string;
    roundId: string;
    leadId: string;
    reminderAt: string;
    reminderEpoch: string;
  }>(
    `SELECT round.owner_id AS "ownerId", round.id::text AS "roundId",
            round.lead_id::text AS "leadId", round.reminder_at::text AS "reminderAt",
            extract(epoch FROM round.reminder_at)::text AS "reminderEpoch"
     FROM interview_rounds round
     LEFT JOIN notification_preferences preference ON preference.owner_id = round.owner_id
     WHERE round.status = 'scheduled' AND round.reminder_at <= now()
       AND round.starts_at > now()
       AND (COALESCE(preference.interview_reminders_in_app_enabled, true)
            OR COALESCE(preference.interview_email_enabled, false))
       AND NOT EXISTS (
         SELECT 1 FROM notification_events event
         WHERE event.owner_id = round.owner_id
           AND event.dedupe_key = 'interview:' || round.id::text || ':'
             || extract(epoch FROM round.reminder_at)::text
       )
     ORDER BY round.reminder_at, round.id
     LIMIT 100`,
  );
  let created = 0;
  for (const reminder of due.rows) {
    const result = await enqueueNotification(database, {
      ownerId: reminder.ownerId,
      kind: 'interview',
      template: 'interview_reminder',
      payload: {
        roundId: reminder.roundId,
        leadId: reminder.leadId,
        reminderAt: reminder.reminderAt,
        reminderEpoch: reminder.reminderEpoch,
      },
      dedupeKey: `interview:${reminder.roundId}:${reminder.reminderEpoch}`,
    });
    if (result?.created) created += 1;
  }
  return created;
}

/**
 * Job-match alerts from scheduled discovery: postings from runs created in
 * the last 48 hours whose match score meets the owner's threshold, excluding
 * gated-out and flagged-company postings and anything already saved or
 * already alerted. One alert per posting per owner, ever (dedupe by
 * fingerprint); at most 20 per owner per pass, highest scores first.
 */
export async function generateJobMatchAlerts(database: Database): Promise<number> {
  const candidates = await database.pool.query<{
    ownerId: string;
    jobId: string;
    runId: string;
    fingerprint: string;
    scorePercent: number;
  }>(
    `SELECT "ownerId", "jobId", "runId", fingerprint, "scorePercent" FROM (
       SELECT job.owner_id AS "ownerId", job.id::text AS "jobId", job.run_id::text AS "runId",
              job.fingerprint,
              round((job.data->'match'->>'score')::numeric * 100)::int AS "scorePercent",
              row_number() OVER (
                PARTITION BY job.owner_id
                ORDER BY (job.data->'match'->>'score')::numeric DESC, job.id
              ) AS owner_rank
       FROM search_jobs job
       JOIN search_runs run ON run.owner_id = job.owner_id AND run.id = job.run_id
       LEFT JOIN notification_preferences preference ON preference.owner_id = job.owner_id
       WHERE run.status IN ('completed', 'partial')
         AND run.created_at > now() - interval '48 hours'
         AND run.request->>'origin' = 'scheduled'
         AND job.data->'match'->>'score' IS NOT NULL
         AND (job.data->'match'->>'score')::numeric * 100
             >= COALESCE(preference.job_match_threshold_percent, 70)
         AND COALESCE(job.data->'match'->>'excludedReason', '') = ''
         AND COALESCE((job.data->'match'->>'flaggedCompany')::boolean, false) = false
         AND length(job.fingerprint) <= 180
         AND (COALESCE(preference.job_match_in_app_enabled, true)
              OR COALESCE(preference.job_match_email_enabled, false))
         AND NOT EXISTS (
           SELECT 1 FROM notification_events event
           WHERE event.owner_id = job.owner_id
             AND event.dedupe_key = 'job_match:' || job.fingerprint
         )
         AND NOT EXISTS (
           SELECT 1 FROM saved_leads lead
           WHERE lead.owner_id = job.owner_id AND lead.fingerprint = job.fingerprint
         )
         AND NOT EXISTS (
           SELECT 1 FROM moderated_subjects hidden
           WHERE hidden.subject_type = 'job' AND hidden.subject_id = job.fingerprint
         )
     ) ranked
     WHERE owner_rank <= 20
     ORDER BY "ownerId", "scorePercent" DESC
     LIMIT 200`,
  );
  let created = 0;
  for (const candidate of candidates.rows) {
    const result = await enqueueNotification(database, {
      ownerId: candidate.ownerId,
      kind: 'job_match',
      template: 'job_match_alert',
      payload: {
        jobId: candidate.jobId,
        runId: candidate.runId,
        fingerprint: candidate.fingerprint,
        scorePercent: String(candidate.scorePercent),
      },
      dedupeKey: `job_match:${candidate.fingerprint}`,
    });
    if (result?.created) created += 1;
  }
  return created;
}

/**
 * Application reminders for stalled pipeline entries: saved leads untouched
 * for 7 days and applied/interviewing leads untouched for 14 days. Deduped
 * per lead and status period, so a status change re-arms the reminder and an
 * unchanged lead is never reminded twice. At most 20 per owner per pass.
 */
export async function generateApplicationReminders(database: Database): Promise<number> {
  const candidates = await database.pool.query<{
    ownerId: string;
    leadId: string;
    status: string;
    statusChangedEpoch: string;
  }>(
    `SELECT "ownerId", "leadId", status, "statusChangedEpoch" FROM (
       SELECT lead.owner_id AS "ownerId", lead.id::text AS "leadId", lead.status,
              extract(epoch FROM lead.status_changed_at)::text AS "statusChangedEpoch",
              row_number() OVER (
                PARTITION BY lead.owner_id ORDER BY lead.status_changed_at, lead.id
              ) AS owner_rank
       FROM saved_leads lead
       LEFT JOIN notification_preferences preference ON preference.owner_id = lead.owner_id
       WHERE ((lead.status = 'saved' AND lead.status_changed_at < now() - interval '7 days')
              OR (lead.status IN ('applied', 'interviewing')
                  AND lead.status_changed_at < now() - interval '14 days'))
         AND (COALESCE(preference.application_in_app_enabled, true)
              OR COALESCE(preference.application_email_enabled, false))
         AND NOT EXISTS (
           SELECT 1 FROM notification_events event
           WHERE event.owner_id = lead.owner_id
             AND event.dedupe_key = 'application:' || lead.id::text || ':'
               || extract(epoch FROM lead.status_changed_at)::text
         )
     ) ranked
     WHERE owner_rank <= 20
     ORDER BY "ownerId", "leadId"
     LIMIT 200`,
  );
  let created = 0;
  for (const candidate of candidates.rows) {
    const result = await enqueueNotification(database, {
      ownerId: candidate.ownerId,
      kind: 'application',
      template: 'application_reminder',
      payload: {
        leadId: candidate.leadId,
        status: candidate.status,
        statusChangedEpoch: candidate.statusChangedEpoch,
      },
      dedupeKey: `application:${candidate.leadId}:${candidate.statusChangedEpoch}`,
    });
    if (result?.created) created += 1;
  }
  return created;
}

/**
 * Releases held digest email: for each owner whose held deliveries are due
 * (or who switched back to immediate mode), marks them digested and enqueues
 * one digest email event summarizing the count. The claim, the marking and
 * the digest enqueue commit together under the owner lock.
 */
export async function releaseDueDigests(database: Database): Promise<number> {
  const owners = await database.pool.query<{ ownerId: string }>(
    `SELECT DISTINCT event.owner_id AS "ownerId"
     FROM notification_deliveries delivery
     JOIN notification_events event ON event.id = delivery.event_id
     LEFT JOIN notification_preferences preference ON preference.owner_id = event.owner_id
     WHERE delivery.channel = 'email' AND delivery.status = 'held'
       AND (delivery.available_at <= now()
            OR COALESCE(preference.digest_mode, 'immediate') = 'immediate')
     LIMIT 100`,
  );
  let released = 0;
  for (const { ownerId } of owners.rows) {
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [ownerId]);
      const held = await client.query<{ eventId: string; availableEpoch: string }>(
        `UPDATE notification_deliveries delivery
         SET status = 'digested', delivered_at = now()
         FROM notification_events event
         LEFT JOIN notification_preferences preference ON preference.owner_id = event.owner_id
         WHERE event.id = delivery.event_id AND event.owner_id = $1
           AND delivery.channel = 'email' AND delivery.status = 'held'
           AND (delivery.available_at <= now()
                OR COALESCE(preference.digest_mode, 'immediate') = 'immediate')
         RETURNING delivery.event_id AS "eventId",
                   extract(epoch FROM delivery.available_at)::text AS "availableEpoch"`,
        [ownerId],
      );
      if (held.rows.length > 0) {
        // The batch is identified by its earliest held instant and first event
        // id, so a later batch for the same digest instant still sends.
        const earliest = held.rows
          .map((row) => row.availableEpoch)
          .sort((a, b) => Number(a) - Number(b))[0];
        const firstEventId = held.rows.map((row) => row.eventId).sort()[0];
        await enqueueWithClient(
          database,
          client,
          {
            ownerId,
            kind: 'digest',
            template: 'digest',
            payload: { count: String(held.rows.length) },
            dedupeKey: `digest:${earliest}:${firstEventId}`,
          },
          new Date(),
        );
        released += 1;
      }
      await client.query('COMMIT');
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }
  return released;
}

/**
 * Saved-search alerts (12.03): for each enabled saved search whose schedule
 * is due, match the owner's own recent search results (last 8 days, so a
 * weekly search still sees its window) against every query term, excluding
 * saved leads and moderation-hidden postings, and enqueue one job-match
 * alert per posting per saved search, ever (dedupe by saved search +
 * fingerprint). At most 20 alerts per saved search per pass. The search's
 * last-alerted clock advances on every due pass, alert or not, so the
 * schedule is honoured even when nothing matches. A saved search never runs
 * a provider search itself; it only alerts on results already collected.
 */
export async function generateSavedSearchAlerts(
  database: Database,
  now: Date = new Date(),
): Promise<number> {
  const searches = await database.pool.query<{
    id: string;
    ownerId: string;
    query: string;
    schedule: string;
    alertEnabled: boolean;
    createdAt: Date;
    lastAlertedAt: Date | null;
  }>(
    `SELECT id, owner_id AS "ownerId", query, schedule,
            alert_enabled AS "alertEnabled", created_at AS "createdAt",
            last_alerted_at AS "lastAlertedAt"
     FROM saved_searches
     WHERE alert_enabled AND schedule <> 'off'
     ORDER BY created_at ASC, id ASC LIMIT 200`,
  );
  let created = 0;
  for (const search of searches.rows) {
    if (!savedSearchAlertDue(search, now)) continue;
    const candidates = await database.pool.query<{
      jobId: string;
      runId: string;
      fingerprint: string;
      title: string;
      company: string;
      location: string;
      description: string;
    }>(
      `SELECT job.id::text AS "jobId", job.run_id::text AS "runId", job.fingerprint,
              COALESCE(job.data->>'title', '') AS title,
              COALESCE(job.data->>'company', '') AS company,
              COALESCE(job.data->>'location', '') AS location,
              COALESCE(job.data->>'description', '') AS description
       FROM search_jobs job
       JOIN search_runs run ON run.owner_id = job.owner_id AND run.id = job.run_id
       WHERE job.owner_id = $1
         AND run.status IN ('completed', 'partial')
         AND run.created_at > now() - interval '8 days'
         AND length(job.fingerprint) <= 180
         AND NOT EXISTS (
           SELECT 1 FROM saved_leads lead
           WHERE lead.owner_id = job.owner_id AND lead.fingerprint = job.fingerprint
         )
         AND NOT EXISTS (
           SELECT 1 FROM moderated_subjects hidden
           WHERE hidden.subject_type = 'job' AND hidden.subject_id = job.fingerprint
         )
         AND NOT EXISTS (
           SELECT 1 FROM notification_events event
           WHERE event.owner_id = job.owner_id
             AND event.dedupe_key = 'saved_search:' || $2 || ':' || job.fingerprint
         )
       ORDER BY run.created_at DESC, job.id ASC LIMIT 200`,
      [search.ownerId, search.id],
    );
    let alerted = 0;
    for (const candidate of candidates.rows) {
      if (alerted >= 20) break;
      const text = `${candidate.title} ${candidate.company} ${candidate.location} ${candidate.description}`;
      if (!savedSearchMatches(search.query, text)) continue;
      const result = await enqueueNotification(database, {
        ownerId: search.ownerId,
        kind: 'job_match',
        template: 'job_match_alert',
        payload: {
          jobId: candidate.jobId,
          runId: candidate.runId,
          fingerprint: candidate.fingerprint,
          savedSearchId: search.id,
        },
        dedupeKey: `saved_search:${search.id}:${candidate.fingerprint}`,
      });
      if (result?.created) {
        created += 1;
        alerted += 1;
      }
    }
    await database.pool.query(
      'UPDATE saved_searches SET last_alerted_at = $2, updated_at = now() WHERE id = $1',
      [search.id, now],
    );
  }
  return created;
}

/** Counts from one scheduled generation pass. */
export type NotificationGenerationResult = {
  interviewReminders: number;
  jobMatchAlerts: number;
  applicationReminders: number;
  savedSearchAlerts: number;
  digestsReleased: number;
};

/**
 * One scheduled generation pass over every producer. Each producer is
 * attempted even when another fails; the first failure is rethrown after the
 * pass so the worker logs it and retries on its next tick. All producers are
 * idempotent, so a retry never duplicates a notification.
 */
export async function processNotificationGeneration(
  database: Database,
): Promise<NotificationGenerationResult> {
  const result: NotificationGenerationResult = {
    interviewReminders: 0,
    jobMatchAlerts: 0,
    applicationReminders: 0,
    savedSearchAlerts: 0,
    digestsReleased: 0,
  };
  let failure: unknown;
  const attempt = async (run: () => Promise<number>, assign: (count: number) => void) => {
    try {
      assign(await run());
    } catch (error) {
      failure ??= error;
    }
  };
  await attempt(
    () => publishDueInterviewReminders(database),
    (count) => (result.interviewReminders = count),
  );
  await attempt(
    () => generateJobMatchAlerts(database),
    (count) => (result.jobMatchAlerts = count),
  );
  await attempt(
    () => generateApplicationReminders(database),
    (count) => (result.applicationReminders = count),
  );
  await attempt(
    () => generateSavedSearchAlerts(database),
    (count) => (result.savedSearchAlerts = count),
  );
  await attempt(
    () => releaseDueDigests(database),
    (count) => (result.digestsReleased = count),
  );
  if (failure) throw failure;
  return result;
}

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
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  processSavedSearchAlertPages,
  savedSearchAlertDedupeKey,
  savedSearchAlertDue,
  savedSearchMatches,
  scanSavedSearchAlertCandidates,
} from './saved-searches.js';
import type { PoolClient } from 'pg';
import type { Database } from './database.js';
import {
  NotificationOutbox,
  defaultNotificationPreferences,
  emailSchedule,
  isValidTimeOfDay,
  isValidTimeZone,
  nextDigestInstant,
  notificationChannels,
  notificationDeliveryEligibility,
  notificationEventDeferUntilSql,
  notificationEventValiditySql,
  notificationPreferenceColumns,
  notificationPreferencesFromRow,
  renderNotification,
  type EnqueuedNotification,
  type NotificationChannel,
  type NotificationDeliveryPlan,
  type NotificationKind,
  type NotificationLocale,
  type NotificationPreferenceRow,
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

const preferenceColumns = notificationPreferenceColumns;

/** Reads preferences (defaults when no row exists) plus the latest recorded marketing consent. */
async function readPreferences(
  queryable: Queryable,
  ownerId: string,
): Promise<NotificationPreferences> {
  const result = await queryable.query<NotificationPreferenceRow>(
    `SELECT ${preferenceColumns},
       COALESCE((
         SELECT acceptance.accepted FROM account_acceptances acceptance
         WHERE acceptance.owner_id = $1 AND acceptance.document = 'marketing'
         ORDER BY acceptance.sequence DESC LIMIT 1
       ), false) AS "marketingOptIn"
     FROM notification_preferences preference WHERE preference.owner_id = $1`,
    [ownerId],
  );
  if (result.rows[0]) return notificationPreferencesFromRow(result.rows[0]);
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
    typeof preferences.quietHours.enabled !== 'boolean' ||
    !isValidTimeOfDay(preferences.quietHours.start) ||
    !isValidTimeOfDay(preferences.quietHours.end)
  )
    throw new Error('Invalid quiet hours');
  // An enabled window whose start equals its end is empty: the scheduler
  // would silently never defer anything, so the owner would believe quiet
  // hours are on while email still arrives overnight. Refuse it as a
  // validation error (400) instead of storing a no-op. A dormant equal
  // pair stays storable; enabling it is what is refused.
  if (preferences.quietHours.enabled && preferences.quietHours.start === preferences.quietHours.end)
    throw new z.ZodError([
      {
        code: z.ZodIssueCode.custom,
        path: ['quietHours'],
        message: 'Quiet hours start and end must differ',
      },
    ]);
  for (const switches of Object.values(preferences.kinds))
    if (typeof switches.inApp !== 'boolean' || typeof switches.email !== 'boolean')
      throw new Error('Invalid notification channel switches');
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
  const owner = await client.query<{ suspended: boolean }>(
    'SELECT suspended_at IS NOT NULL AS suspended FROM users WHERE id = $1',
    [input.ownerId],
  );
  // A deleted owner has nothing to notify; producers racing account deletion
  // get the same null as a preference-selected no-channel outcome instead of
  // a foreign-key failure. A suspended account receives security notices
  // only, matching send-time eligibility in the outbox.
  if (!owner.rows[0]) return null;
  if (input.dedupeKey !== undefined) {
    const existing = await client.query<{
      id: string;
      kind: NotificationKind;
      template: string;
    }>(
      'SELECT id, kind, template FROM notification_events WHERE owner_id = $1 AND dedupe_key = $2',
      [input.ownerId, input.dedupeKey],
    );
    if (existing.rows[0]) {
      if (existing.rows[0].kind !== input.kind || existing.rows[0].template !== input.template)
        throw new Error('Notification dedupe key already used for a different notification');
      // Report the channels the existing event actually has, not the ones
      // current preferences would select: enabling email after the first
      // enqueue does not retroactively create an email delivery, and
      // disabling every channel does not un-create the event.
      const deliveries = await client.query<{ channel: NotificationChannel }>(
        'SELECT channel FROM notification_deliveries WHERE event_id = $1',
        [existing.rows[0].id],
      );
      const order: NotificationChannel[] = ['in_app', 'email', 'web_push'];
      return {
        id: existing.rows[0].id,
        created: false,
        channels: deliveries.rows
          .map((delivery) => delivery.channel)
          .sort((a, b) => order.indexOf(a) - order.indexOf(b)),
      };
    }
  }
  if (owner.rows[0].suspended && input.kind !== 'security') return null;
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
    const result = await enqueueNotificationInTransaction(database, client, input, now);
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
 * Enqueues inside a transaction the caller already opened, taking the same
 * per-owner advisory lock as `enqueueNotification`. For producers whose
 * triggering change must not commit without its notification (12.06
 * decision routes): the event and deliveries join the caller's
 * transaction, so an enqueue failure rolls the decision back with it
 * instead of leaving a committed decision whose notification was lost.
 * The caller owns BEGIN/COMMIT/ROLLBACK and must roll back on error.
 * Recipients must be enqueued in a consistent (sorted) order so
 * concurrent multi-recipient decisions cannot deadlock on the locks.
 */
export async function enqueueNotificationInTransaction(
  database: Database,
  client: PoolClient,
  input: EnqueueNotificationInput,
  now: Date = new Date(),
): Promise<EnqueueNotificationResult> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [input.ownerId]);
  return enqueueWithClient(database, client, input, now);
}

/**
 * Feed validity beyond retirement is the shared event validity: the same
 * definition the email claim, digest release and transport recheck, so a
 * reminder the feed hides as stale (lead moved on, future interview or
 * feedback date governing, posting saved or hidden) never still emails.
 */
const feedValidity = notificationEventValiditySql('event');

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

  /**
   * Marks a current feed item read. False if it is not the user's, is
   * retired, no longer valid, or older than the feed's 90-day window —
   * the same bound `list` applies, so an item the feed no longer shows
   * cannot report a successful read.
   */
  async markRead(ownerId: string, id: string): Promise<boolean> {
    const result = await this.database.pool.query(
      `UPDATE notification_events event
       SET read_at = COALESCE(event.read_at, now())
       WHERE event.owner_id = $1 AND event.id = $2
         AND event.retired_at IS NULL
         AND event.created_at > now() - interval '90 days'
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
      // An explicitly undefined patch field means "leave unchanged", like an
      // omitted one: spreading it would wipe the stored switch to undefined
      // and write null into a NOT NULL column.
      const mergeDefined = <T extends object>(base: T, patchValue: Partial<T> | undefined): T => ({
        ...base,
        ...Object.fromEntries(
          Object.entries(patchValue ?? {}).filter(([, value]) => value !== undefined),
        ),
      });
      const next: NotificationPreferences = {
        ...current,
        kinds: {
          interview: mergeDefined(current.kinds.interview, patch.kinds?.interview),
          jobMatch: mergeDefined(current.kinds.jobMatch, patch.kinds?.jobMatch),
          application: mergeDefined(current.kinds.application, patch.kinds?.application),
          recruiter: mergeDefined(current.kinds.recruiter, patch.kinds?.recruiter),
        },
        locale: patch.locale ?? current.locale,
        timeZone: patch.timeZone ?? current.timeZone,
        quietHours: mergeDefined(current.quietHours, patch.quietHours),
        digest: mergeDefined(current.digest, patch.digest),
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
      // Held digest email was scheduled against the old digest time /
      // time zone. Changing either must move the held batch to the
      // next instant under the new settings, in the same transaction:
      // otherwise a digest moved from 08:00 to 20:00 still released
      // the already-held batch at 08:00. Only an actual time/zone
      // change reschedules, so an unrelated patch never pushes a
      // batch that is about to release into tomorrow.
      if (
        next.digest.mode === 'daily' &&
        (next.digest.time !== current.digest.time || next.timeZone !== current.timeZone)
      ) {
        await client.query(
          `UPDATE notification_deliveries delivery
           SET available_at = $2
           FROM notification_events event
           WHERE event.id = delivery.event_id AND event.owner_id = $1
             AND delivery.channel = 'email' AND delivery.status = 'held'`,
          [ownerId, nextDigestInstant(new Date(), next.timeZone, next.digest.time)],
        );
      }
      // Pending email deferred under the old quiet window (or the old
      // time zone interpreting it) must be re-evaluated under the new
      // settings in the same transaction: disabling quiet hours, ending
      // them earlier or moving zone otherwise left already-deferred
      // email waiting until the old window end. Only never-attempted
      // deliveries of quiet-subject kinds are pulled forward, so retry
      // backoff is untouched; the claim re-applies current quiet hours,
      // digest mode and event validity, so a delivery that should still
      // wait simply defers or holds again instead of sending early.
      const quietChanged =
        next.quietHours.enabled !== current.quietHours.enabled ||
        next.quietHours.start !== current.quietHours.start ||
        next.quietHours.end !== current.quietHours.end ||
        (next.timeZone !== current.timeZone &&
          (current.quietHours.enabled || next.quietHours.enabled));
      if (quietChanged) {
        await client.query(
          `UPDATE notification_deliveries delivery
           SET available_at = now()
           FROM notification_events event
           WHERE event.id = delivery.event_id AND event.owner_id = $1
             AND delivery.channel = 'email' AND delivery.status = 'pending'
             AND delivery.attempts = 0 AND delivery.available_at > now()
             AND event.kind IN ('job_match', 'application', 'recruiter', 'digest')`,
          [ownerId],
        );
      }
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
 * Runs one generator step per item, isolating failures: one owner's broken
 * row (for example a stored time zone that no longer resolves) must not stop
 * every later candidate in this pass and, because the same row heads the
 * next pass too, every future pass. The first failure is rethrown after the
 * pass so the worker still logs it; dedupe keys make the retry idempotent.
 */
async function attemptEach<T>(
  items: readonly T[],
  run: (item: T) => Promise<number>,
): Promise<number> {
  let total = 0;
  let failure: unknown;
  let failed = false;
  for (const item of items) {
    try {
      total += await run(item);
    } catch (error) {
      // A thrown falsy value is still a failure: tracking it by truthiness
      // would swallow it and report a clean pass.
      if (!failed) failure = error;
      failed = true;
    }
  }
  if (failed) throw failure;
  return total;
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
  // Rescheduled back to the original instant: revive the retired reminder
  // unless its email already went out (no duplicate send). An email
  // delivery suppressed while the event was retired is revived with it:
  // the claim revalidates preferences, suspension and validity, so an
  // email-only owner is not left with a revived in-app item and a
  // permanently dead-lettered email. Attempt count is preserved, so the
  // retry budget is not reset.
  await database.pool.query(
    `WITH revived AS (
       UPDATE notification_events event SET retired_at = NULL
       WHERE event.kind = 'interview' AND event.retired_at IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM interview_rounds round
           WHERE round.owner_id = event.owner_id
             AND round.id::text = event.payload->>'roundId'
             AND round.status = 'scheduled' AND round.starts_at > now()
             AND round.reminder_at > now() AND event.retired_at < round.reminder_at
             AND extract(epoch FROM round.reminder_at)::text = event.payload->>'reminderEpoch'
         )
         AND NOT EXISTS (
           SELECT 1 FROM notification_deliveries delivery
           WHERE delivery.event_id = event.id AND delivery.channel = 'email'
             AND delivery.status = 'delivered'
         )
       RETURNING event.id
     )
     UPDATE notification_deliveries delivery
     SET status = 'pending', claimed_at = NULL, available_at = now(), last_error = NULL
     FROM revived
     WHERE delivery.event_id = revived.id AND delivery.channel = 'email'
       AND delivery.status = 'dead_letter' AND delivery.last_error = 'delivery suppressed'`,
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
     JOIN users owner ON owner.id = round.owner_id AND owner.suspended_at IS NULL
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
  return attemptEach(due.rows, async (reminder) => {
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
    return result?.created ? 1 : 0;
  });
}

/**
 * Dedupe key for one job-match alert. Fingerprints up to 190 characters
 * keep the historical raw form so already-alerted postings stay
 * deduped; longer ones (the job schema allows 256) are hashed instead
 * of excluded, because the raw form would exceed the 200-character
 * dedupe-key bound and those postings silently never alerted. The SQL
 * exclusion below builds the identical key with Postgres `md5()`.
 */
export function jobMatchAlertDedupeKey(fingerprint: string): string {
  const identity =
    fingerprint.length <= 190
      ? fingerprint
      : `md5:${createHash('md5').update(fingerprint, 'utf8').digest('hex')}`;
  return `job_match:${identity}`;
}

/**
 * Job-match alerts from scheduled discovery: postings from runs created in
 * the last 48 hours whose match score meets the owner's threshold, excluding
 * gated-out and flagged-company postings and anything already saved or
 * already alerted. One alert per posting per owner, ever (dedupe by
 * fingerprint); at most 20 per owner per pass, highest scores first.
 * The global bound is spent oldest-run first across owners, like
 * application reminders: ordering by owner id let the first owners fill
 * every pass while later owners' candidates aged out of the 48-hour
 * window unalerted.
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
              job.fingerprint, run.created_at AS "runCreatedAt",
              round((job.data->'match'->>'score')::numeric * 100)::int AS "scorePercent",
              row_number() OVER (
                PARTITION BY job.owner_id
                ORDER BY (job.data->'match'->>'score')::numeric DESC, job.id
              ) AS owner_rank
       FROM search_jobs job
       JOIN search_runs run ON run.owner_id = job.owner_id AND run.id = job.run_id
       JOIN users owner ON owner.id = job.owner_id AND owner.suspended_at IS NULL
       LEFT JOIN notification_preferences preference ON preference.owner_id = job.owner_id
       WHERE run.status IN ('completed', 'partial')
         AND run.created_at > now() - interval '48 hours'
         AND run.request->>'origin' = 'scheduled'
         AND job.data->'match'->>'score' IS NOT NULL
         AND (job.data->'match'->>'score')::numeric * 100
             >= COALESCE(preference.job_match_threshold_percent, 70)
         AND COALESCE(job.data->'match'->>'excludedReason', '') = ''
         AND COALESCE((job.data->'match'->>'flaggedCompany')::boolean, false) = false
         AND (COALESCE(preference.job_match_in_app_enabled, true)
              OR COALESCE(preference.job_match_email_enabled, false))
         AND NOT EXISTS (
           SELECT 1 FROM notification_events event
           WHERE event.owner_id = job.owner_id
             AND event.dedupe_key = 'job_match:'
               || CASE WHEN length(job.fingerprint) <= 190 THEN job.fingerprint
                       ELSE 'md5:' || md5(job.fingerprint) END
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
     ORDER BY "runCreatedAt" ASC, "scorePercent" DESC, "jobId" ASC
     LIMIT 200`,
  );
  return attemptEach(candidates.rows, async (candidate) => {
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
      dedupeKey: jobMatchAlertDedupeKey(candidate.fingerprint),
    });
    return result?.created ? 1 : 0;
  });
}

/**
 * Application reminders for stalled pipeline entries, on the same due
 * rules as the follow-up planner (`application-follow-up.ts`) so the queue
 * and the notification can never disagree: saved leads untouched for 7
 * days, offers untouched for 3 days (a decision deadline is the most
 * time-sensitive stall), and applied/interviewing leads after 14 days —
 * unless a future interview is scheduled (the interview is the next step,
 * not a chase) or the candidate recorded a feedback follow-up date in
 * this status period, which then governs instead of the threshold,
 * earlier or later. Deduped per lead and status period, so a status
 * change re-arms the reminder and an unchanged lead is never reminded
 * twice. At most 20 per owner per pass, longest-stalled first across
 * owners so the global bound cannot starve later owners pass after pass.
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
              lead.status_changed_at AS "statusChangedAt",
              row_number() OVER (
                PARTITION BY lead.owner_id ORDER BY lead.status_changed_at, lead.id
              ) AS owner_rank
       FROM saved_leads lead
       JOIN users owner ON owner.id = lead.owner_id AND owner.suspended_at IS NULL
       LEFT JOIN notification_preferences preference ON preference.owner_id = lead.owner_id
       WHERE ((lead.status = 'saved'
               AND lead.status_changed_at <= now() - interval '7 days')
              OR (lead.status = 'offer'
                  AND lead.status_changed_at <= now() - interval '3 days')
              OR (lead.status IN ('applied', 'interviewing')
                  AND NOT EXISTS (
                    SELECT 1 FROM interview_rounds round
                    WHERE round.owner_id = lead.owner_id AND round.lead_id = lead.id
                      AND round.status = 'scheduled' AND round.starts_at > now()
                  )
                  AND COALESCE((
                    SELECT min(round.feedback_follow_up_at) FROM interview_rounds round
                    WHERE round.owner_id = lead.owner_id AND round.lead_id = lead.id
                      AND round.status <> 'cancelled'
                      AND round.feedback_follow_up_at >= lead.status_changed_at
                  ), lead.status_changed_at + interval '14 days') <= now()))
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
     ORDER BY "statusChangedAt" ASC, "leadId" ASC
     LIMIT 200`,
  );
  return attemptEach(candidates.rows, async (candidate) => {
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
    return result?.created ? 1 : 0;
  });
}

/**
 * Releases held digest email: for each owner whose held deliveries are due
 * (or who switched back to immediate mode), marks the still-eligible ones
 * digested and enqueues one digest email event summarizing the count. Held
 * items whose channel was turned off, whose event was retired or is no
 * longer valid, or whose owner was suspended while held are suppressed
 * instead of summarized; an application reminder waiting on a future
 * interview or feedback date is deferred to that instant instead of
 * summarized early or lost, and an owner with no eligible items gets no
 * digest email. Items are marked digested only once the digest event
 * exists, so a refused digest enqueue never silently swallows them. The
 * claim, the marking and the digest enqueue commit together under the
 * owner lock, and
 * one owner's failure does not block the others.
 */
export async function releaseDueDigests(database: Database): Promise<number> {
  const owners = await database.pool.query<{ ownerId: string }>(
    `SELECT event.owner_id AS "ownerId"
     FROM notification_deliveries delivery
     JOIN notification_events event ON event.id = delivery.event_id
     LEFT JOIN notification_preferences preference ON preference.owner_id = event.owner_id
     WHERE delivery.channel = 'email' AND delivery.status = 'held'
       AND (delivery.available_at <= now()
            OR COALESCE(preference.digest_mode, 'immediate') = 'immediate')
     GROUP BY event.owner_id
     ORDER BY min(delivery.available_at), event.owner_id
     LIMIT 100`,
  );
  return attemptEach(owners.rows, async ({ ownerId }) => {
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [ownerId]);
      type HeldRow = {
        eventId: string;
        kind: NotificationKind;
        availableEpoch: string;
        retired: boolean;
        suspended: boolean;
        valid: boolean;
        deferUntil: Date | string | null;
      } & NotificationPreferenceRow;
      const held = await client.query<HeldRow>(
        `SELECT delivery.event_id AS "eventId", event.kind,
                extract(epoch FROM delivery.available_at)::text AS "availableEpoch",
                event.retired_at IS NOT NULL AS retired,
                owner.suspended_at IS NOT NULL AS suspended,
                (true ${notificationEventValiditySql('event')}) AS valid,
                ${notificationEventDeferUntilSql('event')} AS "deferUntil",
                ${preferenceColumns},
                COALESCE((
                  SELECT acceptance.accepted FROM account_acceptances acceptance
                  WHERE acceptance.owner_id = event.owner_id AND acceptance.document = 'marketing'
                  ORDER BY acceptance.sequence DESC LIMIT 1
                ), false) AS "marketingOptIn"
         FROM notification_deliveries delivery
         JOIN notification_events event ON event.id = delivery.event_id
         JOIN users owner ON owner.id = event.owner_id
         LEFT JOIN notification_preferences preference ON preference.owner_id = event.owner_id
         WHERE event.owner_id = $1
           AND delivery.channel = 'email' AND delivery.status = 'held'
           AND (delivery.available_at <= now()
                OR COALESCE(preference.digest_mode, 'immediate') = 'immediate')
         ORDER BY delivery.available_at, delivery.event_id
         FOR UPDATE OF delivery`,
        [ownerId],
      );
      const now = new Date();
      // Not stale, just early: defer to the interview/feedback instant as a
      // pending delivery. The claim re-applies quiet hours and digest mode
      // when that instant arrives, so nothing bypasses the owner's schedule.
      const deferred = held.rows.flatMap((row) => {
        if (row.valid === true || row.retired || !row.deferUntil) return [];
        const deferUntil = new Date(row.deferUntil);
        return Number.isFinite(deferUntil.getTime()) && deferUntil.getTime() > now.getTime()
          ? [{ eventId: row.eventId, deferUntil }]
          : [];
      });
      const deferredIds = new Set(deferred.map((row) => row.eventId));
      for (const row of deferred)
        await client.query(
          `UPDATE notification_deliveries
           SET status = 'pending', claimed_at = NULL, available_at = $2
           WHERE channel = 'email' AND status = 'held' AND event_id = $1`,
          [row.eventId, row.deferUntil],
        );
      const eligible = held.rows.filter(
        (row) =>
          !deferredIds.has(row.eventId) &&
          notificationDeliveryEligibility({
            kind: row.kind,
            channel: 'email',
            retired: row.retired,
            suspended: row.suspended,
            eventValid: row.valid === true,
            preferences: notificationPreferencesFromRow(row),
            now,
            // The digest event itself is scheduled against quiet hours at
            // enqueue; re-applying the schedule here would re-hold every item.
            applySchedule: false,
          }).action === 'send',
      );
      const eligibleIds = new Set(eligible.map((row) => row.eventId));
      const suppressedIds = held.rows
        .filter((row) => !eligibleIds.has(row.eventId) && !deferredIds.has(row.eventId))
        .map((row) => row.eventId);
      if (suppressedIds.length > 0)
        await client.query(
          `UPDATE notification_deliveries
           SET status = 'dead_letter', claimed_at = NULL, last_error = 'delivery suppressed'
           WHERE channel = 'email' AND status = 'held' AND event_id = ANY($1::uuid[])`,
          [suppressedIds],
        );
      let released = 0;
      if (eligible.length > 0) {
        // The batch is identified by its earliest held instant and first event
        // id, so a later batch for the same digest instant still sends.
        const earliest = eligible
          .map((row) => row.availableEpoch)
          .sort((a, b) => Number(a) - Number(b))[0];
        const firstEventId = eligible.map((row) => row.eventId).sort()[0];
        const digest = await enqueueWithClient(
          database,
          client,
          {
            ownerId,
            kind: 'digest',
            template: 'digest',
            payload: { count: String(eligible.length) },
            dedupeKey: `digest:${earliest}:${firstEventId}`,
          },
          now,
        );
        if (digest) {
          await client.query(
            `UPDATE notification_deliveries
             SET status = 'digested', delivered_at = now()
             WHERE channel = 'email' AND status = 'held' AND event_id = ANY($1::uuid[])`,
            [[...eligibleIds]],
          );
          if (digest.created) released = 1;
        } else {
          // The digest itself was refused (for example the owner was
          // suspended while a security notice was held): suppress the batch
          // plainly instead of marking it digested into an email that will
          // never exist.
          await client.query(
            `UPDATE notification_deliveries
             SET status = 'dead_letter', claimed_at = NULL, last_error = 'delivery suppressed'
             WHERE channel = 'email' AND status = 'held' AND event_id = ANY($1::uuid[])`,
            [[...eligibleIds]],
          );
        }
      }
      await client.query('COMMIT');
      return released;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  });
}

/**
 * Saved-search alerts (12.03): for each enabled saved search whose schedule
 * is due, match the owner's own recent search results (last 8 days, so a
 * weekly search still sees its window) against every query term, excluding
 * saved leads and moderation-hidden postings, and enqueue one job-match
 * alert per posting per saved search, ever (dedupe by saved search +
 * fingerprint; fingerprints too long for the 200-character dedupe key are
 * hashed into it instead of skipped). At most 20 alerts are created per
 * saved search per pass.
 *
 * Nothing truncates silently. Enabled searches are walked in keyset pages
 * and candidate postings likewise, so searches and matches past the first
 * page are reached however many non-matching rows precede them. When the
 * 20-alert cap leaves matches behind, the search's last-alerted clock does
 * not advance: it stays due, dedupe keys exclude the postings already
 * alerted, and the next pass continues with the deferred matches. The clock
 * advances only once a due pass has examined every candidate, alert or not,
 * so the schedule is honoured even when nothing matches. A saved search
 * never runs a provider search itself; it only alerts on results already
 * collected.
 */
export async function generateSavedSearchAlerts(
  database: Database,
  now: Date = new Date(),
): Promise<number> {
  type SearchRow = {
    id: string;
    ownerId: string;
    query: string;
    schedule: string;
    alertEnabled: boolean;
    createdAt: Date;
    // Full-precision text cursor: a JavaScript Date would lose the
    // microsecond part and could re-read or skip rows sharing a millisecond.
    createdAtCursor: string;
    lastAlertedAt: Date | null;
  };
  const pageSize = 200;
  return processSavedSearchAlertPages<SearchRow>(
    async (after) => {
      const searches = await database.pool.query<SearchRow>(
        `SELECT saved_searches.id, saved_searches.owner_id AS "ownerId", query, schedule,
                alert_enabled AS "alertEnabled", saved_searches.created_at AS "createdAt",
                saved_searches.created_at::text AS "createdAtCursor",
                last_alerted_at AS "lastAlertedAt"
         FROM saved_searches
         JOIN users owner ON owner.id = saved_searches.owner_id AND owner.suspended_at IS NULL
         WHERE alert_enabled AND schedule <> 'off'
           -- Possibly-due prefilter only; savedSearchAlertDue stays authoritative.
           AND COALESCE(last_alerted_at, saved_searches.created_at)
               <= $3::timestamptz
                  - CASE schedule WHEN 'weekly' THEN interval '7 days'
                                  ELSE interval '1 day' END
           AND ($1::timestamptz IS NULL
                OR (saved_searches.created_at, saved_searches.id) > ($1::timestamptz, $2::uuid))
         ORDER BY saved_searches.created_at ASC, saved_searches.id ASC LIMIT ${pageSize}`,
        [after?.createdAtCursor ?? null, after?.id ?? null, now],
      );
      return searches.rows;
    },
    async (search) => {
      if (!savedSearchAlertDue(search, now)) return 0;
      type CandidateRow = {
        jobId: string;
        runId: string;
        fingerprint: string;
        title: string;
        company: string;
        location: string;
        description: string;
        runCreatedAtCursor: string;
      };
      // Candidate pages in the same newest-first order as before, keyset by
      // (run created_at, job id). Pages are fetched lazily as the scan
      // consumes them and re-check every exclusion, so postings alerted,
      // saved or hidden mid-scan drop out of later pages.
      async function* candidatePages(): AsyncGenerator<readonly CandidateRow[]> {
        let after: CandidateRow | null = null;
        for (;;) {
          const candidates: { rows: CandidateRow[] } = await database.pool.query<CandidateRow>(
            `SELECT job.id::text AS "jobId", job.run_id::text AS "runId", job.fingerprint,
                    COALESCE(job.data->>'title', '') AS title,
                    COALESCE(job.data->>'company', '') AS company,
                    COALESCE(job.data->>'location', '') AS location,
                    COALESCE(job.data->>'description', '') AS description,
                    run.created_at::text AS "runCreatedAtCursor"
             FROM search_jobs job
             JOIN search_runs run ON run.owner_id = job.owner_id AND run.id = job.run_id
             WHERE job.owner_id = $1
               AND run.status IN ('completed', 'partial')
               AND run.created_at > now() - interval '8 days'
               AND ($3::timestamptz IS NULL
                    OR run.created_at < $3::timestamptz
                    OR (run.created_at = $3::timestamptz AND job.id > $4::uuid))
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
                   AND event.dedupe_key = 'saved_search:' || $2 || ':'
                     || CASE WHEN length(job.fingerprint) <= 150 THEN job.fingerprint
                             ELSE 'md5:' || md5(job.fingerprint) END
               )
             ORDER BY run.created_at DESC, job.id ASC LIMIT ${pageSize}`,
            [search.ownerId, search.id, after?.runCreatedAtCursor ?? null, after?.jobId ?? null],
          );
          yield candidates.rows;
          if (candidates.rows.length < pageSize) return;
          after = candidates.rows[candidates.rows.length - 1]!;
        }
      }
      // The same fingerprint can appear in several runs; alert it once per
      // pass and never count its duplicates as deferred work.
      const seenFingerprints = new Set<string>();
      const scan = await scanSavedSearchAlertCandidates(
        candidatePages(),
        (candidate) =>
          !seenFingerprints.has(candidate.fingerprint) &&
          savedSearchMatches(
            search.query,
            `${candidate.title} ${candidate.company} ${candidate.location} ${candidate.description}`,
          ),
        async (candidate) => {
          seenFingerprints.add(candidate.fingerprint);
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
            dedupeKey: savedSearchAlertDedupeKey(search.id, candidate.fingerprint),
          });
          return result?.created ?? false;
        },
      );
      if (!scan.deferred) {
        await database.pool.query(
          'UPDATE saved_searches SET last_alerted_at = $2, updated_at = now() WHERE id = $1',
          [search.id, now],
        );
      }
      return scan.created;
    },
    pageSize,
  );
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
  let failed = false;
  const attempt = async (run: () => Promise<number>, assign: (count: number) => void) => {
    try {
      assign(await run());
    } catch (error) {
      if (!failed) failure = error;
      failed = true;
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
  if (failed) throw failure;
  return result;
}

/**
 * Notification delivery core of the unified spine: kinds, fixed multilingual
 * templates, per-kind/channel preference model, channel selection, quiet
 * hours and digest scheduling, and the at-least-once delivery outbox with
 * retries and a dead-letter table. `enqueueNotification` in
 * `notifications.ts` is the producer entry point; transports are injected and
 * the API process drains email (it alone holds the Resend key), while the
 * publisher worker generates events. Sign-in codes never use this outbox.
 */

import { rollback } from './rollback.js';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Database } from './database.js';
import type { EmailOtpProvider } from './email-otp-delivery.js';

/**
 * Where a notification can be delivered. `web_push` remains in the database
 * check constraint for compatibility but is never selected: no push transport
 * or subscription store exists, so selecting it would only dead-letter.
 */
export type NotificationChannel = 'in_app' | 'email' | 'web_push';
/** Event categories. Sign-in codes are not a kind: they never use this outbox, and selection and enqueue refuse them. */
export type NotificationKind =
  'security' | 'application' | 'interview' | 'job_match' | 'recruiter' | 'digest' | 'marketing';
/** Kinds the owner can toggle per channel. Security is always on; digest and marketing follow their own rules. */
export type ToggleableNotificationKind = 'interview' | 'jobMatch' | 'application' | 'recruiter';
/** Locales with fixed templates: English, Telugu and Hindi. */
export type NotificationLocale = 'en' | 'te' | 'hi';
/** Fixed template names; copy exists for every locale. */
export type NotificationTemplate =
  | 'interview_reminder'
  | 'account_security'
  | 'application_update'
  | 'application_reminder'
  | 'job_match_alert'
  | 'recruiter_update'
  | 'digest';
/** An event to notify about. `payload` values are identifiers only and are not rendered into messages; templates are fixed. */
export type NotificationEvent = {
  id: string;
  ownerId: string;
  kind: NotificationKind;
  template: string;
  locale: NotificationLocale;
  payload: Record<string, string>;
};
/** Subject and plain-text body ready to send. */
export type RenderedMessage = { subject: string; text: string };
/** A channel sender. It must throw on failure so the outbox retries, or throw `NotificationDeliveryRefused` for a permanent refusal. */
export type NotificationTransport = {
  send(event: NotificationEvent, message: RenderedMessage): Promise<void>;
};

/** Permanent delivery refusal (for example no verified email address): dead-letter at once instead of burning retries. */
export class NotificationDeliveryRefused extends Error {
  constructor() {
    super('Notification delivery refused');
    this.name = 'NotificationDeliveryRefused';
  }
}

/** Per-kind channel switches. */
export type NotificationKindPreferences = { inApp: boolean; email: boolean };

/**
 * The owner's full notification preferences. `marketingOptIn` is resolved from
 * the consent record, not stored with these preferences. A missing database
 * row means `defaultNotificationPreferences`.
 */
export type NotificationPreferences = {
  kinds: Record<ToggleableNotificationKind, NotificationKindPreferences>;
  locale: NotificationLocale;
  timeZone: string;
  quietHours: { enabled: boolean; start: string; end: string };
  digest: { mode: 'immediate' | 'daily'; time: string };
  jobMatchThresholdPercent: number;
  marketingOptIn: boolean;
};

/** Launch defaults: in-app on, email opt-in per kind, quiet hours off, immediate delivery. */
export const defaultNotificationPreferences: NotificationPreferences = {
  kinds: {
    interview: { inApp: true, email: false },
    jobMatch: { inApp: true, email: false },
    application: { inApp: true, email: false },
    recruiter: { inApp: true, email: false },
  },
  locale: 'en',
  timeZone: 'Asia/Kolkata',
  quietHours: { enabled: false, start: '22:00', end: '07:00' },
  digest: { mode: 'immediate', time: '08:00' },
  jobMatchThresholdPercent: 70,
  marketingOptIn: false,
};

/** Fixed copy per locale and template, so message text can never contain user-supplied data. */
const templates: Record<NotificationLocale, Record<NotificationTemplate, RenderedMessage>> = {
  en: {
    interview_reminder: { subject: 'Interview reminder', text: 'You have an upcoming interview.' },
    account_security: {
      subject: 'Account security update',
      text: 'There is an update to your account security.',
    },
    application_update: {
      subject: 'Application update',
      text: 'There is an update to an application you are tracking.',
    },
    application_reminder: {
      subject: 'Application reminder',
      text: 'An application you are tracking has not moved in a while. Open CareerScope to review it.',
    },
    job_match_alert: {
      subject: 'New job match',
      text: 'A new job matches your profile. Open CareerScope to review it.',
    },
    recruiter_update: {
      subject: 'Employer account update',
      text: 'There is an update to an employer account you help manage. Open CareerScope to review it.',
    },
    digest: {
      subject: 'Your CareerScope updates',
      text: 'You have updates waiting in CareerScope.',
    },
  },
  te: {
    interview_reminder: { subject: 'ఇంటర్వ్యూ రిమైండర్', text: 'మీకు త్వరలో ఇంటర్వ్యూ ఉంది.' },
    account_security: {
      subject: 'ఖాతా భద్రత నవీకరణ',
      text: 'మీ ఖాతా భద్రతకు సంబంధించిన నవీకరణ ఉంది.',
    },
    application_update: {
      subject: 'దరఖాస్తు నవీకరణ',
      text: 'మీరు గమనిస్తున్న దరఖాస్తుకు నవీకరణ ఉంది.',
    },
    application_reminder: {
      subject: 'దరఖాస్తు రిమైండర్',
      text: 'మీరు గమనిస్తున్న దరఖాస్తు కొంతకాలంగా ముందుకు సాగలేదు. సమీక్షించడానికి CareerScope తెరవండి.',
    },
    job_match_alert: {
      subject: 'కొత్త ఉద్యోగ సరిపోలిక',
      text: 'కొత్త ఉద్యోగం మీ ప్రొఫైల్‌కు సరిపోతుంది. సమీక్షించడానికి CareerScope తెరవండి.',
    },
    recruiter_update: {
      subject: 'యజమాని ఖాతా నవీకరణ',
      text: 'మీరు నిర్వహించడంలో సహాయపడే యజమాని ఖాతాకు నవీకరణ ఉంది. సమీక్షించడానికి CareerScope తెరవండి.',
    },
    digest: { subject: 'మీ CareerScope నవీకరణలు', text: 'CareerScopeలో మీకు నవీకరణలు ఉన్నాయి.' },
  },
  hi: {
    interview_reminder: {
      subject: 'साक्षात्कार रिमाइंडर',
      text: 'आपका एक साक्षात्कार आने वाला है।',
    },
    account_security: {
      subject: 'खाता सुरक्षा अपडेट',
      text: 'आपकी खाता सुरक्षा के बारे में एक अपडेट है।',
    },
    application_update: {
      subject: 'आवेदन अपडेट',
      text: 'आपके ट्रैक किए गए आवेदन में एक अपडेट है।',
    },
    application_reminder: {
      subject: 'आवेदन रिमाइंडर',
      text: 'आपके ट्रैक किए गए आवेदन में कुछ समय से कोई बदलाव नहीं हुआ है। समीक्षा के लिए CareerScope खोलें।',
    },
    job_match_alert: {
      subject: 'नया नौकरी मैच',
      text: 'एक नई नौकरी आपकी प्रोफ़ाइल से मेल खाती है। समीक्षा के लिए CareerScope खोलें।',
    },
    recruiter_update: {
      subject: 'नियोक्ता खाता अपडेट',
      text: 'आपके द्वारा प्रबंधित नियोक्ता खाते में एक अपडेट है। समीक्षा के लिए CareerScope खोलें।',
    },
    digest: { subject: 'आपके CareerScope अपडेट', text: 'CareerScope में आपके लिए अपडेट हैं।' },
  },
};

/** Email footer per locale, explaining why the message arrived and where to change it. */
const footnotes: Record<NotificationLocale, string> = {
  en: 'You are receiving this because notifications are enabled for your CareerScope account. You can change or turn off these notifications in CareerScope settings.',
  te: 'మీ CareerScope ఖాతాకు నోటిఫికేషన్‌లు ప్రారంభించబడినందున మీకు ఇది వస్తోంది. CareerScope సెట్టింగ్‌లలో వీటిని మార్చవచ్చు లేదా ఆపివేయవచ్చు.',
  hi: 'आपको यह इसलिए मिल रहा है क्योंकि आपके CareerScope खाते के लिए सूचनाएँ चालू हैं। आप CareerScope सेटिंग्स में इन्हें बदल या बंद कर सकते हैं।',
};

/** Notification copy is deliberately fixed and cannot interpolate PII-bearing payload fields. */
export function renderNotification(locale: NotificationLocale, template: string): RenderedMessage {
  const message = templates[locale][template as NotificationTemplate];
  if (!message) throw new Error('Unsupported notification template');
  return message;
}

/** The localized email footer for a notification locale. */
export function notificationEmailFootnote(locale: NotificationLocale): string {
  return footnotes[locale];
}

const toggleableKinds: Record<string, ToggleableNotificationKind> = {
  interview: 'interview',
  job_match: 'jobMatch',
  application: 'application',
  recruiter: 'recruiter',
};

/**
 * Channels for an event given the owner's preferences. Security always uses
 * in-app and email and cannot be disabled; marketing needs the recorded
 * opt-in and stays in-app; a digest event is the email summary itself, so it
 * is email-only; toggleable kinds follow their per-channel switches.
 */
export function notificationChannels(
  kind: NotificationKind,
  preferences: NotificationPreferences,
): NotificationChannel[] {
  if ((kind as string) === 'sign_in_otp')
    throw new Error('Sign-in OTP cannot use notification outbox');
  if (kind === 'security') return ['in_app', 'email'];
  if (kind === 'marketing') return preferences.marketingOptIn ? ['in_app'] : [];
  if (kind === 'digest') return ['email'];
  const toggleable = toggleableKinds[kind];
  if (!toggleable) throw new Error('Unsupported notification kind');
  const switches = preferences.kinds[toggleable];
  const channels: NotificationChannel[] = [];
  if (switches.inApp) channels.push('in_app');
  if (switches.email) channels.push('email');
  return channels;
}

/** True for a 24-hour `HH:MM` time of day. */
export function isValidTimeOfDay(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** True when `value` is an IANA time zone the runtime recognises. */
export function isValidTimeZone(value: string): boolean {
  if (value.length < 1 || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Minutes since local midnight for `instant` in `timeZone`. */
function localMinute(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  return (
    Number(parts.find((part) => part.type === 'hour')?.value) * 60 +
    Number(parts.find((part) => part.type === 'minute')?.value)
  );
}

const minuteOfDay = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/**
 * Returns when to send, or null if `now` is outside the quiet window. The window is interpreted in
 * `timeZone` and may cross midnight. The end is found by stepping minute by minute through the
 * zone's local time, which stays correct across daylight saving changes.
 */
export function quietHoursDefer(
  now: Date,
  timeZone: string,
  start: string,
  end: string,
): Date | null {
  if (!isValidTimeOfDay(start) || !isValidTimeOfDay(end)) throw new Error('Invalid quiet hours');
  const from = minuteOfDay(start);
  const to = minuteOfDay(end);
  const inWindow = (minute: number) =>
    from <= to ? minute >= from && minute < to : minute >= from || minute < to;
  if (!inWindow(localMinute(now, timeZone))) return null;
  // Re-evaluate in the user's zone after the quiet window; DST-safe by stepping to next minute.
  const candidate = new Date(now.getTime() + 60_000);
  for (let i = 0; i < 26 * 60; i++) {
    if (!inWindow(localMinute(candidate, timeZone))) return candidate;
    candidate.setTime(candidate.getTime() + 60_000);
  }
  throw new Error('Quiet-hours window could not be resolved');
}

/** The next instant strictly after `now` whose local time in `timeZone` is `time` (`HH:MM`). */
export function nextDigestInstant(now: Date, timeZone: string, time: string): Date {
  if (!isValidTimeOfDay(time)) throw new Error('Invalid digest time');
  const target = minuteOfDay(time);
  const candidate = new Date(now.getTime() + 60_000);
  candidate.setUTCSeconds(0, 0);
  if (candidate.getTime() <= now.getTime()) candidate.setTime(candidate.getTime() + 60_000);
  for (let i = 0; i < 26 * 60; i++) {
    if (localMinute(candidate, timeZone) === target) return candidate;
    candidate.setTime(candidate.getTime() + 60_000);
  }
  throw new Error('Digest time could not be resolved');
}

/** How an email delivery is scheduled: sendable at `availableAt`, or held for the next digest. */
export type EmailSchedule = { status: 'pending' | 'held'; availableAt: Date };

/**
 * Email scheduling for a kind under the owner's preferences. Security and
 * interview reminders are time-sensitive and bypass quiet hours and digests.
 * Job-match, application and recruiter email is held for the daily digest when that mode
 * is on; otherwise quiet hours defer it. The digest event itself respects
 * quiet hours. In-app delivery is always immediate and never scheduled here.
 */
export function emailSchedule(
  kind: NotificationKind,
  preferences: NotificationPreferences,
  now: Date,
): EmailSchedule {
  if (kind === 'security' || kind === 'interview') return { status: 'pending', availableAt: now };
  if (
    (kind === 'job_match' || kind === 'application' || kind === 'recruiter') &&
    preferences.digest.mode === 'daily'
  ) {
    return {
      status: 'held',
      availableAt: nextDigestInstant(now, preferences.timeZone, preferences.digest.time),
    };
  }
  if (preferences.quietHours.enabled) {
    const deferred = quietHoursDefer(
      now,
      preferences.timeZone,
      preferences.quietHours.start,
      preferences.quietHours.end,
    );
    if (deferred) return { status: 'pending', availableAt: deferred };
  }
  return { status: 'pending', availableAt: now };
}

/** One delivery row to write with an event. In-app rows are written already delivered: the event row is the feed item. */
export type NotificationDeliveryPlan = {
  channel: NotificationChannel;
  status: 'pending' | 'held' | 'delivered';
  availableAt: Date;
};

/** Result of an enqueue: the event id and whether this call created it (false when the dedupe key already existed). */
export type EnqueuedNotification = { id: string; created: boolean };

/** Postgres outbox for notification events and per-channel deliveries. */
export class NotificationOutbox {
  constructor(private readonly database: Database) {}

  /**
   * Stores the event and one delivery per planned channel in one transaction,
   * joining the caller's transaction when `client` is given (the spine does
   * this so preference reads and the insert cannot race a preference change).
   * A repeated `dedupeKey` for the owner returns the existing event with
   * `created: false` and writes no new deliveries. Sign-in codes are refused.
   */
  async enqueue(
    event: Omit<NotificationEvent, 'id'> & { dedupeKey?: string },
    deliveries: NotificationDeliveryPlan[],
    client?: PoolClient,
  ): Promise<EnqueuedNotification> {
    if ((event.kind as string) === 'sign_in_otp')
      throw new Error('Sign-in OTP cannot use notification outbox');
    if (deliveries.length === 0) throw new Error('Notification needs at least one channel');
    const write = async (connection: PoolClient): Promise<EnqueuedNotification> => {
      const id = randomUUID();
      const inserted = await connection.query<{ id: string }>(
        `INSERT INTO notification_events (id, owner_id, kind, template, locale, payload, dedupe_key)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
         ON CONFLICT (owner_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
         RETURNING id`,
        [
          id,
          event.ownerId,
          event.kind,
          event.template,
          event.locale,
          JSON.stringify(event.payload),
          event.dedupeKey ?? null,
        ],
      );
      if (!inserted.rows[0]) {
        const existing = await connection.query<{ id: string }>(
          'SELECT id FROM notification_events WHERE owner_id = $1 AND dedupe_key = $2',
          [event.ownerId, event.dedupeKey],
        );
        if (!existing.rows[0]) throw new Error('Notification enqueue conflict could not be read');
        return { id: existing.rows[0].id, created: false };
      }
      const seen = new Set<NotificationChannel>();
      for (const delivery of deliveries) {
        if (seen.has(delivery.channel)) continue;
        seen.add(delivery.channel);
        await connection.query(
          `INSERT INTO notification_deliveries (event_id, channel, status, attempts, available_at, delivered_at)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (event_id,channel) DO NOTHING`,
          [
            id,
            delivery.channel,
            delivery.status,
            delivery.status === 'delivered' ? 1 : 0,
            delivery.availableAt,
            delivery.status === 'delivered' ? delivery.availableAt : null,
          ],
        );
      }
      return { id, created: true };
    };
    if (client) return write(client);
    const connection = await this.database.pool.connect();
    try {
      await connection.query('BEGIN');
      const result = await write(connection);
      await connection.query('COMMIT');
      return result;
    } catch (error) {
      await rollback(connection);
      throw error;
    } finally {
      connection.release();
    }
  }

  /**
   * Claims and sends one due delivery, returning false when none is due. Only
   * channels with a registered transport are claimed, so a deployment without
   * an email transport leaves email pending (fail-closed) instead of burning
   * retries; email still pending seven days after the event is dead-lettered
   * as stale rather than sent late. Claiming uses SKIP LOCKED and a two
   * minute lease, so concurrent workers never send the same delivery and a
   * crashed worker's claim is retried. Failures retry with exponential
   * backoff (at most five attempts), then the delivery is dead-lettered;
   * `NotificationDeliveryRefused` dead-letters immediately. Error details are
   * not stored, only a fixed message. `killEmailAndSync` skips email.
   */
  async deliverNext(
    transports: Partial<Record<NotificationChannel, NotificationTransport>>,
    options: { maxAttempts?: number; baseDelayMs?: number; killEmailAndSync?: boolean } = {},
  ): Promise<boolean> {
    const channels = (Object.keys(transports) as NotificationChannel[]).filter(
      (channel) => transports[channel] && !(options.killEmailAndSync && channel === 'email'),
    );
    if (channels.length === 0) return false;
    // The claim transaction ends before sending, so the database is not held open during a network call.
    const maxAttempts = Math.min(5, Math.max(1, options.maxAttempts ?? 5));
    const client = await this.database.pool.connect();
    let row:
      | {
          event_id: string;
          channel: NotificationChannel;
          attempts: number;
          owner_id: string;
          kind: NotificationKind;
          template: string;
          locale: NotificationLocale;
          payload: Record<string, string>;
        }
      | undefined;
    try {
      await client.query('BEGIN');
      await client.query(
        "UPDATE notification_deliveries SET status='dead_letter', claimed_at=NULL, last_error='delivery failed' WHERE status='sending' AND claimed_at < now()-interval '2 minutes' AND attempts>=5",
      );
      await client.query(
        `UPDATE notification_deliveries delivery
         SET status='dead_letter', claimed_at=NULL, last_error='delivery failed'
         FROM notification_events event
         WHERE event.id = delivery.event_id AND delivery.channel='email'
           AND delivery.status='pending' AND event.created_at < now() - interval '7 days'`,
      );
      await client.query(
        "INSERT INTO notification_dead_letters (event_id,channel,attempts) SELECT event_id,channel,attempts FROM notification_deliveries WHERE status='dead_letter' AND attempts>=1 ON CONFLICT (event_id,channel) DO NOTHING",
      );
      const selected = await client.query<
        typeof row extends infer T ? Exclude<T, undefined> : never
      >(
        `SELECT d.event_id, d.channel, d.attempts, e.owner_id, e.kind, e.template, e.locale, e.payload
         FROM notification_deliveries d JOIN notification_events e ON e.id=d.event_id
         WHERE (d.status='pending' OR (d.status='sending' AND d.claimed_at < now()-interval '2 minutes' AND d.attempts<5))
           AND d.available_at<=now() AND d.channel = ANY($1::text[])
         ORDER BY d.available_at,d.event_id FOR UPDATE OF d SKIP LOCKED LIMIT 1`,
        [channels],
      );
      row = selected.rows[0];
      if (!row) {
        await client.query('COMMIT');
        return false;
      }
      await client.query(
        "UPDATE notification_deliveries SET status='sending', claimed_at=now(), attempts=attempts+1 WHERE event_id=$1 AND channel=$2",
        [row.event_id, row.channel],
      );
      await client.query('COMMIT');
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
    const event: NotificationEvent = {
      id: row.event_id,
      ownerId: row.owner_id,
      kind: row.kind,
      template: row.template,
      locale: row.locale,
      payload: row.payload,
    };
    try {
      const transport = transports[row.channel];
      if (!transport) throw new Error('Notification transport unavailable');
      await transport.send(event, renderNotification(event.locale, event.template));
      await this.database.pool.query(
        "UPDATE notification_deliveries SET status='delivered', delivered_at=now(), claimed_at=NULL, last_error=NULL WHERE event_id=$1 AND channel=$2",
        [row.event_id, row.channel],
      );
    } catch (error) {
      const attempts = row.attempts + 1;
      const exhausted = error instanceof NotificationDeliveryRefused || attempts >= maxAttempts;
      // Backoff doubles from one minute and is capped at six hours; `baseDelayMs` sets a lower bound.
      const wait = Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 6 * 60 * 60_000);
      await this.database.pool.query(
        "UPDATE notification_deliveries SET status=$3, claimed_at=NULL, available_at=now()+($4::int * interval '1 millisecond'), last_error='delivery failed' WHERE event_id=$1 AND channel=$2",
        [
          row.event_id,
          row.channel,
          exhausted ? 'dead_letter' : 'pending',
          Math.max(options.baseDelayMs ?? 1000, wait),
        ],
      );
      if (exhausted)
        await this.database.pool.query(
          'INSERT INTO notification_dead_letters (event_id,channel,attempts) VALUES ($1,$2,$3) ON CONFLICT (event_id,channel) DO NOTHING',
          [row.event_id, row.channel, attempts],
        );
    }
    return true;
  }

  /** Drains up to `limit` due deliveries; returns how many were claimed. */
  async deliverBatch(
    transports: Partial<Record<NotificationChannel, NotificationTransport>>,
    limit: number,
    options: { maxAttempts?: number; baseDelayMs?: number; killEmailAndSync?: boolean } = {},
  ): Promise<number> {
    let claimed = 0;
    while (claimed < limit && (await this.deliverNext(transports, options))) claimed += 1;
    return claimed;
  }
}

/**
 * Email transport over the existing Resend provider. The recipient is the
 * owner's verified account email, looked up at send time so an address change
 * is honoured and an unverified or missing address refuses permanently. The
 * event id is the provider idempotency key, so a retried claim cannot send
 * twice. Copy is the fixed template in the event's stored locale.
 */
export class ResendNotificationTransport implements NotificationTransport {
  constructor(
    private readonly database: Database,
    private readonly provider: EmailOtpProvider,
  ) {}

  async send(event: NotificationEvent, message: RenderedMessage): Promise<void> {
    if (!this.provider.sendNotice) throw new Error('Notification email transport unavailable');
    const result = await this.database.pool.query<{ email: string }>(
      `SELECT email FROM users
       WHERE id = $1 AND email IS NOT NULL AND email_verified_at IS NOT NULL`,
      [event.ownerId],
    );
    const email = result.rows[0]?.email;
    if (!email) throw new NotificationDeliveryRefused();
    await this.provider.sendNotice({
      email,
      subject: message.subject,
      text: message.text,
      idempotencyKey: event.id,
      footnote: notificationEmailFootnote(event.locale),
      language: event.locale,
    });
  }
}

/** In-memory transport that records messages, for tests. */
export class RecordingNotificationTransport implements NotificationTransport {
  readonly messages: Array<{ event: NotificationEvent; message: RenderedMessage }> = [];
  async send(event: NotificationEvent, message: RenderedMessage) {
    this.messages.push({ event, message });
  }
}

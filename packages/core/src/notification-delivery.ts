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
  const message = templates[locale]?.[template as NotificationTemplate];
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

/**
 * Local wall-clock time of `instant` in `timeZone` as a minute ordinal
 * (days since the epoch, in local terms, times 1440 plus the minute of
 * day). Comparing successive ordinals shows how the local clock moved: +1
 * normally, a jump forward over a daylight-saving gap, or backwards over
 * the repeated hour.
 */
function localOrdinalMinute(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  return (
    Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute')) / 60_000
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
  // An equal start/end is an empty window: returning null would send
  // overnight email while the owner believes quiet hours are on (the
  // preference write refuses storing it, but a legacy/direct row can
  // still carry it). Throwing lets send-time eligibility suppress
  // instead, like any other schedule the runtime cannot honour.
  if (start === end) throw new Error('Invalid quiet hours');
  const from = minuteOfDay(start);
  const to = minuteOfDay(end);
  const inWindow = (minute: number) =>
    from <= to ? minute >= from && minute < to : minute >= from || minute < to;
  if (!inWindow(localMinute(now, timeZone))) return null;
  // Re-evaluate in the user's zone after the quiet window; DST-safe by stepping
  // minute boundaries, so the deferral ends at the window end itself (07:00),
  // not at the enqueue second past it (07:00:45).
  const candidate = new Date(now.getTime() + 60_000);
  candidate.setUTCSeconds(0, 0);
  if (candidate.getTime() <= now.getTime()) candidate.setTime(candidate.getTime() + 60_000);
  for (let i = 0; i < 26 * 60; i++) {
    if (!inWindow(localMinute(candidate, timeZone))) return candidate;
    candidate.setTime(candidate.getTime() + 60_000);
  }
  throw new Error('Quiet-hours window could not be resolved');
}

/**
 * The next instant strictly after `now` whose local time in `timeZone` is
 * `time` (`HH:MM`). When that wall-clock time does not exist on the day —
 * a daylight-saving spring-forward gap (02:30 when clocks jump 02:00 to
 * 03:00) or a skipped calendar day — the first valid instant after the gap
 * is returned instead, so the digest still fires that morning. Stepping
 * to the next exact occurrence would take over a day, past the old search
 * bound, and the throw suppressed the held email permanently at claim
 * time and failed the enqueue outright.
 */
export function nextDigestInstant(now: Date, timeZone: string, time: string): Date {
  if (!isValidTimeOfDay(time)) throw new Error('Invalid digest time');
  const target = minuteOfDay(time);
  const candidate = new Date(now.getTime() + 60_000);
  candidate.setUTCSeconds(0, 0);
  if (candidate.getTime() <= now.getTime()) candidate.setTime(candidate.getTime() + 60_000);
  let previous = localOrdinalMinute(new Date(candidate.getTime() - 60_000), timeZone);
  for (let i = 0; i < 50 * 60; i++) {
    const current = localOrdinalMinute(candidate, timeZone);
    if (((current % 1440) + 1440) % 1440 === target) return candidate;
    // A forward jump whose skipped wall-clock minutes contain the target:
    // the candidate is the first instant after the gap.
    let desired = previous - (((previous % 1440) + 1440) % 1440) + target;
    if (desired <= previous) desired += 1440;
    if (desired < current) return candidate;
    previous = current;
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

/**
 * A `notification_preferences` row as selected by the spine and the outbox,
 * with the latest marketing consent folded in. Every preference field is
 * nullable because claim-time reads LEFT JOIN the row: no row means the
 * launch defaults.
 */
export type NotificationPreferenceRow = {
  interviewRemindersInAppEnabled: boolean | null;
  interviewEmailEnabled: boolean | null;
  jobMatchInAppEnabled: boolean | null;
  jobMatchEmailEnabled: boolean | null;
  applicationInAppEnabled: boolean | null;
  applicationEmailEnabled: boolean | null;
  recruiterInAppEnabled: boolean | null;
  recruiterEmailEnabled: boolean | null;
  locale: NotificationLocale | null;
  timeZone: string | null;
  quietHoursEnabled: boolean | null;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  digestMode: 'immediate' | 'daily' | null;
  digestTime: string | null;
  jobMatchThresholdPercent: number | null;
  marketingOptIn: boolean;
};

/** Preference columns for a `notification_preferences preference` join, aliased to `NotificationPreferenceRow`. */
export const notificationPreferenceColumns = `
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

/** Preferences from a stored row, or the launch defaults when no row exists. */
export function notificationPreferencesFromRow(
  row: NotificationPreferenceRow | null | undefined,
): NotificationPreferences {
  if (!row || row.locale === null) {
    const preferences = structuredClone(defaultNotificationPreferences);
    preferences.marketingOptIn = row?.marketingOptIn ?? false;
    return preferences;
  }
  return {
    kinds: {
      interview: {
        inApp: row.interviewRemindersInAppEnabled ?? true,
        email: row.interviewEmailEnabled ?? false,
      },
      jobMatch: {
        inApp: row.jobMatchInAppEnabled ?? true,
        email: row.jobMatchEmailEnabled ?? false,
      },
      application: {
        inApp: row.applicationInAppEnabled ?? true,
        email: row.applicationEmailEnabled ?? false,
      },
      recruiter: {
        inApp: row.recruiterInAppEnabled ?? true,
        email: row.recruiterEmailEnabled ?? false,
      },
    },
    locale: row.locale,
    timeZone: row.timeZone ?? defaultNotificationPreferences.timeZone,
    quietHours: {
      enabled: row.quietHoursEnabled ?? false,
      start: row.quietHoursStart ?? defaultNotificationPreferences.quietHours.start,
      end: row.quietHoursEnd ?? defaultNotificationPreferences.quietHours.end,
    },
    digest: {
      mode: row.digestMode ?? 'immediate',
      time: row.digestTime ?? defaultNotificationPreferences.digest.time,
    },
    jobMatchThresholdPercent:
      row.jobMatchThresholdPercent ?? defaultNotificationPreferences.jobMatchThresholdPercent,
    marketingOptIn: row.marketingOptIn,
  };
}

/** What claim-time revalidation decides for one due delivery. */
export type NotificationDeliveryEligibility =
  | { action: 'send' }
  | { action: 'suppress' }
  | { action: 'defer'; availableAt: Date }
  | { action: 'hold'; availableAt: Date };

/**
 * Revalidates a delivery at send time, not only at enqueue time. A delivery
 * can sit pending or held for hours (quiet hours, digest, retry backoff,
 * worker downtime), and in that window the owner may turn the channel off,
 * withdraw marketing consent, enable quiet hours or daily digests, be
 * suspended, or the event may be retired (a rescheduled interview). Sending
 * anyway would notify against the owner's current settings, so:
 *
 * - retired events and non-security deliveries for a suspended account are
 *   suppressed permanently; security notices still send to a suspended
 *   account, since they are how the owner learns about the account state;
 * - a toggleable kind whose channel switch is now off, marketing without a
 *   current opt-in, and channels selection never produces (`web_push`,
 *   marketing or digest on the wrong channel) are suppressed;
 * - an event that is no longer valid (`eventValid: false`, see
 *   `notificationEventValiditySql`) is suppressed: the lead moved on, the
 *   interview was rescheduled or cancelled, or the alerted posting was
 *   saved or moderation-hidden after enqueue. Callers that can date when
 *   validity returns (an application reminder waiting on a future
 *   interview or feedback date) defer instead of suppressing;
 * - email that current quiet hours or daily-digest settings would not send
 *   yet is deferred or held instead of sent, without consuming an attempt.
 *
 * `applySchedule: false` skips the quiet-hours/digest decision; digest
 * release uses it because the digest event itself is scheduled separately.
 * A stored schedule the runtime cannot honour (for example a time zone that
 * no longer resolves) suppresses rather than poisoning every drain pass.
 */
export function notificationDeliveryEligibility(input: {
  kind: NotificationKind;
  channel: NotificationChannel;
  retired: boolean;
  suspended: boolean;
  preferences: NotificationPreferences;
  now: Date;
  applySchedule?: boolean;
  /** Current event validity from `notificationEventValiditySql`; absent means unchecked. */
  eventValid?: boolean;
}): NotificationDeliveryEligibility {
  const { kind, channel, preferences } = input;
  if (input.retired) return { action: 'suppress' };
  if (input.eventValid === false) return { action: 'suppress' };
  if (input.suspended && kind !== 'security') return { action: 'suppress' };
  if (channel === 'web_push') return { action: 'suppress' };
  if (kind === 'marketing') {
    return channel === 'in_app' && preferences.marketingOptIn
      ? { action: 'send' }
      : { action: 'suppress' };
  }
  if (kind === 'digest' && channel !== 'email') return { action: 'suppress' };
  const toggleable = toggleableKinds[kind];
  if (toggleable) {
    const switches = preferences.kinds[toggleable];
    if (channel === 'email' && !switches.email) return { action: 'suppress' };
    if (channel === 'in_app' && !switches.inApp) return { action: 'suppress' };
  }
  if (channel === 'email' && input.applySchedule !== false) {
    let schedule: EmailSchedule;
    try {
      schedule = emailSchedule(kind, preferences, input.now);
    } catch {
      return { action: 'suppress' };
    }
    if (schedule.status === 'held') return { action: 'hold', availableAt: schedule.availableAt };
    if (schedule.availableAt.getTime() > input.now.getTime())
      return { action: 'defer', availableAt: schedule.availableAt };
  }
  return { action: 'send' };
}

/**
 * SQL validity of a notification event beyond retirement, as `AND (...)`
 * clauses over the event table alias. One definition serves the in-app
 * feed, the email claim, digest release and the email transport, so an
 * event the feed hides as stale can never still send by email:
 *
 * - marketing only while the recorded opt-in stands;
 * - interview reminders only while the round is still scheduled in the
 *   future with the same reminder instant;
 * - application reminders only while the lead is still in the same status
 *   period, and — for applied/interviewing leads, matching the follow-up
 *   planner — not while a future interview is scheduled or the candidate's
 *   governing feedback follow-up date (the earliest non-cancelled one in
 *   this status period) is still ahead;
 * - job-match alerts only while the posting is neither saved by the owner
 *   nor moderation-hidden, the same exclusions the generators apply.
 *
 * Epoch-text comparisons keep microsecond precision that JavaScript dates
 * would lose. The alias is an internal constant, never caller input.
 */
export function notificationEventValiditySql(alias: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(alias)) throw new Error('Invalid notification event alias');
  return `
  AND (${alias}.kind <> 'marketing' OR COALESCE((
    SELECT acceptance.accepted FROM account_acceptances acceptance
    WHERE acceptance.owner_id = ${alias}.owner_id AND acceptance.document = 'marketing'
    ORDER BY acceptance.sequence DESC LIMIT 1
  ), false))
  AND (${alias}.kind <> 'interview' OR EXISTS (
    SELECT 1 FROM interview_rounds round
    WHERE round.owner_id = ${alias}.owner_id
      AND round.id::text = ${alias}.payload->>'roundId'
      AND round.status = 'scheduled' AND round.starts_at > now()
      AND extract(epoch FROM round.reminder_at)::text = ${alias}.payload->>'reminderEpoch'
  ))
  AND (${alias}.kind <> 'application' OR EXISTS (
    SELECT 1 FROM saved_leads lead
    WHERE lead.owner_id = ${alias}.owner_id
      AND lead.id::text = ${alias}.payload->>'leadId'
      AND lead.status NOT IN ('archived', 'rejected', 'withdrawn')
      AND extract(epoch FROM lead.status_changed_at)::text = ${alias}.payload->>'statusChangedEpoch'
      AND NOT (lead.status IN ('applied', 'interviewing') AND EXISTS (
        SELECT 1 FROM interview_rounds round
        WHERE round.owner_id = lead.owner_id AND round.lead_id = lead.id
          AND round.status = 'scheduled' AND round.starts_at > now()
      ))
      AND NOT (lead.status IN ('applied', 'interviewing') AND COALESCE((
        SELECT min(round.feedback_follow_up_at) FROM interview_rounds round
        WHERE round.owner_id = lead.owner_id AND round.lead_id = lead.id
          AND round.status <> 'cancelled'
          AND round.feedback_follow_up_at >= lead.status_changed_at
      ), '-infinity'::timestamptz) > now())
  ))
  AND (${alias}.kind <> 'job_match' OR (
    NOT EXISTS (
      SELECT 1 FROM saved_leads lead
      WHERE lead.owner_id = ${alias}.owner_id
        AND lead.fingerprint = ${alias}.payload->>'fingerprint'
    )
    AND NOT EXISTS (
      SELECT 1 FROM moderated_subjects hidden
      WHERE hidden.subject_type = 'job'
        AND hidden.subject_id = ${alias}.payload->>'fingerprint'
    )
  ))`;
}

/**
 * SQL instant at which a currently-invalid application reminder may become
 * valid again: the later of the next scheduled interview and the governing
 * feedback follow-up date, while the lead is still in the reminded status
 * period. Null (or past) for every other invalid event, which is therefore
 * suppressed permanently instead of deferred. Email callers defer to this
 * instant without consuming an attempt, so an email-only owner still gets
 * the reminder once the interview has happened or the chosen date arrives,
 * instead of losing it to the dedupe key.
 */
export function notificationEventDeferUntilSql(alias: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(alias)) throw new Error('Invalid notification event alias');
  return `(CASE WHEN ${alias}.kind = 'application' THEN (
    SELECT GREATEST(
      (SELECT min(round.starts_at) FROM interview_rounds round
       WHERE round.owner_id = lead.owner_id AND round.lead_id = lead.id
         AND round.status = 'scheduled' AND round.starts_at > now()),
      (SELECT min(round.feedback_follow_up_at) FROM interview_rounds round
       WHERE round.owner_id = lead.owner_id AND round.lead_id = lead.id
         AND round.status <> 'cancelled'
         AND round.feedback_follow_up_at >= lead.status_changed_at)
    )
    FROM saved_leads lead
    WHERE lead.owner_id = ${alias}.owner_id
      AND lead.id::text = ${alias}.payload->>'leadId'
      AND lead.status IN ('applied', 'interviewing')
      AND extract(epoch FROM lead.status_changed_at)::text = ${alias}.payload->>'statusChangedEpoch'
  ) END)`;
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
    if (
      ![
        'security',
        'application',
        'interview',
        'job_match',
        'recruiter',
        'digest',
        'marketing',
      ].includes(event.kind)
    )
      throw new Error('Unsupported notification kind');
    // Fail at enqueue, not after five delivery attempts, when the stored copy
    // could never render.
    renderNotification(event.locale, event.template);
    if (
      event.dedupeKey !== undefined &&
      (event.dedupeKey.length < 1 || event.dedupeKey.length > 200)
    )
      throw new Error('Invalid notification dedupe key');
    if (
      Object.values(event.payload).some((value) => typeof value !== 'string') ||
      JSON.stringify(event.payload).length > 4096
    )
      throw new Error('Invalid notification payload');
    if (deliveries.length === 0) throw new Error('Notification needs at least one channel');
    if (new Set(deliveries.map((delivery) => delivery.channel)).size !== deliveries.length)
      throw new Error('Notification channel planned twice');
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
        const existing = await connection.query<{
          id: string;
          kind: NotificationKind;
          template: string;
        }>(
          'SELECT id, kind, template FROM notification_events WHERE owner_id = $1 AND dedupe_key = $2',
          [event.ownerId, event.dedupeKey],
        );
        if (!existing.rows[0]) throw new Error('Notification enqueue conflict could not be read');
        // A dedupe key identifies one notification. Reusing it for a different
        // kind or template would silently drop the second notification while
        // reporting success, so refuse instead of returning the wrong event.
        if (existing.rows[0].kind !== event.kind || existing.rows[0].template !== event.template)
          throw new Error('Notification dedupe key already used for a different notification');
        return { id: existing.rows[0].id, created: false };
      }
      for (const delivery of deliveries) {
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
   * Claims and sends one due delivery, returning false when nothing was due
   * or processed. Only channels with a registered transport are claimed, so a
   * deployment without an email transport leaves email pending (fail-closed)
   * instead of burning retries; email still pending seven days after the
   * event is dead-lettered as stale rather than sent late.
   *
   * Claiming uses SKIP LOCKED and a two minute lease. The claim increments
   * `attempts`, and that value fences settlement: success and failure updates
   * only apply while the row is still `sending` at the claimed attempt. A
   * worker that stalls past its lease therefore cannot overwrite the worker
   * that reclaimed the delivery — in particular a late failure cannot turn a
   * delivered notification back into a retry (a duplicate send) or a dead
   * letter. The provider idempotency key (the event id) covers the send
   * itself when a reclaim races a send that actually landed.
   *
   * Before claiming, each candidate is revalidated against the owner's
   * current preferences, marketing consent, suspension state, retirement
   * and event validity (see `notificationDeliveryEligibility` and
   * `notificationEventValiditySql`): revoked, retired or stale deliveries
   * are suppressed, an application reminder waiting on a future interview
   * or feedback date defers to that instant, quiet-hours and digest
   * settings defer or hold without
   * consuming an attempt, and the loop moves on to the next candidate so one
   * suppressed delivery never blocks the queue. A preference change that
   * commits after the claim can still race the in-flight send; the claim is
   * the authorization point, as holding the owner lock across a network call
   * would block preference writes on transport latency.
   *
   * Failures retry with exponential backoff (at most five attempts, or
   * `maxAttempts` when lower), then the delivery is dead-lettered in the same
   * statement that settles it; `NotificationDeliveryRefused` dead-letters
   * immediately. Rows already at the attempt cap, including a `sending` row
   * whose lease lapsed, are dead-lettered by the sweep instead of being
   * claimed past the cap. Error details are not stored, only a fixed
   * message. `killEmailAndSync` skips email.
   */
  async deliverNext(
    transports: Partial<Record<NotificationChannel, NotificationTransport>>,
    options: { maxAttempts?: number; baseDelayMs?: number; killEmailAndSync?: boolean } = {},
  ): Promise<boolean> {
    const channels = (Object.keys(transports) as NotificationChannel[]).filter(
      (channel) => transports[channel] && !(options.killEmailAndSync && channel === 'email'),
    );
    if (channels.length === 0) return false;
    const maxAttempts = Number.isFinite(options.maxAttempts)
      ? Math.min(5, Math.max(1, Math.floor(options.maxAttempts!)))
      : 5;
    const baseDelayMs =
      Number.isFinite(options.baseDelayMs) && options.baseDelayMs! > 0
        ? options.baseDelayMs!
        : 1000;
    type Candidate = {
      event_id: string;
      channel: NotificationChannel;
      attempts: number;
      owner_id: string;
      kind: NotificationKind;
      template: string;
      locale: NotificationLocale;
      payload: Record<string, string>;
      retired: boolean;
      suspended: boolean;
      valid: boolean;
      deferUntil: Date | string | null;
      preferenceLocale: NotificationLocale | null;
    } & NotificationPreferenceRow;
    // The claim transaction ends before sending, so the database is not held open during a network call.
    const client = await this.database.pool.connect();
    let row: Candidate | undefined;
    let processed = false;
    try {
      await client.query('BEGIN');
      // One sweep for exhausted and stale rows. Dead-letter rows are inserted
      // only for rows this statement settled, so an idle drain never rescans
      // or re-inserts the whole dead-letter history.
      await client.query(
        `WITH exhausted AS (
           UPDATE notification_deliveries
           SET status='dead_letter', claimed_at=NULL, last_error='delivery failed'
           WHERE attempts >= $1
             AND (status='pending'
                  OR (status='sending'
                      AND (claimed_at IS NULL OR claimed_at < now()-interval '2 minutes')))
           RETURNING event_id, channel, attempts
         ), stale AS (
           UPDATE notification_deliveries delivery
           SET status='dead_letter', claimed_at=NULL, last_error='delivery failed'
           FROM notification_events event
           WHERE event.id = delivery.event_id AND delivery.channel='email'
             AND delivery.status='pending' AND delivery.attempts < $1
             AND event.created_at < now() - interval '7 days'
             -- An application reminder deferred to a future interview or
             -- feedback date is waiting on purpose, not stale. COALESCE:
             -- the defer instant is null for every other kind, and
             -- NOT (null > now()) would spare genuinely stale email.
             AND NOT COALESCE(${notificationEventDeferUntilSql('event')} > now(), false)
           RETURNING delivery.event_id, delivery.channel, delivery.attempts
         )
         INSERT INTO notification_dead_letters (event_id, channel, attempts)
         SELECT event_id, channel, attempts FROM exhausted WHERE attempts >= 1
         UNION ALL
         SELECT event_id, channel, attempts FROM stale WHERE attempts >= 1
         ON CONFLICT (event_id, channel) DO NOTHING`,
        [maxAttempts],
      );
      // Bounded so a backlog of suppressed or deferred rows cannot hold one
      // claim transaction open indefinitely; the next drain continues.
      for (let examined = 0; examined < 50 && !row; examined += 1) {
        const selected = await client.query<Candidate>(
          `SELECT d.event_id, d.channel, d.attempts, e.owner_id, e.kind, e.template, e.locale,
                  e.payload, e.retired_at IS NOT NULL AS retired,
                  owner.suspended_at IS NOT NULL AS suspended,
                  preference.interview_reminders_in_app_enabled AS "interviewRemindersInAppEnabled",
                  preference.interview_email_enabled AS "interviewEmailEnabled",
                  preference.job_match_in_app_enabled AS "jobMatchInAppEnabled",
                  preference.job_match_email_enabled AS "jobMatchEmailEnabled",
                  preference.application_in_app_enabled AS "applicationInAppEnabled",
                  preference.application_email_enabled AS "applicationEmailEnabled",
                  preference.recruiter_in_app_enabled AS "recruiterInAppEnabled",
                  preference.recruiter_email_enabled AS "recruiterEmailEnabled",
                  preference.locale AS "preferenceLocale", preference.time_zone AS "timeZone",
                  preference.quiet_hours_enabled AS "quietHoursEnabled",
                  preference.quiet_hours_start AS "quietHoursStart",
                  preference.quiet_hours_end AS "quietHoursEnd",
                  preference.digest_mode AS "digestMode", preference.digest_time AS "digestTime",
                  preference.job_match_threshold_percent AS "jobMatchThresholdPercent",
                  COALESCE((
                    SELECT acceptance.accepted FROM account_acceptances acceptance
                    WHERE acceptance.owner_id = e.owner_id AND acceptance.document = 'marketing'
                    ORDER BY acceptance.sequence DESC LIMIT 1
                  ), false) AS "marketingOptIn",
                  (true ${notificationEventValiditySql('e')}) AS valid,
                  ${notificationEventDeferUntilSql('e')} AS "deferUntil"
           FROM notification_deliveries d
           JOIN notification_events e ON e.id = d.event_id
           JOIN users owner ON owner.id = e.owner_id
           LEFT JOIN notification_preferences preference ON preference.owner_id = e.owner_id
           WHERE (d.status='pending'
                  OR (d.status='sending'
                      AND (d.claimed_at IS NULL OR d.claimed_at < now()-interval '2 minutes')))
             AND d.attempts < $2 AND d.available_at <= now() AND d.channel = ANY($1::text[])
           ORDER BY d.available_at, d.event_id
           FOR UPDATE OF d SKIP LOCKED LIMIT 1`,
          [channels, maxAttempts],
        );
        const candidate = selected.rows[0];
        if (!candidate) break;
        processed = true;
        let eligibility: NotificationDeliveryEligibility;
        const deferUntil = candidate.deferUntil ? new Date(candidate.deferUntil) : null;
        if (
          candidate.valid !== true &&
          !candidate.retired &&
          deferUntil &&
          Number.isFinite(deferUntil.getTime()) &&
          deferUntil.getTime() > Date.now()
        ) {
          // Not stale, just early: a future interview or the candidate's
          // feedback date governs this reminder. Defer without an attempt
          // so the email still arrives when it is actually due.
          eligibility = { action: 'defer', availableAt: deferUntil };
        } else {
          try {
            // Copy that can never render is suppressed now instead of burning
            // every retry attempt on the same permanent failure.
            renderNotification(candidate.locale, candidate.template);
            eligibility = notificationDeliveryEligibility({
              kind: candidate.kind,
              channel: candidate.channel,
              retired: candidate.retired,
              suspended: candidate.suspended,
              eventValid: candidate.valid === true,
              preferences: notificationPreferencesFromRow({
                ...candidate,
                locale: candidate.preferenceLocale,
              }),
              now: new Date(),
            });
          } catch {
            eligibility = { action: 'suppress' };
          }
        }
        if (eligibility.action === 'send') {
          await client.query(
            "UPDATE notification_deliveries SET status='sending', claimed_at=now(), attempts=attempts+1 WHERE event_id=$1 AND channel=$2",
            [candidate.event_id, candidate.channel],
          );
          row = candidate;
        } else if (eligibility.action === 'suppress') {
          await client.query(
            "UPDATE notification_deliveries SET status='dead_letter', claimed_at=NULL, last_error='delivery suppressed' WHERE event_id=$1 AND channel=$2",
            [candidate.event_id, candidate.channel],
          );
          if (candidate.attempts >= 1)
            await client.query(
              'INSERT INTO notification_dead_letters (event_id,channel,attempts) VALUES ($1,$2,$3) ON CONFLICT (event_id,channel) DO NOTHING',
              [candidate.event_id, candidate.channel, candidate.attempts],
            );
        } else {
          await client.query(
            'UPDATE notification_deliveries SET status=$3, claimed_at=NULL, available_at=$4 WHERE event_id=$1 AND channel=$2',
            [
              candidate.event_id,
              candidate.channel,
              eligibility.action === 'hold' ? 'held' : 'pending',
              eligibility.availableAt,
            ],
          );
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
    if (!row) return processed;
    const claimedAttempts = row.attempts + 1;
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
      // Fenced on the claimed attempt: if the lease lapsed and another worker
      // reclaimed (or settled) this delivery, this update matches nothing.
      await this.database.pool.query(
        "UPDATE notification_deliveries SET status='delivered', delivered_at=now(), claimed_at=NULL, last_error=NULL WHERE event_id=$1 AND channel=$2 AND status='sending' AND attempts=$3",
        [row.event_id, row.channel, claimedAttempts],
      );
    } catch (error) {
      const exhausted =
        error instanceof NotificationDeliveryRefused || claimedAttempts >= maxAttempts;
      // Backoff doubles from one minute and is capped at six hours; `baseDelayMs` sets a lower bound.
      const wait = Math.min(60_000 * 2 ** Math.max(0, claimedAttempts - 1), 6 * 60 * 60_000);
      const delayMs = Math.min(6 * 60 * 60_000, Math.max(baseDelayMs, wait));
      // Settlement and its dead-letter record commit together, and only for
      // the worker that still owns the claim.
      await this.database.pool.query(
        `WITH settled AS (
           UPDATE notification_deliveries
           SET status=$3, claimed_at=NULL,
               available_at=now()+($4::int * interval '1 millisecond'),
               last_error='delivery failed'
           WHERE event_id=$1 AND channel=$2 AND status='sending' AND attempts=$5
           RETURNING event_id, channel
         )
         INSERT INTO notification_dead_letters (event_id, channel, attempts)
         SELECT event_id, channel, $5 FROM settled WHERE $6::boolean
         ON CONFLICT (event_id, channel) DO NOTHING`,
        [
          row.event_id,
          row.channel,
          exhausted ? 'dead_letter' : 'pending',
          Math.round(delayMs),
          claimedAttempts,
          exhausted,
        ],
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
    const bounded = Number.isFinite(limit) ? Math.min(1000, Math.max(0, Math.floor(limit))) : 0;
    let claimed = 0;
    while (claimed < bounded && (await this.deliverNext(transports, options))) claimed += 1;
    return claimed;
  }
}

/**
 * Email transport over the existing Resend provider. The recipient is the
 * owner's verified account email, looked up at send time so an address change
 * is honoured and an unverified or missing address refuses permanently.
 * Suspension, retirement, event validity and the owner's current email
 * switch are rechecked in the same lookup. The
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
    // Rechecked at send time, narrowing the window between claim and provider
    // call: a suspended account (security notices excepted), a retired or
    // no-longer-valid event (lead moved on, posting saved or hidden) or an
    // email switch turned off since enqueue refuses permanently instead of
    // sending. Quiet hours and digest mode are not rechecked
    // here; the claim already deferred or held, and refusing would
    // dead-letter a delivery that should merely wait.
    const result = await this.database.pool.query<
      {
        email: string;
        retired: boolean | null;
        suspended: boolean;
        valid: boolean | null;
      } & NotificationPreferenceRow
    >(
      `SELECT users.email, stored.retired_at IS NOT NULL AS retired,
              users.suspended_at IS NOT NULL AS suspended,
              (true ${notificationEventValiditySql('stored')}) AS valid,
              ${notificationPreferenceColumns},
              COALESCE((
                SELECT acceptance.accepted FROM account_acceptances acceptance
                WHERE acceptance.owner_id = users.id AND acceptance.document = 'marketing'
                ORDER BY acceptance.sequence DESC LIMIT 1
              ), false) AS "marketingOptIn"
       FROM users
       LEFT JOIN notification_preferences preference ON preference.owner_id = users.id
       LEFT JOIN notification_events stored ON stored.id = $2 AND stored.owner_id = $1
       WHERE users.id = $1 AND users.email IS NOT NULL AND users.email_verified_at IS NOT NULL`,
      [event.ownerId, event.id],
    );
    const row = result.rows[0];
    if (!row?.email || row.retired === null) throw new NotificationDeliveryRefused();
    const eligibility = notificationDeliveryEligibility({
      kind: event.kind,
      channel: 'email',
      retired: row.retired,
      suspended: row.suspended,
      eventValid: row.valid === true,
      preferences: notificationPreferencesFromRow(row),
      now: new Date(),
      applySchedule: false,
    });
    if (eligibility.action !== 'send') throw new NotificationDeliveryRefused();
    await this.provider.sendNotice({
      email: row.email,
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

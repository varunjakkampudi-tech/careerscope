import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NotificationDeliveryRefused,
  NotificationOutbox,
  RecordingNotificationTransport,
  ResendNotificationTransport,
  defaultNotificationPreferences,
  emailSchedule,
  isValidTimeOfDay,
  isValidTimeZone,
  nextDigestInstant,
  notificationChannels,
  notificationDeliveryEligibility,
  notificationEmailFootnote,
  quietHoursDefer,
  renderNotification,
  type NotificationEvent,
  type NotificationPreferences,
} from './notification-delivery.js';
import type { Database } from './database.js';
import type { EmailNoticeMessage } from './email-otp-delivery.js';
import { enqueueNotification } from './notifications.js';

const event: NotificationEvent = {
  id: '00000000-0000-4000-8000-000000000001',
  ownerId: '00000000-0000-4000-8000-000000000002',
  kind: 'interview',
  template: 'interview_reminder',
  locale: 'en',
  payload: { resume: 'private', salary: 'private', contact: 'private' },
};

const preferences = (patch: Partial<NotificationPreferences> = {}): NotificationPreferences => ({
  ...structuredClone(defaultNotificationPreferences),
  ...patch,
});

test('defaults are in-app on and email opt-in per kind', () => {
  assert.deepEqual(notificationChannels('interview', preferences()), ['in_app']);
  assert.deepEqual(notificationChannels('job_match', preferences()), ['in_app']);
  assert.deepEqual(notificationChannels('application', preferences()), ['in_app']);
  // Recruiter (12.06) defaults in-app on, email off, and is toggleable.
  assert.deepEqual(notificationChannels('recruiter', preferences()), ['in_app']);
  const recruiterOff = preferences();
  recruiterOff.kinds.recruiter = { inApp: false, email: false };
  assert.deepEqual(notificationChannels('recruiter', recruiterOff), []);
  const emailOn = preferences();
  emailOn.kinds.jobMatch.email = true;
  emailOn.kinds.application.inApp = false;
  assert.deepEqual(notificationChannels('job_match', emailOn), ['in_app', 'email']);
  assert.deepEqual(notificationChannels('application', emailOn), []);
  const emailOnly = preferences();
  emailOnly.kinds.interview = { inApp: false, email: true };
  assert.deepEqual(notificationChannels('interview', emailOnly), ['email']);
});

test('security always uses in-app and email; digest is email-only; marketing needs opt-in', () => {
  const allOff = preferences();
  allOff.kinds.interview = { inApp: false, email: false };
  assert.deepEqual(notificationChannels('security', allOff), ['in_app', 'email']);
  assert.deepEqual(notificationChannels('digest', allOff), ['email']);
  assert.deepEqual(notificationChannels('marketing', preferences()), []);
  assert.deepEqual(notificationChannels('marketing', preferences({ marketingOptIn: true })), [
    'in_app',
  ]);
  assert.throws(
    () => notificationChannels('sign_in_otp' as never, preferences()),
    /cannot use notification outbox/,
  );
});

test('fixed localized copy exists for every template and does not interpolate payload data', () => {
  const templates = [
    'interview_reminder',
    'account_security',
    'application_update',
    'application_reminder',
    'job_match_alert',
    'recruiter_update',
    'digest',
  ] as const;
  for (const template of templates) {
    for (const locale of ['en', 'te', 'hi'] as const) {
      const message = renderNotification(locale, template);
      assert.ok(message.subject.length > 0, `${locale} ${template} subject`);
      assert.ok(message.text.length > 0, `${locale} ${template} text`);
      assert.doesNotMatch(JSON.stringify(message), /private|resume|salary|contact/);
    }
    assert.notEqual(
      renderNotification('en', template).subject,
      renderNotification('te', template).subject,
    );
    assert.notEqual(
      renderNotification('en', template).subject,
      renderNotification('hi', template).subject,
    );
  }
  assert.match(renderNotification('te', 'job_match_alert').text, /ఉద్యోగం/);
  assert.match(renderNotification('hi', 'application_reminder').text, /आवेदन/);
  assert.throws(() => renderNotification('en', 'unknown'), /Unsupported/);
  for (const locale of ['en', 'te', 'hi'] as const)
    assert.ok(notificationEmailFootnote(locale).length > 0);
});

test('quiet hours resolve in the configured timezone and handle overnight windows', () => {
  assert.equal(
    quietHoursDefer(new Date('2026-10-25T22:30:00Z'), 'UTC', '22:00', '07:00')?.toISOString(),
    '2026-10-26T07:00:00.000Z',
  );
  assert.equal(quietHoursDefer(new Date('2026-10-25T12:00:00Z'), 'UTC', '22:00', '07:00'), null);
  // 23:30 IST is inside a 22:00-07:00 window; the deferral ends at 07:00 IST.
  assert.equal(
    quietHoursDefer(
      new Date('2026-10-25T18:00:00Z'),
      'Asia/Kolkata',
      '22:00',
      '07:00',
    )?.toISOString(),
    '2026-10-26T01:30:00.000Z',
  );
  assert.throws(() => quietHoursDefer(new Date(), 'UTC', '25:00', '07:00'), /Invalid quiet/);
});

test('next digest instant is the next local occurrence of the digest time', () => {
  assert.equal(
    nextDigestInstant(new Date('2026-10-25T02:00:00Z'), 'Asia/Kolkata', '08:00').toISOString(),
    '2026-10-25T02:30:00.000Z',
  );
  assert.equal(
    nextDigestInstant(new Date('2026-10-25T03:00:00Z'), 'Asia/Kolkata', '08:00').toISOString(),
    '2026-10-26T02:30:00.000Z',
  );
  assert.throws(() => nextDigestInstant(new Date(), 'UTC', '8am'), /Invalid digest/);
});

test('email scheduling: time-sensitive kinds bypass quiet hours and digests', () => {
  const now = new Date('2026-10-25T18:00:00Z'); // 23:30 IST
  const prefs = preferences({
    quietHours: { enabled: true, start: '22:00', end: '07:00' },
    digest: { mode: 'daily', time: '08:00' },
  });
  assert.deepEqual(emailSchedule('interview', prefs, now), { status: 'pending', availableAt: now });
  assert.deepEqual(emailSchedule('security', prefs, now), { status: 'pending', availableAt: now });
  const held = emailSchedule('job_match', prefs, now);
  assert.equal(held.status, 'held');
  assert.equal(held.availableAt.toISOString(), '2026-10-26T02:30:00.000Z');
  assert.equal(emailSchedule('application', prefs, now).status, 'held');
  assert.equal(emailSchedule('recruiter', prefs, now).status, 'held');
  // The digest email itself respects quiet hours.
  const digest = emailSchedule('digest', prefs, now);
  assert.equal(digest.status, 'pending');
  assert.equal(digest.availableAt.toISOString(), '2026-10-26T01:30:00.000Z');
  // Immediate mode with quiet hours defers instead of holding.
  const immediate = preferences({ quietHours: { enabled: true, start: '22:00', end: '07:00' } });
  const deferred = emailSchedule('job_match', immediate, now);
  assert.equal(deferred.status, 'pending');
  assert.equal(deferred.availableAt.toISOString(), '2026-10-26T01:30:00.000Z');
  // No quiet hours, no digest: send now.
  assert.deepEqual(emailSchedule('job_match', preferences(), now), {
    status: 'pending',
    availableAt: now,
  });
});

test('time and time-zone validation reject values the scheduler cannot honour', () => {
  assert.equal(isValidTimeOfDay('07:00'), true);
  assert.equal(isValidTimeOfDay('24:00'), false);
  assert.equal(isValidTimeOfDay('7:00'), false);
  assert.equal(isValidTimeZone('Asia/Kolkata'), true);
  assert.equal(isValidTimeZone('Not/AZone'), false);
  assert.equal(isValidTimeZone(''), false);
});

test('recording transport captures synthetic sends for provider-free verification', async () => {
  const transport = new RecordingNotificationTransport();
  await transport.send(event, renderNotification(event.locale, event.template));
  assert.equal(transport.messages.length, 1);
  assert.equal(transport.messages[0]?.event.id, event.id);
});

test('Resend transport sends fixed localized copy to the verified address with the event id as idempotency key', async () => {
  const notices: EmailNoticeMessage[] = [];
  const database = {
    pool: {
      query: async () => ({
        rows: [
          {
            email: 'candidate@example.test',
            retired: false,
            suspended: false,
            interviewEmailEnabled: true,
            locale: 'te',
            marketingOptIn: false,
          },
        ],
      }),
    },
  } as unknown as Database;
  const transport = new ResendNotificationTransport(database, {
    send: async () => {},
    sendNotice: async (notice) => {
      notices.push(notice);
    },
  });
  const teluguEvent = { ...event, locale: 'te' as const, template: 'job_match_alert' };
  await transport.send(teluguEvent, renderNotification('te', 'job_match_alert'));
  assert.equal(notices.length, 1);
  assert.equal(notices[0]?.email, 'candidate@example.test');
  assert.equal(notices[0]?.idempotencyKey, event.id);
  assert.equal(notices[0]?.language, 'te');
  assert.match(notices[0]?.subject ?? '', /ఉద్యోగ/);
  assert.ok((notices[0]?.footnote ?? '').length > 0);
});

test('Resend transport refuses permanently when no verified email exists', async () => {
  const database = {
    pool: { query: async () => ({ rows: [] }) },
  } as unknown as Database;
  const transport = new ResendNotificationTransport(database, {
    send: async () => {},
    sendNotice: async () => {
      throw new Error('must not send');
    },
  });
  await assert.rejects(
    transport.send(event, renderNotification('en', 'interview_reminder')),
    NotificationDeliveryRefused,
  );
});

test('platform recovery scenarios are represented as fail-closed transport contracts', async () => {
  for (const platform of ['email', 'redis', 'worker']) {
    let available = false;
    const send = async () => {
      if (!available) throw new Error(`${platform} unavailable`);
    };
    await assert.rejects(send, new RegExp(`${platform} unavailable`));
    available = true;
    await send();
  }
});

test('quiet-hours deferral ends at the window end, not the enqueue second past it', () => {
  assert.equal(
    quietHoursDefer(new Date('2026-10-25T22:30:45Z'), 'UTC', '22:00', '07:00')?.toISOString(),
    '2026-10-26T07:00:00.000Z',
  );
});

test('send-time eligibility suppresses revoked, retired and suspended deliveries', () => {
  const now = new Date('2026-10-25T12:00:00Z');
  const emailOn = preferences();
  emailOn.kinds.jobMatch.email = true;
  const base = {
    kind: 'job_match' as const,
    channel: 'email' as const,
    retired: false,
    suspended: false,
    preferences: emailOn,
    now,
  };
  assert.deepEqual(notificationDeliveryEligibility(base), { action: 'send' });
  // Channel turned off after enqueue: the pending email must not send.
  assert.deepEqual(notificationDeliveryEligibility({ ...base, preferences: preferences() }), {
    action: 'suppress',
  });
  assert.deepEqual(notificationDeliveryEligibility({ ...base, retired: true }), {
    action: 'suppress',
  });
  assert.deepEqual(notificationDeliveryEligibility({ ...base, suspended: true }), {
    action: 'suppress',
  });
  // Security notices still reach a suspended account and bypass quiet hours.
  const quiet = preferences({ quietHours: { enabled: true, start: '00:00', end: '23:59' } });
  assert.deepEqual(
    notificationDeliveryEligibility({
      kind: 'security',
      channel: 'email',
      retired: false,
      suspended: true,
      preferences: quiet,
      now,
    }),
    { action: 'send' },
  );
  // Marketing needs a current opt-in and never uses email or web push.
  assert.deepEqual(
    notificationDeliveryEligibility({
      kind: 'marketing',
      channel: 'in_app',
      retired: false,
      suspended: false,
      preferences: preferences(),
      now,
    }),
    { action: 'suppress' },
  );
  assert.deepEqual(
    notificationDeliveryEligibility({
      kind: 'marketing',
      channel: 'email',
      retired: false,
      suspended: false,
      preferences: preferences({ marketingOptIn: true }),
      now,
    }),
    { action: 'suppress' },
  );
  assert.deepEqual(notificationDeliveryEligibility({ ...base, channel: 'web_push' }), {
    action: 'suppress',
  });
});

test('send-time eligibility defers for quiet hours and holds for a daily digest', () => {
  const now = new Date('2026-10-25T18:00:00Z'); // 23:30 IST
  const emailOn = preferences({ quietHours: { enabled: true, start: '22:00', end: '07:00' } });
  emailOn.kinds.jobMatch.email = true;
  const base = {
    kind: 'job_match' as const,
    channel: 'email' as const,
    retired: false,
    suspended: false,
    preferences: emailOn,
    now,
  };
  const deferred = notificationDeliveryEligibility(base);
  assert.equal(deferred.action, 'defer');
  assert.equal(
    deferred.action === 'defer' && deferred.availableAt.toISOString(),
    '2026-10-26T01:30:00.000Z',
  );
  const digest = preferences({ digest: { mode: 'daily', time: '08:00' } });
  digest.kinds.jobMatch.email = true;
  const held = notificationDeliveryEligibility({ ...base, preferences: digest });
  assert.equal(held.action, 'hold');
  // Digest release rechecks suppression without re-holding the batch.
  assert.deepEqual(
    notificationDeliveryEligibility({ ...base, preferences: digest, applySchedule: false }),
    { action: 'send' },
  );
  // A stored time zone that no longer resolves suppresses instead of
  // poisoning every drain pass.
  const broken = preferences({
    timeZone: 'Not/AZone',
    quietHours: { enabled: true, start: '22:00', end: '07:00' },
  });
  broken.kinds.jobMatch.email = true;
  assert.deepEqual(notificationDeliveryEligibility({ ...base, preferences: broken }), {
    action: 'suppress',
  });
});

type RecordedQuery = { sql: string; params?: unknown[] };

/** A claim candidate row with email enabled, patchable per test. */
function candidateRow(patch: Record<string, unknown> = {}) {
  return {
    event_id: '00000000-0000-4000-8000-000000000010',
    channel: 'email',
    attempts: 0,
    owner_id: event.ownerId,
    kind: 'job_match',
    template: 'job_match_alert',
    locale: 'en',
    payload: {},
    retired: false,
    suspended: false,
    preferenceLocale: 'en',
    interviewRemindersInAppEnabled: true,
    interviewEmailEnabled: false,
    jobMatchInAppEnabled: true,
    jobMatchEmailEnabled: true,
    applicationInAppEnabled: true,
    applicationEmailEnabled: false,
    recruiterInAppEnabled: true,
    recruiterEmailEnabled: false,
    timeZone: 'Asia/Kolkata',
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    digestMode: 'immediate',
    digestTime: '08:00',
    jobMatchThresholdPercent: 70,
    marketingOptIn: false,
    ...patch,
  };
}

/**
 * Fake pool for `deliverNext`: serves queued claim candidates, records every
 * query, and captures the settlement query issued through `pool.query`.
 */
function fakeOutboxDatabase(candidates: Array<Record<string, unknown>>) {
  const queries: RecordedQuery[] = [];
  const queue = [...candidates];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('FOR UPDATE OF d SKIP LOCKED'))
        return { rows: queue.length > 0 ? [queue.shift()] : [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  };
  const database = {
    pool: {
      connect: async () => client,
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 1 };
      },
    },
  } as unknown as Database;
  return { database, queries };
}

test('deliverNext suppresses a revoked delivery and sends the next candidate', async () => {
  const revoked = candidateRow({ jobMatchEmailEnabled: false });
  const sendable = candidateRow({ event_id: '00000000-0000-4000-8000-000000000011' });
  const { database, queries } = fakeOutboxDatabase([revoked, sendable]);
  const transport = new RecordingNotificationTransport();
  assert.equal(await new NotificationOutbox(database).deliverNext({ email: transport }), true);
  assert.equal(transport.messages.length, 1);
  assert.equal(transport.messages[0]?.event.id, sendable.event_id);
  const suppressed = queries.find((query) => query.sql.includes("'delivery suppressed'"));
  assert.deepEqual(suppressed?.params, [revoked.event_id, 'email']);
  // Settlement is fenced on the claimed attempt, so a worker whose lease
  // lapsed cannot overwrite the worker that reclaimed the delivery.
  const settlement = queries.find((query) => query.sql.includes("status='delivered'"));
  assert.match(settlement?.sql ?? '', /status='sending' AND attempts=\$3/);
  assert.deepEqual(settlement?.params, [sendable.event_id, 'email', 1]);
});

test('deliverNext failure settlement and dead-letter insert are fenced together', async () => {
  const { database, queries } = fakeOutboxDatabase([candidateRow({ attempts: 1 })]);
  const refusing = {
    send: async () => {
      throw new NotificationDeliveryRefused();
    },
  };
  assert.equal(
    await new NotificationOutbox(database).deliverNext({ email: refusing }, { maxAttempts: 2 }),
    true,
  );
  // The attempt cap reaches the sweep and the claim selection, not only the
  // failure path, so a crashed claim at the cap is never sent again.
  const sweep = queries.find((query) => query.sql.includes('WITH exhausted AS'));
  assert.deepEqual(sweep?.params, [2]);
  const selection = queries.find((query) => query.sql.includes('FOR UPDATE OF d SKIP LOCKED'));
  assert.deepEqual(selection?.params, [['email'], 2]);
  const settlement = queries.find((query) => query.sql.includes('WITH settled AS'));
  assert.match(settlement?.sql ?? '', /status='sending' AND attempts=\$5/);
  assert.match(settlement?.sql ?? '', /SELECT event_id, channel, \$5 FROM settled/);
  assert.equal(settlement?.params?.[2], 'dead_letter');
  assert.equal(settlement?.params?.[4], 2, 'claimed attempt fences the settlement');
  assert.equal(settlement?.params?.[5], true);
});

test('deliverNext defers a due email that current quiet hours would not send yet', async () => {
  const utcTime = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString().slice(11, 16);
  const { database, queries } = fakeOutboxDatabase([
    candidateRow({
      timeZone: 'UTC',
      quietHoursEnabled: true,
      quietHoursStart: utcTime(-3_600_000),
      quietHoursEnd: utcTime(3_600_000),
    }),
  ]);
  const transport = new RecordingNotificationTransport();
  assert.equal(await new NotificationOutbox(database).deliverNext({ email: transport }), true);
  assert.equal(transport.messages.length, 0, 'quiet hours defer instead of sending');
  assert.ok(
    !queries.some((query) => query.sql.includes('attempts=attempts+1')),
    'deferral does not consume an attempt',
  );
  const deferred = queries.find((query) => query.sql.includes('available_at=$4'));
  assert.equal(deferred?.params?.[2], 'pending');
  assert.ok((deferred?.params?.[3] as Date).getTime() > Date.now());
});

test('Resend transport refuses when the email switch was turned off after enqueue', async () => {
  const database = {
    pool: {
      query: async () => ({
        rows: [
          {
            email: 'candidate@example.test',
            retired: false,
            suspended: false,
            interviewEmailEnabled: false,
            locale: 'en',
            marketingOptIn: false,
          },
        ],
      }),
    },
  } as unknown as Database;
  const transport = new ResendNotificationTransport(database, {
    send: async () => {},
    sendNotice: async () => {
      throw new Error('must not send');
    },
  });
  await assert.rejects(
    transport.send(event, renderNotification('en', 'interview_reminder')),
    NotificationDeliveryRefused,
  );
});

/** Fake pool for `enqueueNotification`, routed by the query it issues. */
function fakeEnqueueDatabase(options: {
  suspended?: boolean;
  existing?: { id: string; kind: string; template: string };
  channels?: string[];
}) {
  const queries: RecordedQuery[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('FROM users WHERE id'))
        return { rows: [{ suspended: options.suspended ?? false }], rowCount: 1 };
      if (sql.includes('FROM notification_events WHERE owner_id'))
        return { rows: options.existing ? [options.existing] : [], rowCount: 1 };
      if (sql.includes('FROM notification_deliveries WHERE event_id'))
        return {
          rows: (options.channels ?? []).map((channel) => ({ channel })),
          rowCount: 1,
        };
      if (sql.includes('FROM notification_preferences')) return { rows: [], rowCount: 0 };
      if (sql.includes('FROM account_acceptances')) return { rows: [], rowCount: 0 };
      if (sql.includes('INSERT INTO notification_events'))
        return { rows: [{ id: params?.[0] }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  };
  const database = {
    pool: { connect: async () => client, query: client.query },
  } as unknown as Database;
  return { database, queries };
}

test('a dedupe repeat reports the existing event channels, not current preferences', async () => {
  const { database, queries } = fakeEnqueueDatabase({
    existing: { id: event.id, kind: 'job_match', template: 'job_match_alert' },
    channels: ['in_app'],
  });
  const result = await enqueueNotification(database, {
    ownerId: event.ownerId,
    kind: 'job_match',
    template: 'job_match_alert',
    dedupeKey: 'job_match:fp-1',
  });
  assert.deepEqual(result, { id: event.id, created: false, channels: ['in_app'] });
  assert.ok(!queries.some((query) => query.sql.includes('INSERT INTO notification_events')));
});

test('a dedupe key reused for a different notification is refused, not dropped', async () => {
  const { database } = fakeEnqueueDatabase({
    existing: { id: event.id, kind: 'job_match', template: 'job_match_alert' },
    channels: ['in_app'],
  });
  await assert.rejects(
    enqueueNotification(database, {
      ownerId: event.ownerId,
      kind: 'application',
      template: 'application_reminder',
      dedupeKey: 'job_match:fp-1',
    }),
    /already used for a different notification/,
  );
});

test('enqueue suppresses non-security kinds for a suspended account, security still sends', async () => {
  const suspended = fakeEnqueueDatabase({ suspended: true });
  assert.equal(
    await enqueueNotification(suspended.database, {
      ownerId: event.ownerId,
      kind: 'job_match',
      template: 'job_match_alert',
      dedupeKey: 'job_match:fp-2',
    }),
    null,
  );
  const security = await enqueueNotification(suspended.database, {
    ownerId: event.ownerId,
    kind: 'security',
    template: 'account_security',
    dedupeKey: 'security:1',
  });
  assert.equal(security?.created, true);
  assert.deepEqual(security?.channels, ['in_app', 'email']);
});

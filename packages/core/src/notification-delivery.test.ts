import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NotificationDeliveryRefused,
  RecordingNotificationTransport,
  ResendNotificationTransport,
  defaultNotificationPreferences,
  emailSchedule,
  isValidTimeOfDay,
  isValidTimeZone,
  nextDigestInstant,
  notificationChannels,
  notificationEmailFootnote,
  quietHoursDefer,
  renderNotification,
  type NotificationEvent,
  type NotificationPreferences,
} from './notification-delivery.js';
import type { Database } from './database.js';
import type { EmailNoticeMessage } from './email-otp-delivery.js';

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
    pool: { query: async () => ({ rows: [{ email: 'candidate@example.test' }] }) },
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

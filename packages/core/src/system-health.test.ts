import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFeatureFlagRegistry, buildSystemHealth } from './system-health.js';

const flags = {
  registrationFlagEnabled: false,
  registrationEffective: false,
  recruiterPortalEnabled: false,
  referralsEnabled: false,
  emailOtpEnabled: true,
  legalAcceptanceConfigured: false,
  providerFlags: [
    { source: 'greenhouse', permitted: false },
    { source: 'lever', permitted: true },
  ],
};

test('flag registry lists existing flags read-only with current values (16.15)', () => {
  const registry = buildFeatureFlagRegistry(flags);
  const byKey = new Map(registry.map((flag) => [flag.key, flag]));
  assert.equal(byKey.get('REGISTRATION_ENABLED')?.enabled, false);
  assert.equal(byKey.get('registration.effective')?.enabled, false);
  assert.equal(byKey.get('RECRUITER_PORTAL_ENABLED')?.enabled, false);
  assert.equal(byKey.get('REFERRALS_ENABLED')?.enabled, false);
  assert.equal(byKey.get('EMAIL_OTP_ENABLED')?.enabled, true);
  assert.equal(byKey.get('provider.lever.permittedForCandidateDiscovery')?.enabled, true);
  assert.equal(
    byKey.get('provider.greenhouse.permittedForCandidateDiscovery')?.source,
    'provider-policy',
  );
  // No runtime toggling is claimed: every entry is immutable here.
  assert.ok(registry.every((flag) => flag.mutable === false));
  const unknown = buildFeatureFlagRegistry({ ...flags, registrationFlagEnabled: null });
  assert.equal(unknown.find((flag) => flag.key === 'REGISTRATION_ENABLED')?.enabled, null);
});

test('system health summarises aggregate counts, unknowns stay null (16.14)', () => {
  const health = buildSystemHealth(
    {
      outboxUnpublished: 3,
      oldestUnpublishedOutboxAgeSeconds: 42,
      executionsByStatus: { running: 1 },
      searchRunsByStatus: { queued: 2, completed: 5 },
      notificationDeliveriesByStatus: { pending: 4, delivered: 9 },
      notificationDeliveriesByChannel: { in_app: 10, email: 3 },
      notificationDeadLetters: 0,
    },
    flags,
  );
  assert.equal(health.state, 'ok');
  assert.equal(health.queue.outboxUnpublished, 3);
  assert.equal(health.queue.externalQueueDepth, null);
  assert.equal(health.queue.workerLiveness, null);
  assert.equal(health.notifications.alerting, null);
  assert.equal(health.notifications.deadLetters, 0);
  assert.ok(health.featureFlags.length >= 8);
  assert.ok(health.unknowns.length >= 3);
});

test('dead letters need attention; unmeasured counts are partial-unknown', () => {
  const attention = buildSystemHealth(
    {
      outboxUnpublished: 0,
      oldestUnpublishedOutboxAgeSeconds: null,
      executionsByStatus: {},
      searchRunsByStatus: {},
      notificationDeliveriesByStatus: { dead_letter: 1 },
      notificationDeliveriesByChannel: {},
      notificationDeadLetters: 1,
    },
    flags,
  );
  assert.equal(attention.state, 'attention');
  const partial = buildSystemHealth(
    {
      outboxUnpublished: null,
      oldestUnpublishedOutboxAgeSeconds: null,
      executionsByStatus: null,
      searchRunsByStatus: null,
      notificationDeliveriesByStatus: null,
      notificationDeliveriesByChannel: null,
      notificationDeadLetters: null,
    },
    flags,
  );
  assert.equal(partial.state, 'partial-unknown');
  assert.equal(partial.queue.outboxUnpublished, null);
  assert.equal(partial.notifications.deadLetters, null);
});

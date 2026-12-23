import assert from 'node:assert/strict';
import test from 'node:test';
import { buildConsentRegistry, consentIds } from './consent-registry.js';

const at = new Date('2026-12-20T10:00:00.000Z');
const channels = (on: boolean) => ({
  interview: { inApp: on, email: false },
  jobMatch: { inApp: false, email: false },
  application: { inApp: false, email: false },
  recruiter: { inApp: false, email: false },
});

test('absent records are not_recorded, never inferred from defaults', () => {
  const registry = buildConsentRegistry({
    marketing: null,
    recruiter: null,
    scheduledDiscovery: null,
    notifications: null,
  });
  assert.deepEqual(
    registry.consents.map((entry) => entry.id),
    [...consentIds],
  );
  assert.deepEqual(
    registry.consents.map((entry) => entry.state),
    ['not_recorded', 'not_recorded', 'not_recorded', 'not_recorded', 'not_available'],
  );
  for (const entry of registry.consents) {
    assert.equal(entry.recordedAt, null);
    assert.equal(entry.channels, null);
    if (entry.revoke) assert.equal(entry.revoke.available, false);
  }
  assert.equal(registry.consents[4]!.revoke, null);
  assert.deepEqual(registry.deletion, {
    method: 'POST',
    path: '/api/account/privacy-requests',
    body: { type: 'erasure' },
    available: true,
  });
});

test('stored states and revoke endpoints reflect the records exactly', () => {
  const registry = buildConsentRegistry({
    marketing: { accepted: true, version: 'marketing-v1', recordedAt: at },
    recruiter: { discoverable: true, withdrawnAt: null, updatedAt: at },
    scheduledDiscovery: { enabled: true },
    notifications: { channels: channels(true), updatedAt: at },
  });
  assert.deepEqual(
    registry.consents.map((entry) => entry.state),
    ['granted', 'granted', 'granted', 'granted', 'not_available'],
  );
  assert.equal(registry.consents[0]!.version, 'marketing-v1');
  assert.equal(registry.consents[0]!.recordedAt, at.toISOString());
  assert.deepEqual(registry.consents[0]!.revoke, {
    method: 'POST',
    path: '/api/account/marketing-consent',
    body: { optIn: false },
    available: true,
  });
  assert.deepEqual(registry.consents[1]!.revoke, {
    method: 'PUT',
    path: '/api/account/recruiter-consent',
    body: { discoverable: false },
    available: true,
  });
  assert.deepEqual(registry.consents[2]!.revoke, {
    method: 'PUT',
    path: '/api/profile/scheduled-discovery',
    body: { enabled: false },
    available: true,
  });
  // The scheduled-discovery column has no timestamp, so none is claimed.
  assert.equal(registry.consents[2]!.recordedAt, null);
  assert.deepEqual(registry.consents[3]!.channels, channels(true));
  assert.equal(registry.consents[3]!.revoke?.available, true);
  assert.deepEqual(registry.consents[3]!.revoke?.body, {
    kinds: {
      interview: { inApp: false, email: false },
      jobMatch: { inApp: false, email: false },
      application: { inApp: false, email: false },
      recruiter: { inApp: false, email: false },
    },
  });
});

test('withdrawn and switched-off records are not_granted with revocation unavailable', () => {
  const registry = buildConsentRegistry({
    marketing: { accepted: false, version: 'marketing-v1', recordedAt: at },
    recruiter: { discoverable: false, withdrawnAt: at, updatedAt: at },
    scheduledDiscovery: { enabled: false },
    notifications: { channels: channels(false), updatedAt: at },
  });
  assert.deepEqual(
    registry.consents.map((entry) => entry.state),
    ['not_granted', 'not_granted', 'not_granted', 'not_granted', 'not_available'],
  );
  for (const entry of registry.consents.slice(0, 4))
    assert.equal(entry.revoke?.available, false, entry.id);
});

test('recruiter revocation stays available regardless of the portal flag', () => {
  // The registry takes no flag input: withdrawal of already-granted consent
  // must never depend on the recruiter portal being enabled.
  const registry = buildConsentRegistry({
    marketing: null,
    recruiter: { discoverable: true, withdrawnAt: null, updatedAt: at },
    scheduledDiscovery: null,
    notifications: null,
  });
  const recruiter = registry.consents[1]!;
  assert.equal(recruiter.state, 'granted');
  assert.equal(recruiter.revoke?.available, true);
  assert.equal(recruiter.revoke?.path, '/api/account/recruiter-consent');
});

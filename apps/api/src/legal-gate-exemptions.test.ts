import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Legal re-acceptance gate (2.11): an account that owes acceptance of
 * changed terms/privacy versions is refused ordinary mutations, but
 * exercising a privacy right or reducing exposure is never conditioned on
 * accepting — filing a privacy (DSAR) request, withdrawing a consent,
 * revoking other sessions and removing the recovery address stay open.
 * Granting a consent stays behind the gate.
 */

const origin = 'https://careerscope.test';
const token = 'a'.repeat(64);
const cookie = `careerscope_v2_session=${token}`;
const csrf = createHash('sha256').update(`csrf:${token}`).digest('hex');
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const headers = { origin, cookie, 'x-csrf-token': csrf };

function fakeDatabase() {
  const query = async (sql: string, params: unknown[] = []) => {
    // Session resolution in the onRequest hook.
    if (sql.includes('sessions.token_hash'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    // Legal status: the account accepted only the superseded versions.
    if (sql.includes("document IN ('terms', 'privacy_notice')"))
      return {
        rows: [
          { document: 'terms', version: 'terms-1', accepted: true },
          { document: 'privacy_notice', version: 'privacy-1', accepted: true },
        ],
        rowCount: 2,
      };
    if (sql.includes("document = 'marketing'"))
      return { rows: [{ version: 'marketing-1', accepted: true }], rowCount: 1 };
    if (sql.includes('SELECT role FROM users'))
      return { rows: [{ role: 'candidate' }], rowCount: 1 };
    if (sql.includes('INSERT INTO privacy_requests'))
      return {
        rows: [
          {
            id: params[0],
            type: params[2],
            status: 'received',
            dueAt: params[4],
            createdAt: new Date(),
          },
        ],
        rowCount: 1,
      };
    // revokeOtherSessions: the current session verifies under the user lock.
    if (sql.includes('SELECT id FROM sessions WHERE owner_id'))
      return { rows: [{ id: sessionId }], rowCount: 1 };
    if (sql.includes('SELECT email FROM users'))
      return { rows: [{ email: 'owner@example.test' }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  };
  const database = {
    pool: { query, connect: async () => ({ query, release: () => undefined }) },
  } as unknown as Database;
  return database;
}

async function harness() {
  return createApp(fakeDatabase(), origin, async () => true, {
    testAccess: { mode: 'disabled' },
    emailOtp: {
      secret: Buffer.alloc(32, 7),
      provider: { send: async () => undefined },
    },
    registrationPolicy: {
      termsVersion: 'terms-2',
      termsUrl: 'https://careerscope.test/terms',
      privacyVersion: 'privacy-2',
      privacyUrl: 'https://careerscope.test/privacy',
      marketingVersion: 'marketing-1',
    },
  });
}

test('privacy rights and consent withdrawal stay open while terms acceptance is owed', async () => {
  const app = await harness();
  try {
    // Filing an erasure request is a data-subject right, not a feature.
    const erasure = await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'erasure' },
    });
    assert.equal(erasure.statusCode, 201, erasure.body);

    // Withdrawing marketing consent.
    const marketingOff = await app.inject({
      method: 'POST',
      url: '/api/account/marketing-consent',
      headers,
      payload: { optIn: false },
    });
    assert.equal(marketingOff.statusCode, 200, marketingOff.body);
    assert.deepEqual(marketingOff.json(), { optedIn: false });

    // Withdrawing recruiter discoverability (portal flag off as well).
    const recruiterOff = await app.inject({
      method: 'PUT',
      url: '/api/account/recruiter-consent',
      headers,
      payload: { discoverable: false },
    });
    assert.equal(recruiterOff.statusCode, 200, recruiterOff.body);

    // Revoking other sessions and removing the recovery address.
    const revoke = await app.inject({
      method: 'POST',
      url: '/api/account/sessions/revoke-others',
      headers,
      payload: {},
    });
    assert.equal(revoke.statusCode, 204, revoke.body);
    const recovery = await app.inject({
      method: 'DELETE',
      url: '/api/account/recovery-email',
      headers,
    });
    assert.equal(recovery.statusCode, 200, recovery.body);
  } finally {
    await app.close();
  }
});

test('granting consent and ordinary mutations stay behind the legal gate', async () => {
  const app = await harness();
  try {
    for (const attempt of [
      {
        method: 'POST' as const,
        url: '/api/account/marketing-consent',
        payload: { optIn: true },
      },
      {
        method: 'PUT' as const,
        url: '/api/account/recruiter-consent',
        payload: { discoverable: true },
      },
      {
        method: 'PUT' as const,
        url: '/api/profile/scheduled-discovery',
        payload: { enabled: true },
      },
      {
        method: 'PUT' as const,
        url: '/api/notifications/preferences',
        payload: { kinds: { jobMatch: { inApp: true, email: false } } },
      },
    ]) {
      const response = await app.inject({ ...attempt, headers });
      assert.equal(response.statusCode, 403, `${attempt.url}: ${response.body}`);
      assert.equal(response.json().message, 'Accept the updated terms to continue');
    }
  } finally {
    await app.close();
  }
});

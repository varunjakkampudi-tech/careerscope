import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Stage 13/14 routes are feature-flagged off: with default options every recruiter and
 * referral route refuses with 403 and writes nothing. Enabling a flag in a test harness
 * proves the consent route works, without implying any production surface is open.
 */

const origin = 'http://localhost:5280';
const cookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const otherId = '44444444-4444-4444-8444-444444444444';

function fakeDatabase() {
  const writes: string[] = [];
  const query = async (sql: string) => {
    if (sql.includes('token_hash = $1 AND access_expires_at'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('SELECT email, email_verified_at FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (sql.startsWith('INSERT') || sql.startsWith('UPDATE')) writes.push(sql);
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: { query, connect: async () => ({ query, release: () => undefined }) },
  } as unknown as Database;
  return { database, writes };
}

async function harness(options: { recruiterPortalEnabled?: boolean; referralsEnabled?: boolean }) {
  const { database, writes } = fakeDatabase();
  const app = await createApp(database, origin, async () => true, options);
  const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, writes, headers };
}

test('recruiter and referral routes refuse while flags are off and write nothing', async () => {
  const { app, writes, headers } = await harness({});
  try {
    const attempts = [
      {
        method: 'POST' as const,
        url: '/api/recruiter/employers',
        payload: { name: 'Example', domain: 'example.com' },
      },
      { method: 'GET' as const, url: '/api/recruiter/candidates' },
      {
        method: 'PUT' as const,
        url: '/api/account/recruiter-consent',
        payload: { discoverable: true },
      },
      { method: 'POST' as const, url: '/api/referrals/requests', payload: { referrerId: otherId } },
      {
        method: 'POST' as const,
        url: `/api/referrals/requests/${otherId}/decision`,
        payload: { action: 'accept' },
      },
    ];
    for (const attempt of attempts) {
      const response = await app.inject({ ...attempt, headers });
      assert.equal(response.statusCode, 403, attempt.url);
    }
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('candidate consent is writable only by the candidate when the flag is on', async () => {
  const { app, writes, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const response = await app.inject({
      method: 'PUT',
      url: '/api/account/recruiter-consent',
      headers,
      payload: { discoverable: false },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { discoverable: false });
    assert.equal(writes.length, 1);
    assert.match(writes[0]!, /candidate_consents/);
  } finally {
    await app.close();
  }
});

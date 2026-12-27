import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Application email classification (12.14/12.15):
 * POST /api/account/email-classification classifies text the candidate
 * pastes, in memory only. No mailbox is read, nothing is written to the
 * database, and a suggested status is never applied by this route.
 */

const origin = 'http://localhost:5280';
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

function fakeDatabase() {
  const queries: string[] = [];
  const query = async (sql: string) => {
    queries.push(sql);
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: { query, connect: async () => ({ query, release: () => undefined }) },
  } as unknown as Database;
  return { database, queries };
}

async function authedApp() {
  const { database, queries } = fakeDatabase();
  const app = await createApp(database, origin, async () => true, {});
  const session = await app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { cookie: sessionCookie },
  });
  const headers = { cookie: sessionCookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, headers, queries };
}

test('classifies pasted email text and writes nothing', async () => {
  const { app, headers, queries } = await authedApp();
  try {
    const before = queries.length;
    const response = await app.inject({
      method: 'POST',
      url: '/api/account/email-classification',
      headers,
      payload: {
        text:
          'Interview invitation: your interview is scheduled on 12 January 2027 at 10:30 AM. ' +
          'Please confirm your availability.',
      },
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.category, 'interview_invitation');
    assert.equal(body.suggestedLeadStatus, 'interviewing');
    assert.equal(body.requiresCandidateConfirmation, true);
    assert.equal(body.textStored, false);
    assert.deepEqual(body.dates, ['2027-01-12']);
    assert.deepEqual(
      body.detectedEvents.map((event: { type: string }) => event.type),
      ['interview'],
    );
    // The route itself touches no table: only session lookup queries ran.
    const routeQueries = queries.slice(before);
    assert.ok(routeQueries.every((sql) => !/INSERT|UPDATE|DELETE/i.test(sql)));
  } finally {
    await app.close();
  }
});

test('mixed wording reports signals for every detected event, not only the winner', async () => {
  const { app, headers } = await authedApp();
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/account/email-classification',
      headers,
      payload: {
        text:
          'You are invited to interview. This is the next round. ' +
          'We regret to inform you that you have not been selected.',
      },
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.category, 'rejection');
    const events = new Map(
      body.detectedEvents.map((event: { type: string; signals: string[] }) => [
        event.type,
        event.signals,
      ]),
    );
    assert.deepEqual(events.get('rejection'), [
      'rejection:regret-to-inform',
      'rejection:not-selected',
    ]);
    // The runner-up interview event scored through the base classifier;
    // its signals must not come back empty.
    assert.deepEqual(events.get('interview'), [
      'interview:invited-to-interview',
      'interview:next-round',
    ]);
  } finally {
    await app.close();
  }
});

test('unclear text is other with no suggestion; invalid bodies are refused', async () => {
  const { app, headers } = await authedApp();
  try {
    const unclear = await app.inject({
      method: 'POST',
      url: '/api/account/email-classification',
      headers,
      payload: { text: 'Hello, this is a general update about our company and team.' },
    });
    assert.equal(unclear.statusCode, 200);
    assert.equal(unclear.json().category, 'other');
    assert.equal(unclear.json().suggestedLeadStatus, null);
    assert.equal(unclear.json().needsReview, true);

    for (const payload of [
      { text: 'short' },
      { text: 'x'.repeat(8001) },
      { text: 'x'.repeat(20), extra: 1 },
    ]) {
      const refused = await app.inject({
        method: 'POST',
        url: '/api/account/email-classification',
        headers,
        payload,
      });
      assert.equal(refused.statusCode, 400);
    }
  } finally {
    await app.close();
  }
});

test('unauthenticated classification is refused', async () => {
  const { database } = fakeDatabase();
  const app = await createApp(database, origin, async () => true, {});
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/account/email-classification',
      headers: { origin },
      payload: { text: 'Thank you for applying. Your application has been received.' },
    });
    assert.equal(response.statusCode, 401);
  } finally {
    await app.close();
  }
});

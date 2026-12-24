import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * SSE / concurrency suite (19.11) for GET /api/searches/:id/events, proven
 * without a database: a fake pool serves one live session and scripted
 * run_events rows, following resume-builder.test.ts. Covers framing,
 * Last-Event-ID reconnect, expired/invalid cursors, the per-user concurrent
 * stream cap, session expiry mid-stream and anonymous refusal. It does not
 * claim production load or backpressure behaviour beyond the bounded
 * 50-event batch the route queries.
 */

const origin = 'http://localhost:5280';
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const searchId = '33333333-3333-4333-8333-333333333333';

interface EventRow {
  cursor: string;
  type: string;
  createdAt: Date;
  detail: unknown;
}

const eventRow = (cursor: string, type: string): EventRow => ({
  cursor,
  type,
  createdAt: new Date('2026-12-20T00:00:00Z'),
  detail: null,
});

function streamDatabase(options: {
  status?: string;
  events?: EventRow[];
  retained?: string | null;
  present?: boolean;
  sessionCallsBeforeExpiry?: number;
  queries?: { sql: string; params: unknown[] }[];
}) {
  let sessionCalls = 0;
  return {
    getSearch: async (owner: string, id: string) =>
      owner === ownerId && id === searchId
        ? { id: searchId, status: options.status ?? 'completed' }
        : undefined,
    pool: {
      query: async (sql: string, params: unknown[] = []) => {
        options.queries?.push({ sql, params });
        if (sql.includes('access_expires_at > now()')) {
          sessionCalls += 1;
          const live =
            options.sessionCallsBeforeExpiry === undefined ||
            sessionCalls <= options.sessionCallsBeforeExpiry;
          return {
            rows: live ? [{ id: sessionId, owner_id: ownerId }] : [],
            rowCount: live ? 1 : 0,
          };
        }
        if (sql.includes('FROM users'))
          return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
        if (sql.includes('AS retained'))
          return {
            rows: [
              {
                retained: options.retained ?? null,
                latest: options.retained ?? null,
                present: options.present ?? false,
              },
            ],
            rowCount: 1,
          };
        if (sql.includes('FROM run_events') && sql.includes('LIMIT 50')) {
          const after = BigInt(params[2] as string);
          const rows = (options.events ?? []).filter((row) => BigInt(row.cursor) > after);
          return { rows, rowCount: rows.length };
        }
        if (sql.includes('FROM run_events')) return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 0 };
      },
    },
  } as unknown as Database;
}

async function authedApp(database: Database) {
  const app = await createApp(database, origin, async () => true);
  const session = await app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { cookie: sessionCookie },
  });
  assert.equal(session.statusCode, 200);
  return app;
}

const eventsUrl = `/api/searches/${searchId}/events`;

test('settled stream frames retry, progress with unknown source detail, and settled', async () => {
  const app = await authedApp(
    streamDatabase({
      events: [eventRow('1', 'SearchStarted'), eventRow('2', 'SearchCompleted')],
    }),
  );
  try {
    const response = await app.inject({
      method: 'GET',
      url: eventsUrl,
      headers: { cookie: sessionCookie },
    });
    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'] as string, /text\/event-stream/);
    assert.match(response.body, /^retry: 2000\n\n/);
    assert.match(response.body, /id: 1\nevent: progress\n/);
    assert.match(response.body, /"sourceProgress":null/);
    assert.match(response.body, /id: 2\nevent: progress\n/);
    assert.match(response.body, /event: settled\ndata: \{\}\n\n$/);
  } finally {
    await app.close();
  }
});

test('reconnect with Last-Event-ID resumes after the cursor without replaying it', async () => {
  const queries: { sql: string; params: unknown[] }[] = [];
  const app = await authedApp(
    streamDatabase({
      events: [eventRow('1', 'SearchStarted'), eventRow('2', 'SearchCompleted')],
      retained: '1',
      present: true,
      queries,
    }),
  );
  try {
    const response = await app.inject({
      method: 'GET',
      url: eventsUrl,
      headers: { cookie: sessionCookie, 'last-event-id': '1' },
    });
    assert.equal(response.statusCode, 200);
    assert.doesNotMatch(response.body, /id: 1\n/);
    assert.match(response.body, /id: 2\n/);
    const batch = queries.find((query) => query.sql.includes('LIMIT 50'));
    assert.equal(batch?.params[2], '1');
  } finally {
    await app.close();
  }
});

test('expired cursor resynchronises with a reset event; invalid and future cursors are 400', async () => {
  const expired = await authedApp(
    streamDatabase({
      events: [eventRow('10', 'SearchCompleted')],
      retained: '10',
      present: false,
    }),
  );
  try {
    const response = await expired.inject({
      method: 'GET',
      url: eventsUrl,
      headers: { cookie: sessionCookie, 'last-event-id': '5' },
    });
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /event: reset\ndata: \{"reason":"cursor-expired"\}/);
    assert.match(
      response.body,
      /event: snapshot\ndata: \{"reason":"cursor-expired","status":"completed","retainedFrom":"10","latestCursor":"10"\}/,
    );
    assert.match(response.body, /id: 10\n/);
  } finally {
    await expired.close();
  }

  const app = await authedApp(streamDatabase({ retained: '1', present: false }));
  try {
    for (const cursor of ['abc', '-1', '01', '99']) {
      const response = await app.inject({
        method: 'GET',
        url: eventsUrl,
        headers: { cookie: sessionCookie, 'last-event-id': cursor },
      });
      assert.equal(response.statusCode, 400, cursor);
    }
    const anonymous = await app.inject({ method: 'GET', url: eventsUrl });
    assert.equal(anonymous.statusCode, 401);
  } finally {
    await app.close();
  }
});

test('per-user concurrent stream cap refuses a third stream with 429', async () => {
  const app = await authedApp(streamDatabase({ status: 'running', events: [] }));
  const open = () =>
    app.inject({ method: 'GET', url: eventsUrl, headers: { cookie: sessionCookie } });
  const first = open();
  const second = open();
  try {
    // Let both streams register before probing the cap.
    await new Promise((resolve) => setTimeout(resolve, 150));
    const third = await open();
    assert.equal(third.statusCode, 429);
  } finally {
    await app.close();
  }
  const [firstResponse, secondResponse] = await Promise.all([first, second]);
  assert.equal(firstResponse.statusCode, 200);
  assert.equal(secondResponse.statusCode, 200);
  assert.match(firstResponse.body, /retry: 2000/);
});

test('session expiry mid-stream emits session-expired and ends the stream', async () => {
  // Session lookup succeeds for sign-in checks, then fails inside the stream.
  const app = await authedApp(
    streamDatabase({ status: 'running', events: [], sessionCallsBeforeExpiry: 2 }),
  );
  try {
    const response = await app.inject({
      method: 'GET',
      url: eventsUrl,
      headers: { cookie: sessionCookie },
    });
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /event: session-expired\ndata: \{\}/);
  } finally {
    await app.close();
  }
});

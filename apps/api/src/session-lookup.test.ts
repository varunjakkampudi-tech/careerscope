import assert from 'node:assert/strict';
import test from 'node:test';
import { Auth, testUsers, type Database } from '@careerscope/core';
import { createApp, type RateLimit } from './app.js';

const origin = 'http://localhost:5280';
const token = 'a'.repeat(64);
const cookie = `careerscope_v2_session=${token}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

/** Fake database whose session row can be revoked; counts how often the session is looked up by token. */
function fake() {
  const state = { live: true, lookups: 0, revokeMatches: true };
  const database = {
    pool: {
      query: async (sql: string) => {
        if (sql.includes('access_expires_at > now()')) {
          state.lookups += 1;
          return { rows: state.live ? [{ id: sessionId, owner_id: ownerId }] : [] };
        }
        if (sql.includes('UPDATE sessions SET revoked_at'))
          return { rows: [], rowCount: state.revokeMatches ? 1 : 0 };
        if (sql.includes('FROM users')) return { rows: [{ email: null, email_verified_at: null }] };
        return { rows: [] };
      },
    },
  } as unknown as Database;
  return { database, state };
}

test('the session is resolved once per request and a revoked session is rejected', async () => {
  const { database, state } = fake();
  const app = await createApp(database, origin, async () => true);
  try {
    const listed = await app.inject({
      method: 'GET',
      url: '/api/account/sessions',
      headers: { cookie },
    });
    assert.equal(listed.statusCode, 200);
    assert.equal(state.lookups, 1);

    state.lookups = 0;
    const current = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
    assert.equal(current.json().authenticated, true);
    assert.equal(state.lookups, 1);

    state.lookups = 0;
    const csrf = current.json().csrf as string;
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/account/sessions/${sessionId}`,
      headers: { cookie, origin, 'x-csrf-token': csrf },
    });
    assert.equal(removed.statusCode, 204);
    assert.equal(state.lookups, 1);

    // An id that is not one of the caller's sessions (unknown or another user's) is a 404.
    state.revokeMatches = false;
    const foreign = await app.inject({
      method: 'DELETE',
      url: `/api/account/sessions/${'33333333-3333-4333-8333-333333333333'}`,
      headers: { cookie, origin, 'x-csrf-token': csrf },
    });
    assert.equal(foreign.statusCode, 404);
    assert.equal(foreign.json().code, 'NOT_FOUND');
    state.revokeMatches = true;

    state.live = false;
    const revokedList = await app.inject({
      method: 'GET',
      url: '/api/account/sessions',
      headers: { cookie },
    });
    assert.equal(revokedList.statusCode, 401);
    const revokedDelete = await app.inject({
      method: 'DELETE',
      url: `/api/account/sessions/${sessionId}`,
      headers: { cookie, origin, 'x-csrf-token': csrf },
    });
    assert.equal(revokedDelete.statusCode, 401);
    const revokedSession = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie },
    });
    assert.equal(revokedSession.json().authenticated, false);
  } finally {
    await app.close();
  }
});

test('authenticated reads, refresh and logout are rate limited by user or token hash', async () => {
  const { database } = fake();
  const keys: string[] = [];
  let allow = true;
  const limiter: RateLimit = async (key) => {
    keys.push(key);
    return allow;
  };
  const app = await createApp(database, origin, limiter);
  try {
    const refreshCookie = `careerscope_v2_refresh=${'b'.repeat(64)}`;
    const request = (method: 'GET' | 'POST', url: string, headers: Record<string, string>) =>
      app.inject({ method, url, headers });
    const csrf = (await request('GET', '/api/session', { cookie })).json().csrf as string;

    for (const url of ['/api/account/sessions', '/api/account/marketing-consent', '/api/resumes']) {
      allow = true;
      assert.notEqual((await request('GET', url, { cookie })).statusCode, 429, url);
      allow = false;
      assert.equal((await request('GET', url, { cookie })).statusCode, 429, url);
    }
    allow = false;
    assert.equal(
      (await request('POST', '/api/session/refresh', { origin, cookie: refreshCookie })).statusCode,
      429,
    );
    assert.equal(
      (await request('POST', '/api/logout', { origin, cookie, 'x-csrf-token': csrf })).statusCode,
      429,
    );
    assert.equal(
      (await request('POST', '/api/session/logout', { origin, cookie: refreshCookie })).statusCode,
      429,
    );
    // Keys carry the user id or a token hash, never the raw token.
    assert.ok(keys.some((key) => key === `sessions-read:${ownerId}`));
    assert.ok(keys.some((key) => /^logout:[a-f0-9]{64}$/.test(key)));
    assert.ok(keys.some((key) => /^session-refresh:[a-f0-9]{64}$/.test(key)));
    assert.ok(keys.every((key) => !key.includes(token)));
  } finally {
    await app.close();
  }
});

test('an anonymous session read is budgeted per address, keyed by a hash of the address', async () => {
  const { database } = fake();
  const keys: string[] = [];
  let allow = true;
  const limiter: RateLimit = async (key) => {
    keys.push(key);
    return allow;
  };
  const app = await createApp(database, origin, limiter);
  try {
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/session', headers: { origin } })).statusCode,
      200,
    );
    allow = false;
    const denied = await app.inject({ method: 'GET', url: '/api/session', headers: { origin } });
    assert.equal(denied.statusCode, 429);
    // The address is hashed, never logged or stored raw.
    assert.ok(keys.some((key) => /^session-read:ip:[a-f0-9]{64}$/.test(key)));
    assert.ok(keys.every((key) => !key.includes('127.0.0.1')));
  } finally {
    await app.close();
  }
});

test('sign-in device label names the actual browser, not the token it embeds', async () => {
  // Edge/Opera/Samsung Internet user agents embed a Chrome token and iOS
  // browsers embed a Safari token; the session list and new-device alert
  // must name the real browser or the owner cannot recognise the device.
  const cases: Array<[string, string]> = [
    [
      'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 EdgA/120.0',
      'Edge on Android',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/120.0 Mobile/15E148 Safari/604.1',
      'Chrome on iOS',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 SamsungBrowser/23.0 Chrome/115.0 Mobile Safari/537.36',
      'Samsung Internet on Android',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 OPR/106.0',
      'Opera on Windows',
    ],
  ];
  for (const [userAgent, label] of cases) {
    const labels: unknown[] = [];
    const query = async (sql: string, params: unknown[] = []) => {
      if (sql.includes('SELECT id, suspended_at FROM users WHERE email'))
        return { rows: [{ id: testUsers[0].id, suspended_at: null }], rowCount: 1 };
      if (sql.includes('SELECT suspended_at FROM users WHERE id'))
        return { rows: [{ suspended_at: null }], rowCount: 1 };
      if (sql.includes('INSERT INTO sessions')) labels.push(params[3]);
      return { rows: [], rowCount: 0 };
    };
    const database = {
      pool: { query, connect: async () => ({ query, release: () => undefined }) },
    } as unknown as Database;
    const app = await createApp(database, origin, async () => true, {
      testAccess: { mode: 'local' },
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin, host: 'localhost:5280', 'user-agent': userAgent },
        payload: { email: testUsers[0].email },
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.deepEqual(labels, [label]);
    } finally {
      await app.close();
    }
  }
});

test('CSRF comparison and password login fail closed on malformed stored values', async () => {
  const database = {
    pool: {
      query: async () => ({
        rows: [
          {
            id: ownerId,
            password_hash: 'not-an-argon2-hash',
            suspended_at: null,
          },
        ],
      }),
    },
  } as unknown as Database;
  const auth = new Auth(database);
  // A malformed expected CSRF value is a refusal, never a length-mismatch throw.
  assert.equal(auth.validCsrf('abc', 'a'.repeat(64)), false);
  assert.equal(auth.validCsrf('a'.repeat(64), 'a'.repeat(64)), true);
  assert.equal(auth.validCsrf('a'.repeat(64), 'b'.repeat(64)), false);
  // A stored password hash that no longer decodes is a failed login.
  assert.equal(await auth.loginSession('candidate@example.test', 'password-123456'), null);
});

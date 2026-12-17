import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Owner item 2.11 (unauthorized access protection) and the 2.05 registration
 * gate, proven without a database: the fake pool throws on any query, so a
 * refusal that happens before persistence is distinguishable from one that
 * merely fails later. The acceptance criteria these tests pin are written in
 * docs/AUTHENTICATION.md ("Unauthorized access protection").
 */

const origin = 'http://localhost:5280';
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

/** Database that must never be reached; counts attempts so tests can prove it. */
function unreachableDatabase() {
  const state = { queries: 0 };
  const database = {
    pool: {
      query: async () => {
        state.queries += 1;
        throw new Error('unexpected database query');
      },
    },
  } as unknown as Database;
  return { database, state };
}

/** Database with one live session row (or none), following session-lookup.test.ts. */
function sessionDatabase(live: boolean) {
  const database = {
    pool: {
      query: async (sql: string) => {
        if (sql.includes('token_hash = $1 AND access_expires_at'))
          return { rows: live ? [{ id: sessionId, owner_id: ownerId }] : [] };
        if (sql.includes('FROM users')) return { rows: [{ email: null, email_verified_at: null }] };
        return { rows: [] };
      },
    },
  } as unknown as Database;
  return database;
}

const protectedReads = [
  '/api/profile',
  '/api/leads',
  '/api/resumes',
  '/api/notifications',
  '/api/market/postings',
  '/api/applications/export',
  '/api/account/sessions',
  '/api/account/legal',
  '/api/account/recovery-email',
  '/api/searches',
];

test('anonymous reads of representative protected routes are refused before any database access', async () => {
  const { database, state } = unreachableDatabase();
  const app = await createApp(database, origin, async () => true);
  try {
    for (const url of protectedReads) {
      const response = await app.inject({ method: 'GET', url });
      assert.equal(response.statusCode, 401, url);
      const body = response.json();
      assert.equal(body.code, 'AUTHENTICATION_REQUIRED', url);
      assert.equal(body.message, 'Authentication required', url);
      assert.deepEqual(Object.keys(body).sort(), ['code', 'message', 'requestId'], url);
      assert.equal(response.headers['cache-control'], 'no-store', url);
    }
    // No cookie means no session lookup: refusal precedes persistence entirely.
    assert.equal(state.queries, 0);
  } finally {
    await app.close();
  }
});

test('anonymous mutations are refused, and a cross-origin mutation is refused before authentication', async () => {
  const { database, state } = unreachableDatabase();
  const app = await createApp(database, origin, async () => true);
  try {
    const mutations: Array<{ method: 'POST' | 'PUT' | 'DELETE'; url: string }> = [
      { method: 'POST', url: '/api/leads' },
      { method: 'POST', url: '/api/searches' },
      { method: 'PUT', url: '/api/profile' },
      { method: 'DELETE', url: `/api/account/sessions/${sessionId}` },
      { method: 'POST', url: '/api/account/legal/accept' },
      { method: 'POST', url: '/api/account/email-change/request' },
    ];
    for (const { method, url } of mutations) {
      const sameOrigin = await app.inject({ method, url, headers: { origin }, payload: {} });
      assert.equal(sameOrigin.statusCode, 401, `${method} ${url}`);
      assert.equal(sameOrigin.json().code, 'AUTHENTICATION_REQUIRED', `${method} ${url}`);

      const crossOrigin = await app.inject({
        method,
        url,
        headers: { origin: 'https://attacker.example' },
        payload: {},
      });
      assert.equal(crossOrigin.statusCode, 403, `${method} ${url} cross-origin`);
      assert.equal(crossOrigin.json().message, 'Origin denied', `${method} ${url} cross-origin`);

      const noOrigin = await app.inject({ method, url, payload: {} });
      assert.equal(noOrigin.statusCode, 403, `${method} ${url} without origin`);
    }
    assert.equal(state.queries, 0);
  } finally {
    await app.close();
  }
});

test('a malformed or unknown session cookie is treated as anonymous, never as an identity', async () => {
  const { database, state } = unreachableDatabase();
  const app = await createApp(database, origin, async () => true);
  try {
    for (const cookie of [
      'careerscope_v2_session=not-a-token',
      `careerscope_v2_session=${'A'.repeat(64)}`,
      'careerscope_v2_session=',
      `other_cookie=${'a'.repeat(64)}`,
    ]) {
      const response = await app.inject({
        method: 'GET',
        url: '/api/profile',
        headers: { cookie },
      });
      assert.equal(response.statusCode, 401, cookie);
    }
    // Malformed tokens are rejected by shape, without a database lookup.
    assert.equal(state.queries, 0);
  } finally {
    await app.close();
  }

  // A well-formed token that names no live session (unknown, expired or revoked
  // rows are indistinguishable in the lookup) is also a plain 401.
  const unknown = await createApp(sessionDatabase(false), origin, async () => true);
  try {
    const response = await unknown.inject({
      method: 'GET',
      url: '/api/profile',
      headers: { cookie: sessionCookie },
    });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().code, 'AUTHENTICATION_REQUIRED');
  } finally {
    await unknown.close();
  }
});

test('an authenticated mutation without a valid CSRF token is refused; reads still work', async () => {
  const app = await createApp(sessionDatabase(true), origin, async () => true);
  try {
    const session = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: sessionCookie },
    });
    assert.equal(session.json().authenticated, true);
    const csrf = session.json().csrf as string;
    assert.match(csrf, /^[a-f0-9]{64}$/);

    // Sanity: the same identity can read, so the refusals below are CSRF, not routing.
    const read = await app.inject({
      method: 'GET',
      url: '/api/account/sessions',
      headers: { cookie: sessionCookie },
    });
    assert.equal(read.statusCode, 200);

    for (const headers of [
      { cookie: sessionCookie, origin },
      { cookie: sessionCookie, origin, 'x-csrf-token': 'b'.repeat(64) },
      { cookie: sessionCookie, origin, 'x-csrf-token': 'short' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/account/sessions/revoke-others',
        headers,
        payload: {},
      });
      assert.equal(response.statusCode, 403);
      assert.equal(response.json().message, 'CSRF check failed');
    }

    const crossOrigin = await app.inject({
      method: 'POST',
      url: '/api/account/sessions/revoke-others',
      headers: { cookie: sessionCookie, origin: 'https://attacker.example', 'x-csrf-token': csrf },
      payload: {},
    });
    assert.equal(crossOrigin.statusCode, 403);
    assert.equal(crossOrigin.json().message, 'Origin denied');
  } finally {
    await app.close();
  }
});

test('anonymous session reads and unknown routes reveal no identity, CSRF token or route map', async () => {
  const { database } = unreachableDatabase();
  const app = await createApp(database, origin, async () => true);
  try {
    const session = await app.inject({ method: 'GET', url: '/api/session' });
    assert.equal(session.statusCode, 200);
    const body = session.json();
    assert.equal(body.authenticated, false);
    assert.equal(body.registrationEnabled, false);
    for (const key of ['csrf', 'owner', 'email', 'sessionId', 'legalDocuments'])
      assert.equal(key in body, false, key);

    // An unmatched path answers like any protected route, so probing cannot
    // enumerate which routes exist.
    const unknown = await app.inject({ method: 'GET', url: '/api/does-not-exist' });
    assert.equal(unknown.statusCode, 401);
    assert.equal(unknown.json().code, 'AUTHENTICATION_REQUIRED');
  } finally {
    await app.close();
  }
});

const legalPolicy = {
  termsVersion: 'terms-test-1',
  termsUrl: 'https://example.test/terms',
  privacyVersion: 'privacy-test-1',
  privacyUrl: 'https://example.test/privacy',
  marketingVersion: 'marketing-test-1',
};
const signupRequest = {
  email: 'candidate@example.test',
  intent: 'sign-up',
  termsAccepted: true,
  privacyAcknowledged: true,
  marketingOptIn: false,
  dateOfBirth: '1990-01-01',
};

test('registration stays unavailable in every incomplete gate configuration (owner item 2.05)', async () => {
  // Registration needs all four: the explicit flag, a versioned HTTPS legal
  // policy, email OTP, and no test-access mode. Removing any one closes it.
  const configurations: Array<{ name: string; options: Parameters<typeof createApp>[3] }> = [
    {
      name: 'flag off with policy and OTP',
      options: {
        registrationEnabled: false,
        registrationPolicy: legalPolicy,
        emailOtp: { secret: Buffer.alloc(32, 7), provider: { send: async () => undefined } },
      },
    },
    {
      name: 'flag on without legal policy',
      options: {
        registrationEnabled: true,
        emailOtp: { secret: Buffer.alloc(32, 7), provider: { send: async () => undefined } },
      },
    },
    {
      name: 'flag on with policy but without email OTP',
      options: { registrationEnabled: true, registrationPolicy: legalPolicy },
    },
    {
      name: 'flag on with policy and OTP but test access active',
      options: {
        registrationEnabled: true,
        registrationPolicy: legalPolicy,
        testAccess: { mode: 'local' },
        emailOtp: { secret: Buffer.alloc(32, 7), provider: { send: async () => undefined } },
      },
    },
    { name: 'nothing configured (the default)', options: {} },
  ];

  for (const { name, options } of configurations) {
    const { database, state } = unreachableDatabase();
    let emailSent = false;
    const withCountingProvider =
      options?.emailOtp === undefined
        ? options
        : {
            ...options,
            emailOtp: {
              ...options.emailOtp,
              provider: {
                send: async () => {
                  emailSent = true;
                },
              },
            },
          };
    const app = await createApp(database, origin, async () => true, withCountingProvider);
    try {
      const headers = { origin, host: 'localhost:5280' };
      const session = await app.inject({ method: 'GET', url: '/api/session', headers });
      assert.equal(session.json().registrationEnabled, false, name);
      assert.equal('legalDocuments' in session.json(), false, name);

      const request = await app.inject({
        method: 'POST',
        url: '/api/otp/request',
        headers,
        payload: signupRequest,
      });
      assert.equal(request.statusCode, 404, name);

      const verify = await app.inject({
        method: 'POST',
        url: '/api/otp/verify',
        headers,
        payload: { email: signupRequest.email, code: '123456', intent: 'sign-up' },
      });
      assert.equal(verify.statusCode, 404, name);

      assert.equal(emailSent, false, `${name}: no code may be sent`);
      assert.equal(state.queries, 0, `${name}: no account or challenge may be persisted`);
    } finally {
      await app.close();
    }
  }
});

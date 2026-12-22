import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createApp } from './app.js';
import type { Database } from '@careerscope/core';

test('the retired password registration route no longer exists and reveals nothing', async () => {
  let databaseTouched = false;
  const database = {
    pool: {
      query: async () => {
        databaseTouched = true;
        throw new Error('unexpected database query');
      },
    },
  } as unknown as Database;
  const app = await createApp(database, 'http://localhost:5280', async () => true, {
    registrationEnabled: true,
  });

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/register',
      headers: { origin: 'http://localhost:5280' },
      payload: { email: 'candidate@example.test', password: 'synthetic-password-123' },
    });

    assert.equal(response.statusCode, 401);
    const body = response.json();
    assert.equal(body.code, 'AUTHENTICATION_REQUIRED');
    assert.equal(body.message, 'Authentication required');
    assert.match(body.requestId, /^[a-f0-9-]{36}$/);
    assert.deepEqual(Object.keys(body).sort(), ['code', 'message', 'requestId']);
    assert.equal(databaseTouched, false);
    assert.doesNotMatch(response.body, /candidate@example\.test/);
  } finally {
    await app.close();
  }
});

test('email OTP signup remains unavailable without complete legal policy configuration', async () => {
  let databaseTouched = false;
  let emailSent = false;
  const database = {
    pool: {
      query: async () => {
        databaseTouched = true;
        throw new Error('unexpected database query');
      },
    },
  } as unknown as Database;
  const app = await createApp(database, 'http://localhost:5280', async () => true, {
    emailOtp: {
      secret: Buffer.alloc(32, 7),
      provider: {
        send: async () => {
          emailSent = true;
        },
      },
    },
    registrationEnabled: true,
  });

  try {
    const legacyPassword = await app.inject({
      method: 'POST',
      url: '/api/register',
      headers: { origin: 'http://localhost:5280' },
      payload: { email: 'candidate@example.test', password: 'synthetic-password-123' },
    });
    assert.equal(legacyPassword.statusCode, 401);
    const signupRequest = await app.inject({
      method: 'POST',
      url: '/api/otp/request',
      headers: { origin: 'http://localhost:5280' },
      payload: {
        email: 'candidate@example.test',
        intent: 'sign-up',
        termsAccepted: true,
        privacyAcknowledged: true,
        marketingOptIn: false,
        dateOfBirth: '1990-01-01',
      },
    });

    assert.equal(signupRequest.statusCode, 404);
    assert.equal(emailSent, false);
    assert.equal(databaseTouched, false);
  } finally {
    await app.close();
  }
});

test('readiness fails closed when the required shared Redis dependency is unavailable', async () => {
  let databaseChecked = false;
  const database = {
    pool: {
      query: async () => {
        databaseChecked = true;
        return { rows: [{ '?column?': 1 }] };
      },
    },
  } as unknown as Database;
  const app = await createApp(database, 'http://localhost:5280', async () => true, {
    readiness: async () => {
      throw new Error('synthetic private Redis failure');
    },
  });

  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' });

    assert.equal(databaseChecked, true);
    assert.equal(response.statusCode, 503);
    assert.deepEqual(Object.keys(response.json()).sort(), ['code', 'message', 'requestId']);
    assert.doesNotMatch(response.body, /synthetic private Redis failure/);
  } finally {
    await app.close();
  }
});

test('readiness returns healthy only after the configured critical dependency check succeeds', async () => {
  let databaseChecked = false;
  let redisChecked = false;
  const database = {
    pool: {
      query: async () => {
        databaseChecked = true;
        return { rows: [{ '?column?': 1 }] };
      },
    },
  } as unknown as Database;
  const app = await createApp(database, 'http://localhost:5280', async () => true, {
    readiness: async () => {
      redisChecked = true;
    },
  });

  try {
    const response = await app.inject({ method: 'GET', url: '/api/health' });

    assert.equal(databaseChecked, true);
    assert.equal(redisChecked, true);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().status, 'ok');
  } finally {
    await app.close();
  }
});

test('OTP request fails closed with a sanitized 503 when the shared limiter is unavailable', async () => {
  let emailSent = false;
  const database = {
    pool: {
      query: async () => {
        throw new Error('unexpected database query');
      },
    },
  } as unknown as Database;
  const app = await createApp(
    database,
    'http://localhost:5280',
    async () => {
      throw new Error('private Redis failure');
    },
    {
      emailOtp: {
        secret: Buffer.alloc(32, 9),
        provider: {
          send: async () => {
            emailSent = true;
          },
        },
      },
    },
  );

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/otp/request',
      headers: { origin: 'http://localhost:5280' },
      payload: { email: 'candidate@example.test' },
    });

    assert.equal(response.statusCode, 503);
    assert.deepEqual(Object.keys(response.json()).sort(), ['code', 'message', 'requestId']);
    assert.doesNotMatch(response.body, /candidate@example\.test|private Redis failure/);
    assert.equal(emailSent, false);
  } finally {
    await app.close();
  }
});

test('OTP verification fails closed with a sanitized 503 when the shared limiter is unavailable', async () => {
  const database = {
    pool: {
      query: async () => {
        throw new Error('unexpected database query');
      },
    },
  } as unknown as Database;
  const app = await createApp(
    database,
    'http://localhost:5280',
    async () => {
      throw new Error('private Redis failure');
    },
    {
      emailOtp: {
        secret: Buffer.alloc(32, 9),
        provider: { send: async () => undefined },
      },
    },
  );

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/otp/verify',
      headers: { origin: 'http://localhost:5280' },
      payload: { email: 'candidate@example.test', code: '123456' },
    });

    assert.equal(response.statusCode, 503);
    assert.deepEqual(Object.keys(response.json()).sort(), ['code', 'message', 'requestId']);
    assert.doesNotMatch(response.body, /candidate@example\.test|private Redis failure/);
  } finally {
    await app.close();
  }
});

test('authenticator setup is rate-limited before any secret is minted', async () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const accessToken = 'a'.repeat(64);
  const csrf = createHash('sha256').update(`csrf:${accessToken}`).digest('hex');
  let userQueries = 0;
  const database = {
    pool: {
      query: async (sql: string) => {
        if (sql.includes('access_expires_at > now()'))
          return { rows: [{ id: '22222222-2222-4222-8222-222222222222', owner_id: ownerId }] };
        userQueries += 1;
        return { rows: [{ email: 'candidate@example.test' }] };
      },
    },
  } as unknown as Database;
  const app = await createApp(
    database,
    'http://localhost:5280',
    async (key) => !key.startsWith('totp:setup:'),
    {
      emailOtp: {
        secret: new Uint8Array(32).fill(7),
        provider: { send: async () => undefined },
      },
    },
  );
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/account/totp/setup',
      headers: {
        origin: 'http://localhost:5280',
        cookie: `careerscope_v2_session=${accessToken}`,
        'x-csrf-token': csrf,
      },
      payload: {},
    });
    assert.equal(response.statusCode, 429);
    assert.doesNotMatch(response.body, /otpauth|secret/i);
    // Refused by the limiter before the enrolment lookup ran.
    assert.equal(userQueries, 0);
  } finally {
    await app.close();
  }
});

test('the shared limiter repairs a counter with no TTL instead of locking out forever', () => {
  const runtime = readFileSync(
    new URL('../../../packages/core/src/runtime.ts', import.meta.url),
    'utf8',
  );
  assert.match(runtime, /redis\.call\('TTL', KEYS\[1\]\) < 0/);
  assert.match(runtime, /redis\.call\('EXPIRE', KEYS\[1\], ARGV\[1\]\)/);
});

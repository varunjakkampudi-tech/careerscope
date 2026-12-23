import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  createEmailOtp,
  encryptTotpSecret,
  hotp,
  timeStep,
  type Database,
} from '@careerscope/core';
import { createApp, type RateLimit } from './app.js';

const origin = 'http://localhost:5280';
const secret = Buffer.alloc(32, 5);
const email = 'candidate@example.test';

/** In-memory fixed-window limiter with the same peek semantics as Redis. */
function memoryLimiter(): RateLimit {
  const counts = new Map<string, number>();
  return async (key, limit, _seconds, peek) => {
    if (peek) return (counts.get(key) ?? 0) < limit;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= limit;
  };
}

/** Memory limiter that also reports how much each bucket prefix was consumed. */
function countingLimiter() {
  const counts = new Map<string, number>();
  const limiter: RateLimit = async (key, limit, _seconds, peek) => {
    if (peek) return (counts.get(key) ?? 0) < limit;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= limit;
  };
  const consumed = (prefix: string) =>
    [...counts.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .reduce((total, [, count]) => total + count, 0);
  return { limiter, consumed };
}

/**
 * Counts only the 24-hour failure budgets and allows everything else. It isolates those budgets from
 * the 10-minute limits, which a fixed-window in-memory counter cannot age out within a test.
 */
function dayBudgetLimiter(): RateLimit {
  const memory = memoryLimiter();
  return async (key, limit, seconds, peek) =>
    key.includes('failed-day') ? memory(key, limit, seconds, peek) : true;
}

function setup(
  options: { recentChallenge?: boolean; noChallenge?: boolean; signUpExisting?: boolean } = {},
) {
  const challengeId = randomUUID();
  const otp = createEmailOtp(challengeId, secret);
  const ownerId = randomUUID();
  const state = {
    connects: 0,
    sent: 0,
    notices: [] as Array<{ email: string; subject: string; text: string }>,
  };
  const database = {
    pool: {
      query: async (sql: string) =>
        sql.includes('has_sessions') && options.signUpExisting
          ? { rows: [{ known: false, has_sessions: true }], rowCount: 1 }
          : { rows: [], rowCount: 0 },
      connect: async () => {
        state.connects += 1;
        return {
          query: async (sql: string) => {
            if (sql.includes('SELECT id FROM email_otp_challenges'))
              return { rows: options.noChallenge ? [] : [{ id: challengeId }] };
            if (sql.includes('SELECT digest, attempts, expires_at'))
              return {
                rows: [
                  {
                    digest: otp.digest,
                    attempts: 0,
                    expires_at: new Date(otp.expiresAt),
                    intent: options.signUpExisting ? 'sign-up' : 'sign-in',
                    terms_version: options.signUpExisting ? 'terms-v1' : null,
                    privacy_version: options.signUpExisting ? 'privacy-v1' : null,
                    marketing_opt_in: false,
                    marketing_version: null,
                    age_screen_passed: options.signUpExisting ? true : null,
                  },
                ],
              };
            if (sql.includes('created_at >')) return { rows: options.recentChallenge ? [{}] : [] };
            if (sql.includes('SELECT id, role, suspended_at'))
              return {
                rows: [
                  {
                    id: ownerId,
                    role: 'candidate',
                    suspended_at: null,
                    totp_secret_enc: null,
                    totp_enabled_at: null,
                  },
                ],
              };
            if (sql.includes('SELECT id, suspended_at FROM users'))
              return { rows: [{ id: ownerId, suspended_at: null }] };
            if (sql.includes('SELECT id FROM users WHERE email'))
              return { rows: options.signUpExisting ? [{ id: ownerId }] : [] };
            return { rows: [] };
          },
          release: () => undefined,
        };
      },
    },
  } as unknown as Database;
  const provider = {
    send: async () => {
      state.sent += 1;
    },
    sendNotice: async (notice: { email: string; subject: string; text: string }) => {
      state.notices.push(notice);
    },
  };
  return {
    database,
    provider,
    state,
    code: otp.code,
    wrongCode: otp.code === '000000' ? '111111' : '000000',
  };
}

async function requestCode(app: Awaited<ReturnType<typeof createApp>>, ip: string) {
  return app.inject({
    method: 'POST',
    url: '/api/otp/request',
    remoteAddress: ip,
    headers: { origin },
    payload: { email },
  });
}

async function verify(
  app: Awaited<ReturnType<typeof createApp>>,
  ip: string,
  code: string,
): Promise<number> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/otp/verify',
    remoteAddress: ip,
    headers: { origin },
    payload: { email, code },
  });
  return response.statusCode;
}

test('verify attempts from one IP do not lock out the same address from another IP', async () => {
  const { database, provider, wrongCode } = setup();
  const app = await createApp(database, origin, memoryLimiter(), {
    emailOtp: { secret, provider },
  });
  try {
    for (let i = 0; i < 5; i += 1) assert.equal(await verify(app, '10.0.0.1', wrongCode), 401);
    assert.equal(await verify(app, '10.0.0.1', wrongCode), 429);
    assert.equal(await verify(app, '10.0.0.2', wrongCode), 401);
  } finally {
    await app.close();
  }
});

test('per-address backstop still bounds verification attempts spread across many IPs', async () => {
  // Each client stays under its own limits, so only the 30-attempt per-address backstop stops them.
  const { database, provider, wrongCode } = setup({ noChallenge: true });
  const app = await createApp(database, origin, memoryLimiter(), {
    emailOtp: { secret, provider },
  });
  try {
    for (let ip = 1; ip <= 6; ip += 1)
      for (let i = 0; i < 5; i += 1)
        assert.equal(await verify(app, `10.0.1.${ip}`, wrongCode), 401);
    assert.equal(await verify(app, '10.0.1.7', wrongCode), 429);
  } finally {
    await app.close();
  }
});

test('a client that exhausts its own 24-hour failure budget is blocked, and another client is not', async () => {
  const { database, provider, wrongCode } = setup();
  const app = await createApp(database, origin, dayBudgetLimiter(), {
    emailOtp: { secret, provider },
  });
  try {
    for (let i = 0; i < 20; i += 1) assert.equal(await verify(app, '10.0.2.1', wrongCode), 401);
    assert.equal(await verify(app, '10.0.2.1', wrongCode), 429);
    // The first client's failures never lock the address for anyone else.
    assert.equal(await verify(app, '10.0.2.2', wrongCode), 401);
  } finally {
    await app.close();
  }
});

test('failures spread across many clients throttle sending new codes but never verification', async () => {
  const { database, provider, state, wrongCode } = setup();
  const app = await createApp(database, origin, dayBudgetLimiter(), {
    emailOtp: { secret, provider },
  });
  try {
    // 100 failures from five clients (20 each) exhaust the per-address send budget.
    for (let ip = 1; ip <= 5; ip += 1)
      for (let i = 0; i < 20; i += 1)
        assert.equal(await verify(app, `10.0.3.${ip}`, wrongCode), 401);

    const connectsBefore = state.connects;
    const throttled = await requestCode(app, '10.0.3.9');
    assert.equal(throttled.statusCode, 202);
    assert.equal(state.sent, 0);
    assert.equal(state.connects, connectsBefore);

    // A client with no failures of its own can still verify.
    assert.equal(await verify(app, '10.0.3.9', wrongCode), 401);
  } finally {
    await app.close();
  }
});

test('a throttled address and a fresh one return identical request responses', async () => {
  const exhausted = setup();
  const throttledApp = await createApp(exhausted.database, origin, dayBudgetLimiter(), {
    emailOtp: { secret, provider: exhausted.provider },
  });
  const fresh = setup();
  const freshApp = await createApp(fresh.database, origin, dayBudgetLimiter(), {
    emailOtp: { secret, provider: fresh.provider },
  });
  try {
    for (let ip = 1; ip <= 5; ip += 1)
      for (let i = 0; i < 20; i += 1)
        await verify(throttledApp, `10.0.4.${ip}`, exhausted.wrongCode);
    const throttled = await requestCode(throttledApp, '10.0.4.9');
    const issued = await requestCode(freshApp, '10.0.4.9');
    assert.equal(exhausted.state.sent, 0);
    assert.equal(fresh.state.sent, 1);
    assert.equal(throttled.statusCode, issued.statusCode);
    assert.equal(throttled.body, issued.body);
  } finally {
    await throttledApp.close();
    await freshApp.close();
  }
});

test('a request during the cooldown of an unexpired challenge neither replaces nor sends a code', async () => {
  const cooling = setup({ recentChallenge: true });
  const coolingApp = await createApp(cooling.database, origin, memoryLimiter(), {
    emailOtp: { secret, provider: cooling.provider },
  });
  const fresh = setup();
  const freshApp = await createApp(fresh.database, origin, memoryLimiter(), {
    emailOtp: { secret, provider: fresh.provider },
  });
  try {
    const request = (app: typeof coolingApp) =>
      app.inject({
        method: 'POST',
        url: '/api/otp/request',
        headers: { origin },
        payload: { email },
      });
    const throttled = await request(coolingApp);
    const issued = await request(freshApp);
    assert.equal(throttled.statusCode, 202);
    assert.equal(cooling.state.sent, 0);
    assert.equal(issued.statusCode, 202);
    assert.equal(fresh.state.sent, 1);
    // Identical response whether or not a code was issued.
    assert.equal(throttled.body, issued.body);
  } finally {
    await coolingApp.close();
    await freshApp.close();
  }
});

test('30 verify attempts from one attacker IP do not burn the shared per-address budget', async () => {
  const { database, provider, wrongCode } = setup();
  const { limiter, consumed } = countingLimiter();
  const app = await createApp(database, origin, limiter, {
    emailOtp: { secret, provider },
  });
  try {
    // The first five pass the address-and-IP bucket and reach verification;
    // the rest are refused by that narrower bucket alone.
    for (let i = 0; i < 5; i += 1) assert.equal(await verify(app, '10.0.5.1', wrongCode), 401);
    for (let i = 0; i < 25; i += 1) assert.equal(await verify(app, '10.0.5.1', wrongCode), 429);
    // Only the five attempts that reached verification consumed the shared
    // per-address bucket, so the victim can still verify from their own IP.
    assert.equal(consumed('otp:verify:email:'), 5);
    assert.equal(await verify(app, '10.0.5.2', wrongCode), 401);
  } finally {
    await app.close();
  }
});

test('10 rapid OTP requests are refused by the cooldown without burning the day budget', async () => {
  const { database, provider, state } = setup();
  const { limiter, consumed } = countingLimiter();
  const app = await createApp(database, origin, limiter, {
    emailOtp: { secret, provider },
  });
  try {
    for (let i = 0; i < 10; i += 1)
      assert.equal((await requestCode(app, '10.0.6.1')).statusCode, 202);
    assert.equal(state.sent, 1);
    // Only the issued request consumed the hour and day budgets; the nine
    // cooldown refusals short-circuited before reaching them.
    assert.equal(consumed('otp:request:email-hour:'), 1);
    assert.equal(consumed('otp:request:email-day:'), 1);
  } finally {
    await app.close();
  }
});

test('recovery verification from one attacker IP does not burn the shared recovery budget', async () => {
  const { database, provider, wrongCode } = setup();
  const { limiter, consumed } = countingLimiter();
  const app = await createApp(database, origin, limiter, {
    emailOtp: { secret, provider },
  });
  const recoveryVerify = async (ip: string) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/recovery/verify',
        remoteAddress: ip,
        headers: { origin },
        payload: { email, code: wrongCode },
      })
    ).statusCode;
  try {
    for (let i = 0; i < 5; i += 1) assert.equal(await recoveryVerify('10.0.7.1'), 401);
    for (let i = 0; i < 5; i += 1) assert.equal(await recoveryVerify('10.0.7.1'), 429);
    assert.equal(consumed('recovery:verify:email:'), 5);
    assert.equal(await recoveryVerify('10.0.7.2'), 401);
  } finally {
    await app.close();
  }
});

test('sign-up intent for an existing account on a new device sends the new-device alert', async () => {
  const { database, provider, state, code } = setup({ signUpExisting: true });
  const app = await createApp(database, origin, memoryLimiter(), {
    emailOtp: { secret, provider },
    registrationEnabled: true,
    registrationPolicy: {
      termsVersion: 'terms-v1',
      termsUrl: 'https://example.test/terms',
      privacyVersion: 'privacy-v1',
      privacyUrl: 'https://example.test/privacy',
      marketingVersion: 'marketing-v1',
    },
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/otp/verify',
      remoteAddress: '10.0.8.1',
      headers: { origin, 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/128.0' },
      payload: { email, code, intent: 'sign-up' },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(state.notices.length, 1);
    assert.equal(state.notices[0]?.email, email);
    assert.match(state.notices[0]?.subject ?? '', /New sign-in/);
  } finally {
    await app.close();
  }
});

test('confirming an authenticator revokes other sessions and notifies the primary address', async () => {
  const ownerId = randomUUID();
  const sessionId = randomUUID();
  const accessToken = 'a'.repeat(64);
  const csrf = createHash('sha256').update(`csrf:${accessToken}`).digest('hex');
  const totpSecret = Buffer.from('12345678901234567890', 'ascii');
  const revoked: Array<{ sql: string; params: unknown[] }> = [];
  const notices: Array<{ email: string; subject: string; text: string }> = [];
  const database = {
    pool: {
      query: async (sql: string) => {
        if (sql.includes('FROM sessions') && sql.includes('JOIN users'))
          return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
        if (sql.includes('totp_secret_enc FROM users'))
          return {
            rows: [{ totp_secret_enc: encryptTotpSecret(totpSecret, secret) }],
            rowCount: 1,
          };
        if (sql.includes('UPDATE users SET totp_enabled_at')) return { rows: [], rowCount: 1 };
        if (sql.includes('SELECT email FROM users')) return { rows: [{ email }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
      connect: async () => ({
        query: async (sql: string, params: unknown[] = []) => {
          if (sql.includes('SELECT id FROM sessions'))
            return { rows: [{ id: sessionId }], rowCount: 1 };
          if (sql.includes('UPDATE sessions SET revoked_at')) {
            revoked.push({ sql, params });
            return { rows: [], rowCount: 2 };
          }
          return { rows: [], rowCount: 0 };
        },
        release: () => undefined,
      }),
    },
  } as unknown as Database;
  const app = await createApp(database, origin, memoryLimiter(), {
    emailOtp: {
      secret,
      provider: {
        send: async () => undefined,
        sendNotice: async (notice) => {
          notices.push(notice);
        },
      },
    },
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/account/totp/confirm',
      headers: {
        origin,
        cookie: `careerscope_v2_session=${accessToken}`,
        'x-csrf-token': csrf,
      },
      payload: { code: hotp(totpSecret, timeStep(Date.now())) },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { enrolled: true });
    // Every session except the current one is revoked.
    assert.equal(revoked.length, 1);
    assert.deepEqual(revoked[0]?.params, [ownerId, sessionId]);
    assert.equal(notices.length, 1);
    assert.equal(notices[0]?.email, email);
    assert.match(notices[0]?.subject ?? '', /Authenticator added/);
    assert.match(notices[0]?.text ?? '', /other sessions were signed out/);
  } finally {
    await app.close();
  }
});

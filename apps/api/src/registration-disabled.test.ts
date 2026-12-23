import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { configuration, type Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Registration must stay disabled everywhere until the owner self-approves
 * the final legal text and it is published at public HTTPS URLs (B-03;
 * licensed counsel is optional, not a gate). unauthorized-access.test.ts pins
 * the four-part gate (flag, legal policy, email OTP, no test access); this
 * file pins the surfaces around it: direct/guessed URLs, invite/OAuth/
 * waitlist-shaped paths, intent smuggling, the password/test login route,
 * recovery (which must never create an account), runtime configuration
 * parsing, shipped environment templates, the web route tree, and the
 * OpenAPI document. Refusals are proven to happen before persistence by a
 * database that records every statement it is asked to run.
 */

const origin = 'http://localhost:5280';
const root = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path: string) => readFileSync(`${root}/${path}`, 'utf8');
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

/** Database that records statements and answers every read with no rows. */
function recordingDatabase(liveSession = false) {
  const statements: string[] = [];
  const database = {
    pool: {
      query: async (sql: string) => {
        statements.push(sql);
        if (liveSession && sql.includes('access_expires_at > now()'))
          return { rows: [{ id: sessionId, owner_id: ownerId }] };
        if (sql.includes('SELECT email, email_verified_at FROM users'))
          return { rows: [{ email: null, email_verified_at: null }] };
        return { rows: [], rowCount: 0 };
      },
    },
  } as unknown as Database;
  return { database, statements };
}

const otpOptions = (sent: { count: number }) => ({
  emailOtp: {
    secret: Buffer.alloc(32, 7),
    provider: {
      send: async () => {
        sent.count += 1;
      },
      sendNotice: async () => {
        sent.count += 1;
      },
    },
  },
});

const signupPayload = {
  email: 'candidate@example.test',
  intent: 'sign-up',
  termsAccepted: true,
  privacyAcknowledged: true,
  marketingOptIn: false,
  dateOfBirth: '1990-01-01',
};

test('guessed registration, invite, OAuth and waitlist URLs create nothing', async () => {
  const sent = { count: 0 };
  const { database, statements } = recordingDatabase();
  // Email OTP is configured and a legal policy is present: only the
  // registration flag is off, which is the shipped configuration.
  const app = await createApp(database, origin, async () => true, {
    registrationEnabled: false,
    registrationPolicy: {
      termsVersion: 'terms-test-1',
      termsUrl: 'https://example.test/terms',
      privacyVersion: 'privacy-test-1',
      privacyUrl: 'https://example.test/privacy',
      marketingVersion: 'marketing-test-1',
    },
    ...otpOptions(sent),
  });
  try {
    const paths = [
      '/api/register',
      '/api/registration',
      '/api/signup',
      '/api/sign-up',
      '/api/auth/register',
      '/api/auth/signup',
      '/api/invite',
      '/api/invites/accept',
      '/api/invitations/accept',
      '/api/oauth/google',
      '/api/oauth/callback',
      '/api/auth/google/callback',
      '/api/waitlist',
      '/api/waitlist/join',
      '/api/recruiter/register',
      '/api/employer/register',
    ];
    for (const url of paths) {
      for (const method of ['GET', 'POST'] as const) {
        const response = await app.inject({
          method,
          url,
          headers: { origin, host: 'localhost:5280' },
          payload: method === 'POST' ? signupPayload : undefined,
        });
        // Anonymous callers get the same 401 as any protected route, so the
        // response does not even confirm whether such a route exists.
        assert.equal(response.statusCode, 401, `${method} ${url}`);
        assert.equal(response.headers['set-cookie'], undefined, `${method} ${url}`);
      }
    }
    assert.equal(sent.count, 0, 'no email may be sent');
    assert.deepEqual(statements, [], 'no database statement may run');
  } finally {
    await app.close();
  }
});

test('an authenticated caller still finds no registration route', async () => {
  const sent = { count: 0 };
  const { database, statements } = recordingDatabase(true);
  const app = await createApp(database, origin, async () => true, otpOptions(sent));
  try {
    const session = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: sessionCookie },
    });
    assert.equal(session.json().authenticated, true);
    const csrf = session.json().csrf as string;
    statements.length = 0;
    for (const url of ['/api/register', '/api/signup', '/api/invite/accept', '/api/waitlist']) {
      const response = await app.inject({
        method: 'POST',
        url,
        headers: { origin, cookie: sessionCookie, 'x-csrf-token': csrf },
        payload: signupPayload,
      });
      assert.equal(response.statusCode, 404, url);
    }
    assert.equal(sent.count, 0);
    assert.equal(
      statements.some((sql) => /INSERT|UPDATE|DELETE/i.test(sql)),
      false,
      'no write may run',
    );
  } finally {
    await app.close();
  }
});

test('sign-up intent cannot be smuggled past the disabled gate', async () => {
  const sent = { count: 0 };
  const { database, statements } = recordingDatabase();
  const app = await createApp(database, origin, async () => true, {
    registrationEnabled: false,
    ...otpOptions(sent),
  });
  try {
    const headers = { origin, host: 'localhost:5280' };
    const attempts: Array<{
      name: string;
      url: string;
      payload: Record<string, unknown>;
      status: number;
    }> = [
      {
        name: 'plain sign-up request',
        url: '/api/otp/request',
        payload: signupPayload,
        status: 404,
      },
      {
        name: 'sign-up verify',
        url: '/api/otp/verify',
        payload: { email: signupPayload.email, code: '123456', intent: 'sign-up' },
        status: 404,
      },
      {
        name: 'upper-case intent',
        url: '/api/otp/request',
        payload: { ...signupPayload, intent: 'SIGN-UP' },
        status: 400,
      },
      {
        name: 'invite token field',
        url: '/api/otp/request',
        payload: { ...signupPayload, inviteToken: 'synthetic-invite' },
        status: 400,
      },
      {
        name: 'acceptance fields on a sign-in request',
        url: '/api/otp/request',
        payload: { email: signupPayload.email, termsAccepted: true, privacyAcknowledged: true },
        status: 400,
      },
      {
        name: 'date of birth on a sign-in request',
        url: '/api/otp/request',
        payload: { email: signupPayload.email, dateOfBirth: '1990-01-01' },
        status: 400,
      },
    ];
    for (const { name, url, payload, status } of attempts) {
      const response = await app.inject({ method: 'POST', url, headers, payload });
      assert.equal(response.statusCode, status, name);
      assert.equal(response.headers['set-cookie'], undefined, name);
    }
    assert.equal(sent.count, 0, 'no code may be sent for a sign-up attempt');
    assert.deepEqual(statements, [], 'no challenge or account may be persisted');
  } finally {
    await app.close();
  }
});

test('password and test-account login are unavailable in the shipped configuration', async () => {
  const sent = { count: 0 };
  const { database, statements } = recordingDatabase();
  const app = await createApp(database, origin, async () => true, {
    testAccess: { mode: 'disabled' },
    ...otpOptions(sent),
  });
  try {
    for (const payload of [
      { email: 'candidate@example.test' },
      { email: 'candidate@example.test', password: 'synthetic-password-1' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin, host: 'localhost:5280' },
        payload,
      });
      assert.equal(response.statusCode, 404);
      assert.equal(response.headers['set-cookie'], undefined);
    }
    assert.deepEqual(statements, []);
  } finally {
    await app.close();
  }
});

test('recovery for an unknown account sends nothing and creates nothing', async () => {
  const sent = { count: 0 };
  const { database, statements } = recordingDatabase();
  const app = await createApp(database, origin, async () => true, otpOptions(sent));
  try {
    const headers = { origin, host: 'localhost:5280' };
    const request = await app.inject({
      method: 'POST',
      url: '/api/recovery/request',
      headers,
      payload: { email: 'unknown@example.test' },
    });
    assert.equal(request.statusCode, 202);
    const verify = await app.inject({
      method: 'POST',
      url: '/api/recovery/verify',
      headers,
      payload: { email: 'unknown@example.test', code: '123456' },
    });
    assert.equal(verify.statusCode, 401);
    assert.equal(verify.headers['set-cookie'], undefined);
    assert.equal(sent.count, 0, 'no recovery code may be sent to an unknown account');
    assert.equal(
      statements.some((sql) => /INSERT INTO users/i.test(sql)),
      false,
      'recovery must never insert an account',
    );
  } finally {
    await app.close();
  }
});

test('runtime configuration defaults registration off and rejects loose truthy values', () => {
  const base = {
    DATABASE_URL: 'postgres://careerscope@127.0.0.1:5432/careerscope',
    REDIS_URL: 'redis://127.0.0.1:6379',
    QUEUE_REDIS_URL: 'redis://127.0.0.1:6380',
    APP_ORIGIN: 'http://localhost:5280',
  };
  assert.equal(configuration({ ...base }).REGISTRATION_ENABLED, 'false');
  for (const value of ['TRUE', 'True', '1', 'yes', 'on', ' true', '']) {
    assert.throws(
      () => configuration({ ...base, REGISTRATION_ENABLED: value }),
      Error,
      `REGISTRATION_ENABLED=${JSON.stringify(value)} must fail startup, not enable registration`,
    );
  }
  // 'true' alone is not enough either: without email OTP and versioned
  // legal documents the process refuses to start.
  assert.throws(() => configuration({ ...base, REGISTRATION_ENABLED: 'true' }));
  assert.throws(() =>
    configuration({
      ...base,
      REGISTRATION_ENABLED: 'true',
      EMAIL_OTP_ENABLED: 'true',
      EMAIL_OTP_HMAC_SECRET: 'a1'.repeat(32),
      RESEND_API_KEY: 'synthetic-key',
      LEGAL_TERMS_VERSION: 'terms-test-1',
      LEGAL_TERMS_URL: 'http://example.test/terms',
      LEGAL_PRIVACY_VERSION: 'privacy-test-1',
      LEGAL_PRIVACY_URL: 'https://example.test/privacy',
      LEGAL_MARKETING_VERSION: 'marketing-test-1',
    }),
  );
});

test('shipped environment templates never enable registration', () => {
  const templates = [
    'infra/docker/compose.production.yml',
    'infra/docker/compose.acceptance.yml',
    'infra/docker/compose.canonical.yml',
    'infra/host/deploy.sh',
    'scripts/dev/setup-local.mjs',
    '.github/workflows/ci.yml',
  ];
  for (const path of templates) {
    const source = read(path);
    assert.doesNotMatch(
      source,
      /REGISTRATION_ENABLED\s*[:=]\s*['"]?true/i,
      `${path} must not enable registration`,
    );
  }
  assert.match(
    read('infra/docker/compose.production.yml'),
    /REGISTRATION_ENABLED: \$\{REGISTRATION_ENABLED:-false\}/,
  );
  assert.match(read('scripts/dev/setup-local.mjs'), /REGISTRATION_ENABLED=false/);
});

test('the web app has no registration, invite, OAuth or waitlist route', () => {
  const appDir = `${root}/apps/web/src/app`;
  const routes: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(`${dir}/${entry.name}`, `${prefix}/${entry.name}`);
      else if (entry.name === 'page.tsx') routes.push(prefix || '/');
    }
  };
  walk(appDir, '');
  assert.ok(routes.includes('/'), 'route walk must find the public landing page');
  assert.ok(routes.includes('/sign-in'), 'route walk must find the sign-in page');
  for (const route of routes) {
    assert.doesNotMatch(
      route,
      /sign-?up|register|invite|oauth|waitlist|join/i,
      `${route} looks like a registration route`,
    );
  }
  // The sign-in form can only offer account creation when the API reports
  // registration enabled AND supplies the legal documents, and it starts in
  // sign-in intent: a direct URL or query parameter cannot flip it.
  const form = read('apps/web/src/components/account-form.tsx');
  assert.match(form, /useState<'sign-in' \| 'sign-up'>\('sign-in'\)/);
  assert.match(form, /registrationEnabled && !codeSent && legalDocuments/);
  assert.doesNotMatch(form, /useSearchParams|searchParams|location\.search/);
  const page = read('apps/web/src/app/sign-in/page.tsx');
  assert.match(page, /registrationEnabled=\{session\.data\?\.registrationEnabled === true\}/);
  // The root landing explains the product and states registration is
  // closed; it offers no account creation and links sign-in secondarily.
  const landing = read('apps/web/src/components/public-landing.tsx');
  // Fresh Path landing states the closed note through its own key; the
  // catalogue copy must still say registration is not open.
  assert.match(landing, /publicLandingOpeningSoon/);
  assert.match(
    read('apps/web/src/lib/locale.ts'),
    /publicLandingOpeningSoon:\s*\n?\s*'Registration is not open yet\./,
  );
  assert.match(landing, /href="\/sign-in"/);
  assert.doesNotMatch(landing, /sign-up|Create an account|registrationEnabled/);
});

test('the OpenAPI document publishes no registration route and reports signup disabled', async () => {
  const { database } = recordingDatabase(true);
  const app = await createApp(database, origin, async () => true, {
    registrationEnabled: false,
    ...otpOptions({ count: 0 }),
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/docs/json',
      headers: { cookie: sessionCookie },
    });
    assert.equal(response.statusCode, 200);
    const document = response.json() as {
      paths: Record<string, Record<string, { description?: string }>>;
    };
    for (const path of Object.keys(document.paths)) {
      assert.doesNotMatch(path, /register|signup|sign-up|invite|oauth|waitlist/i, path);
    }
    const otpRequest = document.paths['/api/otp/request']?.post;
    assert.match(otpRequest?.description ?? '', /Signup is disabled/);
  } finally {
    await app.close();
  }
});

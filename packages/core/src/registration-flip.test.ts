import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { configuration } from './runtime.js';

/**
 * Registration flip-readiness (B-03): opening registration is an environment
 * decision only. With every owner-approved input present the configuration is
 * accepted unchanged; removing any one input fails startup closed, so a
 * half-configured flip can never expose signup. Registration itself stays
 * disabled until the owner approves the legal pack and sets the flag.
 */
const strongSecret = randomBytes(32).toString('hex');
const flipReady = {
  DATABASE_URL: 'postgres://localhost:56478/test_00000000-0000-4000-8000-000000000000',
  REDIS_URL: 'redis://localhost:56479',
  QUEUE_REDIS_URL: 'redis://localhost:56480',
  APP_ORIGIN: 'https://example.test',
  NODE_ENV: 'production',
  REGISTRATION_ENABLED: 'true',
  EMAIL_OTP_ENABLED: 'true',
  EMAIL_OTP_HMAC_SECRET: strongSecret,
  RESEND_API_KEY: 'synthetic-key',
  LEGAL_TERMS_VERSION: 'terms-1',
  LEGAL_TERMS_URL: 'https://example.test/legal/terms',
  LEGAL_PRIVACY_VERSION: 'privacy-1',
  LEGAL_PRIVACY_URL: 'https://example.test/legal/privacy',
  LEGAL_MARKETING_VERSION: 'marketing-1',
};

test('registration opens by environment alone when every approved input is present', () => {
  const env = configuration({ ...flipReady });
  assert.equal(env.REGISTRATION_ENABLED, 'true');
  assert.equal(env.EMAIL_OTP_ENABLED, 'true');
  assert.equal(env.LEGAL_TERMS_URL, 'https://example.test/legal/terms');
});

test('every missing flip input fails startup closed', () => {
  const cases: Array<[Record<string, string | undefined>, RegExp]> = [
    [{ EMAIL_OTP_ENABLED: 'false' }, /Registration requires email OTP/],
    [{ LEGAL_TERMS_VERSION: undefined }, /versioned legal documents/],
    [{ LEGAL_TERMS_URL: undefined }, /versioned legal documents/],
    [{ LEGAL_PRIVACY_VERSION: undefined }, /versioned legal documents/],
    [{ LEGAL_PRIVACY_URL: undefined }, /versioned legal documents/],
    [{ LEGAL_MARKETING_VERSION: undefined }, /versioned legal documents/],
    [{ LEGAL_TERMS_URL: 'http://example.test/legal/terms' }, /LEGAL_TERMS_URL must use HTTPS/],
    [
      { LEGAL_PRIVACY_URL: 'http://example.test/legal/privacy' },
      /LEGAL_PRIVACY_URL must use HTTPS/,
    ],
    [{ RESEND_API_KEY: undefined }, /RESEND_API_KEY/],
    [{ EMAIL_OTP_HMAC_SECRET: 'too-short' }, /HMAC secret/],
    [{ RESEND_FROM_EMAIL: 'CareerScope <noreply@example.test>' }, /approved CareerScope sender/],
  ];
  for (const [override, pattern] of cases) {
    assert.throws(() => configuration({ ...flipReady, ...override }), pattern);
  }
});

test('registration stays closed by default and recruiter surfaces cannot precede it', () => {
  const closed = configuration({
    DATABASE_URL: flipReady.DATABASE_URL,
    REDIS_URL: flipReady.REDIS_URL,
    QUEUE_REDIS_URL: flipReady.QUEUE_REDIS_URL,
    APP_ORIGIN: flipReady.APP_ORIGIN,
  });
  assert.equal(closed.REGISTRATION_ENABLED, 'false');
  assert.throws(
    () =>
      configuration({
        DATABASE_URL: flipReady.DATABASE_URL,
        REDIS_URL: flipReady.REDIS_URL,
        QUEUE_REDIS_URL: flipReady.QUEUE_REDIS_URL,
        APP_ORIGIN: flipReady.APP_ORIGIN,
        RECRUITER_PORTAL_ENABLED: 'true',
      }),
    /require registration/,
  );
});

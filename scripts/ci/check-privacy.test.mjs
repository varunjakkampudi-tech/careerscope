import test from 'node:test';
import assert from 'node:assert/strict';
import { scanContent, scanTracked } from './check-privacy.mjs';

test('privacy scanner rejects high-confidence credentials without printing values', () => {
  const key = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
  const findings = scanContent(`credential=${key}`);
  assert.deepEqual(
    findings.map(({ type, severity }) => ({ type, severity })),
    [{ type: 'aws-access-key', severity: 'P1' }],
  );
});

test('privacy scanner permits synthetic documentation identities', () => {
  assert.deepEqual(
    scanContent('owner@example.invalid +919876543210', 'fixtures/synthetic.test.ts'),
    [],
  );
});

test('privacy scanner permits only the approved transactional sender mailbox', () => {
  assert.deepEqual(
    scanContent('CareerScope <noreply@careerscope.tech>', 'packages/core/src/runtime.ts'),
    [],
  );
  assert.deepEqual(
    scanContent('CareerScope <noreply@mail.careerscope.tech>', 'docs/operations/SECRETS.md'),
    [],
  );
  assert.deepEqual(
    scanContent('owner@careerscope.tech', 'packages/core/src/runtime.ts').map(
      ({ type, severity }) => ({ type, severity }),
    ),
    [{ type: 'possible-personal-email', severity: 'P2' }],
  );
});

test('current tracked tree has no privacy findings', () => {
  assert.deepEqual(scanTracked(), []);
});

test('privacy scanner rejects loopback credential URLs and Resend keys', () => {
  const dbUrl = ['postgres://careerscope:', 'Xk9mQ2wZ8vR4', '@127.0.0.1:5432/careerscope'].join('');
  const redisUrl = ['redis://:', 'Xk9mQ2wZ8vR4', '@127.0.0.1:6379'].join('');
  const resendKey = ['re', '_', 'A1b2C3d4'.repeat(4)].join('');
  for (const content of [dbUrl, redisUrl]) {
    assert.deepEqual(
      scanContent(content).map(({ type, severity }) => ({ type, severity })),
      [{ type: 'database-credential-url', severity: 'P1' }],
    );
  }
  assert.deepEqual(
    scanContent(resendKey).map(({ type, severity }) => ({ type, severity })),
    [{ type: 'resend-api-key', severity: 'P1' }],
  );
  // Template and placeholder passwords stay clean.
  assert.deepEqual(scanContent('redis://:${REDIS_PASSWORD}@127.0.0.1:6379'), []);
  assert.deepEqual(scanContent('redis://:url-password-kept@127.0.0.1:6379'), []);
});

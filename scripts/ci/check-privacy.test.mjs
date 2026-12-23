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

test('privacy scanner permits reserved-TLD example addresses in source comments', () => {
  for (const address of ['jane@acme.example', 'team@corp.test', 'dev@host.' + 'localhost'])
    assert.deepEqual(scanContent(`manager (${address})`, 'packages/resume/src/derive.ts'), []);
  // A look-alike registrable domain is still reviewed.
  assert.equal(
    scanContent('jane@acme.example.com', 'packages/resume/src/derive.ts')[0]?.type,
    'possible-personal-email',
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

test('privacy scanner catches mixed-case credential passwords and fails closed on empty scan', () => {
  const mixed = ['postgres://user:My', 'Password123456', '@db.internal/app'].join('');
  assert.deepEqual(
    scanContent(mixed).map(({ type, severity }) => ({ type, severity })),
    [{ type: 'database-credential-url', severity: 'P1' }],
  );
  assert.deepEqual(scanContent('redis://:url-password-kept@127.0.0.1:6379'), []);
  assert.deepEqual(
    scanTracked([]).map(({ type, severity }) => ({ type, severity })),
    [{ type: 'no-tracked-files-scanned', severity: 'P1' }],
  );
});

test('privacy allowlist is narrow: a different key in the same file still flags', () => {
  const other = ['AKIA', 'ZZZZ1111YYYY2222'].join('');
  assert.deepEqual(
    scanContent(other, 'packages/core/src/admin.test.ts').map(({ type }) => type),
    ['aws-access-key'],
  );
});

test('privacy scanner: a placeholder or allowlisted first match does not hide a later real one', () => {
  const placeholderUrl = 'redis://:url-password-kept@127.0.0.1:6379';
  const realUrl = ['postgres://user:', 'Xk9mQ2wZ8vR4', '@db.internal/app'].join('');
  assert.deepEqual(
    scanContent(`${placeholderUrl} ${realUrl}`).map(({ type }) => type),
    ['database-credential-url'],
  );
  // Two distinct AWS-shaped keys are two findings, not one.
  const keyA = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
  const keyB = ['AKIA', 'QRSTUVWXYZ123456'].join('');
  assert.deepEqual(
    scanContent(`${keyA} ${keyB}`).map(({ type }) => type),
    ['aws-access-key', 'aws-access-key'],
  );
});

test('privacy scanner rejects underscore provider key shapes', () => {
  for (const key of [
    ['sk', '_live_', 'A1b2C3d4'.repeat(4)].join(''),
    ['whsec', '_', 'A1b2C3d4'.repeat(4)].join(''),
    ['npm', '_', 'A1b2C3d4'.repeat(5)].join(''),
    ['glpat', '-', 'A1b2C3d4'.repeat(3)].join(''),
  ]) {
    assert.deepEqual(
      scanContent(`value=${key}`).map(({ type, severity }) => ({ type, severity })),
      [{ type: 'provider-api-key', severity: 'P1' }],
      key.slice(0, 6),
    );
  }
});

test('privacy scanner catches hyphenated provider keys, basic-auth URLs and grouped phones', () => {
  const projKey = ['sk', '-proj-', 'A1b2C3d4'.repeat(4)].join('');
  assert.deepEqual(
    scanContent(`value=${projKey}`).map(({ type }) => type),
    ['provider-api-key'],
  );
  const basicAuth = ['https://admin:', 'Xk9mQ2wZ8vR4', '@internal.example.com/x'].join('');
  assert.deepEqual(
    scanContent(basicAuth).map(({ type }) => type),
    ['database-credential-url'],
  );
  for (const phone of ['98765 43210', '+91-98765-43210', '09876543210'])
    assert.deepEqual(
      scanContent(`call ${phone} now`, 'docs/contact.md').map(({ type }) => type),
      ['possible-personal-phone'],
      phone,
    );
  // Digit runs inside a hex hash are not a phone number.
  assert.deepEqual(
    scanContent(
      'sha256 852fba0ab52bfb65870f1fe273edb8182aadbed1b004e34c0de08246996600c3',
      'docs/audit.md',
    ),
    [],
  );
});

test('privacy scanner: infra is not fixture-exempt, phones and extra schemes are caught', () => {
  const person = ['person', 'realmail.org'].join('@');
  assert.deepEqual(
    scanContent(person, 'infra/config.json').map(({ type }) => type),
    ['possible-personal-email'],
  );
  // SSH key-type strings are not mailboxes.
  assert.deepEqual(
    scanContent(['sk-ssh-ed25519', 'openssh.com'].join('@'), 'infra/checks/keys.sh'),
    [],
  );
  assert.deepEqual(
    scanContent('{"phone":"9876543210"}', 'data.json').map(({ type }) => type),
    ['possible-personal-phone'],
  );
  assert.deepEqual(
    scanContent('call 91 9876543210', 'docs/contact.md').map(({ type }) => type),
    ['possible-personal-phone'],
  );
  assert.deepEqual(
    scanContent(['-----BEGIN PGP PRIVATE KEY', ' BLOCK-----'].join(''), 'key.txt').map(
      ({ type }) => type,
    ),
    ['private-key'],
  );
  const mariadb = ['mariadb://root:', 'Xk9mQ2wZ', '@db.internal/app'].join('');
  assert.deepEqual(
    scanContent(mariadb, 'config.ts').map(({ type }) => type),
    ['database-credential-url'],
  );
  assert.deepEqual(scanContent('postgres://user:pass@host/test', 'docs.md'), []);
});

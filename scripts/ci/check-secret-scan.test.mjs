import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { ALLOWLIST, checkSecretScan, scanContent, scanContentRaw } from './check-secret-scan.mjs';

// Secret-shaped fixtures are assembled at runtime so this file itself stays
// clean under the scanner it tests. Every value here is invented.
const joinParts = (...parts) => parts.join('');
const privateKey = joinParts('-----BEGIN ', 'PRIVATE KEY-----');
const awsKey = joinParts('AKIA', 'IOSFODNN7EXAMPLE'.replace('EXAMPLE', 'XKCD424'));
const githubToken = joinParts('ghp', '_', 'A1b2C3d4'.repeat(5));
const githubPat = joinParts('github', '_pat_', 'A1b2C3d4E5f6'.repeat(3));
const providerKey = joinParts('sk', '-or-v1-', 'a1B2c3D4e5'.repeat(4));
const slackToken = joinParts('xox', 'b-', '1234567890-AbCdEfGhIjKl');
const assignedSecret = joinParts('A9f$', 'kQ2!zX8#mP4&vR7', 'wT3@');
const envSecret = joinParts('Zx9Qw8Er7Ty6', 'Ui5Op4As3Df2Gh1');
const resendKey = joinParts('re', '_', 'A1b2C3d4'.repeat(4));
const googleKey = joinParts('AIza', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r');
const jwt = joinParts(
  'eyJ',
  'hbGciOiJIUzI1NiJ9',
  '.',
  'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
  '.',
  'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV',
);
const loopbackDbUrl = joinParts(
  'postgres://careerscope:',
  'Xk9mQ2wZ8vR4',
  '@127.0.0.1:5432/careerscope',
);
const loopbackRedisUrl = joinParts('redis://:', 'Xk9mQ2wZ8vR4', '@127.0.0.1:6379');

function fixtureDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'secret-scan-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

test('clean fixtures pass: env names, placeholders and fake fixture values', () => {
  const dir = fixtureDir({
    'clean.ts': [
      'const apiKey = process.env.OPENROUTER_API_KEY;',
      "const password = 'changeme';",
      "const secret = 'your-secret-here';",
      "const token = 'example-token-value';",
      "const api_key = 'redacted';",
      "const accessToken = 'test-access-token';",
      'const passwordFile = process.env.DATABASE_PASSWORD_FILE;',
      "const secretHeader = 'x-candidate-secret-header';",
    ].join('\n'),
    'clean.env': ['API_KEY=your-api-key-here', 'PASSWORD=example-password'].join('\n'),
  });
  try {
    const result = checkSecretScan(dir);
    assert.equal(result.files, 2);
    assert.deepEqual(result.findings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('each pattern class is detected with file, line and pattern name only', () => {
  const cases = [
    ['private-key-block', privateKey],
    ['aws-access-key-id', awsKey],
    ['github-token', githubToken],
    ['github-token', githubPat],
    ['provider-secret-key', providerKey],
    ['slack-token', slackToken],
    ['assigned-secret', `const clientSecret = '${assignedSecret}';`],
    ['assigned-secret', `SERVICE_API_KEY=${envSecret}`],
    ['resend-api-key', resendKey],
    ['google-api-key', googleKey],
    ['jwt', jwt],
    // Loopback is where production binds, so a committed loopback
    // credential URL is a leak, not a local-only convenience.
    ['credential-url', loopbackDbUrl],
    ['credential-url', loopbackRedisUrl],
  ];
  for (const [pattern, content] of cases) {
    const findings = scanContent(`clean line\n${content}\n`, 'fixture.txt');
    assert.equal(findings.length, 1, pattern);
    assert.equal(findings[0].pattern, pattern);
    assert.equal(findings[0].line, 2);
    assert.equal(findings[0].path, 'fixture.txt');
    // The matched value never appears in a finding.
    assert.ok(!JSON.stringify(findings).includes(assignedSecret));
    assert.ok(!JSON.stringify(findings).includes(envSecret));
  }
});

test('missing directory and empty scan fail closed', () => {
  assert.throws(() => checkSecretScan('no-such-secret-scan-directory'), /does not exist/);
  const dir = fixtureDir({});
  try {
    assert.throws(() => checkSecretScan(dir), /no text files/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('allowlist entries are narrow, reasoned and still match a raw finding', () => {
  for (const entry of ALLOWLIST) {
    assert.ok(entry.fingerprint.length >= 8, entry.path);
    assert.ok(entry.reason.length > 10, entry.path);
    const file = new URL(`../../${entry.path}`, import.meta.url);
    assert.ok(existsSync(file), entry.path);
    const raw = scanContentRaw(readFileSync(file, 'utf8'), entry.path);
    assert.ok(
      raw.some(
        (finding) => finding.pattern === entry.pattern && finding.fingerprint === entry.fingerprint,
      ),
      `stale allowlist entry for ${entry.path}`,
    );
  }
});

test('CLI exits 0 on the repository and 1 on a leaking fixture, without printing the value', () => {
  const script = new URL('./check-secret-scan.mjs', import.meta.url).pathname;
  const clean = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /PASS secret scan/);

  const dir = fixtureDir({ 'leak.ts': `const clientSecret = '${assignedSecret}';\n` });
  try {
    const leaking = spawnSync(process.execPath, [script, '--dir', dir], { encoding: 'utf8' });
    assert.equal(leaking.status, 1);
    assert.match(leaking.stderr, /assigned-secret/);
    assert.ok(!leaking.stderr.includes(assignedSecret));
    assert.ok(!leaking.stdout.includes(assignedSecret));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const missing = spawnSync(process.execPath, [script, '--dir', 'no-such-directory'], {
    encoding: 'utf8',
  });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /does not exist/);
});

test('directory scan follows symlinked files and directories, cycle-safe', () => {
  const dir = fixtureDir({ 'clean.ts': 'export const ok = true;' });
  const outside = fixtureDir({ 'leaked.ts': `const key = '${awsKey}';` });
  try {
    symlinkSync(join(outside, 'leaked.ts'), join(dir, 'linked.ts'));
    mkdirSync(join(dir, 'sub'));
    symlinkSync(dir, join(dir, 'sub', 'cycle'));
    const result = checkSecretScan(dir);
    assert.deepEqual(
      result.findings.map(({ pattern }) => pattern),
      ['aws-access-key-id'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('quoted keys, embedded placeholder words and mixed-case credential passwords are caught', () => {
  // JSON / object-literal quoted keys are the common config shape.
  assert.deepEqual(
    scanContent(`{"apiKey": "${assignedSecret}"}`, 'config.json').map((f) => f.pattern),
    ['assigned-secret'],
  );
  assert.deepEqual(
    scanContent(`'password': '${assignedSecret}'`, 'config.ts').map((f) => f.pattern),
    ['assigned-secret'],
  );
  // A placeholder word glued to a high-entropy suffix does not exempt it.
  assert.deepEqual(
    scanContent(`const apiKey = 'fake${envSecret}';`, 'config.ts').map((f) => f.pattern),
    ['assigned-secret'],
  );
  // Mixed-case password with digits containing a placeholder word is a leak;
  // the separated placeholder phrase stays clean.
  const mixed = joinParts('postgres://user:My', 'Password123456', '@db.internal/app');
  assert.deepEqual(
    scanContent(mixed, 'config.ts').map((f) => f.pattern),
    ['credential-url'],
  );
  assert.deepEqual(scanContent('redis://:url-password-kept@127.0.0.1:6379', 'config.ts'), []);
  assert.deepEqual(scanContent("const secret = 'your-secret-here';", 'config.ts'), []);
});

test('underscore provider key shapes are caught bare, publishable keys are not', () => {
  for (const key of [
    joinParts('sk', '_live_', 'A1b2C3d4'.repeat(4)),
    joinParts('rk', '_test_', 'A1b2C3d4'.repeat(4)),
    joinParts('whsec', '_', 'A1b2C3d4'.repeat(4)),
    joinParts('npm', '_', 'A1b2C3d4'.repeat(5)),
    joinParts('glpat', '-', 'A1b2C3d4'.repeat(3)),
    joinParts('hf', '_', 'A1b2C3d4'.repeat(5)),
    joinParts('sbp', '_', 'A1b2C3d4'.repeat(5)),
    joinParts('xai', '-', 'A1b2C3d4'.repeat(4)),
  ]) {
    assert.deepEqual(
      scanContent(`value=${key}`, 'config.ts').map((f) => f.pattern),
      ['provider-secret-key'],
      key.slice(0, 6),
    );
  }
  // Publishable keys are designed to ship in clients.
  assert.deepEqual(
    scanContent(`value=${joinParts('pk', '_live_', 'A1b2C3d4'.repeat(4))}`, 'config.ts'),
    [],
  );
});

test('basic-auth, webhook and wrapped-assignment secrets are caught', () => {
  const basicAuth = joinParts('https://admin:', 'Xk9mQ2wZ8vR4', '@internal.example.com/x');
  assert.deepEqual(
    scanContent(`const u = '${basicAuth}';`, 'config.ts').map((f) => f.pattern),
    ['credential-url'],
  );
  const amqps = joinParts('amqps://admin:', 'Xk9mQ2wZ8vR4', '@mq.example.com');
  assert.deepEqual(
    scanContent(amqps, 'config.ts').map((f) => f.pattern),
    ['credential-url'],
  );
  // Placeholder basic-auth passwords in documentation stay clean.
  assert.deepEqual(scanContent('https://user:your-password-here@example.com/', 'docs.md'), []);
  const slackHook = joinParts(
    'https://hooks.slack.com/services/T',
    '0123456789/B0123456789/',
    'a1B2c3D4e5F6g7H8i9J0k1L2',
  );
  assert.deepEqual(
    scanContent(`const hook = '${slackHook}';`, 'config.ts').map((f) => f.pattern),
    ['webhook-url'],
  );
  // A formatter-wrapped assignment is still an assignment.
  const wrapped = scanContent(`const apiKey =\n  '${assignedSecret}';`, 'config.ts');
  assert.deepEqual(
    wrapped.map((f) => [f.pattern, f.line]),
    [['assigned-secret', 1]],
  );
  const wrappedObject = scanContent(
    `const cfg = {\n  clientSecret:\n    '${assignedSecret}',\n};`,
    'config.ts',
  );
  assert.deepEqual(
    wrappedObject.map((f) => f.pattern),
    ['assigned-secret'],
  );
});

test('a NUL byte in a text file does not hide a secret from the directory scan', () => {
  const dir = fixtureDir({ 'leak.ts': `const key = '${awsKey}';\n\0` });
  try {
    const result = checkSecretScan(dir);
    assert.deepEqual(
      result.findings.map((f) => f.pattern),
      ['aws-access-key-id'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('placeholder decoration, split literals and wider secret names do not bypass', () => {
  const real = joinParts('A1b2C3d4', 'E5f6G7h8I9j0K1l2');
  for (const content of [
    `const apiKey = 'test-${real}';`,
    `const apiKey = '${real}\${}';`,
    `const apiKey = '${real}***';`,
    `const apiKey = '${real}<x>';`,
    `const token = '${real}';`,
    `const refreshToken = '${real}';`,
    `const headers = { Authorization: 'Bearer ${real}' };`,
    `config['api_key'] = '${real}';`,
    `const apiKey = ('${real}');`,
    `const apiKey = '${real.slice(0, 8)}' + '${real.slice(8)}';`,
    `const apiKey = '${joinParts('zxcvbnmq', '13579246')}';`,
  ])
    assert.deepEqual(
      scanContent(content, 'config.ts').map((f) => f.pattern),
      ['assigned-secret'],
      content.slice(0, 40),
    );
  // Genuine placeholders and sequential fixtures stay clean.
  assert.deepEqual(scanContent("const apiKey = 'test-access-token';", 'config.ts'), []);
  assert.deepEqual(scanContent("const apiKey = '${OPENROUTER_API_KEY}';", 'config.ts'), []);
  assert.deepEqual(
    scanContent(`const apiKey = 'placeholder${joinParts('0123456789', 'abcdef')}';`, 'config.ts'),
    [],
  );
});

test('PGP blocks, token-as-username URLs, extra schemes and short strong passwords are caught', () => {
  assert.deepEqual(
    scanContent(joinParts('-----BEGIN PGP PRIVATE KEY', ' BLOCK-----'), 'key.txt').map(
      (f) => f.pattern,
    ),
    ['private-key-block'],
  );
  const tokenUrl = joinParts('https://', 'A1b2C3d4E5f6G7h8I9j0K1l2', '@github.com/x/y.git');
  assert.deepEqual(
    scanContent(tokenUrl, 'config.ts').map((f) => f.pattern),
    ['url-embedded-token'],
  );
  assert.deepEqual(
    scanContent(joinParts('https://some-long-username-here@', 'github.com/x/y.git'), 'c.ts'),
    [],
  );
  const mariadb = joinParts('mariadb://root:', 'Xk9mQ2wZ', '@db.internal/app');
  assert.deepEqual(
    scanContent(mariadb, 'config.ts').map((f) => f.pattern),
    ['credential-url'],
  );
  const shortStrong = joinParts('postgres://app:', 'Ab1!xyz', '@db.internal/app');
  assert.deepEqual(
    scanContent(shortStrong, 'config.ts').map((f) => f.pattern),
    ['credential-url'],
  );
  assert.deepEqual(scanContent('postgres://user:pass@host/test', 'docs.md'), []);
});

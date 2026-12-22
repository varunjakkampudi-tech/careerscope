import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

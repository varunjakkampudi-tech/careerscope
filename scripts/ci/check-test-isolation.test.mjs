import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { ALLOWLIST, checkTestIsolation, scanContent } from './check-test-isolation.mjs';

// Leak fixtures are assembled at runtime so this file itself stays clean
// under the detector it tests.
const productionHost = ['careerscope', 'tech'].join('.');
const realEmail = ['person', 'realmail.com'].join('@');
const fixedTmp = ['/tmp', 'shared-suite-state'].join('/');
const productionDbUrl = ['postgres://localhost', 'production'].join('/');

function fixtureDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'test-isolation-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

test('clean fixtures pass: example emails, unique temp dirs, disposable databases', () => {
  const dir = fixtureDir({
    'clean.test.ts': [
      "const email = 'candidate@example.test';",
      'const name = `test_${randomUUID().replaceAll("-", "")}`;',
      'await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`);',
      "const url = 'postgres://localhost/test';",
      'const dir = mkdtempSync(join(tmpdir(), "suite-"));',
      'const unique = `/tmp/suite-${randomUUID()}`;',
    ].join('\n'),
  });
  try {
    const result = checkTestIsolation([dir]);
    assert.equal(result.files, 1);
    assert.deepEqual(result.findings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('each leak class fails with its rule', () => {
  const cases = [
    ['production-host', `await fetch('https://${productionHost}/api/session');`],
    ['production-host', `const origin = 'https://mail.${productionHost}';`],
    ['real-email', `const recipient = '${realEmail}';`],
    ['fixed-tmp-path', `writeFileSync('${fixedTmp}/state.json', '{}');`],
    ['non-disposable-database', `const url = '${productionDbUrl}';`],
    ['non-disposable-database', `await admin.query('CREATE ${'DATABASE'} "shared"');`],
    ['non-disposable-database', `const ${'database'}Name = 'shared';`],
  ];
  for (const [rule, content] of cases) {
    const dir = fixtureDir({ 'leak.test.ts': content });
    try {
      const result = checkTestIsolation([dir]);
      assert.equal(result.findings.length, 1, content);
      assert.equal(result.findings[0].rule, rule, content);
      assert.equal(result.findings[0].line, 1, content);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('missing path and empty scan fail closed', () => {
  assert.throws(() => checkTestIsolation(['no-such-test-directory']), /does not exist/);
  const dir = fixtureDir({ 'notes.txt': 'not a test file' });
  try {
    assert.throws(() => checkTestIsolation([dir]), /no test files/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('allowlist entries are narrow and carry a reason', () => {
  for (const entry of ALLOWLIST) {
    assert.ok(entry.path.endsWith('.test.ts') || entry.path.endsWith('.test.mjs'), entry.path);
    assert.ok(entry.value.length > 0, entry.path);
    assert.ok(entry.reason.length > 10, entry.path);
    assert.ok(existsSync(new URL(`../../${entry.path}`, import.meta.url)), entry.path);
  }
  // An allowlisted file is still flagged for a different value.
  const findings = scanContent(
    `const other = 'https://other.${productionHost}';`,
    'apps/web/src/lib/public-routes.test.ts',
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'production-host');
});

test('CLI exits 0 on the repository and 1 on a leaking fixture or missing path', () => {
  const script = new URL('./check-test-isolation.mjs', import.meta.url).pathname;
  const clean = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /PASS test isolation/);

  const dir = fixtureDir({ 'leak.test.ts': `const recipient = '${realEmail}';` });
  try {
    const leaking = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
    assert.equal(leaking.status, 1);
    assert.match(leaking.stderr, /real-email/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const missing = spawnSync(process.execPath, [script, 'no-such-test-directory'], {
    encoding: 'utf8',
  });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /does not exist/);
});

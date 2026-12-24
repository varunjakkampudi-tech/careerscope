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

test('example-looking subdomains of real domains are still real email', () => {
  for (const domain of [
    ['example.com', 'evil.com'].join('.'),
    ['foo.example', 'evil.com'].join('.'),
    ['example', 'evil.com'].join('.'),
  ]) {
    const findings = scanContent(`const recipient = 'person@${domain}';`, 'x.test.ts');
    assert.deepEqual(
      findings.map((f) => f.rule),
      ['real-email'],
      domain,
    );
  }
  for (const domain of [
    'example.com',
    'sub.example.com',
    'example.org',
    'team.example',
    'x.test',
  ]) {
    assert.deepEqual(scanContent(`const e = 'person@${domain}';`, 'x.test.ts'), [], domain);
  }
});

test('unquoted database create/drop and backtick databaseName are caught', () => {
  for (const content of [
    `await admin.query('CREATE ${'DATABASE'} shared_state');`,
    `await admin.query('DROP ${'DATABASE'} IF EXISTS prod_state');`,
    `const cfg = { databaseName: \`shared_${'state'}\` };`,
  ]) {
    assert.deepEqual(
      scanContent(content, 'x.test.ts').map((f) => f.rule),
      ['non-disposable-database'],
      content,
    );
  }
});

test('a uniqueness word elsewhere on the line does not exempt a fixed temp path', () => {
  const fixed = ['/tmp', 'shared-suite-state'].join('/');
  for (const content of [
    `writeFileSync('${fixed}', '{}'); // mkdtemp later`,
    `const p = '${fixed}'; const id = randomUUID();`,
    `const p = '${fixed}'; const label = \`run-\${id}\`;`,
  ]) {
    assert.deepEqual(
      scanContent(content, 'x.test.ts').map((f) => f.rule),
      ['fixed-tmp-path'],
      content,
    );
  }
  // Genuinely unique shapes stay clean.
  assert.deepEqual(scanContent('const p = `/tmp/suite-${randomUUID()}`;', 'x.test.ts'), []);
  assert.deepEqual(scanContent("const p = mkdtempSync('/tmp/suite-');", 'x.test.ts'), []);
});

test('a symlinked test directory is scanned, cycle-safe', async () => {
  const { mkdirSync, symlinkSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'isolation-link-'));
  try {
    mkdirSync(join(dir, 'real'));
    writeFileSync(
      join(dir, 'real', 'leak.test.ts'),
      `await admin.query('CREATE ${'DATABASE'} shared_state');`,
    );
    symlinkSync(join(dir, 'real'), join(dir, 'linked'));
    symlinkSync(dir, join(dir, 'real', 'cycle'));
    const result = checkTestIsolation([dir]);
    assert.ok(
      result.findings.some((finding) => finding.rule === 'non-disposable-database'),
      JSON.stringify(result.findings),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('case, join-built temp paths, other database schemes and wrapped names are caught', () => {
  for (const [rule, content] of [
    ['production-host', `await fetch('https://${productionHost.toUpperCase()}/api');`],
    ['fixed-tmp-path', `const p = join('${'/'}tmp', 'fixed-name');`],
    ['fixed-tmp-path', `const p = join(${'tmpdir'}(), 'fixed-name');`],
    ['non-disposable-database', `const url = '${'mysql'}://root:pw@localhost/production';`],
    ['non-disposable-database', `const url = '${'mongodb'}://localhost/production';`],
    ['non-disposable-database', `${'DATABASE'}_NAME='production'`],
    ['non-disposable-database', 'CREATE\nDATABASE production'],
    ['non-disposable-database', "const cfg = { databaseName:\n  'production' };"],
  ])
    assert.deepEqual(
      scanContent(content, 'x.test.ts').map((f) => f.rule),
      [rule],
      content,
    );
  assert.deepEqual(
    scanContent(`const dir = mkdtempSync(join(tmpdir(), 'suite-'));`, 'x.test.ts'),
    [],
  );
});

test('spec files are scanned, not only test files', () => {
  const dir = fixtureDir({ 'leak.spec.ts': `const recipient = '${realEmail}';` });
  try {
    const result = checkTestIsolation([dir]);
    assert.equal(result.files, 1);
    assert.deepEqual(
      result.findings.map((f) => f.rule),
      ['real-email'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  checkRollbackCompatibility,
  classifyMigrationSql,
  renderRollbackCompatibilityMarkdown,
} from './check-rollback-compatibility.mjs';

const base = (patch = {}) => ({
  fromVersion: '3.1.0',
  toVersion: '3.0.0',
  fromMigration: 28,
  toMigration: 28,
  ...patch,
});

test('same migration is compatible with ordered steps and honest limits', () => {
  const report = checkRollbackCompatibility(base());
  assert.equal(report.kind, 'rollback-compatibility');
  assert.equal(report.status, 'COMPATIBLE');
  assert.equal(report.verdict, 'compatible');
  assert.equal(report.compatible, true);
  assert.deepEqual(report.crossedMigrations, []);
  assert.deepEqual(report.reasons, []);
  const steps = report.steps.join('\n');
  assert.match(steps, /Record the running SHA/);
  assert.match(steps, /maintenance/i);
  assert.match(steps, /Redeploy the older SHA/);
  assert.match(steps, /Verify provenance and health/);
  assert.match(steps, /snapshot/i);
  assert.match(steps, /personal data in plaintext/);
  assert.ok(report.steps[0].startsWith('Record the running SHA'));
  assert.match(report.limits.join('\n'), /No live rollback has been exercised/);
  assert.match(report.limits.join('\n'), /[Nn]o live rollback has been exercised/);
  assert.match(report.limits.join('\n'), /forward-only/);
  assert.match(report.limits.join('\n'), /no network, Docker or SSH/);
});

test('crossing only additive migrations is compatible with schema-ahead warning', () => {
  const report = checkRollbackCompatibility(
    base({
      toMigration: 25,
      migrationClasses: ['0026_employer_company_profile=additive', '27=additive', '0028=additive'],
    }),
  );
  assert.equal(report.status, 'COMPATIBLE WITH SCHEMA AHEAD');
  assert.equal(report.verdict, 'compatible-with-schema-ahead');
  assert.equal(report.compatible, true);
  assert.deepEqual(
    report.crossedMigrations.map((entry) => [entry.migration, entry.class]),
    [
      [26, 'additive'],
      [27, 'additive'],
      [28, 'additive'],
    ],
  );
  assert.match(report.warnings.join('\n'), /schema stays ahead/);
  assert.match(report.conclusion, /leave the schema alone/);
});

test('destructive, constraint and unknown crossed migrations are BLOCKED', () => {
  for (const klass of ['destructive', 'constraint', 'unknown']) {
    const report = checkRollbackCompatibility(
      base({ toMigration: 27, migrationClasses: [`0028=${klass}`] }),
    );
    assert.equal(report.status, 'BLOCKED', klass);
    assert.equal(report.compatible, false, klass);
    assert.match(report.reasons.join('\n'), /stop and assess/, klass);
    assert.match(report.steps[0], /Stop and assess/, klass);
    assert.match(report.conclusion, /BLOCKED/, klass);
  }
  // An unclassified crossed migration is treated as unknown, never assumed safe.
  const unclassified = checkRollbackCompatibility(base({ toMigration: 26 }));
  assert.equal(unclassified.status, 'BLOCKED');
  assert.deepEqual(
    unclassified.crossedMigrations.map((entry) => entry.class),
    ['unknown', 'unknown'],
  );
  assert.match(unclassified.reasons.join('\n'), /unclassified \(unknown\)/);
  // One blocking migration blocks even alongside additive ones.
  const mixed = checkRollbackCompatibility(
    base({ toMigration: 26, migrationClasses: ['0027=additive', '0028=destructive'] }),
  );
  assert.equal(mixed.status, 'BLOCKED');
  assert.equal(mixed.reasons.length, 1);
});

test('roll-forward target migration or version is refused as not a rollback', () => {
  const migration = checkRollbackCompatibility(base({ toMigration: 29 }));
  assert.equal(migration.status, 'BLOCKED');
  assert.match(migration.reasons.join('\n'), /roll-forward, not a rollback/);
  const version = checkRollbackCompatibility(base({ toVersion: '3.2.0' }));
  assert.equal(version.status, 'BLOCKED');
  assert.match(version.reasons.join('\n'), /roll-forward, not a rollback/);
  const prerelease = checkRollbackCompatibility(
    base({ fromVersion: '3.1.0-rc.1', toVersion: '3.1.0' }),
  );
  assert.equal(prerelease.status, 'BLOCKED');
});

test('migration classes accept array, Map and object forms deterministically', () => {
  const asArray = checkRollbackCompatibility(
    base({ toMigration: 26, migrationClasses: ['0028=additive', '0027=additive'] }),
  );
  const asMap = checkRollbackCompatibility(
    base({
      toMigration: 26,
      migrationClasses: new Map([
        ['0027', 'additive'],
        ['0028', 'additive'],
      ]),
    }),
  );
  const asObject = checkRollbackCompatibility(
    base({ toMigration: 26, migrationClasses: { 27: 'additive', 28: 'additive' } }),
  );
  assert.deepEqual(asMap, asArray);
  assert.deepEqual(
    asObject.crossedMigrations.map((entry) => entry.class),
    ['additive', 'additive'],
  );
  assert.equal(
    renderRollbackCompatibilityMarkdown(asArray),
    renderRollbackCompatibilityMarkdown(
      checkRollbackCompatibility(
        base({ toMigration: 26, migrationClasses: ['0027=additive', '0028=additive'] }),
      ),
    ),
  );
});

test('markdown renders verdict, crossed migrations, steps and limits', () => {
  const markdown = renderRollbackCompatibilityMarkdown(
    checkRollbackCompatibility(base({ toMigration: 27, migrationClasses: ['0028=additive'] })),
  );
  assert.match(markdown, /# CareerScope rollback compatibility check/);
  assert.match(markdown, /Status: \*\*COMPATIBLE WITH SCHEMA AHEAD\*\*/);
  assert.match(markdown, /Migrations crossed: 28 \(additive\)/);
  assert.match(markdown, /## Ordered steps/);
  assert.match(markdown, /1\. Record the running SHA/);
  assert.match(markdown, /## Limits/);
});

test('fail-closed on invalid versions, migration numbers and classes', () => {
  assert.throws(() => checkRollbackCompatibility(null), /must be an object/);
  assert.throws(() => checkRollbackCompatibility(base({ fromVersion: '3.1' })), /semantic version/);
  assert.throws(
    () => checkRollbackCompatibility(base({ toVersion: 'v3.0.0' })),
    /semantic version/,
  );
  assert.throws(() => checkRollbackCompatibility(base({ fromVersion: '' })), /semantic version/);
  assert.throws(() => checkRollbackCompatibility(base({ fromMigration: -1 })), /migration number/);
  assert.throws(() => checkRollbackCompatibility(base({ toMigration: 27.5 })), /migration number/);
  assert.throws(
    () => checkRollbackCompatibility(base({ toMigration: 'latest' })),
    /migration number/,
  );
  assert.throws(
    () => checkRollbackCompatibility(base({ toMigration: 27, migrationClasses: ['0028=safe'] })),
    /class must be one of/,
  );
  assert.throws(
    () => checkRollbackCompatibility(base({ toMigration: 27, migrationClasses: ['additive'] })),
    /must look like/,
  );
  assert.throws(
    () =>
      checkRollbackCompatibility(
        base({ toMigration: 27, migrationClasses: ['0028=additive', '28=additive'] }),
      ),
    /duplicate migration class/,
  );
  assert.throws(
    () =>
      checkRollbackCompatibility(base({ toMigration: 27, migrationClasses: ['0025=additive'] })),
    /does not cross/,
  );
  assert.throws(
    () => checkRollbackCompatibility(base({ toMigration: 27, migrationClasses: ['x=additive'] })),
    /tag is malformed/,
  );
});

test('CLI: exit 0 compatible, exit 1 BLOCKED with report, invalid writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rollback-check-'));
  const out = join(dir, 'report.json');
  const script = new URL('./check-rollback-compatibility.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const args = [
    '--from-version',
    '3.1.0',
    '--to-version',
    '3.0.0',
    '--from-migration',
    '0028',
    '--to-migration',
    '0027',
  ];

  const additive = run([...args, '--migration-class', '0028=additive']);
  assert.equal(additive.status, 0, additive.stderr);
  assert.equal(JSON.parse(additive.stdout).status, 'COMPATIBLE WITH SCHEMA AHEAD');

  const blocked = run([...args, '--migration-class', '0028=destructive', '--out', out]);
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).status, 'BLOCKED');

  const markdown = run([...args, '--migration-class', '0028=additive', '--format', 'markdown']);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(markdown.stdout, /# CareerScope rollback compatibility check/);

  const invalidOut = join(dir, 'invalid.json');
  const invalid = run([...args, '--migration-class', '0028=safe', '--out', invalidOut]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /FAIL .*class must be one of/);
  assert.equal(existsSync(invalidOut), false);

  assert.equal(run(['--from-version', '3.1.0']).status, 1);
  assert.equal(run([...args, '--bogus']).status, 1);
  assert.equal(run([...args, '--format', 'yaml']).status, 1);
  assert.equal(run([...args, '--migration-class']).status, 1);
});

test('classifies migration SQL conservatively, worst statement wins', () => {
  assert.equal(classifyMigrationSql('CREATE TABLE "t" ("id" uuid NOT NULL);'), 'additive');
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE "t" ("id" uuid NOT NULL); ALTER TABLE "t" ADD CONSTRAINT "t_fk" FOREIGN KEY ("id") REFERENCES "u" ("id");',
    ),
    'additive',
    'a constraint on a table created in the same migration is additive',
  );
  assert.equal(classifyMigrationSql('ALTER TABLE "users" ADD COLUMN "note" text;'), 'additive');
  assert.equal(
    classifyMigrationSql('ALTER TABLE "users" ADD COLUMN "note" text NOT NULL;'),
    'constraint',
    'a NOT NULL column without a default breaks older inserts',
  );
  assert.equal(
    classifyMigrationSql('ALTER TABLE "users" ADD CONSTRAINT "c" CHECK ("age" > 0);'),
    'constraint',
  );
  assert.equal(classifyMigrationSql('CREATE UNIQUE INDEX "i" ON "users" ("email");'), 'constraint');
  assert.equal(classifyMigrationSql('ALTER TABLE "users" DROP COLUMN "note";'), 'destructive');
  assert.equal(classifyMigrationSql('DROP TABLE "users";'), 'destructive');
  assert.equal(
    classifyMigrationSql('CREATE TABLE "t" ("id" uuid); VACUUM ANALYZE;'),
    'unknown',
    'an unrecognised statement is never guessed additive',
  );
  assert.equal(classifyMigrationSql('-- only a comment\n'), 'unknown');
});

test('migrations-dir derives classes and blocks operator misclassification', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rollback-migrations-'));
  writeFileSync(join(dir, '0029_additive.sql'), 'CREATE TABLE "t" ("id" uuid NOT NULL);');
  writeFileSync(join(dir, '0030_destructive.sql'), 'ALTER TABLE "users" DROP COLUMN "note";');

  const derived = checkRollbackCompatibility(
    base({ fromMigration: 29, toMigration: 28, migrationsDir: dir }),
  );
  assert.equal(derived.verdict, 'compatible-with-schema-ahead');
  assert.deepEqual(derived.crossedMigrations, [
    {
      migration: 29,
      tag: '0029_additive',
      class: 'additive',
      sqlClass: 'additive',
      source: 'sql',
    },
  ]);

  const misclassified = checkRollbackCompatibility(
    base({
      fromMigration: 30,
      toMigration: 29,
      migrationsDir: dir,
      migrationClasses: ['0030=additive'],
    }),
  );
  assert.equal(misclassified.verdict, 'blocked');
  assert.match(
    misclassified.reasons.join(' '),
    /classified additive by the operator but destructive by its SQL/,
  );

  assert.throws(
    () =>
      checkRollbackCompatibility(base({ fromMigration: 31, toMigration: 30, migrationsDir: dir })),
    /no migration SQL file for crossed migration 31/,
  );
});

test('classifier: multi-action ALTER, literal-hidden statements and upserts cannot pass as additive', () => {
  // Every action of a multi-action ALTER TABLE is classified, not just the first.
  assert.equal(
    classifyMigrationSql(
      'ALTER TABLE "users" ADD COLUMN "a" int, ALTER COLUMN "email" TYPE varchar(3);',
    ),
    'constraint',
  );
  assert.equal(
    classifyMigrationSql(
      'ALTER TABLE "users" ADD COLUMN "a" int, ADD CONSTRAINT "u" UNIQUE ("email");',
    ),
    'constraint',
  );
  assert.equal(
    classifyMigrationSql('ALTER TABLE "users" ADD COLUMN "a" int, DROP COLUMN "email";'),
    'destructive',
  );
  assert.equal(
    classifyMigrationSql('ALTER TABLE "users" ADD COLUMN "a" int, ADD COLUMN "b" text;'),
    'additive',
  );
  // A comment marker inside a string literal hides nothing after it.
  assert.equal(
    classifyMigrationSql('INSERT INTO "t" VALUES (\'--\'); DROP TABLE "users";'),
    'destructive',
  );
  assert.equal(
    classifyMigrationSql(
      'INSERT INTO "t" VALUES (\'/*\'); DROP TABLE "users"; INSERT INTO "t" VALUES (\'*/\');',
    ),
    'destructive',
  );
  assert.equal(classifyMigrationSql('INSERT INTO "t" VALUES (\'a;b\');'), 'additive');
  // A defaulted UNIQUE column breaks the second older insert.
  assert.equal(
    classifyMigrationSql('ALTER TABLE "users" ADD COLUMN "code" text DEFAULT \'x\' UNIQUE;'),
    'constraint',
  );
  // An upsert overwrites existing rows; schema-qualified names still resolve.
  assert.equal(
    classifyMigrationSql(
      'INSERT INTO "t" ("id") VALUES (1) ON CONFLICT ("id") DO UPDATE SET "id" = 2;',
    ),
    'constraint',
  );
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE "public"."t" ("id" uuid); ALTER TABLE "public"."t" ADD CONSTRAINT "c" CHECK ("id" IS NOT NULL);',
    ),
    'additive',
  );
  assert.equal(
    classifyMigrationSql('ALTER TABLE "public"."users" DROP COLUMN "email";'),
    'destructive',
  );
});

test('prerelease ordering follows SemVer, not lexical string order', () => {
  // rc.10 is ahead of rc.2 numerically, although "rc.10" < "rc.2" lexically.
  const rollForward = checkRollbackCompatibility(
    base({ fromVersion: '3.1.0-rc.2', toVersion: '3.1.0-rc.10' }),
  );
  assert.equal(rollForward.status, 'BLOCKED');
  assert.match(rollForward.reasons.join('\n'), /roll-forward, not a rollback/);
  const rollback = checkRollbackCompatibility(
    base({ fromVersion: '3.1.0-rc.10', toVersion: '3.1.0-rc.2' }),
  );
  assert.equal(rollback.status, 'COMPATIBLE');
  // Numeric identifiers compare numerically and rank below alphanumeric ones.
  assert.equal(
    checkRollbackCompatibility(base({ fromVersion: '3.1.0-10', toVersion: '3.1.0-2' })).status,
    'COMPATIBLE',
  );
  assert.equal(
    checkRollbackCompatibility(
      base({ fromVersion: '3.1.0-alpha.beta', toVersion: '3.1.0-alpha.1' }),
    ).status,
    'COMPATIBLE',
  );
  assert.equal(
    checkRollbackCompatibility(
      base({ fromVersion: '3.1.0-alpha.1', toVersion: '3.1.0-alpha.beta' }),
    ).status,
    'BLOCKED',
  );
  // A shorter identifier set ranks below a longer one with the same prefix.
  assert.equal(
    checkRollbackCompatibility(base({ fromVersion: '3.1.0-alpha.1', toVersion: '3.1.0-alpha' }))
      .status,
    'COMPATIBLE',
  );
  assert.equal(
    checkRollbackCompatibility(base({ fromVersion: '3.1.0-alpha', toVersion: '3.1.0-alpha.1' }))
      .status,
    'BLOCKED',
  );
  // Equal prereleases are neither direction.
  assert.equal(
    checkRollbackCompatibility(base({ fromVersion: '3.1.0-rc.10', toVersion: '3.1.0-rc.10' }))
      .status,
    'COMPATIBLE',
  );
});

test('malformed prerelease identifiers are rejected, never compared loosely', () => {
  for (const version of ['3.1.0-rc..1', '3.1.0-rc.', '3.1.0-.rc', '3.1.0-rc.01', '3.1.0-01']) {
    assert.throws(
      () => checkRollbackCompatibility(base({ fromVersion: version })),
      /semantic version/,
      version,
    );
  }
});

test('fresh-table classification is sequential and IF NOT EXISTS is not proof of freshness', () => {
  // IF NOT EXISTS may be a no-op on a pre-existing table, so later alters
  // must be classified as alters of an existing table.
  assert.equal(classifyMigrationSql('CREATE TABLE IF NOT EXISTS "t" ("id" uuid);'), 'additive');
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE IF NOT EXISTS "users" ("id" uuid); ALTER TABLE "users" DROP COLUMN "email";',
    ),
    'destructive',
  );
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE IF NOT EXISTS "users" ("id" uuid); ALTER TABLE "users" ADD CONSTRAINT "c" CHECK ("id" IS NOT NULL);',
    ),
    'constraint',
  );
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE IF NOT EXISTS "users" ("id" uuid); ALTER TABLE "users" ADD COLUMN "note" text;',
    ),
    'additive',
    'a nullable column stays additive even on a possibly pre-existing table',
  );
  // An alter that runs before the CREATE touches the pre-existing table,
  // even when the same migration creates a table of that name afterwards.
  assert.equal(
    classifyMigrationSql('ALTER TABLE "t" DROP COLUMN "email"; CREATE TABLE "t" ("id" uuid);'),
    'destructive',
  );
  assert.equal(
    classifyMigrationSql(
      'ALTER TABLE "t" ADD CONSTRAINT "c" CHECK ("id" IS NOT NULL); CREATE TABLE "t" ("id" uuid);',
    ),
    'constraint',
  );
  assert.equal(
    classifyMigrationSql('DROP TABLE "t"; CREATE TABLE "t" ("id" uuid);'),
    'destructive',
    'dropping then recreating is still destructive',
  );
  // The legitimate order stays additive, including a redundant IF NOT EXISTS
  // after a plain CREATE proved the table is fresh.
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE "t" ("id" uuid); CREATE TABLE IF NOT EXISTS "t" ("id" uuid); ALTER TABLE "t" DROP COLUMN "id";',
    ),
    'additive',
  );
  // Freshness is proven only for the exact qualified, case-resolved name.
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE "public"."t" ("id" uuid); ALTER TABLE "other"."t" DROP COLUMN "id";',
    ),
    'destructive',
  );
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE "t" ("id" uuid); ALTER TABLE "public"."t" DROP COLUMN "id";',
    ),
    'destructive',
    'an unqualified create does not prove a qualified alter hits the same table',
  );
  assert.equal(
    classifyMigrationSql('CREATE TABLE "T" ("id" uuid); ALTER TABLE t DROP COLUMN "id";'),
    'destructive',
    'a quoted mixed-case name is a different table from the folded unquoted name',
  );
  assert.equal(
    classifyMigrationSql('CREATE TABLE "t" ("id" uuid); ALTER TABLE t DROP COLUMN "id";'),
    'additive',
    'a quoted lower-case name matches the folded unquoted name',
  );
  // Renaming a fresh table moves freshness to the new name only.
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE "t" ("id" uuid); ALTER TABLE "t" RENAME TO "u"; ALTER TABLE "u" DROP COLUMN "id";',
    ),
    'additive',
  );
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE "t" ("id" uuid); ALTER TABLE "t" RENAME TO "u"; ALTER TABLE "t" DROP COLUMN "id";',
    ),
    'destructive',
  );
  // A second plain CREATE of the same table cannot have applied cleanly.
  assert.equal(
    classifyMigrationSql('CREATE TABLE "t" ("id" uuid); CREATE TABLE "t" ("id" uuid);'),
    'unknown',
  );
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE IF NOT EXISTS "t" ("id" uuid); CREATE TABLE "t" ("id" uuid);',
    ),
    'unknown',
  );
  // Attaching a new table to an existing one is not plain additive creation.
  assert.equal(
    classifyMigrationSql('CREATE TABLE "t" PARTITION OF "parent" FOR VALUES IN (1);'),
    'unknown',
  );
  assert.equal(
    classifyMigrationSql('CREATE TABLE "t" ("id" uuid) INHERITS ("parent");'),
    'unknown',
  );
  // RENAME cannot be combined with other ALTER actions, and ALTER TABLE
  // IF EXISTS is not a form this classifier can prove anything about.
  assert.equal(
    classifyMigrationSql(
      'CREATE TABLE "t" ("id" uuid); ALTER TABLE "t" ADD COLUMN "a" int, RENAME TO "u";',
    ),
    'unknown',
  );
  assert.equal(classifyMigrationSql('ALTER TABLE IF EXISTS "t" DROP COLUMN "id";'), 'unknown');
});

test('CLI: duplicate singleton flags and positional arguments are rejected', () => {
  const script = new URL('./check-rollback-compatibility.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const args = [
    '--from-version',
    '3.1.0',
    '--to-version',
    '3.0.0',
    '--from-migration',
    '0028',
    '--to-migration',
    '0028',
  ];
  assert.equal(run(args).status, 0);
  // A repeated --migration-class stays legitimate (it is the repeatable flag).
  assert.equal(
    run([
      '--from-version',
      '3.1.0',
      '--to-version',
      '3.0.0',
      '--from-migration',
      '0028',
      '--to-migration',
      '0026',
      '--migration-class',
      '0027=additive',
      '--migration-class',
      '0028=additive',
    ]).status,
    0,
  );
  for (const extra of [
    ['--from-version', '9.9.9'],
    ['--to-version', '9.9.9'],
    ['--from-migration', '1'],
    ['--to-migration', '1'],
    ['--format', 'json', '--format', 'markdown'],
    ['--migrations-dir', 'a', '--migrations-dir', 'b'],
    ['positional'],
    ['--'],
    ['-x'],
  ]) {
    const result = run([...args, ...extra]);
    assert.equal(result.status, 1, extra.join(' '));
    assert.match(result.stderr, /FAIL /, extra.join(' '));
    assert.equal(result.stdout, '', extra.join(' '));
  }
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getTableName, is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../../packages/core/src/schema.js';

// Owner roadmap Stage 01 item 1.04 / repository Foundations item 1.07: migrations, schema, journal and snapshot
// must describe the same database. Nothing here touches the project database: every test creates
// and drops its own fresh database on the PostgreSQL named by DATABASE_URL.

const root = fileURLToPath(new URL('../..', import.meta.url));
const migrationsFolder = join(root, 'migrations');
const baseline = '0000_initial_schema';

type Journal = {
  version: string;
  dialect: string;
  entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
};
type Snapshot = { id: string; prevId: string; version: string; dialect: string };

const tables = Object.values(schema as Record<string, unknown>).filter((value): value is PgTable =>
  is(value, PgTable),
);

async function freshDatabase<T>(run: (pool: pg.Pool) => Promise<T>) {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require DATABASE_URL');
  const url = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'Tests require local PostgreSQL');
  const admin = new pg.Pool({ connectionString: configured, max: 1 });
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.href, max: 2 });
  try {
    return await run(pool);
  } finally {
    await pool.end();
    await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
  }
}

async function readJson<T>(path: string) {
  return JSON.parse(await readFile(path, 'utf8')) as T;
}

async function readJournal() {
  return readJson<Journal>(join(migrationsFolder, 'meta', '_journal.json'));
}

/** Applies the given journal entries in order, exactly as written, statement by statement, without the Drizzle migrator. */
async function applyEntries(pool: pg.Pool, entries: Journal['entries']) {
  let applied = 0;
  for (const entry of entries) {
    const sql = await readFile(join(migrationsFolder, `${entry.tag}.sql`), 'utf8');
    const statements = sql
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean);
    assert.ok(statements.length > 0, `${entry.tag}: no statements`);
    for (const statement of statements) await pool.query(statement);
    applied += statements.length;
  }
  return applied;
}

/** Applies every journal entry in journal order. */
async function applyJournal(pool: pg.Pool) {
  const journal = await readJournal();
  return applyEntries(pool, journal.entries);
}

/** PostgreSQL truncates identifiers to 63 bytes, so generated names longer than that are stored cut. */
const identifier = (name: string) => name.slice(0, 63);

const normaliseType = (type: string) =>
  type
    .replace(/^character varying/, 'varchar')
    .replace(/^bigserial$/, 'bigint')
    .replace(/^serial$/, 'integer')
    .replace(/\s+/g, ' ')
    .trim();

test('the Drizzle schema declares a full set of uniquely named tables', () => {
  assert.ok(tables.length >= 25, `expected the full schema, found ${tables.length} tables`);
  const names = tables.map((table) => getTableName(table));
  assert.equal(new Set(names).size, names.length, 'table names must be unique');
});

test('every journal entry applies in order to a fresh database and the end state matches schema.ts', async () => {
  await freshDatabase(async (pool) => {
    await applyJournal(pool);

    const present = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    const actualTables = new Set(present.rows.map((row) => row.table_name));
    const expectedTables = new Set(tables.map((table) => getTableName(table)));
    assert.deepEqual(
      [...expectedTables].filter((name) => !actualTables.has(name)),
      [],
      'every table in schema.ts must exist after the migration',
    );
    assert.deepEqual(
      [...actualTables].filter((name) => !expectedTables.has(name)),
      [],
      'the migration must not create tables that schema.ts does not declare',
    );

    for (const table of tables) {
      const config = getTableConfig(table);
      const name = config.name;

      const columns = await pool.query<{ name: string; type: string; notnull: boolean }>(
        `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS notnull
         FROM pg_attribute a WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
        [`public.${name}`],
      );
      const actual = new Map(columns.rows.map((row) => [row.name, row]));
      assert.deepEqual(
        [...actual.keys()].sort(),
        config.columns.map((column) => column.name).sort(),
        `${name}: column set`,
      );
      for (const column of config.columns) {
        const live = actual.get(column.name)!;
        assert.equal(
          normaliseType(live.type),
          normaliseType(column.getSQLType()),
          `${name}.${column.name}: type`,
        );
        // A primary key column is NOT NULL in the database even when the builder omits it.
        assert.equal(
          live.notnull,
          column.notNull || column.primary,
          `${name}.${column.name}: nullability`,
        );
      }

      const indexes = await pool.query<{ name: string; is_unique: boolean }>(
        `SELECT c.relname AS name, i.indisunique AS is_unique
         FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
         WHERE i.indrelid = $1::regclass AND NOT i.indisprimary`,
        [`public.${name}`],
      );
      const declaredIndexes = config.indexes.map((index) => index.config);
      // Column-level .unique() lives on the column, table-level unique() on the config.
      const declaredUniques = [
        ...config.uniqueConstraints.map((constraint) => constraint.name ?? constraint.getName()),
        ...config.columns
          .filter((column) => column.isUnique)
          .map((column) => column.uniqueName ?? `${name}_${column.name}_unique`),
      ];
      for (const index of declaredIndexes) {
        const live = indexes.rows.find((row) => row.name === identifier(index.name ?? ''));
        assert.ok(live, `${name}: index ${index.name} must exist`);
        assert.equal(
          live.is_unique,
          Boolean(index.unique),
          `${name}: index ${index.name} uniqueness`,
        );
      }
      for (const unique of declaredUniques) {
        assert.ok(
          indexes.rows.some((row) => row.name === identifier(unique ?? '') && row.is_unique),
          `${name}: unique constraint ${unique} must exist`,
        );
      }
      assert.equal(
        indexes.rows.length,
        declaredIndexes.length + declaredUniques.length,
        `${name}: the database has an index schema.ts does not declare`,
      );

      const constraints = await pool.query<{ name: string; type: string }>(
        `SELECT conname AS name, contype AS type FROM pg_constraint WHERE conrelid = $1::regclass`,
        [`public.${name}`],
      );
      for (const foreignKey of config.foreignKeys) {
        const fkName = identifier(foreignKey.getName());
        assert.ok(
          constraints.rows.some((row) => row.name === fkName && row.type === 'f'),
          `${name}: foreign key ${fkName} must exist`,
        );
      }
      assert.equal(
        constraints.rows.filter((row) => row.type === 'f').length,
        config.foreignKeys.length,
        `${name}: foreign key count`,
      );
      for (const check of config.checks) {
        assert.ok(
          constraints.rows.some((row) => row.name === identifier(check.name) && row.type === 'c'),
          `${name}: check constraint ${check.name} must exist`,
        );
      }
      assert.equal(
        constraints.rows.filter((row) => row.type === 'c').length,
        config.checks.length,
        `${name}: check constraint count`,
      );
      const hasPrimaryKey =
        config.primaryKeys.length > 0 || config.columns.some((column) => column.primary);
      assert.equal(
        constraints.rows.some((row) => row.type === 'p'),
        hasPrimaryKey,
        `${name}: primary key presence`,
      );
    }
  });
});

test('drizzle-orm migrate() on a fresh database records exactly the journal entries and is repeatable', async () => {
  const journal = await readJson<Journal>(join(migrationsFolder, 'meta', '_journal.json'));
  await freshDatabase(async (pool) => {
    const db = drizzle({ client: pool, schema });
    await migrate(db, { migrationsFolder });
    await migrate(db, { migrationsFolder });
    const applied = await pool.query<{ count: string }>(
      'SELECT count(*) FROM drizzle.__drizzle_migrations',
    );
    assert.equal(Number(applied.rows[0]!.count), journal.entries.length);
    const present = await pool.query<{ count: string }>(
      `SELECT count(*) FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    assert.equal(Number(present.rows[0]!.count), tables.length);
  });
});

// Current journal entries are applied one at a time so this test proves earlier data survives each later migration.
// If a later migration renames or drops users, update the seed below deliberately.
test(
  'rows written under earlier migrations survive every later migration',
  { todo: (await readJournal()).entries.length < 2 && 'only one migration exists yet' },
  async () => {
    const journal = await readJournal();
    if (journal.entries.length < 2) return;
    await freshDatabase(async (pool) => {
      const id = randomUUID();
      const email = `${id}@example.test`;
      // State at the first migration, plus a row only that migration's schema knew about.
      await applyEntries(pool, journal.entries.slice(0, 1));
      await pool.query(
        `INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'synthetic')`,
        [id, email],
      );
      // Each later migration is applied on its own, and the row must still be there after each one.
      for (const entry of journal.entries.slice(1)) {
        await applyEntries(pool, [entry]);
        const survivor = await pool.query<{ email: string }>(
          'SELECT email FROM users WHERE id = $1',
          [id],
        );
        assert.equal(survivor.rows[0]?.email, email, `${entry.tag} must not lose earlier data`);
      }
    });
  },
);

test('resume version group counters backfill the next number from existing uploads', async () => {
  const journal = await readJournal();
  const groupId = randomUUID();
  const secondId = randomUUID();
  await freshDatabase(async (pool) => {
    await applyEntries(pool, journal.entries.slice(0, 6));
    const ownerId = randomUUID();
    await pool.query(`INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'synthetic')`, [
      ownerId,
      `${ownerId}@example.test`,
    ]);
    await pool.query(
      `INSERT INTO resume_uploads
       (id, owner_id, idempotency_key, bucket, sha256, bytes, content_type, target_role, version_group_id, version_number)
       VALUES
       ($1, $3, 'migration-version-one', 'synthetic-resumes', $4, 100, 'application/pdf', 'Data Analyst', $1, 1),
       ($2, $3, 'migration-version-four', 'synthetic-resumes', $4, 100, 'application/pdf', 'Data Analyst', $1, 4)`,
      [groupId, secondId, ownerId, 'a'.repeat(64)],
    );
    await applyEntries(pool, [journal.entries[6]!]);
    const counter = await pool.query<{ nextVersionNumber: number }>(
      `SELECT next_version_number AS "nextVersionNumber" FROM resume_version_groups
       WHERE owner_id = $1 AND id = $2`,
      [ownerId, groupId],
    );
    assert.equal(counter.rows[0]?.nextVersionNumber, 5);
  });
});

test('schema.ts produces no diff against the committed snapshot', async () => {
  const snapshots = (await readdir(join(migrationsFolder, 'meta')))
    .filter((file) => file.endsWith('_snapshot.json'))
    .sort();
  const latest = snapshots.at(-1);
  assert.ok(latest, 'a snapshot must exist');
  const previous = await readJson<Snapshot>(join(migrationsFolder, 'meta', latest));
  const current = generateDrizzleJson(schema, previous.id);
  const statements = await generateMigration(
    previous as unknown as Parameters<typeof generateMigration>[0],
    current,
  );
  assert.deepEqual(
    statements,
    [],
    'schema.ts differs from the latest snapshot: run npm run db:generate and commit the migration',
  );
});

test('drizzle-kit check passes', () => {
  const result = spawnSync(
    process.execPath,
    [join(root, 'node_modules', 'drizzle-kit', 'bin.cjs'), 'check'],
    { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } },
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /Everything/);
});

test('journal, SQL files and snapshots are consistent', async () => {
  const journal = await readJson<Journal>(join(migrationsFolder, 'meta', '_journal.json'));
  assert.equal(journal.dialect, 'postgresql');
  assert.ok(journal.entries.length >= 1);
  journal.entries.forEach((entry, index) => {
    assert.equal(entry.idx, index, 'journal indexes are contiguous from zero');
    assert.equal(entry.version, journal.version);
    assert.equal(entry.breakpoints, true);
    assert.match(entry.tag, new RegExp(`^${String(index).padStart(4, '0')}_[a-z0-9_]+$`));
    if (index > 0) {
      assert.ok(entry.when > journal.entries[index - 1]!.when, 'journal timestamps increase');
    }
  });
  assert.equal(journal.entries[0]!.tag, baseline);

  const files = await readdir(migrationsFolder);
  const sqlFiles = files.filter((file) => file.endsWith('.sql')).sort();
  assert.deepEqual(
    sqlFiles,
    journal.entries.map((entry) => `${entry.tag}.sql`),
    'every SQL file is journalled and every journal entry has a SQL file',
  );
  const snapshotFiles = (await readdir(join(migrationsFolder, 'meta')))
    .filter((file) => file.endsWith('_snapshot.json'))
    .sort();
  assert.deepEqual(
    snapshotFiles,
    journal.entries.map((entry) => `${entry.tag.slice(0, 4)}_snapshot.json`),
    'every journal entry has exactly one snapshot',
  );

  let previousId = '00000000-0000-0000-0000-000000000000';
  const seen = new Set<string>();
  for (const file of snapshotFiles) {
    const snapshot = await readJson<Snapshot>(join(migrationsFolder, 'meta', file));
    assert.equal(snapshot.version, journal.version, `${file}: version`);
    assert.equal(snapshot.dialect, journal.dialect, `${file}: dialect`);
    assert.equal(snapshot.prevId, previousId, `${file}: prevId must chain from the previous one`);
    assert.ok(!seen.has(snapshot.id), `${file}: snapshot ids are unique`);
    seen.add(snapshot.id);
    previousId = snapshot.id;
  }
});

test('search outcome storage accepts six validated sources and rejects oversized arrays', async () => {
  await freshDatabase(async (pool) => {
    await applyJournal(pool);
    const ownerId = randomUUID();
    const runId = randomUUID();
    const sources = ['remoteok', 'himalayas', 'greenhouse', 'lever', 'ashby', 'workable'];
    const outcomes = sources.map((source) => ({
      source,
      status: 'completed',
      accepted: 1,
      limited: false,
      errorCode: null,
    }));
    await pool.query('INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)', [
      ownerId,
      ownerId + '@example.test',
      'synthetic',
    ]);
    await pool.query(
      "INSERT INTO search_runs (id, owner_id, request, request_hash, idempotency_key) VALUES ($1, $2, $3::jsonb, 'synthetic', 'six-source-boundary')",
      [runId, ownerId, JSON.stringify({ query: 'React', origin: 'manual', sources })],
    );
    await pool.query('UPDATE search_runs SET source_outcomes = $1::jsonb WHERE id = $2', [
      JSON.stringify(outcomes),
      runId,
    ]);
    const saved = await pool.query<{ source_outcomes: unknown }>(
      'SELECT source_outcomes FROM search_runs WHERE id = $1',
      [runId],
    );
    assert.deepEqual(saved.rows[0]?.source_outcomes, outcomes);
    await assert.rejects(
      pool.query('UPDATE search_runs SET source_outcomes = $1::jsonb WHERE id = $2', [
        JSON.stringify([...outcomes, outcomes[0]]),
        runId,
      ]),
      { code: '23514', constraint: 'search_outcomes_bounded' },
    );
  });
});

test('recovery-email uniqueness migration clears claimed and duplicate recovery addresses', async () => {
  const journal = await readJournal();
  const entry = journal.entries.find((candidate) =>
    candidate.tag.endsWith('_recovery_email_uniqueness'),
  );
  assert.ok(entry, 'the recovery-email uniqueness migration is journalled');
  await freshDatabase(async (pool) => {
    await applyEntries(pool, journal.entries.slice(0, entry.idx));
    const insert = (email: string, recoveryEmail: string | null, verifiedHoursAgo: number) =>
      pool.query(
        `INSERT INTO users (id, email, password_hash, recovery_email, recovery_email_verified_at)
         VALUES ($1, $2, 'synthetic', $3, now() - ($4::int * interval '1 hour'))`,
        [randomUUID(), email, recoveryEmail, verifiedHoursAgo],
      );
    // A recovery address that another account has since claimed as its sign-in address, a
    // recovery address equal to the account's own sign-in address, and two accounts sharing one
    // recovery address (the earlier confirmation keeps it).
    await insert('victim@example.test', 'claimed@example.test', 100);
    await insert('claimed@example.test', null, 100);
    await insert('self@example.test', 'self@example.test', 100);
    await insert('earlier@example.test', 'shared@example.test', 100);
    await insert('later@example.test', 'SHARED@example.test', 50);
    await insert('untouched@example.test', 'fine@example.test', 100);

    await applyEntries(pool, [entry]);

    const rows = await pool.query<{ email: string; recovery_email: string | null }>(
      'SELECT email, recovery_email FROM users ORDER BY email',
    );
    assert.deepEqual(rows.rows, [
      { email: 'claimed@example.test', recovery_email: null },
      { email: 'earlier@example.test', recovery_email: 'shared@example.test' },
      { email: 'later@example.test', recovery_email: null },
      { email: 'self@example.test', recovery_email: null },
      { email: 'untouched@example.test', recovery_email: 'fine@example.test' },
      { email: 'victim@example.test', recovery_email: null },
    ]);
    // The unique index and check constraint now refuse both shapes directly.
    await assert.rejects(
      pool.query(
        "UPDATE users SET recovery_email = 'FINE@example.test' WHERE email = 'later@example.test'",
      ),
      { code: '23505' },
    );
    await assert.rejects(
      pool.query("UPDATE users SET recovery_email = email WHERE email = 'later@example.test'"),
      { code: '23514' },
    );
  });
});

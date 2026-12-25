// Rollback / version-compatibility checker (Stage 21, item 21.14).
// Pure, deterministic check of one proposed code rollback against the rules
// in docs/operations/ROLLBACK.md: migrations are forward-only and there are
// no down migrations, so rolling code back leaves the schema ahead of the
// code. Crossing only additive migrations is compatible with that warning;
// crossing a destructive, constraint-changing or unclassified migration is
// BLOCKED (stop and assess, exit 1); the same migration on both sides is
// compatible; a target migration or version ahead of the running one is a
// roll-forward, not a rollback, and is refused as BLOCKED. The checker
// creates nothing and runs no network, Docker or SSH command: it only
// reports the verdict, the ordered rollback steps and the honest limits.
// No live rollback has been exercised on the deployed VM.
// Usage: node scripts/release/check-rollback-compatibility.mjs
//          --from-version <x.y.z> --to-version <x.y.z>
//          --from-migration <n> --to-migration <n>
//          [--migration-class <tag>=additive|destructive|constraint|unknown]...
//          [--migrations-dir <dir>] [--format json|markdown] [--out <file>]
// With --migrations-dir, each crossed migration's class is also derived
// from its SQL file (NNNN_*.sql) in that directory: a derived class fills
// in a missing operator class, and an operator class that disagrees with
// the SQL is BLOCKED as a misclassification instead of being trusted.
// Exit 0 when compatible, 1 when BLOCKED or the input is invalid. Invalid
// input writes nothing; a BLOCKED verdict still prints/writes its report.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const MIGRATION_CLASSES = ['additive', 'destructive', 'constraint', 'unknown'];

// Strict SemVer: prerelease identifiers are dot-separated, never empty, and
// numeric identifiers carry no leading zeroes (SemVer 2.0.0, item 9).
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/;

function parseVersion(value, field) {
  const text = typeof value === 'string' ? value.trim() : '';
  const match = SEMVER.exec(text);
  if (!match) throw new Error(`${field} must be a semantic version (x.y.z): ${value}`);
  return {
    text,
    parts: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split('.') : null,
  };
}

function compareVersions(a, b) {
  for (let index = 0; index < 3; index += 1) {
    if (a.parts[index] !== b.parts[index]) return a.parts[index] - b.parts[index];
  }
  if (a.prerelease === null || b.prerelease === null) {
    if (a.prerelease === b.prerelease) return 0;
    return a.prerelease === null ? 1 : -1;
  }
  // SemVer 2.0.0 item 11.4: compare identifier by identifier; numeric
  // identifiers compare numerically (rc.2 < rc.10, never lexically) and
  // rank below alphanumeric ones; a shorter set ranks below a longer set
  // with the same prefix.
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const left = a.prerelease[index];
    const right = b.prerelease[index];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    if (left === right) continue;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) return BigInt(left) < BigInt(right) ? -1 : 1;
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return left < right ? -1 : 1;
  }
  return 0;
}

function parseMigration(value, field) {
  const text =
    typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (!/^\d+$/.test(text))
    throw new Error(`${field} must be a non-negative migration number: ${value}`);
  return Number(text);
}

// Accepts "0025=additive", "0025_recruiter_messages=additive" or
// { migration, class } entries, as an array, a Map or a plain object.
function normalizeMigrationClasses(input, crossed) {
  const entries = [];
  if (input === undefined || input === null) {
    // No classes supplied: every crossed migration is unclassified.
  } else if (Array.isArray(input)) {
    for (const entry of input) {
      if (typeof entry === 'string') {
        const separator = entry.lastIndexOf('=');
        if (separator <= 0)
          throw new Error(`migration class must look like <tag>=<class>: ${entry}`);
        entries.push({
          tag: entry.slice(0, separator).trim(),
          class: entry.slice(separator + 1).trim(),
        });
      } else if (entry && typeof entry === 'object') {
        entries.push({ tag: entry.migration ?? entry.tag, class: entry.class });
      } else {
        throw new Error(`migration class entry is malformed: ${entry}`);
      }
    }
  } else if (input instanceof Map) {
    for (const [tag, klass] of input) entries.push({ tag, class: klass });
  } else if (typeof input === 'object') {
    for (const [tag, klass] of Object.entries(input)) entries.push({ tag, class: klass });
  } else {
    throw new Error('migration classes must be an array, Map or object');
  }

  const byMigration = new Map();
  for (const entry of entries) {
    const tag =
      typeof entry.tag === 'number'
        ? String(entry.tag)
        : typeof entry.tag === 'string'
          ? entry.tag.trim()
          : '';
    const match = /^(\d+)(?:_[0-9A-Za-z_]+)?$/.exec(tag);
    if (!match) throw new Error(`migration class tag is malformed: ${entry.tag}`);
    const migration = Number(match[1]);
    if (!MIGRATION_CLASSES.includes(entry.class))
      throw new Error(
        `migration ${tag}: class must be one of ${MIGRATION_CLASSES.join('|')}: ${entry.class}`,
      );
    if (byMigration.has(migration))
      throw new Error(`duplicate migration class for migration ${migration}`);
    if (!crossed.includes(migration))
      throw new Error(
        `migration class supplied for migration ${migration}, which this rollback does not cross`,
      );
    byMigration.set(migration, { migration, tag, class: entry.class });
  }
  return crossed.map(
    (migration) => byMigration.get(migration) ?? { migration, tag: null, class: 'unknown' },
  );
}

const CLASS_SEVERITY = { additive: 0, unknown: 1, constraint: 2, destructive: 3 };

/**
 * Blanks comments and string-literal contents, respecting SQL quoting, so a
 * comment marker or semicolon inside a literal (`INSERT ... VALUES ('--')`)
 * can neither hide the statement after it nor be mistaken for syntax.
 * Single-quoted and dollar-quoted literals become `''`; double-quoted
 * identifiers are kept (they name tables and columns).
 */
function blankSqlLiterals(sql) {
  let output = '';
  let index = 0;
  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if (char === '-' && next === '-') {
      while (index < sql.length && sql[index] !== '\n') index += 1;
      output += ' ';
    } else if (char === '/' && next === '*') {
      const end = sql.indexOf('*/', index + 2);
      index = end === -1 ? sql.length : end + 2;
      output += ' ';
    } else if (char === "'") {
      index += 1;
      while (index < sql.length) {
        if (sql[index] === "'" && sql[index + 1] === "'") index += 2;
        else if (sql[index] === "'") {
          index += 1;
          break;
        } else index += 1;
      }
      output += "''";
    } else if (char === '"') {
      const start = index;
      index += 1;
      while (index < sql.length) {
        if (sql[index] === '"' && sql[index + 1] === '"') index += 2;
        else if (sql[index] === '"') {
          index += 1;
          break;
        } else index += 1;
      }
      output += sql.slice(start, index);
    } else if (char === '$') {
      const tag = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(index))?.[0];
      if (tag) {
        const end = sql.indexOf(tag, index + tag.length);
        index = end === -1 ? sql.length : end + tag.length;
        output += "''";
      } else {
        output += char;
        index += 1;
      }
    } else {
      output += char;
      index += 1;
    }
  }
  return output;
}

/** Splits an ALTER TABLE action list on top-level commas (multi-action form). */
function splitAlterActions(rest) {
  const actions = [];
  let depth = 0;
  let current = '';
  for (const char of rest) {
    if (char === '(') depth += 1;
    else if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) {
      actions.push(current.trim());
      current = '';
    } else current += char;
  }
  if (current.trim()) actions.push(current.trim());
  return actions;
}

const IDENTIFIER = String.raw`(?:"(?:[^"]|"")+"|[A-Za-z0-9_$]+)`;
const QUALIFIED_NAME = String.raw`(${IDENTIFIER})(?:\s*\.\s*(${IDENTIFIER}))?`;

/**
 * Identity key for a possibly schema-qualified table name, following
 * PostgreSQL identifier rules: quoted identifiers keep their case,
 * unquoted ones fold to lower case. An unqualified name is deliberately
 * NOT the same key as a qualified one: without knowing the search_path,
 * `t` cannot be proven to be `public.t`, so freshness never transfers
 * between the two spellings.
 */
function tableKey(first, second) {
  const normalize = (token) =>
    token.startsWith('"') ? token.slice(1, -1).replaceAll('""', '"') : token.toLowerCase();
  return second === undefined
    ? JSON.stringify([null, normalize(first)])
    : JSON.stringify([normalize(first), normalize(second)]);
}

/**
 * Derives a migration class from its SQL, conservatively: the worst
 * statement wins. Destructive statements remove or rename schema or data;
 * constraint statements tighten what existing rows and older code may
 * write; additive statements only create new schema or nullable/defaulted
 * columns. Anything unrecognised is unknown, never guessed additive.
 * Constraints and columns on a table created earlier in the same migration
 * are additive: no older code has ever written to that table. Freshness is
 * tracked sequentially, statement by statement: an ALTER that runs before
 * its table's CREATE touches the pre-existing table, and CREATE TABLE
 * IF NOT EXISTS proves nothing (it is a no-op when the table already
 * exists), so neither earns the fresh-table treatment. Every action of a
 * multi-action ALTER TABLE is classified, so an additive first action
 * cannot wave through a destructive or constraining later one.
 */
export function classifyMigrationSql(sql) {
  const statements = blankSqlLiterals(String(sql))
    .split(';')
    .map((statement) => statement.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (statements.length === 0) return 'unknown';
  const freshTables = new Set();
  const maybeExistingTables = new Set();
  let worst = 'additive';
  const raise = (klass) => {
    if (CLASS_SEVERITY[klass] > CLASS_SEVERITY[worst]) worst = klass;
  };
  for (const statement of statements) {
    const createTable = new RegExp(
      String.raw`^CREATE TABLE (IF NOT EXISTS )?${QUALIFIED_NAME}(?=\s|\(|$)(.*)$`,
      'i',
    ).exec(statement);
    const alterTable = new RegExp(
      String.raw`^ALTER TABLE (?:ONLY )?${QUALIFIED_NAME}\s+(.*)$`,
      'i',
    ).exec(statement);
    if (/^DROP (TABLE|COLUMN|INDEX|TYPE|SCHEMA|VIEW|SEQUENCE)\b/i.test(statement)) {
      raise('destructive');
      const dropped = new RegExp(
        String.raw`^DROP TABLE (?:IF EXISTS )?${QUALIFIED_NAME}(?=\s|,|$)`,
        'i',
      ).exec(statement);
      if (dropped) {
        const key = tableKey(dropped[1], dropped[2]);
        freshTables.delete(key);
        maybeExistingTables.delete(key);
      }
    } else if (/^TRUNCATE\b/i.test(statement) || /^DELETE FROM\b/i.test(statement))
      raise('destructive');
    else if (createTable) {
      const [, ifNotExists, first, second, rest] = createTable;
      const key = tableKey(first, second);
      if (/^\s*PARTITION OF\b/i.test(rest) || /\)\s*INHERITS\s*\(/i.test(rest)) {
        // Attaching the new table to an existing parent can change what
        // older code reads and writes through that parent.
        raise('unknown');
        if (!freshTables.has(key)) maybeExistingTables.add(key);
      } else if (ifNotExists) {
        raise('additive');
        if (!freshTables.has(key)) maybeExistingTables.add(key);
      } else if (freshTables.has(key) || maybeExistingTables.has(key)) {
        // A plain CREATE of a table this migration already created (or may
        // have found existing) cannot have applied cleanly; never guess.
        raise('unknown');
      } else {
        freshTables.add(key);
        raise('additive');
      }
    } else if (/^CREATE TABLE\b/i.test(statement)) raise('unknown');
    else if (alterTable) {
      const [, first, second, rest] = alterTable;
      const key = tableKey(first, second);
      const fresh = freshTables.has(key);
      const actions = splitAlterActions(rest);
      for (const action of actions) {
        const renameTo = new RegExp(String.raw`^RENAME TO (${IDENTIFIER})$`, 'i').exec(action);
        if (/^DROP COLUMN\b/i.test(action)) raise(fresh ? 'additive' : 'destructive');
        else if (/^DROP CONSTRAINT\b/i.test(action)) raise(fresh ? 'additive' : 'constraint');
        else if (renameTo) {
          if (actions.length > 1) raise('unknown');
          else if (!fresh) raise('destructive');
          else {
            // Renaming a fresh table moves its freshness to the new name
            // (same schema); the old name proves nothing afterwards.
            const [schema] = JSON.parse(key);
            const targetKey = JSON.stringify([
              schema,
              renameTo[1].startsWith('"')
                ? renameTo[1].slice(1, -1).replaceAll('""', '"')
                : renameTo[1].toLowerCase(),
            ]);
            if (
              targetKey !== key &&
              (freshTables.has(targetKey) || maybeExistingTables.has(targetKey))
            )
              raise('unknown');
            else {
              freshTables.delete(key);
              freshTables.add(targetKey);
              raise('additive');
            }
          }
        } else if (/^RENAME\b/i.test(action)) raise(fresh ? 'additive' : 'destructive');
        else if (/^ADD COLUMN\b/i.test(action)) {
          const notNullNoDefault = /\bNOT NULL\b/i.test(action) && !/\bDEFAULT\b/i.test(action);
          // A UNIQUE / PRIMARY KEY column constrains older inserts too: with a
          // default every older insert writes the same value and the second
          // one violates the constraint.
          const unique = /\bUNIQUE\b|\bPRIMARY KEY\b/i.test(action);
          raise(fresh || (!notNullNoDefault && !unique) ? 'additive' : 'constraint');
        } else if (/^ADD (CONSTRAINT|PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY)\b/i.test(action))
          raise(fresh ? 'additive' : 'constraint');
        else if (/^ALTER COLUMN\b/i.test(action))
          raise(
            fresh || /\bDROP NOT NULL\b|\bDROP DEFAULT\b/i.test(action) ? 'additive' : 'constraint',
          );
        else if (/^(ENABLE|DISABLE) ROW LEVEL SECURITY\b/i.test(action)) raise('constraint');
        else raise('unknown');
      }
    } else if (/^CREATE UNIQUE INDEX\b/i.test(statement)) raise('constraint');
    else if (/^INSERT INTO\b/i.test(statement))
      // An upsert overwrites existing rows; a plain insert only adds.
      raise(/\bON CONFLICT\b[\s\S]*\bDO UPDATE\b/i.test(statement) ? 'constraint' : 'additive');
    else if (
      /^CREATE (INDEX|TYPE|EXTENSION|SCHEMA|SEQUENCE|VIEW)\b/i.test(statement) ||
      /^(BEGIN|COMMIT)\b/i.test(statement)
    )
      raise('additive');
    else raise('unknown');
  }
  return worst;
}

/** Reads NNNN_*.sql files from a migrations directory into derived classes. */
export function migrationClassesFromDirectory(directory, crossed) {
  const derived = new Map();
  const files = readdirSync(directory).filter((name) => /^\d+_.*\.sql$/.test(name));
  for (const migration of crossed) {
    const file = files.find((name) => Number(name.split('_')[0]) === migration);
    if (!file)
      throw new Error(`no migration SQL file for crossed migration ${migration} in ${directory}`);
    derived.set(migration, {
      migration,
      tag: file.replace(/\.sql$/, ''),
      class: classifyMigrationSql(readFileSync(join(directory, file), 'utf8')),
    });
  }
  return derived;
}

const LIMITS = [
  'No live rollback has been exercised on the deployed VM, so this is a ' +
    'documented, locally checked procedure only.',
  'Without --migrations-dir, migration classes are supplied by the operator and are ' +
    'not verified against the migration SQL; with it, classes are derived from the SQL ' +
    'by a conservative statement classifier, not by executing the migration.',
  'Migrations are forward-only and there are no down migrations: this checker never ' +
    'reverses a schema change.',
  'The checker creates nothing and runs no network, Docker or SSH command; carrying ' +
    'out the steps remains a manual, owner-approved operation.',
];

function stepsFor(verdict) {
  const snapshot =
    'Before any schema surgery, take a snapshot (pg_dump with umask 077 so the dump is ' +
    'mode 0600); it contains personal data in plaintext, so encrypt it or delete it ' +
    'when no longer needed and never copy it off the host unencrypted.';
  if (verdict === 'blocked') {
    return [
      'Stop and assess: do not redeploy the older code across this schema change.',
      'Record the running SHA with the provenance check; it is what a later roll-forward returns to.',
      snapshot,
      'Decide a fix-forward or a manually assessed schema plan with owner approval; there is no automated path.',
      'Re-run this checker only if the target version or migration changes.',
    ];
  }
  return [
    'Record the running SHA with the provenance check; it is what you roll forward to if the rollback makes things worse.',
    'Enable maintenance mode for the rollback window.',
    snapshot,
    'Redeploy the older SHA exactly as in the deployment procedure (rebuild from the older commit if its image is gone; never prune older images).',
    'Verify provenance and health: provenance agreement for the target SHA, firewall check, /api/health, and live-origin cookie/CSRF/proxy headers.',
    'Disable maintenance mode only after verification passes.',
  ];
}

/**
 * Checks one proposed rollback. `from` is the running release, `to` is the
 * older target. Throws on invalid versions, migration numbers or classes;
 * returns a BLOCKED verdict (rather than throwing) for a well-formed but
 * unsafe or roll-forward request.
 */
export function checkRollbackCompatibility(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('rollback check input must be an object');
  const fromVersion = parseVersion(input.fromVersion, 'from-version');
  const toVersion = parseVersion(input.toVersion, 'to-version');
  const fromMigration = parseMigration(input.fromMigration, 'from-migration');
  const toMigration = parseMigration(input.toMigration, 'to-migration');

  const crossedNumbers = [];
  for (let migration = toMigration + 1; migration <= fromMigration; migration += 1)
    crossedNumbers.push(migration);
  const crossedMigrations = normalizeMigrationClasses(input.migrationClasses, crossedNumbers);
  // SQL-derived classes fill gaps and veto operator misclassification: a
  // class the operator supplied that disagrees with the migration SQL is
  // never trusted, because that disagreement is exactly how a destructive
  // migration gets waved through as additive.
  const misclassified = [];
  if (input.migrationsDir !== undefined && input.migrationsDir !== null) {
    const derived = migrationClassesFromDirectory(String(input.migrationsDir), crossedNumbers);
    for (const entry of crossedMigrations) {
      const fromSql = derived.get(entry.migration);
      entry.sqlClass = fromSql.class;
      entry.tag = entry.tag ?? fromSql.tag;
      if (entry.class === 'unknown') {
        entry.class = fromSql.class;
        entry.source = 'sql';
      } else {
        entry.source = 'operator';
        if (entry.class !== fromSql.class) misclassified.push(entry);
      }
    }
  }

  const reasons = [];
  const warnings = [];
  let verdict;
  if (toMigration > fromMigration) {
    verdict = 'blocked';
    reasons.push(
      `target migration ${toMigration} is ahead of running migration ${fromMigration}: ` +
        'that is a roll-forward, not a rollback, and is refused',
    );
  } else if (compareVersions(toVersion, fromVersion) > 0) {
    verdict = 'blocked';
    reasons.push(
      `target version ${toVersion.text} is ahead of running version ${fromVersion.text}: ` +
        'that is a roll-forward, not a rollback, and is refused',
    );
  } else if (misclassified.length > 0) {
    verdict = 'blocked';
    for (const entry of misclassified) {
      reasons.push(
        `migration ${entry.migration} is classified ${entry.class} by the operator but ` +
          `${entry.sqlClass} by its SQL: stop and assess the misclassification before rolling back`,
      );
    }
  } else {
    const blocking = crossedMigrations.filter((entry) => entry.class !== 'additive');
    if (blocking.length > 0) {
      verdict = 'blocked';
      for (const entry of blocking) {
        reasons.push(
          entry.class === 'unknown'
            ? `migration ${entry.migration} is unclassified (unknown): stop and assess before rolling back across it`
            : `migration ${entry.migration} is ${entry.class}: rolling code back across it has no automated path; stop and assess`,
        );
      }
    } else if (crossedMigrations.length > 0) {
      verdict = 'compatible-with-schema-ahead';
      warnings.push(
        `schema stays ahead of the rolled-back code at migration ${fromMigration} ` +
          `(code expects ${toMigration}); crossed migrations are additive only, so the ` +
          'older code ignores them and the schema is left alone',
      );
    } else {
      verdict = 'compatible';
    }
  }
  if (verdict !== 'blocked' && fromVersion.text === toVersion.text && fromMigration === toMigration)
    warnings.push('target equals the running release: this redeploys the same version and schema');

  const status =
    verdict === 'blocked'
      ? 'BLOCKED'
      : verdict === 'compatible-with-schema-ahead'
        ? 'COMPATIBLE WITH SCHEMA AHEAD'
        : 'COMPATIBLE';
  return {
    schemaVersion: 1,
    kind: 'rollback-compatibility',
    status,
    verdict,
    compatible: verdict !== 'blocked',
    from: { version: fromVersion.text, migration: fromMigration },
    to: { version: toVersion.text, migration: toMigration },
    crossedMigrations,
    reasons,
    warnings,
    steps: stepsFor(verdict),
    limits: [...LIMITS],
    conclusion:
      verdict === 'blocked'
        ? 'BLOCKED: do not roll back as proposed. Migrations are forward-only with no ' +
          'down migrations; stop and assess, and prefer a fix-forward.'
        : verdict === 'compatible-with-schema-ahead'
          ? 'COMPATIBLE WITH SCHEMA AHEAD: only additive migrations are crossed, so the ' +
            'older code can run against the newer schema; leave the schema alone and ' +
            'follow the ordered steps.'
          : 'COMPATIBLE: no migration is crossed, so the older code matches the schema; ' +
            'follow the ordered steps.',
  };
}

function escapeCell(text) {
  return String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Renders the check as deterministic Markdown. */
export function renderRollbackCompatibilityMarkdown(report) {
  const lines = [
    '# CareerScope rollback compatibility check',
    '',
    `Status: **${report.status}**`,
    '',
    `- From (running): version ${report.from.version}, migration ${report.from.migration}`,
    `- To (target): version ${report.to.version}, migration ${report.to.migration}`,
    `- Migrations crossed: ${
      report.crossedMigrations.length
        ? report.crossedMigrations.map((entry) => `${entry.migration} (${entry.class})`).join(', ')
        : 'none'
    }`,
  ];
  if (report.reasons.length > 0) {
    lines.push('', '## Reasons', '');
    for (const reason of report.reasons) lines.push(`- ${escapeCell(reason)}`);
  }
  if (report.warnings.length > 0) {
    lines.push('', '## Warnings', '');
    for (const warning of report.warnings) lines.push(`- ${escapeCell(warning)}`);
  }
  lines.push('', '## Ordered steps', '');
  report.steps.forEach((step, index) => lines.push(`${index + 1}. ${escapeCell(step)}`));
  lines.push('', '## Limits', '');
  for (const limit of report.limits) lines.push(`- ${escapeCell(limit)}`);
  lines.push('', report.conclusion, '');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    // Strict parsing: every argument must be a known flag with a value.
    // Only --migration-class may repeat; a duplicated singleton flag or a
    // stray positional argument is rejected instead of silently ignored,
    // so the checked rollback is always the one the operator spelled out.
    const singleton = new Set([
      '--from-version',
      '--to-version',
      '--from-migration',
      '--to-migration',
      '--migrations-dir',
      '--format',
      '--out',
    ]);
    const values = new Map();
    const migrationClasses = [];
    for (let index = 0; index < args.length; index += 1) {
      const flag = args[index];
      if (flag !== '--migration-class' && !singleton.has(flag))
        throw new Error(`unknown argument: ${flag}`);
      const entry = args[index + 1];
      if (!entry || entry.startsWith('--')) throw new Error(`${flag} needs a value`);
      index += 1;
      if (flag === '--migration-class') migrationClasses.push(entry);
      else if (values.has(flag)) throw new Error(`duplicate argument: ${flag}`);
      else values.set(flag, entry);
    }
    const value = (flag) => values.get(flag) ?? null;
    for (const flag of ['--from-version', '--to-version', '--from-migration', '--to-migration'])
      if (!value(flag)) throw new Error(`${flag} is required; there are no defaults`);
    const format = value('--format') ?? 'json';
    if (!['json', 'markdown'].includes(format))
      throw new Error(`--format must be json or markdown: ${format}`);
    const report = checkRollbackCompatibility({
      fromVersion: value('--from-version'),
      toVersion: value('--to-version'),
      fromMigration: value('--from-migration'),
      toMigration: value('--to-migration'),
      migrationClasses,
      migrationsDir: value('--migrations-dir'),
    });
    const text =
      format === 'markdown'
        ? renderRollbackCompatibilityMarkdown(report)
        : `${JSON.stringify(report, null, 2)}\n`;
    if (value('--out')) writeFileSync(value('--out'), text);
    else process.stdout.write(text);
    if (!report.compatible) process.exit(1);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

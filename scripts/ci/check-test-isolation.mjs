#!/usr/bin/env node
/**
 * Test-isolation leaked-state detector (Stage 19, item 19.20).
 *
 * Static scan of test files for references that would leak state between
 * suites or touch real systems:
 * - the production host (careerscope.tech and its subdomains);
 * - real-looking email addresses (anything outside example/test/invalid
 *   domains);
 * - fixed shared temp paths (/tmp/<fixed-name> with no uniqueness);
 * - identifiable non-disposable database names in postgres URLs,
 *   CREATE/DROP DATABASE literals and databaseName assignments (disposable
 *   means test, test_<uuid-or-hex> or the unused placeholder).
 *
 * This is a static detector, not a runtime isolation proof: it cannot see
 * values built at runtime, environment-provided endpoints, or state shared
 * through services. Suites still create/drop their own test_<uuid>
 * databases and synthetic accounts.
 *
 * Usage: node scripts/ci/check-test-isolation.mjs [path ...]
 * With no paths it scans apps/, packages/, scripts/ and tests/. A missing
 * path, or a scan that finds no test files, fails closed.
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const TEST_FILE = /\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/;
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', 'dist-types', '.next', 'coverage']);
export const DEFAULT_PATHS = ['apps', 'packages', 'scripts', 'tests'];

/**
 * Narrow exceptions: one file, one rule, one exact value, with the reason
 * the reference cannot leak state. Anything else in the same file is still
 * flagged. Parser/canonical/config fixtures only; no entry may authorise
 * contacting a real system or using shared state.
 */
export const ALLOWLIST = [
  // Production host: canonical/contact/config assertions, never a request target.
  {
    path: 'apps/web/src/lib/contact-feedback.test.ts',
    rule: 'production-host',
    value: 'careerscope.tech',
    reason: 'asserts the public contact mailto link; sends nothing',
  },
  {
    path: 'apps/web/src/lib/contact-feedback.test.ts',
    rule: 'real-email',
    value: 'careerscope.tech',
    reason: 'asserts the public contact address in a mailto link; sends nothing',
  },
  {
    path: 'apps/web/src/lib/public-routes.test.ts',
    rule: 'production-host',
    value: 'careerscope.tech',
    reason: 'asserts canonical URL generation; makes no request',
  },
  {
    path: 'packages/core/src/runtime.integration.test.ts',
    rule: 'production-host',
    value: 'careerscope.tech',
    reason: 'APP_ORIGIN configuration-validation fixtures; never contacted',
  },
  {
    path: 'packages/core/src/runtime.integration.test.ts',
    rule: 'non-disposable-database',
    value: 'x',
    reason: 'non-loopback DATABASE_URL that configuration must reject; never connected',
  },
  {
    path: 'packages/core/src/runtime.secret-file.test.ts',
    rule: 'production-host',
    value: 'careerscope.tech',
    reason: 'APP_ORIGIN configuration fixture; never contacted',
  },
  {
    path: 'packages/core/src/test-users.test.ts',
    rule: 'production-host',
    value: 'careerscope.tech',
    reason: 'test-access origin allowlist fixtures; never contacted',
  },
  {
    path: 'scripts/ci/check-privacy.test.mjs',
    rule: 'production-host',
    value: 'careerscope.tech',
    reason: 'input string for the privacy scanner under test',
  },
  {
    path: 'scripts/ci/check-privacy.test.mjs',
    rule: 'production-host',
    value: 'mail.careerscope.tech',
    reason: 'input string for the privacy scanner under test',
  },
  {
    path: 'scripts/ci/check-privacy.test.mjs',
    rule: 'real-email',
    value: 'careerscope.tech',
    reason: 'input string for the privacy scanner under test',
  },
  {
    path: 'scripts/ci/check-privacy.test.mjs',
    rule: 'real-email',
    value: 'mail.careerscope.tech',
    reason: 'input string for the privacy scanner under test',
  },
  // Real-looking emails: parser/classifier fixtures, never recipients.
  {
    path: 'packages/core/src/resume-builder.test.ts',
    rule: 'real-email',
    value: 'linkedin.com',
    reason: 'credential-bearing LinkedIn URL the checklist must reject; never contacted',
  },
  {
    path: 'packages/providers/src/ats/adapters.test.ts',
    rule: 'real-email',
    value: 'tellent.com',
    reason: 'ATS adapter mailbox-field parser fixture; never sent to',
  },
  {
    path: 'packages/providers/src/ats/adapters.test.ts',
    rule: 'real-email',
    value: 'x.io',
    reason: 'ATS adapter mailbox-field parser fixture; never sent to',
  },
  {
    path: 'packages/providers/src/email/gmail.test.ts',
    rule: 'real-email',
    value: 'linkedin.com',
    reason: 'sender-classification fixture for job-alert mail; never sent to',
  },
  {
    path: 'packages/providers/src/email/outlook.test.ts',
    rule: 'real-email',
    value: 'linkedin.com',
    reason: 'sender-classification fixture for job-alert mail; never sent to',
  },
  {
    path: 'packages/providers/src/email/outlook.test.ts',
    rule: 'real-email',
    value: 'evillinkedin.com',
    reason: 'look-alike sender-domain rejection fixture; never sent to',
  },
  {
    path: 'packages/providers/src/html.test.ts',
    rule: 'real-email',
    value: 'x.com',
    reason: 'mailto extraction parser fixture; never sent to',
  },
  {
    path: 'packages/resume/src/derive-equivalence.test.ts',
    rule: 'real-email',
    value: 'company-name.io',
    reason: 'resume contact-parsing fixture text; never sent to',
  },
  {
    path: 'packages/resume/src/derive.test.ts',
    rule: 'real-email',
    value: 'acme.io',
    reason: 'resume contact-parsing fixture text; never sent to',
  },
  {
    path: 'packages/resume/src/derive.test.ts',
    rule: 'real-email',
    value: 'b.com',
    reason: 'resume contact-parsing fixture text; never sent to',
  },
  {
    path: 'packages/resume/src/derive.test.ts',
    rule: 'real-email',
    value: 'x.com',
    reason: 'resume contact-parsing fixture text; never sent to',
  },
  {
    path: 'packages/shared/src/job-trust.test.ts',
    rule: 'real-email',
    value: 'gmail.com',
    reason: 'free-mail domain classification fixture; never sent to',
  },
  {
    path: 'packages/providers/src/html.test.ts',
    rule: 'real-email',
    value: 'example.co.in',
    reason: 'email-plausibility parser fixture; never sent to',
  },
  {
    path: 'packages/resume/src/derive.test.ts',
    rule: 'real-email',
    value: 'mail.example.co.in',
    reason: 'resume contact-parsing fixture text; never sent to',
  },
  {
    path: 'packages/resume/src/derive-equivalence.test.ts',
    rule: 'real-email',
    value: 'mail.example.co.in',
    reason: 'resume contact-parsing fixture text; never sent to',
  },
  // Database names: configuration parsing/validation fixtures, never connected.
  {
    path: 'apps/api/src/registration-disabled.test.ts',
    rule: 'non-disposable-database',
    value: 'careerscope',
    reason: 'DATABASE_URL value parsed by configuration() only; never connected',
  },
  {
    path: 'apps/workers/search/src/main.shutdown.integration.test.ts',
    rule: 'non-disposable-database',
    value: 'db',
    reason: 'loopback-service validation fixtures; never connected',
  },
  {
    path: 'packages/core/src/runtime.database-url.test.ts',
    rule: 'non-disposable-database',
    value: 'careerscope',
    reason: 'DATABASE_URL parsing fixtures; never connected',
  },
  {
    path: 'packages/core/src/runtime.database-url.test.ts',
    rule: 'fixed-tmp-path',
    value: 'careerscope-no-such-file-for-test',
    reason: 'deliberately nonexistent path a configuration loader must reject; never written',
  },
  {
    path: 'scripts/ci/dependency-remediation.test.mjs',
    rule: 'fixed-tmp-path',
    value: 'careerscope-config-compat.ts',
    reason: 'filename label passed to a transform API; the file is never written',
  },
  {
    path: 'scripts/tests/check-ui-exit.test.ts',
    rule: 'non-disposable-database',
    value: 'careerscope',
    reason: 'deliberately wrong loopback credentials so UI-suite setup fails',
  },
];

function isAllowlisted(path, rule, value) {
  return ALLOWLIST.some(
    (entry) => entry.path === path && entry.rule === rule && entry.value === value,
  );
}

function isDisposableDatabase(name) {
  return (
    name === 'test' ||
    name === 'unused' ||
    /^test_(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(
      name,
    )
  );
}

function isExampleDomain(domain) {
  // Only reserved suffixes count: `example.com.evil.com` and
  // `foo.example.evil.com` are subdomains of a real registrable domain,
  // however example-looking their left-hand labels are.
  return (
    domain === 'localhost' ||
    domain.endsWith('.localhost') ||
    domain === 'example.com' ||
    domain === 'example.org' ||
    domain === 'example.net' ||
    domain.endsWith('.example.com') ||
    domain.endsWith('.example.org') ||
    domain.endsWith('.example.net') ||
    domain.endsWith('.example') ||
    domain.endsWith('.test') ||
    domain.endsWith('.invalid')
  );
}

/** Findings for one test file's source. `path` is the repo-relative POSIX path. */
export function scanContent(source, path) {
  const findings = [];
  const add = (line, rule, value, detail) => {
    if (!isAllowlisted(path, rule, value)) findings.push({ path, line, rule, detail });
  };
  source.split('\n').forEach((text, index) => {
    const line = index + 1;
    for (const match of text.matchAll(
      /(?:^|[^A-Za-z0-9.-])((?:[A-Za-z0-9-]+\.)*careerscope\.tech)\b/gi,
    ))
      add(line, 'production-host', match[1].toLowerCase(), `references ${match[1]}`);
    for (const match of text.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
      const domain = match[1].toLowerCase();
      if (!isExampleDomain(domain))
        add(line, 'real-email', domain, `email address at ${domain} is not an example/test domain`);
    }
    for (const match of text.matchAll(/\/tmp\/([A-Za-z0-9][A-Za-z0-9._-]*)/g)) {
      // Uniqueness must belong to this path itself: interpolation directly
      // after the path segment, or the path as an mkdtemp prefix. A
      // randomUUID/mkdtemp/template elsewhere on the line (or in a comment)
      // does not make a fixed shared path per-run.
      const rest = text.slice(match.index + match[0].length);
      const before = text.slice(0, match.index);
      if (/^\$\{/.test(rest)) continue;
      if (/mkdtemp(?:Sync)?\s*\(\s*['"`][^'"`]*$/.test(before)) continue;
      add(line, 'fixed-tmp-path', match[1], `fixed shared temp path /tmp/${match[1]}`);
    }
    // join('/tmp', 'fixed') and join(tmpdir(), 'fixed') build the same
    // fixed shared path without ever writing /tmp/<name> literally. An
    // mkdtemp wrapper makes it per-run and stays clean.
    for (const match of text.matchAll(
      /\bjoin\s*\(\s*(?:['"`]\/(?:var\/)?tmp['"`]|tmpdir\s*\(\s*\))\s*,\s*['"`]([A-Za-z0-9][A-Za-z0-9._-]*)['"`]/g,
    )) {
      const before = text.slice(0, match.index);
      if (/mkdtemp(?:Sync)?\s*\(\s*$/.test(before)) continue;
      add(line, 'fixed-tmp-path', match[1], `fixed shared temp path via join(tmp, "${match[1]}")`);
    }
    for (const match of text.matchAll(
      /(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?):\/\/[^\s'"`]+/g,
    )) {
      let name;
      try {
        name = decodeURIComponent(new URL(match[0]).pathname.replace(/^\//, ''));
      } catch {
        continue; // Not an identifiable literal URL; runtime values are out of scope.
      }
      if (!name || name.includes('$')) continue;
      if (!isDisposableDatabase(name))
        add(
          line,
          'non-disposable-database',
          name,
          `database name "${name}" is not a disposable test_<uuid> name`,
        );
    }
    for (const match of text.matchAll(
      /\b(?:CREATE|DROP)\s+DATABASE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?["'`]?(?!(?:IF|NOT|EXISTS)\b)([A-Za-z0-9_-]+)["'`]?/gi,
    )) {
      // A name running into template interpolation is built at runtime.
      if (text[match.index + match[0].length] === '$') continue;
      if (!isDisposableDatabase(match[1]) || match[1] === 'test' || match[1] === 'unused')
        add(
          line,
          'non-disposable-database',
          match[1],
          `literal database name "${match[1]}" is not a disposable test_<uuid> name`,
        );
    }
    for (const match of text.matchAll(
      /\b(?:databaseName|dbName|database_name|db_name|database-name|DATABASE_NAME|DB_NAME)\s*[:=]\s*['"`]([A-Za-z0-9_-]+)['"`]/g,
    )) {
      if (text[match.index + match[0].length] === '$') continue;
      if (!isDisposableDatabase(match[1]))
        add(
          line,
          'non-disposable-database',
          match[1],
          `database name "${match[1]}" is not a disposable test_<uuid> name`,
        );
    }
  });
  // Multi-line forms a per-line scan cannot see: CREATE/DROP DATABASE with
  // the name on the next line, and a database-name assignment whose value
  // a formatter wrapped. Line numbers point at the keyword/name.
  const lineOf = (index) => source.slice(0, index).split('\n').length;
  for (const match of source.matchAll(
    /\b(?:CREATE|DROP)\s+DATABASE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?["'`]?(?!(?:IF|NOT|EXISTS)\b)([A-Za-z0-9_-]+)["'`]?/gi,
  )) {
    if (!match[0].includes('\n')) continue; // already judged per line
    if (source[match.index + match[0].length] === '$') continue;
    if (!isDisposableDatabase(match[1]) || match[1] === 'test' || match[1] === 'unused')
      add(
        lineOf(match.index),
        'non-disposable-database',
        match[1],
        `literal database name "${match[1]}" is not a disposable test_<uuid> name`,
      );
  }
  for (const match of source.matchAll(
    /\b(?:databaseName|dbName|database_name|db_name|DATABASE_NAME|DB_NAME)\s*[:=]\s*\n\s*['"`]([A-Za-z0-9_-]+)['"`]/g,
  )) {
    if (!isDisposableDatabase(match[1]))
      add(
        lineOf(match.index),
        'non-disposable-database',
        match[1],
        `database name "${match[1]}" is not a disposable test_<uuid> name`,
      );
  }
  return findings;
}

function collectTestFiles(target, out, visited = new Set()) {
  const stat = statSync(target);
  if (stat.isFile()) {
    out.push(target);
    return;
  }
  // Follow symlinked directories and test files: a link must not hide a
  // leaked-state reference from the scan. Real paths are visited once, so
  // link cycles terminate.
  const real = realpathSync(target);
  if (visited.has(real)) return;
  visited.add(real);
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
    const path = join(target, entry.name);
    let isDirectory = entry.isDirectory();
    if (entry.isSymbolicLink()) {
      try {
        isDirectory = statSync(path).isDirectory();
      } catch {
        continue; // Broken link: nothing to scan behind it.
      }
    }
    if (isDirectory) collectTestFiles(path, out, visited);
    else if (TEST_FILE.test(entry.name)) out.push(path);
  }
}

/**
 * Scan the given paths (default: the repo test directories). Throws on a
 * missing path or an empty scan so the gate fails closed.
 */
export function checkTestIsolation(paths = DEFAULT_PATHS) {
  const files = [];
  for (const path of paths) {
    const target = resolve(root, path);
    if (!existsSync(target)) throw new Error(`test isolation scan path does not exist: ${path}`);
    collectTestFiles(target, files);
  }
  const unique = [...new Set(files)].sort();
  if (unique.length === 0)
    throw new Error(`test isolation scan found no test files under: ${paths.join(', ')}`);
  const findings = [];
  for (const file of unique) {
    const path = relative(root, file).split(sep).join('/');
    findings.push(...scanContent(readFileSync(file, 'utf8'), path));
  }
  findings.sort(
    (a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.rule.localeCompare(b.rule),
  );
  return { files: unique.length, findings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const paths = process.argv.slice(2);
    const { files, findings } = checkTestIsolation(paths.length ? paths : undefined);
    if (findings.length > 0) {
      console.error(`FAIL test isolation: ${findings.length} leaked-state reference(s)`);
      for (const finding of findings)
        console.error(`  ${finding.path}:${finding.line} [${finding.rule}] ${finding.detail}`);
      process.exit(1);
    }
    process.stdout.write(
      `PASS test isolation: ${files} test files scanned, no leaked-state references ` +
        '(static detector only; not a runtime isolation proof).\n',
    );
  } catch (error) {
    console.error(`FAIL test isolation: ${error.message}`);
    process.exit(1);
  }
}

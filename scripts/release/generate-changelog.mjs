// Automated changelog generation from Conventional Commit subjects (Stage 21, item 21.02).
// Fail-closed: empty input, or input with no parseable commit subject, exits non-zero and
// writes nothing. Merge commits are skipped; other unparseable subjects are reported on
// stderr (and fail the run under --check) instead of being silently dropped or invented.
// Usage:
//   git log --format=%s <range> | node scripts/release/generate-changelog.mjs [--stdin]
//   node scripts/release/generate-changelog.mjs [<from>..<to>] [--from <ref>] [--to <ref>]
//     [--version <x.y.z>] [--date YYYY-MM-DD] [--keep-scope] [--check] [--out <file>]
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

// Keep-a-Changelog sections, in output order. Types not listed here are unparseable.
export const SECTION_ORDER = [
  'Added',
  'Changed',
  'Fixed',
  'Removed',
  'Documentation',
  'Tests',
  'Maintenance',
];
const TYPE_TO_SECTION = {
  feat: 'Added',
  perf: 'Changed',
  refactor: 'Changed',
  style: 'Changed',
  fix: 'Fixed',
  revert: 'Removed',
  docs: 'Documentation',
  test: 'Tests',
  chore: 'Maintenance',
  build: 'Maintenance',
  ci: 'Maintenance',
};

const SUBJECT = /^([a-z]+)(?:\(([^()]+)\))?(!)?:\s+(\S.*)$/;

/** Parses one Conventional Commit subject. Returns null when it does not parse. */
export function parseCommitSubject(line) {
  const match = SUBJECT.exec(String(line ?? '').trim());
  if (!match) return null;
  const [, type, scope, bang, description] = match;
  const section = TYPE_TO_SECTION[type];
  if (!section) return null;
  return {
    type,
    scope: scope?.trim() || null,
    breaking: bang === '!',
    description: description.trim(),
    section,
  };
}

function renderEntry(commit, keepScope) {
  const scope = keepScope && commit.scope ? `**${commit.scope}:** ` : '';
  const breaking = commit.breaking ? '**BREAKING:** ' : '';
  return `- ${breaking}${scope}${commit.description}`;
}

/**
 * Groups commit subjects into a Keep-a-Changelog section. Input order is preserved
 * within each section (git log order: newest first); exact duplicate entries are
 * de-duplicated, keeping the first occurrence. Throws when there is nothing parseable.
 */
export function generateChangelog(
  subjects,
  { version = 'Unreleased', date = null, keepScope = false } = {},
) {
  const lines = subjects.map((line) => String(line).trim()).filter(Boolean);
  const commits = [];
  const unparseable = [];
  for (const line of lines) {
    if (/^Merge\b/.test(line)) continue;
    const commit = parseCommitSubject(line);
    if (commit) commits.push(commit);
    else unparseable.push(line);
  }
  if (!commits.length)
    throw new Error(
      lines.length
        ? `no parseable Conventional Commit subjects in ${lines.length} line(s); refusing to invent a changelog`
        : 'no commit subjects supplied; refusing to invent a changelog',
    );
  const bySection = new Map(SECTION_ORDER.map((section) => [section, []]));
  const seen = new Set();
  for (const commit of commits) {
    const entry = renderEntry(commit, keepScope);
    const key = `${commit.section}\0${entry}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bySection.get(commit.section).push(entry);
  }
  const heading = date ? `## [${version}] - ${date}` : `## [${version}]`;
  const parts = [heading];
  for (const section of SECTION_ORDER) {
    const entries = bySection.get(section);
    if (!entries.length) continue;
    parts.push(`### ${section}`, entries.join('\n'));
  }
  return { markdown: `${parts.join('\n\n')}\n`, commits: commits.length, unparseable };
}

function gitSubjects(range) {
  if (!range || range.startsWith('-')) throw new Error(`invalid git range: ${range}`);
  const out = execFileSync('git', ['log', '--no-merges', '--format=%s', range], {
    encoding: 'utf8',
  });
  return out.split('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : null;
  };
  try {
    const positional = args.find((arg) => !arg.startsWith('-') && arg.includes('..'));
    const from = value('--from');
    const to = value('--to') ?? 'HEAD';
    const useStdin = args.includes('--stdin') || (!positional && !from && !process.stdin.isTTY);
    const subjects = useStdin
      ? readFileSync(0, 'utf8').split('\n')
      : gitSubjects(positional ?? `${from}..${to}`);
    const date = value('--date');
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new Error(`--date must be YYYY-MM-DD: ${date}`);
    const { markdown, commits, unparseable } = generateChangelog(subjects, {
      version: value('--version') ?? 'Unreleased',
      date,
      keepScope: args.includes('--keep-scope'),
    });
    for (const line of unparseable) console.error(`WARN unparseable subject skipped: ${line}`);
    if (args.includes('--check')) {
      if (unparseable.length)
        throw new Error(`${unparseable.length} unparseable subject(s); --check fails closed`);
      process.stdout.write(`OK ${commits} parseable commit subject(s), 0 unparseable.\n`);
    } else if (value('--out')) {
      writeFileSync(value('--out'), markdown);
    } else {
      process.stdout.write(markdown);
    }
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

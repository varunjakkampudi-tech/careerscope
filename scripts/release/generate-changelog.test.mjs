import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import test from 'node:test';
import { generateChangelog, parseCommitSubject } from './generate-changelog.mjs';

test('parseCommitSubject parses type, scope and breaking marker', () => {
  assert.deepEqual(parseCommitSubject('feat(search): add per-source progress'), {
    type: 'feat',
    scope: 'search',
    breaking: false,
    description: 'add per-source progress',
    section: 'Added',
  });
  assert.equal(parseCommitSubject('fix(api)!: drop legacy field').breaking, true);
  assert.equal(parseCommitSubject('docs: update release process').section, 'Documentation');
  assert.equal(parseCommitSubject('random subject'), null);
  assert.equal(parseCommitSubject('unknown: nope'), null);
  assert.equal(parseCommitSubject('feat: '), null);
});

test('generateChangelog groups into Keep-a-Changelog sections, preserving order', () => {
  const { markdown, commits, unparseable } = generateChangelog([
    'fix(api): second fix listed first in log order',
    'feat(search): add progress',
    'fix(api): earlier fix',
    'perf(core): faster matching',
    'refactor(core): split module',
    'docs: release process',
    'test(core): cover recompute',
    'chore(deps): bump eslint',
    'ci: pin actions',
    'revert: drop experiment',
  ]);
  assert.equal(commits, 10);
  assert.deepEqual(unparseable, []);
  assert.match(markdown, /^## \[Unreleased\]\n/);
  const order = ['Added', 'Changed', 'Fixed', 'Removed', 'Documentation', 'Tests', 'Maintenance'];
  const positions = order.map((section) => markdown.indexOf(`### ${section}`));
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual(
    [...positions].sort((a, b) => a - b),
    positions,
  );
  assert.ok(
    markdown.indexOf('second fix listed first') < markdown.indexOf('earlier fix'),
    'input order is preserved within a section',
  );
  assert.doesNotMatch(markdown, /\(api\)/, 'scopes are stripped by default');
});

test('generateChangelog keeps scopes on request, flags breaking, de-duplicates', () => {
  const { markdown } = generateChangelog(
    ['feat(api)!: remove v1 routes', 'feat(api)!: remove v1 routes', 'fix(web): typo'],
    { version: '3.0.0', date: '2026-12-20', keepScope: true },
  );
  assert.match(markdown, /^## \[3\.0\.0\] - 2026-12-20\n/);
  assert.equal(markdown.split('remove v1 routes').length - 1, 1);
  assert.match(markdown, /- \*\*BREAKING:\*\* \*\*api:\*\* remove v1 routes/);
});

test('generateChangelog skips merges and reports unparseable subjects', () => {
  const { markdown, unparseable } = generateChangelog([
    'Merge branch develop into main',
    'feat: real change',
    'wip stuff',
  ]);
  assert.match(markdown, /- real change/);
  assert.deepEqual(unparseable, ['wip stuff']);
});

test('generateChangelog fails closed on empty or unparseable-only input', () => {
  assert.throws(() => generateChangelog([]), /no commit subjects/);
  assert.throws(() => generateChangelog(['', '  ']), /no commit subjects/);
  assert.throws(() => generateChangelog(['wip', 'Merge x into y']), /no parseable/);
});

test('CLI reads stdin and --check fails closed on unparseable subjects', () => {
  const script = new URL('./generate-changelog.mjs', import.meta.url).pathname;
  const ok = spawnSync(process.execPath, [script, '--stdin'], {
    input: 'feat: add thing\nfix: mend thing\n',
    encoding: 'utf8',
  });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /### Added\n\n- add thing/);
  const check = spawnSync(process.execPath, [script, '--stdin', '--check'], {
    input: 'feat: add thing\nnot conventional\n',
    encoding: 'utf8',
  });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /--check fails closed/);
  const empty = spawnSync(process.execPath, [script, '--stdin'], { input: '', encoding: 'utf8' });
  assert.equal(empty.status, 1);
});

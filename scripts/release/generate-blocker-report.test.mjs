import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  buildBlockerReport,
  parseActiveBlockers,
  renderBlockerReportMarkdown,
} from './generate-blocker-report.mjs';

const item = (patch = {}) => ({
  id: '1.01',
  stage: 1,
  stageTitle: 'Foundations',
  title: 'First item',
  currentStatus: 'verified',
  evidence: ['scripts/release/generate-blocker-report.mjs'],
  tests: ['scripts/release/generate-blocker-report.test.mjs'],
  ...patch,
});
const inventory = () => ({
  items: [
    item(),
    item({ id: '1.02', title: 'Second item', currentStatus: 'partial' }),
    item({
      id: '2.01',
      stage: 2,
      stageTitle: 'Accounts',
      title: 'Gated | item',
      currentStatus: 'gated',
    }),
    item({
      id: '2.02',
      stage: 2,
      stageTitle: 'Accounts',
      title: 'Later item',
      currentStatus: 'not-started',
    }),
  ],
});
const blockersMarkdown = [
  '# Blockers',
  '',
  '| ID | Blocker | Affects | Owner action |',
  '| --- | --- | --- | --- |',
  '| B-05 | No production server is running | Deployment | Approve hosting \\| spend |',
  '| B-03 | Enabling registration | Stage 02 | Approve legal text |',
  '',
  '## Resolved blockers',
  '',
  '- **B-04 — File audit:** resolved.',
  '',
].join('\n');

test('parses the active-blocker table, unescapes pipes, sorts by id, ignores resolved list', () => {
  assert.deepEqual(parseActiveBlockers(blockersMarkdown), [
    {
      id: 'B-03',
      blocker: 'Enabling registration',
      affects: 'Stage 02',
      ownerAction: 'Approve legal text',
    },
    {
      id: 'B-05',
      blocker: 'No production server is running',
      affects: 'Deployment',
      ownerAction: 'Approve hosting | spend',
    },
  ]);
});

test('counts, verified percent, gated/not-started items and active blockers', () => {
  const report = buildBlockerReport(inventory(), parseActiveBlockers(blockersMarkdown));
  assert.equal(report.kind, 'blocker-report');
  assert.equal(report.total, 4);
  assert.equal(report.verifiedPercent, 25);
  assert.deepEqual(report.countsByStatus, {
    verified: 1,
    partial: 1,
    'in-progress': 0,
    gated: 1,
    'not-started': 1,
  });
  assert.deepEqual(report.gatedItems, [{ id: '2.01', title: 'Gated | item', stage: 2 }]);
  assert.deepEqual(report.notStartedItems, [{ id: '2.02', title: 'Later item', stage: 2 }]);
  assert.deepEqual(
    report.activeBlockers.map((entry) => entry.id),
    ['B-03', 'B-05'],
  );
});

test('NOT READY with sorted reasons and registration closed while anything remains', () => {
  const report = buildBlockerReport(inventory(), parseActiveBlockers(blockersMarkdown));
  assert.equal(report.status, 'NOT READY');
  assert.equal(report.releaseReady, false);
  assert.equal(report.registration, 'closed');
  assert.match(report.conclusion, /NOT READY/);
  assert.match(report.conclusion, /Registration stays closed/);
  assert.deepEqual(report.reasons, [...report.reasons].sort());
  assert.ok(report.reasons.some((reason) => /1 gated/.test(reason)));
  assert.ok(report.reasons.some((reason) => /only 1\/4/.test(reason)));
  assert.ok(
    report.reasons.some((reason) => /2 active blocker\(s\) remain: B-03, B-05/.test(reason)),
  );
  // Each single cause alone is enough for NOT READY.
  const gatedOnly = buildBlockerReport(
    { items: [item(), item({ id: '1.02', currentStatus: 'gated' })] },
    [],
  );
  assert.equal(gatedOnly.status, 'NOT READY');
  const blockerOnly = buildBlockerReport(
    { items: [item()] },
    parseActiveBlockers(blockersMarkdown),
  );
  assert.equal(blockerOnly.status, 'NOT READY');
  assert.deepEqual(blockerOnly.reasons, ['2 active blocker(s) remain: B-03, B-05']);
});

test('READY only when all verified, none gated and no active blockers', () => {
  const emptyTable = [
    '| ID | Blocker | Affects | Owner action |',
    '| --- | --- | --- | --- |',
    '',
  ].join('\n');
  assert.deepEqual(parseActiveBlockers(emptyTable), []);
  const ready = buildBlockerReport({ items: [item()] }, parseActiveBlockers(emptyTable));
  assert.equal(ready.status, 'READY');
  assert.equal(ready.releaseReady, true);
  assert.deepEqual(ready.reasons, []);
  assert.equal(ready.registration, 'closed');
  assert.match(ready.conclusion, /Registration stays closed until separately opened/);
});

test('deterministic regardless of inventory and blocker order', () => {
  const forward = buildBlockerReport(inventory(), parseActiveBlockers(blockersMarkdown));
  const reversed = buildBlockerReport(
    { items: [...inventory().items].reverse() },
    [...parseActiveBlockers(blockersMarkdown)].reverse(),
  );
  assert.deepEqual(reversed, forward);
  assert.equal(renderBlockerReportMarkdown(reversed), renderBlockerReportMarkdown(forward));
});

test('markdown renders counts, sections and escapes pipes', () => {
  const markdown = renderBlockerReportMarkdown(
    buildBlockerReport(inventory(), parseActiveBlockers(blockersMarkdown)),
  );
  assert.match(markdown, /# CareerScope blocker and gated-feature report/);
  assert.match(markdown, /Status: \*\*NOT READY\*\* · Registration: closed/);
  assert.match(markdown, /Verified: 1\/4 \(25%\)/);
  assert.match(markdown, /\| 2\.01 \| Gated \\\| item \| 2 \|/);
  assert.match(
    markdown,
    /\| B-05 \| No production server is running \| Deployment \| Approve hosting \\\| spend \|/,
  );
  assert.match(markdown, /## Why not ready/);
  const ready = renderBlockerReportMarkdown(buildBlockerReport({ items: [item()] }, []));
  assert.match(ready, /## Gated items\n\nNone\./);
  assert.match(ready, /## Active blockers\n\nNone\./);
});

test('fail-closed on missing/malformed/duplicate blocker table and malformed inventory', () => {
  assert.throws(() => parseActiveBlockers(''), /empty/);
  assert.throws(
    () => parseActiveBlockers('# Blockers\n\nNo table here.\n'),
    /no active-blocker table/,
  );
  assert.throws(
    () => parseActiveBlockers(`${blockersMarkdown}\n${blockersMarkdown}`),
    /more than one active-blocker table/,
  );
  const table = (row) =>
    ['| ID | Blocker | Affects | Owner action |', '| --- | --- | --- | --- |', row].join('\n');
  assert.throws(() => parseActiveBlockers(table('| B-03 | Only | three |')), /must have 4 cells/);
  assert.throws(
    () => parseActiveBlockers(table('| X-03 | Blocker | Stage 02 | Act |')),
    /malformed id: X-03/,
  );
  assert.throws(() => parseActiveBlockers(table('| B-03 |  | Stage 02 | Act |')), /all required/);
  assert.throws(
    () =>
      parseActiveBlockers(
        table('| B-03 | One | Stage 02 | Act |\n| B-03 | Two | Stage 03 | Act |'),
      ),
    /duplicate active blocker id: B-03/,
  );
  assert.throws(() => buildBlockerReport(null, []), /items array/);
  assert.throws(() => buildBlockerReport({ items: [] }, []), /no items/);
  assert.throws(
    () => buildBlockerReport({ items: [item({ currentStatus: 'done' })] }, []),
    /unknown status: done/,
  );
  assert.throws(() => buildBlockerReport(inventory(), null), /must be an array/);
  assert.throws(
    () =>
      buildBlockerReport(inventory(), [
        { id: 'B-03', blocker: 'One', affects: 'Stage 02', ownerAction: 'Act' },
        { id: 'B-03', blocker: 'Two', affects: 'Stage 03', ownerAction: 'Act' },
      ]),
    /duplicate active blocker id: B-03/,
  );
});

test('CLI defaults to JSON, supports markdown, and writes nothing on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'blocker-report-'));
  const source = join(dir, 'traceability.json');
  const blockers = join(dir, 'BLOCKERS.md');
  const out = join(dir, 'report.json');
  const script = new URL('./generate-blocker-report.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  writeFileSync(source, JSON.stringify(inventory()));
  writeFileSync(blockers, blockersMarkdown);
  const json = run(['--traceability', source, '--blockers', blockers]);
  assert.equal(json.status, 0, json.stderr);
  assert.equal(JSON.parse(json.stdout).status, 'NOT READY');
  const markdown = run(['--traceability', source, '--blockers', blockers, '--format', 'markdown']);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(markdown.stdout, /# CareerScope blocker and gated-feature report/);

  writeFileSync(blockers, '# Blockers\n\nTable removed.\n');
  const malformed = run(['--traceability', source, '--blockers', blockers, '--out', out]);
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /FAIL .*no active-blocker table/);
  assert.equal(existsSync(out), false);

  writeFileSync(blockers, blockersMarkdown);
  writeFileSync(source, '{not json');
  assert.equal(run(['--traceability', source, '--blockers', blockers, '--out', out]).status, 1);
  assert.equal(existsSync(out), false);

  writeFileSync(source, JSON.stringify(inventory()));
  assert.equal(
    run(['--traceability', source, '--blockers', blockers, '--format', 'yaml']).status,
    1,
  );
  assert.equal(run(['--traceability', source, '--blockers', blockers, '--bogus']).status, 1);
  assert.equal(run(['--blockers']).status, 1);
  assert.equal(run(['--traceability', source, '--blockers', join(dir, 'missing.md')]).status, 1);
});

test('release-readiness counts match the traceability inventory (22.12)', () => {
  const inventory = JSON.parse(
    readFileSync(
      new URL('../../docs/requirements/OWNER-ROADMAP-TRACEABILITY.json', import.meta.url),
      'utf8',
    ),
  );
  const counts = { verified: 0, partial: 0, 'in-progress': 0, gated: 0, 'not-started': 0 };
  for (const entry of inventory.items) counts[entry.currentStatus] += 1;
  const total = inventory.items.length;
  const readiness = readFileSync(
    new URL('../../docs/operations/RELEASE-READINESS.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    readiness.includes(
      `${counts.verified}/${total} owner items are verified, ${counts.partial} are partial, ` +
        `${counts.gated} are gated, and ${counts['not-started']} is not started`,
    ),
    'RELEASE-READINESS counts lag the inventory',
  );
  // RELEASE.md repeats the current-inventory counts for the blocker,
  // final-readiness and engineering-review reports; pin every occurrence
  // (whitespace-normalized) so none can drift from the inventory again.
  const release = readFileSync(
    new URL('../../docs/operations/RELEASE.md', import.meta.url),
    'utf8',
  ).replace(/\s+/g, ' ');
  const percent = ((counts.verified / total) * 100).toFixed(1);
  const currentCounts =
    `reports ${counts.verified}/${total} verified (${percent}%), ` +
    `partial ${counts.partial}, gated ${counts.gated}, not-started ${counts['not-started']}`;
  assert.equal(
    release.split(currentCounts).length - 1,
    3,
    `RELEASE.md current-inventory counts lag the inventory: expected 3x "${currentCounts}"`,
  );
});

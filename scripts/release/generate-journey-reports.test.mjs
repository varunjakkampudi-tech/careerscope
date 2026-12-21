import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  JOURNEYS,
  buildJourneyReports,
  renderJourneyReportsMarkdown,
} from './generate-journey-reports.mjs';

const item = (id, currentStatus = 'verified', patch = {}) => ({
  id,
  stage: Number(id.split('.')[0]),
  stageTitle: `Stage ${id.split('.')[0]}`,
  title: `Item ${id}`,
  currentStatus,
  evidence: ['scripts/release/generate-journey-reports.mjs'],
  tests: ['scripts/release/generate-journey-reports.test.mjs'],
  ...patch,
});

// Inventory covering every declared journey step, all verified unless a
// status override is given for an id.
const inventory = (overrides = {}) => {
  const ids = [...new Set(JOURNEYS.flatMap((journey) => journey.steps.map((step) => step.itemId)))];
  return { items: ids.map((id) => item(id, overrides[id] ?? 'verified')) };
};

test('every declared journey step references a real inventory item, in order', () => {
  const traceability = JSON.parse(
    readFileSync(
      new URL('../../docs/requirements/OWNER-ROADMAP-TRACEABILITY.json', import.meta.url),
      'utf8',
    ),
  );
  const report = buildJourneyReports(traceability);
  assert.deepEqual(
    report.journeys.map((journey) => [journey.id, journey.reportItem, journey.totalSteps]),
    [
      ['candidate', '22.04', 16],
      ['admin', '22.06', 13],
    ],
  );
  for (const journey of report.journeys) {
    assert.deepEqual(
      journey.steps.map((step) => step.step),
      journey.steps.map((_, index) => index + 1),
    );
    for (const step of journey.steps) {
      assert.ok(step.title.length > 0, `${step.itemId} needs a title from the inventory`);
      assert.equal(step.stage, Number(step.itemId.split('.')[0]));
    }
  }
  // Current inventory: registration and legal steps keep the candidate
  // journey gated, and both journeys stay NOT READY with registration
  // closed. Counts are pinned so an inventory change is a deliberate
  // test update, not a silent drift.
  const [candidate, admin] = report.journeys;
  assert.deepEqual(candidate.countsByStatus, {
    verified: 6,
    partial: 6,
    'in-progress': 0,
    gated: 4,
    'not-started': 0,
  });
  assert.equal(candidate.verifiedPercent, 37.5);
  assert.deepEqual(admin.countsByStatus, {
    verified: 7,
    partial: 6,
    'in-progress': 0,
    gated: 0,
    'not-started': 0,
  });
  assert.equal(admin.verifiedPercent, 53.8);
  assert.equal(report.status, 'NOT READY');
  assert.equal(report.releaseReady, false);
  assert.equal(report.registration, 'closed');
  assert.match(report.conclusion, /not final release-candidate journey evidence/);
  assert.ok(report.limits.some((limit) => /recruiter journey \(22\.05\)/.test(limit)));
});

test('counts, blockers and NOT READY while any step is unverified or gated', () => {
  const report = buildJourneyReports(
    inventory({ 2.05: 'gated', 20.03: 'partial', '16.10': 'not-started' }),
  );
  const [candidate, admin] = report.journeys;
  assert.equal(candidate.status, 'NOT READY');
  assert.equal(candidate.ready, false);
  assert.deepEqual(
    candidate.blockers.map((step) => [step.itemId, step.status]),
    [
      ['2.05', 'gated'],
      ['20.03', 'partial'],
    ],
  );
  assert.ok(candidate.reasons.some((reason) => /1 gated step/.test(reason)));
  assert.ok(candidate.reasons.some((reason) => /only 14\/16/.test(reason)));
  assert.deepEqual(candidate.reasons, [...candidate.reasons].sort());
  assert.equal(admin.status, 'NOT READY');
  assert.deepEqual(
    admin.blockers.map((step) => step.itemId),
    ['16.10'],
  );
  assert.equal(report.status, 'NOT READY');
  // A single partial step alone is enough for NOT READY.
  const partialOnly = buildJourneyReports(inventory({ 16.18: 'partial' }), 'admin');
  assert.equal(partialOnly.journeys.length, 1);
  assert.equal(partialOnly.status, 'NOT READY');
});

test('READY only when every selected journey step is verified', () => {
  const ready = buildJourneyReports(inventory());
  assert.equal(ready.status, 'READY');
  assert.equal(ready.releaseReady, true);
  assert.equal(ready.registration, 'closed');
  for (const journey of ready.journeys) {
    assert.equal(journey.status, 'READY');
    assert.equal(journey.verifiedPercent, 100);
    assert.deepEqual(journey.blockers, []);
    assert.deepEqual(journey.reasons, []);
  }
  assert.match(ready.conclusion, /Registration stays closed until separately opened/);
  // Selecting one journey ignores the other journey's blockers.
  const candidateOnly = buildJourneyReports(inventory({ '16.10': 'partial' }), 'candidate');
  assert.equal(candidateOnly.journeys.length, 1);
  assert.equal(candidateOnly.journeys[0].id, 'candidate');
  assert.equal(candidateOnly.status, 'READY');
});

test('deterministic regardless of inventory order, with no timestamp', () => {
  const source = inventory({ 2.05: 'gated', 20.05: 'partial' });
  const forward = buildJourneyReports(source);
  const reversed = buildJourneyReports({ items: [...source.items].reverse() });
  assert.deepEqual(reversed, forward);
  assert.equal(renderJourneyReportsMarkdown(reversed), renderJourneyReportsMarkdown(forward));
  assert.doesNotMatch(JSON.stringify(forward), /generatedAt|timestamp|\d{4}-\d{2}-\d{2}T/);
});

test('markdown renders steps, blockers, limits and escapes pipes', () => {
  const source = inventory({ 2.05: 'gated' });
  source.items.find((entry) => entry.id === '2.05').title = 'Registration | gated';
  const markdown = renderJourneyReportsMarkdown(buildJourneyReports(source));
  assert.match(markdown, /# CareerScope candidate and admin journey reports/);
  assert.match(markdown, /Status: \*\*NOT READY\*\* · Registration: closed/);
  assert.match(markdown, /## Candidate journey \(22\.04\)/);
  assert.match(markdown, /## Admin journey \(22\.06\)/);
  assert.match(markdown, /Verified steps: 15\/16 \(93\.8%\)/);
  assert.match(
    markdown,
    /\| 1 \| Registration \| 2\.05 \| Registration \\\| gated \| 2 \| gated \|/,
  );
  assert.match(markdown, /- Step 1 Registration \(2\.05\): gated/);
  assert.match(markdown, /## Limits/);
  const ready = renderJourneyReportsMarkdown(buildJourneyReports(inventory()));
  assert.match(ready, /Blockers \(unverified steps\):\n\nNone\./);
});

test('fail-closed on missing step ids and malformed inventory or definitions', () => {
  const missing = inventory();
  missing.items = missing.items.filter((entry) => entry.id !== '20.03');
  assert.throws(
    () => buildJourneyReports(missing),
    /journey candidate step "Job discovery and trust evaluation" references missing traceability item: 20\.03/,
  );
  assert.throws(() => buildJourneyReports(null), /items array/);
  assert.throws(() => buildJourneyReports({ items: [] }), /no items/);
  assert.throws(
    () => buildJourneyReports({ items: [item('1.01'), item('1.01')] }),
    /duplicate traceability item id: 1\.01/,
  );
  assert.throws(
    () => buildJourneyReports({ items: [item('1.01', 'done')] }),
    /unknown status: done/,
  );
  assert.throws(() => buildJourneyReports(inventory(), 'recruiter'), /--journey must be/);
  const journey = (steps) => [{ id: 'candidate', title: 'Candidate', reportItem: '22.04', steps }];
  assert.throws(() => buildJourneyReports(inventory(), 'all', []), /non-empty array/);
  assert.throws(
    () => buildJourneyReports(inventory(), 'all', journey([])),
    /steps must be a non-empty array/,
  );
  assert.throws(
    () =>
      buildJourneyReports(
        inventory(),
        'all',
        journey([
          { name: 'One', itemId: '2.05' },
          { name: 'Two', itemId: '2.05' },
        ]),
      ),
    /duplicate step for traceability item 2\.05/,
  );
  assert.throws(
    () => buildJourneyReports(inventory(), 'all', journey([{ name: 'One', itemId: 'x' }])),
    /malformed traceability item id: x/,
  );
  assert.throws(
    () => buildJourneyReports(inventory(), 'all', journey([{ name: ' ', itemId: '2.05' }])),
    /every step needs a name/,
  );
});

test('CLI defaults to JSON for all journeys, supports selection and markdown, writes nothing on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'journey-reports-'));
  const source = join(dir, 'traceability.json');
  const out = join(dir, 'report.json');
  const script = new URL('./generate-journey-reports.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  writeFileSync(source, JSON.stringify(inventory({ 2.05: 'gated' })));
  const json = run(['--traceability', source]);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.kind, 'journey-reports');
  assert.equal(parsed.status, 'NOT READY');
  assert.deepEqual(
    parsed.journeys.map((journey) => journey.id),
    ['candidate', 'admin'],
  );
  const adminOnly = run(['--traceability', source, '--journey', 'admin']);
  assert.equal(adminOnly.status, 0, adminOnly.stderr);
  assert.deepEqual(
    JSON.parse(adminOnly.stdout).journeys.map((journey) => journey.id),
    ['admin'],
  );
  const markdown = run(['--traceability', source, '--format', 'markdown', '--out', out]);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(readFileSync(out, 'utf8'), /# CareerScope candidate and admin journey reports/);

  const missingOut = join(dir, 'missing.json');
  const broken = inventory();
  broken.items = broken.items.filter((entry) => entry.id !== '16.16');
  writeFileSync(source, JSON.stringify(broken));
  const missingId = run(['--traceability', source, '--out', missingOut]);
  assert.equal(missingId.status, 1);
  assert.match(missingId.stderr, /FAIL .*references missing traceability item: 16\.16/);
  assert.equal(existsSync(missingOut), false);

  writeFileSync(source, '{not json');
  assert.equal(run(['--traceability', source, '--out', missingOut]).status, 1);
  assert.equal(existsSync(missingOut), false);

  writeFileSync(source, JSON.stringify(inventory()));
  assert.equal(run(['--traceability', source, '--format', 'yaml']).status, 1);
  assert.equal(run(['--traceability', source, '--journey', 'recruiter']).status, 1);
  assert.equal(run(['--traceability', source, '--bogus']).status, 1);
  assert.equal(run(['--traceability', source, 'positional']).status, 1);
  assert.equal(run(['--traceability']).status, 1);
  assert.equal(run(['--traceability', join(dir, 'missing.json')]).status, 1);
});

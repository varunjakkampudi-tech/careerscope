import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  REPORTS,
  buildEngineeringReviewReports,
  renderEngineeringReviewReportsMarkdown,
} from './generate-engineering-review-reports.mjs';

const item = (id, currentStatus = 'verified', patch = {}) => ({
  id,
  stage: Number(id.split('.')[0]),
  stageTitle: `Stage ${id.split('.')[0]}`,
  title: `Item ${id}`,
  currentStatus,
  evidence: ['scripts/release/generate-engineering-review-reports.mjs'],
  tests: ['scripts/release/generate-engineering-review-reports.test.mjs'],
  ...patch,
});

// Inventory covering every declared review area, all verified unless a
// status override is given for an id.
const inventory = (overrides = {}) => {
  const ids = [...new Set(REPORTS.flatMap((report) => report.controls.map((c) => c.itemId)))];
  return { items: ids.map((id) => item(id, overrides[id] ?? 'verified')) };
};

// Declared definitions with the manual gaps cleared, as they would be
// once the manual evidence each gap names actually exists.
const noGaps = () => REPORTS.map((report) => ({ ...report, manualGaps: [] }));

test('every declared review area references a real inventory item, in order', () => {
  const traceability = JSON.parse(
    readFileSync(
      new URL('../../docs/requirements/OWNER-ROADMAP-TRACEABILITY.json', import.meta.url),
      'utf8',
    ),
  );
  const report = buildEngineeringReviewReports(traceability);
  assert.deepEqual(
    report.reports.map((entry) => [entry.id, entry.reportItem, entry.totalControls]),
    [
      ['final-engineering', '22.13', 14],
      ['independent-quality', '20.14', 12],
    ],
  );
  for (const entry of report.reports) {
    assert.deepEqual(
      entry.controls.map((control) => control.control),
      entry.controls.map((_, index) => index + 1),
    );
    for (const control of entry.controls) {
      assert.ok(control.title.length > 0, `${control.itemId} needs a title from the inventory`);
      assert.equal(control.stage, Number(control.itemId.split('.')[0]));
      assert.ok(Array.isArray(control.codeEvidence));
      assert.ok(Array.isArray(control.testEvidence));
    }
    assert.equal(entry.manualGaps.length, 4);
    assert.deepEqual(entry.reasons, [...entry.reasons].sort());
  }
  // Current inventory: both reports stay NOT READY with registration
  // closed. Counts are pinned so an inventory change is a deliberate
  // test update, not a silent drift.
  assert.equal(report.inventory.total, 328);
  assert.equal(report.inventory.verified, 177);
  assert.equal(report.inventory.unverified, 151);
  assert.equal(report.inventory.verifiedPercent, 54);
  assert.deepEqual(report.inventory.countsByStatus, {
    verified: 177,
    partial: 138,
    'in-progress': 0,
    gated: 12,
    'not-started': 1,
  });
  assert.deepEqual(report.inventory.completeStages, [1, 3]);
  assert.deepEqual(
    report.inventory.incompleteStages,
    [2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
  );
  assert.deepEqual(report.inventory.gatedItemIds, [
    '2.05',
    '18.07',
    '18.08',
    '18.09',
    '18.12',
    '19.14',
    '20.01',
    '20.07',
    '20.08',
    '21.11',
    '21.12',
    '22.05',
  ]);
  assert.deepEqual(report.inventory.notStartedItemIds, ['5.06']);
  assert.equal(report.inventory.evidence.withCodeEvidence, 328);
  assert.deepEqual(report.inventory.evidence.withoutCodeEvidence, []);
  assert.equal(report.inventory.evidence.withTestEvidence, 316);
  assert.equal(report.inventory.evidence.withoutTestEvidence.length, 12);
  assert.ok(!report.inventory.evidence.withoutTestEvidence.includes('20.14'));
  assert.equal(report.inventory.evidence.complete, false);
  const stages14 = report.inventory.stages.filter((stage) => stage.stage <= 4);
  assert.equal(
    stages14.reduce((sum, stage) => sum + stage.verified, 0),
    50,
  );
  assert.equal(
    stages14.reduce((sum, stage) => sum + stage.total, 0),
    57,
  );
  const [finalEngineering, independentQuality] = report.reports;
  assert.deepEqual(finalEngineering.countsByStatus, {
    verified: 9,
    partial: 5,
    'in-progress': 0,
    gated: 0,
    'not-started': 0,
  });
  assert.equal(finalEngineering.verifiedPercent, 64.3);
  assert.deepEqual(
    finalEngineering.blockers.map((control) => control.itemId),
    ['20.13', '21.03', '21.10', '22.01', '22.12'],
  );
  assert.deepEqual(independentQuality.countsByStatus, {
    verified: 2,
    partial: 10,
    'in-progress': 0,
    gated: 0,
    'not-started': 0,
  });
  assert.equal(independentQuality.verifiedPercent, 16.7);
  assert.equal(independentQuality.blockers.length, 10);
  for (const entry of report.reports) {
    assert.ok(entry.reasons.some((reason) => /only 177\/328/.test(reason)));
    assert.ok(entry.reasons.some((reason) => /12 gated traceability/.test(reason)));
    assert.ok(entry.reasons.some((reason) => /evidence mapping incomplete/.test(reason)));
    assert.ok(entry.reasons.some((reason) => /4 manual gap/.test(reason)));
    assert.ok(entry.manualGaps.some((gap) => /exact-head CI on the current head/.test(gap)));
  }
  assert.equal(report.status, 'NOT READY');
  assert.equal(report.releaseReady, false);
  assert.equal(report.registration, 'closed');
  assert.match(report.conclusion, /not a final engineering review/);
  assert.match(report.conclusion, /independent quality review of a release candidate/);
});

test('counts, blockers and NOT READY while any area or item is unverified or gated', () => {
  const report = buildEngineeringReviewReports(
    inventory({ '21.10': 'gated', 20.02: 'partial', 20.13: 'not-started' }),
  );
  const [finalEngineering, independentQuality] = report.reports;
  assert.equal(finalEngineering.status, 'NOT READY');
  assert.deepEqual(
    finalEngineering.blockers.map((control) => [control.itemId, control.status]),
    [
      ['20.13', 'not-started'],
      ['21.10', 'gated'],
    ],
  );
  assert.ok(finalEngineering.reasons.some((reason) => /only 12\/14 review areas/.test(reason)));
  assert.ok(finalEngineering.reasons.some((reason) => /1 gated traceability/.test(reason)));
  assert.deepEqual(
    independentQuality.blockers.map((control) => control.itemId),
    ['20.02', '20.13'],
  );
  assert.equal(report.status, 'NOT READY');
});

test('manual gaps alone keep a report NOT READY even when everything is verified', () => {
  const report = buildEngineeringReviewReports(inventory());
  assert.equal(report.status, 'NOT READY');
  assert.equal(report.releaseReady, false);
  assert.equal(report.inventory.verifiedPercent, 100);
  assert.equal(report.inventory.evidence.complete, true);
  for (const entry of report.reports) {
    assert.equal(entry.verifiedPercent, 100);
    assert.deepEqual(entry.blockers, []);
    assert.deepEqual(entry.reasons, ['4 manual gap(s) remain']);
    assert.equal(entry.ready, false);
  }
});

test('incomplete evidence mapping alone keeps a report NOT READY', () => {
  const source = inventory();
  source.items.find((entry) => entry.id === '1.01').tests = [];
  source.items.find((entry) => entry.id === '20.02').evidence = [];
  const report = buildEngineeringReviewReports(source, 'all', noGaps());
  assert.equal(report.status, 'NOT READY');
  assert.equal(report.inventory.evidence.complete, false);
  assert.deepEqual(report.inventory.evidence.withoutCodeEvidence, ['20.02']);
  assert.deepEqual(report.inventory.evidence.withoutTestEvidence, ['1.01']);
  for (const entry of report.reports)
    assert.deepEqual(entry.reasons, [
      'evidence mapping incomplete: 1 item(s) without code evidence, ' +
        '1 item(s) without test evidence',
    ]);
});

test('READY only when every area and item is verified, mapping complete, no manual gap', () => {
  const ready = buildEngineeringReviewReports(inventory(), 'all', noGaps());
  assert.equal(ready.status, 'READY');
  assert.equal(ready.releaseReady, true);
  assert.equal(ready.registration, 'closed');
  for (const entry of ready.reports) {
    assert.equal(entry.status, 'READY');
    assert.equal(entry.verifiedPercent, 100);
    assert.deepEqual(entry.blockers, []);
    assert.deepEqual(entry.manualGaps, []);
    assert.deepEqual(entry.reasons, []);
  }
  assert.match(ready.conclusion, /Registration stays closed until separately opened/);
  for (const id of ['final-engineering', 'independent-quality']) {
    const only = buildEngineeringReviewReports(inventory(), id, noGaps());
    assert.deepEqual(
      only.reports.map((entry) => entry.id),
      [id],
    );
    assert.equal(only.status, 'READY');
    assert.equal(buildEngineeringReviewReports(inventory(), id).status, 'NOT READY');
  }
});

test('deterministic regardless of inventory order, with no timestamp', () => {
  const source = inventory({ '21.10': 'gated', 20.02: 'partial' });
  const forward = buildEngineeringReviewReports(source);
  const reversed = buildEngineeringReviewReports({ items: [...source.items].reverse() });
  assert.deepEqual(reversed, forward);
  assert.equal(
    renderEngineeringReviewReportsMarkdown(reversed),
    renderEngineeringReviewReportsMarkdown(forward),
  );
  assert.doesNotMatch(JSON.stringify(forward), /generatedAt|timestamp|\d{4}-\d{2}-\d{2}T/);
});

test('markdown renders summary, areas, blockers, manual gaps, limits and escapes pipes', () => {
  const source = inventory({ '21.10': 'gated' });
  source.items.find((entry) => entry.id === '21.10').title = 'Failed-release | blocking';
  const markdown = renderEngineeringReviewReportsMarkdown(buildEngineeringReviewReports(source));
  assert.match(markdown, /# CareerScope final engineering and independent quality review reports/);
  assert.match(markdown, /Status: \*\*NOT READY\*\* · Registration: closed/);
  assert.match(markdown, /## Inventory summary/);
  assert.match(markdown, /- Verified: \d+\/\d+ \(/);
  assert.match(markdown, /## Final engineering review report \(22\.13\)/);
  assert.match(markdown, /## Independent quality review report \(20\.14\)/);
  assert.match(markdown, /Verified review areas: 13\/14 \(92\.9%\)/);
  assert.match(markdown, /Verified review areas: 12\/12 \(100%\)/);
  assert.match(markdown, /\| Failed-release \\\| blocking \| 21 \| gated \|/);
  assert.match(markdown, /- Area 12 Failed-release blocking \(21\.10\): gated/);
  assert.match(markdown, /Manual gaps:/);
  assert.match(markdown, /- No final engineering review of the complete application/);
  assert.match(markdown, /- No independent quality review of the complete application/);
  assert.match(markdown, /## Limits/);
  const ready = renderEngineeringReviewReportsMarkdown(
    buildEngineeringReviewReports(inventory(), 'all', noGaps()),
  );
  assert.match(ready, /Blockers \(unverified review areas\):\n\nNone\./);
  assert.match(ready, /Manual gaps:\n\nNone\./);
});

test('fail-closed on missing area ids and malformed inventory or definitions', () => {
  const missing = inventory();
  missing.items = missing.items.filter((entry) => entry.id !== '22.01');
  assert.throws(
    () => buildEngineeringReviewReports(missing),
    /report final-engineering control "Complete feature matrix" references missing traceability item: 22\.01/,
  );
  assert.throws(() => buildEngineeringReviewReports(null), /items array/);
  assert.throws(() => buildEngineeringReviewReports({ items: [] }), /no items/);
  assert.throws(
    () => buildEngineeringReviewReports({ items: [item('1.01'), item('1.01')] }),
    /duplicate traceability item id: 1\.01/,
  );
  assert.throws(
    () => buildEngineeringReviewReports({ items: [item('1.01', 'done')] }),
    /unknown status: done/,
  );
  assert.throws(() => buildEngineeringReviewReports(inventory(), 'load'), /--report must be/);
  const definition = (patch) => [
    {
      id: 'final-engineering',
      title: 'Final',
      reportItem: '22.13',
      controls: [{ name: 'One', itemId: '1.01' }],
      manualGaps: [],
      ...patch,
    },
  ];
  assert.throws(() => buildEngineeringReviewReports(inventory(), 'all', []), /non-empty array/);
  assert.throws(
    () => buildEngineeringReviewReports(inventory(), 'all', definition({ controls: [] })),
    /controls must be a non-empty array/,
  );
  assert.throws(
    () =>
      buildEngineeringReviewReports(
        inventory(),
        'all',
        definition({
          controls: [
            { name: 'One', itemId: '1.01' },
            { name: 'Two', itemId: '1.01' },
          ],
        }),
      ),
    /duplicate control for traceability item 1\.01/,
  );
  assert.throws(
    () =>
      buildEngineeringReviewReports(
        inventory(),
        'all',
        definition({ controls: [{ name: 'One', itemId: 'x' }] }),
      ),
    /malformed traceability item id: x/,
  );
  assert.throws(
    () =>
      buildEngineeringReviewReports(
        inventory(),
        'all',
        definition({ controls: [{ name: ' ', itemId: '1.01' }] }),
      ),
    /every control needs a name/,
  );
  assert.throws(
    () => buildEngineeringReviewReports(inventory(), 'all', definition({ manualGaps: 'none' })),
    /manualGaps must be an array/,
  );
  assert.throws(
    () => buildEngineeringReviewReports(inventory(), 'all', definition({ manualGaps: [' '] })),
    /every manual gap must be a non-empty string/,
  );
  assert.throws(
    () =>
      buildEngineeringReviewReports(
        inventory(),
        'all',
        definition({ manualGaps: ['Gap.', 'Gap.'] }),
      ),
    /duplicate manual gap/,
  );
});

test('CLI defaults to JSON for both reports, supports selection and markdown, writes nothing on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'engineering-review-reports-'));
  const source = join(dir, 'traceability.json');
  const out = join(dir, 'report.json');
  const script = new URL('./generate-engineering-review-reports.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  writeFileSync(source, JSON.stringify(inventory({ '21.10': 'gated' })));
  const json = run(['--traceability', source]);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.kind, 'engineering-review-reports');
  assert.equal(parsed.status, 'NOT READY');
  assert.deepEqual(
    parsed.reports.map((entry) => entry.id),
    ['final-engineering', 'independent-quality'],
  );
  for (const id of ['final-engineering', 'independent-quality']) {
    const only = run(['--traceability', source, '--report', id]);
    assert.equal(only.status, 0, only.stderr);
    assert.deepEqual(
      JSON.parse(only.stdout).reports.map((entry) => entry.id),
      [id],
    );
  }
  const markdown = run(['--traceability', source, '--format', 'markdown', '--out', out]);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(
    readFileSync(out, 'utf8'),
    /# CareerScope final engineering and independent quality review reports/,
  );

  const missingOut = join(dir, 'missing.json');
  const broken = inventory();
  broken.items = broken.items.filter((entry) => entry.id !== '22.12');
  writeFileSync(source, JSON.stringify(broken));
  const missingId = run(['--traceability', source, '--out', missingOut]);
  assert.equal(missingId.status, 1);
  assert.match(missingId.stderr, /FAIL .*references missing traceability item: 22\.12/);
  assert.equal(existsSync(missingOut), false);

  writeFileSync(source, '{not json');
  assert.equal(run(['--traceability', source, '--out', missingOut]).status, 1);
  assert.equal(existsSync(missingOut), false);

  writeFileSync(source, JSON.stringify(inventory()));
  assert.equal(run(['--traceability', source, '--format', 'yaml']).status, 1);
  assert.equal(run(['--traceability', source, '--report', 'load']).status, 1);
  assert.equal(run(['--traceability', source, '--bogus']).status, 1);
  assert.equal(run(['--traceability', source, 'positional']).status, 1);
  assert.equal(run(['--traceability', source, '--format', 'json', '--format', 'json']).status, 1);
  assert.equal(run(['--traceability']).status, 1);
  assert.equal(run(['--traceability', join(dir, 'missing.json')]).status, 1);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  REPORTS,
  buildAssuranceReports,
  renderAssuranceReportsMarkdown,
} from './generate-assurance-reports.mjs';

const item = (id, currentStatus = 'verified', patch = {}) => ({
  id,
  stage: Number(id.split('.')[0]),
  stageTitle: `Stage ${id.split('.')[0]}`,
  title: `Item ${id}`,
  currentStatus,
  evidence: ['scripts/release/generate-assurance-reports.mjs'],
  tests: ['scripts/release/generate-assurance-reports.test.mjs'],
  ...patch,
});

// Inventory covering every declared control, all verified unless a
// status override is given for an id.
const inventory = (overrides = {}) => {
  const ids = [...new Set(REPORTS.flatMap((report) => report.controls.map((c) => c.itemId)))];
  return { items: ids.map((id) => item(id, overrides[id] ?? 'verified')) };
};

// Declared definitions with the manual gaps cleared, as they would be
// once the manual evidence each gap names actually exists.
const noGaps = () => REPORTS.map((report) => ({ ...report, manualGaps: [] }));

test('every declared control references a real inventory item, in order', () => {
  const traceability = JSON.parse(
    readFileSync(
      new URL('../../docs/requirements/OWNER-ROADMAP-TRACEABILITY.json', import.meta.url),
      'utf8',
    ),
  );
  const report = buildAssuranceReports(traceability);
  assert.deepEqual(
    report.reports.map((entry) => [entry.id, entry.reportItem, entry.totalControls]),
    [
      ['security', '22.07', 14],
      ['accessibility', '22.08', 12],
      ['performance', '22.09', 7],
      ['ci', '22.10', 12],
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
  }
  // Current inventory: all four reports stay NOT READY with registration
  // closed. Counts are pinned so an inventory change is a deliberate
  // test update, not a silent drift.
  const [security, accessibility, performance, ci] = report.reports;
  assert.deepEqual(security.countsByStatus, {
    verified: 10,
    partial: 4,
    'in-progress': 0,
    gated: 0,
    'not-started': 0,
  });
  assert.equal(security.verifiedPercent, 71.4);
  assert.deepEqual(
    security.blockers.map((control) => control.itemId),
    ['4.02', '19.07', '19.18', '20.10'],
  );
  assert.deepEqual(accessibility.countsByStatus, {
    verified: 7,
    partial: 5,
    'in-progress': 0,
    gated: 0,
    'not-started': 0,
  });
  assert.equal(accessibility.verifiedPercent, 58.3);
  assert.deepEqual(performance.countsByStatus, {
    verified: 4,
    partial: 3,
    'in-progress': 0,
    gated: 0,
    'not-started': 0,
  });
  assert.equal(performance.verifiedPercent, 57.1);
  assert.deepEqual(
    performance.blockers.map((control) => control.itemId),
    ['19.15', '19.12', '20.12'],
  );
  assert.deepEqual(ci.countsByStatus, {
    verified: 10,
    partial: 2,
    'in-progress': 0,
    gated: 0,
    'not-started': 0,
  });
  assert.equal(ci.verifiedPercent, 83.3);
  assert.deepEqual(
    ci.blockers.map((control) => control.itemId),
    ['19.18', '21.10'],
  );
  assert.equal(report.status, 'NOT READY');
  assert.equal(report.releaseReady, false);
  assert.equal(report.registration, 'closed');
  assert.match(report.conclusion, /not a final security audit, accessibility/);
  assert.match(report.conclusion, /performance report/);
  assert.match(report.conclusion, /CI validation evidence/);
  assert.ok(report.limits.some((limit) => /penetration test/.test(limit)));
  assert.ok(accessibility.manualGaps.some((gap) => /screen-reader session evidence/.test(gap)));
  assert.ok(performance.manualGaps.some((gap) => /production-like load test/.test(gap)));
  assert.ok(performance.manualGaps.some((gap) => /workflow_dispatch only/.test(gap)));
  assert.ok(performance.manualGaps.some((gap) => /[Nn]o production-like load test/.test(gap)));
  assert.ok(ci.manualGaps.some((gap) => /exact-candidate final CI evidence/.test(gap)));
  assert.ok(ci.manualGaps.some((gap) => /exact-head CI on the current head/.test(gap)));
  assert.ok(ci.manualGaps.some((gap) => /scheduled-run execution evidence is pending/.test(gap)));
  assert.ok(ci.manualGaps.some((gap) => /Workflow files were not edited/.test(gap)));
});

test('counts, blockers and NOT READY while any control is unverified or gated', () => {
  const report = buildAssuranceReports(
    inventory({
      19.07: 'gated',
      17.17: 'partial',
      17.18: 'not-started',
      19.15: 'gated',
      '21.10': 'not-started',
    }),
  );
  const [security, accessibility, performance, ci] = report.reports;
  assert.equal(security.status, 'NOT READY');
  assert.equal(security.ready, false);
  assert.deepEqual(
    security.blockers.map((control) => [control.itemId, control.status]),
    [['19.07', 'gated']],
  );
  assert.ok(security.reasons.some((reason) => /1 gated control/.test(reason)));
  assert.ok(security.reasons.some((reason) => /only 13\/14/.test(reason)));
  assert.deepEqual(security.reasons, [...security.reasons].sort());
  assert.deepEqual(
    accessibility.blockers.map((control) => control.itemId),
    ['17.17', '17.18'],
  );
  assert.deepEqual(
    performance.blockers.map((control) => [control.itemId, control.status]),
    [['19.15', 'gated']],
  );
  assert.ok(performance.reasons.some((reason) => /only 6\/7/.test(reason)));
  assert.deepEqual(
    ci.blockers.map((control) => [control.itemId, control.status]),
    [['21.10', 'not-started']],
  );
  assert.ok(ci.reasons.some((reason) => /only 11\/12/.test(reason)));
  assert.equal(report.status, 'NOT READY');
});

test('manual gaps alone keep a report NOT READY even when every control is verified', () => {
  const report = buildAssuranceReports(inventory());
  assert.equal(report.status, 'NOT READY');
  assert.equal(report.releaseReady, false);
  for (const entry of report.reports) {
    assert.equal(entry.verifiedPercent, 100);
    assert.deepEqual(entry.blockers, []);
    assert.deepEqual(entry.reasons, ['4 manual gap(s) remain']);
    assert.equal(entry.ready, false);
  }
});

test('READY only when every control is verified and no manual gap remains', () => {
  const ready = buildAssuranceReports(inventory(), 'all', noGaps());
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
  // Selecting one report ignores the other report's blockers.
  const securityOnly = buildAssuranceReports(inventory({ 17.17: 'partial' }), 'security', noGaps());
  assert.equal(securityOnly.reports.length, 1);
  assert.equal(securityOnly.reports[0].id, 'security');
  assert.equal(securityOnly.status, 'READY');
  const accessibilityOnly = buildAssuranceReports(inventory(), 'accessibility');
  assert.equal(accessibilityOnly.reports.length, 1);
  assert.equal(accessibilityOnly.status, 'NOT READY');
  for (const id of ['performance', 'ci']) {
    const only = buildAssuranceReports(inventory(), id, noGaps());
    assert.deepEqual(
      only.reports.map((entry) => entry.id),
      [id],
    );
    assert.equal(only.status, 'READY');
    assert.equal(buildAssuranceReports(inventory(), id).status, 'NOT READY');
  }
});

test('deterministic regardless of inventory order, with no timestamp', () => {
  const source = inventory({ 19.07: 'gated', 17.17: 'partial' });
  const forward = buildAssuranceReports(source);
  const reversed = buildAssuranceReports({ items: [...source.items].reverse() });
  assert.deepEqual(reversed, forward);
  assert.equal(renderAssuranceReportsMarkdown(reversed), renderAssuranceReportsMarkdown(forward));
  assert.doesNotMatch(JSON.stringify(forward), /generatedAt|timestamp|\d{4}-\d{2}-\d{2}T/);
});

test('markdown renders controls, blockers, manual gaps, limits and escapes pipes', () => {
  const source = inventory({ 19.07: 'gated' });
  source.items.find((entry) => entry.id === '19.07').title = 'Security | privacy tests';
  const markdown = renderAssuranceReportsMarkdown(buildAssuranceReports(source));
  assert.match(markdown, /# CareerScope security, accessibility, performance and CI reports/);
  assert.match(markdown, /Status: \*\*NOT READY\*\* · Registration: closed/);
  assert.match(markdown, /## Security audit report \(22\.07\)/);
  assert.match(markdown, /## Accessibility report \(22\.08\)/);
  assert.match(markdown, /## Performance report \(22\.09\)/);
  assert.match(markdown, /## CI validation evidence report \(22\.10\)/);
  assert.match(markdown, /Verified controls: 7\/7 \(100%\)/);
  assert.match(markdown, /Verified controls: 12\/12 \(100%\)/);
  assert.match(markdown, /Verified controls: 13\/14 \(92\.9%\)/);
  assert.match(markdown, /\| Security \\| privacy tests \| 19 \| gated \|/);
  assert.match(markdown, /- Control 11 Security and privacy tests \(19\.07\): gated/);
  assert.match(markdown, /Manual gaps:/);
  assert.match(markdown, /- No penetration test or DAST has been performed\./);
  assert.match(markdown, /- No production-like load test has been performed/);
  assert.match(markdown, /- No exact-candidate final CI evidence exists for a release\./);
  assert.match(markdown, /## Limits/);
  const ready = renderAssuranceReportsMarkdown(buildAssuranceReports(inventory(), 'all', noGaps()));
  assert.match(ready, /Blockers \(unverified controls\):\n\nNone\./);
  assert.match(ready, /Manual gaps:\n\nNone\./);
});

test('fail-closed on missing control ids and malformed inventory or definitions', () => {
  const missing = inventory();
  missing.items = missing.items.filter((entry) => entry.id !== '17.17');
  assert.throws(
    () => buildAssuranceReports(missing),
    /report accessibility control "WCAG 2\.2 AA" references missing traceability item: 17\.17/,
  );
  assert.throws(() => buildAssuranceReports(null), /items array/);
  assert.throws(() => buildAssuranceReports({ items: [] }), /no items/);
  assert.throws(
    () => buildAssuranceReports({ items: [item('1.01'), item('1.01')] }),
    /duplicate traceability item id: 1\.01/,
  );
  assert.throws(
    () => buildAssuranceReports({ items: [item('1.01', 'done')] }),
    /unknown status: done/,
  );
  assert.throws(() => buildAssuranceReports(inventory(), 'load'), /--report must be/);
  const missingPerformance = inventory();
  missingPerformance.items = missingPerformance.items.filter((entry) => entry.id !== '19.15');
  assert.throws(
    () => buildAssuranceReports(missingPerformance, 'performance'),
    /report performance control "Performance\/load testing" references missing traceability item: 19\.15/,
  );
  const missingCi = inventory();
  missingCi.items = missingCi.items.filter((entry) => entry.id !== '21.10');
  assert.throws(
    () => buildAssuranceReports(missingCi, 'ci'),
    /report ci control "Failed-release blocking" references missing traceability item: 21\.10/,
  );
  const definition = (patch) => [
    {
      id: 'security',
      title: 'Security',
      reportItem: '22.07',
      controls: [{ name: 'One', itemId: '2.03' }],
      manualGaps: [],
      ...patch,
    },
  ];
  assert.throws(() => buildAssuranceReports(inventory(), 'all', []), /non-empty array/);
  assert.throws(
    () => buildAssuranceReports(inventory(), 'all', definition({ controls: [] })),
    /controls must be a non-empty array/,
  );
  assert.throws(
    () =>
      buildAssuranceReports(
        inventory(),
        'all',
        definition({
          controls: [
            { name: 'One', itemId: '2.03' },
            { name: 'Two', itemId: '2.03' },
          ],
        }),
      ),
    /duplicate control for traceability item 2\.03/,
  );
  assert.throws(
    () =>
      buildAssuranceReports(
        inventory(),
        'all',
        definition({ controls: [{ name: 'One', itemId: 'x' }] }),
      ),
    /malformed traceability item id: x/,
  );
  assert.throws(
    () =>
      buildAssuranceReports(
        inventory(),
        'all',
        definition({ controls: [{ name: ' ', itemId: '2.03' }] }),
      ),
    /every control needs a name/,
  );
  assert.throws(
    () => buildAssuranceReports(inventory(), 'all', definition({ manualGaps: 'none' })),
    /manualGaps must be an array/,
  );
  assert.throws(
    () => buildAssuranceReports(inventory(), 'all', definition({ manualGaps: [' '] })),
    /every manual gap must be a non-empty string/,
  );
  assert.throws(
    () => buildAssuranceReports(inventory(), 'all', definition({ manualGaps: ['Gap.', 'Gap.'] })),
    /duplicate manual gap/,
  );
});

test('CLI defaults to JSON for all four reports, supports selection and markdown, writes nothing on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'assurance-reports-'));
  const source = join(dir, 'traceability.json');
  const out = join(dir, 'report.json');
  const script = new URL('./generate-assurance-reports.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  writeFileSync(source, JSON.stringify(inventory({ 19.07: 'gated' })));
  const json = run(['--traceability', source]);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.kind, 'assurance-reports');
  assert.equal(parsed.status, 'NOT READY');
  assert.deepEqual(
    parsed.reports.map((entry) => entry.id),
    ['security', 'accessibility', 'performance', 'ci'],
  );
  const securityOnly = run(['--traceability', source, '--report', 'security']);
  assert.equal(securityOnly.status, 0, securityOnly.stderr);
  assert.deepEqual(
    JSON.parse(securityOnly.stdout).reports.map((entry) => entry.id),
    ['security'],
  );
  for (const id of ['performance', 'ci']) {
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
    /# CareerScope security, accessibility, performance and CI reports/,
  );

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
  assert.equal(run(['--traceability', source, '--report', 'load']).status, 1);
  assert.equal(run(['--traceability', source, '--bogus']).status, 1);
  assert.equal(run(['--traceability', source, 'positional']).status, 1);
  assert.equal(run(['--traceability', source, '--format', 'json', '--format', 'json']).status, 1);
  assert.equal(run(['--traceability']).status, 1);
  assert.equal(run(['--traceability', join(dir, 'missing.json')]).status, 1);
});

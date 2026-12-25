import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  EXPECTED_TOTAL_REQUIREMENTS,
  MANUAL_GAPS,
  buildFinalReadinessReport,
  renderFinalReadinessReportMarkdown,
} from './generate-final-readiness-report.mjs';
import { parseActiveBlockers } from './generate-blocker-report.mjs';

const SHA = 'd21b5854ffdd37e84d5dbd17bf8b1f0b37f016ab';
const item = (patch = {}) => ({
  id: '1.01',
  stage: 1,
  stageTitle: 'Foundations',
  title: 'First item',
  currentStatus: 'verified',
  evidence: ['scripts/release/generate-final-readiness-report.mjs'],
  tests: ['scripts/release/generate-final-readiness-report.test.mjs'],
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
].join('\n');
const emptyBlockersMarkdown = [
  '| ID | Blocker | Affects | Owner action |',
  '| --- | --- | --- | --- |',
  '',
].join('\n');
const artifactRecord = (path = 'sbom.cdx.json', content = '{"bom":true}') => ({
  path,
  sha256: createHash('sha256').update(content).digest('hex'),
  sizeBytes: Buffer.byteLength(content),
});
const baseInput = () => ({
  version: '3.0.0',
  commit: SHA,
  date: '2026-12-21',
  ci: null,
  artifacts: [],
  traceability: inventory(),
  activeBlockers: parseActiveBlockers(blockersMarkdown),
});
const verifiedInventory = (count = EXPECTED_TOTAL_REQUIREMENTS) => ({
  items: Array.from({ length: count }, (_, index) =>
    item({ id: `1.${String(index + 1).padStart(2, '0')}`, title: `Item ${index + 1}` }),
  ),
});
const readyInput = () => ({
  ...baseInput(),
  ci: { runId: '1217', runUrl: 'https://github.com/example/repo/actions/runs/1217' },
  artifacts: [artifactRecord()],
  traceability: verifiedInventory(),
  activeBlockers: parseActiveBlockers(emptyBlockersMarkdown),
  manualGaps: [],
});

test('real inventory: 181/328 verified, NOT READY with gated/blocker/artifact/CI reasons', () => {
  const root = new URL('../..', import.meta.url).pathname;
  const traceability = JSON.parse(
    readFileSync(join(root, 'docs/requirements/OWNER-ROADMAP-TRACEABILITY.json'), 'utf8'),
  );
  const activeBlockers = parseActiveBlockers(readFileSync(join(root, 'docs/BLOCKERS.md'), 'utf8'));
  const report = buildFinalReadinessReport({ ...baseInput(), traceability, activeBlockers });
  assert.equal(report.kind, 'final-readiness-report');
  assert.equal(report.status, 'NOT READY');
  assert.equal(report.releaseReady, false);
  assert.equal(report.registration, 'closed');
  assert.equal(report.total, 328);
  assert.equal(report.verifiedPercent, 55.2);
  assert.deepEqual(report.countsByStatus, {
    verified: 181,
    partial: 134,
    'in-progress': 0,
    gated: 12,
    'not-started': 1,
  });
  assert.equal(report.gatedItemIds.length, 12);
  assert.deepEqual(report.activeBlockerIds, ['B-03', 'B-05', 'B-06', 'B-07', 'B-08']);
  assert.deepEqual(report.artifacts, []);
  assert.equal(report.releaseCandidate.artifactsRetained, false);
  assert.match(report.releaseCandidate.note, /No release candidate artifacts retained/);
  assert.equal(report.ci, null);
  assert.deepEqual(report.reasons, [...report.reasons].sort());
  assert.ok(report.reasons.some((reason) => /only 181\/328 .*partial: 134/.test(reason)));
  assert.ok(
    report.reasons.some((reason) => /12 gated traceability item\(s\) remain:/.test(reason)),
  );
  assert.ok(
    report.reasons.some((reason) =>
      /5 active blocker\(s\) remain: B-03, B-05, B-06, B-07, B-08/.test(reason),
    ),
  );
  assert.ok(report.reasons.includes('no release candidate artifacts retained'));
  assert.ok(report.reasons.includes('no CI run reference supplied'));
  assert.equal(report.expectedTotal, 328);
  assert.equal(report.completion.expectedTotal, 328);
  assert.ok(report.reasons.includes(`${MANUAL_GAPS.length} manual gap(s) remain`));
  assert.ok(!report.reasons.some((reason) => /expected 328/.test(reason)));
  assert.match(report.conclusion, /NOT READY/);
  assert.match(report.conclusion, /Registration stays closed/);
  assert.ok(report.manualGaps.some((gap) => /no RC tag and no GitHub Release/.test(gap)));
  assert.ok(report.manualGaps.some((gap) => /not release evidence/.test(gap)));
  assert.ok(report.manualGaps.some((gap) => /B-03.*B-06.*B-05/.test(gap)));
  assert.ok(report.manualGaps.some((gap) => /Owner approval is required/.test(gap)));
  // Per-stage completion is recomputed from the same inventory.
  assert.equal(
    report.countsByStage.reduce((sum, stage) => sum + stage.total, 0),
    328,
  );
  assert.equal(
    report.countsByStage.reduce((sum, stage) => sum + stage.verified, 0),
    181,
  );
  const stages14 = report.countsByStage.filter((stage) => stage.stage <= 4);
  assert.equal(
    stages14.reduce((sum, stage) => sum + stage.verified, 0),
    50,
  );
  assert.equal(
    stages14.reduce((sum, stage) => sum + stage.total, 0),
    57,
  );
});

test('completion percentage is verified/total only, with per-stage percentages', () => {
  const report = buildFinalReadinessReport(baseInput());
  assert.equal(report.completion.total, 4);
  assert.equal(report.completion.verified, 1);
  assert.equal(report.completion.unverified, 3);
  assert.equal(report.verifiedPercent, 25);
  assert.deepEqual(
    report.countsByStage.map(({ stage, verified, total, verifiedPercent }) => ({
      stage,
      verified,
      total,
      verifiedPercent,
    })),
    [
      { stage: 1, verified: 1, total: 2, verifiedPercent: 50 },
      { stage: 2, verified: 0, total: 2, verifiedPercent: 0 },
    ],
  );
  // Partial credit is never counted: 1 verified + 3 partial is still 25%.
  const partialHeavy = buildFinalReadinessReport({
    ...readyInput(),
    traceability: {
      items: [
        item(),
        item({ id: '1.02', currentStatus: 'partial' }),
        item({ id: '1.03', currentStatus: 'partial' }),
        item({ id: '1.04', currentStatus: 'in-progress' }),
      ],
    },
  });
  assert.equal(partialHeavy.verifiedPercent, 25);
  assert.equal(partialHeavy.status, 'NOT READY');
});

test('READY only with 328/328 verified, zero blockers, artifact, CI and no manual gaps', () => {
  const ready = buildFinalReadinessReport(readyInput());
  assert.equal(ready.status, 'READY');
  assert.equal(ready.releaseReady, true);
  assert.deepEqual(ready.reasons, []);
  assert.equal(ready.registration, 'closed');
  assert.equal(ready.verifiedPercent, 100);
  assert.equal(ready.total, 328);
  assert.equal(ready.expectedTotal, 328);
  assert.deepEqual(ready.manualGaps, []);
  assert.deepEqual(ready.ci, {
    runId: '1217',
    runUrl: 'https://github.com/example/repo/actions/runs/1217',
  });
  assert.equal(ready.artifacts.length, 1);
  assert.match(ready.conclusion, /Registration stays closed until separately opened/);
  assert.match(ready.conclusion, /owner approval is still required/);
  assert.match(ready.conclusion, /328\/328/);
  assert.match(ready.conclusion, /no manual gaps remain/);
});

test('open manual gaps alone keep NOT READY, by default and when explicit', () => {
  assert.equal(EXPECTED_TOTAL_REQUIREMENTS, 328);
  assert.ok(MANUAL_GAPS.length > 0);
  const { manualGaps: _closed, ...withoutGapsInput } = readyInput();
  const byDefault = buildFinalReadinessReport(withoutGapsInput);
  assert.equal(byDefault.status, 'NOT READY');
  assert.equal(byDefault.releaseReady, false);
  assert.deepEqual(byDefault.manualGaps, [...MANUAL_GAPS]);
  assert.deepEqual(byDefault.reasons, [`${MANUAL_GAPS.length} manual gap(s) remain`]);
  const explicit = buildFinalReadinessReport({
    ...readyInput(),
    manualGaps: ['Release candidate owner acceptance is outstanding.'],
  });
  assert.equal(explicit.status, 'NOT READY');
  assert.equal(explicit.releaseReady, false);
  assert.deepEqual(explicit.reasons, ['1 manual gap(s) remain']);
  assert.match(explicit.conclusion, /NOT READY/);
});

test('total requirements pinned to 328: any other total is flagged NOT READY', () => {
  for (const count of [1, 327, 329]) {
    const report = buildFinalReadinessReport({
      ...readyInput(),
      traceability: verifiedInventory(count),
    });
    assert.equal(report.status, 'NOT READY', `total ${count}`);
    assert.equal(report.releaseReady, false, `total ${count}`);
    assert.equal(report.total, count);
    assert.equal(report.expectedTotal, 328);
    assert.equal(report.verifiedPercent, 100);
    assert.deepEqual(report.reasons, [`traceability total is ${count}, expected 328 requirements`]);
  }
});

test('each NOT READY reason alone is enough', () => {
  const cases = [
    [
      'unverified',
      {
        traceability: { items: [item(), item({ id: '1.02', currentStatus: 'partial' })] },
      },
      /only 1\/2 traceability items verified \(1 unverified — partial: 1/,
    ],
    [
      'gated',
      {
        traceability: { items: [item(), item({ id: '1.02', currentStatus: 'gated' })] },
      },
      /1 gated traceability item\(s\) remain: 1\.02/,
    ],
    [
      'blockers',
      { activeBlockers: parseActiveBlockers(blockersMarkdown) },
      /2 active blocker\(s\) remain: B-03, B-05/,
    ],
    ['artifacts', { artifacts: [] }, /no release candidate artifacts retained/],
    ['ci', { ci: null }, /no CI run reference supplied/],
    ['manual-gaps', { manualGaps: ['A gap.'] }, /1 manual gap\(s\) remain/],
    [
      'total',
      { traceability: verifiedInventory(327) },
      /traceability total is 327, expected 328 requirements/,
    ],
  ];
  for (const [name, patch, pattern] of cases) {
    const report = buildFinalReadinessReport({ ...readyInput(), ...patch });
    assert.equal(report.status, 'NOT READY', name);
    assert.equal(report.releaseReady, false, name);
    assert.ok(
      report.reasons.some((reason) => pattern.test(reason)),
      `${name}: ${report.reasons.join('; ')}`,
    );
  }
  // The blocker-only and artifact-only and CI-only cases have exactly one reason.
  assert.deepEqual(
    buildFinalReadinessReport({
      ...readyInput(),
      activeBlockers: parseActiveBlockers(blockersMarkdown),
    }).reasons,
    ['2 active blocker(s) remain: B-03, B-05'],
  );
  assert.deepEqual(buildFinalReadinessReport({ ...readyInput(), artifacts: [] }).reasons, [
    'no release candidate artifacts retained',
  ]);
  assert.deepEqual(buildFinalReadinessReport({ ...readyInput(), ci: null }).reasons, [
    'no CI run reference supplied',
  ]);
  assert.deepEqual(buildFinalReadinessReport({ ...readyInput(), manualGaps: ['A gap.'] }).reasons, [
    '1 manual gap(s) remain',
  ]);
});

test('zero artifacts are reported honestly; supplied artifacts are sorted records', () => {
  const none = buildFinalReadinessReport(baseInput());
  assert.deepEqual(none.artifacts, []);
  assert.equal(none.releaseCandidate.artifactCount, 0);
  assert.match(none.releaseCandidate.note, /none are claimed/);
  const some = buildFinalReadinessReport({
    ...baseInput(),
    artifacts: [artifactRecord('sbom.cdx.json'), artifactRecord('SHA256SUMS', 'abc  app.tar')],
  });
  assert.deepEqual(
    some.artifacts.map((entry) => entry.path),
    ['SHA256SUMS', 'sbom.cdx.json'],
  );
  assert.equal(some.releaseCandidate.artifactsRetained, true);
  assert.ok(!some.reasons.includes('no release candidate artifacts retained'));
});

test('deterministic regardless of inventory, blocker and artifact order; no timestamp', () => {
  const forward = buildFinalReadinessReport({
    ...baseInput(),
    artifacts: [artifactRecord('a.bin', 'a'), artifactRecord('b.bin', 'bb')],
  });
  const reversed = buildFinalReadinessReport({
    ...baseInput(),
    traceability: { items: [...inventory().items].reverse() },
    activeBlockers: [...parseActiveBlockers(blockersMarkdown)].reverse(),
    artifacts: [artifactRecord('b.bin', 'bb'), artifactRecord('a.bin', 'a')],
  });
  assert.deepEqual(reversed, forward);
  assert.equal(
    renderFinalReadinessReportMarkdown(reversed),
    renderFinalReadinessReportMarkdown(forward),
  );
  assert.equal(forward.date, '2026-12-21');
  assert.ok(!('generatedAt' in forward));
  assert.ok(!JSON.stringify(forward).includes('generatedAt'));
});

test('markdown renders candidate, completion, stages, artifacts and escapes pipes', () => {
  const markdown = renderFinalReadinessReportMarkdown(buildFinalReadinessReport(baseInput()));
  assert.match(markdown, /# CareerScope final release-readiness report/);
  assert.match(markdown, /Status: \*\*NOT READY\*\* · Registration: closed/);
  assert.match(markdown, /- Version: 3\.0\.0/);
  assert.match(markdown, new RegExp(`- Commit: ${SHA}`));
  assert.match(markdown, /- Date: 2026-12-21/);
  assert.match(markdown, /no CI run reference supplied/);
  assert.match(markdown, /No release candidate artifacts retained/);
  assert.match(markdown, /Verified: 1\/4 \(25%\)/);
  assert.match(markdown, /\| 1 \| Foundations \| 1 \| 2 \| 50% \|/);
  assert.match(markdown, /\| 2 \| Accounts \| 0 \| 2 \| 0% \|/);
  assert.match(
    markdown,
    /\| B-05 \| No production server is running \| Deployment \| Approve hosting \\\| spend \|/,
  );
  assert.match(markdown, /## Why not ready/);
  assert.match(markdown, /## Manual gaps/);
  const ready = renderFinalReadinessReportMarkdown(buildFinalReadinessReport(readyInput()));
  assert.match(ready, /Status: \*\*READY\*\*/);
  assert.match(ready, /\| sbom\.cdx\.json \| [0-9a-f]{64} \| 12 \|/);
  assert.match(ready, /## Active blockers\n\nNone\./);
  assert.match(ready, /## Manual gaps\n\nNone\./);
  assert.ok(!ready.includes('## Why not ready'));
});

test('fail-closed on malformed inventory, blockers and explicit inputs', () => {
  const input = baseInput();
  assert.throws(() => buildFinalReadinessReport({ ...input, traceability: null }), /items array/);
  assert.throws(
    () => buildFinalReadinessReport({ ...input, traceability: { items: [] } }),
    /no items/,
  );
  assert.throws(
    () =>
      buildFinalReadinessReport({
        ...input,
        traceability: { items: [item(), item({ title: 'Duplicate' })] },
      }),
    /duplicate traceability item id: 1\.01/,
  );
  assert.throws(
    () =>
      buildFinalReadinessReport({
        ...input,
        traceability: { items: [item({ currentStatus: 'done' })] },
      }),
    /unknown status: done/,
  );
  assert.throws(
    () => buildFinalReadinessReport({ ...input, activeBlockers: null }),
    /must be an array/,
  );
  assert.throws(
    () =>
      buildFinalReadinessReport({
        ...input,
        activeBlockers: [
          { id: 'B-03', blocker: 'One', affects: 'Stage 02', ownerAction: 'Act' },
          { id: 'B-03', blocker: 'Two', affects: 'Stage 03', ownerAction: 'Act' },
        ],
      }),
    /duplicate active blocker id: B-03/,
  );
  assert.throws(() => parseActiveBlockers('# Blockers\n\nNo table.\n'), /no active-blocker table/);
  assert.throws(() => buildFinalReadinessReport({ ...input, version: 'three' }), /SemVer/);
  assert.throws(() => buildFinalReadinessReport({ ...input, version: undefined }), /SemVer/);
  assert.throws(() => buildFinalReadinessReport({ ...input, commit: 'not-a-sha' }), /hex SHA/);
  assert.throws(() => buildFinalReadinessReport({ ...input, commit: 'abc' }), /hex SHA/);
  assert.throws(() => buildFinalReadinessReport({ ...input, date: '21-12-2026' }), /YYYY-MM-DD/);
  assert.throws(() => buildFinalReadinessReport({ ...input, date: '2026-02-30' }), /calendar date/);
  assert.throws(
    () => buildFinalReadinessReport({ ...input, ci: { runId: 'run-1' } }),
    /CI run id must be numeric/,
  );
  assert.throws(
    () => buildFinalReadinessReport({ ...input, ci: { runUrl: 'http://example.com/run' } }),
    /must be https/,
  );
  assert.throws(
    () => buildFinalReadinessReport({ ...input, ci: { runUrl: 'not a url' } }),
    /not a valid URL/,
  );
  assert.throws(
    () =>
      buildFinalReadinessReport({
        ...input,
        artifacts: [artifactRecord('a.bin'), artifactRecord('a.bin')],
      }),
    /duplicate artifact/,
  );
  assert.throws(
    () =>
      buildFinalReadinessReport({
        ...input,
        artifacts: [{ path: 'a.bin', sha256: 'xyz', sizeBytes: 3 }],
      }),
    /SHA-256/,
  );
  assert.throws(
    () =>
      buildFinalReadinessReport({
        ...input,
        artifacts: [{ path: 'a.bin', sha256: 'a'.repeat(64), sizeBytes: 0 }],
      }),
    /sizeBytes/,
  );
  assert.throws(
    () => buildFinalReadinessReport({ ...input, artifacts: 'sbom.cdx.json' }),
    /artifacts must be an array/,
  );
  assert.throws(
    () => buildFinalReadinessReport({ ...input, manualGaps: 'none' }),
    /manualGaps must be an array/,
  );
  assert.throws(
    () => buildFinalReadinessReport({ ...input, manualGaps: [' '] }),
    /every manual gap must be a non-empty string/,
  );
  assert.throws(
    () => buildFinalReadinessReport({ ...input, manualGaps: ['Gap.', 'Gap.'] }),
    /duplicate manual gap/,
  );
});

test('CLI hashes artifacts, defaults honestly with none, and writes nothing on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'final-readiness-'));
  const source = join(dir, 'traceability.json');
  const blockers = join(dir, 'BLOCKERS.md');
  const artifactPath = join(dir, 'sbom.cdx.json');
  const emptyArtifact = join(dir, 'empty.bin');
  const out = join(dir, 'report.json');
  const script = new URL('./generate-final-readiness-report.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const explicit = ['--version', '3.0.0', '--commit', SHA, '--date', '2026-12-21'];

  writeFileSync(source, JSON.stringify(inventory()));
  writeFileSync(blockers, blockersMarkdown);
  writeFileSync(artifactPath, '{"bomFormat":"CycloneDX"}\n');
  writeFileSync(emptyArtifact, '');

  const noArtifacts = run([...explicit, '--traceability', source, '--blockers', blockers]);
  assert.equal(noArtifacts.status, 0, noArtifacts.stderr);
  const parsed = JSON.parse(noArtifacts.stdout);
  assert.equal(parsed.status, 'NOT READY');
  assert.deepEqual(parsed.artifacts, []);
  assert.ok(parsed.reasons.includes('no release candidate artifacts retained'));
  assert.ok(parsed.reasons.includes('no CI run reference supplied'));
  assert.ok(parsed.reasons.includes('traceability total is 4, expected 328 requirements'));
  assert.ok(parsed.reasons.includes(`${MANUAL_GAPS.length} manual gap(s) remain`));

  const withArtifact = run([
    ...explicit,
    '--traceability',
    source,
    '--blockers',
    blockers,
    '--artifact',
    artifactPath,
    '--ci-run-id',
    '1217',
    '--out',
    out,
  ]);
  assert.equal(withArtifact.status, 0, withArtifact.stderr);
  const written = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(written.artifacts[0].path, artifactPath);
  assert.equal(written.artifacts[0].sizeBytes, readFileSync(artifactPath).length);
  assert.equal(
    written.artifacts[0].sha256,
    createHash('sha256').update(readFileSync(artifactPath)).digest('hex'),
  );
  assert.ok(!written.reasons.includes('no release candidate artifacts retained'));
  assert.ok(!written.reasons.includes('no CI run reference supplied'));

  // Even a fully verified 328-item inventory with artifact and CI stays
  // NOT READY through the CLI while the declared manual gaps are open:
  // the CLI offers no way to close them.
  writeFileSync(source, JSON.stringify(verifiedInventory()));
  writeFileSync(blockers, emptyBlockersMarkdown);
  const cliOtherwiseReady = run([
    ...explicit,
    '--traceability',
    source,
    '--blockers',
    blockers,
    '--artifact',
    artifactPath,
    '--ci-run-id',
    '1217',
  ]);
  assert.equal(cliOtherwiseReady.status, 0, cliOtherwiseReady.stderr);
  const cliParsed = JSON.parse(cliOtherwiseReady.stdout);
  assert.equal(cliParsed.status, 'NOT READY');
  assert.equal(cliParsed.releaseReady, false);
  assert.deepEqual(cliParsed.reasons, [`${MANUAL_GAPS.length} manual gap(s) remain`]);
  writeFileSync(source, JSON.stringify(inventory()));
  writeFileSync(blockers, blockersMarkdown);

  const markdown = run([
    ...explicit,
    '--traceability',
    source,
    '--blockers',
    blockers,
    '--format',
    'markdown',
  ]);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(markdown.stdout, /# CareerScope final release-readiness report/);

  const badOut = join(dir, 'bad.json');
  const failures = [
    [...explicit, '--traceability', source, '--blockers', blockers, '--artifact', emptyArtifact],
    [
      ...explicit,
      '--traceability',
      source,
      '--blockers',
      blockers,
      '--artifact',
      join(dir, 'missing.bin'),
    ],
    [
      ...explicit,
      '--traceability',
      source,
      '--blockers',
      blockers,
      '--artifact',
      artifactPath,
      '--artifact',
      artifactPath,
    ],
    ['--commit', SHA, '--date', '2026-12-21', '--traceability', source, '--blockers', blockers],
    ['--version', 'three', '--commit', SHA, '--date', '2026-12-21'],
    ['--version', '3.0.0', '--commit', 'nope', '--date', '2026-12-21'],
    ['--version', '3.0.0', '--commit', SHA, '--date', '2026-02-30'],
    [...explicit, '--ci-run-id', 'run-1'],
    [...explicit, '--ci-run-url', 'http://example.com/run'],
    [...explicit, '--format', 'yaml'],
    [...explicit, '--bogus'],
    [...explicit, 'positional'],
    [...explicit, '--version', '3.0.1'],
    ['--version'],
    [...explicit, '--traceability', join(dir, 'missing.json'), '--blockers', blockers],
    [...explicit, '--traceability', source, '--blockers', join(dir, 'missing.md')],
  ];
  for (const args of failures) {
    const result = run([...args, '--out', badOut]);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.match(result.stderr, /^FAIL /);
    assert.equal(existsSync(badOut), false, JSON.stringify(args));
  }

  writeFileSync(blockers, '# Blockers\n\nTable removed.\n');
  const malformedBlockers = run([
    ...explicit,
    '--traceability',
    source,
    '--blockers',
    blockers,
    '--out',
    badOut,
  ]);
  assert.equal(malformedBlockers.status, 1);
  assert.match(malformedBlockers.stderr, /no active-blocker table/);
  assert.equal(existsSync(badOut), false);

  writeFileSync(blockers, blockersMarkdown);
  writeFileSync(source, '{not json');
  assert.equal(
    run([...explicit, '--traceability', source, '--blockers', blockers, '--out', badOut]).status,
    1,
  );
  assert.equal(existsSync(badOut), false);
});

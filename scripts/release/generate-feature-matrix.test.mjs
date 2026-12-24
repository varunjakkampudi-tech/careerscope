import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { buildFeatureMatrix, renderFeatureMatrixMarkdown } from './generate-feature-matrix.mjs';

const item = (patch = {}) => ({
  id: '1.01',
  stage: 1,
  stageTitle: 'Foundations',
  title: 'First item',
  currentStatus: 'verified',
  evidence: ['scripts/release/generate-feature-matrix.mjs'],
  tests: ['scripts/release/generate-feature-matrix.test.mjs'],
  ...patch,
});
const inventory = () => ({
  items: [
    item(),
    item({
      id: '1.02',
      title: 'Second | item',
      currentStatus: 'partial',
      evidence: ['docs/PROGRESS.md', 'docs/PROGRESS.md'],
      tests: [],
    }),
    item({
      id: '2.01',
      stage: 2,
      stageTitle: 'Accounts',
      title: 'Gated item',
      currentStatus: 'gated',
      evidence: [],
      tests: [],
    }),
    item({
      id: '2.02',
      stage: 2,
      stageTitle: 'Accounts',
      title: 'Later item',
      currentStatus: 'not-started',
      evidence: undefined,
      tests: undefined,
    }),
  ],
});

test('counts by status and stage, per-item evidence and mapping completeness', () => {
  const matrix = buildFeatureMatrix(inventory());
  assert.equal(matrix.kind, 'feature-matrix');
  assert.equal(matrix.total, 4);
  assert.equal(matrix.verifiedPercent, 25);
  assert.deepEqual(matrix.countsByStatus, {
    verified: 1,
    partial: 1,
    'in-progress': 0,
    gated: 1,
    'not-started': 1,
  });
  assert.deepEqual(
    matrix.countsByStage.map((stage) => [stage.stage, stage.total, stage.countsByStatus.verified]),
    [
      [1, 2, 1],
      [2, 2, 0],
    ],
  );
  assert.deepEqual(
    matrix.items.map((entry) => [entry.id, entry.title, entry.status]),
    [
      ['1.01', 'First item', 'verified'],
      ['1.02', 'Second | item', 'partial'],
      ['2.01', 'Gated item', 'gated'],
      ['2.02', 'Later item', 'not-started'],
    ],
  );
  // Duplicate evidence paths are de-duplicated.
  assert.deepEqual(matrix.items[1].codeEvidence, ['docs/PROGRESS.md']);
  assert.deepEqual(matrix.mapping, {
    withCodeEvidence: 2,
    withoutCodeEvidence: ['2.01', '2.02'],
    withTestEvidence: 1,
    withoutTestEvidence: ['1.02', '2.01', '2.02'],
    withBoth: 1,
    withNeither: ['2.01', '2.02'],
    complete: false,
  });
});

test('NOT READY with sorted blockers while gated/unverified or mapping incomplete', () => {
  const matrix = buildFeatureMatrix(inventory());
  assert.equal(matrix.status, 'NOT READY');
  assert.equal(matrix.releaseReady, false);
  assert.equal(matrix.registration, 'closed');
  assert.match(matrix.conclusion, /NOT READY/);
  assert.match(matrix.conclusion, /Registration stays closed/);
  assert.deepEqual(matrix.blockers, [...matrix.blockers].sort());
  assert.ok(matrix.blockers.some((blocker) => /1 gated/.test(blocker)));
  assert.ok(matrix.blockers.some((blocker) => /only 1\/4/.test(blocker)));
  assert.ok(matrix.blockers.some((blocker) => /no test evidence/.test(blocker)));
});

test('READY only when every item is verified with both mappings complete', () => {
  const ready = buildFeatureMatrix({ items: [item()] });
  assert.equal(ready.status, 'READY');
  assert.equal(ready.releaseReady, true);
  assert.deepEqual(ready.blockers, []);
  assert.equal(ready.mapping.complete, true);
  assert.equal(ready.registration, 'closed');
  // Verified but unmapped is still NOT READY.
  const unmapped = buildFeatureMatrix({ items: [item({ tests: [] })] });
  assert.equal(unmapped.status, 'NOT READY');
  assert.deepEqual(unmapped.blockers, ['1 item(s) have no test evidence path']);
});

test('deterministic regardless of inventory order', () => {
  const forward = buildFeatureMatrix(inventory());
  const reversed = buildFeatureMatrix({ items: [...inventory().items].reverse() });
  assert.deepEqual(reversed, forward);
  assert.equal(renderFeatureMatrixMarkdown(reversed), renderFeatureMatrixMarkdown(forward));
});

test('markdown renders counts, stages, items and escapes pipes', () => {
  const markdown = renderFeatureMatrixMarkdown(buildFeatureMatrix(inventory()));
  assert.match(markdown, /# CareerScope feature matrix/);
  assert.match(markdown, /Status: \*\*NOT READY\*\* · Registration: closed/);
  assert.match(markdown, /Verified: 1\/4 \(25%\)/);
  assert.match(markdown, /\| 1 \| Foundations \| 2 \| 1 \| 1 \| 0 \| 0 \| 0 \|/);
  assert.match(
    markdown,
    /\| 1\.02 \| Second \\\| item \| partial \| docs\/PROGRESS\.md \| none \|/,
  );
  assert.match(markdown, /## Blockers/);
});

test('fail-closed on malformed, empty, duplicate or unknown-status inventory', () => {
  assert.throws(() => buildFeatureMatrix(null), /items array/);
  assert.throws(() => buildFeatureMatrix({}), /no items/);
  assert.throws(() => buildFeatureMatrix({ items: [] }), /no items/);
  assert.throws(() => buildFeatureMatrix({ items: [item(), item()] }), /duplicate.*1\.01/);
  assert.throws(
    () => buildFeatureMatrix({ items: [item({ currentStatus: 'done' })] }),
    /unknown status: done/,
  );
  assert.throws(() => buildFeatureMatrix({ items: [item({ id: 'x' })] }), /malformed id/);
  assert.throws(() => buildFeatureMatrix({ items: [item({ stage: 2 })] }), /does not match/);
  assert.throws(() => buildFeatureMatrix({ items: [item({ title: ' ' })] }), /title is required/);
  assert.throws(
    () => buildFeatureMatrix({ items: [item({ evidence: 'docs/PROGRESS.md' })] }),
    /evidence must be an array/,
  );
  assert.throws(
    () => buildFeatureMatrix({ items: [item({ tests: [''] })] }),
    /non-empty path strings/,
  );
  assert.throws(
    () =>
      buildFeatureMatrix({
        items: [item(), item({ id: '1.02', stageTitle: 'Other title' })],
      }),
    /conflicting titles/,
  );
});

test('CLI defaults to JSON, supports markdown, and writes nothing on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'feature-matrix-'));
  const source = join(dir, 'traceability.json');
  const out = join(dir, 'matrix.json');
  const script = new URL('./generate-feature-matrix.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  writeFileSync(source, JSON.stringify(inventory()));
  const json = run(['--traceability', source]);
  assert.equal(json.status, 0, json.stderr);
  assert.equal(JSON.parse(json.stdout).status, 'NOT READY');
  const markdown = run(['--traceability', source, '--format', 'markdown']);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(markdown.stdout, /# CareerScope feature matrix/);

  writeFileSync(source, '{not json');
  const malformed = run(['--traceability', source, '--out', out]);
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /FAIL traceability inventory unreadable/);
  assert.equal(existsSync(out), false);

  writeFileSync(source, JSON.stringify(inventory()));
  assert.equal(run(['--traceability', source, '--format', 'yaml']).status, 1);
  assert.equal(run(['--traceability', source, '--bogus']).status, 1);
  assert.equal(run(['--traceability']).status, 1);
  assert.equal(run(['--traceability', join(dir, 'missing.json')]).status, 1);
});

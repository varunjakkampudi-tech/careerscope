import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkRoadmap, INVENTORY } from './check-roadmap-traceability.mjs';

test('the owner roadmap inventory passes its complete traceability check', () => {
  const result = checkRoadmap(process.cwd());
  assert.deepEqual(result.errors, []);
  assert.equal(result.items, 328);
  assert.equal(result.stages, 22);
});

test('a missing or truncated roadmap inventory fails its pinned scope checks', () => {
  const root = mkdtempSync(join(tmpdir(), 'careerscope-roadmap-'));
  try {
    mkdirSync(join(root, 'docs/requirements'), { recursive: true });
    writeFileSync(join(root, INVENTORY), JSON.stringify({ schemaVersion: 1, items: [] }));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: {} }));
    const { errors } = checkRoadmap(root);
    assert.ok(errors.includes('roadmap must contain exactly 328 items'));
    assert.ok(errors.includes('roadmap must contain exactly 22 stages'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('malformed status evidence and paths fail without crashing the checker', () => {
  const root = mkdtempSync(join(tmpdir(), 'careerscope-roadmap-shape-'));
  try {
    mkdirSync(join(root, 'docs/requirements'), { recursive: true });
    const inventory = {
      schemaVersion: 1,
      source: { sha256: '427aa3fd646d1b27c535d6765411bda924755d1dfc8dae14980d73d03b056045' },
      scopeExclusions: ['Hostinger hosting', 'server backups', 'production deployment'],
      itemCount: 328,
      stageCount: 22,
      stageItemCounts: Object.fromEntries(
        [
          15, 14, 16, 12, 15, 13, 16, 12, 14, 15, 14, 17, 16, 10, 13, 18, 20, 15, 20, 14, 14, 15,
        ].map((count, index) => [index + 1, count]),
      ),
      items: [
        {
          id: '1.01',
          stage: 1,
          stageTitle: 'Stage',
          title: 'Item',
          sourceStatus: 'Required',
          currentStatus: 'not-started',
          evidence: ['../../escape'],
          tests: {},
          externalEvidence: 'invalid',
          gap: null,
          scopeDisposition: 'in-scope',
        },
      ],
    };
    writeFileSync(join(root, INVENTORY), JSON.stringify(inventory));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: {} }));
    const { errors } = checkRoadmap(root);
    assert.ok(errors.some((error) => error.includes('invalid repository-relative path')));
    assert.ok(errors.some((error) => error.includes('tests must be an array')));
    assert.ok(errors.some((error) => error.includes('externalEvidence must be an array')));
    assert.ok(errors.some((error) => error.includes('status requires a gap')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('changing a checklist title is rejected by the pinned source-content digest', () => {
  const root = mkdtempSync(join(tmpdir(), 'careerscope-roadmap-source-'));
  try {
    mkdirSync(join(root, 'docs/requirements'), { recursive: true });
    const inventory = JSON.parse(readFileSync(join(process.cwd(), INVENTORY), 'utf8'));
    inventory.items[0].title += ' changed';
    writeFileSync(join(root, INVENTORY), JSON.stringify(inventory));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: {} }));
    const { errors } = checkRoadmap(root);
    assert.ok(
      errors.includes(
        'roadmap item IDs, titles, stages or source statuses differ from the pinned checklist',
      ),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a stale current-status header beside the inventory is rejected', () => {
  const root = mkdtempSync(join(tmpdir(), 'careerscope-roadmap-stale-'));
  try {
    mkdirSync(join(root, 'docs/requirements'), { recursive: true });
    const inventory = readFileSync(join(process.cwd(), INVENTORY), 'utf8');
    writeFileSync(join(root, INVENTORY), inventory);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: {} }));
    mkdirSync(join(root, 'docs/operations'), { recursive: true });
    mkdirSync(join(root, 'docs/readiness'), { recursive: true });
    for (const doc of [
      'docs/ALL-STAGES-PLAN.md',
      'docs/PRODUCTION-CHECKLIST.md',
      'docs/PROGRESS.md',
      'docs/FINAL-AUDIT.md',
      'docs/LAUNCH-CRITICAL.md',
      'docs/operations/RELEASE-READINESS.md',
      'docs/readiness/PROMOTION-EVIDENCE-PACK.md',
      'docs/readiness/SCREENSHOT-COVERAGE-AND-NEXT-PROMOTABLE.md',
    ])
      writeFileSync(
        join(root, doc),
        '167/328 verified (50.9%), 148 partial, 12 gated, 1 not-started; Stages 1-4 50/57\n',
      );
    const { errors } = checkRoadmap(root);
    assert.ok(
      errors.some((error) => error.includes('must quote the inventory counts')),
      errors.join('\n'),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

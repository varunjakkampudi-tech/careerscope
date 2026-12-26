import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildManifest,
  completionCounts,
  parseTag,
  sha256,
  validateVersions,
} from './release-candidate.mjs';

test('parseTag accepts release and rc tags only', () => {
  assert.deepEqual(parseTag('v3.0.0'), { version: '3.0.0', rc: null });
  assert.deepEqual(parseTag('v3.0.0-rc.2'), { version: '3.0.0', rc: 2 });
  assert.equal(parseTag('3.0.0'), null);
  assert.equal(parseTag('v3.0'), null);
});

test('validateVersions fails closed on drift and tag mismatch', () => {
  assert.deepEqual(validateVersions([{ version: '3.0.0' }], 'v3.0.0-rc.1'), []);
  assert.equal(validateVersions([{ version: '3.0.0' }, { version: '3.0.1' }], null).length, 1);
  assert.equal(validateVersions([{ version: '3.0.0' }], 'v3.1.0').length, 1);
});

test('completionCounts is evidence arithmetic, never rounded up', () => {
  const counts = completionCounts([
    { currentStatus: 'verified' },
    { currentStatus: 'partial' },
    { currentStatus: 'gated' },
    { currentStatus: 'not-started' },
  ]);
  assert.deepEqual(counts, {
    verified: 1,
    partial: 1,
    gated: 1,
    'not-started': 1,
    total: 4,
    verifiedPercent: 25,
  });
});

test('sha256 is stable', () => {
  assert.equal(sha256(Buffer.from('x')).length, 64);
  assert.notEqual(sha256(Buffer.from('x')), sha256(Buffer.from('y')));
});

function fixtureRoot(items) {
  const root = mkdtempSync(join(tmpdir(), 'release-candidate-'));
  mkdirSync(join(root, 'apps'), { recursive: true });
  mkdirSync(join(root, 'packages'), { recursive: true });
  mkdirSync(join(root, 'docs', 'requirements'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '3.0.0' }));
  writeFileSync(join(root, 'CHANGELOG.md'), '## [Unreleased]\n');
  writeFileSync(
    join(root, 'docs', 'requirements', 'OWNER-ROADMAP-TRACEABILITY.json'),
    JSON.stringify({ items }),
  );
  return root;
}

test('manifest for this repo is honest: not release-ready while gated', () => {
  const { problems, manifest } = buildManifest(process.cwd(), {});
  assert.deepEqual(problems, []);
  assert.equal(manifest.completion.total, 328);
  assert.equal(
    manifest.releaseReady,
    manifest.completion.total === 328 &&
      manifest.completion.verified === manifest.completion.total &&
      manifest.completion.gated === 0,
  );
  if (!manifest.releaseReady) assert.match(manifest.conclusion, /^NOT READY/);
});

test('releaseReady is pinned to exactly 328 items, all verified', () => {
  // A shrunken or grown inventory that happens to be fully verified is
  // not the pinned 328-requirement release, however clean it looks.
  for (const total of [327, 329]) {
    const root = fixtureRoot(Array.from({ length: total }, () => ({ currentStatus: 'verified' })));
    try {
      const { problems, manifest } = buildManifest(root, {});
      assert.equal(manifest.completion.total, total);
      assert.equal(manifest.completion.verified, total);
      assert.equal(manifest.completion.gated, 0);
      assert.equal(manifest.releaseReady, false, `total ${total} must not be release-ready`);
      assert.match(manifest.conclusion, /^NOT READY/);
      assert.ok(
        problems.some((problem) => problem === `traceability total is ${total}, expected 328`),
        problems.join('; '),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  const root = fixtureRoot(Array.from({ length: 328 }, () => ({ currentStatus: 'verified' })));
  try {
    const { problems, manifest } = buildManifest(root, {});
    assert.deepEqual(problems, []);
    assert.equal(manifest.releaseReady, true);
    assert.match(manifest.conclusion, /^READY: all 328 items verified/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('completionCounts ignores prototype-chain and unknown statuses', () => {
  const counts = completionCounts([
    { currentStatus: 'verified' },
    { currentStatus: 'toString' },
    { currentStatus: 'constructor' },
    null,
  ]);
  assert.deepEqual(counts, {
    verified: 1,
    partial: 0,
    gated: 0,
    'not-started': 0,
    total: 4,
    verifiedPercent: 25,
  });
  assert.equal(completionCounts([]).verifiedPercent, 0);
});

test('buildManifest reports empty, duplicate and directory artifacts as problems', () => {
  const root = fixtureRoot(Array.from({ length: 328 }, () => ({ currentStatus: 'gated' })));
  try {
    const empty = join(root, 'empty.bin');
    writeFileSync(empty, '');
    const { problems } = buildManifest(root, { artifacts: [empty, empty, root] });
    assert.ok(
      problems.some((problem) => /artifact is empty/.test(problem)),
      problems.join('; '),
    );
    assert.ok(
      problems.some((problem) => /duplicate artifact/.test(problem)),
      problems.join('; '),
    );
    assert.ok(
      problems.some((problem) => /artifact is not a file/.test(problem)),
      problems.join('; '),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

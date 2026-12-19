import assert from 'node:assert/strict';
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

test('manifest for this repo is honest: not release-ready while gated', () => {
  const { problems, manifest } = buildManifest(process.cwd(), {});
  assert.deepEqual(problems, []);
  assert.equal(manifest.completion.total, 328);
  assert.equal(manifest.releaseReady, manifest.completion.gated === 0);
  if (!manifest.releaseReady) assert.match(manifest.conclusion, /^NOT READY/);
});

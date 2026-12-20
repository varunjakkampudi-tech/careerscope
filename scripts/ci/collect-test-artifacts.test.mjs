import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectTestArtifacts } from './collect-test-artifacts.mjs';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'test-artifacts-'));
  mkdirSync(join(dir, 'nested'));
  writeFileSync(join(dir, 'run.log'), 'all green\n');
  writeFileSync(join(dir, 'nested', 'report.json'), '{"pass":1}\n');
  writeFileSync(join(dir, 'shot.png'), 'png-bytes');
  writeFileSync(join(dir, '.env'), 'SECRET=never-collect');
  writeFileSync(join(dir, 'empty.log'), '');
  return dir;
}

test('collects reports deterministically, excludes screenshots and secrets by default', () => {
  const dir = fixture();
  const manifest = collectTestArtifacts([dir]);
  assert.deepEqual(manifest, collectTestArtifacts([dir]));
  assert.equal(manifest.kind, 'test-artifacts');
  assert.deepEqual(manifest.counts, { artifacts: 2, reports: 2, screenshots: 0, excluded: 3 });
  assert.ok(manifest.artifacts.every((entry) => /^[0-9a-f]{64}$/.test(entry.sha256)));
  assert.ok(manifest.excluded.some((entry) => /secret-looking/.test(entry.reason)));
  assert.ok(manifest.excluded.some((entry) => /screenshot excluded/.test(entry.reason)));
});

test('screenshots need explicit privacy review, then are collected as screenshots', () => {
  const dir = fixture();
  assert.throws(
    () => collectTestArtifacts([dir], { includeScreenshots: true }),
    /privacy-reviewed/,
  );
  const manifest = collectTestArtifacts([dir], {
    includeScreenshots: true,
    privacyReviewed: true,
  });
  assert.equal(manifest.counts.screenshots, 1);
  assert.equal(manifest.privacyReviewed, true);
});

test('fail-closed on missing directory and on nothing collectable', () => {
  assert.throws(() => collectTestArtifacts(['/no/such/dir']), /missing/);
  const dir = mkdtempSync(join(tmpdir(), 'test-artifacts-empty-'));
  writeFileSync(join(dir, 'only.png'), 'png');
  assert.throws(() => collectTestArtifacts([dir]), /no collectable/);
  assert.throws(() => collectTestArtifacts([]), /at least one/);
});

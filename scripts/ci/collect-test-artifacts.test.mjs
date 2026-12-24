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

// clean-dist has no test file of its own in the unit list, so its deletion
// safety is covered here: both scripts handle build/test artefacts.
test('clean-dist refuses symlinked workspaces and removes a symlinked dist as a link only', async () => {
  const { existsSync, readFileSync, rmSync, symlinkSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const process = (await import('node:process')).default;
  const root = mkdtempSync(join(tmpdir(), 'clean-dist-'));
  const outside = mkdtempSync(join(tmpdir(), 'clean-dist-outside-'));
  try {
    mkdirSync(join(root, 'scripts', 'ci'), { recursive: true });
    mkdirSync(join(root, 'packages', 'real', 'dist'), { recursive: true });
    mkdirSync(join(outside, 'dist'), { recursive: true });
    writeFileSync(join(outside, 'dist', 'keep.txt'), 'keep');
    writeFileSync(join(root, 'packages', 'real', 'dist', 'stale.js'), 'stale');
    writeFileSync(
      join(root, 'scripts', 'ci', 'clean-dist.mjs'),
      readFileSync(new URL('./clean-dist.mjs', import.meta.url), 'utf8'),
    );
    const script = join(root, 'scripts', 'ci', 'clean-dist.mjs');

    // A symlinked workspace must not let the cleaner delete outside the tree.
    symlinkSync(outside, join(root, 'packages', 'linked'));
    const refused = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(refused.status, 1, refused.stdout);
    assert.match(refused.stderr, /refusing to clean through symlinked path/);
    assert.equal(existsSync(join(outside, 'dist', 'keep.txt')), true);
    rmSync(join(root, 'packages', 'linked'));

    // A symlinked dist is unlinked; its external target is untouched, while
    // the real workspace dist is cleaned.
    symlinkSync(join(outside, 'dist'), join(root, 'packages', 'real', 'dist-link-target'));
    rmSync(join(root, 'packages', 'real', 'dist'), { recursive: true });
    symlinkSync(join(outside, 'dist'), join(root, 'packages', 'real', 'dist'));
    const cleaned = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(cleaned.status, 0, cleaned.stderr);
    assert.equal(existsSync(join(root, 'packages', 'real', 'dist')), false);
    assert.equal(existsSync(join(outside, 'dist', 'keep.txt')), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('symlinked artifacts are listed as excluded, never silently omitted or collected', async () => {
  const { rmSync, symlinkSync } = await import('node:fs');
  const dir = fixture();
  const outside = mkdtempSync(join(tmpdir(), 'test-artifacts-outside-'));
  try {
    writeFileSync(join(outside, 'secret-report.log'), 'outside');
    symlinkSync(join(outside, 'secret-report.log'), join(dir, 'linked.log'));
    symlinkSync(outside, join(dir, 'linked-dir'));
    const manifest = collectTestArtifacts([dir]);
    assert.ok(!manifest.artifacts.some((entry) => entry.path.includes('linked')));
    assert.ok(
      manifest.excluded.some(
        (entry) => entry.path.endsWith('linked.log') && /symlink/.test(entry.reason),
      ),
      JSON.stringify(manifest.excluded),
    );
    assert.ok(
      manifest.excluded.some(
        (entry) => entry.path.endsWith('linked-dir') && /symlink/.test(entry.reason),
      ),
      JSON.stringify(manifest.excluded),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

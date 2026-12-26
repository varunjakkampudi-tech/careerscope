import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { buildEvidenceManifest, collectArtifacts } from './collect-evidence.mjs';

const SHA = 'e30b7fd0123456789abcdef0123456789abcdef0';
const traceability = (statuses) => ({
  items: statuses.map((currentStatus) => ({ currentStatus })),
});
const artifact = (path, content = 'bytes') => ({
  path,
  sha256: createHash('sha256').update(content).digest('hex'),
  sizeBytes: Buffer.byteLength(content),
});
const baseInput = () => ({
  version: '3.0.0',
  commit: SHA,
  date: '2026-12-20',
  artifacts: [artifact('sbom.cdx.json', '{"bom":true}'), artifact('SHA256SUMS', 'abc  app.tar')],
  traceability: traceability(['verified', 'verified', 'partial', 'gated']),
});

test('manifest is deterministic, sorted, and NOT READY while gated items remain', () => {
  const manifest = buildEvidenceManifest(baseInput());
  assert.deepEqual(manifest, buildEvidenceManifest(baseInput()));
  assert.equal(manifest.kind, 'release-evidence');
  assert.equal(manifest.version, '3.0.0');
  assert.equal(manifest.commitSha, SHA);
  assert.equal(manifest.date, '2026-12-20');
  assert.equal(manifest.ci, null);
  assert.deepEqual(
    manifest.artifacts.map((entry) => entry.path),
    ['SHA256SUMS', 'sbom.cdx.json'],
  );
  assert.deepEqual(manifest.traceability, {
    verified: 2,
    partial: 1,
    gated: 1,
    'not-started': 0,
    total: 4,
    verifiedPercent: 50,
  });
  assert.equal(manifest.status, 'NOT READY');
  assert.equal(manifest.releaseReady, false);
  assert.equal(manifest.registration, 'closed');
  assert.match(manifest.conclusion, /NOT READY/);
  assert.match(manifest.conclusion, /Registration stays closed/);
  assert.match(manifest.conclusion, /does not authorize a tag, release, or deployment/);
});

test('READY only when all 328 items are verified; CI reference is recorded when given', () => {
  const manifest = buildEvidenceManifest({
    ...baseInput(),
    version: 'v3.1.0-rc.1',
    ci: { runId: '1207', runUrl: 'https://github.com/example/repo/actions/runs/1207' },
    traceability: traceability(Array(328).fill('verified')),
  });
  assert.equal(manifest.version, '3.1.0-rc.1');
  assert.equal(manifest.traceability.total, 328);
  assert.equal(manifest.traceability.verified, 328);
  assert.equal(manifest.status, 'READY');
  assert.equal(manifest.releaseReady, true);
  assert.deepEqual(manifest.ci, {
    runId: '1207',
    runUrl: 'https://github.com/example/repo/actions/runs/1207',
  });
  assert.equal(manifest.registration, 'closed');
});

test('a fully verified inventory of 327 or 329 items is never READY', () => {
  // The total is pinned to the 328-requirement inventory, mirroring the
  // release candidate gate: all-verified at any other total is a
  // different inventory, not a ready release.
  for (const total of [327, 329]) {
    const manifest = buildEvidenceManifest({
      ...baseInput(),
      traceability: traceability(Array(total).fill('verified')),
    });
    assert.equal(manifest.traceability.total, total);
    assert.equal(manifest.traceability.verified, total);
    assert.equal(manifest.traceability.gated, 0);
    assert.equal(manifest.status, 'NOT READY', `${total} items`);
    assert.equal(manifest.releaseReady, false, `${total} items`);
    assert.equal(manifest.registration, 'closed');
    assert.match(manifest.conclusion, /NOT READY: traceability total is not 328/);
  }
});

test('collectArtifacts hashes real files with SHA-256 and size', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-evidence-'));
  const path = join(dir, 'sbom.cdx.json');
  writeFileSync(path, '{"bomFormat":"CycloneDX"}\n');
  const [record] = collectArtifacts([path]);
  assert.equal(record.path, path);
  assert.equal(record.sizeBytes, readFileSync(path).length);
  assert.equal(record.sha256, createHash('sha256').update(readFileSync(path)).digest('hex'));
});

test('buildEvidenceManifest fails closed on invalid explicit inputs', () => {
  const input = baseInput();
  assert.throws(
    () =>
      buildEvidenceManifest({
        ...input,
        ci: { runUrl: ['https://user:', 'hunter2', '@github.com/example/repo'].join('') },
      }),
    /must not contain credentials/,
  );
  assert.throws(() => buildEvidenceManifest({ ...input, version: 'three' }), /SemVer/);
  assert.throws(() => buildEvidenceManifest({ ...input, version: null }), /SemVer/);
  assert.throws(() => buildEvidenceManifest({ ...input, commit: 'not-a-sha' }), /hex SHA/);
  assert.throws(() => buildEvidenceManifest({ ...input, commit: 'abc' }), /hex SHA/);
  assert.throws(() => buildEvidenceManifest({ ...input, date: '20-12-2026' }), /YYYY-MM-DD/);
  assert.throws(() => buildEvidenceManifest({ ...input, date: '2026-02-30' }), /calendar date/);
  assert.throws(() => buildEvidenceManifest({ ...input, artifacts: [] }), /at least one artifact/);
  assert.throws(
    () => buildEvidenceManifest({ ...input, artifacts: [artifact('a'), artifact('a')] }),
    /duplicate artifact/,
  );
  assert.throws(
    () =>
      buildEvidenceManifest({
        ...input,
        artifacts: [{ path: 'a', sha256: 'xyz', sizeBytes: 3 }],
      }),
    /SHA-256/,
  );
  assert.throws(
    () => buildEvidenceManifest({ ...input, ci: { runId: 'run-1' } }),
    /CI run id must be numeric/,
  );
  assert.throws(
    () => buildEvidenceManifest({ ...input, ci: { runUrl: 'http://example.com/run' } }),
    /must be https/,
  );
  assert.throws(() => buildEvidenceManifest({ ...input, traceability: { items: [] } }), /no items/);
});

test('collectArtifacts fails closed on missing, directory, and empty artifacts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-evidence-'));
  const empty = join(dir, 'empty.bin');
  writeFileSync(empty, '');
  assert.throws(() => collectArtifacts([]), /at least one --artifact/);
  assert.throws(() => collectArtifacts([join(dir, 'missing.bin')]), /artifact missing/);
  assert.throws(() => collectArtifacts([dir]), /not a file/);
  assert.throws(() => collectArtifacts([empty]), /artifact is empty/);
});

test('CLI writes a manifest for this repo and fails closed without writing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-evidence-'));
  const script = new URL('./collect-evidence.mjs', import.meta.url).pathname;
  const root = new URL('../..', import.meta.url).pathname;
  const sbom = join(dir, 'sbom.cdx.json');
  writeFileSync(sbom, '{"bomFormat":"CycloneDX"}\n');
  const out = join(dir, 'evidence.json');
  const run = (args) =>
    spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

  const ok = run([
    '--version',
    '3.0.0',
    '--commit',
    SHA,
    '--date',
    '2026-12-20',
    '--ci-run-id',
    '1207',
    '--artifact',
    sbom,
    '--out',
    out,
  ]);
  assert.equal(ok.status, 0, ok.stderr);
  const manifest = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(manifest.traceability.total, 328);
  assert.equal(
    manifest.artifacts[0].sha256,
    createHash('sha256').update(readFileSync(sbom)).digest('hex'),
  );
  if (manifest.traceability.verified < 328) assert.equal(manifest.status, 'NOT READY');

  const badOut = join(dir, 'bad.json');
  for (const args of [
    ['--version', '3.0.0', '--commit', SHA, '--date', '2026-12-20', '--out', badOut],
    [
      '--version',
      '3.0.0',
      '--commit',
      'nope',
      '--date',
      '2026-12-20',
      '--artifact',
      sbom,
      '--out',
      badOut,
    ],
    [
      '--version',
      '3.0.0',
      '--commit',
      SHA,
      '--date',
      '2026-12-20',
      '--artifact',
      join(dir, 'missing.bin'),
      '--out',
      badOut,
    ],
    [
      '--version',
      '3.0.0',
      '--commit',
      SHA,
      '--date',
      '2026-12-20',
      '--artifact',
      sbom,
      '--bogus',
      '--out',
      badOut,
    ],
  ]) {
    const result = run(args);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.match(result.stderr, /^FAIL /);
    assert.equal(existsSync(badOut), false);
  }
});

test('CLI fails closed on duplicate, positional and value-less flags', () => {
  const dir = mkdtempSync(join(tmpdir(), 'collect-evidence-cli-'));
  const sbom = join(dir, 'sbom.json');
  writeFileSync(sbom, '{"bom":true}');
  const script = new URL('./collect-evidence.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const valid = ['--version', '3.0.0', '--commit', SHA, '--date', '2026-12-20', '--artifact', sbom];
  for (const args of [
    [...valid, '--version', '9.9.9'],
    [...valid, 'stray-positional'],
    [...valid, '--traceability'],
    [...valid, '--out'],
    [...valid, '--ci-run-id', '--out', join(dir, 'x.json')],
  ]) {
    const result = run(args);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.match(result.stderr, /^FAIL /);
  }
});

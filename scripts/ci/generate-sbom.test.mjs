import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseArgs, SBOM_ARGS, validateSbom } from './generate-sbom.mjs';

const script = fileURLToPath(new URL('./generate-sbom.mjs', import.meta.url));

test('the SBOM command is lockfile-only CycloneDX', () => {
  assert.deepEqual(SBOM_ARGS, ['sbom', '--sbom-format', 'cyclonedx', '--package-lock-only']);
});

test('argument parsing accepts --out/--dry-run and rejects anything else', () => {
  assert.deepEqual(parseArgs([]), { out: null, dryRun: false });
  assert.deepEqual(parseArgs(['--out', 'sbom.cdx.json', '--dry-run']), {
    out: 'sbom.cdx.json',
    dryRun: true,
  });
  assert.throws(() => parseArgs(['--out']), /--out requires a path/);
  assert.throws(() => parseArgs(['--publish']), /unknown argument/);
});

test('SBOM validation fails closed on malformed documents', () => {
  assert.deepEqual(
    validateSbom({
      bomFormat: 'CycloneDX',
      specVersion: '1.5',
      components: [{ name: 'example' }],
    }),
    [],
  );
  assert.ok(validateSbom(null).length > 0);
  assert.ok(validateSbom({ bomFormat: 'SPDX', specVersion: '1.5', components: [{}] }).length >= 2);
  assert.ok(
    validateSbom({ bomFormat: 'CycloneDX', specVersion: '1.5', components: [] }).some((problem) =>
      problem.includes('non-empty'),
    ),
  );
});

test('--dry-run prints the exact npm command and runs nothing', () => {
  const result = spawnSync(process.execPath, [script, '--dry-run'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), 'npm sbom --sbom-format cyclonedx --package-lock-only');
});

test('duplicate or value-less flags fail instead of silently winning', async () => {
  const { parseArgs } = await import('./generate-sbom.mjs');
  assert.throws(() => parseArgs(['--out', 'a.json', '--out', 'b.json']), /duplicate argument/);
  assert.throws(() => parseArgs(['--out', '--dry-run']), /--out requires a path/);
  assert.throws(() => parseArgs(['--dry-run', '--dry-run']), /duplicate argument/);
});

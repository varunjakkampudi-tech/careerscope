#!/usr/bin/env node
/**
 * Generates a CycloneDX SBOM from package-lock.json via `npm sbom`.
 * Lockfile-only: no install, no network, and no environment values are read,
 * so the output is a pure dependency inventory. Fails closed if npm is
 * unavailable or the output is not a CycloneDX document with components.
 *
 * Usage:
 *   node scripts/ci/generate-sbom.mjs [--out <path>] [--dry-run]
 * Without --out the SBOM JSON is written to stdout.
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const SBOM_ARGS = ['sbom', '--sbom-format', 'cyclonedx', '--package-lock-only'];

/** Returns a list of problems with a parsed SBOM document; empty means valid. */
export function validateSbom(document) {
  const problems = [];
  if (!document || typeof document !== 'object') return ['SBOM is not a JSON object'];
  if (document.bomFormat !== 'CycloneDX') problems.push('bomFormat must be CycloneDX');
  if (typeof document.specVersion !== 'string' || !document.specVersion)
    problems.push('specVersion must be a non-empty string');
  if (!Array.isArray(document.components) || document.components.length === 0)
    problems.push('components must be a non-empty array');
  else if (document.components.some((component) => !component?.name))
    problems.push('every component must have a name');
  return problems;
}

export function parseArgs(argv) {
  const options = { out: null, dryRun: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      if (options.dryRun) throw new Error('duplicate argument: --dry-run');
      options.dryRun = true;
    } else if (arg === '--out') {
      if (options.out !== null) throw new Error('duplicate argument: --out');
      const value = argv[++index];
      if (!value || value.startsWith('--')) throw new Error('--out requires a path');
      options.out = value;
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (options.dryRun) {
    process.stdout.write(`npm ${SBOM_ARGS.join(' ')}\n`);
    return;
  }
  const result = spawnSync('npm', SBOM_ARGS, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    console.error(`FAIL npm sbom did not complete: ${result.error?.message ?? result.stderr}`);
    process.exitCode = 1;
    return;
  }
  let document;
  try {
    document = JSON.parse(result.stdout);
  } catch {
    console.error('FAIL npm sbom output is not valid JSON');
    process.exitCode = 1;
    return;
  }
  const problems = validateSbom(document);
  if (problems.length) {
    console.error(problems.map((problem) => `FAIL ${problem}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  const serialized = `${JSON.stringify(document, null, 2)}\n`;
  if (options.out) {
    writeFileSync(options.out, serialized);
    process.stdout.write(
      `PASS SBOM written to ${options.out}: ${document.components.length} components, CycloneDX ${document.specVersion}\n`,
    );
  } else {
    process.stdout.write(serialized);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

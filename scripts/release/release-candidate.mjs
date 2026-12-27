// Release-candidate validation and evidence manifest (Stage 21).
// Fail-closed: any inconsistency exits non-zero and no manifest is written.
// releaseReady is pinned to the exact 328-requirement inventory, mirroring
// the final readiness report: a fully verified inventory of any other
// total is a different inventory, never a ready release.
// Usage: node scripts/release/release-candidate.mjs [--tag v3.0.0-rc.1]
//        [--artifact <path> ...] [--out <manifest.json>]
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Pinned requirement count: any other inventory total is never ready. */
export const EXPECTED_TOTAL_REQUIREMENTS = 328;

export function parseTag(tag) {
  const match = /^v(\d+\.\d+\.\d+)(?:-rc\.(\d+))?$/.exec(tag ?? '');
  return match ? { version: match[1], rc: match[2] ? Number(match[2]) : null } : null;
}

export function validateVersions(packages, tag) {
  const problems = [];
  const versions = new Set(packages.map((pkg) => pkg.version));
  if (versions.size !== 1) problems.push(`workspace versions differ: ${[...versions].join(', ')}`);
  const [version] = versions;
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) problems.push(`not SemVer: ${version}`);
  if (tag) {
    const parsed = parseTag(tag);
    if (!parsed) problems.push(`tag must be v<semver> or v<semver>-rc.<n>: ${tag}`);
    else if (parsed.version !== version)
      problems.push(`tag ${tag} does not match package version ${version}`);
  }
  return problems;
}

export function completionCounts(items) {
  const counts = { verified: 0, partial: 0, gated: 0, 'not-started': 0 };
  // Own-property check: `'toString' in counts` is true via the prototype
  // chain, and an unknown status must count toward the total only, never
  // corrupt a bucket. An empty inventory is 0%, not NaN.
  for (const item of items)
    if (item && Object.hasOwn(counts, item.currentStatus)) counts[item.currentStatus] += 1;
  const total = items.length;
  return {
    ...counts,
    total,
    verifiedPercent: total === 0 ? 0 : Number(((counts.verified / total) * 100).toFixed(1)),
  };
}

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

const SKIPPED_PACKAGE_DIRS = new Set(['node_modules', 'dist', 'dist-types', '.next', 'coverage']);

function collectPackages(root) {
  const paths = [join(root, 'package.json')];
  for (const dir of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (!entry.isDirectory() || SKIPPED_PACKAGE_DIRS.has(entry.name)) continue;
      const candidate = join(root, dir, entry.name, 'package.json');
      if (existsSync(candidate)) paths.push(candidate);
      const nested = join(root, dir, entry.name);
      for (const sub of readdirSync(nested, { withFileTypes: true })) {
        // Generated trees (apps/web/.next/package.json) are build output,
        // not workspace packages; their missing version is not drift.
        if (SKIPPED_PACKAGE_DIRS.has(sub.name)) continue;
        const deep = join(nested, sub.name, 'package.json');
        if (sub.isDirectory() && existsSync(deep)) paths.push(deep);
      }
    }
  }
  // No version filter: a workspace package without a version is a
  // consistency problem for validateVersions to report, not a package to
  // silently drop from the check.
  return paths.map((path) => ({ path, ...JSON.parse(readFileSync(path, 'utf8')) }));
}

export function buildManifest(root, { tag = null, artifacts = [] } = {}) {
  const packages = collectPackages(root);
  const problems = validateVersions(packages, tag);
  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  if (!/^## \[Unreleased\]/m.test(changelog) && !tag)
    problems.push('CHANGELOG.md has no [Unreleased] section');
  const traceability = JSON.parse(
    readFileSync(join(root, 'docs/requirements/OWNER-ROADMAP-TRACEABILITY.json'), 'utf8'),
  );
  const counts = completionCounts(traceability.items);
  if (counts.total !== EXPECTED_TOTAL_REQUIREMENTS)
    problems.push(`traceability total is ${counts.total}, expected ${EXPECTED_TOTAL_REQUIREMENTS}`);
  const seenArtifacts = new Set();
  const artifactRecords = artifacts.map((path) => {
    if (seenArtifacts.has(path)) problems.push(`duplicate artifact: ${path}`);
    seenArtifacts.add(path);
    let stat = null;
    try {
      stat = statSync(path);
    } catch {
      problems.push(`artifact missing: ${path}`);
    }
    if (stat && !stat.isFile()) problems.push(`artifact is not a file: ${path}`);
    else if (stat && stat.size === 0) problems.push(`artifact is empty: ${path}`);
    return {
      path,
      sha256: stat?.isFile() && stat.size > 0 ? sha256(readFileSync(path)) : null,
    };
  });
  // A release candidate is never claimed while gated items remain, and
  // never for an inventory other than the pinned 328 requirements: the
  // total is part of readiness itself, not only a separate problem, so
  // a fully verified 327- or 329-item inventory cannot read as ready.
  const releaseReady =
    counts.total === EXPECTED_TOTAL_REQUIREMENTS &&
    counts.gated === 0 &&
    counts.verified === counts.total;
  return {
    problems,
    manifest: {
      version: packages[0].version,
      tag,
      generatedAt: new Date().toISOString(),
      completion: counts,
      releaseReady,
      conclusion: releaseReady
        ? `READY: all ${EXPECTED_TOTAL_REQUIREMENTS} items verified, no gated items.`
        : `NOT READY: traceability total is not ${EXPECTED_TOTAL_REQUIREMENTS}, or gated/unverified items remain; see docs/FINAL-AUDIT.md and docs/BLOCKERS.md.`,
      artifacts: artifactRecords,
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    // Strict parsing: a misspelt --tag must fail, never build a manifest
    // that silently skipped tag validation.
    const known = new Set(['--tag', '--artifact', '--out']);
    const values = new Map();
    const artifacts = [];
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (!known.has(arg)) throw new Error(`unknown argument: ${arg}`);
      if (arg !== '--artifact' && values.has(arg)) throw new Error(`duplicate argument: ${arg}`);
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value`);
      if (arg === '--artifact') artifacts.push(value);
      else values.set(arg, value);
      index += 1;
    }
    const { problems, manifest } = buildManifest(process.cwd(), {
      tag: values.get('--tag') ?? null,
      artifacts,
    });
    if (problems.length) {
      for (const problem of problems) console.error(`FAIL ${problem}`);
      process.exit(1);
    }
    const out = values.get('--out');
    if (out) writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(JSON.stringify(manifest, null, 2));
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

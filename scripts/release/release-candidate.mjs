// Release-candidate validation and evidence manifest (Stage 21).
// Fail-closed: any inconsistency exits non-zero and no manifest is written.
// Usage: node scripts/release/release-candidate.mjs [--tag v3.0.0-rc.1]
//        [--artifact <path> ...] [--out <manifest.json>]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
  for (const item of items) if (item.currentStatus in counts) counts[item.currentStatus] += 1;
  const total = items.length;
  return {
    ...counts,
    total,
    verifiedPercent: Number(((counts.verified / total) * 100).toFixed(1)),
  };
}

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function collectPackages(root) {
  const paths = [join(root, 'package.json')];
  for (const dir of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = join(root, dir, entry.name, 'package.json');
      if (existsSync(candidate)) paths.push(candidate);
      const nested = join(root, dir, entry.name);
      for (const sub of readdirSync(nested, { withFileTypes: true })) {
        const deep = join(nested, sub.name, 'package.json');
        if (sub.isDirectory() && existsSync(deep)) paths.push(deep);
      }
    }
  }
  return paths
    .map((path) => ({ path, ...JSON.parse(readFileSync(path, 'utf8')) }))
    .filter((pkg) => pkg.version);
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
  if (counts.total !== 328) problems.push(`traceability total is ${counts.total}, expected 328`);
  const artifactRecords = artifacts.map((path) => {
    if (!existsSync(path)) problems.push(`artifact missing: ${path}`);
    return { path, sha256: existsSync(path) ? sha256(readFileSync(path)) : null };
  });
  // A release candidate is never claimed while gated items remain.
  const releaseReady = counts.gated === 0 && counts.verified === counts.total;
  return {
    problems,
    manifest: {
      version: packages[0].version,
      tag,
      generatedAt: new Date().toISOString(),
      completion: counts,
      releaseReady,
      conclusion: releaseReady
        ? 'READY: all 328 items verified, no gated items.'
        : 'NOT READY: gated/unverified items remain; see docs/FINAL-AUDIT.md and docs/BLOCKERS.md.',
      artifacts: artifactRecords,
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : null;
  };
  const artifacts = args.flatMap((arg, i) => (arg === '--artifact' ? [args[i + 1]] : []));
  const { problems, manifest } = buildManifest(process.cwd(), {
    tag: value('--tag'),
    artifacts,
  });
  if (problems.length) {
    for (const problem of problems) console.error(`FAIL ${problem}`);
    process.exit(1);
  }
  const out = value('--out');
  if (out) writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify(manifest, null, 2));
}

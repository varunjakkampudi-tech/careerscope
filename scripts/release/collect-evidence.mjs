// Release evidence retention manifest (Stage 21, item 21.13).
// Builds one deterministic JSON manifest from explicit inputs only: version, commit SHA,
// date, optional CI run reference, artifact files (SHA-256 + size each) and the
// traceability verification counts. While gated or unverified items remain — or the
// inventory total is not the pinned 328 requirements — the manifest says NOT READY and
// that registration stays closed. Collecting evidence never creates a
// tag or GitHub Release, never deploys, and never touches the network. Fail-closed: a
// missing/invalid version, SHA or date, no artifacts, or a missing/empty artifact file
// exits non-zero and writes nothing.
// Usage: node scripts/release/collect-evidence.mjs --version <x.y.z> --commit <sha>
//          --date YYYY-MM-DD --artifact <path> [--artifact <path> ...]
//          [--ci-run-id <id>] [--ci-run-url <https-url>] [--traceability <path>]
//          [--out <manifest.json>]
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { EXPECTED_TOTAL_REQUIREMENTS, completionCounts, sha256 } from './release-candidate.mjs';

export function normalizeVersion(version) {
  const text = String(version ?? '')
    .trim()
    .replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(text))
    throw new Error(`version must be SemVer (x.y.z, optional prerelease): ${version}`);
  return text;
}

export function normalizeCommit(commit) {
  const text = String(commit ?? '')
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(text))
    throw new Error(`commit must be a 7-40 character hex SHA (full SHA preferred): ${commit}`);
  return text;
}

export function normalizeDate(date) {
  const text = String(date ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) throw new Error(`date must be YYYY-MM-DD: ${date}`);
  const parsed = new Date(`${text}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== Number(match[1]) ||
    parsed.getUTCMonth() + 1 !== Number(match[2]) ||
    parsed.getUTCDate() !== Number(match[3])
  )
    throw new Error(`date is not a real calendar date: ${date}`);
  return text;
}

export function normalizeCi(ci) {
  if (ci === null || ci === undefined) return null;
  const runId = ci.runId === null || ci.runId === undefined ? null : String(ci.runId).trim();
  const runUrl = ci.runUrl === null || ci.runUrl === undefined ? null : String(ci.runUrl).trim();
  if (!runId && !runUrl) return null;
  if (runId && !/^\d+$/.test(runId)) throw new Error(`CI run id must be numeric: ${ci.runId}`);
  if (runUrl) {
    let url;
    try {
      url = new URL(runUrl);
    } catch {
      throw new Error(`CI run URL is not a valid URL: ${runUrl}`);
    }
    if (url.protocol !== 'https:') throw new Error(`CI run URL must be https: ${runUrl}`);
    // The manifest is retained evidence; a credential-bearing URL would
    // persist the credential with it. The release gate rejects these too.
    if (url.username || url.password) throw new Error('CI run URL must not contain credentials');
  }
  return { runId, runUrl };
}

export function normalizeArtifacts(artifacts) {
  if (!Array.isArray(artifacts) || artifacts.length === 0)
    throw new Error('at least one artifact is required; refusing an evidence manifest with none');
  const seen = new Set();
  const records = artifacts.map((artifact) => {
    const path = String(artifact?.path ?? '').trim();
    if (!path) throw new Error('every artifact needs a path');
    if (seen.has(path)) throw new Error(`duplicate artifact: ${path}`);
    seen.add(path);
    if (!/^[0-9a-f]{64}$/.test(artifact?.sha256 ?? ''))
      throw new Error(`artifact ${path} needs a lowercase hex SHA-256`);
    if (!Number.isInteger(artifact?.sizeBytes) || artifact.sizeBytes <= 0)
      throw new Error(`artifact ${path} needs a positive integer sizeBytes`);
    return { path, sha256: artifact.sha256, sizeBytes: artifact.sizeBytes };
  });
  return records.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * Hashes artifact files from disk. Throws (fail-closed) on a missing, non-file or
 * empty artifact, so a manifest can never claim evidence that is not there.
 */
export function collectArtifacts(paths) {
  if (!Array.isArray(paths) || paths.length === 0)
    throw new Error('at least one --artifact <path> is required');
  return paths.map((path) => {
    let stat;
    try {
      stat = statSync(path);
    } catch (error) {
      throw new Error(`artifact missing: ${path}: ${error.message}`);
    }
    if (!stat.isFile()) throw new Error(`artifact is not a file: ${path}`);
    if (stat.size === 0) throw new Error(`artifact is empty: ${path}`);
    return { path, sha256: sha256(readFileSync(path)), sizeBytes: stat.size };
  });
}

/**
 * Builds the deterministic evidence manifest object. Same inputs, same manifest:
 * no wall-clock timestamp is embedded, artifacts are sorted by path, and the status
 * is NOT READY while any gated or unverified traceability item remains, or
 * the inventory total is not the pinned 328 requirements.
 */
export function buildEvidenceManifest({
  version,
  commit,
  date,
  ci = null,
  artifacts,
  traceability,
}) {
  const counts = completionCounts(traceability?.items ?? []);
  if (!counts.total) throw new Error('traceability inventory has no items');
  // Pinned to the exact 328-requirement inventory, mirroring the release
  // candidate gate: a fully verified inventory of any other total (327 or
  // 329 items) is a different inventory, never a ready release.
  const releaseReady =
    counts.total === EXPECTED_TOTAL_REQUIREMENTS &&
    counts.gated === 0 &&
    counts.verified === counts.total;
  return {
    schemaVersion: 1,
    kind: 'release-evidence',
    version: normalizeVersion(version),
    commitSha: normalizeCommit(commit),
    date: normalizeDate(date),
    ci: normalizeCi(ci),
    artifacts: normalizeArtifacts(artifacts),
    traceability: counts,
    status: releaseReady ? 'READY' : 'NOT READY',
    releaseReady,
    registration: 'closed',
    conclusion: releaseReady
      ? `READY: all ${EXPECTED_TOTAL_REQUIREMENTS} traceability items verified, no gated ` +
        'items. Registration stays closed until separately opened; this manifest ' +
        'creates no tag, GitHub Release or deployment.'
      : `NOT READY: traceability total is not ${EXPECTED_TOTAL_REQUIREMENTS}, or ` +
        'gated/unverified items remain. Registration stays closed pending ' +
        'owner-approved legal text at public URLs, no discovery provider is activated ' +
        'by this manifest, and collecting evidence does not authorize a tag, release, ' +
        'or deployment.',
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    // Strict parsing: a duplicated, unknown, positional or value-less flag
    // fails instead of silently dropping the value it was meant to carry
    // (a bare --traceability once fell back to the default inventory).
    const known = new Set([
      '--version',
      '--commit',
      '--date',
      '--artifact',
      '--ci-run-id',
      '--ci-run-url',
      '--traceability',
      '--out',
    ]);
    const values = new Map();
    const artifactPaths = [];
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (!known.has(arg)) throw new Error(`unknown argument: ${arg}`);
      if (arg !== '--artifact' && values.has(arg)) throw new Error(`duplicate argument: ${arg}`);
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value`);
      if (arg === '--artifact') artifactPaths.push(value);
      else values.set(arg, value);
      index += 1;
    }
    const manifest = buildEvidenceManifest({
      version: values.get('--version'),
      commit: values.get('--commit'),
      date: values.get('--date'),
      ci: { runId: values.get('--ci-run-id') ?? null, runUrl: values.get('--ci-run-url') ?? null },
      artifacts: collectArtifacts(artifactPaths),
      traceability: JSON.parse(
        readFileSync(
          values.get('--traceability') ??
            join(process.cwd(), 'docs/requirements/OWNER-ROADMAP-TRACEABILITY.json'),
          'utf8',
        ),
      ),
    });
    const text = `${JSON.stringify(manifest, null, 2)}\n`;
    if (values.get('--out')) writeFileSync(values.get('--out'), text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

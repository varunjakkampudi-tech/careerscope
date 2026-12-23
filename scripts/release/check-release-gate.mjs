// Failed-release blocking gate (Stage 21, item 21.10).
// Decides, from explicit evidence only, whether a release may proceed.
// The gate BLOCKS (exit 1) when any of these is true: the evidence manifest
// is not READY, gated/unverified traceability items remain, the exact-head
// CI conclusion is not "success", the dependency/secret audit conclusion is
// not "success", or an expected version/commit does not match the manifest.
// Missing or malformed input also blocks (fail-closed): a release is never
// allowed by absent evidence. The gate creates no tag, GitHub Release or
// deployment and touches no network; wiring it into a hosted release
// workflow remains a separate, owner-authorized step.
// Usage: node scripts/release/check-release-gate.mjs --evidence <manifest.json>
//          --ci-conclusion <success|failure|cancelled|skipped>
//          --audit-conclusion <success|failure|cancelled|skipped>
//          [--expect-version <x.y.z>] [--expect-commit <sha>]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONCLUSIONS = new Set(['success', 'failure', 'cancelled', 'skipped', 'timed_out']);

/**
 * Pure gate decision. Returns { allowed, blockers } with blockers sorted so
 * the same evidence always produces the same report. Throws only on
 * structurally invalid input (fail-closed at the CLI boundary).
 */
export function evaluateReleaseGate({
  evidence,
  ciConclusion,
  auditConclusion,
  expectVersion,
  expectCommit,
}) {
  if (!evidence || typeof evidence !== 'object' || evidence.kind !== 'release-evidence')
    throw new Error('evidence must be a release-evidence manifest object');
  for (const [name, value] of [
    ['ciConclusion', ciConclusion],
    ['auditConclusion', auditConclusion],
  ]) {
    if (!CONCLUSIONS.has(value))
      throw new Error(`${name} must be one of ${[...CONCLUSIONS].join('|')}: ${value}`);
  }
  const counts = evidence.traceability;
  if (
    !counts ||
    !Number.isInteger(counts.total) ||
    counts.total <= 0 ||
    !Number.isInteger(counts.verified) ||
    counts.verified < 0 ||
    !Number.isInteger(counts.gated) ||
    counts.gated < 0
  )
    throw new Error('evidence traceability counts are missing or invalid');
  // When the full breakdown is present it must add up: a manifest whose
  // parts exceed (or fall short of) its total is malformed evidence, and
  // malformed evidence blocks rather than passing on the two counts the
  // gate happens to read (e.g. a negative gated count cancelling a gap).
  for (const key of ['partial', 'not-started']) {
    if (counts[key] !== undefined && (!Number.isInteger(counts[key]) || counts[key] < 0))
      throw new Error('evidence traceability counts are missing or invalid');
  }
  // A single present breakdown field must still add up (absent fields
  // count as zero): verified=total with partial=5 is malformed evidence,
  // not a ready release, even when not-started was omitted.
  if (counts.verified > counts.total || counts.gated > counts.total)
    throw new Error('evidence traceability counts exceed the total');
  if (
    (counts.partial !== undefined || counts['not-started'] !== undefined) &&
    counts.verified + (counts.partial ?? 0) + counts.gated + (counts['not-started'] ?? 0) !==
      counts.total
  )
    throw new Error('evidence traceability counts do not add up to the total');
  if (
    counts.verifiedPercent !== undefined &&
    counts.verifiedPercent !== Number(((counts.verified / counts.total) * 100).toFixed(1))
  )
    throw new Error('evidence traceability verifiedPercent does not match the counts');
  // Identity fields collect-evidence always writes: a manifest without
  // them, or with a future/garbled date, is not this release's evidence.
  if (evidence.schemaVersion !== 1)
    throw new Error('evidence schemaVersion is missing or unsupported');
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(evidence.date ?? ''));
  const parsedDate = dateMatch ? new Date(`${evidence.date}T00:00:00Z`) : null;
  if (
    !parsedDate ||
    parsedDate.getUTCFullYear() !== Number(dateMatch[1]) ||
    parsedDate.getUTCMonth() + 1 !== Number(dateMatch[2]) ||
    parsedDate.getUTCDate() !== Number(dateMatch[3])
  )
    throw new Error('evidence date is missing or not a real calendar date');
  // One day of timezone slack (IST evidence checked from a UTC runner);
  // anything further out is future-dated evidence, not this release's.
  if (parsedDate.getTime() > Date.now() + 24 * 60 * 60 * 1000)
    throw new Error('evidence date is in the future');
  if (evidence.ci !== undefined && evidence.ci !== null) {
    if (typeof evidence.ci !== 'object' || Array.isArray(evidence.ci))
      throw new Error('evidence CI evidence is not an object');
    const runUrl = evidence.ci.runUrl;
    if (runUrl !== undefined && runUrl !== null) {
      let url = null;
      try {
        url = new URL(runUrl);
      } catch {
        url = null;
      }
      if (!url || url.protocol !== 'https:' || url.username || url.password)
        throw new Error('evidence CI run URL is not a credential-free https URL');
      // A run URL naming a different run than runId is evidence for some
      // other commit's CI, however green it looks.
      const urlRunId = /\/actions\/runs\/([1-9]\d*)(?:\/|$)/.exec(url.pathname)?.[1];
      if (
        evidence.ci.runId !== undefined &&
        evidence.ci.runId !== null &&
        urlRunId !== String(evidence.ci.runId)
      )
        throw new Error('evidence CI run URL does not name the CI run id');
    }
    if (
      evidence.ci.runId !== undefined &&
      evidence.ci.runId !== null &&
      !/^[1-9]\d*$/.test(String(evidence.ci.runId))
    )
      throw new Error('evidence CI run id is not numeric');
  }
  // The manifest must name a real version and commit, in the shapes
  // collect-evidence.mjs writes; absent or garbled identity is not
  // evidence for any release, expected-value flags or not.
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(evidence.version ?? '')))
    throw new Error('evidence version is missing or not SemVer');
  if (!/^[0-9a-f]{7,40}$/.test(String(evidence.commitSha ?? '')))
    throw new Error('evidence commitSha is missing or not a hex SHA');
  // Artifacts must be the hashed records collect-evidence writes; a list
  // of placeholders is not evidence.
  const artifactPath = (artifact) =>
    typeof artifact?.path === 'string'
      ? artifact.path.replace(/^\.\//, '').replace(/\/+$/, '')
      : artifact?.path;
  if (
    Array.isArray(evidence.artifacts) &&
    new Set(evidence.artifacts.map(artifactPath)).size !== evidence.artifacts.length
  )
    throw new Error('evidence artifacts contain duplicate paths');
  if (
    Array.isArray(evidence.artifacts) &&
    evidence.artifacts.some(
      (artifact) =>
        typeof artifact?.path === 'string' &&
        (artifact.path.startsWith('/') ||
          artifact.path.includes('\\') ||
          artifact.path.split('/').includes('..')),
    )
  )
    throw new Error('evidence artifact paths must be repository-relative');
  // collect-evidence writes a conclusion agreeing with status; a manifest
  // whose own conclusion says NOT READY cannot be READY evidence.
  if (
    evidence.conclusion !== undefined &&
    (typeof evidence.conclusion !== 'string' ||
      (evidence.status === 'READY') !== evidence.conclusion.startsWith('READY:') ||
      (evidence.status === 'NOT READY') !== evidence.conclusion.startsWith('NOT READY'))
  )
    throw new Error('evidence conclusion does not agree with its status');
  if (
    Array.isArray(evidence.artifacts) &&
    evidence.artifacts.some(
      (artifact) =>
        !artifact ||
        typeof artifact.path !== 'string' ||
        artifact.path.trim() === '' ||
        !/^[0-9a-f]{64}$/.test(String(artifact.sha256 ?? '')) ||
        !Number.isInteger(artifact.sizeBytes) ||
        artifact.sizeBytes <= 0,
    )
  )
    throw new Error('evidence artifacts are missing path, SHA-256 or size');

  const blockers = [];
  if (evidence.status !== 'READY' || evidence.releaseReady !== true)
    blockers.push(`evidence status is ${evidence.status ?? 'unknown'}, not READY`);
  if (counts.gated > 0) blockers.push(`${counts.gated} gated traceability item(s) remain`);
  if (counts.verified !== counts.total)
    blockers.push(`only ${counts.verified}/${counts.total} traceability items verified`);
  if (!Array.isArray(evidence.artifacts) || evidence.artifacts.length === 0)
    blockers.push('evidence manifest lists no artifacts');
  if (ciConclusion !== 'success')
    blockers.push(`exact-head CI conclusion is ${ciConclusion}, not success`);
  if (auditConclusion !== 'success')
    blockers.push(`dependency/secret audit conclusion is ${auditConclusion}, not success`);
  if (expectVersion && String(expectVersion).replace(/^v/, '') !== evidence.version)
    blockers.push(`expected version ${expectVersion} does not match evidence ${evidence.version}`);
  // A one-character "expected commit" would prefix-match almost any SHA;
  // expectations must be at least a short SHA before they can match.
  if (expectCommit && !/^[0-9a-f]{7,40}$/i.test(String(expectCommit).trim()))
    blockers.push(`expected commit ${expectCommit} is not a 7-40 character hex SHA`);
  else if (
    expectCommit &&
    !String(evidence.commitSha ?? '').startsWith(String(expectCommit).trim().toLowerCase())
  )
    blockers.push(`expected commit ${expectCommit} does not match evidence ${evidence.commitSha}`);
  blockers.sort();
  return { allowed: blockers.length === 0, blockers };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const knownFlags = new Set([
    '--evidence',
    '--ci-conclusion',
    '--audit-conclusion',
    '--expect-version',
    '--expect-commit',
  ]);
  const value = (flag) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : null;
  };
  try {
    // Fail closed on argument typos: an unrecognised flag (say a misspelt
    // --expect-commit) must block, never silently drop the expectation it
    // was meant to enforce. Duplicates and value-less flags block too.
    for (let index = 0; index < args.length; index += 2) {
      const flag = args[index];
      if (!knownFlags.has(flag)) throw new Error(`unknown argument: ${flag}`);
      if (args.indexOf(flag) !== index) throw new Error(`duplicate argument: ${flag}`);
      if (args[index + 1] === undefined || knownFlags.has(args[index + 1]))
        throw new Error(`${flag} needs a value`);
    }
    const evidencePath = value('--evidence');
    if (!evidencePath) throw new Error('--evidence <manifest.json> is required');
    let evidence;
    try {
      evidence = JSON.parse(readFileSync(evidencePath, 'utf8'));
    } catch (error) {
      throw new Error(`evidence manifest unreadable: ${error.message}`);
    }
    const { allowed, blockers } = evaluateReleaseGate({
      evidence,
      ciConclusion: value('--ci-conclusion'),
      auditConclusion: value('--audit-conclusion'),
      expectVersion: value('--expect-version'),
      expectCommit: value('--expect-commit'),
    });
    if (allowed) {
      console.log('RELEASE GATE: ALLOWED (evidence READY, CI and audit success)');
    } else {
      console.error('RELEASE GATE: BLOCKED');
      for (const blocker of blockers) console.error(`- ${blocker}`);
      process.exit(1);
    }
  } catch (error) {
    console.error(`RELEASE GATE: BLOCKED (${error.message})`);
    process.exit(1);
  }
}

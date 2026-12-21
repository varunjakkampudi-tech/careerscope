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
    !Number.isInteger(counts.gated)
  )
    throw new Error('evidence traceability counts are missing or invalid');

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
  if (
    expectCommit &&
    !String(evidence.commitSha ?? '').startsWith(String(expectCommit).toLowerCase())
  )
    blockers.push(`expected commit ${expectCommit} does not match evidence ${evidence.commitSha}`);
  blockers.sort();
  return { allowed: blockers.length === 0, blockers };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : null;
  };
  try {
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

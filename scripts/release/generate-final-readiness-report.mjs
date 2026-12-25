// Final release-readiness report generator (Stage 22, items
// 22.11/22.14/22.15). Builds one deterministic report from explicit
// inputs only: version, commit SHA and date (validated exactly as the
// release evidence manifest validates them), repeatable artifact files
// (SHA-256 + size each), an optional CI run reference, the traceability
// inventory and the active-blocker table in docs/BLOCKERS.md. It
// carries the release candidate artifact report, the completion
// percentage recomputed from the inventory only (verified/total, never
// partial credit, with per-stage verified/total/percent), and the final
// release-readiness conclusion: READY only when the inventory total is
// exactly the pinned 328 requirements, every item is verified, zero
// active blockers remain, at least one artifact is retained, a CI run
// reference is supplied and no manual gap remains; otherwise NOT READY
// with every reason listed. A total other than 328 is flagged as a
// reason, never silently reported as complete. With zero artifacts the
// report honestly says no release candidate artifacts are retained
// instead of inventing any, and the declared manual gaps stay in the
// report (and keep it NOT READY) until the evidence they name exists;
// the CLI offers no way to close them. Registration stays closed
// either way. Generating a report
// cuts no release candidate, creates no tag, GitHub Release or
// deployment, embeds no generated timestamp (the date is an explicit
// input only) and touches no network. Fail-closed: a malformed
// inventory, duplicate item ids, an unknown status, a malformed
// blockers document, malformed manual gaps, invalid
// version/commit/date/CI inputs, or a missing/empty artifact exit
// non-zero and write nothing.
// Usage: node scripts/release/generate-final-readiness-report.mjs
//          --version <x.y.z> --commit <sha> --date YYYY-MM-DD
//          [--artifact <path> ...] [--ci-run-id <id>]
//          [--ci-run-url <https-url>] [--traceability <path>]
//          [--blockers <path>] [--format json|markdown] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  collectArtifacts,
  normalizeArtifacts,
  normalizeCi,
  normalizeCommit,
  normalizeDate,
  normalizeVersion,
} from './collect-evidence.mjs';
import { normalizeBlockers, parseActiveBlockers } from './generate-blocker-report.mjs';
import { STATUSES, normalizeItems } from './generate-feature-matrix.mjs';

/**
 * Manual gaps no input to this generator can close. They are declared
 * in every report and removed only when the evidence they name
 * actually exists; they never authorize a tag, release or deployment.
 */
export const MANUAL_GAPS = [
  'No release candidate has been cut: no RC tag and no GitHub Release exist.',
  'No release candidate has been cut; CI on a non-release-candidate head is not release evidence, and release-candidate owner acceptance is outstanding.',
  'Legal gate B-03, provider gate B-06 and exact-candidate deployment gate B-05 (current head not deployed with live proofs) remain open.',
  'Owner approval is required before any tag, GitHub Release or main sync.',
];

/** Pinned requirement count: any other inventory total is NOT READY. */
export const EXPECTED_TOTAL_REQUIREMENTS = 328;

function normalizeManualGaps(manualGaps) {
  if (!Array.isArray(manualGaps)) throw new Error('manualGaps must be an array');
  const normalized = manualGaps.map((gap) => {
    if (typeof gap !== 'string' || !gap.trim())
      throw new Error('every manual gap must be a non-empty string');
    return gap.trim();
  });
  if (new Set(normalized).size !== normalized.length) throw new Error('duplicate manual gap');
  return normalized;
}

function emptyCounts() {
  return Object.fromEntries(STATUSES.map((status) => [status, 0]));
}

function percent(verified, total) {
  return Number(((verified / total) * 100).toFixed(1));
}

/**
 * Builds the deterministic final readiness report. Same inputs, same
 * report: no wall-clock timestamp is embedded and every list is sorted.
 * `artifacts` are retained-artifact records ({ path, sha256, sizeBytes });
 * an empty array is reported honestly as no artifacts retained.
 */
export function buildFinalReadinessReport({
  version,
  commit,
  date,
  ci = null,
  artifacts = [],
  traceability,
  activeBlockers,
  manualGaps = MANUAL_GAPS,
}) {
  const items = normalizeItems(traceability);
  const openManualGaps = normalizeManualGaps(manualGaps);
  const blockers = normalizeBlockers(activeBlockers);
  if (!Array.isArray(artifacts)) throw new Error('artifacts must be an array');
  const retainedArtifacts = artifacts.length === 0 ? [] : normalizeArtifacts(artifacts);
  const normalizedCi = normalizeCi(ci);

  const countsByStatus = emptyCounts();
  for (const item of items) countsByStatus[item.status] += 1;
  const total = items.length;
  const verified = countsByStatus.verified;
  const unverified = total - verified;

  const countsByStage = [];
  for (const item of items) {
    let stage = countsByStage.find((entry) => entry.stage === item.stage);
    if (!stage) {
      stage = {
        stage: item.stage,
        stageTitle: item.stageTitle,
        total: 0,
        verified: 0,
        verifiedPercent: 0,
        countsByStatus: emptyCounts(),
      };
      countsByStage.push(stage);
    }
    stage.total += 1;
    stage.countsByStatus[item.status] += 1;
    stage.verified = stage.countsByStatus.verified;
    stage.verifiedPercent = percent(stage.verified, stage.total);
  }

  const gatedItemIds = items.filter((item) => item.status === 'gated').map((item) => item.id);
  const reasons = [];
  if (unverified > 0) {
    const byStatus = STATUSES.filter((status) => status !== 'verified')
      .map((status) => `${status}: ${countsByStatus[status]}`)
      .join(', ');
    reasons.push(
      `only ${verified}/${total} traceability items verified ` +
        `(${unverified} unverified — ${byStatus})`,
    );
  }
  if (gatedItemIds.length > 0)
    reasons.push(
      `${gatedItemIds.length} gated traceability item(s) remain: ${gatedItemIds.join(', ')}`,
    );
  if (blockers.length > 0)
    reasons.push(
      `${blockers.length} active blocker(s) remain: ${blockers.map((entry) => entry.id).join(', ')}`,
    );
  if (total !== EXPECTED_TOTAL_REQUIREMENTS)
    reasons.push(
      `traceability total is ${total}, expected ${EXPECTED_TOTAL_REQUIREMENTS} requirements`,
    );
  if (openManualGaps.length > 0) reasons.push(`${openManualGaps.length} manual gap(s) remain`);
  if (retainedArtifacts.length === 0) reasons.push('no release candidate artifacts retained');
  if (!normalizedCi) reasons.push('no CI run reference supplied');
  reasons.sort();
  const ready = reasons.length === 0;

  const releaseCandidate = {
    version: normalizeVersion(version),
    commitSha: normalizeCommit(commit),
    date: normalizeDate(date),
    ci: normalizedCi,
    artifacts: retainedArtifacts,
    artifactCount: retainedArtifacts.length,
    artifactsRetained: retainedArtifacts.length > 0,
    note:
      retainedArtifacts.length > 0
        ? `${retainedArtifacts.length} release candidate artifact(s) retained with SHA-256 and size.`
        : 'No release candidate artifacts retained; none are claimed by this report.',
  };
  const completion = {
    total,
    expectedTotal: EXPECTED_TOTAL_REQUIREMENTS,
    verified,
    unverified,
    verifiedPercent: percent(verified, total),
    countsByStatus,
    countsByStage,
  };

  return {
    schemaVersion: 1,
    kind: 'final-readiness-report',
    status: ready ? 'READY' : 'NOT READY',
    releaseReady: ready,
    registration: 'closed',
    version: releaseCandidate.version,
    commitSha: releaseCandidate.commitSha,
    date: releaseCandidate.date,
    ci: normalizedCi,
    releaseCandidate,
    artifacts: retainedArtifacts,
    completion,
    total,
    expectedTotal: EXPECTED_TOTAL_REQUIREMENTS,
    verifiedPercent: completion.verifiedPercent,
    countsByStatus,
    countsByStage,
    gatedItemIds,
    activeBlockers: blockers,
    activeBlockerIds: blockers.map((entry) => entry.id),
    reasons,
    manualGaps: openManualGaps,
    conclusion: ready
      ? `READY: all ${EXPECTED_TOTAL_REQUIREMENTS}/${EXPECTED_TOTAL_REQUIREMENTS} ` +
        'traceability items are verified, no active blockers remain, no manual ' +
        'gaps remain, ' +
        'at least one release candidate artifact is retained and a CI run reference ' +
        'is supplied. Registration stays closed until separately opened, owner ' +
        'approval is still required before any tag, GitHub Release or main sync, ' +
        'and this report creates none of them.'
      : 'NOT READY: unverified or gated items, a traceability total other than ' +
        `${EXPECTED_TOTAL_REQUIREMENTS}, active blockers, open manual gaps, missing ` +
        'retained artifacts or missing CI evidence remain (see reasons). ' +
        'Registration stays ' +
        'closed pending owner-approved legal text at public URLs, no discovery ' +
        'provider is activated by this report, and generating it does not authorize ' +
        'a tag, release, or deployment.',
  };
}

function escapeCell(text) {
  return String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Renders the report as deterministic Markdown tables. */
export function renderFinalReadinessReportMarkdown(report) {
  const counts = report.countsByStatus;
  const lines = [
    '# CareerScope final release-readiness report',
    '',
    `Status: **${report.status}** · Registration: ${report.registration}`,
    '',
    '## Release candidate',
    '',
    `- Version: ${report.version}`,
    `- Commit: ${report.commitSha}`,
    `- Date: ${report.date}`,
    report.ci
      ? `- CI run: ${report.ci.runId ?? 'not supplied'}` +
        (report.ci.runUrl ? ` (${report.ci.runUrl})` : '')
      : '- CI run: no CI run reference supplied',
    '',
    '### Retained artifacts',
    '',
  ];
  if (report.artifacts.length === 0) {
    lines.push('No release candidate artifacts retained; none are claimed by this report.');
  } else {
    lines.push('| Path | SHA-256 | Size (bytes) |', '| --- | --- | --- |');
    for (const artifact of report.artifacts)
      lines.push(`| ${escapeCell(artifact.path)} | ${artifact.sha256} | ${artifact.sizeBytes} |`);
  }
  lines.push(
    '',
    '## Completion',
    '',
    `- Verified: ${counts.verified}/${report.total} (${report.verifiedPercent}%)` +
      ` · Expected total: ${report.expectedTotal} requirements`,
    `- Partial: ${counts.partial} · In progress: ${counts['in-progress']}` +
      ` · Gated: ${counts.gated} · Not started: ${counts['not-started']}`,
    '',
    '| Stage | Title | Verified | Total | Verified % |',
    '| --- | --- | --- | --- | --- |',
  );
  for (const stage of report.countsByStage)
    lines.push(
      `| ${stage.stage} | ${escapeCell(stage.stageTitle)} | ${stage.verified}` +
        ` | ${stage.total} | ${stage.verifiedPercent}% |`,
    );
  if (report.reasons.length > 0) {
    lines.push('', '## Why not ready', '');
    for (const reason of report.reasons) lines.push(`- ${reason}`);
  }
  lines.push('', '## Active blockers', '');
  if (report.activeBlockers.length === 0) {
    lines.push('None.');
  } else {
    lines.push('| ID | Blocker | Affects | Owner action |', '| --- | --- | --- | --- |');
    for (const entry of report.activeBlockers)
      lines.push(
        `| ${entry.id} | ${escapeCell(entry.blocker)} | ${escapeCell(entry.affects)}` +
          ` | ${escapeCell(entry.ownerAction)} |`,
      );
  }
  lines.push('', '## Manual gaps', '');
  if (report.manualGaps.length === 0) lines.push('None.');
  else for (const gap of report.manualGaps) lines.push(`- ${gap}`);
  lines.push('', report.conclusion, '');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    const known = new Set([
      '--version',
      '--commit',
      '--date',
      '--artifact',
      '--ci-run-id',
      '--ci-run-url',
      '--traceability',
      '--blockers',
      '--format',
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
    const format = values.get('--format') ?? 'json';
    if (!['json', 'markdown'].includes(format))
      throw new Error(`--format must be json or markdown: ${format}`);
    let traceability;
    try {
      traceability = JSON.parse(
        readFileSync(
          values.get('--traceability') ??
            join(process.cwd(), 'docs/requirements/OWNER-ROADMAP-TRACEABILITY.json'),
          'utf8',
        ),
      );
    } catch (error) {
      throw new Error(`traceability inventory unreadable: ${error.message}`);
    }
    let blockersMarkdown;
    try {
      blockersMarkdown = readFileSync(
        values.get('--blockers') ?? join(process.cwd(), 'docs/BLOCKERS.md'),
        'utf8',
      );
    } catch (error) {
      throw new Error(`blockers document unreadable: ${error.message}`);
    }
    const report = buildFinalReadinessReport({
      version: values.get('--version'),
      commit: values.get('--commit'),
      date: values.get('--date'),
      ci: { runId: values.get('--ci-run-id') ?? null, runUrl: values.get('--ci-run-url') ?? null },
      artifacts: artifactPaths.length === 0 ? [] : collectArtifacts(artifactPaths),
      traceability,
      activeBlockers: parseActiveBlockers(blockersMarkdown),
    });
    const text =
      format === 'markdown'
        ? renderFinalReadinessReportMarkdown(report)
        : `${JSON.stringify(report, null, 2)}\n`;
    if (values.get('--out')) writeFileSync(values.get('--out'), text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

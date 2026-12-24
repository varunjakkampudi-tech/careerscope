// Release-candidate plan generator (Stage 21, item 21.03).
// Builds one deterministic, ordered checklist from explicit inputs only:
// version, commit SHA, date and the traceability inventory. The steps are
// freeze, exact-head CI, full regression, evidence, changelog/release
// notes, the release gate, and finally owner approval for the tag, GitHub
// Release and main sync. Blockers come from the inventory: while gated or
// unverified items remain, or the evidence mapping is incomplete, the plan
// says NOT READY and that registration stays closed. Planning creates no
// tag, GitHub Release or deployment and touches no network; cutting a
// release candidate remains a separate owner-approved step. Fail-closed: a
// missing/invalid version, SHA or date, or a malformed inventory, exits
// non-zero and writes nothing.
// Usage: node scripts/release/plan-release-candidate.mjs --version <x.y.z>
//          --commit <sha> --date YYYY-MM-DD [--traceability <path>]
//          [--format json|markdown] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildFeatureMatrix } from './generate-feature-matrix.mjs';

function normalizeVersion(version) {
  const text = String(version ?? '')
    .trim()
    .replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(text))
    throw new Error(`version must be SemVer (x.y.z, optional prerelease): ${version}`);
  return text;
}

function normalizeCommit(commit) {
  const text = String(commit ?? '')
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(text))
    throw new Error(`commit must be a 7-40 character hex SHA (full SHA preferred): ${commit}`);
  return text;
}

function normalizeDate(date) {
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

/**
 * Builds the deterministic release-candidate plan. Same inputs, same plan:
 * no wall-clock timestamp is embedded and the checklist order is fixed.
 * Every step starts pending; the plan records what must happen, it does
 * not perform or approve any of it.
 */
export function buildReleaseCandidatePlan({ version, commit, date, traceability }) {
  const normalizedVersion = normalizeVersion(version);
  const commitSha = normalizeCommit(commit);
  const planDate = normalizeDate(date);
  // Reuses the feature-matrix validation, so a malformed inventory (empty,
  // duplicate ids, unknown status) fails closed here too.
  const matrix = buildFeatureMatrix(traceability);
  const counts = matrix.countsByStatus;
  const unverified = matrix.total - counts.verified;
  const ready = matrix.releaseReady;

  const steps = [
    {
      id: 'freeze',
      title: 'Freeze the candidate commit',
      detail:
        `Freeze develop at ${commitSha} for version ${normalizedVersion}; ` +
        'any later change means a new candidate commit and a new plan.',
      requiresOwnerApproval: false,
    },
    {
      id: 'exact-head-ci',
      title: 'Exact-head CI green',
      detail:
        `Run CI on the exact candidate SHA ${commitSha} and record the run id, ` +
        'attempt and conclusion; a run for another commit is not candidate evidence.',
      requiresOwnerApproval: false,
    },
    {
      id: 'full-regression',
      title: 'Full regression',
      detail:
        'Run npm run check, npm run test:domain, npm run test:integration, ' +
        'npm run test:ui (all browser engines), npm run build and the dependency ' +
        'audits on the candidate; any failure blocks the release candidate.',
      requiresOwnerApproval: false,
    },
    {
      id: 'evidence',
      title: 'Collect release evidence',
      detail:
        'Generate the feature matrix (npm run release:matrix), the SBOM and ' +
        'checksums, and the evidence manifest (npm run release:evidence) for ' +
        `${normalizedVersion} at ${commitSha} dated ${planDate}.`,
      requiresOwnerApproval: false,
    },
    {
      id: 'changelog-notes',
      title: 'Changelog and release notes',
      detail:
        'Move the relevant CHANGELOG entries into a dated version section and ' +
        'generate the release notes (npm run release:notes); review both by hand ' +
        'against the diff since the previous tag.',
      requiresOwnerApproval: false,
    },
    {
      id: 'release-gate',
      title: 'Release gate',
      detail:
        'Run npm run release:gate with the evidence manifest and the exact-head ' +
        'CI and audit conclusions; a BLOCKED result stops the candidate.',
      requiresOwnerApproval: false,
    },
    {
      id: 'owner-approval',
      title: 'Owner approval for tag, release and main sync',
      detail:
        `Only with explicit owner approval: sync develop to main, tag ` +
        `v${normalizedVersion} on ${commitSha} and publish the GitHub Release. ` +
        'This plan performs none of those steps.',
      requiresOwnerApproval: true,
    },
  ].map((step, index) => ({ order: index + 1, ...step, status: 'pending' }));

  return {
    schemaVersion: 1,
    kind: 'release-candidate-plan',
    version: normalizedVersion,
    proposedTag: `v${normalizedVersion}`,
    commitSha,
    date: planDate,
    status: ready ? 'READY' : 'NOT READY',
    releaseReady: ready,
    registration: 'closed',
    traceability: {
      verified: counts.verified,
      partial: counts.partial,
      'in-progress': counts['in-progress'],
      gated: counts.gated,
      'not-started': counts['not-started'],
      unverified,
      total: matrix.total,
      verifiedPercent: matrix.verifiedPercent,
    },
    blockers: matrix.blockers,
    steps,
    creates: { tag: false, githubRelease: false, deployment: false, network: false },
    conclusion: ready
      ? 'READY for the owner decision: every item is verified with evidence mapped. ' +
        'Registration stays closed until separately opened, and this plan creates no ' +
        'tag, GitHub Release or deployment.'
      : 'NOT READY: gated/unverified items or incomplete evidence mapping remain. ' +
        'Registration stays closed pending owner-approved legal text at public URLs, ' +
        'no discovery provider is activated by this plan, and planning does not ' +
        'authorize a tag, release, main sync, or deployment.',
  };
}

/** Renders the plan as a deterministic Markdown checklist. */
export function renderReleaseCandidatePlanMarkdown(plan) {
  const lines = [
    `# CareerScope ${plan.version} release-candidate plan`,
    '',
    `Candidate commit: ${plan.commitSha} · Date: ${plan.date} · Proposed tag: ${plan.proposedTag}`,
    '',
    `Status: **${plan.status}** · Registration: ${plan.registration}`,
    '',
    `- Verified: ${plan.traceability.verified}/${plan.traceability.total} (${plan.traceability.verifiedPercent}%)`,
    `- Partial: ${plan.traceability.partial} · In progress: ${plan.traceability['in-progress']}` +
      ` · Gated: ${plan.traceability.gated} · Not started: ${plan.traceability['not-started']}`,
  ];
  if (plan.blockers.length > 0) {
    lines.push('', '## Blockers', '');
    for (const blocker of plan.blockers) lines.push(`- ${blocker}`);
  }
  lines.push('', '## Checklist', '');
  for (const step of plan.steps) {
    const approval = step.requiresOwnerApproval ? ' (owner approval required)' : '';
    lines.push(`${step.order}. [ ] ${step.title}${approval} — ${step.detail}`);
  }
  lines.push('', plan.conclusion, '');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    const known = new Set([
      '--version',
      '--commit',
      '--date',
      '--traceability',
      '--format',
      '--out',
    ]);
    // Strict parsing: duplicate, positional or value-less flags fail
    // instead of silently using the first value or a default input.
    const values = new Map();
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (!known.has(arg)) throw new Error(`unknown argument: ${arg}`);
      if (values.has(arg)) throw new Error(`duplicate argument: ${arg}`);
      const flagValue = args[index + 1];
      if (!flagValue || flagValue.startsWith('--')) throw new Error(`${arg} needs a value`);
      values.set(arg, flagValue);
      index += 1;
    }
    const value = (flag) => values.get(flag) ?? null;
    const format = value('--format') ?? 'json';
    if (!['json', 'markdown'].includes(format))
      throw new Error(`--format must be json or markdown: ${format}`);
    let traceability;
    try {
      traceability = JSON.parse(
        readFileSync(
          value('--traceability') ??
            join(process.cwd(), 'docs/requirements/OWNER-ROADMAP-TRACEABILITY.json'),
          'utf8',
        ),
      );
    } catch (error) {
      throw new Error(`traceability inventory unreadable: ${error.message}`);
    }
    const plan = buildReleaseCandidatePlan({
      version: value('--version'),
      commit: value('--commit'),
      date: value('--date'),
      traceability,
    });
    const text =
      format === 'markdown'
        ? renderReleaseCandidatePlanMarkdown(plan)
        : `${JSON.stringify(plan, null, 2)}\n`;
    if (value('--out')) writeFileSync(value('--out'), text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

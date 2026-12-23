// Candidate and admin journey report generator (Stage 22, items 22.04/22.06).
// Builds one deterministic report from the traceability inventory only.
// Each journey is an explicit ordered list of steps, and every step maps to
// exactly one traceability item id; the report carries each step's item
// id/title/stage/status, counts by status, the verified percentage and the
// unverified steps as blockers. A journey is NOT READY while any step is
// unverified (partial, in progress, gated or not started) and READY only
// when every step is verified; registration stays closed either way.
// This is a living report derived from the inventory, not final
// release-candidate journey evidence: it claims no browser run and no
// exact-head CI result, creates no tag, GitHub Release or deployment,
// embeds no timestamp and touches no network. The recruiter journey
// (22.05) is not covered: recruiter surfaces stay flagged off and that
// item stays gated. Fail-closed: a malformed inventory, duplicate item
// ids, an unknown status, a malformed journey definition or a step that
// references a missing traceability item exits non-zero and writes
// nothing.
// Usage: node scripts/release/generate-journey-reports.mjs
//          [--traceability <path>] [--journey candidate|admin|all]
//          [--format json|markdown] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { STATUSES, normalizeItems } from './generate-feature-matrix.mjs';

/**
 * The two journeys, as ordered steps mapping to traceability item ids.
 * Every id here must exist in the inventory; the generator refuses to
 * build a report when one does not, so a renamed or removed item can
 * never silently drop a journey step.
 */
export const JOURNEYS = [
  {
    id: 'candidate',
    title: 'Candidate journey',
    reportItem: '22.04',
    steps: [
      { name: 'Registration', itemId: '2.05' },
      { name: 'Registration to onboarding', itemId: '20.01' },
      { name: 'Guided onboarding', itemId: '3.01' },
      { name: 'Basic profile', itemId: '3.03' },
      { name: 'Profile visibility and privacy', itemId: '3.15' },
      { name: 'Resume upload', itemId: '4.01' },
      { name: 'Resume parsing', itemId: '4.04' },
      { name: 'Resume to parsing to matching', itemId: '20.02' },
      { name: 'Job discovery and trust evaluation', itemId: '20.03' },
      { name: 'Match review and resume tailoring', itemId: '20.04' },
      { name: 'Application, interview and outcome', itemId: '20.05' },
      { name: 'Notifications and automation', itemId: '20.06' },
      { name: 'Terms and privacy acceptance', itemId: '2.06' },
      { name: 'Privacy policy', itemId: '18.07' },
      { name: 'Terms', itemId: '18.08' },
      { name: 'Data export and deletion', itemId: '18.15' },
    ],
  },
  {
    id: 'admin',
    title: 'Admin journey',
    reportItem: '22.06',
    steps: [
      { name: 'Admin authentication and MFA', itemId: '16.01' },
      { name: 'Admin and super-admin RBAC', itemId: '16.02' },
      { name: 'Admin dashboard', itemId: '16.03' },
      { name: 'Candidate verification', itemId: '16.05' },
      { name: 'Employer verification', itemId: '16.06' },
      { name: 'Company associations', itemId: '14.02' },
      { name: 'Job moderation', itemId: '16.07' },
      { name: 'Admin verification and moderation', itemId: '20.09' },
      { name: 'Complaints and appeals', itemId: '16.09' },
      { name: 'Privacy requests', itemId: '16.10' },
      { name: 'Authorization and privacy', itemId: '20.10' },
      { name: 'Audit logs', itemId: '16.16' },
      { name: 'Release status', itemId: '16.18' },
    ],
  },
];

function normalizeJourneys(journeys) {
  if (!Array.isArray(journeys) || journeys.length === 0)
    throw new Error('journey definitions must be a non-empty array');
  const journeyIds = new Set();
  return journeys.map((journey) => {
    if (!journey || typeof journey !== 'object' || Array.isArray(journey))
      throw new Error('every journey definition must be an object');
    const id = typeof journey.id === 'string' ? journey.id.trim() : '';
    if (!id) throw new Error('every journey definition needs an id');
    if (journeyIds.has(id)) throw new Error(`duplicate journey id: ${id}`);
    journeyIds.add(id);
    const title = typeof journey.title === 'string' ? journey.title.trim() : '';
    if (!title) throw new Error(`journey ${id}: title is required`);
    const reportItem = typeof journey.reportItem === 'string' ? journey.reportItem.trim() : '';
    if (!/^\d+\.\d+$/.test(reportItem))
      throw new Error(`journey ${id}: reportItem must be a traceability item id`);
    if (!Array.isArray(journey.steps) || journey.steps.length === 0)
      throw new Error(`journey ${id}: steps must be a non-empty array`);
    const itemIds = new Set();
    const steps = journey.steps.map((step) => {
      if (!step || typeof step !== 'object' || Array.isArray(step))
        throw new Error(`journey ${id}: every step must be an object`);
      const name = typeof step.name === 'string' ? step.name.trim() : '';
      if (!name) throw new Error(`journey ${id}: every step needs a name`);
      const itemId = typeof step.itemId === 'string' ? step.itemId.trim() : '';
      if (!/^\d+\.\d+$/.test(itemId))
        throw new Error(
          `journey ${id} step "${name}": malformed traceability item id: ${step.itemId}`,
        );
      if (itemIds.has(itemId))
        throw new Error(`journey ${id}: duplicate step for traceability item ${itemId}`);
      itemIds.add(itemId);
      return { name, itemId };
    });
    return { id, title, reportItem, steps };
  });
}

function buildJourney(journey, itemsById) {
  const steps = journey.steps.map((step, index) => {
    const item = itemsById.get(step.itemId);
    if (!item)
      throw new Error(
        `journey ${journey.id} step "${step.name}" references missing traceability item: ${step.itemId}`,
      );
    return {
      step: index + 1,
      name: step.name,
      itemId: item.id,
      title: item.title,
      stage: item.stage,
      status: item.status,
    };
  });
  const countsByStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  for (const step of steps) countsByStatus[step.status] += 1;
  const totalSteps = steps.length;
  const blockers = steps.filter((step) => step.status !== 'verified');
  const reasons = [];
  if (countsByStatus.gated > 0) reasons.push(`${countsByStatus.gated} gated step(s) remain`);
  if (blockers.length > 0)
    reasons.push(`only ${countsByStatus.verified}/${totalSteps} journey steps verified`);
  reasons.sort();
  const ready = blockers.length === 0;
  return {
    id: journey.id,
    title: journey.title,
    reportItem: journey.reportItem,
    status: ready ? 'READY' : 'NOT READY',
    ready,
    totalSteps,
    verifiedPercent: Number(((countsByStatus.verified / totalSteps) * 100).toFixed(1)),
    countsByStatus,
    steps,
    blockers,
    reasons,
  };
}

/**
 * Builds the deterministic journey report. Same inventory, same report:
 * no wall-clock timestamp is embedded and journey/step order is the
 * declared order. `journey` selects candidate, admin or all (default).
 */
export function buildJourneyReports(traceability, journey = 'all', journeys = JOURNEYS) {
  const items = normalizeItems(traceability);
  const definitions = normalizeJourneys(journeys);
  if (journey !== 'all' && !definitions.some((definition) => definition.id === journey))
    throw new Error(
      `--journey must be ${definitions.map((definition) => definition.id).join(', ')} or all: ${journey}`,
    );
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const selected = definitions.filter(
    (definition) => journey === 'all' || definition.id === journey,
  );
  const built = selected.map((definition) => buildJourney(definition, itemsById));
  const ready = built.every((entry) => entry.ready);
  return {
    schemaVersion: 1,
    kind: 'journey-reports',
    status: ready ? 'READY' : 'NOT READY',
    releaseReady: ready,
    registration: 'closed',
    journeys: built,
    limits: [
      'Living report derived from the traceability inventory only; it is not final ' +
        'release-candidate journey evidence and claims no browser run or exact-head CI result.',
      'The recruiter journey (22.05) is not covered: recruiter surfaces stay flagged ' +
        'off and that item stays gated.',
      'Generating this report creates no tag, GitHub Release or deployment and touches no network.',
    ],
    conclusion: ready
      ? 'READY: every selected journey step is verified in the traceability inventory. ' +
        'Registration stays closed until separately opened; this living report is not ' +
        'final release-candidate journey evidence and creates no tag, GitHub Release ' +
        'or deployment.'
      : 'NOT READY: unverified or gated journey steps remain. Registration stays ' +
        'closed pending owner-approved legal text at public URLs, recruiter surfaces ' +
        'stay flagged off, and this living report is not final release-candidate ' +
        'journey evidence; generating it does not authorize a tag, release, or deployment.',
  };
}

function escapeCell(text) {
  return String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Renders the report as deterministic Markdown tables. */
export function renderJourneyReportsMarkdown(report) {
  const lines = [
    '# CareerScope candidate and admin journey reports',
    '',
    `Status: **${report.status}** · Registration: ${report.registration}`,
  ];
  for (const journey of report.journeys) {
    const counts = journey.countsByStatus;
    lines.push(
      '',
      `## ${escapeCell(journey.title)} (${journey.reportItem})`,
      '',
      `Status: **${journey.status}**`,
      '',
      `- Verified steps: ${counts.verified}/${journey.totalSteps} (${journey.verifiedPercent}%)`,
      `- Partial: ${counts.partial} · In progress: ${counts['in-progress']}` +
        ` · Gated: ${counts.gated} · Not started: ${counts['not-started']}`,
    );
    if (journey.reasons.length > 0) {
      lines.push('', 'Why not ready:', '');
      for (const reason of journey.reasons) lines.push(`- ${reason}`);
    }
    lines.push(
      '',
      '| Step | Journey step | Item | Title | Stage | Status |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const step of journey.steps) {
      lines.push(
        `| ${step.step} | ${escapeCell(step.name)} | ${step.itemId}` +
          ` | ${escapeCell(step.title)} | ${step.stage} | ${step.status} |`,
      );
    }
    lines.push('', 'Blockers (unverified steps):', '');
    if (journey.blockers.length === 0) {
      lines.push('None.');
    } else {
      for (const step of journey.blockers)
        lines.push(`- Step ${step.step} ${escapeCell(step.name)} (${step.itemId}): ${step.status}`);
    }
  }
  lines.push('', '## Limits', '');
  for (const limit of report.limits) lines.push(`- ${limit}`);
  lines.push('', report.conclusion, '');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    const known = new Set(['--traceability', '--journey', '--format', '--out']);
    const values = new Map();
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (!known.has(arg)) throw new Error(`unknown argument: ${arg}`);
      if (values.has(arg)) throw new Error(`duplicate argument: ${arg}`);
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value`);
      values.set(arg, value);
      index += 1;
    }
    const format = values.get('--format') ?? 'json';
    if (!['json', 'markdown'].includes(format))
      throw new Error(`--format must be json or markdown: ${format}`);
    const journey = values.get('--journey') ?? 'all';
    if (!['candidate', 'admin', 'all'].includes(journey))
      throw new Error(`--journey must be candidate, admin or all: ${journey}`);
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
    const report = buildJourneyReports(traceability, journey);
    const text =
      format === 'markdown'
        ? renderJourneyReportsMarkdown(report)
        : `${JSON.stringify(report, null, 2)}\n`;
    if (values.get('--out')) writeFileSync(values.get('--out'), text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

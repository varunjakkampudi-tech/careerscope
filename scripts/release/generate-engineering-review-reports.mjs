// Final engineering review and independent quality review report
// generator (items 22.13 and 20.14). Builds one deterministic report
// from the traceability inventory only. Each report is an explicit
// ordered list of review areas, and every area maps to exactly one
// traceability item id; the report also carries a whole-inventory
// summary (counts by status, verified percentage with no partial
// credit, per-stage verified/total/percentage, incomplete stages,
// gated and not-started item ids, and code/test evidence coverage with
// the items lacking each kind listed explicitly), the unverified
// review areas as blockers and the declared manual gaps. A report is
// NOT READY while any review area or any inventory item is unverified,
// the evidence mapping is incomplete, or any manual gap remains, and
// READY only when every area and item is verified, the mapping is
// complete and no manual gap is declared; registration stays closed
// either way. This is a living report derived from the inventory, not
// a final engineering review or an independent quality review of a
// release candidate: it reads no source code, runs no test, browser or
// audit session, claims no exact-head CI result, creates no tag,
// GitHub Release or deployment, embeds no timestamp and touches no
// network. Fail-closed: a malformed inventory, duplicate item ids, an
// unknown status, a malformed report definition or a review area that
// references a missing traceability item exits non-zero and writes
// nothing.
// Usage: node scripts/release/generate-engineering-review-reports.mjs
//          [--traceability <path>]
//          [--report final-engineering|independent-quality|all]
//          [--format json|markdown] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { STATUSES, normalizeItems } from './generate-feature-matrix.mjs';

/**
 * The two reports, as ordered review areas mapping to traceability
 * item ids plus the manual gaps no inventory status can close. Every
 * id here must exist in the inventory; the generator refuses to build
 * a report when one does not, so a renamed or removed item can never
 * silently drop a review area. Manual gaps are removed only when the
 * manual evidence they name actually exists.
 */
export const REPORTS = [
  {
    id: 'final-engineering',
    title: 'Final engineering review report',
    reportItem: '22.13',
    controls: [
      { name: 'Complete branch and file audit', itemId: '1.01' },
      { name: 'Critical technical debt', itemId: '1.10' },
      { name: 'TypeScript, ESLint, Prettier', itemId: '19.01' },
      { name: 'Unit and domain tests', itemId: '19.02' },
      { name: 'API/integration tests', itemId: '19.03' },
      { name: 'Database/migration tests', itemId: '19.04' },
      { name: 'API contract tests', itemId: '19.06' },
      { name: 'Cross-browser E2E tests', itemId: '19.08' },
      { name: 'GitHub Actions CI', itemId: '19.17' },
      { name: 'Final regression suite', itemId: '20.13' },
      { name: 'Release candidate workflow', itemId: '21.03' },
      { name: 'Failed-release blocking', itemId: '21.10' },
      { name: 'Complete feature matrix', itemId: '22.01' },
      { name: 'Blocker and gated-feature report', itemId: '22.12' },
    ],
    manualGaps: [
      'No final engineering review of the complete application at a release candidate has happened.',
      'No release candidate has been cut: no RC tag and no GitHub Release exist.',
      'No release candidate has been cut; CI on a non-release-candidate head is not release evidence, and release-candidate owner acceptance is outstanding.',
      'Earlier stages remain partial, gated or not started; see the inventory summary.',
    ],
  },
  {
    id: 'independent-quality',
    title: 'Independent quality review report',
    reportItem: '20.14',
    controls: [
      { name: 'Resume to parsing to matching journey', itemId: '20.02' },
      { name: 'Application to interview to outcome journey', itemId: '20.05' },
      { name: 'Admin verification and moderation', itemId: '20.09' },
      { name: 'Authorization and privacy', itemId: '20.10' },
      { name: 'Browser/device accessibility', itemId: '20.11' },
      { name: 'Error/failure journeys', itemId: '20.12' },
      { name: 'Final regression suite', itemId: '20.13' },
      { name: 'Candidate journey report', itemId: '22.04' },
      { name: 'Admin journey report', itemId: '22.06' },
      { name: 'Security audit', itemId: '22.07' },
      { name: 'Accessibility report', itemId: '22.08' },
      { name: 'CI validation evidence', itemId: '22.10' },
    ],
    manualGaps: [
      'No independent quality review of the complete application at a release candidate exists.',
      'No exact-candidate browser, device or screen-reader acceptance has been recorded.',
      'No release candidate has been cut; CI on a non-release-candidate head is not release evidence, and release-candidate owner acceptance is outstanding.',
      'Recruiter and referral surfaces stay flagged off and are outside this review.',
    ],
  },
];

function emptyCounts() {
  return Object.fromEntries(STATUSES.map((status) => [status, 0]));
}

function percent(verified, total) {
  return Number(((verified / total) * 100).toFixed(1));
}

function normalizeReports(reports) {
  if (!Array.isArray(reports) || reports.length === 0)
    throw new Error('report definitions must be a non-empty array');
  const reportIds = new Set();
  return reports.map((report) => {
    if (!report || typeof report !== 'object' || Array.isArray(report))
      throw new Error('every report definition must be an object');
    const id = typeof report.id === 'string' ? report.id.trim() : '';
    if (!id) throw new Error('every report definition needs an id');
    if (reportIds.has(id)) throw new Error(`duplicate report id: ${id}`);
    reportIds.add(id);
    const title = typeof report.title === 'string' ? report.title.trim() : '';
    if (!title) throw new Error(`report ${id}: title is required`);
    const reportItem = typeof report.reportItem === 'string' ? report.reportItem.trim() : '';
    if (!/^\d+\.\d+$/.test(reportItem))
      throw new Error(`report ${id}: reportItem must be a traceability item id`);
    if (!Array.isArray(report.controls) || report.controls.length === 0)
      throw new Error(`report ${id}: controls must be a non-empty array`);
    const itemIds = new Set();
    const controls = report.controls.map((control) => {
      if (!control || typeof control !== 'object' || Array.isArray(control))
        throw new Error(`report ${id}: every control must be an object`);
      const name = typeof control.name === 'string' ? control.name.trim() : '';
      if (!name) throw new Error(`report ${id}: every control needs a name`);
      const itemId = typeof control.itemId === 'string' ? control.itemId.trim() : '';
      if (!/^\d+\.\d+$/.test(itemId))
        throw new Error(
          `report ${id} control "${name}": malformed traceability item id: ${control.itemId}`,
        );
      if (itemIds.has(itemId))
        throw new Error(`report ${id}: duplicate control for traceability item ${itemId}`);
      itemIds.add(itemId);
      return { name, itemId };
    });
    if (!Array.isArray(report.manualGaps))
      throw new Error(`report ${id}: manualGaps must be an array`);
    const manualGaps = report.manualGaps.map((gap) => {
      if (typeof gap !== 'string' || !gap.trim())
        throw new Error(`report ${id}: every manual gap must be a non-empty string`);
      return gap.trim();
    });
    if (new Set(manualGaps).size !== manualGaps.length)
      throw new Error(`report ${id}: duplicate manual gap`);
    return { id, title, reportItem, controls, manualGaps };
  });
}

function summarizeInventory(items) {
  const countsByStatus = emptyCounts();
  for (const item of items) countsByStatus[item.status] += 1;
  const total = items.length;
  const stages = [];
  for (const item of items) {
    let stage = stages.find((entry) => entry.stage === item.stage);
    if (!stage) {
      stage = {
        stage: item.stage,
        stageTitle: item.stageTitle,
        total: 0,
        verified: 0,
        verifiedPercent: 0,
        complete: false,
        countsByStatus: emptyCounts(),
      };
      stages.push(stage);
    }
    stage.total += 1;
    stage.countsByStatus[item.status] += 1;
    stage.verified = stage.countsByStatus.verified;
    stage.verifiedPercent = percent(stage.verified, stage.total);
    stage.complete = stage.verified === stage.total;
  }
  const withoutCodeEvidence = items
    .filter((item) => item.codeEvidence.length === 0)
    .map((item) => item.id);
  const withoutTestEvidence = items
    .filter((item) => item.testEvidence.length === 0)
    .map((item) => item.id);
  return {
    total,
    verified: countsByStatus.verified,
    unverified: total - countsByStatus.verified,
    verifiedPercent: percent(countsByStatus.verified, total),
    countsByStatus,
    stages,
    completeStages: stages.filter((stage) => stage.complete).map((stage) => stage.stage),
    incompleteStages: stages.filter((stage) => !stage.complete).map((stage) => stage.stage),
    gatedItemIds: items.filter((item) => item.status === 'gated').map((item) => item.id),
    notStartedItemIds: items.filter((item) => item.status === 'not-started').map((item) => item.id),
    evidence: {
      withCodeEvidence: total - withoutCodeEvidence.length,
      withoutCodeEvidence,
      withTestEvidence: total - withoutTestEvidence.length,
      withoutTestEvidence,
      complete: withoutCodeEvidence.length === 0 && withoutTestEvidence.length === 0,
    },
  };
}

function buildReport(report, itemsById, inventory) {
  const controls = report.controls.map((control, index) => {
    const item = itemsById.get(control.itemId);
    if (!item)
      throw new Error(
        `report ${report.id} control "${control.name}" references missing traceability item: ${control.itemId}`,
      );
    return {
      control: index + 1,
      name: control.name,
      itemId: item.id,
      title: item.title,
      stage: item.stage,
      status: item.status,
      codeEvidence: item.codeEvidence,
      testEvidence: item.testEvidence,
    };
  });
  const countsByStatus = emptyCounts();
  for (const control of controls) countsByStatus[control.status] += 1;
  const totalControls = controls.length;
  const blockers = controls.filter((control) => control.status !== 'verified');
  const reasons = [];
  if (blockers.length > 0)
    reasons.push(`only ${countsByStatus.verified}/${totalControls} review areas verified`);
  if (inventory.unverified > 0)
    reasons.push(
      `only ${inventory.verified}/${inventory.total} traceability items verified ` +
        `(${inventory.unverified} unverified)`,
    );
  if (inventory.gatedItemIds.length > 0)
    reasons.push(
      `${inventory.gatedItemIds.length} gated traceability item(s) remain: ` +
        inventory.gatedItemIds.join(', '),
    );
  if (!inventory.evidence.complete)
    reasons.push(
      'evidence mapping incomplete: ' +
        `${inventory.evidence.withoutCodeEvidence.length} item(s) without code evidence, ` +
        `${inventory.evidence.withoutTestEvidence.length} item(s) without test evidence`,
    );
  if (report.manualGaps.length > 0)
    reasons.push(`${report.manualGaps.length} manual gap(s) remain`);
  reasons.sort();
  const ready = reasons.length === 0;
  return {
    id: report.id,
    title: report.title,
    reportItem: report.reportItem,
    status: ready ? 'READY' : 'NOT READY',
    ready,
    totalControls,
    verifiedPercent: percent(countsByStatus.verified, totalControls),
    countsByStatus,
    controls,
    blockers,
    manualGaps: report.manualGaps,
    reasons,
  };
}

/**
 * Builds the deterministic engineering review reports. Same inventory,
 * same report: no wall-clock timestamp is embedded and report/control
 * order is the declared order. `report` selects final-engineering,
 * independent-quality or all (default).
 */
export function buildEngineeringReviewReports(traceability, report = 'all', reports = REPORTS) {
  const items = normalizeItems(traceability);
  const definitions = normalizeReports(reports);
  if (report !== 'all' && !definitions.some((definition) => definition.id === report))
    throw new Error(
      `--report must be ${definitions.map((definition) => definition.id).join(', ')} or all: ${report}`,
    );
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const inventory = summarizeInventory(items);
  const selected = definitions.filter((definition) => report === 'all' || definition.id === report);
  const built = selected.map((definition) => buildReport(definition, itemsById, inventory));
  const ready = built.every((entry) => entry.ready);
  return {
    schemaVersion: 1,
    kind: 'engineering-review-reports',
    status: ready ? 'READY' : 'NOT READY',
    releaseReady: ready,
    registration: 'closed',
    inventory,
    reports: built,
    limits: [
      'Living report derived from the traceability inventory only; it is not a final ' +
        'engineering review or an independent quality review of a release candidate ' +
        'and claims no source-code reading, test run, browser session or exact-head ' +
        'CI result.',
      'Recruiter and referral surfaces stay flagged off and are not covered by ' + 'these reports.',
      'Generating this report creates no tag, GitHub Release or deployment and touches no network.',
    ],
    conclusion: ready
      ? 'READY: every selected review area and every traceability item is verified, ' +
        'the evidence mapping is complete and no manual gap is declared. ' +
        'Registration stays closed until separately opened; this living report is ' +
        'not a final engineering review or an independent quality review of a ' +
        'release candidate and creates no tag, GitHub Release or deployment.'
      : 'NOT READY: unverified review areas or traceability items, gated items, an ' +
        'incomplete evidence mapping or manual gaps remain. Registration stays ' +
        'closed pending owner-approved legal text at public URLs, recruiter and ' +
        'referral surfaces stay flagged off, and this living report is not a final ' +
        'engineering review or an independent quality review of a release ' +
        'candidate; generating it does not authorize a tag, release, or deployment.',
  };
}

function escapeCell(text) {
  return String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Renders the report as deterministic Markdown tables. */
export function renderEngineeringReviewReportsMarkdown(report) {
  const inventory = report.inventory;
  const counts = inventory.countsByStatus;
  const lines = [
    '# CareerScope final engineering and independent quality review reports',
    '',
    `Status: **${report.status}** · Registration: ${report.registration}`,
    '',
    '## Inventory summary',
    '',
    `- Verified: ${counts.verified}/${inventory.total} (${inventory.verifiedPercent}%)`,
    `- Partial: ${counts.partial} · In progress: ${counts['in-progress']}` +
      ` · Gated: ${counts.gated} · Not started: ${counts['not-started']}`,
    `- Complete stages: ${inventory.completeStages.join(', ') || 'none'}`,
    `- Incomplete stages: ${inventory.incompleteStages.join(', ') || 'none'}`,
    `- Gated items: ${inventory.gatedItemIds.join(', ') || 'none'}`,
    `- Not-started items: ${inventory.notStartedItemIds.join(', ') || 'none'}`,
    `- Code evidence: ${inventory.evidence.withCodeEvidence}/${inventory.total}` +
      ` · Test evidence: ${inventory.evidence.withTestEvidence}/${inventory.total}`,
    `- Items without test evidence: ${inventory.evidence.withoutTestEvidence.join(', ') || 'none'}`,
    '',
    '| Stage | Title | Verified | Total | Verified % | Complete |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const stage of inventory.stages)
    lines.push(
      `| ${stage.stage} | ${escapeCell(stage.stageTitle)} | ${stage.verified}` +
        ` | ${stage.total} | ${stage.verifiedPercent}% | ${stage.complete ? 'yes' : 'no'} |`,
    );
  for (const entry of report.reports) {
    const entryCounts = entry.countsByStatus;
    lines.push(
      '',
      `## ${escapeCell(entry.title)} (${entry.reportItem})`,
      '',
      `Status: **${entry.status}**`,
      '',
      `- Verified review areas: ${entryCounts.verified}/${entry.totalControls}` +
        ` (${entry.verifiedPercent}%)`,
      `- Partial: ${entryCounts.partial} · In progress: ${entryCounts['in-progress']}` +
        ` · Gated: ${entryCounts.gated} · Not started: ${entryCounts['not-started']}`,
    );
    if (entry.reasons.length > 0) {
      lines.push('', 'Why not ready:', '');
      for (const reason of entry.reasons) lines.push(`- ${reason}`);
    }
    lines.push(
      '',
      '| Area | Name | Item | Title | Stage | Status | Code evidence | Test evidence |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const control of entry.controls) {
      const paths = (list) => (list.length ? list.map(escapeCell).join('<br>') : 'none');
      lines.push(
        `| ${control.control} | ${escapeCell(control.name)} | ${control.itemId}` +
          ` | ${escapeCell(control.title)} | ${control.stage} | ${control.status}` +
          ` | ${paths(control.codeEvidence)} | ${paths(control.testEvidence)} |`,
      );
    }
    lines.push('', 'Blockers (unverified review areas):', '');
    if (entry.blockers.length === 0) {
      lines.push('None.');
    } else {
      for (const control of entry.blockers)
        lines.push(
          `- Area ${control.control} ${escapeCell(control.name)} (${control.itemId}): ${control.status}`,
        );
    }
    lines.push('', 'Manual gaps:', '');
    if (entry.manualGaps.length === 0) {
      lines.push('None.');
    } else {
      for (const gap of entry.manualGaps) lines.push(`- ${gap}`);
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
    const known = new Set(['--traceability', '--report', '--format', '--out']);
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
    const report = values.get('--report') ?? 'all';
    const reportIds = REPORTS.map((definition) => definition.id);
    if (![...reportIds, 'all'].includes(report))
      throw new Error(`--report must be ${reportIds.join(', ')} or all: ${report}`);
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
    const built = buildEngineeringReviewReports(traceability, report);
    const text =
      format === 'markdown'
        ? renderEngineeringReviewReportsMarkdown(built)
        : `${JSON.stringify(built, null, 2)}\n`;
    if (values.get('--out')) writeFileSync(values.get('--out'), text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

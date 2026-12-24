// Security audit, accessibility, performance and CI validation report
// generator (Stage 22, items 22.07/22.08/22.09/22.10). Builds one deterministic report from the traceability
// inventory only. Each report is an explicit ordered list of controls,
// and every control maps to exactly one traceability item id; the report
// carries each control's item id/title/stage/status plus its mapped code
// and test evidence paths, counts by status, the verified percentage,
// the unverified controls as blockers and the declared manual gaps. A
// report is NOT READY while any control is unverified (partial, in
// progress, gated or not started) or any manual gap remains, and READY
// only when every control is verified and no manual gap is declared;
// registration stays closed either way. This is a living report derived
// from the inventory, not a final security audit, accessibility
// conformance report, performance report or CI validation evidence: it
// performs no penetration test, DAST, dependency audit, axe/browser run,
// screen-reader session or load test, claims no exact-head
// CI result, creates no tag, GitHub Release or deployment, embeds no
// timestamp and touches no network. Fail-closed: a malformed inventory,
// duplicate item ids, an unknown status, a malformed report definition
// or a control that references a missing traceability item exits
// non-zero and writes nothing.
// Usage: node scripts/release/generate-assurance-reports.mjs
//          [--traceability <path>]
//          [--report security|accessibility|performance|ci|all]
//          [--format json|markdown] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { STATUSES, normalizeItems } from './generate-feature-matrix.mjs';

/**
 * The four reports, as ordered controls mapping to traceability item ids
 * plus the manual gaps no inventory status can close. Every id here must
 * exist in the inventory; the generator refuses to build a report when
 * one does not, so a renamed or removed item can never silently drop a
 * control. Manual gaps are removed only when the manual evidence they
 * name actually exists.
 */
export const REPORTS = [
  {
    id: 'security',
    title: 'Security audit report',
    reportItem: '22.07',
    controls: [
      { name: 'OTP expiry and single use', itemId: '2.03' },
      { name: 'Rate limiting and abuse protection', itemId: '2.04' },
      { name: 'Session rotation', itemId: '2.07' },
      { name: 'Device and session management', itemId: '2.08' },
      { name: 'Unauthorized access protection', itemId: '2.11' },
      { name: 'Profile visibility and privacy', itemId: '3.15' },
      { name: 'Encrypted storage', itemId: '4.02' },
      { name: 'Admin authentication and MFA', itemId: '16.01' },
      { name: 'Admin and super-admin RBAC', itemId: '16.02' },
      { name: 'Audit logs', itemId: '16.16' },
      { name: 'Security and privacy tests', itemId: '19.07' },
      { name: 'Dependency and secret scanning', itemId: '19.16' },
      { name: 'Scheduled regression and security checks', itemId: '19.18' },
      { name: 'Authorization and privacy', itemId: '20.10' },
    ],
    manualGaps: [
      'No penetration test or DAST has been performed.',
      'No final security audit at a release candidate has been performed; ' +
        'manual security review remains open.',
      'The secret scan is a local pattern scan of the current tree, not a ' +
        'hosted scanner, and cannot see git history.',
      'No exact-head CI security run is claimed for this report.',
    ],
  },
  {
    id: 'accessibility',
    title: 'Accessibility report',
    reportItem: '22.08',
    controls: [
      { name: 'Keyboard-first search', itemId: '8.12' },
      { name: 'Localization', itemId: '12.10' },
      { name: 'Responsive dashboards', itemId: '17.04' },
      { name: 'Keyboard shortcuts', itemId: '17.08' },
      { name: 'Smooth motion and reduced motion', itemId: '17.11' },
      { name: 'Loading, error and empty states', itemId: '17.12' },
      { name: 'Mobile and tablet layouts', itemId: '17.16' },
      { name: 'WCAG 2.2 AA', itemId: '17.17' },
      { name: 'Screen-reader testing', itemId: '17.18' },
      { name: 'Accessibility testing', itemId: '19.09' },
      { name: 'Responsive and device checks', itemId: '19.10' },
      { name: 'Browser and device accessibility', itemId: '20.11' },
    ],
    manualGaps: [
      'No screen-reader session evidence exists (NVDA, JAWS, VoiceOver or TalkBack).',
      'Automated axe checks are not full WCAG 2.2 AA conformance; manual ' +
        'zoom and reflow acceptance remains open.',
      'No real-device accessibility acceptance has been recorded.',
      'No exact-candidate browser or accessibility run is claimed for this report.',
    ],
  },
  {
    id: 'performance',
    title: 'Performance report',
    reportItem: '22.09',
    controls: [
      { name: 'Performance/load testing', itemId: '19.15' },
      { name: 'SSE/concurrency tests', itemId: '19.11' },
      { name: 'SSE progress streaming', itemId: '8.06' },
      { name: 'Scheduled workflow processing', itemId: '12.11' },
      { name: 'Cross-browser compatibility', itemId: '17.20' },
      { name: 'Failure injection', itemId: '19.12' },
      { name: 'Error/failure journeys', itemId: '20.12' },
    ],
    manualGaps: [
      'No production-like load test has been performed against the deployed VM.',
      'No final performance report at a release candidate exists.',
      'Isolated performance and soak scripts are workflow_dispatch only and ' +
        'assert regression limits, not production load targets.',
      'No exact-head CI performance run is claimed for this report.',
    ],
  },
  {
    id: 'ci',
    title: 'CI validation evidence report',
    reportItem: '22.10',
    controls: [
      { name: 'GitHub Actions CI', itemId: '19.17' },
      { name: 'TypeScript, ESLint, Prettier', itemId: '19.01' },
      { name: 'Unit and domain tests', itemId: '19.02' },
      { name: 'API/integration tests', itemId: '19.03' },
      { name: 'Database/migration tests', itemId: '19.04' },
      { name: 'Redis/worker/outbox tests', itemId: '19.05' },
      { name: 'API contract tests', itemId: '19.06' },
      { name: 'Cross-browser E2E tests', itemId: '19.08' },
      { name: 'Scheduled regression and security checks', itemId: '19.18' },
      { name: 'Test artifact/report collection', itemId: '19.19' },
      { name: 'Test environment isolation/cleanup', itemId: '19.20' },
      { name: 'Failed-release blocking', itemId: '21.10' },
    ],
    manualGaps: [
      'No exact-candidate final CI evidence exists for a release.',
      'No release candidate has been cut; CI on a non-release-candidate head is not release evidence, and release-candidate owner acceptance is outstanding.',
      'Hosted scheduled-run execution evidence is pending.',
      'Workflow files were not edited by this generator, and no workflow change is claimed.',
    ],
  },
];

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

function buildReport(report, itemsById) {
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
  const countsByStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  for (const control of controls) countsByStatus[control.status] += 1;
  const totalControls = controls.length;
  const blockers = controls.filter((control) => control.status !== 'verified');
  const reasons = [];
  if (countsByStatus.gated > 0) reasons.push(`${countsByStatus.gated} gated control(s) remain`);
  if (blockers.length > 0)
    reasons.push(`only ${countsByStatus.verified}/${totalControls} controls verified`);
  if (report.manualGaps.length > 0)
    reasons.push(`${report.manualGaps.length} manual gap(s) remain`);
  reasons.sort();
  const ready = blockers.length === 0 && report.manualGaps.length === 0;
  return {
    id: report.id,
    title: report.title,
    reportItem: report.reportItem,
    status: ready ? 'READY' : 'NOT READY',
    ready,
    totalControls,
    verifiedPercent: Number(((countsByStatus.verified / totalControls) * 100).toFixed(1)),
    countsByStatus,
    controls,
    blockers,
    manualGaps: report.manualGaps,
    reasons,
  };
}

/**
 * Builds the deterministic assurance report. Same inventory, same
 * report: no wall-clock timestamp is embedded and report/control order
 * is the declared order. `report` selects security, accessibility,
 * performance, ci or all (default).
 */
export function buildAssuranceReports(traceability, report = 'all', reports = REPORTS) {
  const items = normalizeItems(traceability);
  const definitions = normalizeReports(reports);
  if (report !== 'all' && !definitions.some((definition) => definition.id === report))
    throw new Error(
      `--report must be ${definitions.map((definition) => definition.id).join(', ')} or all: ${report}`,
    );
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const selected = definitions.filter((definition) => report === 'all' || definition.id === report);
  const built = selected.map((definition) => buildReport(definition, itemsById));
  const ready = built.every((entry) => entry.ready);
  return {
    schemaVersion: 1,
    kind: 'assurance-reports',
    status: ready ? 'READY' : 'NOT READY',
    releaseReady: ready,
    registration: 'closed',
    reports: built,
    limits: [
      'Living report derived from the traceability inventory only; it is not a final ' +
        'security audit, accessibility conformance report, performance report or CI ' +
        'validation evidence and claims no penetration test, DAST, axe/browser run, ' +
        'screen-reader session, production-like load test or exact-head CI result.',
      'Recruiter and referral surfaces stay flagged off and are not covered by ' + 'these reports.',
      'Generating this report creates no tag, GitHub Release or deployment and touches no network.',
    ],
    conclusion: ready
      ? 'READY: every selected control is verified in the traceability inventory and ' +
        'no manual gap is declared. Registration stays closed until separately ' +
        'opened; this living report is not a final security audit, accessibility ' +
        'conformance report, performance report or CI validation evidence and ' +
        'creates no tag, GitHub Release or deployment.'
      : 'NOT READY: unverified or gated controls or manual gaps remain. Registration ' +
        'stays closed pending owner-approved legal text at public URLs, recruiter ' +
        'and referral surfaces stay flagged off, and this living report is not a ' +
        'final security audit, accessibility conformance report, performance report ' +
        'or CI validation evidence; generating it ' +
        'does not authorize a tag, release, or deployment.',
  };
}

function escapeCell(text) {
  return String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Renders the report as deterministic Markdown tables. */
export function renderAssuranceReportsMarkdown(report) {
  const lines = [
    '# CareerScope security, accessibility, performance and CI reports',
    '',
    `Status: **${report.status}** · Registration: ${report.registration}`,
  ];
  for (const entry of report.reports) {
    const counts = entry.countsByStatus;
    lines.push(
      '',
      `## ${escapeCell(entry.title)} (${entry.reportItem})`,
      '',
      `Status: **${entry.status}**`,
      '',
      `- Verified controls: ${counts.verified}/${entry.totalControls} (${entry.verifiedPercent}%)`,
      `- Partial: ${counts.partial} · In progress: ${counts['in-progress']}` +
        ` · Gated: ${counts.gated} · Not started: ${counts['not-started']}`,
    );
    if (entry.reasons.length > 0) {
      lines.push('', 'Why not ready:', '');
      for (const reason of entry.reasons) lines.push(`- ${reason}`);
    }
    lines.push(
      '',
      '| Control | Name | Item | Title | Stage | Status | Code evidence | Test evidence |',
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
    lines.push('', 'Blockers (unverified controls):', '');
    if (entry.blockers.length === 0) {
      lines.push('None.');
    } else {
      for (const control of entry.blockers)
        lines.push(
          `- Control ${control.control} ${escapeCell(control.name)} (${control.itemId}): ${control.status}`,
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
    const built = buildAssuranceReports(traceability, report);
    const text =
      format === 'markdown'
        ? renderAssuranceReportsMarkdown(built)
        : `${JSON.stringify(built, null, 2)}\n`;
    if (values.get('--out')) writeFileSync(values.get('--out'), text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

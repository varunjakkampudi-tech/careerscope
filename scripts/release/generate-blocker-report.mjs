// Blocker and gated-feature report generator (Stage 22, item 22.12).
// Builds one deterministic report from the traceability inventory and the
// active-blocker table in docs/BLOCKERS.md: counts by status, verified
// percentage, every gated and not-started item (id/title/stage), and every
// active blocker (id/blocker/affects/owner action). While gated or
// unverified items or active blockers remain, the report says NOT READY and
// that registration stays closed; READY requires none of the three.
// Generating a report creates no tag, GitHub Release or deployment and
// touches no network. Fail-closed: a malformed inventory, a missing or
// malformed active-blocker table, duplicate blocker ids or empty blocker
// cells exit non-zero and write nothing. An active-blocker table that is
// present but has no rows is reported as zero active blockers; a document
// with no such table at all is refused, so a truncated or wrong file can
// never read as "no blockers".
// Usage: node scripts/release/generate-blocker-report.mjs
//          [--traceability <path>] [--blockers <path>]
//          [--format json|markdown] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { STATUSES, normalizeItems } from './generate-feature-matrix.mjs';

const BLOCKER_ID = /^B-\d+$/;
const TABLE_HEADER = ['id', 'blocker', 'affects', 'owner action'];

// Splits one Markdown table row into trimmed cells, honouring \| escapes.
function splitRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null;
  return trimmed
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replaceAll('\\|', '|').trim());
}

function isSeparatorRow(cells) {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

/**
 * Parses the active-blocker table (header: ID | Blocker | Affects |
 * Owner action) from BLOCKERS.md content. Rows outside that table, such as
 * the resolved-blocker list, are ignored. Throws when the table is absent,
 * appears twice, or any row in it is malformed, duplicated or incomplete.
 */
export function parseActiveBlockers(markdown) {
  if (typeof markdown !== 'string' || !markdown.trim())
    throw new Error('blockers document is empty; refusing to report no blockers');
  const blockers = [];
  const seen = new Set();
  let inTable = false;
  let tableSeen = false;
  for (const line of markdown.split('\n')) {
    const cells = line.trim().startsWith('|') ? splitRow(line) : null;
    if (!inTable) {
      if (
        cells &&
        cells.length === TABLE_HEADER.length &&
        cells.every((cell, index) => cell.toLowerCase() === TABLE_HEADER[index])
      ) {
        if (tableSeen) throw new Error('blockers document has more than one active-blocker table');
        tableSeen = true;
        inTable = true;
      }
      continue;
    }
    if (!cells) {
      inTable = false;
      continue;
    }
    if (isSeparatorRow(cells)) continue;
    if (cells.length !== 4)
      throw new Error(
        `active-blocker row must have 4 cells (id/blocker/affects/owner action): ${line.trim()}`,
      );
    const [id, blocker, affects, ownerAction] = cells;
    if (!BLOCKER_ID.test(id)) throw new Error(`active-blocker row has a malformed id: ${id}`);
    if (seen.has(id)) throw new Error(`duplicate active blocker id: ${id}`);
    seen.add(id);
    if (!blocker || !affects || !ownerAction)
      throw new Error(`active blocker ${id}: blocker, affects and owner action are all required`);
    blockers.push({ id, blocker, affects, ownerAction });
  }
  if (!tableSeen)
    throw new Error(
      'blockers document has no active-blocker table; refusing to report no blockers',
    );
  return blockers.sort(
    (a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)) || (a.id < b.id ? -1 : 1),
  );
}

export function normalizeBlockers(blockers) {
  if (!Array.isArray(blockers)) throw new Error('active blockers must be an array');
  const seen = new Set();
  const normalized = blockers.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      throw new Error('every active blocker must be an object');
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!BLOCKER_ID.test(id)) throw new Error(`active blocker has a malformed id: ${entry.id}`);
    if (seen.has(id)) throw new Error(`duplicate active blocker id: ${id}`);
    seen.add(id);
    const fields = {};
    for (const field of ['blocker', 'affects', 'ownerAction']) {
      const value = typeof entry[field] === 'string' ? entry[field].trim() : '';
      if (!value) throw new Error(`active blocker ${id}: ${field} is required`);
      fields[field] = value;
    }
    return { id, ...fields };
  });
  return normalized.sort(
    (a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)) || (a.id < b.id ? -1 : 1),
  );
}

/**
 * Builds the deterministic blocker and gated-feature report. Same inputs,
 * same report: no wall-clock timestamp is embedded and every list is sorted.
 */
export function buildBlockerReport(traceability, activeBlockers) {
  const items = normalizeItems(traceability);
  const blockers = normalizeBlockers(activeBlockers);
  const countsByStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  for (const item of items) countsByStatus[item.status] += 1;
  const total = items.length;
  const unverified = total - countsByStatus.verified;
  const pick = (status) =>
    items
      .filter((item) => item.status === status)
      .map((item) => ({ id: item.id, title: item.title, stage: item.stage }));

  const reasons = [];
  if (countsByStatus.gated > 0)
    reasons.push(`${countsByStatus.gated} gated traceability item(s) remain`);
  if (unverified > 0)
    reasons.push(`only ${countsByStatus.verified}/${total} traceability items verified`);
  if (blockers.length > 0)
    reasons.push(
      `${blockers.length} active blocker(s) remain: ${blockers.map((entry) => entry.id).join(', ')}`,
    );
  reasons.sort();
  const ready = reasons.length === 0;

  return {
    schemaVersion: 1,
    kind: 'blocker-report',
    status: ready ? 'READY' : 'NOT READY',
    releaseReady: ready,
    registration: 'closed',
    total,
    verifiedPercent: Number(((countsByStatus.verified / total) * 100).toFixed(1)),
    countsByStatus,
    gatedItems: pick('gated'),
    notStartedItems: pick('not-started'),
    activeBlockers: blockers,
    reasons,
    conclusion: ready
      ? 'READY: every item is verified, no gated items remain and no active blockers are ' +
        'recorded. Registration stays closed until separately opened; this report creates ' +
        'no tag, GitHub Release or deployment.'
      : 'NOT READY: gated/unverified items or active blockers remain. Registration stays ' +
        'closed pending owner-approved legal text at public URLs, no discovery provider ' +
        'is activated by this report, and generating it does not authorize a tag, release, ' +
        'or deployment.',
  };
}

function escapeCell(text) {
  return String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Renders the report as deterministic Markdown tables. */
export function renderBlockerReportMarkdown(report) {
  const counts = report.countsByStatus;
  const lines = [
    '# CareerScope blocker and gated-feature report',
    '',
    `Status: **${report.status}** · Registration: ${report.registration}`,
    '',
    `- Verified: ${counts.verified}/${report.total} (${report.verifiedPercent}%)`,
    `- Partial: ${counts.partial} · In progress: ${counts['in-progress']}` +
      ` · Gated: ${counts.gated} · Not started: ${counts['not-started']}`,
    `- Active blockers: ${report.activeBlockers.length}`,
  ];
  if (report.reasons.length > 0) {
    lines.push('', '## Why not ready', '');
    for (const reason of report.reasons) lines.push(`- ${reason}`);
  }
  const itemSection = (heading, entries) => {
    lines.push('', `## ${heading}`, '');
    if (entries.length === 0) {
      lines.push('None.');
      return;
    }
    lines.push('| ID | Title | Stage |', '| --- | --- | --- |');
    for (const entry of entries)
      lines.push(`| ${entry.id} | ${escapeCell(entry.title)} | ${entry.stage} |`);
  };
  itemSection('Gated items', report.gatedItems);
  itemSection('Not-started items', report.notStartedItems);
  lines.push('', '## Active blockers', '');
  if (report.activeBlockers.length === 0) {
    lines.push('None.');
  } else {
    lines.push('| ID | Blocker | Affects | Owner action |', '| --- | --- | --- | --- |');
    for (const entry of report.activeBlockers) {
      lines.push(
        `| ${entry.id} | ${escapeCell(entry.blocker)} | ${escapeCell(entry.affects)}` +
          ` | ${escapeCell(entry.ownerAction)} |`,
      );
    }
  }
  lines.push('', report.conclusion, '');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    const known = new Set(['--traceability', '--blockers', '--format', '--out']);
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
    let blockersMarkdown;
    try {
      blockersMarkdown = readFileSync(
        value('--blockers') ?? join(process.cwd(), 'docs/BLOCKERS.md'),
        'utf8',
      );
    } catch (error) {
      throw new Error(`blockers document unreadable: ${error.message}`);
    }
    const report = buildBlockerReport(traceability, parseActiveBlockers(blockersMarkdown));
    const text =
      format === 'markdown'
        ? renderBlockerReportMarkdown(report)
        : `${JSON.stringify(report, null, 2)}\n`;
    if (value('--out')) writeFileSync(value('--out'), text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

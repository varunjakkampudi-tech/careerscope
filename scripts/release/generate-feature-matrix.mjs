// Feature-matrix report generator (Stage 22, items 22.01-22.03).
// Builds one deterministic report from the traceability inventory only:
// counts by status and by stage, every item's id/title/status, its
// requirements-to-code evidence paths and requirements-to-test evidence
// paths, and mapping completeness (items with and without each kind of
// evidence). While gated or unverified items remain, or the evidence
// mapping is incomplete, the report says NOT READY and that registration
// stays closed. Generating a report creates no tag, GitHub Release or
// deployment and touches no network. Fail-closed: a malformed inventory,
// no items, duplicate ids or an unknown status exits non-zero and writes
// nothing.
// Usage: node scripts/release/generate-feature-matrix.mjs
//          [--traceability <path>] [--format json|markdown] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const STATUSES = ['verified', 'partial', 'in-progress', 'gated', 'not-started'];

function normalizePaths(value, itemId, field) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`item ${itemId}: ${field} must be an array of paths`);
  const paths = value.map((path) => {
    if (typeof path !== 'string' || !path.trim())
      throw new Error(`item ${itemId}: ${field} must contain non-empty path strings`);
    return path.trim();
  });
  return [...new Set(paths)].sort();
}

function compareIds(a, b) {
  const left = a.split('.').map((part) => Number(part));
  const right = b.split('.').map((part) => Number(part));
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function emptyCounts() {
  return Object.fromEntries(STATUSES.map((status) => [status, 0]));
}

/**
 * Validates the traceability inventory and returns its items in a stable
 * order (stage, then numeric id) with sorted, de-duplicated evidence paths.
 * Throws on any malformed item so a report is never built from bad input.
 */
export function normalizeItems(traceability) {
  if (!traceability || typeof traceability !== 'object' || Array.isArray(traceability))
    throw new Error('traceability inventory must be an object with an items array');
  const { items } = traceability;
  if (!Array.isArray(items) || items.length === 0)
    throw new Error('traceability inventory has no items; refusing an empty feature matrix');
  const seen = new Set();
  const stageTitles = new Map();
  const normalized = items.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw new Error('every traceability item must be an object');
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!/^\d+\.\d+$/.test(id)) throw new Error(`traceability item has a malformed id: ${item.id}`);
    if (seen.has(id)) throw new Error(`duplicate traceability item id: ${id}`);
    seen.add(id);
    if (!Number.isInteger(item.stage) || item.stage <= 0)
      throw new Error(`item ${id}: stage must be a positive integer`);
    if (Number(id.split('.')[0]) !== item.stage)
      throw new Error(`item ${id}: stage ${item.stage} does not match the id prefix`);
    const stageTitle = typeof item.stageTitle === 'string' ? item.stageTitle.trim() : '';
    if (!stageTitle) throw new Error(`item ${id}: stageTitle is required`);
    if (stageTitles.has(item.stage) && stageTitles.get(item.stage) !== stageTitle)
      throw new Error(`stage ${item.stage} has conflicting titles`);
    stageTitles.set(item.stage, stageTitle);
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) throw new Error(`item ${id}: title is required`);
    if (!STATUSES.includes(item.currentStatus))
      throw new Error(`item ${id}: unknown status: ${item.currentStatus}`);
    return {
      id,
      stage: item.stage,
      stageTitle,
      title,
      status: item.currentStatus,
      codeEvidence: normalizePaths(item.evidence, id, 'evidence'),
      testEvidence: normalizePaths(item.tests, id, 'tests'),
    };
  });
  return normalized.sort((a, b) => a.stage - b.stage || compareIds(a.id, b.id));
}

/**
 * Builds the deterministic feature-matrix report. Same inventory, same
 * report: no wall-clock timestamp is embedded and every list is sorted.
 */
export function buildFeatureMatrix(traceability) {
  const items = normalizeItems(traceability);
  const countsByStatus = emptyCounts();
  for (const item of items) countsByStatus[item.status] += 1;
  const total = items.length;
  const unverified = total - countsByStatus.verified;

  const stages = [];
  for (const item of items) {
    let stage = stages.find((entry) => entry.stage === item.stage);
    if (!stage) {
      stage = {
        stage: item.stage,
        stageTitle: item.stageTitle,
        total: 0,
        countsByStatus: emptyCounts(),
      };
      stages.push(stage);
    }
    stage.total += 1;
    stage.countsByStatus[item.status] += 1;
  }

  const ids = (predicate) => items.filter(predicate).map((item) => item.id);
  const withoutCodeEvidence = ids((item) => item.codeEvidence.length === 0);
  const withoutTestEvidence = ids((item) => item.testEvidence.length === 0);
  const mapping = {
    withCodeEvidence: total - withoutCodeEvidence.length,
    withoutCodeEvidence,
    withTestEvidence: total - withoutTestEvidence.length,
    withoutTestEvidence,
    withBoth: ids((item) => item.codeEvidence.length > 0 && item.testEvidence.length > 0).length,
    withNeither: ids((item) => item.codeEvidence.length === 0 && item.testEvidence.length === 0),
    complete: withoutCodeEvidence.length === 0 && withoutTestEvidence.length === 0,
  };

  const blockers = [];
  if (countsByStatus.gated > 0)
    blockers.push(`${countsByStatus.gated} gated traceability item(s) remain`);
  if (unverified > 0)
    blockers.push(`only ${countsByStatus.verified}/${total} traceability items verified`);
  if (withoutCodeEvidence.length > 0)
    blockers.push(`${withoutCodeEvidence.length} item(s) have no code evidence path`);
  if (withoutTestEvidence.length > 0)
    blockers.push(`${withoutTestEvidence.length} item(s) have no test evidence path`);
  blockers.sort();
  const ready = blockers.length === 0;

  return {
    schemaVersion: 1,
    kind: 'feature-matrix',
    status: ready ? 'READY' : 'NOT READY',
    releaseReady: ready,
    registration: 'closed',
    total,
    verifiedPercent: Number(((countsByStatus.verified / total) * 100).toFixed(1)),
    countsByStatus,
    countsByStage: stages,
    mapping,
    blockers,
    items,
    conclusion: ready
      ? 'READY: every item is verified with code and test evidence mapped. Registration ' +
        'stays closed until separately opened; this report creates no tag, GitHub Release ' +
        'or deployment.'
      : 'NOT READY: gated/unverified items or incomplete evidence mapping remain. ' +
        'Registration stays closed pending owner-approved legal text at public URLs, no ' +
        'discovery provider is activated by this report, and generating it does not ' +
        'authorize a tag, release, or deployment.',
  };
}

function escapeCell(text) {
  return String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Renders the matrix as deterministic Markdown tables. */
export function renderFeatureMatrixMarkdown(matrix) {
  const lines = [
    '# CareerScope feature matrix',
    '',
    `Status: **${matrix.status}** · Registration: ${matrix.registration}`,
    '',
    `- Verified: ${matrix.countsByStatus.verified}/${matrix.total} (${matrix.verifiedPercent}%)`,
    `- Partial: ${matrix.countsByStatus.partial} · In progress: ${matrix.countsByStatus['in-progress']}` +
      ` · Gated: ${matrix.countsByStatus.gated} · Not started: ${matrix.countsByStatus['not-started']}`,
    `- Code evidence mapped: ${matrix.mapping.withCodeEvidence}/${matrix.total}` +
      ` · Test evidence mapped: ${matrix.mapping.withTestEvidence}/${matrix.total}` +
      ` · Both: ${matrix.mapping.withBoth}/${matrix.total}`,
  ];
  if (matrix.blockers.length > 0) {
    lines.push('', '## Blockers', '');
    for (const blocker of matrix.blockers) lines.push(`- ${blocker}`);
  }
  lines.push(
    '',
    '## Counts by stage',
    '',
    '| Stage | Title | Total | Verified | Partial | In progress | Gated | Not started |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const stage of matrix.countsByStage) {
    const counts = stage.countsByStatus;
    lines.push(
      `| ${stage.stage} | ${escapeCell(stage.stageTitle)} | ${stage.total} | ${counts.verified}` +
        ` | ${counts.partial} | ${counts['in-progress']} | ${counts.gated} | ${counts['not-started']} |`,
    );
  }
  lines.push(
    '',
    '## Items',
    '',
    '| ID | Title | Status | Code evidence | Test evidence |',
    '| --- | --- | --- | --- | --- |',
  );
  for (const item of matrix.items) {
    const paths = (list) => (list.length ? list.map(escapeCell).join('<br>') : 'none');
    lines.push(
      `| ${item.id} | ${escapeCell(item.title)} | ${item.status}` +
        ` | ${paths(item.codeEvidence)} | ${paths(item.testEvidence)} |`,
    );
  }
  lines.push('', matrix.conclusion, '');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    const known = new Set(['--traceability', '--format', '--out']);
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
    const matrix = buildFeatureMatrix(traceability);
    const text =
      format === 'markdown'
        ? renderFeatureMatrixMarkdown(matrix)
        : `${JSON.stringify(matrix, null, 2)}\n`;
    if (value('--out')) writeFileSync(value('--out'), text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}

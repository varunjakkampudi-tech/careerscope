/**
 * Pure reporting helpers for scripts/tests/visual-regression.ts.
 *
 * The visual suite used to print one PASS line per screen and stop at
 * the first regression, so a run never answered "how far off is every
 * route, at every width?" — the question a design-implementation pass
 * (Stitch v2 "Fresh Path") has to answer per route and viewport. This
 * module owns the arithmetic and the report shape only: threshold
 * parsing, diff percentages, mask validation and the JSON/Markdown
 * summary. Capture and pixel comparison stay in visual-regression.ts,
 * so the existing 1,020-baseline suite and the Stitch regime share one
 * harness instead of drifting into two.
 *
 * Defaults are the historical gate, unchanged: a pixel counts as
 * changed when any channel differs by more than 8, and a screen fails
 * when more than 0.05% of its pixels changed. Environment overrides
 * exist so a run can tighten (or, explicitly and visibly in the
 * report, loosen) the gate; the effective values are always recorded
 * in the report, never silently applied.
 */

export interface VisualThresholds {
  /** Per-channel tolerance (0-255) before a pixel counts as changed. */
  channelTolerance: number;
  /** Share of changed pixels (0-1) allowed before a screen fails. */
  maxChangedRatio: number;
  /** Same limit as a percentage, for display. */
  maxDiffPercent: number;
}

export const defaultChannelTolerance = 8;
export const defaultMaxChangedRatio = 0.0005;

function parseBoundedNumber(
  raw: string | undefined,
  name: string,
  min: number,
  max: number,
): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name}=${raw} is invalid; expected a number between ${min} and ${max}`);
  }
  return value;
}

/**
 * Resolve the self-regression gate from the environment.
 * VISUAL_MAX_DIFF_PCT (percent) wins over VISUAL_MAX_CHANGED_RATIO
 * (0-1 share) when both are set; VISUAL_CHANNEL_TOLERANCE overrides
 * the per-channel tolerance. Unset means the historical defaults.
 */
export function parseVisualThresholds(env: Record<string, string | undefined>): VisualThresholds {
  const channelTolerance =
    parseBoundedNumber(env.VISUAL_CHANNEL_TOLERANCE, 'VISUAL_CHANNEL_TOLERANCE', 0, 255) ??
    defaultChannelTolerance;
  const percent = parseBoundedNumber(env.VISUAL_MAX_DIFF_PCT, 'VISUAL_MAX_DIFF_PCT', 0, 100);
  const ratio = parseBoundedNumber(env.VISUAL_MAX_CHANGED_RATIO, 'VISUAL_MAX_CHANGED_RATIO', 0, 1);
  const maxChangedRatio = percent !== undefined ? percent / 100 : (ratio ?? defaultMaxChangedRatio);
  return { channelTolerance, maxChangedRatio, maxDiffPercent: maxChangedRatio * 100 };
}

/**
 * Resolve the optional design-reference gate. Unset means
 * report-only: the diff percentage is measured and published, but no
 * pass is claimed and the run does not fail on it. Setting
 * VISUAL_DESIGN_MAX_DIFF_PCT turns the design comparison into a real
 * gate at that percentage.
 */
export function parseDesignMaxDiffPercent(
  env: Record<string, string | undefined>,
): number | undefined {
  return parseBoundedNumber(env.VISUAL_DESIGN_MAX_DIFF_PCT, 'VISUAL_DESIGN_MAX_DIFF_PCT', 0, 100);
}

/** Diff percentage rounded for reports; null when nothing was compared. */
export function diffPercent(changed: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((changed / total) * 100 * 1000) / 1000;
}

/**
 * A masked rectangle in capture pixels, top-left anchored. Masks exist
 * only for content that can never match by construction — dummy data
 * in a design screenshot, a broken image inside the design export —
 * and every mask must carry its reason so the exclusion is auditable.
 * The masked share is reported beside every diff, so masking can
 * never quietly hide a screen.
 */
export interface VisualMask {
  x: number;
  y: number;
  width: number;
  height: number;
  reason: string;
}

/** Upper bound on masked area; a reference needing more is not a reference. */
export const maxMaskedRatio = 0.4;

export function validateMasks(
  masks: readonly VisualMask[],
  frame: { width: number; height: number },
  label: string,
): number {
  let masked = 0;
  for (const mask of masks) {
    if (!mask.reason.trim()) throw new Error(`${label}: mask without a reason`);
    if (
      mask.x < 0 ||
      mask.y < 0 ||
      mask.width <= 0 ||
      mask.height <= 0 ||
      mask.x + mask.width > frame.width ||
      mask.y + mask.height > frame.height
    ) {
      throw new Error(
        `${label}: mask ${mask.x},${mask.y} ${mask.width}x${mask.height} leaves the ` +
          `${frame.width}x${frame.height} frame (${mask.reason})`,
      );
    }
    masked += mask.width * mask.height;
  }
  const ratio = frame.width * frame.height === 0 ? 0 : masked / (frame.width * frame.height);
  if (ratio > maxMaskedRatio) {
    throw new Error(
      `${label}: masks cover ${(ratio * 100).toFixed(1)}% of the frame, over the ` +
        `${maxMaskedRatio * 100}% limit; fix the reference instead of masking it away`,
    );
  }
  return ratio;
}

export type VisualStatus =
  | 'pass'
  | 'fail'
  | 'reported'
  | 'missing-baseline'
  | 'missing-reference'
  | 'size-mismatch'
  | 'error'
  | 'written';

export interface VisualDesignResult {
  reference: string;
  status: VisualStatus;
  diffPercent: number | null;
  changedPixels: number | null;
  comparedPixels: number | null;
  maskedPercent: number | null;
  /** Capture height minus scaled reference height, in capture pixels. */
  heightDeltaPx: number | null;
  masks: readonly VisualMask[];
  note: string;
}

export interface VisualScreenResult {
  name: string;
  route: string;
  viewport: string;
  width: number;
  height: number;
  state: string;
  status: VisualStatus;
  diffPercent: number | null;
  changedPixels: number | null;
  totalPixels: number | null;
  baseline: string;
  design?: VisualDesignResult;
  error?: string;
}

export interface VisualReport {
  generatedAt: string;
  regime: string;
  baseUrl: string;
  thresholds: VisualThresholds & { designMaxDiffPercent: number | null };
  summary: {
    screens: number;
    pass: number;
    fail: number;
    reported: number;
    missingBaseline: number;
    missingReference: number;
    sizeMismatch: number;
    error: number;
    written: number;
    designCompared: number;
    designFail: number;
  };
  results: VisualScreenResult[];
}

export function buildVisualReport(input: {
  generatedAt: string;
  regime: string;
  baseUrl: string;
  thresholds: VisualThresholds;
  designMaxDiffPercent: number | undefined;
  results: VisualScreenResult[];
}): VisualReport {
  const count = (status: VisualStatus) =>
    input.results.filter((result) => result.status === status).length;
  const design = input.results.flatMap((result) => (result.design ? [result.design] : []));
  return {
    generatedAt: input.generatedAt,
    regime: input.regime,
    baseUrl: input.baseUrl,
    thresholds: {
      ...input.thresholds,
      designMaxDiffPercent: input.designMaxDiffPercent ?? null,
    },
    summary: {
      screens: input.results.length,
      pass: count('pass'),
      fail: count('fail'),
      reported: count('reported'),
      missingBaseline: count('missing-baseline'),
      missingReference: count('missing-reference'),
      sizeMismatch: count('size-mismatch'),
      error: count('error'),
      written: count('written'),
      designCompared: design.filter((entry) => entry.diffPercent !== null).length,
      designFail: design.filter((entry) => entry.status === 'fail').length,
    },
    results: input.results,
  };
}

/**
 * Whether the run must exit non-zero. A self-regression diff over the
 * threshold, a size change, a capture error and a gated design diff
 * always fail. Missing baselines fail only when the caller requires
 * them (VISUAL_REQUIRE_BASELINES=1), so a matrix can be captured and
 * reported before its baselines are approved without claiming a pass.
 */
export function visualReportFailed(report: VisualReport, requireBaselines: boolean): boolean {
  const { summary } = report;
  if (summary.fail > 0 || summary.sizeMismatch > 0 || summary.error > 0) return true;
  if (summary.designFail > 0) return true;
  if (requireBaselines && summary.missingBaseline > 0) return true;
  return false;
}

function formatPercent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(3)}%`;
}

/** Human/CI summary: one row per screen, diff % per route and viewport. */
export function visualReportMarkdown(report: VisualReport): string {
  const { summary, thresholds } = report;
  const lines = [
    `# Visual regression (${report.regime})`,
    '',
    `Base: ${report.baseUrl} · generated ${report.generatedAt}`,
    `Self-regression gate: diff ≤ ${thresholds.maxDiffPercent}% ` +
      `(channel tolerance ${thresholds.channelTolerance}). ` +
      (thresholds.designMaxDiffPercent === null
        ? 'Design-reference diff: report-only (set VISUAL_DESIGN_MAX_DIFF_PCT to gate it).'
        : `Design-reference gate: diff ≤ ${thresholds.designMaxDiffPercent}%.`),
    '',
    `Screens: ${summary.screens} · pass ${summary.pass} · fail ${summary.fail} · ` +
      `reported ${summary.reported} · missing baseline ${summary.missingBaseline} · ` +
      `size mismatch ${summary.sizeMismatch} · error ${summary.error} · written ${summary.written} · ` +
      `design compared ${summary.designCompared} (fail ${summary.designFail})`,
    '',
    '| Screen | Route | Viewport | State | Self diff | Status | Design diff | Masked |',
    '| --- | --- | --- | --- | ---: | --- | ---: | ---: |',
  ];
  for (const result of report.results) {
    lines.push(
      `| ${result.name} | ${result.route} | ${result.viewport} ${result.width}x${result.height} | ` +
        `${result.state} | ${formatPercent(result.diffPercent)} | ${result.status} | ` +
        `${result.design ? formatPercent(result.design.diffPercent) : '—'} | ` +
        `${result.design ? formatPercent(result.design.maskedPercent) : '—'} |`,
    );
    if (result.error) lines.push(`| ↳ error | ${result.error.replaceAll('|', '/')} | | | | | | |`);
    if (result.design && result.design.status === 'missing-reference') {
      lines.push(`| ↳ design | ${result.design.note.replaceAll('|', '/')} | | | | | | |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

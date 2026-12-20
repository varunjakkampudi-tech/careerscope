import type { SearchSourceOutcome } from './api-schemas';

export interface SourceHealthRun {
  createdAt: string;
  sourceOutcomes?: SearchSourceOutcome[] | null;
}

export interface SourceHealthSummary {
  source: SearchSourceOutcome['source'];
  observations: number;
  completed: number;
  empty: number;
  failed: number;
  permissionPending: number;
  suspended: number;
  accepted: number;
  latestStatus: SearchSourceOutcome['status'];
  latestErrorCode: SearchSourceOutcome['errorCode'];
  latestRunAt: string;
  latestDurationMs: number | null;
}

/** Summarize only owner-visible source outcomes, ordered newest source observation first. */
export function summarizeRecentSourceHealth(
  runs: readonly SourceHealthRun[],
): SourceHealthSummary[] {
  const summaries = new Map<SearchSourceOutcome['source'], SourceHealthSummary>();

  for (const run of runs) {
    for (const outcome of run.sourceOutcomes ?? []) {
      let summary = summaries.get(outcome.source);
      if (!summary) {
        summary = {
          source: outcome.source,
          observations: 0,
          completed: 0,
          empty: 0,
          failed: 0,
          permissionPending: 0,
          suspended: 0,
          accepted: 0,
          latestStatus: outcome.status,
          latestErrorCode: outcome.errorCode,
          latestRunAt: run.createdAt,
          latestDurationMs: outcome.durationMs ?? null,
        };
        summaries.set(outcome.source, summary);
      }

      summary.observations += 1;
      summary.accepted += outcome.accepted;
      if (outcome.status === 'completed') summary.completed += 1;
      else if (outcome.status === 'empty') summary.empty += 1;
      else {
        summary.failed += 1;
        if (outcome.errorCode === 'source_permission_pending') summary.permissionPending += 1;
        if (outcome.errorCode === 'source_suspended') summary.suspended += 1;
      }
    }
  }

  return [...summaries.values()].sort(
    (left, right) =>
      right.latestRunAt.localeCompare(left.latestRunAt) || left.source.localeCompare(right.source),
  );
}

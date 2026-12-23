/**
 * System-level source-health policy (5.15): automated suspension of a job
 * source after repeated real collection failures, derived from the recorded
 * per-source outcomes across every owner. No separate suspension table is
 * needed - the outcome history is the state, so a suspension can never drift
 * from what actually happened, and it lifts by itself once the cooldown has
 * elapsed and a probe run is allowed through.
 *
 * Only failures where the provider actually ran count toward the streak
 * (`source_failed`, `source_timeout`, `invalid_response`). Permission-pending
 * and already-suspended outcomes are not provider runs: they neither extend
 * nor break the streak, so recording a suspended outcome can never keep a
 * source suspended forever. A `completed` or `empty` outcome breaks it.
 */

/** Consecutive real failures that suspend a source. */
export const SOURCE_FAILURE_SUSPENSION_THRESHOLD = 5;

/** How long a suspended source is skipped before one probe run may retry it. */
export const SOURCE_SUSPENSION_COOLDOWN_MS = 6 * 60 * 60 * 1000;

const REAL_FAILURE_CODES = new Set(['source_failed', 'source_timeout', 'invalid_response']);
const NON_RUN_CODES = new Set(['source_permission_pending', 'source_suspended']);

/** One recorded per-source outcome, as read back from search-run history. */
export interface RecentSourceOutcome {
  status: string;
  errorCode: string | null;
  createdAt: Date | string;
}

export interface SourceSuspensionDecision {
  /** True when the source must be skipped for this run. */
  suspended: boolean;
  /** Real failures in the current unbroken streak (newest first). */
  consecutiveFailures: number;
  /** When the newest real failure in the streak was recorded, if any. */
  latestFailureAt: Date | null;
  /** Earliest time a probe run may retry the source, when the threshold is met. */
  retryAt: Date | null;
}

/**
 * Decide whether a source is suspended, from its recent outcomes newest
 * first. Suspension needs a full threshold streak whose newest failure is
 * still inside the cooldown; after that the next run is a probe - if it
 * fails, its fresh timestamp re-suspends the source for another cooldown,
 * and if it succeeds or returns empty the streak is broken. A streak whose
 * newest failure has an unreadable timestamp stays suspended: without proof
 * the cooldown elapsed, the source is not retried.
 */
export function evaluateSourceSuspension(
  recent: readonly RecentSourceOutcome[],
  now: Date = new Date(),
): SourceSuspensionDecision {
  let consecutiveFailures = 0;
  let latestFailureAt: Date | null = null;
  let latestFailureUnreadable = false;

  for (const outcome of recent) {
    if (outcome.errorCode !== null && NON_RUN_CODES.has(outcome.errorCode)) continue;
    if (
      outcome.status === 'failed' &&
      outcome.errorCode !== null &&
      REAL_FAILURE_CODES.has(outcome.errorCode)
    ) {
      consecutiveFailures += 1;
      if (consecutiveFailures === 1) {
        const parsed =
          outcome.createdAt instanceof Date ? outcome.createdAt : new Date(outcome.createdAt);
        if (Number.isNaN(parsed.getTime())) latestFailureUnreadable = true;
        else latestFailureAt = parsed;
      }
      continue;
    }
    break;
  }

  const thresholdMet = consecutiveFailures >= SOURCE_FAILURE_SUSPENSION_THRESHOLD;
  const retryAt =
    thresholdMet && latestFailureAt
      ? new Date(latestFailureAt.getTime() + SOURCE_SUSPENSION_COOLDOWN_MS)
      : null;
  // An unreadable clock is not proof the cooldown elapsed either: with
  // NaN, `now < retryAt` is false and the source would probe early.
  const suspended =
    thresholdMet &&
    (latestFailureUnreadable ||
      Number.isNaN(now.getTime()) ||
      (retryAt !== null && now.getTime() < retryAt.getTime()));

  return { suspended, consecutiveFailures, latestFailureAt, retryAt };
}

/**
 * Deterministic application follow-up queue (9.10/9.13).
 *
 * Competitor trackers (Teal, Huntr) turn a stalled pipeline into a dated
 * task list; CareerScope previously reported only a stalled *count* plus
 * generic reminders, so the candidate still had to work out which
 * application needed what, and by when. This planner closes that gap from
 * the candidate's own recorded lead state only: status, when that status
 * last changed, whether an employer acknowledgement was recorded, and —
 * when the caller supplies them — the next scheduled interview and the
 * candidate's own feedback follow-up date, both of which outrank the
 * generic status threshold.
 *
 * It never sends anything, never applies, and never claims an employer did
 * or did not respond — an unrecorded acknowledgement stays unknown, which
 * is why that case asks the candidate to check rather than to chase. Every
 * item is a suggestion the candidate can ignore; acting on it is manual.
 */

export type ApplicationFollowUpAction =
  | 'decide_or_apply'
  | 'check_application_status'
  | 'follow_up_with_employer'
  | 'follow_up_after_interview'
  | 'review_offer';

export type ApplicationFollowUpPriority = 'high' | 'medium' | 'low';

export interface ApplicationFollowUpRow {
  id?: string | null;
  title?: string | null;
  company?: string | null;
  status: string;
  statusChangedAt: Date | string | null;
  acknowledged: boolean;
  /**
   * Earliest future scheduled interview for the lead, when known. An
   * applied/interviewing lead with an interview still ahead is not
   * chased for a follow-up before it happens.
   */
  nextInterviewAt?: Date | string | null;
  /**
   * Candidate-recorded date to follow up on interview feedback
   * (`interview_rounds.feedback_follow_up_at`), when known. For
   * applied/interviewing leads it replaces the generic threshold: the
   * follow-up is due on that date, earlier or later than the threshold.
   */
  feedbackFollowUpAt?: Date | string | null;
}

export interface ApplicationFollowUpItem {
  leadId: string | null;
  title: string | null;
  company: string | null;
  status: string;
  action: ApplicationFollowUpAction;
  /**
   * When this follow-up became due: status change + the status
   * threshold, or the candidate's feedback follow-up date when one
   * governs the lead.
   */
  dueAt: string;
  daysInStatus: number;
  daysOverdue: number;
  priority: ApplicationFollowUpPriority;
}

/**
 * Days in a status before a follow-up is due. Saved/applied/interviewing
 * match the existing reminder and analytics thresholds (7/14 days) so the
 * queue, the reminders and the stalled count can never disagree. Offers
 * are time-sensitive, so they surface after 3 days.
 */
export const applicationFollowUpThresholdDays = {
  saved: 7,
  applied: 14,
  interviewing: 14,
  offer: 3,
} as const;

/** Most items returned at once, matching the per-owner reminder cap. */
export const applicationFollowUpLimit = 20;

const DAY_MS = 86_400_000;

function actionFor(row: ApplicationFollowUpRow): ApplicationFollowUpAction | null {
  switch (row.status) {
    case 'saved':
      return 'decide_or_apply';
    case 'applied':
      // No recorded acknowledgement is not evidence of no response.
      return row.acknowledged ? 'follow_up_with_employer' : 'check_application_status';
    case 'interviewing':
      return 'follow_up_after_interview';
    case 'offer':
      return 'review_offer';
    default:
      // rejected / withdrawn / archived / unknown: finished or unrecognised,
      // never nagged about.
      return null;
  }
}

function priorityFor(status: string, daysOverdue: number): ApplicationFollowUpPriority {
  if (status === 'offer' || daysOverdue >= 14) return 'high';
  if (daysOverdue >= 3) return 'medium';
  return 'low';
}

const priorityRank: Record<ApplicationFollowUpPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

/** Optional planner dates: an absent or invalid value is simply not known. */
function optionalTime(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

/**
 * Pure follow-up plan over the owner's own leads. Rows with a missing,
 * invalid or future `statusChangedAt` cannot be dated honestly, so they
 * are excluded and counted in `excludedUndated` rather than guessed at.
 * `totalDue` always reports every due item even when `items` is capped,
 * so the cap never hides work.
 *
 * A future scheduled interview suppresses the follow-up for an
 * applied/interviewing lead until it has happened — the interview is
 * the next step, not a chase — and a candidate-recorded feedback
 * follow-up date replaces the generic threshold for those statuses, so
 * the item surfaces on the date the candidate chose. A feedback date
 * from before the current status began is stale (the lead has moved on
 * since) and does not govern. Offers keep their short threshold either
 * way: a decision deadline is not deferred by an interview or a
 * feedback date.
 */
export function planApplicationFollowUps(
  rows: readonly ApplicationFollowUpRow[],
  now: number = Date.now(),
  limit: number = applicationFollowUpLimit,
) {
  // A non-finite clock would date every item NaN days overdue and still
  // report it due; refuse instead of fabricating a queue.
  if (!Number.isFinite(now)) throw new RangeError('Follow-up planning needs a valid time');
  const cap = Number.isFinite(limit)
    ? Math.min(Math.max(Math.floor(limit), 1), applicationFollowUpLimit)
    : applicationFollowUpLimit;
  const items: ApplicationFollowUpItem[] = [];
  let excludedUndated = 0;
  for (const row of rows) {
    const action = actionFor(row);
    if (action === null) continue;
    const changedAt = row.statusChangedAt ? new Date(row.statusChangedAt).getTime() : Number.NaN;
    if (!Number.isFinite(changedAt) || changedAt > now) {
      excludedUndated += 1;
      continue;
    }
    const thresholdDays =
      applicationFollowUpThresholdDays[row.status as keyof typeof applicationFollowUpThresholdDays];
    let dueAt = changedAt + thresholdDays * DAY_MS;
    if (row.status === 'applied' || row.status === 'interviewing') {
      const nextInterviewAt = optionalTime(row.nextInterviewAt);
      if (nextInterviewAt !== null && nextInterviewAt > now) continue;
      const feedbackFollowUpAt = optionalTime(row.feedbackFollowUpAt);
      if (feedbackFollowUpAt !== null && feedbackFollowUpAt >= changedAt)
        dueAt = feedbackFollowUpAt;
    }
    if (now < dueAt) continue;
    const daysOverdue = Math.floor((now - dueAt) / DAY_MS);
    items.push({
      leadId: row.id ?? null,
      title: row.title ?? null,
      company: row.company ?? null,
      status: row.status,
      action,
      dueAt: new Date(dueAt).toISOString(),
      daysInStatus: Math.floor((now - changedAt) / DAY_MS),
      daysOverdue,
      priority: priorityFor(row.status, daysOverdue),
    });
  }
  // Offers first (a decision deadline beats a long-stalled saved lead),
  // then priority, then longest overdue; ids break ties deterministically.
  items.sort(
    (a, b) =>
      Number(b.status === 'offer') - Number(a.status === 'offer') ||
      priorityRank[a.priority] - priorityRank[b.priority] ||
      b.daysOverdue - a.daysOverdue ||
      a.dueAt.localeCompare(b.dueAt) ||
      (a.leadId ?? '').localeCompare(b.leadId ?? ''),
  );
  const byAction = {} as Record<ApplicationFollowUpAction, number>;
  for (const item of items) byAction[item.action] = (byAction[item.action] ?? 0) + 1;
  return {
    items: items.slice(0, cap),
    totalDue: items.length,
    truncated: Math.max(0, items.length - cap),
    excludedUndated,
    byAction,
    thresholdsDays: { ...applicationFollowUpThresholdDays },
  };
}

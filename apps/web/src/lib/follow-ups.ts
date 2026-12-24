/**
 * Follow-up queue presentation helpers (9.10).
 *
 * The queue itself is planned by the API from the candidate's own recorded
 * lead state (`followUps` in pipeline analytics): dated, prioritised next
 * actions, never a message sent or an application made. This module only
 * shapes that payload for display — priority filtering and counts — so the
 * component stays a renderer and the rules stay unit-testable. Unknown
 * actions/priorities from a newer API are kept visible with a generic label
 * rather than silently dropped.
 */

export type FollowUpPriority = 'high' | 'medium' | 'low';
export type FollowUpFilter = 'all' | FollowUpPriority;

export interface FollowUpItem {
  leadId: string | null;
  title: string | null;
  company: string | null;
  status: string;
  action: string;
  dueAt: string;
  daysInStatus: number;
  daysOverdue: number;
  priority: string;
}

export const followUpPriorities: readonly FollowUpPriority[] = ['high', 'medium', 'low'];

/** Items shown for a priority filter; `all` preserves the API order. */
export function filterFollowUps(
  items: readonly FollowUpItem[],
  filter: FollowUpFilter,
): FollowUpItem[] {
  if (filter === 'all') return [...items];
  return items.filter((item) => item.priority === filter);
}

/** Per-priority counts over the listed items (the API cap is disclosed separately). */
export function followUpPriorityCounts(
  items: readonly FollowUpItem[],
): Record<FollowUpPriority, number> {
  const counts: Record<FollowUpPriority, number> = { high: 0, medium: 0, low: 0 };
  for (const item of items) {
    if (item.priority === 'high' || item.priority === 'medium' || item.priority === 'low') {
      counts[item.priority] += 1;
    }
  }
  return counts;
}

/** Locale message key for a queue action; unknown actions stay generic. */
export function followUpActionKey(action: string) {
  switch (action) {
    case 'decide_or_apply':
      return 'followUpActionDecideOrApply' as const;
    case 'check_application_status':
      return 'followUpActionCheckStatus' as const;
    case 'follow_up_with_employer':
      return 'followUpActionWithEmployer' as const;
    case 'follow_up_after_interview':
      return 'followUpActionAfterInterview' as const;
    case 'review_offer':
      return 'followUpActionReviewOffer' as const;
    default:
      return 'followUpActionGeneric' as const;
  }
}

/** Locale message key for a priority; unknown priorities read as low-key generic. */
export function followUpPriorityKey(priority: string) {
  switch (priority) {
    case 'high':
      return 'followUpPriorityHigh' as const;
    case 'medium':
      return 'followUpPriorityMedium' as const;
    case 'low':
      return 'followUpPriorityLow' as const;
    default:
      return 'followUpPriorityGeneric' as const;
  }
}

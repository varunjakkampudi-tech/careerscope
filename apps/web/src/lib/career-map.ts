/**
 * Career map (Batch 131, competitor gap): a deterministic Now / Next /
 * Later / Done view built only from the candidate's own saved-job skill
 * gaps and their own study-plan statuses. No courses, resources, salary or
 * market claims are added — the map only orders what already exists so the
 * candidate can see their path at a glance.
 */

export interface CareerMapGap {
  skill: string;
  postings: number;
  /** Share of sampled saved postings asking for this skill, 0–1. */
  share: number;
}

export interface CareerMapPlanEntry {
  skill: string;
  status: 'planned' | 'learning' | 'done';
  targetDate: string | null;
}

export interface CareerMapItem {
  skill: string;
  /** Gap share when the skill appears in saved jobs, else null. */
  share: number | null;
  postings: number | null;
  targetDate: string | null;
}

export interface CareerMap {
  now: CareerMapItem[];
  next: CareerMapItem[];
  later: CareerMapItem[];
  done: CareerMapItem[];
  /** True when there is nothing to map yet (no gaps and no plan). */
  empty: boolean;
}

const key = (skill: string) => skill.trim().toLowerCase();

/**
 * Orders skills into the map:
 * - Now: skills the candidate marked "learning", plus the single most
 *   frequent unplanned gap (the clearest next step) when nothing is being
 *   learned yet.
 * - Next: skills marked "planned".
 * - Later: remaining gaps not yet in the plan, most frequent first.
 * - Done: skills marked "done" (kept visible as proof of progress).
 * A skill appears in exactly one stage; plan status wins over gap order.
 */
export function buildCareerMap(
  gaps: readonly CareerMapGap[],
  plan: readonly CareerMapPlanEntry[],
): CareerMap {
  const gapBySkill = new Map(gaps.map((gap) => [key(gap.skill), gap]));
  const item = (skill: string, targetDate: string | null): CareerMapItem => {
    const gap = gapBySkill.get(key(skill));
    return {
      skill: gap?.skill ?? skill,
      share: gap?.share ?? null,
      postings: gap?.postings ?? null,
      targetDate,
    };
  };
  const byShare = (a: CareerMapItem, b: CareerMapItem) =>
    (b.share ?? -1) - (a.share ?? -1) || a.skill.localeCompare(b.skill);

  const now = plan
    .filter((entry) => entry.status === 'learning')
    .map((entry) => item(entry.skill, entry.targetDate))
    .sort(byShare);
  const next = plan
    .filter((entry) => entry.status === 'planned')
    .map((entry) => item(entry.skill, entry.targetDate))
    .sort(byShare);
  const done = plan
    .filter((entry) => entry.status === 'done')
    .map((entry) => item(entry.skill, entry.targetDate))
    .sort(byShare);

  const planned = new Set(plan.map((entry) => key(entry.skill)));
  const unplanned = gaps
    .filter((gap) => !planned.has(key(gap.skill)))
    .map((gap) => item(gap.skill, null))
    .sort(byShare);
  const later = now.length === 0 && unplanned.length > 0 ? unplanned.slice(1) : unplanned;
  if (now.length === 0 && unplanned.length > 0) now.push(unplanned[0]!);

  return {
    now,
    next,
    later,
    done,
    empty: now.length + next.length + later.length + done.length === 0,
  };
}

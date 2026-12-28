/**
 * Seniority detection from titles and years of experience. Used by `demands.ts` and
 * `dimensions.ts`; the level scale itself lives in `@careerscope/shared`.
 */

import { SENIORITY_LEVELS, type SeniorityLabel } from '@careerscope/shared';

/**
 * Title patterns, highest rung first: "senior staff engineer" must read as staff, not senior, so
 * the first match wins.
 */
const PATTERNS: { label: SeniorityLabel; re: RegExp }[] = [
  {
    label: 'principal',
    // "fellow" is a level only as a title word ("Fellow", "Distinguished Fellow",
    // "Engineering Fellow"), never inside a sentence-like title or "Fellowship".
    re: /\b(?:principal|distinguished|architect|head of|director|vp|chief|l(?:[7-9]|10))\b|^\s*fellow\b|\bfellow\s*$|\b(?:technical|engineering|research|senior)\s+fellow\b/i,
  },
  {
    label: 'staff',
    // "lead" and "manager" are staff only where they name an engineering leadership
    // role. "Lead Generation Executive" and "Account Manager" say nothing about level.
    re: /\b(?:staff|sde[\s-]*(?:iii|3)|l[56]|tech(?:nical)?\s+lead|(?:team|engineering|development|dev|squad)\s+lead(?:er)?|engineering\s+manager)\b|^\s*lead\s+(?:[\w+#.]+[\s/-]+){0,2}?(?:engineer|developer|architect|programmer|scientist|designer|analyst|sre|devops)\b|[,(–-]\s*lead\s*\)?\s*$/i,
  },
  {
    label: 'senior',
    // Bare III/IV is a phase/class numeral ("Phase III trial", "Class IV")
    // as often as a ladder rung; it counts only attached to a role noun
    // or an explicit level label ("Engineer III", "Level IV").
    re: /\b(?:senior|sr\.?|snr|sde[\s-]*(?:ii|2)|l4)\b|\b(?:engineer|developer|architect|scientist|analyst|designer|manager|programmer|level|lvl)\s+(?:iii|iv)\b/i,
  },
  {
    label: 'junior',
    // "Graduate" counts only as an entry scheme ("Graduate Engineer",
    // "recent graduate"), never in "Graduate Admissions Officer" or
    // "Post Graduate Teacher", where it names the audience/credential.
    re: /\b(?:junior|jr\.?|entry[- ]level|graduate\s+(?:engineer|developer|trainee|programme|program|scheme|role|position)|(?:recent|new)\s+graduate|associate engineer|sde[\s-]*(?:i|1)|l[123])\b/i,
  },
  {
    label: 'intern',
    re: /\b(?:intern|internship|trainee|apprentice)\b|\bfresher\b(?!\s+(?:hiring|recruitment|intake|batch))\b/i,
  },
];

/** The level a title advertises, or null when it doesn't say. */
export function seniorityOf(rawTitle: string): SeniorityLabel | null {
  // Managing an entry programme names the audience, not the rung:
  // "Internship Program Manager" and "Head of Graduate Program" are not
  // intern/junior roles. Strip the programme phrase (keeping any real
  // level word around it) before the marker patterns run.
  const title = rawTitle
    .replace(
      /\b(?:internship|intern|trainee|apprentice|graduate)\s+(?:program|programme)\s+(?:manager|coordinator|director|lead|head)\b/gi,
      'program manager',
    )
    .replace(
      /\b(head|director|manager|lead|coordinator)\s+of\s+(?:the\s+)?(?:internship|intern|trainee|apprentice|graduate)(?:\s+(?:program|programme))?\b/gi,
      '$1 of program',
    )
    .replace(
      /\b(director|head|manager|lead|coordinator)\s*[,\-–]\s*(?:internship|intern|trainee|apprentice|graduate)(?:\s+(?:program|programme))?\b/gi,
      '$1',
    );
  // An explicit junior/intern marker names the rung even when the role
  // noun reads senior: "Junior Solutions Architect" is a junior role,
  // "Senior Intern" an intern role. Without this the architect/senior
  // patterns win and a junior candidate scores 0 on a junior posting.
  for (const label of ['junior', 'intern'] as const) {
    const entry = PATTERNS.find((pattern) => pattern.label === label);
    if (entry && entry.re.test(title)) return label;
  }
  for (const { label, re } of PATTERNS) {
    if (re.test(title)) return label;
  }
  return null;
}

/**
 * The candidate's level, inferred from their titles and then floored by years of
 * experience. Titles alone are unreliable — consultancies hand out "Associate"
 * to people with six years — so known experience acts as a floor, never a
 * ceiling. Missing experience does not imply an intern-level candidate.
 */
export function candidateSeniority(titles: string[], years: number | null): SeniorityLabel | null {
  let best = -1;
  for (const title of titles) {
    const label = seniorityOf(title);
    if (label && SENIORITY_LEVELS[label] > best) best = SENIORITY_LEVELS[label];
  }

  const byYearsLabel = years === null ? null : yearsToLevel(years);
  const byYears = byYearsLabel === null ? -1 : SENIORITY_LEVELS[byYearsLabel];
  const level = Math.max(best, byYears);
  if (level < 0) return null;
  return levelToLabel(level);
}

/** Conventional Indian/US software ladder mapped onto years served. */
export function yearsToLevel(years: number): SeniorityLabel | null {
  // Unknown years are unknown: NaN comparisons are all false, so without this
  // guard NaN (and Infinity) fell through to principal.
  if (!Number.isFinite(years) || years < 0) return null;
  if (years < 1) return 'intern';
  if (years < 2.5) return 'junior';
  if (years < 5) return 'mid';
  if (years < 9) return 'senior';
  if (years < 13) return 'staff';
  return 'principal';
}

/** Inverse of `levelOf`, clamped to the ladder and rounded to the nearest rung. */
export function levelToLabel(level: number): SeniorityLabel {
  const entries = Object.entries(SENIORITY_LEVELS) as [SeniorityLabel, number][];
  // NaN is unknown, not a mid-level candidate: it clamps to the lowest
  // rung rather than falling through the find() to the 'mid' default.
  const rounded = Number.isNaN(level) ? 0 : Math.round(level);
  const clamped = Math.max(0, Math.min(entries.length - 1, rounded));
  return entries.find(([, value]) => value === clamped)?.[0] ?? 'mid';
}

/** Numeric rung for a seniority label, for comparisons. */
export function levelOf(label: SeniorityLabel): number {
  return SENIORITY_LEVELS[label];
}

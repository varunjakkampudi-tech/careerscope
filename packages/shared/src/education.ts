/**
 * Education level derivation (7.04): level only, from candidate-entered or
 * resume-derived education lines. Institution, field and raw text are never
 * returned, so matching snapshots and score reasons cannot leak them.
 */
import type { EducationLevel } from './constants.js';

export const EDUCATION_LEVEL_RANK: Record<EducationLevel, number> = {
  secondary: 1,
  diploma: 2,
  bachelor: 3,
  master: 4,
  doctorate: 5,
};

export const EDUCATION_LEVEL_LABELS: Record<EducationLevel, string> = {
  secondary: 'secondary school',
  diploma: 'diploma',
  bachelor: "bachelor's degree",
  master: "master's degree",
  doctorate: 'doctorate',
};

const LEVEL_PATTERNS: { level: EducationLevel; pattern: RegExp }[] = [
  { level: 'doctorate', pattern: /\b(ph\.?\s?d|dphil|doctorate|doctoral)\b/i },
  {
    level: 'master',
    pattern:
      /\b(m\.?\s?tech|m\.e\.|mba|m\.?\s?sc|m\.a\.|m\.?\s?com|m\.?\s?phil|master'?s?|post[-\s]?graduate|pgdm|mca)\b/i,
  },
  {
    level: 'bachelor',
    pattern:
      /\b(b\.?\s?tech|b\.e\.|b\.?\s?sc|b\.a\.|b\.?\s?com|bba|bca|bachelor'?s?|under[-\s]?graduate|college degree|university degree)\b/i,
  },
  { level: 'diploma', pattern: /\b(diploma|polytechnic|iti|associate degree)\b/i },
  {
    level: 'secondary',
    pattern: /\b(high school|secondary school|higher secondary|hsc|ssc|12th|10th|intermediate)\b/i,
  },
];

/** Highest level named in one text, or null when no level is recognisable. */
export function educationLevelInText(text: string): EducationLevel | null {
  // "High school diploma" is secondary, not a post-secondary diploma.
  if (/\bhigh school diploma\b/i.test(text)) return 'secondary';
  for (const { level, pattern } of LEVEL_PATTERNS) {
    if (pattern.test(text)) return level;
  }
  return null;
}

/** Highest level across education lines; null when none is recognisable. */
export function educationLevelOf(entries: readonly string[]): EducationLevel | null {
  let best: EducationLevel | null = null;
  for (const entry of entries) {
    const level = educationLevelInText(entry);
    if (level && (best === null || EDUCATION_LEVEL_RANK[level] > EDUCATION_LEVEL_RANK[best])) {
      best = level;
    }
  }
  return best;
}

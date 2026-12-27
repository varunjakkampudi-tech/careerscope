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
    // Dotted abbreviations (M.E., M.A.) sit outside the \b group: there is no
    // word boundary between their trailing dot and the following space, so
    // "\bm\.e\.\b" never matches "M.E. in ...".
    pattern:
      /\b(m\.?\s?tech|mba|m\.?\s?sc|m\.?\s?com|m\.?\s?phil|master'?s?|post[-\s]?graduate|pgdm|mca)\b|\bm\.\s?[ea]\.?(?![a-z])/i,
  },
  {
    level: 'bachelor',
    // Bare "graduate"/"graduation" is the common Indian posting wording for
    // a bachelor's floor ("Any Graduate", "Graduation is mandatory").
    // "postgraduate" cannot match it (no word boundary before "graduate"),
    // and the master pattern above is checked first for "post graduate".
    pattern:
      /\b(b\.?\s?tech|b\.?\s?sc|b\.?\s?com|bba|bca|bachelor'?s?|under[-\s]?graduate|graduates?|graduation|college degree|university degree)\b|\bb\.\s?[ea]\.?(?![a-z])/i,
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

/**
 * Every level named in one text, lowest first. Lets a posting that offers
 * alternatives ("B.Sc. or M.Sc. required") be read at its floor instead of
 * its ceiling. "High school diploma" counts as secondary only, and
 * "post graduate" as master only, never also as bachelor.
 */
export function educationLevelsInText(text: string): EducationLevel[] {
  const normalized = text
    .replace(/\bhigh school diploma\b/gi, 'high school')
    .replace(/\bpost[-\s]graduate\b/gi, 'postgraduate');
  return LEVEL_PATTERNS.filter(({ pattern }) => pattern.test(normalized))
    .map(({ level }) => level)
    .sort((a, b) => EDUCATION_LEVEL_RANK[a] - EDUCATION_LEVEL_RANK[b]);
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

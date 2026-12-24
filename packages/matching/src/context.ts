/**
 * Builds the candidate side of a match from a stored profile and its parsed resume. Called by the
 * search worker once per run; consumes types from `@careerscope/shared`.
 */

import {
  educationLevelOf,
  normalizeSkillList,
  parseCompensation,
  toAnnual,
  type CandidateContext,
  type MatchableProfile,
} from '@careerscope/shared';

/**
 * Assembling the candidate side of a comparison.
 *
 * Built once per run and reused for every job, so the engine never reaches for
 * the database mid-scoring. Two sources feed it — what the user typed and what
 * the resume said.
 *
 * They are not treated the same way. An explicitly typed experience value,
 * including zero, wins over the resume's estimate. Only unknown experience may
 * be filled from resume evidence (see resolveYears).
 * Skills and titles are not a conflict to resolve: the resume's contribution
 * is unioned into the typed list. The snapshot's derived resume is already the
 * owner's corrected view (Stage 7.02): a parsed skill the owner excluded or
 * renamed never reaches this union, while a skill they typed stays theirs.
 * resumeSkills/resumeConsidered on CandidateContext exist so the resume's
 * contribution is visible in match evidence, not silently folded into
 * "skills" as if the user had typed it.
 */
export function buildCandidateContext(
  profile: MatchableProfile,
  resumeText = '',
): CandidateContext {
  const { candidate, preferences, application, derived } = profile;
  const resumeSkills = normalizeSkillList(derived?.techStack ?? []);

  return {
    skills: normalizeSkillList([...preferences.techStack, ...resumeSkills]),
    recentSkills: normalizeSkillList(derived?.recentSkills ?? []),
    titles: dedupe([...preferences.titles, ...(derived?.titles ?? [])]),
    yearsOfExperience: resolveYears(application.yearsOfExperience, derived?.yearsOfExperience),
    locations: dedupe(preferences.locations),
    homeLocation: candidate.location.trim(),
    remoteOnly: preferences.remoteOnly,
    willingToRelocate: application.willingToRelocate,
    expectedSalary: annualFloor(application.expectedCtc),
    expectedCurrency: parseCompensation(application.expectedCtc).currency,
    minSalary: positiveFinite(preferences.minSalary),
    minSalaryCurrency: preferences.minSalaryCurrency,
    employmentTypes: preferences.employmentTypes,
    // Level only: the snapshot may carry candidate.educationLevel; a stored
    // full profile falls back to deriving the level from its education lines
    // and the derived resume lines. Raw text/institution never crosses.
    educationLevel:
      candidate.educationLevel ??
      educationLevelOf([
        ...(((candidate as { education?: string[] }).education ?? []) as string[]),
        ...(derived?.education ?? []),
      ]),
    preferredIndustries: preferences.preferredIndustries ?? [],
    excludeKeywords: preferences.excludeKeywords,
    excludeCompanies: preferences.excludeCompanies,
    resumeText,
    resumeConsidered: derived != null,
    resumeSkills,
  };
}

/**
 * The bottom of an expectation, not the top. Someone who writes "18–22 LPA" is
 * saying 18 is acceptable, and scoring against 22 would mark every offer they'd
 * happily take as a shortfall.
 */
function annualFloor(ctc: string): number | null {
  // Candidate expected CTC follows the product's annual expectation convention.
  const parsed = parseCompensation(ctc);
  const minimum = parsed.min ?? parsed.max;
  if (minimum === null) return null;
  return positiveFinite(toAnnual(minimum, parsed.period ?? 'year'));
}

/** An explicit candidate value (including zero) wins; the resume fills unknowns. */
function resolveYears(entered: number | null, derived: number | null | undefined): number | null {
  // Invalid years are unknown, never a seniority/experience signal. An
  // explicit invalid value does not fall back to the resume estimate:
  // the candidate did state something, it just cannot be read.
  if (entered !== null) return validYears(entered);
  return validYears(derived ?? null);
}

function validYears(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
}

function positiveFinite(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value > 0 ? value : null;
}

/** Trim and case-insensitively dedupe, keeping the first spelling seen and dropping blanks. */
function dedupe(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

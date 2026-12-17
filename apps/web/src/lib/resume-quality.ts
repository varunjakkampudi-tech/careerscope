import type { DerivedResume } from '@careerscope/shared';

export type ResumeQualitySection = 'contact' | 'skills' | 'experience' | 'education';

export type ResumeQualityCheck = {
  section: ResumeQualitySection;
  detected: boolean;
};

/**
 * Deterministic parser-output signals (Stage 4.11). Every number is a count
 * of what the parser produced, never a score and never a claim about the
 * source document: a section the parser missed may still be in the resume,
 * and a detected field may still be wrong. The UI copy says exactly that.
 */
export type ResumeQualityReport = {
  extractedCharacters: number;
  checks: ResumeQualityCheck[];
  /** How many of the checked sections the parser detected anything in. */
  sectionsDetected: number;
  sectionsChecked: number;
  /** Contact channels the parser found, each reported separately. */
  contact: {
    email: boolean;
    phone: boolean;
    profileLink: boolean;
  };
  /**
   * Date-parse coverage of structured claims: experience claims always carry
   * parsed dates by construction, so the honest signal is how many claims
   * exist; education claims only sometimes carry a parsed year.
   */
  experienceClaims: number;
  educationClaims: number;
  educationClaimsWithYear: number;
};

const characterSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('und', { granularity: 'grapheme' })
    : undefined;

function countExtractedCharacters(text: string): number {
  const trimmed = text.trim();
  if (/^[ -~]*$/.test(trimmed)) return trimmed.length;
  // Older engines fall back to code points rather than splitting surrogate pairs.
  const units = characterSegmenter?.segment(trimmed) ?? trimmed;
  let count = 0;
  for (const _unit of units) count += 1;
  return count;
}

/** Summarizes parser output only. It does not judge source accuracy or completeness. */
export function assessResumeQuality(text: string, derived: DerivedResume): ResumeQualityReport {
  const contact = {
    email: Boolean(derived.email?.trim()),
    phone: Boolean(derived.phone?.trim()),
    profileLink: Boolean(
      derived.linkedin?.trim() || derived.github?.trim() || derived.portfolio?.trim(),
    ),
  };
  const checks: ResumeQualityCheck[] = [
    {
      section: 'contact',
      detected: contact.email || contact.phone || contact.profileLink,
    },
    {
      section: 'skills',
      detected: derived.techStack.length > 0 || derived.recentSkills.length > 0,
    },
    {
      section: 'experience',
      detected:
        derived.experienceClaims.length > 0 ||
        derived.experience.length > 0 ||
        derived.titles.length > 0 ||
        derived.yearsOfExperience !== null,
    },
    {
      section: 'education',
      detected: derived.educationClaims.length > 0 || derived.education.length > 0,
    },
  ];
  return {
    extractedCharacters: countExtractedCharacters(text),
    checks,
    sectionsDetected: checks.filter(({ detected }) => detected).length,
    sectionsChecked: checks.length,
    contact,
    experienceClaims: derived.experienceClaims.length,
    educationClaims: derived.educationClaims.length,
    educationClaimsWithYear: derived.educationClaims.filter(
      (claim) => claim.endYear !== undefined || claim.startYear !== undefined,
    ).length,
  };
}

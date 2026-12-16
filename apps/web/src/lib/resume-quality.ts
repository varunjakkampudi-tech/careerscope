import type { DerivedResume } from '@careerscope/shared';

export type ResumeQualitySection = 'skills' | 'experience' | 'education';

export type ResumeQualityCheck = {
  section: ResumeQualitySection;
  detected: boolean;
};

export type ResumeQualityReport = {
  extractedCharacters: number;
  checks: ResumeQualityCheck[];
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
  return {
    extractedCharacters: countExtractedCharacters(text),
    checks: [
      {
        section: 'skills',
        detected: derived.techStack.length > 0 || derived.recentSkills.length > 0,
      },
      {
        section: 'experience',
        detected:
          derived.experienceClaims.length > 0 ||
          derived.titles.length > 0 ||
          derived.yearsOfExperience !== null,
      },
      {
        section: 'education',
        detected: derived.educationClaims.length > 0 || derived.education.length > 0,
      },
    ],
  };
}

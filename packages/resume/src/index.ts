/**
 * Public entry point of `@careerscope/resume`: detect, extract and derive. Consumed by `core`'s
 * resume parser (run in an isolated child process) and by the API upload path.
 */

import type { DerivedResume } from '@careerscope/shared';
import { detectFormat, extractText, ResumeParseError, type ResumeFormat } from './extract.js';
import { deriveFields } from './derive.js';

export { detectFormat, extractText, ResumeParseError };
export type { ResumeFormat };
export * from './derive.js';
export * from './sections.js';

/** Result of parsing: detected format, the extracted text, and the derived profile fields. */
export interface ParsedResume {
  format: ResumeFormat;
  text: string;
  derived: DerivedResume;
}

/**
 * Parse an uploaded resume into the derived profile the UI pre-fills and the
 * matcher scores against. Takes bytes rather than a path so the API never has to
 * write an unvalidated upload to disk first.
 */
export async function parseResume(buffer: Uint8Array, now = Date.now()): Promise<ParsedResume> {
  const format = detectFormat(buffer);
  if (!format) {
    throw new ResumeParseError('File is not a PDF or DOCX', 'unsupported_format');
  }
  const text = await extractText(buffer, format);
  const fields = deriveFields(text, now);

  const derived: DerivedResume = {
    ...(fields.fullName ? { fullName: fields.fullName } : {}),
    ...(fields.email ? { email: fields.email } : {}),
    ...(fields.phone ? { phone: fields.phone } : {}),
    ...(fields.location ? { location: fields.location } : {}),
    ...(fields.linkedin ? { linkedin: fields.linkedin } : {}),
    ...(fields.github ? { github: fields.github } : {}),
    ...(fields.portfolio ? { portfolio: fields.portfolio } : {}),
    techStack: fields.techStack,
    recentSkills: fields.recentSkills,
    titles: fields.titles,
    titlesStatus: fields.titlesStatus,
    yearsOfExperience: fields.yearsOfExperience,
    education: fields.education,
    // Parser output only; owner corrections may replace this later.
    experience: [],
    educationClaims: fields.educationClaims,
    experienceClaims: fields.experienceClaims,
    extractionEvidence: fields.extractionEvidence,
  };

  return { format, text, derived };
}

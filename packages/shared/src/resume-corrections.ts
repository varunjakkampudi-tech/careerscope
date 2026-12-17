/**
 * Per-field manual corrections of a parsed resume (Stage 4.08).
 *
 * A correction is the owner's decision about one parsed field, tied to the
 * parsed result it was made against: `accepted` keeps the parsed value,
 * `edited` replaces it with owner-supplied text, and `rejected` removes it.
 * The original parsed result is never rewritten; `applyResumeCorrections`
 * derives the effective view, so the parser output stays auditable and a
 * correction can be changed or cleared at any time.
 *
 * Edited values are stored as text exactly as the review UI edits them:
 * one entry per line for list fields, a plain number for years of
 * experience. Validation reuses the same profile field schemas a profile
 * save uses, so a correction can never hold a value the profile would refuse.
 */

import { z } from 'zod';
import {
  applicationUpdateSchema,
  candidateSchema,
  preferencesSchema,
  resumeImportFieldSchema,
  type DerivedResume,
  type ResumeImportField,
} from './schemas.js';

export const resumeCorrectionDecisionSchema = z.enum(['accepted', 'edited', 'rejected']);
export type ResumeCorrectionDecision = z.infer<typeof resumeCorrectionDecisionSchema>;

/** Longest edited value: 20 list entries of 200 characters plus line breaks, with headroom. */
export const maximumResumeCorrectionValueLength = 4_200;

/** Whether an edited text value is valid for `field` under the profile field schemas. */
export function isValidResumeCorrectionValue(field: ResumeImportField, value: string): boolean {
  if (value.length > maximumResumeCorrectionValueLength) return false;
  if (field === 'yearsOfExperience') {
    const parsed = value.trim() === '' ? null : Number(value);
    if (typeof parsed === 'number' && !Number.isFinite(parsed)) return false;
    if (typeof parsed === 'number' && Math.abs(parsed * 2 - Math.round(parsed * 2)) > 1e-9)
      return false;
    return applicationUpdateSchema.shape.yearsOfExperience.safeParse(parsed).success;
  }
  if (field === 'techStack' || field === 'titles') {
    const entries = correctionEntries(value);
    // An edited list must keep at least one entry; emptying a field is a rejection.
    return entries.length > 0 && preferencesSchema.shape[field].safeParse(entries).success;
  }
  if (field === 'education' || field === 'experience') {
    const entries = correctionEntries(value);
    return entries.length > 0 && candidateSchema.shape[field].safeParse(entries).success;
  }
  return candidateSchema.shape[field].safeParse(value).success;
}

/** Splits an edited list value into its trimmed, non-empty entries. */
export function correctionEntries(value: string): string[] {
  return value
    .split('\n')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * One owner's decision about one parsed field. Only `edited` carries a value;
 * `accepted` and `rejected` must not, so a stored correction can never smuggle
 * a second copy of personal data beside the parsed result.
 */
export const resumeFieldCorrectionSchema = z
  .object({
    field: resumeImportFieldSchema,
    decision: resumeCorrectionDecisionSchema,
    value: z.string().max(maximumResumeCorrectionValueLength).nullable().default(null),
  })
  .strict()
  .superRefine((correction, context) => {
    if (correction.decision === 'edited') {
      if (
        correction.value === null ||
        !isValidResumeCorrectionValue(correction.field, correction.value)
      ) {
        context.addIssue({ code: 'custom', message: 'Edited correction value is invalid' });
      }
    } else if (correction.value !== null) {
      context.addIssue({
        code: 'custom',
        message: 'Only an edited correction carries a value',
      });
    }
  });
export type ResumeFieldCorrection = z.infer<typeof resumeFieldCorrectionSchema>;

/** The full correction set for one parsed resume: at most one decision per field. */
export const resumeFieldCorrectionsSchema = z
  .array(resumeFieldCorrectionSchema)
  .max(12)
  .refine(
    (corrections) => new Set(corrections.map(({ field }) => field)).size === corrections.length,
    'Each field may be corrected at most once',
  );

/**
 * The effective derived resume after the owner's corrections. `accepted` and
 * uncorrected fields keep the parsed value; `rejected` removes the field
 * (including parser claims that would otherwise reintroduce it); `edited`
 * replaces it. The input is not mutated.
 */
export function applyResumeCorrections(
  derived: DerivedResume,
  corrections: readonly ResumeFieldCorrection[],
): DerivedResume {
  const effective: DerivedResume = {
    ...derived,
    techStack: [...derived.techStack],
    recentSkills: [...derived.recentSkills],
    titles: [...derived.titles],
    education: [...derived.education],
    experience: [...(derived.experience ?? [])],
    educationClaims: [...derived.educationClaims],
    experienceClaims: [...derived.experienceClaims],
    extractionEvidence: [...derived.extractionEvidence],
  };
  for (const correction of corrections) {
    const { field, decision } = correction;
    if (decision === 'accepted') continue;
    const value = decision === 'edited' ? (correction.value ?? '') : null;
    switch (field) {
      case 'fullName':
      case 'email':
      case 'phone':
      case 'location':
      case 'linkedin':
      case 'github':
      case 'portfolio':
        if (value === null) delete effective[field];
        else effective[field] = value.trim();
        break;
      case 'techStack':
        effective.techStack = value === null ? [] : correctionEntries(value);
        // Recent skills are a parser-derived subset; keeping them would
        // reintroduce skills the owner just replaced or rejected.
        effective.recentSkills = [];
        break;
      case 'titles':
        effective.titles = value === null ? [] : correctionEntries(value);
        if (value !== null) effective.titlesStatus = 'derived';
        break;
      case 'yearsOfExperience':
        effective.yearsOfExperience = value === null || value.trim() === '' ? null : Number(value);
        break;
      case 'education':
        effective.education = value === null ? [] : correctionEntries(value);
        effective.educationClaims = [];
        break;
      case 'experience':
        effective.experience = value === null ? [] : correctionEntries(value);
        effective.experienceClaims = [];
        break;
    }
  }
  return effective;
}

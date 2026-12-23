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
import { normalizeSkill, normalizeSkillList } from './skills.js';

export const resumeCorrectionDecisionSchema = z.enum(['accepted', 'edited', 'rejected']);
export type ResumeCorrectionDecision = z.infer<typeof resumeCorrectionDecisionSchema>;

/** Longest edited value: 20 list entries of 200 characters plus line breaks, with headroom. */
export const maximumResumeCorrectionValueLength = 4_200;

/** Whether an edited text value is valid for `field` under the profile field schemas. */
export function isValidResumeCorrectionValue(field: ResumeImportField, value: string): boolean {
  if (value.length > maximumResumeCorrectionValueLength) return false;
  if (field === 'yearsOfExperience') {
    // Plain decimal only: Number() would also accept "0x10" (16), "1e1"
    // (10) and "+5", none of which is the plain number the review UI edits
    // or the profile would show back.
    if (value.trim() !== '' && !/^\d+(\.\d+)?$/.test(value.trim())) return false;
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
  if (!candidateSchema.shape[field].safeParse(value).success) return false;
  // A profile save bounds the candidate email at 254; the bare candidate
  // schema does not, so a longer edited email would sit in the correction
  // row only to be refused when imported into the profile.
  if (field === 'email' && value.trim().length > 254) return false;
  if (field === 'linkedin' || field === 'github' || field === 'portfolio') {
    // Same rule a profile save enforces (profile.ts): HTTPS with a host, no
    // credentials, and no whitespace or backslashes — the URL parser
    // percent-encodes a space and treats a backslash as a separator, so
    // the stored text would not be the URL that actually opens. The bare
    // candidate schema accepts all of those plus http/ftp.
    if (value.trim() === '') return true;
    if (/[\s\\]/.test(value.trim())) return false;
    try {
      const url = new URL(value.trim());
      return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
    } catch {
      return false;
    }
  }
  return true;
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
 * Evidence fields a whole-field correction invalidates. Extraction evidence
 * quotes the parsed value and its source excerpt, so keeping it after an
 * edit or rejection would reintroduce exactly what the owner withdrew —
 * in the effective view, and in every matching snapshot copied from it.
 * An edited value has no resume source to quote, so its evidence goes too;
 * only `accepted` (and uncorrected) fields keep theirs.
 */
const evidenceFieldsByCorrection: Partial<
  Record<ResumeImportField, readonly DerivedResume['extractionEvidence'][number]['field'][]>
> = {
  techStack: ['techStack', 'recentSkills'],
  titles: ['titles'],
  yearsOfExperience: ['yearsOfExperience'],
  education: ['education'],
  experience: ['experience'],
};

/**
 * The effective derived resume after the owner's corrections. `accepted` and
 * uncorrected fields keep the parsed value; `rejected` removes the field
 * (including parser claims and extraction evidence that would otherwise
 * reintroduce it); `edited` replaces it and drops the parsed value's
 * evidence. The input is not mutated.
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
    const invalidated = evidenceFieldsByCorrection[field];
    if (invalidated)
      effective.extractionEvidence = effective.extractionEvidence.filter(
        (evidence) => !invalidated.includes(evidence.field),
      );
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
        // Canonicalised and de-duplicated like every other skill list, so
        // "React" plus "reactjs" cannot enter matching as two skills.
        effective.techStack = value === null ? [] : normalizeSkillList(correctionEntries(value));
        // Recent skills are a parser-derived subset; keeping them would
        // reintroduce skills the owner just replaced or rejected.
        effective.recentSkills = [];
        break;
      case 'titles':
        effective.titles = value === null ? [] : correctionEntries(value);
        // Rejected titles must not keep claiming the parser derived them.
        if (value !== null) effective.titlesStatus = 'derived';
        else delete effective.titlesStatus;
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

/**
 * Per-skill correction of the parsed skill list (Stage 7.02).
 *
 * Field corrections decide about the whole `techStack` list; a skill
 * correction decides about one parsed skill: `excluded` removes that skill
 * from the effective view (the parser found a skill the owner does not claim),
 * and `renamed` replaces it with the owner's spelling/name for it. Matching
 * consumes the effective view, so an excluded parsed skill never scores and
 * never appears as resume-contributed evidence, while a skill the owner typed
 * into their profile is untouched — exclusion only withdraws the resume's
 * contribution. The parsed result is never rewritten.
 */
/** Canonical comparison key for a skill spelling (taxonomy name when known). */
export function resumeSkillKey(skill: string): string {
  return (normalizeSkill(skill) ?? skill.trim()).toLowerCase();
}

export const resumeSkillCorrectionDecisionSchema = z.enum(['excluded', 'renamed']);
export type ResumeSkillCorrectionDecision = z.infer<typeof resumeSkillCorrectionDecisionSchema>;

/**
 * One owner's decision about one parsed skill. Only `renamed` carries a
 * replacement, and the replacement must be a different skill, so a stored
 * correction always changes the effective view.
 */
export const resumeSkillCorrectionSchema = z
  .object({
    skill: z.string().trim().min(1).max(120),
    decision: resumeSkillCorrectionDecisionSchema,
    replacement: z.string().trim().min(1).max(120).nullable().default(null),
  })
  .strict()
  .superRefine((correction, context) => {
    if (correction.decision === 'renamed') {
      if (correction.replacement === null) {
        context.addIssue({ code: 'custom', message: 'A renamed skill needs a replacement' });
      } else if (resumeSkillKey(correction.replacement) === resumeSkillKey(correction.skill)) {
        context.addIssue({
          code: 'custom',
          message: 'A renamed skill must differ from the parsed skill',
        });
      }
    } else if (correction.replacement !== null) {
      context.addIssue({
        code: 'custom',
        message: 'Only a renamed skill carries a replacement',
      });
    }
  });
export type ResumeSkillCorrection = z.infer<typeof resumeSkillCorrectionSchema>;

/** The full skill-correction set for one parsed resume: one decision per skill. */
export const resumeSkillCorrectionsSchema = z
  .array(resumeSkillCorrectionSchema)
  .max(120)
  .refine(
    (corrections) =>
      new Set(corrections.map(({ skill }) => resumeSkillKey(skill))).size === corrections.length,
    'Each parsed skill may be corrected at most once',
  );

/**
 * The effective derived resume after the owner's per-skill corrections.
 * Excluded skills leave both `techStack` and `recentSkills`; renamed skills
 * are replaced in place (canonicalised like every other skill list) and the
 * result is de-duplicated, so renaming onto an existing skill merges instead
 * of duplicating. The input is not mutated.
 */
export function applyResumeSkillCorrections(
  derived: DerivedResume,
  corrections: readonly ResumeSkillCorrection[],
): DerivedResume {
  if (corrections.length === 0) return derived;
  const byKey = new Map(
    corrections.map((correction) => [resumeSkillKey(correction.skill), correction]),
  );
  const applyTo = (skills: readonly string[]): string[] =>
    normalizeSkillList(
      skills.flatMap((skill) => {
        const correction = byKey.get(resumeSkillKey(skill));
        if (!correction) return [skill];
        return correction.decision === 'excluded' ? [] : [correction.replacement ?? skill];
      }),
    );
  return {
    ...derived,
    techStack: applyTo(derived.techStack),
    recentSkills: applyTo(derived.recentSkills),
    // Evidence quotes the parsed skill and its source excerpt: an excluded
    // skill's evidence would reintroduce it, and a renamed skill's evidence
    // would quote a name the effective list no longer carries (the source
    // never stated the replacement, so it cannot be re-labelled either).
    extractionEvidence: derived.extractionEvidence.filter(
      (evidence) =>
        !(
          (evidence.field === 'techStack' || evidence.field === 'recentSkills') &&
          byKey.has(resumeSkillKey(evidence.value))
        ),
    ),
  };
}

/**
 * The effective derived resume after both correction layers. Per-skill
 * decisions apply first; a whole-field decision about `techStack` (edited or
 * rejected) then wins over them, because it replaces the list the owner saw.
 */
export function applyAllResumeCorrections(
  derived: DerivedResume,
  fieldCorrections: readonly ResumeFieldCorrection[],
  skillCorrections: readonly ResumeSkillCorrection[],
): DerivedResume {
  return applyResumeCorrections(
    applyResumeSkillCorrections(derived, skillCorrections),
    fieldCorrections,
  );
}

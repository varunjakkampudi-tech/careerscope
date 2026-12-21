import { describe, expect, it } from 'vitest';
import { derivedResumeSchema } from './schemas.js';
import {
  applyResumeCorrections,
  applyResumeSkillCorrections,
  isValidResumeCorrectionValue,
  resumeFieldCorrectionsSchema,
  resumeSkillCorrectionsSchema,
} from './resume-corrections.js';

const derived = derivedResumeSchema.parse({
  fullName: 'Synthetic Candidate',
  email: 'synthetic@example.test',
  phone: '+91 90000 00000',
  location: 'Hyderabad',
  techStack: ['React', 'Node.js'],
  recentSkills: ['React'],
  titles: ['Software Engineer'],
  yearsOfExperience: 4,
  education: ['BSc Computer Science'],
  educationClaims: [
    {
      normalizedText: 'BSc Computer Science',
      sourceText: 'Bachelor of Science in Computer Science',
      sourceSection: 'education',
      extractionConfidence: 'unverified',
      credentialStatus: 'unverified',
    },
  ],
  experienceClaims: [
    {
      normalizedText: 'Software Engineer at Example Co',
      sourceText: 'Software Engineer at Example Co 2020 - 2023',
      sourceSection: 'experience',
      extractionConfidence: 'unverified',
      claimStatus: 'unverified',
      startDate: Date.UTC(2020, 0, 1),
      endDate: Date.UTC(2023, 0, 1),
    },
  ],
  extractionEvidence: [],
});

describe('resume field corrections', () => {
  it('accepts a mixed accept/edit/reject set and applies it without mutating the parse', () => {
    const corrections = resumeFieldCorrectionsSchema.parse([
      { field: 'fullName', decision: 'accepted' },
      { field: 'location', decision: 'edited', value: 'Bengaluru' },
      { field: 'phone', decision: 'rejected' },
      { field: 'techStack', decision: 'edited', value: 'TypeScript\nReact' },
      { field: 'yearsOfExperience', decision: 'edited', value: '5.5' },
      { field: 'education', decision: 'rejected' },
      { field: 'experience', decision: 'edited', value: 'Senior Engineer at Example Co' },
    ]);
    const effective = applyResumeCorrections(derived, corrections);
    expect(effective.fullName).toBe('Synthetic Candidate');
    expect(effective.location).toBe('Bengaluru');
    expect(effective.phone).toBeUndefined();
    expect(effective.techStack).toEqual(['TypeScript', 'React']);
    expect(effective.recentSkills).toEqual([]);
    expect(effective.yearsOfExperience).toBe(5.5);
    expect(effective.education).toEqual([]);
    expect(effective.educationClaims).toEqual([]);
    expect(effective.experience).toEqual(['Senior Engineer at Example Co']);
    expect(effective.experienceClaims).toEqual([]);
    // The parsed result itself is untouched, so corrections stay reversible.
    expect(derived.location).toBe('Hyderabad');
    expect(derived.phone).toBe('+91 90000 00000');
    expect(derived.educationClaims).toHaveLength(1);
  });

  it('rejecting titles and years clears them; an empty correction set is identity', () => {
    const effective = applyResumeCorrections(derived, [
      { field: 'titles', decision: 'rejected', value: null },
      { field: 'yearsOfExperience', decision: 'rejected', value: null },
    ]);
    expect(effective.titles).toEqual([]);
    expect(effective.yearsOfExperience).toBeNull();
    expect(applyResumeCorrections(derived, [])).toEqual(derived);
  });

  it('refuses duplicate fields, values on accept/reject, and invalid edited values', () => {
    expect(
      resumeFieldCorrectionsSchema.safeParse([
        { field: 'email', decision: 'accepted' },
        { field: 'email', decision: 'rejected' },
      ]).success,
    ).toBe(false);
    expect(
      resumeFieldCorrectionsSchema.safeParse([
        { field: 'email', decision: 'rejected', value: 'other@example.test' },
      ]).success,
    ).toBe(false);
    expect(
      resumeFieldCorrectionsSchema.safeParse([
        { field: 'email', decision: 'edited', value: 'not-an-email' },
      ]).success,
    ).toBe(false);
    expect(
      resumeFieldCorrectionsSchema.safeParse([
        { field: 'techStack', decision: 'edited', value: '  ' },
      ]).success,
    ).toBe(false);
    expect(
      resumeFieldCorrectionsSchema.safeParse([
        { field: 'yearsOfExperience', decision: 'edited', value: '4.25' },
      ]).success,
    ).toBe(false);
    expect(
      resumeFieldCorrectionsSchema.safeParse([{ field: 'unknown', decision: 'accepted' }]).success,
    ).toBe(false);
  });

  it('validates edited values against the profile field schemas', () => {
    expect(isValidResumeCorrectionValue('linkedin', 'https://example.test/in/synthetic')).toBe(
      true,
    );
    expect(isValidResumeCorrectionValue('linkedin', 'not a url')).toBe(false);
    expect(isValidResumeCorrectionValue('titles', 'Engineer\nSenior Engineer')).toBe(true);
    expect(isValidResumeCorrectionValue('education', '')).toBe(false);
  });
});

describe('resume skill corrections', () => {
  it('excludes and renames individual parsed skills without mutating the parse', () => {
    const corrections = resumeSkillCorrectionsSchema.parse([
      { skill: 'reactjs', decision: 'excluded' },
      { skill: 'Node.js', decision: 'renamed', replacement: 'TypeScript' },
    ]);
    const effective = applyResumeSkillCorrections(derived, corrections);
    expect(effective.techStack).toEqual(['TypeScript']);
    expect(effective.recentSkills).toEqual([]);
    expect(derived.techStack).toEqual(['React', 'Node.js']);
    expect(applyResumeSkillCorrections(derived, [])).toBe(derived);
  });

  it('renaming onto an existing skill merges instead of duplicating', () => {
    const effective = applyResumeSkillCorrections(derived, [
      { skill: 'Node.js', decision: 'renamed', replacement: 'react' },
    ]);
    expect(effective.techStack).toEqual(['React']);
  });

  it('refuses duplicates by canonical skill, same-skill renames and stray replacements', () => {
    expect(
      resumeSkillCorrectionsSchema.safeParse([
        { skill: 'React', decision: 'excluded' },
        { skill: 'reactjs', decision: 'excluded' },
      ]).success,
    ).toBe(false);
    expect(
      resumeSkillCorrectionsSchema.safeParse([
        { skill: 'React', decision: 'renamed', replacement: 'reactjs' },
      ]).success,
    ).toBe(false);
    expect(
      resumeSkillCorrectionsSchema.safeParse([
        { skill: 'React', decision: 'excluded', replacement: 'Vue' },
      ]).success,
    ).toBe(false);
    expect(
      resumeSkillCorrectionsSchema.safeParse([{ skill: 'React', decision: 'renamed' }]).success,
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  applyAllResumeCorrections,
  type DerivedResume,
  type MatchableProfile,
} from '@careerscope/shared';
import { buildCandidateContext } from './context.js';

function derived(overrides: Partial<DerivedResume> = {}): DerivedResume {
  return {
    techStack: [],
    recentSkills: [],
    titles: [],
    yearsOfExperience: null,
    education: [],
    educationClaims: [],
    experience: [],
    experienceClaims: [],
    extractionEvidence: [],
    ...overrides,
  };
}

function profile(
  overrides: {
    candidate?: Partial<MatchableProfile['candidate']>;
    preferences?: Partial<MatchableProfile['preferences']>;
    application?: Partial<MatchableProfile['application']>;
    derived?: DerivedResume | null;
  } = {},
): MatchableProfile {
  return {
    candidate: { location: 'Hyderabad, India', ...overrides.candidate },
    preferences: {
      titles: ['Full Stack Software Engineer'],
      techStack: ['React', 'Node.js'],
      locations: ['Hyderabad', 'Bangalore'],
      remoteOnly: false,
      minSalary: 1_600_000,
      minSalaryCurrency: null,
      employmentTypes: ['fulltime'],
      excludeKeywords: [],
      excludeCompanies: [],
      preferredIndustries: [],
      ...overrides.preferences,
    },
    application: {
      expectedCtc: '20 LPA',
      willingToRelocate: true,
      yearsOfExperience: 4,
      ...overrides.application,
    },
    derived: overrides.derived === undefined ? derived() : overrides.derived,
  };
}

describe('buildCandidateContext', () => {
  it('carries the preference fields straight through', () => {
    const ctx = buildCandidateContext(profile());
    expect(ctx.remoteOnly).toBe(false);
    expect(ctx.willingToRelocate).toBe(true);
    expect(ctx.minSalary).toBe(1_600_000);
    expect(ctx.employmentTypes).toEqual(['fulltime']);
    expect(ctx.locations).toEqual(['Hyderabad', 'Bangalore']);
  });

  it('works with no resume at all', () => {
    const ctx = buildCandidateContext(profile({ derived: null }));
    expect(ctx.skills).toEqual(['React', 'Node.js']);
    expect(ctx.recentSkills).toEqual([]);
    expect(ctx.yearsOfExperience).toBe(4);
    expect(ctx.resumeConsidered).toBe(false);
    expect(ctx.resumeSkills).toEqual([]);
  });

  // The exact edge case CS-22's third acceptance criterion is written around:
  // a resume that was considered and simply contributed nothing must not be
  // indistinguishable from no resume at all.
  it('says the resume was considered even when it contributed no skills', () => {
    const ctx = buildCandidateContext(profile({ derived: derived({ techStack: [] }) }));
    expect(ctx.resumeConsidered).toBe(true);
    expect(ctx.resumeSkills).toEqual([]);
  });

  it('defaults the resume text to empty rather than undefined', () => {
    expect(buildCandidateContext(profile()).resumeText).toBe('');
  });
});

describe('buildCandidateContext — skills and titles', () => {
  it('unions what the user typed with what the resume found', () => {
    const ctx = buildCandidateContext(
      profile({
        preferences: { techStack: ['React', 'GraphQL'] },
        derived: derived({ techStack: ['Node.js', 'PostgreSQL'] }),
      }),
    );
    expect(ctx.skills).toEqual(
      expect.arrayContaining(['React', 'GraphQL', 'Node.js', 'PostgreSQL']),
    );
    // resumeSkills is the resume's own contribution, not the whole union - so
    // match evidence can show what the resume specifically added.
    expect(ctx.resumeSkills).toEqual(expect.arrayContaining(['Node.js', 'PostgreSQL']));
    expect(ctx.resumeSkills).not.toEqual(expect.arrayContaining(['React', 'GraphQL']));
  });

  it('collapses aliases so the same skill is not counted twice', () => {
    const ctx = buildCandidateContext(
      profile({
        preferences: { techStack: ['react'] },
        derived: derived({ techStack: ['React.js', 'ReactJS'] }),
      }),
    );
    expect(ctx.skills).toEqual(['React']);
  });

  it('keeps recent skills separate from the full stack', () => {
    // The distinction drives the staleness discount in scoreSkills; merging them
    // would mark every skill current.
    const ctx = buildCandidateContext(
      profile({
        preferences: { techStack: ['React', 'jQuery'] },
        derived: derived({ techStack: ['React', 'jQuery'], recentSkills: ['React'] }),
      }),
    );
    expect(ctx.skills).toEqual(expect.arrayContaining(['React', 'jQuery']));
    expect(ctx.recentSkills).toEqual(['React']);
  });

  it('never scores a parsed skill the owner excluded, and keeps typed skills', () => {
    const corrected = applyAllResumeCorrections(
      derived({ techStack: ['Node.js', 'jQuery'], recentSkills: ['jQuery'] }),
      [],
      [{ skill: 'jQuery', decision: 'excluded', replacement: null }],
    );
    const ctx = buildCandidateContext(
      profile({ preferences: { techStack: ['React', 'jQuery'] }, derived: corrected }),
    );
    // The resume no longer contributes jQuery or marks it recent; the typed
    // profile skill remains, because exclusion withdraws only the resume.
    expect(ctx.resumeSkills).toEqual(['Node.js']);
    expect(ctx.recentSkills).toEqual([]);
    expect(ctx.skills).toEqual(expect.arrayContaining(['React', 'jQuery', 'Node.js']));
  });

  it('dedupes titles case-insensitively and drops blanks', () => {
    const ctx = buildCandidateContext(
      profile({
        preferences: { titles: ['Software Engineer', '  '] },
        derived: derived({ titles: ['software engineer', 'Senior Associate'] }),
      }),
    );
    expect(ctx.titles).toEqual(['Software Engineer', 'Senior Associate']);
  });
});

describe('buildCandidateContext — expected salary', () => {
  const expected = (ctc: string) =>
    buildCandidateContext(profile({ application: { expectedCtc: ctc } })).expectedSalary;

  it('takes the bottom of a range, not the top', () => {
    // "18-22 LPA" means 18 is acceptable. Scoring against 22 would mark every
    // offer the candidate would happily take as a shortfall.
    expect(expected('18-22 LPA')).toBe(1_800_000);
  });

  it('reads a single figure', () => {
    expect(expected('20 LPA')).toBe(2_000_000);
    expect(expected('₹24,00,000')).toBe(2_400_000);
  });

  it('uses the candidate expected-CTC annual convention for a bare number', () => {
    expect(expected('150000')).toBe(150_000);
  });

  it('is null when the user left it blank', () => {
    expect(expected('')).toBeNull();
    expect(expected('negotiable')).toBeNull();
  });

  it('carries the currency the expectation was written in', () => {
    const currency = (ctc: string) =>
      buildCandidateContext(profile({ application: { expectedCtc: ctc } })).expectedCurrency;
    expect(currency('20 LPA')).toBe('INR');
    expect(currency('$150k')).toBe('USD');
    expect(currency('150000')).toBeNull();
  });

  it('carries the currency attached to the structured minimum salary', () => {
    const ctx = buildCandidateContext(
      profile({
        preferences: { minSalary: 1_800_000, minSalaryCurrency: 'INR' },
        application: { expectedCtc: '' },
      }),
    );
    expect(ctx.minSalary).toBe(1_800_000);
    expect(ctx.minSalaryCurrency).toBe('INR');
    expect(ctx.expectedSalary).toBeNull();
  });
});

describe('buildCandidateContext — years of experience', () => {
  const years = (entered: number | null, fromResume: number | null) =>
    buildCandidateContext(
      profile({
        application: { yearsOfExperience: entered },
        derived: derived({ yearsOfExperience: fromResume }),
      }),
    ).yearsOfExperience;

  it('prefers the figure the user typed', () => {
    // They edited the form after seeing the parse, so they had the last word.
    expect(years(6, 4)).toBe(6);
  });

  it('falls back to the resume when the field is unknown', () => {
    expect(years(null, 4)).toBe(4);
  });

  it('preserves an explicit zero rather than replacing it with the resume estimate', () => {
    expect(years(0, 4)).toBe(0);
  });

  it('remains unknown when neither source has evidence', () => {
    expect(years(null, null)).toBeNull();
  });

  it('preserves a resume-derived zero as known evidence', () => {
    expect(years(null, 0)).toBe(0);
  });
});

describe('buildCandidateContext — home location', () => {
  it('comes from the profile, not the resume parse', () => {
    const ctx = buildCandidateContext(
      profile({
        candidate: { location: '  Hyderabad, India  ' },
        derived: derived({ location: 'Chennai' }),
      }),
    );
    expect(ctx.homeLocation).toBe('Hyderabad, India');
  });
  // The narrowing of MatchableProfile['application'] (see types.ts) must not
  // break the property its own doc comment promises: "`Profile` satisfies this
  // structurally, so the API can pass a stored profile straight through." The
  // stored profile carries currentCtc and noticePeriodDays, which the engine
  // never reads — a wider object must still be accepted. Excess-property
  // checking only applies to inline literals, so this passes through a variable
  // exactly as the API does, which is the shape that actually ships.
  it('accepts a stored profile carrying fields the engine does not consume', () => {
    const stored = {
      candidate: { location: 'Hyderabad, India' },
      preferences: {
        titles: ['Full Stack Software Engineer'],
        techStack: ['React'],
        locations: [],
        remoteOnly: false,
        minSalary: null,
        minSalaryCurrency: null,
        employmentTypes: ['fulltime' as const],
        excludeKeywords: [],
        excludeCompanies: [],
        preferredIndustries: [],
      },
      application: {
        currentCtc: '14 LPA',
        expectedCtc: '20 LPA',
        noticePeriodDays: 60,
        availabilityStatus: 'notice_period' as const,
        preferredContactMethod: 'phone' as const,
        willingToRelocate: true,
        yearsOfExperience: 4,
      },
      derived: null,
    };
    const ctx = buildCandidateContext(stored);
    // Paired positive: it did not merely compile, it produced the right values
    // from the three fields the engine does consume.
    expect(ctx.expectedSalary).toBe(2_000_000);
    expect(ctx.willingToRelocate).toBe(true);
    expect(ctx.yearsOfExperience).toBe(4);
    expect(ctx).not.toHaveProperty('availabilityStatus');
    expect(ctx).not.toHaveProperty('preferredContactMethod');
  });
});

describe('buildCandidateContext invalid numbers', () => {
  it('reads invalid years and salary floors as unknown', () => {
    const ctx = buildCandidateContext(
      profile({
        preferences: { minSalary: Number.NaN },
        application: { yearsOfExperience: Number.POSITIVE_INFINITY, expectedCtc: '' },
      }),
    );
    expect(ctx.yearsOfExperience).toBeNull();
    expect(ctx.minSalary).toBeNull();
    expect(ctx.expectedSalary).toBeNull();
  });
});

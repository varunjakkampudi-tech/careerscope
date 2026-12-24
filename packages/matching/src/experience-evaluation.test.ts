/**
 * 7.03 extraction/calibration evaluation: a hand-labelled corpus of
 * synthetic postings (no provider data) measuring exact experience-band
 * accuracy for `extractYears`, plus calibration floors for
 * `scoreExperience`. Thresholds are regression floors, not a claim about
 * live postings: representative live quality stays unmeasured while
 * providers are gated (same honest limit as the 7.08 evaluation).
 */
import { describe, expect, it } from 'vitest';
import { extractYears } from './demands.js';
import { scoreExperience } from './dimensions.js';
import type { CandidateContext, JobDemands } from '@careerscope/shared';

interface Labelled {
  body: string;
  min: number | null;
  max: number | null;
}

const corpus: Labelled[] = [
  { body: '3-5 years of experience', min: 3, max: 5 },
  { body: '5 to 8 years of experience required', min: 5, max: 8 },
  { body: '7+ years of experience', min: 7, max: null },
  { body: 'Minimum 4 years of experience', min: 4, max: null },
  { body: 'At least 3 years of professional experience', min: 3, max: null },
  { body: '4 years or more of experience', min: 4, max: null },
  { body: 'Up to 5 years of experience', min: null, max: 5 },
  { body: 'Maximum 3 years of experience', min: null, max: 3 },
  { body: 'Experience: 2-4 years', min: 2, max: 4 },
  { body: 'Experience required: 0-1 years', min: 0, max: 1 },
  { body: '6 months to 2 years of experience', min: 0.5, max: 2 },
  { body: '18 months of experience', min: 1.5, max: null },
  { body: 'Minimum experience: 6 months', min: 0.5, max: null },
  { body: '1 year 6 months of experience', min: 1.5, max: null },
  { body: 'three to five years of experience', min: 3, max: 5 },
  { body: 'five years of experience', min: 5, max: null },
  { body: 'Minimum 5 years of experience, maximum 8 years', min: 5, max: 8 },
  { body: '10+ years experience in distributed systems', min: 10, max: null },
  // An overall/total floor outranks a skill-specific mention before it.
  { body: '2 years of React experience and 5 years of overall experience', min: 5, max: null },
  { body: '3 years of total experience building web apps', min: 3, max: null },
  // Non-asks must stay silent: contracts, notice, probation, company age.
  { body: 'We offer a 2 year contract. 3-5 years of experience required.', min: 3, max: 5 },
  { body: 'Notice period is 3 months. Experience: 4+ years.', min: 4, max: null },
  { body: 'Probation is 6 months for this role.', min: null, max: null },
  { body: 'Founded 10 years ago, we build payment tools.', min: null, max: null },
  { body: 'No experience required for this internship.', min: null, max: null },
];

describe('7.03 experience extraction evaluation', () => {
  it('reads the labelled band exactly for the whole synthetic corpus', () => {
    const misses = corpus.filter(({ body, min, max }) => {
      const band = extractYears(body);
      return band.min !== min || band.max !== max;
    });
    // Regression floor: every labelled case, including the non-asks.
    expect(misses).toEqual([]);
    expect(corpus.length).toBeGreaterThanOrEqual(24);
  });
});

function demands(minYears: number | null, maxYears: number | null): JobDemands {
  return { minYears, maxYears } as JobDemands;
}

function candidate(yearsOfExperience: number | null): CandidateContext {
  return { yearsOfExperience } as CandidateContext;
}

describe('7.03 experience score calibration', () => {
  it('scores inside the band at 1 with the displayed reason', () => {
    const result = scoreExperience(demands(3, 5), candidate(4));
    expect(result.score).toBe(1);
    expect(result.reason).toBe('Your 4 years sit inside the 3–5 year ask');
  });

  it('decreases monotonically below the minimum and reaches 0 four years short', () => {
    const scores = [3, 2, 1, 0].map(
      (years) => scoreExperience(demands(3, 5), candidate(years)).score,
    );
    expect(scores).toEqual([1, 0.75, 0.5, 0.25]);
    expect(scoreExperience(demands(5, null), candidate(1)).score).toBe(0);
  });

  it('penalises above the ceiling less than below the floor', () => {
    const above = scoreExperience(demands(3, 5), candidate(7)).score;
    const below = scoreExperience(demands(3, 5), candidate(1)).score;
    expect(above).toBeGreaterThan(below);
    expect(above).toBeGreaterThanOrEqual(0.5);
  });

  it('stays neutral when the posting is silent or the candidate years are unknown', () => {
    expect(scoreExperience(demands(null, null), candidate(4)).score).toBe(0.7);
    expect(scoreExperience(demands(3, 5), candidate(null)).score).toBe(0.7);
  });
});

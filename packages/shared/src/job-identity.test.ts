import { describe, expect, it } from 'vitest';
import {
  canonicalCompany,
  canonicalLocation,
  canonicalTitle,
  jobIdentityKey,
} from './job-identity.js';
import { educationLevelOf } from './education.js';
import { matchBreakdownSchema, preferencesSchema } from './schemas.js';

describe('canonical job identity (9.12)', () => {
  it('folds decoration, legal suffixes and city aliases', () => {
    expect(canonicalTitle('Backend Engineer (Remote) [India]')).toBe('backend engineer');
    expect(canonicalCompany('Acme Technologies Pvt. Ltd.')).toBe('acme');
    expect(canonicalLocation('Bengaluru, Karnataka, India')).toBe('bangalore');
    expect(jobIdentityKey('Engineer', 'Acme Pvt Ltd', 'Bengaluru')).toBe(
      jobIdentityKey('Engineer', 'Acme', 'Bangalore'),
    );
  });
});

describe('education level only (7.04)', () => {
  it('returns the highest level and nothing else', () => {
    expect(educationLevelOf(['B.Tech, Example Institute', 'M.Tech, Other Institute'])).toBe(
      'master',
    );
    expect(educationLevelOf(['High school diploma'])).toBe('secondary');
    expect(educationLevelOf(['Completed coursework'])).toBeNull();
    expect(educationLevelOf([])).toBeNull();
  });
});

describe('legacy v2 breakdown and preferred industries', () => {
  it('parses a seven-dimension breakdown with weight-0 new dimensions', () => {
    const dim = { score: 0.5, weight: 0.1, reason: 'x' };
    const parsed = matchBreakdownSchema.parse({
      scoringVersion: 'deterministic-v2',
      score: 0.5,
      heuristicScore: 0.5,
      dimensions: {
        skills: dim,
        title: dim,
        seniority: dim,
        experience: dim,
        location: dim,
        compensation: dim,
        recency: dim,
      },
      matchedSkills: [],
      missingSkills: [],
      confidence: 'high',
    });
    expect(parsed.dimensions.education.weight).toBe(0);
    // Breakdowns stored before the 7.08 emphasis split parse with empty splits.
    expect(parsed.matchedRequiredSkills).toEqual([]);
    expect(parsed.missingPreferredSkills).toEqual([]);
    expect(parsed.dimensions.industry.weight).toBe(0);
    expect(parsed.dimensions.education.reason).toMatch(/earlier scoring version/);
  });

  it('preferredIndustries is an enum capped at 12 and unique', () => {
    const base = { titles: ['Engineer'], techStack: ['React'] };
    expect(preferencesSchema.parse(base).preferredIndustries).toEqual([]);
    expect(
      preferencesSchema.safeParse({ ...base, preferredIndustries: ['finance', 'finance'] }).success,
    ).toBe(false);
    expect(preferencesSchema.safeParse({ ...base, preferredIndustries: ['space'] }).success).toBe(
      false,
    );
  });
});

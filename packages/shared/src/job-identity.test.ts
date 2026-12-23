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

  it('reads dotted degree abbreviations followed by ordinary words', () => {
    expect(educationLevelOf(['B.E. in Computer Science'])).toBe('bachelor');
    expect(educationLevelOf(['M.E. in Computer Science'])).toBe('master');
    expect(educationLevelOf(['B.A. in Economics'])).toBe('bachelor');
    expect(educationLevelOf(['M.A. in Economics'])).toBe('master');
    expect(educationLevelOf(['B.E., Example Institute', 'M.E., Other Institute'])).toBe('master');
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

describe('canonical identity in any script', () => {
  it('keeps Telugu/Hindi/accented names distinct instead of erasing them', () => {
    expect(canonicalCompany('తెలుగు టెక్')).toBe('తెలుగు టెక్');
    expect(canonicalCompany('हिंदी टेक')).toBe('हिंदी टेक');
    expect(canonicalCompany('Société Générale')).toBe('société générale');
    expect(canonicalLocation('हैदराबाद, तेलंगाना')).toBe('हैदराबाद');
    expect(jobIdentityKey('Engineer', 'తెలుగు', 'Remote', true)).not.toBe(
      jobIdentityKey('Engineer', 'हिंदी', 'Remote', true),
    );
  });
  it('a name of only generic words never keys as empty', () => {
    expect(canonicalCompany('India Technologies')).toBe('india technologies');
    expect(canonicalCompany('Labs')).toBe('labs');
    expect(canonicalCompany('India Technologies')).not.toBe(canonicalCompany('Labs'));
    expect(canonicalTitle('(Remote)')).toBe('remote');
  });
});

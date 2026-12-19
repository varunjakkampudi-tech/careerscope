import { describe, expect, it } from 'vitest';
import {
  careerInsights,
  compensationBreakdown,
  salaryFreshness,
  skillGapSummary,
} from './compensation.js';
import type { Salary } from './schemas.js';

const salary = (over: Partial<Salary> = {}): Salary => ({
  raw: null,
  min: null,
  max: null,
  currency: 'INR',
  period: 'year',
  annualMin: null,
  annualMax: null,
  ...over,
});

describe('compensationBreakdown (15.03)', () => {
  it('annualises same-currency components and totals them', () => {
    const result = compensationBreakdown([
      { kind: 'base', min: 100000, max: 120000, currency: 'INR', period: 'month' },
      { kind: 'bonus', min: 200000, max: 200000, currency: 'INR', period: 'year' },
      { kind: 'equity', min: null, max: null, currency: 'INR', period: null, raw: 'ESOPs' },
    ]);
    expect(result.rows[0]?.annualMin).toBe(1200000);
    expect(result.totalKnown).toBe(false); // equity unquantified: no invented total
  });
  it('refuses cross-currency totals', () => {
    const result = compensationBreakdown([
      { kind: 'base', min: 10, max: 10, currency: 'INR', period: 'year' },
      { kind: 'bonus', min: 1, max: 1, currency: 'USD', period: 'year' },
    ]);
    expect(result.totalAnnualMin).toBeNull();
  });
});

describe('salaryFreshness (15.05)', () => {
  const now = Date.parse('2026-12-19T00:00:00Z');
  it('labels current, ageing, stale and undisclosed honestly', () => {
    expect(salaryFreshness(salary({ annualMax: 10 }), '2026-12-10T00:00:00Z', now).confidence).toBe(
      'current',
    );
    expect(salaryFreshness(salary({ annualMax: 10 }), '2026-10-01T00:00:00Z', now).confidence).toBe(
      'ageing',
    );
    expect(salaryFreshness(salary({ annualMax: 10 }), '2026-01-01T00:00:00Z', now).confidence).toBe(
      'stale',
    );
    expect(salaryFreshness(salary(), '2026-12-10T00:00:00Z', now).label).toBe(
      'Salary not disclosed',
    );
    expect(salaryFreshness(salary({ annualMax: 10 }), null, now).confidence).toBe('unknown');
  });
});

describe('skillGapSummary (15.11) and careerInsights (15.12)', () => {
  it('aggregates missing skills with shares', () => {
    const gaps = skillGapSummary([
      { missingSkills: ['TypeScript', 'SQL'] },
      { missingSkills: ['typescript'] },
      {},
    ]);
    expect(gaps[0]).toEqual({ skill: 'TypeScript', postings: 2, share: 2 / 3 });
  });
  it('median only within one currency, with honest scope note', () => {
    const insights = careerInsights({
      applications: [{ status: 'applied' }, { status: 'applied' }, { status: 'interviewing' }],
      postings: [
        { salary: salary({ annualMax: 100 }) },
        { salary: salary({ annualMax: 300 }) },
        { salary: salary() },
      ],
    });
    expect(insights.medianAnnualDisclosed).toBe(200);
    expect(insights.salaryDisclosureShare).toBe(2 / 3);
    expect(insights.note).toContain('not a market benchmark');
    const mixed = careerInsights({
      applications: [],
      postings: [
        { salary: salary({ annualMax: 100 }) },
        { salary: salary({ annualMax: 5, currency: 'USD' }) },
      ],
    });
    expect(mixed.medianAnnualDisclosed).toBeNull();
  });
});

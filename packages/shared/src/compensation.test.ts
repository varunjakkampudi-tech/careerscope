import { describe, expect, it } from 'vitest';
import {
  careerInsights,
  compensationBreakdown,
  compensationBreakdownLabel,
  salaryFreshness,
  skillGapSummary,
  statedBenefits,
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
  it('keeps a stated equity percentage quantified but never annualised or totalled', () => {
    const components = [
      { kind: 'base' as const, min: 211400, max: 290600, currency: 'USD', period: 'year' as const },
      {
        kind: 'equity' as const,
        min: 0.1,
        max: 0.2,
        currency: null,
        period: null,
        unit: 'percent' as const,
      },
    ];
    const result = compensationBreakdown(components);
    expect(result.rows[1]).toMatchObject({ percent: true, quantified: true, annualMin: null });
    expect(result.totalKnown).toBe(false);
    expect(result.totalAnnualMin).toBeNull();
    const label = compensationBreakdownLabel(components, {
      base: 'Base',
      bonus: 'Bonus',
      equity: 'Equity',
      other: 'Other compensation',
      notQuantified: 'not quantified',
      perYear: 'per year',
      total: 'Total stated compensation',
    });
    expect(label).toBe('Base: 211400–290600 USD per year · Equity: 0.1–0.2%');
  });
  it('shows ranges and a total only when every component sums in one currency', () => {
    const label = compensationBreakdownLabel(
      [
        { kind: 'base', min: 100000, max: 120000, currency: 'INR', period: 'month' },
        { kind: 'bonus', min: 200000, max: 200000, currency: 'INR', period: 'year' },
        { kind: 'equity', min: null, max: null, currency: null, period: null, raw: 'ESOPs' },
      ],
      {
        base: 'Base',
        bonus: 'Bonus',
        equity: 'Equity',
        other: 'Other compensation',
        notQuantified: 'not quantified',
        perYear: 'per year',
        total: 'Total stated compensation',
      },
    );
    expect(label).toBe(
      'Base: 1200000–1440000 INR per year · Bonus: 200000 INR per year · Equity: not quantified (ESOPs)',
    );
    const totalled = compensationBreakdownLabel(
      [
        { kind: 'base', min: 100, max: 120, currency: 'USD', period: 'year' },
        { kind: 'bonus', min: 10, max: 20, currency: 'USD', period: 'year' },
      ],
      {
        base: 'Base',
        bonus: 'Bonus',
        equity: 'Equity',
        other: 'Other compensation',
        notQuantified: 'not quantified',
        perYear: 'per year',
        total: 'Total stated compensation',
      },
    );
    expect(totalled).toContain('Total stated compensation: 110–140 USD per year');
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
  it('treats equity-only disclosure as disclosed, never as a base salary (Batch 133)', () => {
    const equityOnly = salary({
      components: [
        { kind: 'equity', min: 0.1, max: 0.5, currency: null, period: null, unit: 'percent' },
      ],
    });
    const fresh = salaryFreshness(equityOnly, '2026-12-10T00:00:00Z', now);
    expect(fresh.disclosed).toBe(true);
    expect(fresh.confidence).toBe('current');
    const insights = careerInsights({
      applications: [],
      postings: [
        { salary: equityOnly },
        { salary: salary({ annualMax: 300 }) },
        { salary: salary() },
      ],
    });
    expect(insights.salaryDisclosedPostings).toBe(2);
    expect(insights.medianAnnualDisclosed).toBe(300);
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

describe('statedBenefits (7.07)', () => {
  it('names only benefits the posting explicitly states', () => {
    expect(
      statedBenefits(
        'We offer health insurance, provident fund, gratuity and paid leave. ' +
          'A learning budget and remote allowance are included.',
      ),
    ).toEqual([
      'health insurance',
      'provident fund',
      'gratuity',
      'paid leave',
      'learning budget',
      'remote allowance',
    ]);
    expect(statedBenefits('Great culture and competitive pay.')).toEqual([]);
    expect(statedBenefits('')).toEqual([]);
  });
});

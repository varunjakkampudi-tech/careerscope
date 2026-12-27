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
  it('never totals a component whose currency is unknown into a known currency', () => {
    const result = compensationBreakdown([
      { kind: 'base', min: 100, max: 120, currency: 'USD', period: 'year' },
      { kind: 'bonus', min: 10, max: 20, currency: null, period: 'year' },
    ]);
    expect(result.totalKnown).toBe(false);
    expect(result.totalAnnualMin).toBeNull();
    expect(result.totalAnnualMax).toBeNull();
    expect(result.currency).toBeNull();
  });

  it('keeps one-sided total bounds null instead of copying the stated side', () => {
    const minOnly = compensationBreakdown([
      { kind: 'base', min: 100, max: null, currency: 'USD', period: 'year' },
      { kind: 'bonus', min: 10, max: 20, currency: 'USD', period: 'year' },
    ]);
    expect(minOnly.totalAnnualMin).toBe(110);
    expect(minOnly.totalAnnualMax).toBeNull();
    expect(minOnly.totalKnown).toBe(false);
    const maxOnly = compensationBreakdown([
      { kind: 'base', min: null, max: 120, currency: 'USD', period: 'year' },
      { kind: 'bonus', min: 10, max: 20, currency: 'USD', period: 'year' },
    ]);
    expect(maxOnly.totalAnnualMin).toBeNull();
    expect(maxOnly.totalAnnualMax).toBe(140);
    expect(maxOnly.totalKnown).toBe(false);
  });

  it('orders reversed bounds and drops invalid bounds instead of summing them', () => {
    const result = compensationBreakdown([
      { kind: 'base', min: 120, max: 100, currency: 'USD', period: 'year' },
      { kind: 'bonus', min: -10, max: Number.POSITIVE_INFINITY, currency: 'USD', period: 'year' },
    ]);
    expect(result.rows[0]).toMatchObject({ min: 100, max: 120, annualMin: 100, annualMax: 120 });
    expect(result.rows[1]).toMatchObject({ min: null, max: null, quantified: false });
    expect(result.totalKnown).toBe(false);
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
    // A future observation date is a recording error, never "seen today".
    const future = salaryFreshness(salary({ annualMax: 10 }), '2027-01-01T00:00:00Z', now);
    expect(future.confidence).toBe('unknown');
    expect(future.ageDays).toBeNull();
    expect(future.label).toContain('in the future');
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
  it('de-duplicates case variants within one posting so share never exceeds 1', () => {
    const gaps = skillGapSummary([
      { missingSkills: ['React', 'react', ' REACT '] },
      { missingSkills: ['SQL'] },
    ]);
    expect(gaps[0]).toEqual({ skill: 'React', postings: 1, share: 0.5 });
    expect(gaps.every((gap) => gap.share <= 1)).toBe(true);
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
  it('median uses range midpoints and excludes zero or reversed figures', () => {
    const insights = careerInsights({
      applications: [],
      postings: [
        { salary: salary({ annualMin: 100, annualMax: 300 }) }, // midpoint 200
        { salary: salary({ annualMin: 500, annualMax: 100 }) }, // reversed: excluded
        { salary: salary({ annualMax: 0 }) }, // zero: disclosed, not a figure
        { salary: salary({ annualMin: 400 }) },
      ],
    });
    expect(insights.medianAnnualDisclosed).toBe(300);
    expect(insights.salaryDisclosedPostings).toBe(4);
  });
});

describe('careerInsights currency honesty', () => {
  it('never counts an unknown-currency posting in a named-currency median', () => {
    const insights = careerInsights({
      applications: [],
      postings: [
        { salary: salary({ annualMax: 100 }) },
        { salary: salary({ annualMax: 300 }) },
        { salary: salary({ annualMax: 100_000, currency: null }) },
      ],
    });
    expect(insights.medianAnnualDisclosed).toBe(200);
    expect(insights.medianCurrency).toBe('INR');
    expect(insights.salaryDisclosedPostings).toBe(3);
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
  it('a denied benefit is not a stated benefit', () => {
    expect(
      statedBenefits('No health insurance. Paid leave is not provided. Without gratuity.'),
    ).toEqual([]);
    // A denial does not erase a genuine statement elsewhere, and
    // "no-cost" is an offer, not a denial.
    expect(
      statedBenefits('No health insurance for contractors. Employees get health insurance.'),
    ).toEqual(['health insurance']);
    expect(statedBenefits('No-cost health insurance and paid leave.')).toEqual([
      'health insurance',
      'paid leave',
    ]);
  });
});

describe('slice B regressions — benefit negation scope', () => {
  it('a negation in a previous clause does not deny a stated benefit', () => {
    expect(
      statedBenefits('No experience required. Health insurance and gratuity provided.'),
    ).toEqual(expect.arrayContaining(['health insurance', 'gratuity']));
    expect(statedBenefits('This is not a contract role, health insurance provided.')).toContain(
      'health insurance',
    );
  });

  it('a denied list denies every benefit in it', () => {
    expect(statedBenefits('No health insurance or gratuity is provided.')).toEqual([]);
    expect(statedBenefits('Health insurance, not included. Paid leave, not available.')).toEqual(
      [],
    );
    // The same benefits stated positively still count.
    expect(statedBenefits('Health insurance and gratuity provided.')).toEqual(
      expect.arrayContaining(['health insurance', 'gratuity']),
    );
  });
});

describe('slice B regressions — annualised overflow', () => {
  it('treats an overflowing annualised bound as unknown, never infinite', () => {
    const result = compensationBreakdown([
      { kind: 'base', min: 1e308, max: 1e308, currency: 'INR', period: 'hour' },
    ]);
    expect(result.rows[0]?.annualMin).toBeNull();
    expect(result.totalAnnualMin).toBeNull();
    expect(result.totalKnown).toBe(false);
  });

  it('treats an overflowing component total as unknown', () => {
    const result = compensationBreakdown([
      { kind: 'base', min: 1e308, max: 1e308, currency: 'INR', period: 'year' },
      { kind: 'bonus', min: 1e308, max: 1e308, currency: 'INR', period: 'year' },
    ]);
    expect(result.totalAnnualMin).toBeNull();
    expect(result.totalKnown).toBe(false);
  });
});

describe('stage 7.07 denied-benefit comma regressions', () => {
  it('a denied comma list denies every benefit in it', () => {
    expect(statedBenefits('No health insurance, gratuity or paid leave.')).toEqual([]);
    expect(statedBenefits('Without health insurance, gratuity and paid leave.')).toEqual([]);
    // A negation about something else before a comma does not deny the benefit.
    expect(statedBenefits('No experience required, health insurance provided.')).toContain(
      'health insurance',
    );
    expect(statedBenefits('Health insurance, gratuity and paid leave provided.')).toEqual([
      'health insurance',
      'gratuity',
      'paid leave',
    ]);
  });
});

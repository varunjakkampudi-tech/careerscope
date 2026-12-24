import { describe, expect, it } from 'vitest';
import {
  daysSince,
  formatAnnual,
  formatRelativeDate,
  formatSalary,
  formatSalaryLabel,
  parseCompensation,
} from './format.js';

describe('parseCompensation', () => {
  it('reads Indian lakh notation as an annual figure', () => {
    expect(parseCompensation('14 LPA')).toMatchObject({
      currency: 'INR',
      period: 'year',
      annualMin: 1_400_000,
      annualMax: 1_400_000,
    });
    expect(parseCompensation('7.1 LPA').annualMin).toBe(710_000);
  });

  it('applies a trailing unit to both ends of a bare range', () => {
    // "12-18 LPA" leaves the 12 without a unit — it must still become 12 lakh,
    // not 12 rupees. Getting this wrong understates a salary 100,000x.
    expect(parseCompensation('12-18 LPA')).toMatchObject({
      annualMin: 1_200_000,
      annualMax: 1_800_000,
    });
    expect(parseCompensation('6-9 Lacs P.A.')).toMatchObject({
      annualMin: 600_000,
      annualMax: 900_000,
    });
  });

  it('handles crore', () => {
    expect(parseCompensation('1.2 Cr')).toMatchObject({
      currency: 'INR',
      min: 12_000_000,
      annualMin: null,
    });
  });

  it('annualises non-yearly periods', () => {
    expect(parseCompensation('₹80,000/month').annualMin).toBe(960_000);
    expect(parseCompensation('$50 per hour').annualMin).toBe(104_000);
  });

  it('reads western formats', () => {
    expect(parseCompensation('$120k - $150k')).toMatchObject({
      currency: 'USD',
      period: null,
      annualMin: null,
      annualMax: null,
    });
    expect(parseCompensation('$95,000 - $120,000 a year')).toMatchObject({
      currency: 'USD',
      period: 'year',
      annualMin: 95_000,
      annualMax: 120_000,
    });
  });

  it('does not read currency codes inside ordinary words', () => {
    // "hours" contains "rs", "years" contains "rs", "europe" contains "eur".
    expect(parseCompensation('$50 an hour, 40 hours/week')).toMatchObject({
      currency: 'USD',
      period: 'hour',
      annualMin: 104_000,
      annualMax: 104_000,
    });
    expect(parseCompensation('$120k for 2 years')).toMatchObject({
      currency: 'USD',
      annualMin: null,
    });
    expect(parseCompensation('120000 based in europe').currency).toBeNull();
    expect(parseCompensation('90000 eur').currency).toBe('EUR');
  });

  it('reads Indian rupee spellings', () => {
    expect(parseCompensation('Rs. 12,00,000')).toMatchObject({
      currency: 'INR',
      min: 1_200_000,
      annualMin: null,
    });
    expect(parseCompensation('₹18 LPA')).toMatchObject({
      currency: 'INR',
      annualMin: 1_800_000,
    });
  });

  it('only treats a unit as a unit when it ends at a word boundary', () => {
    // "6 months" must not become 6,000,000 through the `m` unit.
    expect(parseCompensation('$50/hour 6 months contract')).toMatchObject({
      currency: 'USD',
      period: 'hour',
      annualMin: 104_000,
      annualMax: 104_000,
    });
    expect(parseCompensation('$2m')).toMatchObject({ min: 2_000_000, annualMin: null });
    expect(parseCompensation('$2 million')).toMatchObject({ min: 2_000_000, annualMin: null });
    expect(parseCompensation('6 months').annualMin).toBeNull();
  });

  it('returns nulls for undisclosed pay rather than zero', () => {
    for (const text of ['', null, undefined, 'Not disclosed', 'Competitive', 'Negotiable']) {
      expect(parseCompensation(text).annualMin).toBeNull();
    }
  });

  it('does not infer an annual period from a bare amount', () => {
    expect(parseCompensation('$120k').annualMin).toBeNull();
  });

  it('never turns a percentage component into a salary bound', () => {
    // The 10% bonus must not become a 10-lakh floor via the trailing unit.
    expect(parseCompensation('₹12-18 LPA + 10% bonus')).toMatchObject({
      annualMin: 1_200_000,
      annualMax: 1_800_000,
    });
    expect(parseCompensation('$120k-$150k + 0.1% equity')).toMatchObject({
      min: 120_000,
      max: 150_000,
    });
    expect(parseCompensation('Equity only: 1-2%').min).toBeNull();
    expect(parseCompensation('20% hike on current CTC').min).toBeNull();
  });

  it('never turns experience, band or level numbers into salary bounds', () => {
    expect(parseCompensation('₹12-18 LPA for 3-5 years experience')).toMatchObject({
      annualMin: 1_200_000,
      annualMax: 1_800_000,
    });
    expect(parseCompensation('Band 5: 18 LPA').annualMin).toBe(1_800_000);
    expect(parseCompensation('Level 6, $180k per year').annualMin).toBe(180_000);
    expect(parseCompensation('3-5 years experience').min).toBeNull();
  });

  it('does not sum or range across stated components', () => {
    // Base is the salary; variable/bonus/in-hand figures are other facts.
    expect(parseCompensation('12 LPA + 2 LPA variable')).toMatchObject({
      annualMin: 1_200_000,
      annualMax: 1_200_000,
    });
    expect(parseCompensation('18 LPA (12 fixed + 6 variable)').annualMin).toBe(1_800_000);
    expect(parseCompensation('15 LPA CTC (in-hand 90k/month)')).toMatchObject({
      period: 'year',
      annualMin: 1_500_000,
      annualMax: 1_500_000,
    });
    expect(parseCompensation('$120k base + $30k bonus per year')).toMatchObject({
      min: 120_000,
      max: 120_000,
      period: null,
      annualMin: null,
    });
  });

  it('annualises with the period belonging to the amount, not another component', () => {
    expect(parseCompensation('₹80,000 per month + ₹2,00,000 annual bonus')).toMatchObject({
      period: 'month',
      annualMin: 960_000,
      annualMax: 960_000,
    });
    expect(parseCompensation('₹18,00,000 per annum (₹1,50,000 per month)')).toMatchObject({
      period: 'year',
      annualMin: 1_800_000,
      annualMax: 1_800_000,
    });
  });

  it('keeps one-sided bounds one-sided', () => {
    expect(parseCompensation('Up to 18 LPA')).toMatchObject({
      min: null,
      annualMin: null,
      annualMax: 1_800_000,
    });
    expect(parseCompensation('18 LPA onwards')).toMatchObject({
      annualMin: 1_800_000,
      annualMax: null,
      max: null,
    });
    expect(parseCompensation('12+ LPA')).toMatchObject({
      annualMin: 1_200_000,
      annualMax: null,
    });
    expect(parseCompensation('From ₹12 LPA').annualMax).toBeNull();
  });

  it('keeps one-sided bounds one-sided in every position postings state them', () => {
    // Each of these read as an exact figure before, inventing the bound
    // the posting never stated ("whole range meets" for a ceiling).
    for (const text of [
      'Maximum of 18 LPA',
      '18 LPA maximum',
      '18 LPA max',
      '<=18 LPA',
      '≤18 LPA',
      'Under 18 LPA',
      '18 LPA or less',
    ]) {
      expect(parseCompensation(text), text).toMatchObject({
        min: null,
        annualMin: null,
        annualMax: 1_800_000,
      });
    }
    for (const text of [
      'Minimum of 12 LPA',
      '12 LPA minimum',
      '12 LPA min',
      '12 LPA or more',
      '>=12 LPA',
      '≥12 LPA',
      'Starting from 12 LPA',
      'No less than 12 LPA',
    ]) {
      expect(parseCompensation(text), text).toMatchObject({
        max: null,
        annualMin: 1_200_000,
        annualMax: null,
      });
    }
  });

  it('never reads a labelled component stated first as the headline salary', () => {
    expect(parseCompensation('Bonus: 2 LPA, Base: 12 LPA').annualMin).toBe(1_200_000);
    expect(parseCompensation('Variable pay 3 LPA; fixed 12 LPA').annualMin).toBe(1_200_000);
    expect(parseCompensation('Equity worth 5 LPA, salary 12 LPA').annualMin).toBe(1_200_000);
    expect(parseCompensation('2 LPA bonus, 12 LPA base').annualMin).toBe(1_200_000);
    // Component-only wording states no base figure at all.
    expect(parseCompensation('Bonus: 2 LPA')).toMatchObject({ min: null, annualMin: null });
    // A headline figure that merely mentions a component stays the salary.
    expect(parseCompensation('12 LPA including bonus').annualMin).toBe(1_200_000);
    expect(parseCompensation('Salary including bonus: 18 LPA').annualMin).toBe(1_800_000);
    expect(parseCompensation('CTC: 18 LPA (fixed 12 LPA + variable 6 LPA)').annualMin).toBe(
      1_800_000,
    );
  });

  it('reads per-annum, crore plurals, thousands and other currency codes', () => {
    expect(parseCompensation('₹6-8 lakh per annum')).toMatchObject({
      period: 'year',
      annualMin: 600_000,
      annualMax: 800_000,
    });
    expect(parseCompensation('1.2-1.5 Cr per annum').annualMax).toBe(15_000_000);
    expect(parseCompensation('2 crores per annum').annualMin).toBe(20_000_000);
    expect(parseCompensation('120 thousand per year').annualMin).toBe(120_000);
    expect(parseCompensation('AED 15,000 per month')).toMatchObject({
      currency: 'AED',
      annualMin: 180_000,
    });
    expect(parseCompensation('Rs 50k pm')).toMatchObject({
      currency: 'INR',
      period: 'month',
      annualMin: 600_000,
    });
  });

  it('does not read biweekly or semi-monthly as weekly or monthly', () => {
    expect(parseCompensation('biweekly $4000')).toMatchObject({ period: null, annualMin: null });
    expect(parseCompensation('$4000 every two weeks').annualMin).toBeNull();
  });

  it('does not multiply a bound that is already a full amount', () => {
    expect(parseCompensation('₹50,000-70k per month')).toMatchObject({
      annualMin: 600_000,
      annualMax: 840_000,
    });
    expect(parseCompensation('$120k-$150,000 per year')).toMatchObject({
      annualMin: 120_000,
      annualMax: 150_000,
    });
    expect(parseCompensation('18-12 LPA')).toMatchObject({
      annualMin: 1_200_000,
      annualMax: 1_800_000,
    });
  });

  it('keeps a stated figure beside competitive or negotiable wording', () => {
    expect(parseCompensation('18 LPA negotiable').annualMin).toBe(1_800_000);
    expect(parseCompensation('Competitive, up to 18 LPA').annualMax).toBe(1_800_000);
    // But an explicit not-disclosed still wins over other numbers.
    expect(parseCompensation('Band 5, salary not disclosed').min).toBeNull();
  });

  it('does not form a range across currencies', () => {
    expect(parseCompensation('$120k - €100k per year')).toMatchObject({
      currency: 'USD',
      annualMin: 120_000,
      annualMax: 120_000,
    });
  });
});

describe('formatSalary', () => {
  it('renders a range', () => {
    const parsed = parseCompensation('12-18 LPA');
    expect(formatSalary({ raw: '12-18 LPA', ...parsed })).toBe('₹12.0 LPA – ₹18.0 LPA');
  });

  it('falls back to the board wording when nothing parsed', () => {
    expect(
      formatSalary({
        raw: 'Depends on experience',
        min: null,
        max: null,
        currency: null,
        period: null,
        annualMin: null,
        annualMax: null,
      }),
    ).toBe('Depends on experience');
  });

  it('labels a known amount whose pay period was not supplied', () => {
    expect(
      formatSalary({
        raw: '$80,000 - $100,000',
        min: 80_000,
        max: 100_000,
        currency: 'USD',
        period: null,
        annualMin: null,
        annualMax: null,
      }),
    ).toBe('$80,000 - $100,000 (pay period not stated)');
  });

  it('shows one-sided ranges as one-sided', () => {
    const upTo = parseCompensation('Up to 18 LPA');
    expect(formatSalary({ raw: 'Up to 18 LPA', ...upTo })).toBe('Up to ₹18.0 LPA');
    const onwards = parseCompensation('18 LPA onwards');
    expect(formatSalary({ raw: '18 LPA onwards', ...onwards })).toBe('₹18.0 LPA+');
  });

  it('says "Not disclosed" when there is nothing at all', () => {
    expect(
      formatSalary({
        raw: null,
        min: null,
        max: null,
        currency: null,
        period: null,
        annualMin: null,
        annualMax: null,
      }),
    ).toBe('Not disclosed');
  });
});

describe('formatAnnual', () => {
  it('uses LPA and Cr for INR', () => {
    expect(formatAnnual(1_400_000, 'INR')).toBe('₹14.0 LPA');
    expect(formatAnnual(15_000_000, 'INR')).toBe('₹1.50 Cr');
  });

  it('uses k and M elsewhere', () => {
    expect(formatAnnual(150_000, 'USD')).toBe('$150k');
    expect(formatAnnual(1_200_000, 'USD')).toBe('$1.2M');
  });
});

describe('relative dates', () => {
  const now = Date.parse('2026-09-05T12:00:00Z');

  it('describes recency in the coarsest sensible unit', () => {
    expect(formatRelativeDate('2026-09-05T11:59:30Z', now)).toBe('Just now');
    expect(formatRelativeDate('2026-09-05T09:00:00Z', now)).toBe('3h ago');
    expect(formatRelativeDate('2026-09-01T12:00:00Z', now)).toBe('4d ago');
    expect(formatRelativeDate('2026-06-05T12:00:00Z', now)).toBe('3mo ago');
  });

  it('is empty for unknown dates', () => {
    expect(formatRelativeDate(null, now)).toBe('');
    expect(formatRelativeDate('not a date', now)).toBe('');
  });

  it('counts whole days', () => {
    expect(daysSince('2026-08-29T12:00:00Z', now)).toBe(7);
    expect(daysSince(null, now)).toBeNull();
  });
});

describe('formatSalaryLabel', () => {
  const disclosed = {
    min: 1_200_000,
    max: 1_800_000,
    currency: 'INR',
    period: 'year' as const,
    annualMin: 1_200_000,
    annualMax: 1_800_000,
    raw: null,
  };
  const undisclosed = {
    min: null,
    max: null,
    currency: null,
    period: null,
    annualMin: null,
    annualMax: null,
    raw: null,
  };

  it('attributes employer-disclosed salary to its source', () => {
    expect(formatSalaryLabel(disclosed, 'Greenhouse')).toBe(
      '₹12.0 LPA – ₹18.0 LPA · Source: Greenhouse (employer-disclosed)',
    );
  });

  it('never attributes or estimates undisclosed salary', () => {
    expect(formatSalaryLabel(undisclosed, 'Greenhouse')).toBe('Salary not disclosed');
  });

  it('shows equity-only disclosure instead of "not disclosed" (Batch 133)', () => {
    const equityOnly = {
      ...undisclosed,
      components: [
        {
          kind: 'equity' as const,
          min: 0.1,
          max: 0.5,
          currency: null,
          period: null,
          unit: 'percent' as const,
        },
      ],
    };
    expect(formatSalaryLabel(equityOnly, 'Ashby')).toBe(
      'Equity: 0.1–0.5% · base salary not disclosed · Source: Ashby (employer-disclosed)',
    );
    const unquantified = {
      ...undisclosed,
      components: [
        {
          kind: 'equity' as const,
          min: null,
          max: null,
          currency: null,
          period: null,
          raw: 'ESOPs',
        },
      ],
    };
    expect(formatSalaryLabel(unquantified, 'Ashby')).toContain(
      'Equity stated (ESOPs), amount not stated',
    );
  });

  it('does not invent a source when none is recorded', () => {
    expect(formatSalaryLabel(disclosed)).toContain('Source not recorded');
    expect(formatSalaryLabel(disclosed, '  ')).toContain('Source not recorded');
  });
});

describe('parseCompensation repeated-period ranges (code-only batch)', () => {
  it('keeps both bounds when the period repeats on each', () => {
    expect(parseCompensation('₹50,000/month - ₹70,000/month')).toMatchObject({
      min: 50000,
      max: 70000,
      period: 'month',
      annualMin: 600000,
      annualMax: 840000,
    });
    expect(parseCompensation('$50/hr - $70/hr')).toMatchObject({
      min: 50,
      max: 70,
      period: 'hour',
    });
    expect(parseCompensation('80,000 per month to 1,00,000 per month')).toMatchObject({
      min: 80000,
      max: 100000,
      period: 'month',
    });
  });
  it('never annualises digit/half-month intervals at double rate', () => {
    for (const s of [
      '50000 every 2 weeks',
      '50000 per 2-week',
      '50000 twice monthly',
      '50000 half-monthly',
    ])
      expect(parseCompensation(s).annualMin, s).toBeNull();
  });
});

describe('slice B regressions — LPA period beside other pay phrases', () => {
  it('annualises a single LPA amount when a quarterly bonus is also stated', () => {
    // LPA states its own period; the quarterly phrase describes the bonus
    // and must not null the salary's annual figure.
    expect(parseCompensation('12 LPA, quarterly bonus')).toMatchObject({
      period: 'year',
      annualMin: 1_200_000,
      annualMax: 1_200_000,
    });
    expect(parseCompensation('quarterly bonus, salary 12 LPA').annualMin).toBe(1_200_000);
    expect(parseCompensation('12-18 LPA, quarterly bonus')).toMatchObject({
      period: 'year',
      annualMin: 1_200_000,
      annualMax: 1_800_000,
    });
  });

  it('still refuses to annualise a genuinely quarterly amount', () => {
    expect(parseCompensation('quarterly $4000')).toMatchObject({
      period: null,
      annualMin: null,
    });
  });
});

import { describe, expect, it } from 'vitest';
import { calculateOffer, compareOffers } from './offer-comparison.js';

describe('calculateOffer', () => {
  it('separates CTC, gross cash and in-hand pay', () => {
    const result = calculateOffer({
      baseSalary: 1_000_000,
      hra: 400_000,
      allowances: 100_000,
      variablePay: 200_000,
      employerPf: 120_000,
      gratuity: 48_000,
      employeePf: 120_000,
      professionalTax: 2_400,
      estimatedAnnualTax: 150_000,
    });
    expect(result.totalCtc).toBe(1_868_000);
    expect(result.fixedCtc).toBe(1_668_000);
    // Employer costs are in CTC but never in gross cash.
    expect(result.grossAnnualCash).toBe(1_700_000);
    expect(result.totalDeductions).toBe(272_400);
    expect(result.estimatedAnnualInHand).toBe(1_427_600);
    expect(result.estimatedMonthlyInHand).toBe(118_966.67);
    expect(result.currency).toBe('INR');
  });

  it('scales variable pay by the explicit payout assumption', () => {
    const result = calculateOffer(
      { baseSalary: 1_000_000, variablePay: 200_000 },
      { variablePayoutPercent: 50 },
    );
    expect(result.expectedVariablePay).toBe(100_000);
    expect(result.grossAnnualCash).toBe(1_100_000);
    // CTC still quotes target variable pay.
    expect(result.totalCtc).toBe(1_200_000);
    expect(result.assumptions.join(' ')).toContain('50%');
  });

  it('labels in-hand as before income tax when tax is not supplied', () => {
    const result = calculateOffer({ baseSalary: 1_000_000 });
    expect(result.estimatedAnnualInHand).toBe(1_000_000);
    expect(result.assumptions.join(' ')).toContain('BEFORE income tax');
  });

  it('keeps joining bonus out of recurring CTC and amortises it explicitly', () => {
    const result = calculateOffer(
      { baseSalary: 1_000_000, joiningBonus: 300_000 },
      { joiningBonusAmortizationYears: 3 },
    );
    expect(result.totalCtc).toBe(1_000_000);
    expect(result.firstYearGrossCash).toBe(1_300_000);
    expect(result.effectiveAnnualCtc).toBe(1_100_000);
  });

  it('rejects negative, non-finite and empty offers', () => {
    expect(() => calculateOffer({ baseSalary: -1 })).toThrow(RangeError);
    expect(() => calculateOffer({ baseSalary: Number.NaN })).toThrow(RangeError);
    expect(() => calculateOffer({ baseSalary: 0 })).toThrow(RangeError);
    expect(() => calculateOffer({ baseSalary: 1 }, { variablePayoutPercent: 201 })).toThrow(
      RangeError,
    );
    expect(() => calculateOffer({ baseSalary: 1 }, { joiningBonusAmortizationYears: 0 })).toThrow(
      RangeError,
    );
  });
});

describe('compareOffers', () => {
  it('reports deltas, percentages and the higher offer', () => {
    const comparison = compareOffers(
      { baseSalary: 1_000_000, estimatedAnnualTax: 100_000 },
      { baseSalary: 1_200_000, employerPf: 100_000, estimatedAnnualTax: 140_000 },
    );
    expect(comparison.ctcDelta).toBe(300_000);
    expect(comparison.ctcDeltaPercent).toBe(30);
    // Higher CTC, but employer PF is not in-hand: monthly delta reflects tax too.
    expect(comparison.monthlyInHandDelta).toBe(13_333.33);
    expect(comparison.higherCtc).toBe('b');
    expect(comparison.higherMonthlyInHand).toBe('b');
  });

  it('reports equality and handles a zero in-hand base', () => {
    const comparison = compareOffers(
      { baseSalary: 500_000, estimatedAnnualTax: 500_000 },
      { baseSalary: 500_000, estimatedAnnualTax: 400_000 },
    );
    expect(comparison.higherCtc).toBe('equal');
    expect(comparison.monthlyInHandDeltaPercent).toBeNull();
    expect(comparison.higherMonthlyInHand).toBe('b');
  });
});

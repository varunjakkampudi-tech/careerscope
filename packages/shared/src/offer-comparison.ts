/**
 * Deterministic offer / CTC comparison calculator.
 *
 * Pure arithmetic over caller-supplied annual components — no tax slabs,
 * rates or statutory rules are baked in, because those change and guessing
 * them would fabricate precision. Income tax is an explicit caller estimate;
 * when it is not supplied the in-hand figure is labelled "before income tax"
 * in `assumptions` instead of silently assuming zero tax is correct.
 *
 * Employer-side CTC components (employer PF, gratuity, employer NPS) count
 * toward CTC but never toward in-hand pay. Employee PF and other deductions
 * reduce in-hand. Variable pay is scaled by an explicit payout assumption.
 */

export interface OfferComponents {
  /** Annual base salary. Required, >= 0. */
  baseSalary: number;
  hra?: number;
  /** Other fixed annual allowances paid in cash. */
  allowances?: number;
  /** Fixed annual bonus paid in cash. */
  fixedBonus?: number;
  /** Target variable pay at 100% payout. */
  variablePay?: number;
  /** One-time joining bonus (first year only, not recurring CTC). */
  joiningBonus?: number;
  /** Employer PF contribution — in CTC, not in-hand. */
  employerPf?: number;
  /** Employer NPS contribution — in CTC, not in-hand. */
  employerNps?: number;
  /** Gratuity accrual — in CTC, not in-hand. */
  gratuity?: number;
  /** Any other employer cost included in the quoted CTC. */
  otherEmployerCost?: number;
  /** Employee PF deducted from pay. */
  employeePf?: number;
  professionalTax?: number;
  otherDeductions?: number;
  /**
   * Caller-estimated annual income tax. Omit when unknown — the result is
   * then explicitly labelled as before income tax.
   */
  estimatedAnnualTax?: number;
}

export interface OfferAssumptions {
  /** Variable-pay payout percentage, 0–200. Defaults to 100. */
  variablePayoutPercent?: number;
  /** Years over which the joining bonus is spread for a like-for-like CTC. Defaults to 1. */
  joiningBonusAmortizationYears?: number;
  /** Currency code carried through for display. Defaults to INR. */
  currency?: string;
}

export interface OfferBreakdown {
  currency: string;
  /** Recurring annual CTC: fixed cash + target variable + employer costs. */
  totalCtc: number;
  /** CTC excluding variable pay. */
  fixedCtc: number;
  /** Variable pay at the assumed payout percentage. */
  expectedVariablePay: number;
  /** Recurring annual cash before deductions (excludes employer costs). */
  grossAnnualCash: number;
  /** Gross cash + joining bonus, first year only. */
  firstYearGrossCash: number;
  /** CTC with the joining bonus amortised over the assumed years. */
  effectiveAnnualCtc: number;
  totalDeductions: number;
  estimatedAnnualInHand: number;
  estimatedMonthlyInHand: number;
  /** Explicit, human-readable assumptions behind every figure above. */
  assumptions: string[];
}

export interface OfferComparison {
  a: OfferBreakdown;
  b: OfferBreakdown;
  /** b − a. */
  ctcDelta: number;
  monthlyInHandDelta: number;
  /** Percentage change from a to b, or null when a is zero. */
  ctcDeltaPercent: number | null;
  monthlyInHandDeltaPercent: number | null;
  higherCtc: 'a' | 'b' | 'equal';
  higherMonthlyInHand: 'a' | 'b' | 'equal';
}

function amount(value: number | undefined, field: string): number {
  if (value === undefined) return 0;
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Invalid ${field}: must be a finite number >= 0`);
  }
  return value;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Break one offer into CTC, cash and estimated in-hand figures. */
export function calculateOffer(
  components: OfferComponents,
  assumptions: OfferAssumptions = {},
): OfferBreakdown {
  const base = amount(components.baseSalary, 'baseSalary');
  const hra = amount(components.hra, 'hra');
  const allowances = amount(components.allowances, 'allowances');
  const fixedBonus = amount(components.fixedBonus, 'fixedBonus');
  const variablePay = amount(components.variablePay, 'variablePay');
  const joiningBonus = amount(components.joiningBonus, 'joiningBonus');
  const employerCosts =
    amount(components.employerPf, 'employerPf') +
    amount(components.employerNps, 'employerNps') +
    amount(components.gratuity, 'gratuity') +
    amount(components.otherEmployerCost, 'otherEmployerCost');

  const payoutPercent = assumptions.variablePayoutPercent ?? 100;
  if (!Number.isFinite(payoutPercent) || payoutPercent < 0 || payoutPercent > 200) {
    throw new RangeError('Invalid variablePayoutPercent: must be between 0 and 200');
  }
  const amortYears = assumptions.joiningBonusAmortizationYears ?? 1;
  if (!Number.isFinite(amortYears) || amortYears <= 0) {
    throw new RangeError('Invalid joiningBonusAmortizationYears: must be > 0');
  }

  const fixedCash = base + hra + allowances + fixedBonus;
  const fixedCtc = fixedCash + employerCosts;
  const totalCtc = fixedCtc + variablePay;
  if (totalCtc <= 0) throw new RangeError('Invalid offer: total CTC must be > 0');

  const expectedVariablePay = (variablePay * payoutPercent) / 100;
  const grossAnnualCash = fixedCash + expectedVariablePay;
  const taxProvided = components.estimatedAnnualTax !== undefined;
  const totalDeductions =
    amount(components.employeePf, 'employeePf') +
    amount(components.professionalTax, 'professionalTax') +
    amount(components.otherDeductions, 'otherDeductions') +
    amount(components.estimatedAnnualTax, 'estimatedAnnualTax');
  const estimatedAnnualInHand = grossAnnualCash - totalDeductions;

  const notes = [
    `Variable pay assumed paid at ${payoutPercent}% of target.`,
    'Employer PF/NPS/gratuity and other employer costs count toward CTC, not in-hand pay.',
    taxProvided
      ? 'Income tax uses the caller-supplied estimate; no tax slabs are applied by this calculator.'
      : 'Income tax not supplied: in-hand figures are BEFORE income tax.',
  ];
  if (joiningBonus > 0) {
    notes.push(
      `Joining bonus is one-time (first year only) and amortised over ${amortYears} year(s) in effectiveAnnualCtc.`,
    );
  }
  notes.push('Monthly in-hand is annual in-hand divided by 12; actual monthly pay varies.');

  return {
    currency: assumptions.currency ?? 'INR',
    totalCtc: round2(totalCtc),
    fixedCtc: round2(fixedCtc),
    expectedVariablePay: round2(expectedVariablePay),
    grossAnnualCash: round2(grossAnnualCash),
    firstYearGrossCash: round2(grossAnnualCash + joiningBonus),
    effectiveAnnualCtc: round2(totalCtc + joiningBonus / amortYears),
    totalDeductions: round2(totalDeductions),
    estimatedAnnualInHand: round2(estimatedAnnualInHand),
    estimatedMonthlyInHand: round2(estimatedAnnualInHand / 12),
    assumptions: notes,
  };
}

function percentDelta(from: number, to: number): number | null {
  if (from === 0) return null;
  return round2(((to - from) / Math.abs(from)) * 100);
}

function higher(a: number, b: number): 'a' | 'b' | 'equal' {
  if (a === b) return 'equal';
  return b > a ? 'b' : 'a';
}

/** Compare two offers under the same assumptions. Deltas are b − a. */
export function compareOffers(
  a: OfferComponents,
  b: OfferComponents,
  assumptions: OfferAssumptions = {},
): OfferComparison {
  const breakdownA = calculateOffer(a, assumptions);
  const breakdownB = calculateOffer(b, assumptions);
  return {
    a: breakdownA,
    b: breakdownB,
    ctcDelta: round2(breakdownB.totalCtc - breakdownA.totalCtc),
    monthlyInHandDelta: round2(
      breakdownB.estimatedMonthlyInHand - breakdownA.estimatedMonthlyInHand,
    ),
    ctcDeltaPercent: percentDelta(breakdownA.totalCtc, breakdownB.totalCtc),
    monthlyInHandDeltaPercent: percentDelta(
      breakdownA.estimatedMonthlyInHand,
      breakdownB.estimatedMonthlyInHand,
    ),
    higherCtc: higher(breakdownA.totalCtc, breakdownB.totalCtc),
    higherMonthlyInHand: higher(
      breakdownA.estimatedMonthlyInHand,
      breakdownB.estimatedMonthlyInHand,
    ),
  };
}

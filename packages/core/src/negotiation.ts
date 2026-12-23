/**
 * Deterministic negotiation guidance (Stage 15.10). Rules over the candidate's
 * own captured offer only: no AI call, no market data, no invented benchmark
 * or recommended figure. An ask is suggested only when the candidate supplied
 * their own target; every percentage is arithmetic on numbers they entered.
 */

import type { OfferBreakdown, OfferComponents } from '@careerscope/shared';

export interface NegotiationInputs {
  /** Candidate's current total CTC in the offer currency, if they share it. */
  currentTotalCtc?: number;
  /** Candidate's own target total CTC in the offer currency, if set. */
  targetTotalCtc?: number;
  /** A competing offer's total CTC (same currency), if the candidate has one. */
  competingTotalCtc?: number;
}

export interface NegotiationGuidance {
  currency: string;
  totalCtc: number;
  fixedCtc: number;
  /** Share of CTC that is variable pay, 0-100, one decimal. */
  variableSharePercent: number;
  /** (offer - current) / current as a percent, or null when current unknown. */
  hikePercent: number | null;
  /** target - offer; positive means the offer is below the candidate's target. */
  gapToTarget: number | null;
  /** competing - offer; positive means the competing offer pays more. */
  gapToCompeting: number | null;
  observations: string[];
  levers: string[];
  talkingPoints: string[];
  cautions: string[];
}

const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

export function negotiationGuidance(
  components: OfferComponents,
  breakdown: OfferBreakdown,
  inputs: NegotiationInputs = {},
): NegotiationGuidance {
  const observations: string[] = [];
  const levers: string[] = [];
  const talkingPoints: string[] = [];
  const cautions: string[] = [];

  const variableSharePercent = percent(breakdown.expectedVariablePay, breakdown.totalCtc);
  if (variableSharePercent >= 20) {
    observations.push(
      `${variableSharePercent}% of this CTC is variable pay, so the guaranteed part is the fixed CTC, not the headline figure.`,
    );
    levers.push(
      'Ask how variable pay is measured, what the last cycle actually paid out, and whether part of it can move into fixed pay.',
    );
  } else if (breakdown.expectedVariablePay > 0) {
    observations.push(
      `${variableSharePercent}% of this CTC is variable pay; compare fixed CTC when weighing this against another offer.`,
    );
  }
  if ((components.joiningBonus ?? 0) > 0) {
    observations.push(
      'The joining bonus lifts first-year cash only; it does not repeat, so judge the offer on recurring CTC.',
    );
    levers.push(
      'If a joining bonus is offered instead of higher fixed pay, ask for the fixed-pay version too and compare year two onwards.',
    );
  }
  if ((components.baseSalary ?? 0) > 0 && breakdown.totalCtc > 0) {
    const baseShare = percent(components.baseSalary, breakdown.totalCtc);
    if (baseShare < 40) {
      observations.push(
        `Base salary is ${baseShare}% of CTC; allowances and employer costs make up the rest and do not all reach your bank account.`,
      );
      levers.push(
        'Ask whether allowances can be restructured into base salary, which also lifts PF and gratuity linked to it.',
      );
    }
  }

  // A non-finite input is unknown, not a figure: Infinity produced a
  // "NaN% below" observation and an infinite target in the talking
  // points. The API bounds these, but the pure guidance must not emit
  // arithmetic on values that are not numbers a candidate entered.
  const known = (value: number | undefined): value is number =>
    value !== undefined && Number.isFinite(value) && value > 0;
  const hikePercent = known(inputs.currentTotalCtc)
    ? percent(breakdown.totalCtc - inputs.currentTotalCtc, inputs.currentTotalCtc)
    : null;
  if (hikePercent !== null) {
    observations.push(
      hikePercent >= 0
        ? `This offer is ${hikePercent}% above the current CTC you entered.`
        : `This offer is ${Math.abs(hikePercent)}% below the current CTC you entered.`,
    );
  }

  const gapToTarget = known(inputs.targetTotalCtc)
    ? inputs.targetTotalCtc - breakdown.totalCtc
    : null;
  if (gapToTarget !== null && gapToTarget > 0) {
    talkingPoints.push(
      `State your target plainly: you were looking for a total CTC of ${inputs.targetTotalCtc} ${breakdown.currency}, and ask what flexibility exists to close the gap.`,
    );
  } else if (gapToTarget !== null) {
    observations.push('This offer already meets or exceeds the target you entered.');
  }

  const gapToCompeting = known(inputs.competingTotalCtc)
    ? inputs.competingTotalCtc - breakdown.totalCtc
    : null;
  if (gapToCompeting !== null && gapToCompeting > 0) {
    talkingPoints.push(
      'You hold a higher competing offer. You can say so and name the gap without sharing the other company\u2019s letter.',
    );
  }

  talkingPoints.push(
    'Thank them for the offer, confirm the deadline to respond, and ask for the full breakup in writing before deciding.',
    'Anchor on the work and the value you bring, not on personal expenses.',
    'Negotiate the whole package: fixed pay, variable structure, joining bonus, notice-period buyout, joining date and review cycle.',
  );
  cautions.push(
    'This guidance uses only the numbers you entered. It is not market data and does not predict what the employer will accept.',
    'Do not resign or decline other offers until you hold the final written offer.',
    'Get every agreed change in the written offer letter; a verbal promise is not enforceable.',
  );

  return {
    currency: breakdown.currency,
    totalCtc: breakdown.totalCtc,
    fixedCtc: breakdown.fixedCtc,
    variableSharePercent,
    hikePercent,
    gapToTarget,
    gapToCompeting,
    observations,
    levers,
    talkingPoints,
    cautions,
  };
}

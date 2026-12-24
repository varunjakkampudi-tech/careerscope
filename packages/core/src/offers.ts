/**
 * Candidate-captured job offers (Stages 11.14 / 15.08, decision tracking
 * 9.11). Pure validation and
 * breakdown logic only: persistence is `offers` in `schema.ts`, HTTP routes
 * are in `apps/api/src/app.ts`, and the arithmetic is the deterministic
 * calculator in `@careerscope/shared` (no tax slabs are invented; income tax
 * is the candidate's own estimate or the result is labelled before-tax).
 * Offers are private to the owner and are never shared with recruiters.
 */

import { z } from 'zod';
import {
  calculateOffer,
  compareOffers,
  type OfferBreakdown,
  type OfferComparison,
  type OfferComponents,
} from '@careerscope/shared';

const amount = z.number().finite().min(0).max(1_000_000_000);

/** Annual components exactly as the candidate read them off the offer letter. */
export const offerComponentsSchema = z
  .object({
    baseSalary: amount,
    hra: amount.optional(),
    allowances: amount.optional(),
    fixedBonus: amount.optional(),
    variablePay: amount.optional(),
    joiningBonus: amount.optional(),
    employerPf: amount.optional(),
    employerNps: amount.optional(),
    gratuity: amount.optional(),
    otherEmployerCost: amount.optional(),
    employeePf: amount.optional(),
    professionalTax: amount.optional(),
    otherDeductions: amount.optional(),
    estimatedAnnualTax: amount.optional(),
  })
  .strict()
  .refine(
    (value) => {
      try {
        return calculateOffer(value).totalCtc > 0;
      } catch {
        return false;
      }
    },
    {
      message: 'Total CTC must be above zero',
    },
  );

/** Candidate-reported offer decision (9.11); never inferred or sent anywhere. */
export const offerDecisionStatuses = ['pending', 'negotiating', 'accepted', 'declined'] as const;
export type OfferDecisionStatus = (typeof offerDecisionStatuses)[number];

/** A real calendar date as YYYY-MM-DD, exactly as printed on the offer letter. */
const decisionDeadline = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Deadline must be a YYYY-MM-DD date')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year!, month! - 1, day!));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month! - 1 &&
      date.getUTCDate() === day
    );
  }, 'Deadline must be a real calendar date');

/**
 * Write-path text guards, as in `interviews.ts`: the label refuses control
 * characters and the note keeps tab/newline only. Postgres text cannot
 * store a NUL, so without these a control character failed at the database
 * as a 500 instead of a validation 400.
 */
const offerLabel = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => !/\p{Cc}/u.test(value), 'Text must not contain control characters');

const decisionFields = {
  // Optional link to the candidate's own saved lead this offer came from.
  leadId: z.string().uuid().nullable().optional(),
  decisionStatus: z.enum(offerDecisionStatuses).optional(),
  decisionDeadline: decisionDeadline.nullable().optional(),
  negotiationNote: z
    .string()
    .trim()
    .max(1000)
    .refine(
      (value) => !/\p{Cc}/u.test(value.replace(/[\t\n\r]/g, '')),
      'Text must not contain control characters',
    )
    .optional(),
};

export const offerCreateSchema = z
  .object({
    label: offerLabel,
    ...decisionFields,
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter code')
      .default('INR'),
    components: offerComponentsSchema,
  })
  .strict();

export const offerPatchSchema = z
  .object({
    label: offerLabel.optional(),
    ...decisionFields,
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter code')
      .optional(),
    components: offerComponentsSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export type OfferInput = z.infer<typeof offerCreateSchema>;

export interface StoredOffer {
  id: string;
  label: string;
  currency: string;
  components: OfferComponents;
  leadId: string | null;
  decisionStatus: OfferDecisionStatus;
  /** YYYY-MM-DD as captured, or null when the letter states no deadline. */
  decisionDeadline: string | null;
  negotiationNote: string;
  createdAt: Date;
  updatedAt: Date;
}

export type OfferDeadlineState = 'none' | 'decided' | 'overdue' | 'due-today' | 'due-soon' | 'open';

/**
 * Deadline urgency computed on read from the candidate's own captured date.
 * `today` is a YYYY-MM-DD string so tests and callers pin the clock; a decided
 * offer is never reported overdue, and no deadline is never invented.
 */
export function offerDeadlineState(
  offer: Pick<StoredOffer, 'decisionStatus' | 'decisionDeadline'>,
  today: string = new Date().toISOString().slice(0, 10),
): OfferDeadlineState {
  if (!offer.decisionDeadline) return 'none';
  if (offer.decisionStatus === 'accepted' || offer.decisionStatus === 'declined') return 'decided';
  if (offer.decisionDeadline < today) return 'overdue';
  if (offer.decisionDeadline === today) return 'due-today';
  const days = (Date.parse(offer.decisionDeadline) - Date.parse(today)) / 86_400_000;
  return days <= 7 ? 'due-soon' : 'open';
}

/** A stored offer plus its deterministic breakdown, as returned by the API. */
export function offerWithBreakdown(
  offer: StoredOffer,
  today?: string,
): StoredOffer & { breakdown: OfferBreakdown; deadlineState: OfferDeadlineState } {
  return {
    ...offer,
    breakdown: calculateOffer(offer.components, { currency: offer.currency }),
    deadlineState: offerDeadlineState(offer, today),
  };
}

/**
 * Candidate-supplied exchange rate for one cross-currency comparison
 * (15.02). Rate semantics: 1 unit of the second offer's currency equals
 * `rate` units of the first offer's currency. The rate, its date and its
 * source label all come from the candidate; no rate is ever fetched,
 * defaulted or presented as a live or market rate.
 */
export interface OfferFxInput {
  rate: number;
  /** YYYY-MM-DD the candidate says the rate is from; never in the future. */
  date: string;
  /** Bounded label naming where the candidate got the rate. */
  source: string;
}

export interface OfferFxConversion extends OfferFxInput {
  fromCurrency: string;
  toCurrency: string;
  suppliedBy: 'candidate';
}

/** Query-string form of {@link OfferFxInput}; all three fields or none. */
export const offerFxQuerySchema = z
  .object({
    fxRate: z
      .string()
      .regex(/^\d+(\.\d+)?([eE][+-]?\d+)?$/, 'fxRate must be a positive number')
      .transform(Number)
      .refine(
        (value) => Number.isFinite(value) && value > 0 && value <= 1_000_000,
        'fxRate must be a positive finite number',
      )
      .optional(),
    fxDate: decisionDeadline
      .refine(
        (value) => value <= new Date().toISOString().slice(0, 10),
        'fxDate must not be in the future',
      )
      .optional(),
    fxSource: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[\p{L}\p{N}][\p{L}\p{N} .,_/()-]*$/u, 'fxSource must be a short source label')
      .optional(),
  })
  .refine(
    (value) => {
      const present = [value.fxRate, value.fxDate, value.fxSource].filter(
        (field) => field !== undefined,
      ).length;
      return present === 0 || present === 3;
    },
    { message: 'fxRate, fxDate and fxSource must be supplied together' },
  )
  .transform((value): OfferFxInput | undefined =>
    value.fxRate === undefined
      ? undefined
      : { rate: value.fxRate, date: value.fxDate!, source: value.fxSource! },
  );

const componentFields = [
  'baseSalary',
  'hra',
  'allowances',
  'fixedBonus',
  'variablePay',
  'joiningBonus',
  'employerPf',
  'employerNps',
  'gratuity',
  'otherEmployerCost',
  'employeePf',
  'professionalTax',
  'otherDeductions',
  'estimatedAnnualTax',
] as const;

/**
 * Compare two owned offers. Cross-currency comparison is refused rather than
 * inventing an exchange rate. With an explicit candidate-supplied dated
 * rate (15.02) the second offer's components are converted into the first
 * offer's currency (1 unit of the second currency = `rate` units of the
 * first) and the conversion metadata is returned alongside; the stored
 * offers themselves are never modified. Supplying a rate for two offers
 * already in the same currency is refused as a needless conversion
 * (the API maps it to a 400 before calling; refusing here too keeps a
 * direct caller from silently ignoring a rate it supplied).
 */
export function compareStoredOffers(
  a: StoredOffer,
  b: StoredOffer,
  fx?: OfferFxInput,
): { comparison: OfferComparison; conversion: OfferFxConversion | null } {
  if (a.currency === b.currency) {
    if (fx) {
      throw new RangeError(
        'Exchange-rate parameters are not needed when both offers use the same currency',
      );
    }
    return {
      comparison: compareOffers(a.components, b.components, { currency: a.currency }),
      conversion: null,
    };
  }
  if (!fx) {
    throw new RangeError(
      `Cannot compare offers in different currencies (${a.currency} vs ${b.currency}) without an exchange rate`,
    );
  }
  const converted: OfferComponents = { baseSalary: 0 };
  for (const field of componentFields) {
    const value = b.components[field];
    if (value !== undefined) converted[field] = value * fx.rate;
  }
  return {
    comparison: compareOffers(a.components, converted, { currency: a.currency }),
    conversion: {
      fromCurrency: b.currency,
      toCurrency: a.currency,
      rate: fx.rate,
      date: fx.date,
      source: fx.source,
      suppliedBy: 'candidate',
    },
  };
}

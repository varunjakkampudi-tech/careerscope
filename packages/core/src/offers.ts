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

const decisionFields = {
  // Optional link to the candidate's own saved lead this offer came from.
  leadId: z.string().uuid().nullable().optional(),
  decisionStatus: z.enum(offerDecisionStatuses).optional(),
  decisionDeadline: decisionDeadline.nullable().optional(),
  negotiationNote: z.string().trim().max(1000).optional(),
};

export const offerCreateSchema = z
  .object({
    label: z.string().trim().min(1).max(120),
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
    label: z.string().trim().min(1).max(120).optional(),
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
 * Compare two owned offers. Cross-currency comparison is refused rather than
 * inventing an exchange rate; the caller must convert explicitly first.
 */
export function compareStoredOffers(a: StoredOffer, b: StoredOffer): OfferComparison {
  if (a.currency !== b.currency) {
    throw new RangeError(
      `Cannot compare offers in different currencies (${a.currency} vs ${b.currency}) without an exchange rate`,
    );
  }
  return compareOffers(a.components, b.components, { currency: a.currency });
}

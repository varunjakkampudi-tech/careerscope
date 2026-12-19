/**
 * Candidate-captured job offers (Stages 11.14 / 15.08). Pure validation and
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

export const offerCreateSchema = z
  .object({
    label: z.string().trim().min(1).max(120),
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
  createdAt: Date;
  updatedAt: Date;
}

/** A stored offer plus its deterministic breakdown, as returned by the API. */
export function offerWithBreakdown(
  offer: StoredOffer,
): StoredOffer & { breakdown: OfferBreakdown } {
  return { ...offer, breakdown: calculateOffer(offer.components, { currency: offer.currency }) };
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

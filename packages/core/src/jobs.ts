/**
 * Schemas for the jobs a search worker hands back to `Database` (`collectedJobSchema`,
 * `sourceOutcomesSchema`) and the status rule that combines per-source outcomes.
 */

import { z } from 'zod';
import { searchSourceSchema } from './commands.js';
import {
  EMPLOYMENT_TYPES,
  jobSchema,
  matchBreakdownSchema,
  salarySchema,
  type Job,
} from '@careerscope/shared';

// Accepts null/undefined as "not scored"; anything else must be a valid, strict match breakdown.
const match = z
  .unknown()
  .optional()
  .transform((value, context) => {
    if (value == null) return null;
    const parsed = matchBreakdownSchema.strict().safeParse(value);
    if (!parsed.success) {
      context.addIssue({ code: 'custom', message: 'Invalid match breakdown' });
      return z.NEVER;
    }
    return parsed.data;
  });

/** Job links must be HTTPS without embedded credentials, so a collected link cannot carry a secret or a downgrade. */
const publicLink = z
  .string()
  .url()
  .max(4096)
  .refine((value) => {
    // The refinement also runs for values the base URL check already
    // refused, so parsing must fail as a validation issue, never throw
    // out of safeParse as a server fault that escapes the caller's
    // per-job rejection. No whitespace/backslash rule here, unlike the
    // candidate-typed links: this schema also reads stored provider rows,
    // and tightening it would make a legacy lead unreadable.
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Job links must use HTTPS without credentials');

/** One job as stored for a run. `.strict()` rejects unknown keys so worker output cannot smuggle extra fields. */
export const collectedJobSchema = z
  .object({
    fingerprint: z.string().min(1).max(256),
    /**
     * The board's own id for this specific posting. Kept alongside the
     * fingerprint (which only records title+company+location) for
     * transparency and any future reconciliation. Optional so that rows
     * stored before this field existed keep parsing.
     */
    sourceJobId: z.string().min(1).max(256).optional(),
    title: z.string().min(1).max(500),
    company: z.string().min(1).max(500),
    location: z.string().max(500),
    description: z.string().max(100_000),
    // 'manual' is a candidate-entered save-from-URL lead (Batch 128): no
    // provider collected it and saving did not fetch the page.
    source: z.union([searchSourceSchema, z.literal('manual')]),
    sourceUrl: publicLink,
    sourceLinks: z
      .array(
        z
          .object({
            source: z.union([searchSourceSchema, z.literal('manual')]),
            url: publicLink,
          })
          .strict(),
      )
      .max(500)
      .optional(),
    applyUrl: publicLink,
    postedAt: z.string().datetime().nullable(),
    /** Remote flag as collected (8.02); absent on legacy rows means unknown. */
    isRemote: z.boolean().optional(),
    /** Employment type as collected (8.02); null/absent means not stated. */
    employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
    /** Employer-disclosed salary as collected (15.01); optional for legacy rows. */
    salary: salarySchema.optional(),
    /** Observed company website for trust evidence (6.03); null when not recorded. */
    companyWebsite: publicLink.nullable().optional(),
    match,
    // Private persisted scoring input. API response schemas must omit this field.
    matchingInput: jobSchema.optional(),
  })
  .strict();

/** Public read projection: validate required job fields while dropping private and legacy extras. */
export const collectedJobReadSchema = collectedJobSchema.omit({ matchingInput: true }).strip();

export type CollectedJob = z.infer<typeof collectedJobSchema>;
export type CollectedJobInput = z.input<typeof collectedJobSchema>;
export type CollectedJobWithMatchingInput = CollectedJobInput & { matchingInput: Job };
/** At most 100 jobs per collection call. */
export const collectedJobsSchema = z.array(collectedJobSchema).max(100);

/** Per-source result of one collection. The refinements tie `failed` to an error code and `empty` to zero accepted jobs. */
export const sourceOutcomeSchema = z
  .object({
    source: searchSourceSchema,
    // 'empty' is distinct from 'completed': the provider ran without error but
    // yielded zero rows on an HTTP 200. That is exactly what a job board
    // changing its markup looks like from the inside, and it must never be
    // reported the same way as "found real results" - a source that has
    // silently broken looks identical to a quiet day unless this is tracked
    // as its own state.
    status: z.enum(['completed', 'empty', 'failed']),
    accepted: z.number().int().min(0).max(100),
    limited: z.boolean(),
    // Optional so readers remain compatible with history written before timing was captured.
    durationMs: z.number().int().min(0).max(120_000).nullable().optional(),
    errorCode: z
      .enum([
        'source_failed',
        'source_timeout',
        'invalid_response',
        'source_permission_pending',
        'source_suspended',
      ])
      .nullable(),
  })
  .strict()
  .refine((value) => (value.status !== 'failed') === (value.errorCode === null))
  .refine((value) => value.status !== 'empty' || value.accepted === 0)
  .refine(
    (value) =>
      (value.errorCode !== 'source_permission_pending' && value.errorCode !== 'source_suspended') ||
      value.durationMs == null,
  );

/** One to six outcomes, one per source with no repeats. */
export const sourceOutcomesSchema = z
  .array(sourceOutcomeSchema)
  .min(1)
  .max(6)
  .refine((values) => new Set(values.map((value) => value.source)).size === values.length);

export type SourceOutcome = z.infer<typeof sourceOutcomeSchema>;

/**
 * Per-source progress detail stored on a run event (8.06): which source
 * started or finished, its terminal state and the accepted count already
 * tracked on the outcome. Nothing else is recorded - no job content, no
 * provider payload - and a source with no event stays unknown, never
 * inferred. `started` carries no count because none exists yet.
 */
export const sourceProgressDetailSchema = z
  .object({
    source: searchSourceSchema,
    state: z.enum(['started', 'completed', 'empty', 'failed']),
    accepted: z.number().int().min(0).max(100).optional(),
    limited: z.boolean().optional(),
    errorCode: z
      .enum([
        'source_failed',
        'source_timeout',
        'invalid_response',
        'source_permission_pending',
        'source_suspended',
      ])
      .nullable()
      .optional(),
  })
  .strict()
  .refine((value) => value.state !== 'started' || value.accepted === undefined)
  .refine((value) => value.state !== 'failed' || value.errorCode != null)
  .refine(
    (value) =>
      value.state === 'failed' || value.errorCode === undefined || value.errorCode === null,
  );

export type SourceProgressDetail = z.infer<typeof sourceProgressDetailSchema>;

/** Progress detail for a finished source, from its already-validated outcome. */
export function sourceProgressFromOutcome(outcome: SourceOutcome): SourceProgressDetail {
  return sourceProgressDetailSchema.parse({
    source: outcome.source,
    state: outcome.status,
    accepted: outcome.accepted,
    limited: outcome.limited,
    errorCode: outcome.errorCode,
  });
}

/**
 * Read-side validation for a stored event detail: a malformed or legacy
 * value reads as null (unknown) instead of reaching a client unfiltered.
 */
export function parseSourceProgressDetail(value: unknown): SourceProgressDetail | null {
  const parsed = sourceProgressDetailSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** `completed` only if every source completed; `partial` if anything was accepted or any source did not fail; otherwise `failed`. */
export function collectionStatus(jobs: CollectedJobInput[], outcomes: SourceOutcome[]) {
  if (outcomes.every((outcome) => outcome.status === 'completed')) return 'completed';
  return jobs.length || outcomes.some((outcome) => outcome.status !== 'failed')
    ? 'partial'
    : 'failed';
}

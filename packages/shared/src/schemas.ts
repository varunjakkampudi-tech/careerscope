/**
 * Zod schemas and inferred types for every payload that crosses the API boundary: profile, resume,
 * jobs, matches, leads, search runs and source discovery. Used by `core`, the API and the web client.
 */

import { z } from 'zod';
import {
  ALL_SOURCES,
  EMPLOYMENT_TYPES,
  LEAD_STATUSES,
  RUN_STATUSES,
  DEFAULT_MATCH_THRESHOLD,
  DEFAULT_MAX_RESULTS,
  DEFAULT_SEARCH_DAYS,
  INDUSTRIES,
  MATCH_WEIGHTS,
  type MatchDimension,
} from './constants.js';

/* -------------------------------------------------------------------------- */
/* Candidate profile                                                          */
/* -------------------------------------------------------------------------- */

/** Identity and contact details the candidate types or confirms; private profile data. */
export const candidateSchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('Enter a valid email'),
  phone: z.string().trim().max(40).default(''),
  location: z.string().trim().min(1, 'Location is required').max(120),
  /** User-declared career stage; optional for older profiles and never inferred. */
  segment: z.enum(['student', 'fresher', 'experienced']).optional(),
  /** Candidate-entered education details; private profile data, not verified evidence. */
  education: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  /** Candidate-entered work-history summaries; private claims, not verified evidence or matching input. */
  experience: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  graduationYear: z.number().int().min(1900).max(2100).optional(),
  /** Candidate-entered project summaries; private profile data, not matching evidence. */
  projects: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  linkedin: z.string().trim().url().or(z.literal('')).default(''),
  github: z.string().trim().url().or(z.literal('')).default(''),
  portfolio: z.string().trim().url().or(z.literal('')).default(''),
});

/**
 * Per-entry length bound for the free-text arrays a user types.
 *
 * `preferences.titles` flows through `candidate.titles` into the match `reason`
 * string, which becomes stored, renderable evidence repeated across every
 * scored job in a run. Evidence text is also restricted by character set (see
 * `evidence-text.ts`); this is the length counterpart. The request body cap
 * limits total size but not each field, so the schema enforces it directly.
 * 120 matches the single-value fields such as `fullName` and `location`, and is
 * twice the 60 the resume extractor allows for a derived title.
 */
const OWNER_TEXT_MAX = 120;
const ownerText = () => z.string().trim().min(1).max(OWNER_TEXT_MAX);

/** What the candidate is searching for. Every free-text entry is length-bounded by `ownerText`. */
export const preferencesSchema = z.object({
  /** Role titles the candidate is targeting, e.g. "Senior Software Engineer". */
  titles: z.array(ownerText()).min(1, 'Add at least one target role').max(25),
  /** Skills the candidate has. Seeded from the resume, editable by the user. */
  techStack: z.array(ownerText()).min(1, 'Add at least one skill').max(120),
  locations: z.array(ownerText()).max(25).default([]),
  remoteOnly: z.boolean().default(false),
  /** Annual figure in the currency recorded by minSalaryCurrency. null = no floor. */
  minSalary: z.number().int().nonnegative().nullable().default(null),
  /** ISO 4217 code for minSalary. Null preserves legacy profiles with no currency recorded. */
  minSalaryCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code')
    .nullable()
    .default(null),
  employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).min(1).default(['fulltime']),
  /** A listing containing any of these is excluded outright. */
  excludeKeywords: z.array(ownerText()).max(60).default([]),
  /** Shown in results but flagged — never auto-applied to. */
  excludeCompanies: z.array(ownerText()).max(200).default([]),
  /** Preferred industries for the industry-fit dimension (7.06); never a hard gate. */
  preferredIndustries: z
    .array(z.enum(INDUSTRIES))
    .max(12)
    .refine((values) => new Set(values).size === values.length, 'Industries must be unique')
    .default([]),
});

const applicationFieldsSchema = z.object({
  currentCtc: z.string().trim().max(40).default(''),
  expectedCtc: z.string().trim().max(40).default(''),
  noticePeriodDays: z.number().int().min(0).max(365).default(0),
  /** Candidate-declared availability. Legacy profiles infer this from their saved notice days. */
  availabilityStatus: z.enum(['immediate', 'notice_period', 'not_specified']).optional(),
  /** Private candidate preference; it is not included in job matching snapshots. */
  preferredContactMethod: z.enum(['email', 'phone', 'no_preference']).default('no_preference'),
  willingToRelocate: z.boolean().default(true),
  /** Null means unknown; an explicit zero remains a valid candidate statement. */
  yearsOfExperience: z.number().min(0).max(60).nullable().default(null),
});

/** Details used when applying and by the matching engine (compensation, notice, relocation). */
export const applicationSchema = applicationFieldsSchema
  .strict()
  .transform((application, context) => {
    const availabilityStatus =
      application.availabilityStatus ??
      (application.noticePeriodDays === 0 ? 'immediate' : 'notice_period');
    if (
      (availabilityStatus === 'immediate' || availabilityStatus === 'not_specified') &&
      application.noticePeriodDays !== 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['noticePeriodDays'],
        message: 'Notice days must be zero unless a notice period is selected',
      });
    }
    if (availabilityStatus === 'notice_period' && application.noticePeriodDays === 0) {
      context.addIssue({
        code: 'custom',
        path: ['noticePeriodDays'],
        message: 'Enter the number of notice days',
      });
    }
    return { ...application, availabilityStatus };
  });

/** Partial profile updates must not apply full-profile defaults before deep merge. */
export const applicationUpdateSchema = z.object({
  currentCtc: z.string().trim().max(40).optional(),
  expectedCtc: z.string().trim().max(40).optional(),
  noticePeriodDays: z.number().int().min(0).max(365).optional(),
  availabilityStatus: z.enum(['immediate', 'notice_period', 'not_specified']).optional(),
  preferredContactMethod: z.enum(['email', 'phone', 'no_preference']).optional(),
  willingToRelocate: z.boolean().optional(),
  yearsOfExperience: z.number().min(0).max(60).nullable().optional(),
});

/** Fields a candidate explicitly accepted from a parsed resume into the profile draft. */
export const resumeImportFieldSchema = z.enum([
  'fullName',
  'email',
  'phone',
  'location',
  'linkedin',
  'github',
  'portfolio',
  'techStack',
  'titles',
  'yearsOfExperience',
  'education',
  'experience',
]);
export type ResumeImportField = z.infer<typeof resumeImportFieldSchema>;
export const resumeImportFieldsSchema = z
  .array(resumeImportFieldSchema)
  .max(12)
  .refine((fields) => new Set(fields).size === fields.length);

/** The full stored profile: candidate, preferences and application details plus the linked resume. */
export const profileSchema = z.object({
  id: z.string().optional(),
  candidate: candidateSchema,
  preferences: preferencesSchema,
  application: applicationSchema,
  resumeId: z.string().uuid().nullable().default(null),
  resumeImportFields: resumeImportFieldsSchema.default([]),
  updatedAt: z.string().optional(),
});

export type Candidate = z.infer<typeof candidateSchema>;
export type Preferences = z.infer<typeof preferencesSchema>;
export type ApplicationDetails = z.infer<typeof applicationSchema>;
export type Profile = z.infer<typeof profileSchema>;

/** PUT /api/profile accepts a partial and deep-merges it. */
export const profileUpdateSchema = z.object({
  candidate: candidateSchema.partial().optional(),
  preferences: preferencesSchema.partial().optional(),
  application: applicationUpdateSchema.optional(),
  resumeId: z.string().uuid().nullable().optional(),
  resumeImportFields: resumeImportFieldsSchema.optional(),
});
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

/* -------------------------------------------------------------------------- */
/* Resume                                                                     */
/* -------------------------------------------------------------------------- */

/** Facts extracted from resume text by `@careerscope/resume`. Never typed by the user. */
export const derivedResumeSchema = z.object({
  fullName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  location: z.string().optional(),
  linkedin: z.string().optional(),
  github: z.string().optional(),
  portfolio: z.string().optional(),
  /** Canonical skill names detected in the resume text. */
  techStack: z.array(z.string()),
  /** Skills seen in the most recent role — weighted higher when scoring. */
  recentSkills: z.array(z.string()).default([]),
  /** Job titles found in the experience section, most recent first. */
  titles: z.array(z.string()).default([]),
  /**
   * Why `titles` is empty when it is. An empty array alone cannot distinguish
   * "this resume names no role" from "this extractor could not read this
   * resume".
   *
   * Optional without a default, on purpose: resumes parsed before this field
   * existed have no honest value for it, and inventing one would reintroduce the
   * ambiguity. Undefined means "parsed before this was recorded".
   */
  titlesStatus: z.enum(['derived', 'no-content', 'undeterminable']).optional(),
  yearsOfExperience: z.number().nullable(),
  /** Candidate-supplied education text copied from the labeled resume section; not verified. */
  education: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  /**
   * Owner-corrected experience lines (see resume-corrections.ts). The parser
   * itself only fills `experienceClaims`; this list exists so an edited or
   * rejected experience field has an effective value to carry. Defaulted so
   * results parsed before corrections existed still validate.
   */
  experience: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  /** Structured, explicitly unverified claims with source text retained for review. */
  educationClaims: z
    .array(
      z
        .object({
          normalizedText: z.string().trim().min(1).max(200),
          sourceText: z.string().trim().min(1).max(200),
          sourceSection: z.literal('education'),
          /** Parser confidence only; credential authenticity is always unverified. */
          extractionConfidence: z.enum(['probable', 'unverified']),
          credentialStatus: z.literal('unverified'),
          degree: z.string().trim().min(1).max(80).optional(),
          fieldOfStudy: z.string().trim().min(1).max(120).optional(),
          institution: z.string().trim().min(1).max(120).optional(),
          startYear: z.number().int().min(1900).max(2200).optional(),
          endYear: z.number().int().min(1900).max(2200).optional(),
        })
        .strict()
        .superRefine((claim, context) => {
          if (
            claim.startYear !== undefined &&
            claim.endYear !== undefined &&
            claim.startYear > claim.endYear
          ) {
            context.addIssue({
              code: 'custom',
              path: ['startYear'],
              message: 'startYear must not be after endYear',
            });
          }
        }),
    )
    .max(20)
    .default([]),
  /** Structured candidate-supplied work history; extraction never verifies employment. */
  experienceClaims: z
    .array(
      z
        .object({
          normalizedText: z.string().trim().min(1).max(200),
          sourceText: z.string().trim().min(1).max(200),
          sourceSection: z.literal('experience'),
          extractionConfidence: z.enum(['probable', 'unverified']),
          claimStatus: z.literal('unverified'),
          title: z.string().trim().min(1).max(80).optional(),
          employer: z.string().trim().min(1).max(120).optional(),
          startDate: z
            .number()
            .int()
            .min(Date.UTC(1970, 0, 1)),
          endDate: z
            .number()
            .int()
            .min(Date.UTC(1970, 0, 1)),
          description: z.string().trim().min(1).max(200).optional(),
        })
        .strict()
        .superRefine((claim, context) => {
          if (claim.startDate > claim.endDate) {
            context.addIssue({
              code: 'custom',
              path: ['startDate'],
              message: 'startDate must not be after endDate',
            });
          }
        }),
    )
    .max(30)
    .default([]),
  extractionEvidence: z
    .array(
      z
        .object({
          field: z.enum([
            'techStack',
            'recentSkills',
            'titles',
            'yearsOfExperience',
            'education',
            'experience',
          ]),
          value: z.string().trim().min(1).max(200),
          sourceSection: z.enum([
            'document',
            'other',
            'summary',
            'experience',
            'skills',
            'education',
            'projects',
            'certifications',
          ]),
          sourceText: z.string().trim().min(1).max(200),
          /** Whether this excerpt directly states the value or supports a derived value. */
          evidenceKind: z.enum(['direct-claim', 'supporting-source']).default('direct-claim'),
          /** Parser confidence only; never a claim that a candidate-supplied fact is verified. */
          extractionConfidence: z.enum(['probable', 'unverified']),
        })
        .strict(),
    )
    .max(350)
    .default([]),
});
export type DerivedResume = z.infer<typeof derivedResumeSchema>;

/** Resume metadata returned to clients; the file bytes and full parsed text are not included. */
export const resumeSchema = z.object({
  id: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number(),
  /** Character count of the extracted text — a cheap parse-quality signal. */
  textLength: z.number(),
  derived: derivedResumeSchema,
  createdAt: z.string(),
});
export type Resume = z.infer<typeof resumeSchema>;

/* -------------------------------------------------------------------------- */
/* Companies                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * How much to trust an enriched company field. Nothing is ever guessed: a value
 * is either observed from a real page/API or left null with a note explaining
 * why. The UI renders "unverified" rather than a fabricated link.
 */
export const confidenceSchema = z.enum(['verified', 'probable', 'unverified']);
export type Confidence = z.infer<typeof confidenceSchema>;

/** Employer record. Contact fields are observed or null, each with a confidence label. */
export const companySchema = z.object({
  id: z.string(),
  name: z.string(),
  website: z.string().nullable(),
  careersUrl: z.string().nullable(),
  /** Which applicant tracking system the company's portal runs on, if detected. */
  atsType: z.string().nullable(),
  atsPortalUrl: z.string().nullable(),
  careersEmail: z.string().nullable(),
  emailConfidence: confidenceSchema.default('unverified'),
  websiteConfidence: confidenceSchema.default('unverified'),
  linkedinUrl: z.string().nullable(),
  /** Free-text provenance, e.g. "careers page returned 404". */
  note: z.string().nullable(),
  resolvedAt: z.string().nullable(),
});
export type Company = z.infer<typeof companySchema>;

/* -------------------------------------------------------------------------- */
/* Jobs                                                                       */
/* -------------------------------------------------------------------------- */

/** Compensation as the board stated it plus a normalised annual range; all numbers are nullable. */
export const salarySchema = z.object({
  /** The board's original text, preserved verbatim for display. */
  raw: z.string().nullable(),
  // Finite only: an infinite or NaN bound is not a stated salary. A single
  // bound with the other null is a one-sided range ("up to", "onwards"),
  // never an exact figure.
  min: z.number().finite().nullable(),
  max: z.number().finite().nullable(),
  currency: z.string().nullable(),
  period: z.enum(['year', 'month', 'week', 'day', 'hour']).nullable(),
  /** min/max normalised to an annual figure in `currency`. */
  annualMin: z.number().finite().nullable(),
  annualMax: z.number().finite().nullable(),
  /** Base/bonus/equity components when the source states them (15.03). */
  components: z
    .array(
      z.object({
        kind: z.enum(['base', 'bonus', 'equity', 'other']),
        min: z.number().finite().nullable(),
        max: z.number().finite().nullable(),
        currency: z.string().nullable(),
        period: z.enum(['year', 'month', 'week', 'day', 'hour']).nullable(),
        /** 'percent' for a stated percentage (for example equity); absent means a currency amount. */
        unit: z.enum(['currency', 'percent']).optional(),
        raw: z.string().nullable().optional(),
      }),
    )
    .max(20)
    .optional(),
});
export type Salary = z.infer<typeof salarySchema>;

/** A normalised posting produced by `@careerscope/providers` and scored by `matching`. */
export const jobSchema = z.object({
  id: z.string(),
  /**
   * Stable identity for this posting. Normally a hash of normalised
   * title+company+location, so the same role posted to several boards
   * dedupes to one row. When a source itself reports more than one distinct
   * posting under that same title+company+location — two real reqs, not a
   * repost — this becomes a hash that also includes the source and its own
   * job id, so the two openings do not collapse into one. See
   * `resolveFingerprintGroup` in `@careerscope/providers`.
   */
  fingerprint: z.string(),
  source: z.enum(ALL_SOURCES),
  sourceJobId: z.string(),
  title: z.string(),
  company: companySchema.pick({ id: true, name: true }).extend({
    website: z.string().nullable().default(null),
    careersUrl: z.string().nullable().default(null),
    atsPortalUrl: z.string().nullable().default(null),
    careersEmail: z.string().nullable().default(null),
    emailConfidence: confidenceSchema.default('unverified'),
  }),
  location: z.string(),
  isRemote: z.boolean().default(false),
  employmentType: z.enum(EMPLOYMENT_TYPES).nullable(),
  salary: salarySchema,
  postedAt: z.string().nullable(),
  /** Full job description in plain text. Empty when only a snippet was available. */
  descriptionText: z.string(),
  /**
   * False when the source only gave a teaser. The matching engine caps such
   * listings at LOW_CONFIDENCE_SCORE_CEILING, so crossing the user's threshold
   * always implies the description was genuinely read.
   */
  hasFullDescription: z.boolean().default(true),
  /** Technologies detected in the description. */
  techStack: z.array(z.string()),
  /** Years of experience the description asks for. */
  requiredYears: z.object({ min: z.number().nullable(), max: z.number().nullable() }),
  /** Where to apply — the direct posting or ATS form. */
  applyUrl: z.string(),
  /** The listing on the source board. */
  sourceUrl: z.string(),
  /**
   * The board the posting *originally* appeared on, when the source is an
   * aggregator that says so. JSearch reports "LinkedIn", "Indeed", "Glassdoor";
   * every other source leaves this null because it is itself the origin.
   *
   * It is shown next to the source badge, so a lead reads "JSearch · via
   * LinkedIn" rather than implying the app crawled LinkedIn directly.
   */
  sourcePublisher: z.string().nullable().default(null),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
});
export type Job = z.infer<typeof jobSchema>;

/* -------------------------------------------------------------------------- */
/* Matching                                                                   */
/* -------------------------------------------------------------------------- */

/** Score, weight and one-line explanation for a single match dimension. */
export const matchDimensionScoreSchema = z.object({
  score: z.number().min(0).max(1),
  weight: z.number().min(0).max(1),
  /** One line explaining the score, shown on hover in the UI. */
  reason: z.string(),
  /**
   * Stable template code for `reason`, so the UI can render the same
   * explanation in the interface language (en/te/hi) instead of showing
   * English engine text. Absent on breakdowns stored before codes existed;
   * the UI then falls back to `reason` marked language-undetermined.
   */
  reasonCode: z
    .string()
    .regex(/^[a-z][a-zA-Z0-9]*$/)
    .max(64)
    .optional(),
  /** Substitution values for the reason template; bounded like evidence text. */
  reasonParams: z
    .record(
      z.string().regex(/^[a-z][a-zA-Z0-9]*$/),
      z.union([z.string().max(160), z.number().finite()]),
    )
    .optional(),
});
export type MatchDimensionScore = z.infer<typeof matchDimensionScoreSchema>;

/**
 * Built from MATCH_WEIGHTS rather than hand-listed, so adding a dimension to the
 * engine is a one-line change that the schema and the UI both pick up.
 */
const dimensionShape = Object.fromEntries(
  (Object.keys(MATCH_WEIGHTS) as MatchDimension[]).map((d) => [
    d,
    // Legacy deterministic-v2 breakdowns have no education/industry
    // dimensions. They parse with weight 0 so the stored score is unchanged
    // and the reason says plainly that the signal was not scored then.
    d === 'education' || d === 'industry'
      ? matchDimensionScoreSchema.default({
          score: 0.5,
          weight: 0,
          reason: 'Not scored in this earlier scoring version',
        })
      : matchDimensionScoreSchema,
  ]),
) as Record<MatchDimension, typeof matchDimensionScoreSchema>;

export const matchDimensionsSchema = z.object(dimensionShape);
export type MatchDimensions = z.infer<typeof matchDimensionsSchema>;

/** The stored explanation of a job's score, with per-dimension evidence and confidence. */
export const matchBreakdownSchema = z.object({
  /** Null only for historical match records created before scoring was versioned. */
  scoringVersion: z.string().min(1).nullable().default(null),
  /** Final 0..1 score after weighting, gates, clamps and any LLM blend. */
  score: z.number().min(0).max(1),
  /** Score from the deterministic engine alone, before any LLM blend. */
  heuristicScore: z.number().min(0).max(1),
  dimensions: matchDimensionsSchema,
  matchedSkills: z.array(z.string()),
  missingSkills: z.array(z.string()),
  /** 7.08: matched/missing split by how firmly the posting asked.
   * Required = weight 1 (incl. title/neutral asks), preferred = weight 0.5.
   * Default [] so breakdowns stored before this split still parse. */
  matchedRequiredSkills: z.array(z.string()).default([]),
  matchedPreferredSkills: z.array(z.string()).default([]),
  missingRequiredSkills: z.array(z.string()).default([]),
  missingPreferredSkills: z.array(z.string()).default([]),
  /** 'low' when only a snippet was available — score is capped in that case. */
  confidence: z.enum(['high', 'low']),
  /** Populated when a hard gate rejected the listing. */
  excludedReason: z.string().nullable().default(null),
  /** True when the company is on the do-not-apply list. Shown, never auto-applied. */
  flaggedCompany: z.boolean().default(false),
  /** False when no parsed resume was available for this candidate - shown so
   * "no resume" is never indistinguishable from "resume matched nothing". */
  resumeConsidered: z.boolean().default(false),
  /** Matched skills that came from the resume specifically, not the profile's
   * typed tech stack, so the resume's contribution is visible in the evidence. */
  resumeSkills: z.array(z.string()).default([]),
  /** 7.15 hybrid ranking evidence, filled when a result list is ordered.
   * Null for a single scored job and for breakdowns stored before hybrid
   * ordering existed; the headline `score` stays the heuristic score. */
  ranking: z
    .object({
      version: z.string().min(1),
      hybridScore: z.number().min(0).max(1),
      similarityScore: z.number().min(0).max(1),
      sharedTerms: z.array(z.string()).max(8).default([]),
    })
    .nullable()
    .default(null),
});
export type MatchBreakdown = z.infer<typeof matchBreakdownSchema>;

/* -------------------------------------------------------------------------- */
/* Leads                                                                      */
/* -------------------------------------------------------------------------- */

/** A scored job saved for one user, with its pipeline status and note. */
export const leadSchema = z.object({
  id: z.string(),
  runId: z.string().nullable(),
  job: jobSchema,
  match: matchBreakdownSchema,
  status: z.enum(LEAD_STATUSES),
  note: z.string().default(''),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Lead = z.infer<typeof leadSchema>;

/** Partial update of a lead's status or note; the note is capped at 4000 characters. */
export const leadUpdateSchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  note: z.string().max(4000).optional(),
});
export type LeadUpdate = z.infer<typeof leadUpdateSchema>;

/** Set one status on up to 500 leads at once. */
export const leadBulkUpdateSchema = z.object({
  ids: z.array(z.string()).min(1).max(500),
  status: z.enum(LEAD_STATUSES),
});

/** Query string for GET /api/leads. */
export const leadQuerySchema = z.object({
  minScore: z.coerce.number().min(0).max(1).default(0),
  sources: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : undefined)),
  statuses: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : undefined)),
  location: z.string().optional(),
  company: z.string().optional(),
  search: z.string().optional(),
  remoteOnly: z.coerce.boolean().optional(),
  postedWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  minSalary: z.coerce.number().int().nonnegative().optional(),
  runId: z.string().optional(),
  sort: z.enum(['score', 'postedAt', 'company', 'title', 'salary']).default('score'),
  order: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type LeadQuery = z.infer<typeof leadQuerySchema>;

/** One page of leads plus facet counts over the whole filtered set. */
export const leadPageSchema = z.object({
  items: z.array(leadSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
  /** Counts across the whole filtered set, for the UI summary strip. */
  facets: z.object({
    bySource: z.record(z.string(), z.number()),
    byStatus: z.record(z.string(), z.number()),
    aboveThreshold: z.number(),
  }),
});
export type LeadPage = z.infer<typeof leadPageSchema>;

/* -------------------------------------------------------------------------- */
/* Skill gap                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * One skill, counted across the leads that asked for it.
 *
 * `nearMissCount` is the number that matters. A skill missing from a job you
 * scored 30% on says nothing — you were never close. The same skill missing
 * from the jobs you scored 78% on is the thing standing between you and the
 * threshold, and that is a different fact about your week.
 */
export const skillGapEntrySchema = z.object({
  skill: z.string(),
  /** Near-miss leads whose JD demanded this skill and did not find it on you. */
  nearMissCount: z.number().int().nonnegative(),
  /** The same, across every lead regardless of score. Context for the first. */
  totalCount: z.number().int().nonnegative(),
  /** Mean score of the near-miss leads that wanted it, 0..1. */
  averageScore: z.number().min(0).max(1),
});
export type SkillGapEntry = z.infer<typeof skillGapEntrySchema>;

/**
 * What the lead corpus says about a candidate, as opposed to about any one job.
 *
 * Deliberately descriptive, never predictive. It reports "Kafka was demanded by
 * 9 of your 14 near-misses"; it does not claim learning Kafka would convert
 * them. That claim needs the scorer re-run against a counterfactual resume, and
 * asserting it without doing so would be exactly the kind of confident guess
 * the rest of this app refuses to make.
 */
export const skillGapSchema = z.object({
  /** The threshold this was computed against, echoed so the UI can label it. */
  threshold: z.number().min(0).max(1),
  /** The score window treated as "near miss": `[threshold - band, threshold)`. */
  nearMissFloor: z.number().min(0).max(1),
  totalLeads: z.number().int().nonnegative(),
  nearMissLeads: z.number().int().nonnegative(),
  /** Skills the JDs wanted and the resume lacked, most-blocking first. */
  gaps: z.array(skillGapEntrySchema),
  /** Skills the resume has that the JDs keep asking for, most in demand first. */
  strengths: z.array(skillGapEntrySchema),
});
export type SkillGap = z.infer<typeof skillGapSchema>;

/** Query string for GET /api/leads/skill-gap. */
export const skillGapQuerySchema = z.object({
  threshold: z.coerce.number().min(0).max(1).default(DEFAULT_MATCH_THRESHOLD),
  /** How far below the threshold still counts as "nearly there". */
  band: z.coerce.number().min(0.01).max(0.5).default(0.15),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});
export type SkillGapQuery = z.infer<typeof skillGapQuerySchema>;

/* -------------------------------------------------------------------------- */
/* Search runs                                                                */
/* -------------------------------------------------------------------------- */

/** Parameters of a search run; `minScore` is a display flag and does not drop leads. */
export const searchRequestSchema = z.object({
  sources: z.array(z.enum(ALL_SOURCES)).min(1, 'Pick at least one source'),
  /** Leads below this are still stored but flagged; the UI filters on it. */
  minScore: z.number().min(0).max(1).default(DEFAULT_MATCH_THRESHOLD),
  maxResults: z.number().int().min(1).max(1000).default(DEFAULT_MAX_RESULTS),
  postedWithinDays: z.number().int().min(1).max(365).default(DEFAULT_SEARCH_DAYS),
  /** Override the profile's titles for this run only. */
  titles: z.array(z.string()).optional(),
  locations: z.array(z.string()).optional(),
  /**
   * Reserved for a future model-based rerank. No rerank is implemented:
   * the flag is accepted for request compatibility and has no effect;
   * ordering stays the deterministic hybrid ranking (7.15).
   */
  useLlmRerank: z.boolean().default(false),
});
export type SearchRequest = z.infer<typeof searchRequestSchema>;

/** Per-source counters for one run, shown in the run summary. */
export const sourceStatSchema = z.object({
  source: z.enum(ALL_SOURCES),
  fetched: z.number(),
  kept: z.number(),
  errors: z.number(),
  /** Null while the source is still running. */
  durationMs: z.number().nullable(),
  message: z.string().nullable(),
});
export type SourceStat = z.infer<typeof sourceStatSchema>;

/** Run state and progress as served to the client. */
export const searchRunSchema = z.object({
  id: z.string(),
  status: z.enum(RUN_STATUSES),
  request: searchRequestSchema,
  stage: z.string(),
  progress: z.number().min(0).max(1),
  stats: z.object({
    fetched: z.number(),
    deduped: z.number(),
    enriched: z.number(),
    scored: z.number(),
    /** Leads at or above the run's threshold. */
    matched: z.number(),
    bySource: z.array(sourceStatSchema),
  }),
  error: z.string().nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type SearchRun = z.infer<typeof searchRunSchema>;

/** Server-sent events emitted while a run executes. */
export const runEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('progress'),
    stage: z.string(),
    progress: z.number(),
    stats: searchRunSchema.shape.stats,
  }),
  z.object({
    type: z.literal('log'),
    level: z.enum(['info', 'warn', 'error']),
    message: z.string(),
    source: z.string().nullable().default(null),
  }),
  z.object({ type: z.literal('lead'), lead: leadSchema }),
  z.object({ type: z.literal('done'), run: searchRunSchema }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);
export type RunEvent = z.infer<typeof runEventSchema>;

/* -------------------------------------------------------------------------- */
/* Sources / capability discovery                                             */
/* -------------------------------------------------------------------------- */

/** One selectable source and whether it can currently be started. */
export const sourceInfoSchema = z.object({
  id: z.enum(ALL_SOURCES),
  label: z.string(),
  kind: z.enum(['ats', 'api', 'remote', 'scrape', 'email']),
  /** False when a required API key is missing or the source is disabled. */
  enabled: z.boolean(),
  requiresKey: z.boolean(),
  /** Why it is unavailable, shown next to a disabled toggle. */
  disabledReason: z.string().nullable(),
  /** Whether this source supplies a full job description. */
  providesFullDescription: z.boolean(),
});
export type SourceInfo = z.infer<typeof sourceInfoSchema>;

/**
 * Server-side switches the UI has to know about before it offers a control.
 *
 * A checkbox for semantic rerank on an install without `ENABLE_LLM_RERANK` is a
 * trap: it looks available, and the refusal arrives as a 422 only after the user
 * has filled in the rest of the form. Better to disable it up front and say why.
 */
export const capabilitiesSchema = z.object({
  /** `ENABLE_LLM_RERANK` — Claude may adjust the heuristic score. */
  llmRerank: z.boolean(),
  /** `ENABLE_SCRAPERS` — the browser-driven sources are startable. */
  scrapers: z.boolean(),
});
export type Capabilities = z.infer<typeof capabilitiesSchema>;

/** Sources plus server capability switches, returned by the source discovery endpoint. */
export const sourceCatalogSchema = z.object({
  sources: z.array(sourceInfoSchema),
  capabilities: capabilitiesSchema,
});
export type SourceCatalog = z.infer<typeof sourceCatalogSchema>;

/**
 * Shape of every failed API response, as written by apps/api/src/errors.ts: a flat envelope with a stable
 * machine code, client-safe text and the request id. Details carry field paths and issue codes only.
 */
export const apiErrorSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type ApiErrorEnvelope = z.infer<typeof apiErrorSchema>;

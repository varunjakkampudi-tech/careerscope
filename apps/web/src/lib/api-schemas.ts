/**
 * Runtime schemas for every JSON body the web app reads from the API. Each parser is passed to
 * apiParsed (see api.ts), so a response that does not match what a screen reads is rejected
 * at the boundary instead of failing later inside a component. Types are inferred from the
 * schemas, so the type a component sees is always the shape that was actually checked.
 *
 * Schemas list the fields the screens read, as the route handlers in apps/api/src/app.ts
 * return them (dates are ISO strings on the wire). Unknown keys are dropped. Validators are
 * shape-only: the server already applied its own limits, and the browser must not reject stored
 * data because a limit was tightened later.
 */

import './zod-config';
import { z } from 'zod';
import {
  EMPLOYMENT_TYPES,
  INDUSTRIES,
  LAUNCH_JOB_SOURCE_CANDIDATES,
  derivedResumeSchema,
  jobFeedbackReasonSchema,
  matchBreakdownSchema,
  resumeFieldCorrectionsSchema,
  resumeSkillCorrectionsSchema,
  resumeImportFieldsSchema,
  salarySchema,
} from '@careerscope/shared';

/** Message for a response that parsed as JSON but not as the expected shape. Fixed, so no server content reaches the screen. */
const UNEXPECTED_RESPONSE = 'The server sent an unexpected response. Please try again.';

/** Builds the parse function apiParsed expects: returns the typed body or throws a fixed-message Error. */
function parser<S extends z.ZodType>(schema: S): (body: unknown) => z.output<S> {
  return (body) => {
    const result = schema.safeParse(body);
    if (!result.success) throw new Error(UNEXPECTED_RESPONSE);
    return result.data;
  };
}

/* ---------------------------------- Session --------------------------------- */

const sessionSchema = z.object({
  authenticated: z.boolean(),
  csrf: z.string().optional(),
  sessionId: z.string().optional(),
  email: z.string().optional(),
  emailVerifiedAt: z.string().nullable().optional(),
  registrationEnabled: z.boolean().optional(),
  legalDocuments: z
    .object({
      termsVersion: z.string(),
      termsUrl: z.string(),
      privacyVersion: z.string(),
      privacyUrl: z.string(),
    })
    .optional(),
  emailOtpEnabled: z.boolean().optional(),
  legalAcceptanceEnabled: z.boolean().optional(),
  testUsersEnabled: z.boolean().optional(),
  testAccounts: z
    .array(z.object({ email: z.string(), role: z.enum(['candidate', 'admin']) }))
    .optional(),
  testUser: z.enum(['candidate', 'admin']).optional(),
  /** Capability flag kept for the response shape; always false. */
  aiEnabled: z.boolean().optional(),
  /**
   * A stable, opaque per-user digest used in query-cache keys. Present **only**
   * when `authenticated` is true; the server's unauthenticated branch omits it.
   *
   * It is a SHA-256 digest of the user id, not the id itself, and not
   * anything derived from the session token. Deliberately:
   *
   * - **not the raw user id** — every API route derives it from the session
   *   and never from input, so publishing it would put the one value that must
   *   never be client-supplied into client hands;
   * - **not `email`** — that is optional and mutable, so it is an identity
   *   *proxy* rather than an identity, and an absent one silently produces a
   *   user-agnostic key;
   * - **not per-session** — a value that changed on each sign-in would churn
   *   the whole cache for no extra isolation.
   */
  owner: z.string().optional(),
});
/** Body of GET /api/session. Fields beyond authenticated are present only for the matching branch. */
export type Session = z.infer<typeof sessionSchema>;
export const parseSession = parser(sessionSchema);

/* --------------------------------- Account ---------------------------------- */

const accountSessionSchema = z.object({
  id: z.string(),
  createdAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  deviceLabel: z.string(),
  current: z.boolean(),
});
export type AccountSession = z.infer<typeof accountSessionSchema>;
export const parseAccountSessions = parser(z.object({ sessions: z.array(accountSessionSchema) }));

const marketingConsentSchema = z.object({ optedIn: z.boolean(), version: z.string().nullable() });
export const parseMarketingConsent = parser(marketingConsentSchema);

const consentRevokeActionSchema = z.object({
  method: z.enum(['POST', 'PUT']),
  path: z.string(),
  body: z.record(z.string(), z.unknown()),
  available: z.boolean(),
});
const consentChannelSchema = z.object({ inApp: z.boolean(), email: z.boolean() });
const consentRegistryEntrySchema = z.object({
  id: z.enum([
    'marketing',
    'recruiter_discoverability',
    'scheduled_discovery',
    'notification_channels',
    'mailbox_integration',
  ]),
  state: z.enum(['granted', 'not_granted', 'not_recorded', 'not_available']),
  recordedAt: z.string().nullable(),
  version: z.string().nullable(),
  channels: z
    .object({
      interview: consentChannelSchema,
      jobMatch: consentChannelSchema,
      application: consentChannelSchema,
      recruiter: consentChannelSchema,
    })
    .nullable(),
  revoke: consentRevokeActionSchema.nullable(),
});
export type ConsentRegistryEntry = z.infer<typeof consentRegistryEntrySchema>;
export const parseConsentRegistry = parser(
  z.object({
    consents: z.array(consentRegistryEntrySchema),
    deletion: consentRevokeActionSchema,
  }),
);

/** Application email classification (12.14/12.15): pasted text only, never stored. */
const emailClassificationSchema = z.object({
  category: z.enum([
    'application_received',
    'assessment',
    'interview_invitation',
    'offer',
    'rejection',
    'recruiter_outreach',
    'job_alert',
    'other',
  ]),
  confidence: z.enum(['high', 'medium', 'low']),
  signals: z.array(z.string()),
  scores: z.object({
    application_received: z.number(),
    assessment: z.number(),
    interview_invitation: z.number(),
    offer: z.number(),
    rejection: z.number(),
    recruiter_outreach: z.number(),
    job_alert: z.number(),
  }),
  detectedEvents: z.array(
    z.object({
      type: z.enum(['interview', 'offer', 'rejection', 'assessment', 'deadline']),
      confidence: z.enum(['high', 'medium', 'low']),
      signals: z.array(z.string()),
    }),
  ),
  dates: z.array(z.string()),
  times: z.array(z.string()),
  linkHosts: z.array(z.string()),
  actionRequired: z.boolean(),
  deadlineMentioned: z.boolean(),
  suggestedLeadStatus: z.enum(['applied', 'interviewing', 'offer', 'rejected']).nullable(),
  requiresCandidateConfirmation: z.boolean(),
  needsReview: z.boolean(),
  textStored: z.literal(false),
});
export type EmailClassification = z.infer<typeof emailClassificationSchema>;
export const parseEmailClassification = parser(emailClassificationSchema);

/**
 * Bullet rewrite suggestion (10.07) with AI quota/cost status (10.14).
 * Unknown fields are dropped at this boundary, so a credential, model or
 * owner field could never reach the resume-builder panel even if a server
 * sent one.
 */
const bulletRewriteSchema = z.object({
  suggestion: z.string().nullable(),
  source: z.enum(['ai', 'deterministic']),
  fallbackReason: z
    .enum([
      'disabled',
      'invalid-config',
      'invalid-request',
      'input-too-large',
      'budget-exhausted',
      'unavailable',
      'timeout',
      'provider-error',
      'invalid-response',
      'ai-output-rejected',
    ])
    .nullable(),
  changes: z.array(z.string()),
  requiresCandidateConfirmation: z.literal(true),
  textStored: z.literal(false),
  ai: z.object({
    enabled: z.boolean(),
    state: z.enum(['enabled', 'disabled', 'invalid-config']),
    requestCostMicroUsd: z.number(),
    quota: z.object({
      hardCapMicroUsd: z.number(),
      configuredCapMicroUsd: z.number().nullable(),
      spentMicroUsd: z.number().nullable(),
      remainingMicroUsd: z.number().nullable(),
      scope: z.literal('in-process'),
      zeroDataRetentionRequired: z.literal(true),
      userDaily: z.object({
        capMicroUsd: z.number(),
        spentMicroUsd: z.number(),
        remainingMicroUsd: z.number(),
        scope: z.literal('per-user-daily'),
      }),
    }),
  }),
});
export type BulletRewrite = z.infer<typeof bulletRewriteSchema>;
export const parseBulletRewrite = parser(bulletRewriteSchema);

export const parseEmailChangeVerification = parser(
  z.object({ verified: z.enum(['current', 'new']), emailChanged: z.boolean() }),
);
export const parseOtpRequest = parser(z.object({ resendAfterSeconds: z.number() }));

export const parseRecoveryStatus = parser(
  z.object({
    configured: z.boolean(),
    verifiedAt: z.string().nullable(),
    cooldownEndsAt: z.string().nullable(),
    available: z.boolean(),
  }),
);
export const parseLegalStatus = parser(
  z.object({
    acceptanceRequired: z.boolean(),
    acceptedTermsVersion: z.string().nullable(),
    acceptedPrivacyVersion: z.string().nullable(),
    current: z.object({
      termsVersion: z.string(),
      termsUrl: z.string(),
      privacyVersion: z.string(),
      privacyUrl: z.string(),
    }),
  }),
);

/* ------------------------------ Notifications ------------------------------- */

const notificationItemSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'security',
    'application',
    'interview',
    'job_match',
    'recruiter',
    'digest',
    'marketing',
  ]),
  template: z.string(),
  locale: z.enum(['en', 'te', 'hi']),
  payload: z.record(z.string(), z.string()),
  roundId: z.string().nullable(),
  leadId: z.string().nullable(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
});
export type NotificationItem = z.infer<typeof notificationItemSchema>;
export const parseNotificationList = parser(
  z.object({ items: z.array(notificationItemSchema), unreadCount: z.number() }),
);

const notificationKindPreferencesSchema = z.object({ inApp: z.boolean(), email: z.boolean() });
const notificationPreferencesSchema = z.object({
  interviewRemindersInAppEnabled: z.boolean(),
  kinds: z.object({
    interview: notificationKindPreferencesSchema,
    jobMatch: notificationKindPreferencesSchema,
    application: notificationKindPreferencesSchema,
    recruiter: notificationKindPreferencesSchema,
  }),
  locale: z.enum(['en', 'te', 'hi']),
  timeZone: z.string(),
  quietHours: z.object({ enabled: z.boolean(), start: z.string(), end: z.string() }),
  digest: z.object({ mode: z.enum(['immediate', 'daily']), time: z.string() }),
  jobMatchThresholdPercent: z.number(),
  marketingOptIn: z.boolean(),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
export const parseNotificationPreferences = parser(notificationPreferencesSchema);

/* ---------------------------------- Profile --------------------------------- */

/**
 * A candidate-declared claim. The status literal is deliberate: if a response
 * ever claimed a verified status, parsing fails instead of displaying it.
 */
const verificationClaimSchema = z.object({
  id: z.string().uuid(),
  type: z.enum([
    'education',
    'employment',
    'certification',
    'identity-document',
    'profile-link',
    'other',
  ]),
  issuer: z.string(),
  reference: z.string(),
  date: z.string(),
  status: z.literal('claimed-unverified'),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type VerificationClaim = z.infer<typeof verificationClaimSchema>;
export const parseVerificationClaims = parser(
  z.object({ claims: z.array(verificationClaimSchema).max(20) }),
);
export const parseVerificationClaim = parser(z.object({ claim: verificationClaimSchema }));
export const parseProfileVisibility = parser(z.object({ visibility: z.literal('private') }));

const profileDataSchema = z.object({
  candidate: z.object({
    fullName: z.string(),
    email: z.string(),
    phone: z.string().default(''),
    location: z.string(),
    segment: z.enum(['student', 'fresher', 'experienced']).optional(),
    education: z.array(z.string()).default([]),
    experience: z.array(z.string()).default([]),
    graduationYear: z.number().optional(),
    projects: z.array(z.string()).default([]),
    linkedin: z.string().default(''),
    github: z.string().default(''),
    portfolio: z.string().default(''),
  }),
  preferences: z.object({
    titles: z.array(z.string()),
    techStack: z.array(z.string()),
    locations: z.array(z.string()).default([]),
    remoteOnly: z.boolean().default(false),
    minSalary: z.number().nullable().default(null),
    minSalaryCurrency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/)
      .nullable()
      .default(null),
    employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).default(['fulltime']),
    excludeKeywords: z.array(z.string()).default([]),
    excludeCompanies: z.array(z.string()).default([]),
    preferredIndustries: z.array(z.enum(INDUSTRIES)).max(12).default([]),
  }),
  application: z
    .object({
      currentCtc: z.string().default(''),
      expectedCtc: z.string().default(''),
      noticePeriodDays: z.number().default(0),
      availabilityStatus: z.enum(['immediate', 'notice_period', 'not_specified']).optional(),
      preferredContactMethod: z.enum(['email', 'phone', 'no_preference']).default('no_preference'),
      willingToRelocate: z.boolean().default(true),
      yearsOfExperience: z.number().nullable().default(null),
    })
    .transform((application) => ({
      ...application,
      availabilityStatus:
        application.availabilityStatus ??
        (application.noticePeriodDays === 0 ? 'immediate' : 'notice_period'),
    })),
  resumeId: z.string().nullable().default(null),
  resumeImportFields: resumeImportFieldsSchema.default([]),
  accessibility: z.object({ reducedMotion: z.boolean().default(false) }).optional(),
  verificationClaims: z.array(verificationClaimSchema).max(20).default([]),
  privacy: z.object({ visibility: z.literal('private') }).default({ visibility: 'private' }),
});

const profileResponseSchema = z.object({
  revision: z.number(),
  profile: profileDataSchema.nullable(),
  updatedAt: z.string().nullable(),
});
/** Body of GET and PUT /api/profile; profile is null before the first save. */
export type ProfileResponse = z.infer<typeof profileResponseSchema>;
export const parseProfileResponse = parser(profileResponseSchema);

export const parseAccessibilityPreference = parser(z.object({ reducedMotion: z.boolean() }));

/** The owner-scoped profile fields used by the dashboard skills and completeness panels. */
export const parseDashboardProfile = parser(
  z.object({
    revision: z.number(),
    profile: z
      .object({
        candidate: z.object({
          fullName: z.string(),
          email: z.string(),
          location: z.string(),
          segment: z.enum(['student', 'fresher', 'experienced']).optional(),
          education: z.array(z.string()).default([]),
          experience: z.array(z.string()).default([]),
          projects: z.array(z.string()).default([]),
        }),
        preferences: z.object({ techStack: z.array(z.string()), titles: z.array(z.string()) }),
      })
      .nullable(),
  }),
);

const evidenceSchema = z.object({ field: z.string(), value: z.string() });
const preparationReportSchema = z.object({
  profileRevision: z.number(),
  status: z.enum(['profile-required', 'review-required']),
  limitations: z.array(z.string()),
  checks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      state: z.enum(['review', 'not-assessed']),
      detail: z.string(),
      evidence: z.array(evidenceSchema),
    }),
  ),
  questions: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['clarification', 'practice']),
      question: z.string(),
      evidence: z.array(evidenceSchema),
    }),
  ),
});
/** Body of GET /api/preparation. */
export type PreparationReport = z.infer<typeof preparationReportSchema>;
export const parsePreparationReport = parser(preparationReportSchema);

export const parseSystemDesignExercises = parser(
  z.object({
    exercises: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        prompt: z.string(),
        constraints: z.array(z.string()),
        structure: z.array(z.string()),
      }),
    ),
  }),
);
export const parseSystemDesignReview = parser(
  z.object({
    exerciseId: z.string(),
    wordCount: z.number(),
    covered: z.array(z.object({ id: z.string(), label: z.string() })),
    missing: z.array(z.object({ id: z.string(), label: z.string(), hint: z.string() })),
    limitations: z.array(z.string()),
  }),
);

/* ---------------------------------- Resumes --------------------------------- */

const resumeListSchema = z.object({
  enabled: z.boolean(),
  cancellationEnabled: z.boolean().optional(),
  items: z.array(
    z.object({
      id: z.string(),
      bytes: z.number(),
      contentType: z.string(),
      createdAt: z.string(),
      targetRole: z.string().nullable(),
      versionGroupId: z.string().uuid(),
      versionNumber: z.number().int().positive(),
      status: z.string(),
      // Server decision: only then does the panel offer cancel.
      cancellable: z.boolean().optional(),
    }),
  ),
});
/** Body of GET /api/resumes. */
export const parseResumeList = parser(resumeListSchema);

const resumeParseOutcomeSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('parsed'),
    parsed: z.object({
      // Optional only so older stored fixtures without a format still read;
      // the parser always records one.
      format: z.enum(['pdf', 'docx']).optional(),
      text: z.string(),
      derived: derivedResumeSchema,
    }),
  }),
  z.object({
    status: z.literal('rejected'),
    errorCode: z.enum(['invalid_document', 'processing_failed']),
  }),
]);
const resumeDetailSchema = z.object({
  id: z.string(),
  status: z.string(),
  result: resumeParseOutcomeSchema.nullable(),
  /** Owner's saved per-field corrections for this parsed result. */
  corrections: resumeFieldCorrectionsSchema.default([]),
  /** Owner's saved per-skill corrections for this parsed result. */
  skillCorrections: resumeSkillCorrectionsSchema.default([]),
});
export type ResumeFieldCorrection = z.infer<typeof resumeFieldCorrectionsSchema>[number];
/** Body of PUT /api/resumes/:id/corrections. */
export const parseResumeCorrections = parser(
  z.object({ id: z.string(), corrections: resumeFieldCorrectionsSchema }),
);
export type ResumeSkillCorrection = z.infer<typeof resumeSkillCorrectionsSchema>[number];
/** Body of PUT /api/resumes/:id/skill-corrections. */
export const parseResumeSkillCorrections = parser(
  z.object({ id: z.string(), skillCorrections: resumeSkillCorrectionsSchema }),
);
/** Facts a parsed resume proposes for the profile form. */
export type ResumeProposal = Extract<
  z.infer<typeof resumeParseOutcomeSchema>,
  { status: 'parsed' }
>['parsed']['derived'];
const parseResumeDetailBody = parser(resumeDetailSchema);

/** Bind the response to the version the candidate selected before caching it. */
export function parseResumeDetail(expectedId: string) {
  return (body: unknown) => {
    const detail = parseResumeDetailBody(body);
    if (detail.id !== expectedId) throw new Error('The server returned the wrong résumé version.');
    return detail;
  };
}
export const parseResumeStatus = parser(z.object({ id: z.string(), status: z.string() }));
export const parseResumeUpload = parser(z.object({ id: z.string() }));

/* ------------------------------ Searches and jobs --------------------------- */

const searchSourceSchema = z.enum([
  'remoteok',
  'himalayas',
  'greenhouse',
  'lever',
  'ashby',
  'workable',
]);

const collectedJobSchema = z.object({
  fingerprint: z.string(),
  sourceJobId: z.string().optional(),
  title: z.string(),
  company: z.string(),
  location: z.string(),
  description: z.string(),
  // 'manual' = candidate-entered save-from-URL lead; never provider-collected.
  source: z.union([searchSourceSchema, z.literal('manual')]),
  sourceUrl: z.string(),
  sourceLinks: z
    .array(
      z.object({
        source: z.union([searchSourceSchema, z.literal('manual')]),
        url: z.string(),
      }),
    )
    .optional(),
  applyUrl: z.string(),
  postedAt: z.string().nullable(),
  isRemote: z.boolean().optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
  salary: salarySchema.optional(),
  companyWebsite: z.string().nullable().optional(),
  match: matchBreakdownSchema.nullable(),
});
/** Stored per-source results shared by history and run detail. */
const searchSourceOutcomesSchema = z
  .array(
    z
      .object({
        source: searchSourceSchema,
        status: z.enum(['completed', 'empty', 'failed']),
        accepted: z.number(),
        limited: z.boolean(),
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
      .refine(
        (outcome) =>
          (outcome.errorCode !== 'source_permission_pending' &&
            outcome.errorCode !== 'source_suspended') ||
          outcome.durationMs == null,
      ),
  )
  .nullable();
export type SearchSourceOutcome = NonNullable<z.infer<typeof searchSourceOutcomesSchema>>[number];
const searchRunSchema = z.object({
  id: z.string(),
  status: z.string(),
  createdAt: z.string(),
  sourceOutcomes: searchSourceOutcomesSchema.optional(),
  request: z.object({ query: z.string() }),
});
export const parseSearchRuns = parser(z.object({ items: z.array(searchRunSchema) }));
/** Result of clearing settled search history (8.05): how many runs were deleted. */
export const parseSearchHistoryCleared = parser(z.object({ deleted: z.number().int().min(0) }));

const jobSourceCatalogSchema = z.object({
  items: z.array(
    z.object({
      id: z.enum(LAUNCH_JOB_SOURCE_CANDIDATES),
      label: z.string(),
      available: z.boolean(),
      unavailableReason: z.string().nullable(),
    }),
  ),
});
export const parseJobSourceCatalog = parser(jobSourceCatalogSchema);

const searchDetailSchema = z.object({
  runId: z.string(),
  status: z.string(),
  request: z.object({
    query: z.string(),
    sources: z.array(searchSourceSchema),
    useProfileTitles: z.boolean().optional(),
  }),
  sourceOutcomes: searchSourceOutcomesSchema,
  jobs: z.array(
    z.object({
      id: z.string(),
      data: collectedJobSchema,
      feedbackReason: jobFeedbackReasonSchema.nullable(),
      observation: z
        .object({
          firstSeenAt: z.iso.datetime(),
          lastSeenAt: z.iso.datetime(),
          claimedDateAdvances: z.number().int().nonnegative().optional(),
        })
        .nullish(),
    }),
  ),
  events: z.array(
    z.object({
      cursor: z.string(),
      type: z.string(),
      createdAt: z.string(),
      // Per-source progress (8.06); null/absent on run-level and legacy
      // events, which read as unknown.
      sourceProgress: z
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
        .nullable()
        .optional(),
    }),
  ),
});
export type SearchSourceProgress = NonNullable<SearchDetail['events'][number]['sourceProgress']>;
/** Body of GET /api/searches/:id. */
export type SearchDetail = z.infer<typeof searchDetailSchema>;
export const parseSearchDetail = parser(searchDetailSchema);

/** The part of a search detail the dashboard recommended-jobs and top-skills panels read. */
const dashboardSearchDetailSchema = z.object({
  status: z.string(),
  jobs: z.array(
    z.object({
      id: z.string(),
      data: z.object({
        title: z.string(),
        company: z.string(),
        location: z.string(),
        source: z.union([searchSourceSchema, z.literal('manual')]),
        sourceUrl: z.string(),
        isRemote: z.boolean().optional(),
        employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
        salary: salarySchema.optional(),
        match: z.object({ score: z.number(), matchedSkills: z.array(z.string()) }).nullable(),
      }),
    }),
  ),
});
export type DashboardSearchDetail = z.infer<typeof dashboardSearchDetailSchema>;
export const parseDashboardSearchDetail = parser(dashboardSearchDetailSchema);

export const parseSearchCreated = parser(z.object({ runId: z.string() }));
export const parseJobFeedback = parser(
  z.object({ reason: jobFeedbackReasonSchema, reportedForReview: z.boolean() }),
);

/* ----------------------------------- Leads ---------------------------------- */

const leadStatusSchema = z.enum([
  'saved',
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'withdrawn',
  'archived',
]);
const applicationEvidenceSchema = z.object({
  method: z.string(),
  appliedAt: z.string(),
  confirmation: z.enum(['unknown', 'received', 'not_received']),
  source: z.string(),
  confidence: z.enum(['unknown', 'low', 'medium', 'high']),
});
export const withdrawalReasonSchema = z.enum([
  'accepted_other_offer',
  'role_not_fit',
  'compensation',
  'location_or_remote',
  'process_too_slow',
  'no_longer_interested',
  'other',
]);
export type WithdrawalReason = z.infer<typeof withdrawalReasonSchema>;
const withdrawalSchema = z.object({ reason: withdrawalReasonSchema, note: z.string() });
const leadSchema = z.object({
  id: z.string(),
  data: collectedJobSchema,
  notes: z.string(),
  status: leadStatusSchema,
  applicationEvidence: applicationEvidenceSchema.nullable(),
  withdrawal: withdrawalSchema.nullable(),
  employerAcknowledgement: z
    .object({ receivedAt: z.string(), source: z.string(), reference: z.string().nullable() })
    .nullable(),
  tags: z.array(z.string()),
  customStageId: z.string().nullable().optional(),
  customStageName: z.string().nullable().optional(),
  livenessStatus: z.enum(['unknown', 'live', 'stale']),
  livenessCheckedAt: z.string().nullable(),
  revision: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  statusChangedAt: z.string().optional(),
});
/** A saved lead as the API returns it (dates as ISO strings). */
export type Lead = z.infer<typeof leadSchema>;
const applicationStagesSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      position: z.number(),
      leadCount: z.number(),
      createdAt: z.string(),
    }),
  ),
});
export type ApplicationStages = z.infer<typeof applicationStagesSchema>;
export const parseApplicationStages = parser(applicationStagesSchema);
export const parseApplicationStageCreated = parser(
  z.object({
    id: z.string(),
    name: z.string(),
    position: z.number(),
    leadCount: z.number(),
    createdAt: z.string(),
  }),
);
export const parseApplicationStageRemoved = parser(
  z.object({ id: z.string(), removed: z.literal(true) }),
);
export const parseLead = parser(leadSchema);
export const parseLeadByJob = parser(z.object({ lead: leadSchema.nullable() }));
export const parseLeadPage = parser(
  z.object({ items: z.array(leadSchema), nextCursor: z.string().nullable() }),
);

/** Bulk archive result (9.02): archived vs skipped lead ids, request order kept. */
export const parseBulkArchiveLeads = parser(
  z.object({ archived: z.array(z.string()), skipped: z.array(z.string()) }),
);

const leadHistorySchema = z.object({
  revision: z.number(),
  previousStatus: leadStatusSchema.nullable(),
  status: leadStatusSchema,
  notesChanged: z.boolean(),
  applicationEvidenceChanged: z.boolean(),
  applicationEvidence: applicationEvidenceSchema.nullable(),
  withdrawalChanged: z.boolean(),
  withdrawal: withdrawalSchema.nullable(),
  statusSource: z.literal('candidate-approved-from-pasted-text').nullable().optional(),
  tagsChanged: z.boolean(),
  tags: z.array(z.string()),
  createdAt: z.string(),
});
/** One revision of a lead. */
export const parseLeadHistoryPage = parser(
  z.object({ items: z.array(leadHistorySchema), nextCursor: z.number().nullable() }),
);

/** Status proposal from pasted text (12.16): classification only, never the pasted text. */
const leadStatusProposalSchema = z.object({
  id: z.string(),
  leadId: z.string(),
  proposedStatus: z.enum(['applied', 'interviewing', 'offer', 'rejected']),
  confidence: z.enum(['high', 'medium', 'low']),
  signals: z.array(z.string()),
  snippetHash: z.string(),
  snippetLength: z.number(),
  baseStatus: leadStatusSchema,
  baseRevision: z.number(),
  state: z.enum(['pending', 'approved', 'rejected', 'superseded']),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type LeadStatusProposal = z.infer<typeof leadStatusProposalSchema>;
export const parseLeadStatusProposal = parser(leadStatusProposalSchema);
export const parseLeadStatusProposals = parser(
  z.object({ items: z.array(leadStatusProposalSchema) }),
);
export const parseLeadStatusProposalDecision = parser(
  z.object({ lead: leadSchema, proposal: leadStatusProposalSchema }),
);

/** Possible duplicate applications for a lead (9.12); warning data only. */
export const parsePossibleDuplicates = parser(
  z.object({
    entries: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        company: z.string(),
        location: z.string(),
        status: leadStatusSchema,
        statusChangedAt: z.string(),
        reason: z.literal('same-canonical-title-company'),
      }),
    ),
  }),
);

/** Pipeline counts by status (9.13). */
export const parsePipeline = parser(
  z.object({
    stages: z.array(
      z.object({
        status: z.string(),
        count: z.number(),
        oldestDays: z.number(),
        stalled: z.number(),
      }),
    ),
    stalledActive: z.number(),
  }),
);

/** Stalled leads list (9.10/9.13). */
export const parseStalledLeads = parser(
  z.object({
    entries: z.array(
      z.object({
        id: z.string(),
        fingerprint: z.string(),
        status: z.string(),
        hasNotes: z.boolean(),
        statusChangedAt: z.string(),
        daysSinceChange: z.number(),
        title: z.string().nullable(),
        company: z.string().nullable(),
      }),
    ),
  }),
);

/** Application analytics aggregate (9.13); fractions are null when unknown. */
export const parseApplicationAnalytics = parser(
  z.object({
    total: z.number(),
    funnel: z.array(z.object({ status: z.string(), count: z.number() })),
    response: z.object({
      acknowledged: z.number(),
      denominator: z.number(),
      fraction: z.number().nullable(),
    }),
    medianDaysInCurrentStatus: z.number().nullable(),
    coverage: z.object({
      withStatusChangedAt: z.number(),
      total: z.number(),
      fraction: z.number().nullable(),
    }),
    stalled: z.number(),
    thresholds: z.object({ savedDays: z.number(), appliedInterviewingDays: z.number() }),
    // Dated, prioritised follow-up queue (9.10) planned by the API from the
    // candidate's own recorded state. The default keeps payloads from
    // before the queue existed parseable as an honest empty queue.
    followUps: z
      .object({
        items: z.array(
          z.object({
            leadId: z.string().nullable(),
            title: z.string().nullable(),
            company: z.string().nullable(),
            status: z.string(),
            action: z.string(),
            dueAt: z.string(),
            daysInStatus: z.number(),
            daysOverdue: z.number(),
            priority: z.string(),
          }),
        ),
        totalDue: z.number(),
        truncated: z.number(),
        excludedUndated: z.number(),
        byAction: z.record(z.string(), z.number()),
        thresholdsDays: z.object({
          saved: z.number(),
          applied: z.number(),
          interviewing: z.number(),
          offer: z.number(),
        }),
      })
      .default({
        items: [],
        totalDue: 0,
        truncated: 0,
        excludedUndated: 0,
        byAction: {},
        thresholdsDays: { saved: 7, applied: 14, interviewing: 14, offer: 3 },
      }),
  }),
);

/** The part of a lead page the dashboard counts and activity feed read. */
const dashboardLeadPageSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      data: z.object({ title: z.string(), company: z.string() }),
      createdAt: z.string(),
    }),
  ),
  nextCursor: z.string().nullable(),
});
export type DashboardLeadPage = z.infer<typeof dashboardLeadPageSchema>;
export const parseDashboardLeadPage = parser(dashboardLeadPageSchema);

/* -------------------------------- Interviews -------------------------------- */

const interviewRoundSchema = z.object({
  id: z.string(),
  leadId: z.string(),
  title: z.string(),
  startsAt: z.string(),
  timeZone: z.string(),
  format: z.enum(['video', 'phone', 'onsite', 'other']),
  status: z.enum(['scheduled', 'completed', 'cancelled']),
  contacts: z.array(
    z.object({ name: z.string(), role: z.string().nullable(), email: z.string().nullable() }),
  ),
  checklist: z.array(z.object({ id: z.string(), label: z.string(), completed: z.boolean() })),
  notes: z.string(),
  reminderAt: z.string().nullable(),
  // Structured feedback (11.12), candidate-recorded only. Defaults keep
  // payloads from before the fields existed parseable.
  feedbackOutcome: z
    .enum(['pending', 'advanced', 'rejected', 'offer', 'no_decision'])
    .default('pending'),
  feedbackOutcomeReason: z.string().default(''),
  feedbackStrengths: z.string().default(''),
  feedbackImprovements: z.string().default(''),
  feedbackFollowUpAction: z.string().default(''),
  feedbackFollowUpAt: z.string().nullable().default(null),
  resumeUploadIds: z.array(z.string()),
  revision: z.number(),
});
/** An interview round as the API returns it. */
export type InterviewRound = z.infer<typeof interviewRoundSchema>;
export const parseInterviewRound = parser(interviewRoundSchema);
export const parseInterviewRounds = parser(z.object({ items: z.array(interviewRoundSchema) }));

/* ------------------------- Insights, admin, builder ------------------------ */

export const parseInsights = parser(
  z.object({
    insights: z.object({
      applicationsByStatus: z.record(z.string(), z.number()),
      totalApplications: z.number(),
      postingsSeen: z.number(),
      salaryDisclosedPostings: z.number(),
      salaryDisclosureShare: z.number(),
      medianAnnualDisclosed: z.number().nullable(),
      medianCurrency: z.string().nullable(),
      note: z.string(),
    }),
    skillGaps: z.array(z.object({ skill: z.string(), postings: z.number(), share: z.number() })),
    sampledLeads: z.number(),
  }),
);
export type Insights = ReturnType<typeof parseInsights>;

/** Membership-scoped employer dashboard (13.04); counts only, no candidate data. */
const recruiterDashboardSchema = z.object({
  employers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      domain: z.string(),
      verificationStatus: z.enum(['unverified', 'pending', 'verified', 'rejected', 'suspended']),
      teamRole: z.enum(['viewer', 'recruiter', 'admin', 'owner']),
      totalPostings: z.number(),
      postingsByStatus: z.object({
        draft: z.number(),
        pendingApproval: z.number(),
        published: z.number(),
        paused: z.number(),
        expired: z.number(),
        rejected: z.number(),
      }),
    }),
  ),
});
export type RecruiterDashboard = z.infer<typeof recruiterDashboardSchema>;
export const parseRecruiterDashboard = parser(recruiterDashboardSchema);

/**
 * Recruiting analytics (13.14) for one employer: aggregate pipeline-stage
 * counts only, no candidate identity, contact or photo data. hireRate is
 * null (unknown) when the pipeline is empty, never 0.
 */
const recruiterAnalyticsSchema = z.object({
  employerId: z.string(),
  total: z.number(),
  byStage: z.object({
    sourced: z.number(),
    invited: z.number(),
    screening: z.number(),
    interview: z.number(),
    offer: z.number(),
    hired: z.number(),
    rejected: z.number(),
    withdrawn: z.number(),
  }),
  hireRate: z.number().nullable(),
});
export type RecruiterAnalytics = z.infer<typeof recruiterAnalyticsSchema>;
export const parseRecruiterAnalytics = parser(recruiterAnalyticsSchema);

/**
 * Employer postings (13.05/13.06) for the job creation and approval
 * screens: this employer's postings only, no candidate data. The
 * submitter is only whether it was the caller (four-eyes rule).
 */
const recruiterPostingStatusSchema = z.enum([
  'draft',
  'pending_approval',
  'published',
  'paused',
  'expired',
  'rejected',
]);
const recruiterPostingsSchema = z.object({
  employerId: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      status: recruiterPostingStatusSchema,
      submittedBySelf: z.boolean(),
      expiresAt: z.string().nullable(),
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});
export type RecruiterPostings = z.infer<typeof recruiterPostingsSchema>;
export const parseRecruiterPostings = parser(recruiterPostingsSchema);
export const parseRecruiterPostingCreated = parser(
  z.object({ id: z.string(), status: z.literal('draft') }),
);
export const parseRecruiterPostingAction = parser(
  z.object({ id: z.string(), status: recruiterPostingStatusSchema }),
);
export const parseRecruiterPostingEdited = parser(
  z.object({
    id: z.string(),
    employerId: z.string(),
    title: z.string(),
    description: z.string(),
    status: z.literal('draft'),
    expiresAt: z.string().nullable(),
  }),
);

/**
 * Consenting candidate search results (13.09): ranked candidate
 * identifiers with matched/missing skills and score only. There is no
 * name, photo or contact field to read, by design.
 */
const recruiterCandidateMatchesSchema = z.object({
  items: z.array(
    z.object({
      candidateId: z.string(),
      scorePercent: z.number(),
      matchedRequired: z.array(z.string()),
      missingRequired: z.array(z.string()),
      matchedPreferred: z.array(z.string()),
    }),
  ),
});
export type RecruiterCandidateMatches = z.infer<typeof recruiterCandidateMatchesSchema>;
export const parseRecruiterCandidateMatches = parser(recruiterCandidateMatchesSchema);
/** Invitation sent from candidate search results (13.09/13.11): state only. */
export const parseRecruiterInvitationCreated = parser(
  z.object({
    id: z.string(),
    employerId: z.string(),
    candidateId: z.string(),
    status: z.literal('sent'),
    pipelineStage: z.literal('invited'),
  }),
);

/**
 * Applicant review (13.08) for one employer: invitation id, candidate
 * reference id only, status, pipeline stage, timestamps, the recorded
 * consent state and skills (present only while consent is discoverable).
 * There is no name, photo or contact field to read, and unknown keys —
 * including any identity field a server ever sent — are dropped here.
 */
const recruiterApplicantsSchema = z.object({
  employerId: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      candidateId: z.string(),
      status: z.enum(['sent', 'accepted', 'declined', 'withdrawn', 'expired']),
      pipelineStage: z.enum([
        'sourced',
        'invited',
        'screening',
        'interview',
        'offer',
        'hired',
        'rejected',
        'withdrawn',
      ]),
      createdAt: z.string(),
      updatedAt: z.string(),
      consentState: z.enum(['discoverable', 'withdrawn', 'not_recorded']),
      skills: z.array(z.string()),
    }),
  ),
});
export type RecruiterApplicants = z.infer<typeof recruiterApplicantsSchema>;
export const parseRecruiterApplicants = parser(recruiterApplicantsSchema);

/** Pipeline move result for one accepted invitation (13.08/13.12). */
export const parseRecruiterPipelineMove = parser(
  z.object({
    id: z.string(),
    status: z.literal('accepted'),
    pipelineStage: z.enum(['screening', 'interview', 'offer', 'hired', 'rejected']),
  }),
);

/**
 * Employer audit history (13.16) for one employer, admin-and-above:
 * action, target, actor role, allowlisted state fields and time only.
 * There is no actor, candidate or member identifier, contact or photo
 * field to read, and unknown keys are dropped here.
 */
const recruiterAuditHistorySchema = z.object({
  employerId: z.string(),
  nextCursor: z.string().nullable().optional().default(null),
  items: z.array(
    z.object({
      id: z.string(),
      actorRole: z.string(),
      action: z.string(),
      targetType: z.string(),
      targetId: z.string().nullable(),
      state: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
      createdAt: z.string(),
    }),
  ),
});
export type RecruiterAuditHistory = z.infer<typeof recruiterAuditHistorySchema>;
export const parseRecruiterAuditHistory = parser(recruiterAuditHistorySchema);

/**
 * Company profile (13.03) for one employer the caller belongs to:
 * member-visible only, never a public page. Unknown keys are dropped.
 */
const recruiterEmployerProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string(),
  description: z.string(),
  industry: z.string().nullable(),
  headquarters: z.string().nullable(),
  website: z.string().nullable(),
  verificationStatus: z.enum(['unverified', 'pending', 'verified', 'rejected', 'suspended']),
  createdAt: z.string(),
  updatedAt: z.string(),
  teamRole: z.enum(['viewer', 'recruiter', 'admin', 'owner']),
});
export type RecruiterEmployerProfile = z.infer<typeof recruiterEmployerProfileSchema>;
export const parseRecruiterEmployerProfile = parser(recruiterEmployerProfileSchema);

/**
 * Recruiter message thread (13.11): `mine` is the only sender signal, so
 * the other participant is never identified. Unknown keys — including any
 * sender, name, contact or photo field a server ever sent — are dropped.
 */
export const parseRecruiterMessages = parser(
  z.object({
    items: z.array(
      z.object({
        id: z.string(),
        invitationId: z.string(),
        mine: z.boolean(),
        body: z.string(),
        createdAt: z.string(),
      }),
    ),
  }),
);
export const parseRecruiterMessageSent = parser(
  z.object({ id: z.string(), invitationId: z.string(), mine: z.literal(true), body: z.string() }),
);

/**
 * Employer registration (13.01) and verification request (13.02) results:
 * identifiers and verification state only. A created employer is always
 * unverified and a verification request always lands in pending review;
 * unknown keys are dropped at the boundary.
 */
export const parseRecruiterEmployerCreated = parser(
  z.object({ id: z.string(), verificationStatus: z.literal('unverified') }),
);
export const parseRecruiterVerificationRequested = parser(
  z.object({ id: z.string(), verificationStatus: z.literal('pending') }),
);

/**
 * Candidate-side invitations (13.11): only invitations addressed to the
 * signed-in candidate, with the employer claimed name/domain and its
 * verification status, invitation status, pipeline stage and
 * timestamps. There is no other-candidate or recruiter identity,
 * contact or photo field to read; unknown keys are dropped here.
 */
const recruiterInvitationStatusSchema = z.enum([
  'sent',
  'accepted',
  'declined',
  'withdrawn',
  'expired',
]);
const recruiterPipelineStageSchema = z.enum([
  'sourced',
  'invited',
  'screening',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
]);
const candidateInvitationsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      employerId: z.string(),
      employerName: z.string(),
      employerDomain: z.string(),
      employerVerificationStatus: z.enum([
        'unverified',
        'pending',
        'verified',
        'rejected',
        'suspended',
      ]),
      status: recruiterInvitationStatusSchema,
      pipelineStage: recruiterPipelineStageSchema,
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});
export type CandidateInvitations = z.infer<typeof candidateInvitationsSchema>;
export const parseCandidateInvitations = parser(candidateInvitationsSchema);

/** Candidate decision result for one of their own invitations (13.11). */
export const parseCandidateInvitationDecision = parser(
  z.object({
    id: z.string(),
    status: z.enum(['accepted', 'declined']),
    pipelineStage: z.enum(['screening', 'withdrawn']),
  }),
);

/**
 * Interview schedules (13.13) for one invitation, participant-only.
 * Candidate and employer account references in the response are not
 * read here, so they cannot reach the UI; unknown keys are dropped.
 */
const recruiterScheduleStatusSchema = z.enum(['proposed', 'confirmed', 'declined', 'cancelled']);
const recruiterScheduleSchema = z.object({
  id: z.string(),
  invitationId: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  format: z.enum(['video', 'phone', 'in_person']),
  details: z.string(),
  status: recruiterScheduleStatusSchema,
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
const recruiterSchedulesSchema = z.object({ items: z.array(recruiterScheduleSchema) });
export type RecruiterSchedules = z.infer<typeof recruiterSchedulesSchema>;
export const parseRecruiterSchedules = parser(recruiterSchedulesSchema);
export const parseRecruiterScheduleProposed = parser(recruiterScheduleSchema);
export const parseRecruiterScheduleDecision = parser(
  z.object({
    id: z.string(),
    status: z.enum(['confirmed', 'declined', 'cancelled']),
  }),
);

/**
 * Team permissions (13.15) for one employer: member user references,
 * team roles and join timestamps only. No member name, contact or
 * photo field exists to read; unknown identity keys are dropped here.
 */
const employerTeamRoleSchema = z.enum(['viewer', 'recruiter', 'admin', 'owner']);
const recruiterTeamMembersSchema = z.object({
  employerId: z.string(),
  items: z.array(
    z.object({
      userId: z.string(),
      teamRole: employerTeamRoleSchema,
      createdAt: z.string(),
    }),
  ),
});
export type RecruiterTeamMembers = z.infer<typeof recruiterTeamMembersSchema>;
export const parseRecruiterTeamMembers = parser(recruiterTeamMembersSchema);
export const parseRecruiterTeamMemberSaved = parser(
  z.object({
    employerId: z.string(),
    userId: z.string(),
    teamRole: employerTeamRoleSchema,
  }),
);
export const parseRecruiterTeamMemberRemoved = parser(
  z.object({ employerId: z.string(), userId: z.string(), removed: z.literal(true) }),
);

/**
 * Team member invitations (13.15): identifiers, roles, status and expiry
 * only. The invitee view adds the inviting employer name so the invited
 * account knows who is asking; no member identity fields exist to read.
 */
const teamInvitationStatusSchema = z.enum([
  'pending',
  'accepted',
  'declined',
  'revoked',
  'expired',
]);
const recruiterTeamInvitationsSchema = z.object({
  employerId: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      userId: z.string(),
      teamRole: employerTeamRoleSchema,
      status: teamInvitationStatusSchema,
      expiresAt: z.string(),
      createdAt: z.string(),
    }),
  ),
});
export type RecruiterTeamInvitations = z.infer<typeof recruiterTeamInvitationsSchema>;
export const parseRecruiterTeamInvitations = parser(recruiterTeamInvitationsSchema);
export const parseRecruiterTeamInvitationSaved = parser(
  z.object({
    id: z.string(),
    employerId: z.string(),
    userId: z.string().optional(),
    teamRole: employerTeamRoleSchema.optional(),
    status: teamInvitationStatusSchema,
    expiresAt: z.string().optional(),
  }),
);
const recruiterMyInvitationsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      employerId: z.string(),
      employerName: z.string(),
      teamRole: employerTeamRoleSchema,
      status: teamInvitationStatusSchema,
      expiresAt: z.string(),
      createdAt: z.string(),
    }),
  ),
});
export type RecruiterMyInvitations = z.infer<typeof recruiterMyInvitationsSchema>;
export const parseRecruiterMyInvitations = parser(recruiterMyInvitationsSchema);

/**
 * Referral requests the signed-in account is part of (14.04/14.07). The
 * other participant is never identified: a candidate sees the referrer
 * claimed company name only, a referrer sees no candidate name, photo or
 * contact field. Unknown keys are dropped at the boundary.
 */
const referralRequestStatusSchema = z.enum([
  'pending',
  'accepted',
  'declined',
  'introduced',
  'completed',
  'withdrawn',
  'revoked',
  'expired',
]);
const referralRequestsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      role: z.enum(['candidate', 'referrer']),
      status: referralRequestStatusSchema,
      outcome: z.enum(['unknown', 'applied', 'interviewing', 'offer', 'hired', 'not_progressed']),
      message: z.string(),
      companyName: z.string().nullable(),
      candidateConsented: z.boolean(),
      referrerConsented: z.boolean(),
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});
export type ReferralRequests = z.infer<typeof referralRequestsSchema>;
export const parseReferralRequests = parser(referralRequestsSchema);
const referralDirectorySchema = z.object({
  items: z.array(
    z.object({
      reference: z.string(),
      companyName: z.string(),
      companyDomain: z.string(),
    }),
  ),
});
export type ReferralDirectory = z.infer<typeof referralDirectorySchema>;
export const parseReferralDirectory = parser(referralDirectorySchema);
export const parseReferralRequestCreated = parser(
  z.object({ id: z.string(), status: z.literal('pending') }),
);
export const parseReferralDecision = parser(
  z.object({ id: z.string(), status: referralRequestStatusSchema }),
);
export const parseReferralOutcome = parser(
  z.object({
    id: z.string(),
    status: referralRequestStatusSchema,
    outcome: z.enum(['applied', 'interviewing', 'offer', 'hired', 'not_progressed']),
  }),
);
/**
 * Referral message thread (14.06): `mine` is the only sender signal, so
 * the other participant is never identified. Unknown keys are dropped.
 */
export const parseReferralMessages = parser(
  z.object({
    items: z.array(
      z.object({
        id: z.string(),
        requestId: z.string(),
        mine: z.boolean(),
        body: z.string(),
        createdAt: z.string(),
      }),
    ),
  }),
);
export const parseReferralMessageSent = parser(
  z.object({ id: z.string(), requestId: z.string(), mine: z.literal(true), body: z.string() }),
);

/**
 * Own referrer profile (14.01/14.03): claimed company and domains only.
 * The server stores only the work-email domain, never the full address,
 * and the owner reference is dropped here because the screen never
 * needs to render or send it back. Unknown identity fields are dropped.
 */
const verificationStatusSchema = z.enum([
  'unverified',
  'pending',
  'verified',
  'rejected',
  'suspended',
]);
const referrerProfileSchema = z.object({
  companyName: z.string(),
  companyDomain: z.string(),
  workEmailDomain: z.string().nullable(),
  verificationStatus: verificationStatusSchema,
  associationVerified: z.boolean(),
  available: z.boolean(),
  openRequests: z.number(),
  canSignal: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ReferrerProfile = z.infer<typeof referrerProfileSchema>;
export const parseReferrerProfile = parser(z.object({ profile: referrerProfileSchema.nullable() }));
export const parseReferrerProfileSaved = parser(z.object({ profile: referrerProfileSchema }));

/**
 * Admin verification queues (16.06 employers, 14.02 referrers): claimed
 * name/company and domains only. No identity documents exist, and any
 * name, contact or photo field a server ever sent is dropped here. The
 * referrer owner reference is kept only as the decision path identifier
 * and is never rendered.
 */
const adminEmployersSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      domain: z.string(),
      verificationStatus: verificationStatusSchema,
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});
export type AdminEmployers = z.infer<typeof adminEmployersSchema>;
export const parseAdminEmployers = parser(adminEmployersSchema);
const verificationDecisionStatusSchema = z.enum(['verified', 'rejected', 'suspended']);
export const parseAdminEmployerDecision = parser(
  z.object({ id: z.string(), verificationStatus: verificationDecisionStatusSchema }),
);
const adminReferrersSchema = z.object({
  referrers: z.array(
    z.object({
      ownerId: z.string(),
      companyName: z.string(),
      companyDomain: z.string(),
      workEmailDomain: z.string().nullable(),
      verificationStatus: verificationStatusSchema,
      associationVerified: z.boolean(),
      available: z.boolean(),
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});
export type AdminReferrers = z.infer<typeof adminReferrersSchema>;
export const parseAdminReferrers = parser(adminReferrersSchema);
export const parseAdminReferrerDecision = parser(
  z.object({
    ownerId: z.string(),
    verificationStatus: verificationDecisionStatusSchema,
    associationVerified: z.boolean(),
  }),
);

/**
 * Candidate attestation (16.05), claims-only. The own-claim view and the
 * admin queue carry the attestation and its state only; any name, contact,
 * photo or identity-document field a server ever sent is dropped here.
 * `verified_claim` means the claim was reviewed, never identity verified.
 */
const candidateClaimStatusSchema = z.enum([
  'none',
  'pending',
  'verified_claim',
  'rejected',
  'suspended',
  'withdrawn',
]);
export type CandidateClaimStatus = z.infer<typeof candidateClaimStatusSchema>;
const candidateClaimSchema = z.object({
  status: candidateClaimStatusSchema,
  statement: z.string(),
  confirmsOwnProfile: z.boolean(),
  confirmsAccurate: z.boolean(),
  submittedAt: z.string().nullable(),
  decidedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type CandidateClaim = z.infer<typeof candidateClaimSchema>;
export const parseCandidateClaim = parser(z.object({ verification: candidateClaimSchema }));
const adminCandidatesSchema = z.object({
  candidates: z.array(candidateClaimSchema.extend({ ownerId: z.string(), updatedAt: z.string() })),
});
export type AdminCandidates = z.infer<typeof adminCandidatesSchema>;
export const parseAdminCandidates = parser(adminCandidatesSchema);
export const parseAdminCandidateDecision = parser(
  z.object({
    ownerId: z.string(),
    status: z.enum(['verified_claim', 'rejected', 'suspended', 'pending']),
  }),
);

/**
 * Content management (16.11): the administrator editor reads working
 * copies with their validation problems; public guide reads carry the
 * published snapshot only. Unknown fields are dropped either way.
 */
const contentSectionSchema = z.object({
  heading: z.string(),
  paragraphs: z.array(z.string()),
  bullets: z.array(z.string()).optional(),
});
export type ContentSectionView = z.infer<typeof contentSectionSchema>;
const contentEntrySchema = z.object({
  id: z.string(),
  slug: z.string(),
  status: z.enum(['draft', 'in_review', 'scheduled', 'published', 'archived']),
  title: z.string(),
  summary: z.string(),
  metaTitle: z.string(),
  metaDescription: z.string(),
  sections: z.array(contentSectionSchema),
  publishedVersion: z.number(),
  publishedAt: z.string().nullable(),
  scheduledPublishAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  problems: z.array(z.string()),
  nextStatuses: z.array(z.enum(['draft', 'in_review', 'scheduled', 'published', 'archived'])),
  hasPublishedSnapshot: z.boolean(),
});
export type AdminContentEntry = z.infer<typeof contentEntrySchema>;
export const parseAdminContent = parser(z.object({ entries: z.array(contentEntrySchema) }));
export const parseAdminContentEntry = parser(z.object({ entry: contentEntrySchema }));
const publishedGuideSummarySchema = z.object({
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  publishedVersion: z.number(),
  publishedAt: z.string(),
});
export type PublishedGuideSummary = z.infer<typeof publishedGuideSummarySchema>;
export const parsePublishedGuides = parser(
  z.object({ guides: z.array(publishedGuideSummarySchema) }),
);
const publishedGuideSchema = publishedGuideSummarySchema.extend({
  metaTitle: z.string(),
  metaDescription: z.string(),
  sections: z.array(contentSectionSchema),
});
export type PublishedGuide = z.infer<typeof publishedGuideSchema>;
export const parsePublishedGuide = parser(z.object({ guide: publishedGuideSchema }));

/** Candidate-owned skill study plan entry (15.11); no generated content. */
const skillStudyPlanSchema = z.object({
  id: z.string(),
  skill: z.string(),
  status: z.enum(['planned', 'learning', 'done']),
  targetDate: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SkillStudyPlan = z.infer<typeof skillStudyPlanSchema>;
export const parseSkillStudyPlans = parser(z.object({ items: z.array(skillStudyPlanSchema) }));
export const parseSkillStudyPlan = parser(skillStudyPlanSchema);

/** Candidate-owned networking contact (Batch 129); candidate-entered only. */
const networkContactSchema = z.object({
  id: z.string(),
  name: z.string(),
  company: z.string().nullable(),
  role: z.string().nullable(),
  relationship: z.enum(['recruiter', 'hiring_manager', 'mentor', 'peer', 'referrer', 'other']),
  email: z.string().nullable(),
  profileUrl: z.string().nullable(),
  lastContactedOn: z.string().nullable(),
  nextFollowUpOn: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type NetworkContact = z.infer<typeof networkContactSchema>;
export const parseNetworkContacts = parser(z.object({ items: z.array(networkContactSchema) }));
export const parseNetworkContact = parser(networkContactSchema);

/** Workspace-only weekly trends from the candidate's own sightings (15.13). */
export const parseMarketTrends = parser(
  z.object({
    scope: z.literal('workspace-only'),
    windowWeeks: z.number(),
    weeks: z.array(
      z.object({
        weekStart: z.string(),
        newPostings: z.number(),
        newCompanies: z.number(),
        lastSeenPostings: z.number(),
        cumulativePostings: z.number(),
      }),
    ),
    totals: z.object({
      postings: z.number(),
      companies: z.number(),
      sightings: z.number(),
      reposts: z.number(),
      firstSeenAt: z.string().nullable(),
      lastSeenAt: z.string().nullable(),
      excludedInvalid: z.number(),
    }),
  }),
);
export type MarketTrends = ReturnType<typeof parseMarketTrends>;

/** Workspace-only disclosed-salary summary (15.09); unknown fields drop. */
export const parseSalaryBenchmarks = parser(
  z.object({
    scope: z.literal('workspace-only'),
    minimumSample: z.number(),
    valueMethod: z.literal('annual-range-midpoint-or-single-bound'),
    groups: z.array(
      z.object({
        currency: z.string(),
        count: z.number(),
        suppressed: z.boolean(),
        medianAnnual: z.number().nullable(),
        p25Annual: z.number().nullable(),
        p75Annual: z.number().nullable(),
      }),
    ),
    coverage: z.object({
      totalPostings: z.number(),
      disclosedPostings: z.number(),
      undisclosedPostings: z.number(),
      fraction: z.number().nullable(),
    }),
    note: z.string(),
  }),
);
export type SalaryBenchmarks = ReturnType<typeof parseSalaryBenchmarks>;

export const parseAnswerDraft = parser(
  z.object({
    kind: z.string(),
    method: z.string(),
    draft: z.string(),
    usedFacts: z.array(z.string()),
    missingFacts: z.array(z.string()),
    limitations: z.array(z.string()),
  }),
);
export const parseAdminUsers = parser(
  z.object({
    items: z.array(
      z.object({
        id: z.string(),
        email: z.string().nullable(),
        role: z.string(),
        createdAt: z.string(),
        emailVerified: z.boolean(),
        totpConfirmed: z.boolean(),
        suspended: z.boolean(),
      }),
    ),
  }),
);
export const parseAdminAnalytics = parser(
  z.object({
    usersByRole: z.record(z.string(), z.number()),
    leadsByStatus: z.record(z.string(), z.number()),
    moderationByStatus: z.record(z.string(), z.number()),
    privacyByStatus: z.record(z.string(), z.number()),
  }),
);
export const parseTechnicalExercises = parser(
  z.object({
    exercises: z.array(
      z.object({
        id: z.string(),
        topic: z.string(),
        title: z.string(),
        prompt: z.string(),
        structure: z.array(z.string()),
      }),
    ),
  }),
);
export const parseBehavioralQuestions = parser(
  z.object({
    questions: z.array(
      z.object({
        id: z.string(),
        theme: z.string(),
        question: z.string(),
        structure: z.array(z.string()),
      }),
    ),
  }),
);
export const parsePreparationReview = parser(
  z.object({
    kind: z.enum(['technical', 'behavioral']),
    itemId: z.string(),
    wordCount: z.number(),
    covered: z.array(z.object({ id: z.string(), label: z.string() })),
    missing: z.array(z.object({ id: z.string(), label: z.string(), hint: z.string() })),
    limitations: z.array(z.string()),
  }),
);
/** Release status (16.18): runtime facts; checklist counts stay null/unknown. */
export const parseReleaseStatus = parser(
  z.object({
    version: z.string(),
    registration: z.object({ enabled: z.boolean(), state: z.enum(['open', 'closed']) }),
    features: z.object({
      recruiterPortalEnabled: z.boolean(),
      referralsEnabled: z.boolean(),
    }),
    providers: z.object({
      activation: z.enum(['none', 'partial']),
      permittedLaunchSources: z.number(),
      launchSourceCandidates: z.number(),
      gate: z.string(),
      note: z.string(),
    }),
    legal: z.object({ gate: z.string(), state: z.string(), note: z.string() }),
    checklist: z.object({ counts: z.null(), state: z.string(), note: z.string() }),
    rollback: z.object({
      documentedProcedure: z.boolean(),
      procedureDoc: z.string(),
      provenOnHost: z.string(),
      note: z.string(),
    }),
    unknowns: z.array(z.string()),
  }),
);
export const parseSystemHealth = parser(
  z.object({
    state: z.enum(['ok', 'attention', 'partial-unknown']),
    queue: z.object({
      outboxUnpublished: z.number().nullable(),
      oldestUnpublishedOutboxAgeSeconds: z.number().nullable(),
      executionsByStatus: z.record(z.string(), z.number()).nullable(),
      searchRunsByStatus: z.record(z.string(), z.number()).nullable(),
      externalQueueDepth: z.null(),
      workerLiveness: z.null(),
    }),
    notifications: z.object({
      deliveriesByStatus: z.record(z.string(), z.number()).nullable(),
      deliveriesByChannel: z.record(z.string(), z.number()).nullable(),
      deadLetters: z.number().nullable(),
      alerting: z.null(),
    }),
    featureFlags: z.array(
      z.object({
        key: z.string(),
        enabled: z.boolean().nullable(),
        source: z.string(),
        mutable: z.boolean(),
        note: z.string(),
      }),
    ),
    unknowns: z.array(z.string()),
  }),
);
/** Job-specific practice questions (11.06) from the caller's saved posting. */
export const parseJobInterviewQuestions = parser(
  z.object({
    method: z.literal('rules-v1'),
    generatedFrom: z.literal('saved-posting'),
    leadId: z.string(),
    title: z.string(),
    company: z.string(),
    sourceLabel: z.string(),
    skillsAvailable: z.boolean(),
    limitations: z.array(z.string()),
    questions: z.array(
      z.object({
        id: z.string(),
        kind: z.enum(['role', 'company', 'matched-skill', 'missing-skill', 'experience']),
        question: z.string(),
        basis: z.array(z.object({ field: z.string(), value: z.string() })),
      }),
    ),
  }),
);
export type JobInterviewQuestions = ReturnType<typeof parseJobInterviewQuestions>;
/** Admin provider registry (16.13): read-only, credential booleans only. */
export const parseAdminProviders = parser(
  z.object({
    providers: z.array(
      z.object({
        source: z.string(),
        label: z.string(),
        kind: z.enum(['ats', 'api', 'remote', 'scrape', 'email']),
        launchCandidate: z.boolean(),
        implemented: z.boolean(),
        permittedUse: z.enum(['permitted', 'not-permitted', 'not-launch-candidate']),
        enabled: z.boolean(),
        activationState: z.enum(['enabled', 'blocked-permitted-use', 'not-launch-candidate']),
        credential: z.object({
          required: z.boolean(),
          names: z.array(z.string()),
          configured: z.boolean().nullable(),
        }),
        health: z.literal('unknown'),
        mutable: z.boolean(),
        note: z.string(),
      }),
    ),
    summary: z.object({
      total: z.number(),
      launchCandidates: z.number(),
      permitted: z.number(),
      enabled: z.number(),
      credentialRequired: z.number(),
      credentialConfigured: z.number(),
      healthUnknown: z.number(),
    }),
    gate: z.string(),
    unknowns: z.array(z.string()),
  }),
);
export type AdminProviders = ReturnType<typeof parseAdminProviders>;
/** Mock interview practice session (11.10): ordered questions, not stored. */
export const parseMockInterviewSession = parser(
  z.object({
    method: z.literal('rules-v1'),
    source: z.enum(['saved-posting', 'generic-catalogue']),
    leadId: z.string().nullable(),
    title: z.string().nullable(),
    company: z.string().nullable(),
    questions: z.array(
      z.object({
        id: z.string(),
        kind: z.string(),
        question: z.string(),
        guidance: z.array(z.string()),
        suggestedMinutes: z.number(),
      }),
    ),
    totalSuggestedMinutes: z.number(),
    limitations: z.array(z.string()),
  }),
);
export const parseMockInterviewReview = parser(
  z.object({
    method: z.literal('rules-v1'),
    source: z.enum(['saved-posting', 'generic-catalogue']),
    leadId: z.string().nullable(),
    answeredQuestions: z.number(),
    totalQuestions: z.number(),
    practiceCoverage: z.object({
      covered: z.number(),
      total: z.number(),
      percent: z.number(),
    }),
    perQuestion: z.array(
      z.object({
        questionId: z.string(),
        wordCount: z.number(),
        covered: z.array(z.object({ id: z.string(), label: z.string() })),
        missing: z.array(z.object({ id: z.string(), label: z.string(), hint: z.string() })),
      }),
    ),
    limitations: z.array(z.string()),
  }),
);
/** Admin AI usage registry (16.17): read-only, no secret fields. */
export const parseAdminAiUsage = parser(
  z.object({
    gateway: z.object({
      enabled: z.boolean(),
      state: z.enum(['enabled', 'disabled', 'invalid-config', 'not-wired']),
      configIssues: z.array(z.string()),
      mutable: z.boolean(),
    }),
    provider: z.string().nullable(),
    model: z.string().nullable(),
    credential: z.object({ name: z.string(), configured: z.boolean().nullable() }),
    limits: z.object({
      hardCapMicroUsd: z.number(),
      configuredCapMicroUsd: z.number().nullable(),
      zeroDataRetentionRequired: z.boolean(),
      dataCollection: z.literal('deny'),
    }),
    ledger: z
      .object({
        scope: z.literal('in-process'),
        spentMicroUsd: z.number(),
        remainingMicroUsd: z.number(),
      })
      .nullable(),
    durableLedger: z
      .object({
        scope: z.literal('durable'),
        entries: z.number(),
        totalCostMicroUsd: z.number(),
        lastRecordedAt: z.string().nullable(),
      })
      .nullable()
      .optional(),
    settlementReconciliation: z
      .object({
        status: z.enum(['reconciled', 'counter-ahead', 'ledger-ahead', 'unknown']),
        ledgerEntries: z.number(),
        ledgerTotalMicroUsd: z.number(),
        counterSpentMicroUsd: z.number().nullable(),
        counterSettledAttempts: z.number().nullable(),
        counterUpdatedAt: z.string().nullable(),
        driftMicroUsd: z.number().nullable(),
        alerts: z.array(
          z.object({
            code: z.string(),
            severity: z.enum(['critical', 'warning']),
            message: z.string(),
          }),
        ),
      })
      .nullable()
      .optional(),
    billing: z.object({
      configured: z.boolean(),
      charges: z.literal('none'),
      note: z.string(),
    }),
    unknowns: z.array(z.string()),
  }),
);
export const parseAdminMe = parser(
  z.object({
    role: z.enum(['candidate', 'moderator', 'admin', 'super_admin']),
    permissions: z.array(z.string()),
  }),
);

const moderationCaseSchema = z.object({
  id: z.string(),
  reporterId: z.string().nullable(),
  subjectType: z.string(),
  subjectId: z.string(),
  reason: z.string(),
  details: z.string(),
  status: z.string(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
});
export const parseModerationCases = parser(z.object({ items: z.array(moderationCaseSchema) }));

/** Fraud investigation (16.08): internal case tooling tied to a moderation case. */
const fraudInvestigationSchema = z.object({
  id: z.string(),
  moderationCaseId: z.string(),
  status: z.enum(['open', 'in_progress', 'decided', 'closed']),
  summary: z.string(),
  openedBy: z.string().nullable(),
  outcome: z.enum(['confirmed_fraud', 'not_fraud', 'inconclusive', 'referred']).nullable(),
  decisionNote: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  evidence: z.array(
    z.object({
      id: z.string(),
      note: z.string(),
      authorId: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
export type FraudInvestigation = z.infer<typeof fraudInvestigationSchema>;
export const parseFraudInvestigations = parser(
  z.object({ items: z.array(fraudInvestigationSchema) }),
);
export const parseFraudInvestigation = parser(fraudInvestigationSchema);

export const parseModerationQuality = parser(
  z.object({
    total: z.number(),
    decided: z.number(),
    dismissalRate: z.number().nullable(),
    appealed: z.number(),
    overturnRate: z.number().nullable(),
    needsAttention: z.boolean(),
    minimumSample: z.number(),
  }),
);

const privacyRequestSchema = z.object({
  id: z.string(),
  type: z.string(),
  status: z.string(),
  details: z.string(),
  dueAt: z.string(),
  overdue: z.boolean(),
  createdAt: z.string(),
});
export const parsePrivacyRequests = parser(z.object({ items: z.array(privacyRequestSchema) }));

const auditEntrySchema = z.object({
  id: z.string(),
  actorRole: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  createdAt: z.string(),
});
export const parseAuditEntries = parser(z.object({ items: z.array(auditEntrySchema) }));

const savedBuilderDocumentSchema = z.object({
  id: z.string(),
  groupId: z.string(),
  version: z.number(),
  title: z.string(),
  templateId: z.string(),
  createdAt: z.string(),
});
export const parseSavedBuilderDocuments = parser(
  z.object({ items: z.array(savedBuilderDocumentSchema) }),
);
export const parseSavedBuilderDocument = parser(
  savedBuilderDocumentSchema.extend({ document: z.unknown() }),
);

const savedSearchSchema = z.object({
  id: z.string(),
  name: z.string(),
  query: z.string(),
  schedule: z.enum(['daily', 'weekly', 'off']),
  alertEnabled: z.boolean(),
  lastAlertedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SavedSearch = z.infer<typeof savedSearchSchema>;
export const parseSavedSearches = parser(z.object({ items: z.array(savedSearchSchema) }));
export const parseSavedSearch = parser(savedSearchSchema);

const offerSchema = z.object({
  id: z.string(),
  label: z.string(),
  currency: z.string(),
  components: z.record(z.string(), z.number()),
  leadId: z.string().nullable(),
  decisionStatus: z.enum(['pending', 'negotiating', 'accepted', 'declined']),
  decisionDeadline: z.string().nullable(),
  negotiationNote: z.string(),
  deadlineState: z.enum(['none', 'decided', 'overdue', 'due-today', 'due-soon', 'open']),
  breakdown: z.object({
    currency: z.string(),
    totalCtc: z.number(),
    fixedCtc: z.number(),
    expectedVariablePay: z.number(),
    grossAnnualCash: z.number(),
    firstYearGrossCash: z.number(),
    effectiveAnnualCtc: z.number(),
    totalDeductions: z.number(),
    estimatedAnnualInHand: z.number(),
    estimatedMonthlyInHand: z.number(),
    assumptions: z.array(z.string()),
  }),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Offer = z.infer<typeof offerSchema>;
export const parseOffers = parser(z.object({ items: z.array(offerSchema) }));
export const parseOffer = parser(offerSchema);
export const parseNegotiationGuidance = parser(
  z.object({
    guidance: z.object({
      currency: z.string(),
      totalCtc: z.number(),
      fixedCtc: z.number(),
      variableSharePercent: z.number(),
      hikePercent: z.number().nullable(),
      gapToTarget: z.number().nullable(),
      gapToCompeting: z.number().nullable(),
      observations: z.array(z.string()),
      levers: z.array(z.string()),
      talkingPoints: z.array(z.string()),
      cautions: z.array(z.string()),
    }),
  }),
);
export const parseOfferComparison = parser(
  z.object({
    a: offerSchema,
    b: offerSchema,
    comparison: z.object({
      ctcDelta: z.number(),
      monthlyInHandDelta: z.number(),
      ctcDeltaPercent: z.number().nullable(),
      monthlyInHandDeltaPercent: z.number().nullable(),
      higherCtc: z.enum(['a', 'b', 'equal']),
      higherMonthlyInHand: z.enum(['a', 'b', 'equal']),
    }),
    // Candidate-supplied dated FX actually used (15.02), or null when no
    // conversion happened. Unknown fields are dropped by the parser.
    conversion: z
      .object({
        fromCurrency: z.string(),
        toCurrency: z.string(),
        rate: z.number(),
        date: z.string(),
        source: z.string(),
        suppliedBy: z.literal('candidate'),
      })
      .nullable()
      .optional(),
  }),
);

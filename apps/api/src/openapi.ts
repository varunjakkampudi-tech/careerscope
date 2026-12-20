/**
 * OpenAPI 3.0 document and Swagger UI for the API, served at `/api/docs`. Registered from `app.ts`.
 * Every route needs an entry in `contracts()`; a missing one fails startup, which keeps the docs complete.
 */

import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance, FastifySchema } from 'fastify';
import {
  accountRoles,
  leadStatusSchema,
  maximumResumeBytes,
  moderationReasons,
  moderationStatuses,
  moderationSubjectTypes,
  postingActions,
  postingStatuses,
  privacyRequestStatuses,
  privacyRequestTypes,
  referralRequestStatuses,
  savedSearchSchedules,
  sessionCookie,
} from '@careerscope/core';
import { jobFeedbackReasons, resumeImportFieldSchema } from '@careerscope/shared';
import { profilePhotoContentTypes } from './profile-photo.js';

/** JSON Schema fragment. The builders below (`text`, `integer`, `array`, `object`, `nullable`) produce these. */
type Schema = Record<string, unknown>;
/** Per-route metadata handed to `@fastify/swagger`. `response` is mandatory so every contract lists its outcomes. */
type Documentation = FastifySchema & { response: Record<string, Schema> };
const text = (extra: Schema = {}): Schema => ({ type: 'string', ...extra });
const integer = (extra: Schema = {}): Schema => ({ type: 'integer', ...extra });
const bool: Schema = { type: 'boolean' };
/** Interface language for the verification email wording; never stored. */
const emailLocale = text({ enum: ['en', 'te', 'hi'] });
const uuid = text({ format: 'uuid' });
const timestamp = text({ format: 'date-time' });
const array = (items: Schema, extra: Schema = {}): Schema => ({ type: 'array', items, ...extra });
/** Object schema that rejects unknown properties. Every property is required unless `required` says otherwise. */
const object = (
  properties: Record<string, Schema>,
  required = Object.keys(properties),
): Schema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});
const nullable = (schema: Schema): Schema => ({ ...schema, nullable: true });
const status = text({ enum: leadStatusSchema.options });
/** Stage 12 saved search with its alert schedule. */
const savedSearch = object({
  id: uuid,
  name: text({ maxLength: 80 }),
  query: text({ maxLength: 200 }),
  schedule: text({ enum: [...savedSearchSchedules] }),
  alertEnabled: bool,
  lastAlertedAt: nullable(timestamp),
  createdAt: timestamp,
  updatedAt: timestamp,
});
const savedSearchInput = object(
  {
    name: text({ maxLength: 80 }),
    query: text({ maxLength: 200 }),
    schedule: text({ enum: [...savedSearchSchedules] }),
    alertEnabled: bool,
  },
  ['name', 'query'],
);
const savedSearchPatch = object(
  {
    name: text({ maxLength: 80 }),
    query: text({ maxLength: 200 }),
    schedule: text({ enum: [...savedSearchSchedules] }),
    alertEnabled: bool,
  },
  [],
);
/** Stages 11.14 / 15.08 candidate-captured offer with computed breakdown. */
const number = (extra: Schema = {}): Schema => ({ type: 'number', ...extra });
const offerComponents = object(
  {
    baseSalary: number({ minimum: 0 }),
    hra: number({ minimum: 0 }),
    allowances: number({ minimum: 0 }),
    fixedBonus: number({ minimum: 0 }),
    variablePay: number({ minimum: 0 }),
    joiningBonus: number({ minimum: 0 }),
    employerPf: number({ minimum: 0 }),
    employerNps: number({ minimum: 0 }),
    gratuity: number({ minimum: 0 }),
    otherEmployerCost: number({ minimum: 0 }),
    employeePf: number({ minimum: 0 }),
    professionalTax: number({ minimum: 0 }),
    otherDeductions: number({ minimum: 0 }),
    estimatedAnnualTax: number({ minimum: 0 }),
  },
  ['baseSalary'],
);
const offerBreakdown = object({
  currency: text(),
  totalCtc: number(),
  fixedCtc: number(),
  expectedVariablePay: number(),
  grossAnnualCash: number(),
  firstYearGrossCash: number(),
  effectiveAnnualCtc: number(),
  totalDeductions: number(),
  estimatedAnnualInHand: number(),
  estimatedMonthlyInHand: number(),
  assumptions: array(text()),
});
const offerDecisionStatus = text({
  enum: ['pending', 'negotiating', 'accepted', 'declined'],
});
const offer = object({
  id: uuid,
  label: text({ maxLength: 120 }),
  currency: text(),
  components: offerComponents,
  leadId: nullable(uuid),
  decisionStatus: offerDecisionStatus,
  decisionDeadline: nullable(text({ format: 'date' })),
  negotiationNote: text({ maxLength: 1000 }),
  deadlineState: text({
    enum: ['none', 'decided', 'overdue', 'due-today', 'due-soon', 'open'],
  }),
  breakdown: offerBreakdown,
  createdAt: timestamp,
  updatedAt: timestamp,
});
const offerDecisionInput = {
  leadId: nullable(uuid),
  decisionStatus: offerDecisionStatus,
  decisionDeadline: nullable(text({ format: 'date' })),
  negotiationNote: text({ maxLength: 1000 }),
};
const offerInput = object(
  {
    label: text({ maxLength: 120 }),
    currency: text(),
    components: offerComponents,
    ...offerDecisionInput,
  },
  ['label', 'components'],
);
const offerPatch = object(
  {
    label: text({ maxLength: 120 }),
    currency: text(),
    components: offerComponents,
    ...offerDecisionInput,
  },
  [],
);
/** Stage 16 moderation case, as returned by the admin queue. */
const moderationCase = object({
  id: uuid,
  reporterId: nullable(uuid),
  subjectType: text({ enum: [...moderationSubjectTypes] }),
  subjectId: text({ maxLength: 256 }),
  reason: text({ enum: [...moderationReasons] }),
  details: text({ maxLength: 2000 }),
  status: text({ enum: [...moderationStatuses] }),
  assignedTo: nullable(uuid),
  decidedBy: nullable(uuid),
  decisionNote: nullable(text({ maxLength: 2000 })),
  decidedAt: nullable(timestamp),
  appealReason: nullable(text({ maxLength: 2000 })),
  appealCount: integer({ minimum: 0, maximum: 1 }),
  createdAt: timestamp,
  updatedAt: timestamp,
});
/** Stage 16 privacy (DSAR) request; the admin queue adds owner and handler fields. */
const privacyRequestProperties: Record<string, Schema> = {
  id: uuid,
  type: text({ enum: [...privacyRequestTypes] }),
  status: text({ enum: [...privacyRequestStatuses] }),
  details: text({ maxLength: 2000 }),
  dueAt: timestamp,
  resolvedAt: nullable(timestamp),
  createdAt: timestamp,
  updatedAt: timestamp,
  overdue: bool,
};
const privacyRequest = object(privacyRequestProperties);
const adminPrivacyRequest = object({
  ...privacyRequestProperties,
  ownerId: nullable(uuid),
  handledBy: nullable(uuid),
  resolutionNote: nullable(text({ maxLength: 2000 })),
});
/** Stage 16 append-only audit entry; metadata was secret-redacted before storage. */
const auditEntry = object({
  id: uuid,
  sequence: text({ pattern: '^[0-9]+$' }),
  actorId: uuid,
  actorRole: text({ enum: [...accountRoles] }),
  action: text({ maxLength: 128 }),
  targetType: text({ maxLength: 64 }),
  targetId: nullable(text({ maxLength: 256 })),
  metadata: { type: 'object', additionalProperties: true },
  requestId: nullable(text({ maxLength: 128 })),
  createdAt: timestamp,
});
const applicationEvidence = object({
  method: text({ minLength: 1, maxLength: 120 }),
  appliedAt: timestamp,
  confirmation: text({ enum: ['unknown', 'received', 'not_received'] }),
  source: text({ maxLength: 160 }),
  confidence: text({ enum: ['unknown', 'low', 'medium', 'high'] }),
});
const employerAcknowledgement = object({
  receivedAt: timestamp,
  source: text({ minLength: 1, maxLength: 160 }),
  reference: nullable(text({ maxLength: 240 })),
});
const leadTags = array(
  text({
    minLength: 1,
    maxLength: 32,
    description: 'Trimmed non-empty label without commas or control characters.',
  }),
  {
    maxItems: 12,
    uniqueItems: true,
    description:
      'Case-insensitively unique labels of at most 32 Unicode code points; the editor uses commas as separators.',
  },
);
/** Launch source ids; duplicates the list in `@careerscope/core` because this file only describes the contract. */
const sources = ['remoteok', 'himalayas', 'greenhouse', 'lever', 'ashby', 'workable'];
const searchStatus = text({
  enum: ['queued', 'running', 'completed', 'partial', 'failed', 'cancelled'],
});
const uploadStatus = text({
  enum: ['uploading', 'queued', 'cancelling', 'cancelled', 'parsed', 'rejected'],
});
const revision = integer({ minimum: 1, maximum: 2147483646 });
/** The single error envelope (see `errors.ts`) used by every non-success response. */
const errorEnvelopeSchema: Schema = {
  ...object(
    {
      code: text({
        description:
          'Stable machine-readable code. Defaults per status are INVALID_REQUEST, AUTHENTICATION_REQUIRED, FORBIDDEN, NOT_FOUND, METHOD_NOT_ALLOWED, REQUEST_TIMEOUT, CONFLICT, PAYLOAD_TOO_LARGE, UNSUPPORTED_MEDIA_TYPE, RATE_LIMITED, INTERNAL_ERROR, SERVICE_UNAVAILABLE and STORAGE_LIMIT_REACHED. A 409 may carry a specific conflict code such as PROFILE_REVISION_CONFLICT.',
      }),
      message: text({ description: 'Client-safe summary; never contains private data.' }),
      requestId: { ...uuid, description: 'Correlates this response with the server log.' },
      details: {
        type: 'object',
        additionalProperties: true,
        description:
          'Optional structured context. A validation failure lists issues as { path, code } without the submitted values.',
      },
    },
    ['code', 'message', 'requestId'],
  ),
  title: 'ErrorEnvelope',
};
const error = errorEnvelopeSchema;
const stringList = (maxItems: number, minItems = 0) =>
  array(text({ minLength: 1 }), { minItems, maxItems });
const link = text({ description: 'Empty or an HTTPS URL without credentials.', default: '' });
const profileFields = {
  candidate: object(
    {
      fullName: text({ minLength: 1, maxLength: 120 }),
      email: text({ format: 'email', maxLength: 254 }),
      phone: text({ maxLength: 40, default: '' }),
      location: text({ minLength: 1, maxLength: 120 }),
      segment: text({ enum: ['student', 'fresher', 'experienced'] }),
      education: array(text({ minLength: 1, maxLength: 200 }), { maxItems: 20, default: [] }),
      experience: array(text({ minLength: 1, maxLength: 200 }), { maxItems: 20, default: [] }),
      graduationYear: integer({ minimum: 1900, maximum: 2100 }),
      projects: array(text({ minLength: 1, maxLength: 200 }), { maxItems: 20, default: [] }),
      linkedin: link,
      github: link,
      portfolio: link,
    },
    ['fullName', 'email', 'location'],
  ),
  preferences: object(
    {
      titles: stringList(25, 1),
      techStack: stringList(120, 1),
      locations: stringList(25),
      remoteOnly: { ...bool, default: false },
      minSalary: nullable(integer({ minimum: 0, default: null })),
      minSalaryCurrency: nullable({ ...text({ pattern: '^[A-Z]{3}$' }), default: null }),
      employmentTypes: array(
        text({ enum: ['fulltime', 'parttime', 'contract', 'internship', 'temporary'] }),
        { minItems: 1, default: ['fulltime'] },
      ),
      excludeKeywords: stringList(60),
      excludeCompanies: stringList(200),
      preferredIndustries: array(
        text({
          enum: [
            'technology',
            'finance',
            'healthcare',
            'education',
            'retail-ecommerce',
            'manufacturing',
            'logistics',
            'media-entertainment',
            'government-public',
            'energy-utilities',
            'real-estate-construction',
            'hospitality-travel',
            'agriculture-food',
            'legal-professional',
            'nonprofit-social',
            'telecommunications',
          ],
        }),
        { maxItems: 12, default: [] },
      ),
    },
    ['titles', 'techStack'],
  ),
  application: object(
    {
      currentCtc: text({ maxLength: 40, default: '' }),
      expectedCtc: text({ maxLength: 40, default: '' }),
      noticePeriodDays: integer({ minimum: 0, maximum: 365, default: 0 }),
      availabilityStatus: {
        type: 'string',
        enum: ['immediate', 'notice_period', 'not_specified'],
        description: 'Candidate-declared availability; not used for job matching.',
      },
      preferredContactMethod: {
        type: 'string',
        enum: ['email', 'phone', 'no_preference'],
        default: 'no_preference',
        description: 'Private candidate preference; not included in matching inputs.',
      },
      willingToRelocate: { ...bool, default: true },
      yearsOfExperience: {
        type: 'number',
        nullable: true,
        minimum: 0,
        maximum: 60,
        default: null,
      },
    },
    [],
  ),
  accessibility: object({ reducedMotion: { ...bool, default: false } }, []),
  verificationClaims: array(
    object({
      id: uuid,
      type: text({
        enum: [
          'education',
          'employment',
          'certification',
          'identity-document',
          'profile-link',
          'other',
        ],
      }),
      issuer: text({ minLength: 1, maxLength: 120 }),
      reference: text({ minLength: 1, maxLength: 300 }),
      date: text({ format: 'date' }),
      status: text({
        enum: ['claimed-unverified'],
        description: 'Candidate-declared only; never verified by CareerScope.',
      }),
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
    { maxItems: 20, default: [] },
  ),
  privacy: object(
    {
      visibility: text({
        enum: ['private'],
        description: 'Private-only; no public or recruiter visibility exists.',
      }),
    },
    [],
  ),
  resumeId: nullable({
    ...uuid,
    default: null,
    description:
      'Owner-scoped parsed resume selected for this import. A non-null resumeId requires at least one resumeImportFields value.',
  }),
  resumeImportFields: array(text({ enum: resumeImportFieldSchema.options }), {
    maxItems: resumeImportFieldSchema.options.length,
    uniqueItems: true,
    default: [],
    description:
      'Fields accepted from that resume. A nonempty list requires a non-null resumeId. With no import, omit both fields or use null and an empty list.',
  }),
};
const profile = object(profileFields, ['candidate', 'preferences', 'application', 'accessibility']);
const profileRecord = object({
  revision: integer({ minimum: 0 }),
  profile: nullable(profile),
  updatedAt: nullable(timestamp),
  scheduledDiscoveryEnabled: bool,
});
const searchInput = object(
  {
    query: text({ minLength: 2, maxLength: 160 }),
    useProfileTitles: bool,
    origin: text({ enum: ['manual', 'scheduled'], default: 'manual' }),
    sources: array(text({ enum: sources }), { minItems: 1, maxItems: 6, uniqueItems: true }),
  },
  ['query', 'sources'],
);
const sourceOutcomes = nullable(
  array(
    object(
      {
        source: text({ enum: sources }),
        status: text({ enum: ['completed', 'empty', 'failed'] }),
        accepted: integer({ minimum: 0, maximum: 100 }),
        limited: bool,
        durationMs: nullable(
          integer({
            minimum: 0,
            maximum: 120_000,
            description:
              'Recorded acquisition elapsed time; absent for older rows, null for unmeasured attempts. Permission-pending and suspended outcomes must omit the value or use null.',
          }),
        ),
        errorCode: nullable(
          text({
            enum: [
              'source_failed',
              'source_timeout',
              'invalid_response',
              'source_permission_pending',
              'source_suspended',
            ],
          }),
        ),
      },
      ['source', 'status', 'accepted', 'limited', 'errorCode'],
    ),
  ),
);
// Per-source progress detail on a run event (8.06); null for run-level and
// legacy events, which read as unknown.
const sourceProgress = nullable(
  object(
    {
      source: text({ enum: sources }),
      state: text({ enum: ['started', 'completed', 'empty', 'failed'] }),
      accepted: integer({ minimum: 0, maximum: 100 }),
      limited: bool,
      errorCode: nullable(
        text({
          enum: [
            'source_failed',
            'source_timeout',
            'invalid_response',
            'source_permission_pending',
            'source_suspended',
          ],
        }),
      ),
    },
    ['source', 'state'],
  ),
);
const job = object(
  {
    fingerprint: text({ minLength: 1, maxLength: 256 }),
    title: text({ maxLength: 500 }),
    company: text({ maxLength: 500 }),
    location: text({ maxLength: 500 }),
    description: text({ maxLength: 100000 }),
    source: text({ enum: sources }),
    sourceUrl: text({ format: 'uri' }),
    applyUrl: text({ format: 'uri' }),
    sourceLinks: array(object({ source: text({ enum: sources }), url: text({ format: 'uri' }) })),
    postedAt: nullable(timestamp),
    match: {
      type: 'object',
      nullable: true,
      additionalProperties: true,
      properties: {
        scoringVersion: nullable(
          text({
            minLength: 1,
            description:
              'Deterministic scoring rules used; null only for historical records created before scoring was versioned.',
          }),
        ),
      },
      required: ['scoringVersion'],
      description:
        'Deterministic match breakdown; null when no matching profile was used. A present breakdown records its deterministic scoring version.',
    },
  },
  [
    'fingerprint',
    'title',
    'company',
    'location',
    'description',
    'source',
    'sourceUrl',
    'applyUrl',
    'postedAt',
    'match',
  ],
);
const lead = object({
  id: uuid,
  data: job,
  notes: text({ maxLength: 10000 }),
  tags: leadTags,
  status,
  applicationEvidence: nullable(applicationEvidence),
  employerAcknowledgement: nullable(employerAcknowledgement),
  livenessStatus: text({ enum: ['unknown', 'live', 'stale'] }),
  livenessCheckedAt: nullable(timestamp),
  revision,
  createdAt: timestamp,
  updatedAt: timestamp,
  statusChangedAt: timestamp,
});
const interviewContact = object({
  name: text({ minLength: 1, maxLength: 120 }),
  role: nullable(text({ maxLength: 120 })),
  email: nullable(text({ format: 'email', maxLength: 254 })),
});
const interviewChecklistItem = object({
  id: uuid,
  label: text({ minLength: 1, maxLength: 200 }),
  completed: bool,
});
// Structured feedback (11.12) is candidate-recorded only. Input fields are
// optional: omitted on create means pending/empty defaults, omitted on
// update preserves the stored feedback.
const interviewFeedbackFields = {
  feedbackOutcome: text({
    enum: ['pending', 'advanced', 'rejected', 'offer', 'no_decision'],
  }),
  feedbackOutcomeReason: text({ maxLength: 1000 }),
  feedbackStrengths: text({ maxLength: 2000 }),
  feedbackImprovements: text({ maxLength: 2000 }),
  feedbackFollowUpAction: text({ maxLength: 500 }),
  feedbackFollowUpAt: nullable(timestamp),
};
const interviewRoundInputFields = {
  title: text({ minLength: 1, maxLength: 120 }),
  startsAt: timestamp,
  timeZone: text({ minLength: 1, maxLength: 128 }),
  format: text({ enum: ['video', 'phone', 'onsite', 'other'] }),
  status: text({ enum: ['scheduled', 'completed', 'cancelled'] }),
  contacts: array(interviewContact, { maxItems: 10 }),
  checklist: array(interviewChecklistItem, { maxItems: 30 }),
  notes: text({ maxLength: 10000 }),
  reminderAt: nullable(timestamp),
  resumeUploadIds: array(uuid, { maxItems: 10, uniqueItems: true }),
  ...interviewFeedbackFields,
};
const interviewRoundRequiredFields = Object.keys(interviewRoundInputFields).filter(
  (field) => !(field in interviewFeedbackFields),
);
const interviewRoundInput = object(interviewRoundInputFields, interviewRoundRequiredFields);
const interviewRoundUpdateInput = object({ ...interviewRoundInputFields, revision }, [
  ...interviewRoundRequiredFields,
  'revision',
]);
const interviewRound = object({
  id: uuid,
  leadId: uuid,
  title: text({ maxLength: 120 }),
  startsAt: timestamp,
  timeZone: text({ maxLength: 128 }),
  format: text({ enum: ['video', 'phone', 'onsite', 'other'] }),
  status: text({ enum: ['scheduled', 'completed', 'cancelled'] }),
  contacts: array(interviewContact),
  checklist: array(interviewChecklistItem),
  notes: text({ maxLength: 10000 }),
  reminderAt: nullable(timestamp),
  ...interviewFeedbackFields,
  resumeUploadIds: array(uuid),
  revision,
  createdAt: timestamp,
  updatedAt: timestamp,
});
const inAppNotification = object({
  id: uuid,
  kind: text({
    enum: ['security', 'application', 'interview', 'job_match', 'digest', 'marketing'],
  }),
  template: text(),
  locale: text({ enum: ['en', 'te', 'hi'] }),
  payload: {
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'Identifiers only; never titles, contacts or notes.',
  },
  roundId: nullable(uuid),
  leadId: nullable(uuid),
  createdAt: timestamp,
  readAt: nullable(timestamp),
});
const notificationKindPreferences = object({ inApp: bool, email: bool });
const notificationKindPreferencesPatch = object({ inApp: bool, email: bool }, []);
const notificationTime = text({ pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' });
const notificationPreferences = object({
  interviewRemindersInAppEnabled: bool,
  kinds: object({
    interview: notificationKindPreferences,
    jobMatch: notificationKindPreferences,
    application: notificationKindPreferences,
  }),
  locale: text({ enum: ['en', 'te', 'hi'] }),
  timeZone: text(),
  quietHours: object({ enabled: bool, start: notificationTime, end: notificationTime }),
  digest: object({ mode: text({ enum: ['immediate', 'daily'] }), time: notificationTime }),
  jobMatchThresholdPercent: integer({ minimum: 0, maximum: 100 }),
  marketingOptIn: bool,
});
const notificationPreferencesPatch = object(
  {
    interviewRemindersInAppEnabled: bool,
    kinds: object(
      {
        interview: notificationKindPreferencesPatch,
        jobMatch: notificationKindPreferencesPatch,
        application: notificationKindPreferencesPatch,
      },
      [],
    ),
    locale: text({ enum: ['en', 'te', 'hi'] }),
    timeZone: text({ minLength: 1, maxLength: 64 }),
    quietHours: object({ enabled: bool, start: notificationTime, end: notificationTime }, []),
    digest: object({ mode: text({ enum: ['immediate', 'daily'] }), time: notificationTime }, []),
    jobMatchThresholdPercent: integer({ minimum: 0, maximum: 100 }),
  },
  [],
);
const run = object({ runId: uuid, status: searchStatus });
const upload = object({ id: uuid, status: uploadStatus });
const posting = object({
  fingerprint: text(),
  title: text(),
  company: text(),
  sightings: integer(),
  repostCount: integer(),
  firstSeenAt: timestamp,
  lastSeenAt: timestamp,
  firstPostedAt: nullable(timestamp),
  daysOpen: nullable(integer()),
  daysTracked: integer(),
  signals: array(
    text({ enum: ['reposted', 'long_open', 'persistent', 'recently_posted', 'first_sighting'] }),
  ),
});
const evidence = array(object({ field: text(), value: text({ maxLength: 160 }) }));
const cursor = text({
  pattern: '^(0|[1-9][0-9]{0,18})$',
  description:
    'Decimal cursor, at most 9223372036854775807. Last-Event-ID takes precedence over after.',
});
const key = text({
  pattern: '^[a-zA-Z0-9_-]{8,128}$',
  description: 'Choose a new key for a new operation; reuse it only when retrying the same input.',
});
const limit = (fallback: number) => ({
  type: 'number',
  default: fallback,
  description:
    'Coerced to a number, floored and capped at 200; non-finite or non-positive values use the default.',
});
/** Description per status code, shown for every declared failure response. */
const errors: Record<number, string> = {
  400: 'Invalid request',
  401: 'Authentication required or invalid credentials',
  403: 'Origin denied or CSRF check failed',
  404: 'Resource not found or feature unavailable',
  409: 'Revision, idempotency or state conflict',
  413: 'Request too large',
  415: 'Unsupported media type',
  429: 'Rate limit exceeded',
  500: 'Internal error',
  502: 'Upstream provider error',
  503: 'Capability unavailable',
  504: 'Upstream provider timed out',
  507: 'Resume storage capacity reached',
};

/**
 * Builds one route's documentation. 500 and 503 are always included because any route can fail
 * closed when shared infrastructure such as Redis is unavailable.
 */
function operation(
  summary: string,
  response: Schema,
  options: FastifySchema & {
    code?: number;
    failures?: number[];
    additionalResponses?: Record<number, Schema>;
  } = {},
): Documentation {
  const { code = 200, failures = [], additionalResponses = {}, ...metadata } = options;
  const jsonError = (statusCode: number) => ({
    ...error,
    description: errors[statusCode],
    content: { 'application/json': { schema: error } },
  });
  return {
    summary,
    ...metadata,
    response: {
      [code]: { ...response, description: code === 204 ? 'No content' : summary },
      ...additionalResponses,
      ...Object.fromEntries(
        // Any route can fail closed when shared infrastructure such as Redis
        // is unavailable; keep that stable dependency failure in every contract.
        [...new Set([500, 503, ...failures])].map((statusCode) => [
          statusCode,
          jsonError(statusCode),
        ]),
      ),
    },
  };
}

/** All route contracts keyed by "METHOD /path". Flags describe which optional features are enabled in this deployment. */
function contracts(options: {
  testUsers?: boolean;
  harnessPasswordLogin?: boolean;
  emailOtpEnabled?: boolean;
  registrationEnabled?: boolean;
  registrationPolicy?: {
    termsVersion: string;
    termsUrl: string;
    privacyVersion: string;
    privacyUrl: string;
    marketingVersion: string;
  };
  resumes: boolean;
  cancellation: boolean;
}): Record<string, Documentation> {
  const resumeDescription = `Uploads ${options.resumes ? 'enabled' : 'disabled (503 for storage operations)'}. Cancellation ${options.cancellation ? 'enabled' : 'disabled (503)'}. PDF/DOCX only, maximum ${maximumResumeBytes} bytes. Parsed proposals never automatically update the profile.`;
  return {
    'GET /api/health': operation(
      'Database and dependency health; rate-limited per client address (429)',
      object({ status: text({ enum: ['ok'] }) }),
    ),
    'GET /api/session': operation('Current browser session', {
      oneOf: [
        object(
          {
            authenticated: { ...bool, enum: [true] },
            csrf: text(),
            sessionId: uuid,
            email: nullable(text({ format: 'email' })),
            emailVerifiedAt: nullable(timestamp),
            emailOtpEnabled: bool,
            legalAcceptanceEnabled: bool,
            phone: nullable(text({ pattern: '^\\+[1-9][0-9]{7,14}$' })),
            testUser: text({ enum: ['candidate', 'admin'] }),
            // A stable, opaque per-user value for client cache keys. Not the user
            // id; see the /api/session handler in app.ts for why it is a digest.
            owner: text({ pattern: '^[a-f0-9]{64}$' }),
            aiEnabled: bool,
          },
          ['authenticated', 'csrf', 'sessionId', 'owner', 'aiEnabled', 'emailOtpEnabled'],
        ),
        object(
          {
            authenticated: { ...bool, enum: [false] },
            registrationEnabled: bool,
            emailOtpEnabled: bool,
            testUsersEnabled: bool,
            legalDocuments: object({
              termsVersion: text(),
              termsUrl: text({ format: 'uri' }),
              privacyVersion: text(),
              privacyUrl: text({ format: 'uri' }),
            }),
            testAccounts: {
              type: 'array',
              items: object({
                email: text({ format: 'email' }),
                role: text({ enum: ['candidate', 'admin'] }),
              }),
            },
          },
          ['authenticated', 'registrationEnabled', 'emailOtpEnabled'],
        ),
      ],
    }),
    'POST /api/login': operation(
      options.testUsers
        ? 'Select a development or protected staging test identity and set the HttpOnly session cookie'
        : options.harnessPasswordLogin
          ? 'Authenticate a synthetic account in the isolated API test harness'
          : 'Test identity selection is disabled',
      object({ authenticated: { ...bool, enum: [true] } }),
      {
        body: options.testUsers
          ? object({ email: text({ format: 'email', maxLength: 254 }) })
          : options.harnessPasswordLogin
            ? object({ email: text({ format: 'email', maxLength: 254 }), password: text() })
            : object({}),
        failures: options.testUsers || options.harnessPasswordLogin ? [400, 401, 403, 429] : [404],
        description: options.harnessPasswordLogin
          ? 'Legacy password authentication exists only in the isolated API test harness; production composition explicitly disables this path.'
          : `Test account selection is ${options.testUsers ? 'enabled in the configured non-production test boundary' : 'disabled'}.`,
      },
    ),
    'POST /api/otp/request': operation(
      options.emailOtpEnabled ? 'Request an email sign-in code' : 'Email OTP is disabled',
      object({
        message: text(),
        expiresInSeconds: integer({ minimum: 1 }),
        resendAfterSeconds: integer({ minimum: 1 }),
      }),
      {
        code: 202,
        body: {
          oneOf: [
            object({ email: text({ format: 'email', maxLength: 254 }), locale: emailLocale }, [
              'email',
            ]),
            object(
              {
                email: text({ format: 'email', maxLength: 254 }),
                intent: { type: 'string', enum: ['sign-up'] },
                locale: emailLocale,
                termsAccepted: { type: 'boolean', enum: [true] },
                privacyAcknowledged: { type: 'boolean', enum: [true] },
                marketingOptIn: bool,
                dateOfBirth: text({
                  format: 'date',
                  description:
                    'Used only for the self-reported age-eligibility screen; the raw date is not retained.',
                }),
              },
              ['email', 'intent', 'termsAccepted', 'privacyAcknowledged', 'dateOfBirth'],
            ),
          ],
        },
        failures: options.emailOtpEnabled ? [400, 403, 429, 503] : [404],
        description: `Returns the same accepted response for known and unknown addresses. Sign-in establishes sessions only for existing accounts. Signup is ${options.registrationEnabled ? 'enabled with server-configured, versioned legal documents' : 'disabled'}; signup also requires a self-reported age screen and only the result is retained. Verified signup acceptance and account creation are finalized in one PostgreSQL transaction.`,
      },
    ),
    'POST /api/otp/verify': operation(
      options.emailOtpEnabled
        ? 'Verify an email sign-in code and establish a session'
        : 'Email OTP is disabled',
      object({ authenticated: { ...bool, enum: [true] } }),
      {
        body: object({
          email: text({ format: 'email', maxLength: 254 }),
          code: text({ pattern: '^\\d{6}$' }),
          intent: { type: 'string', enum: ['sign-in', 'sign-up'] },
          totpCode: text({ pattern: '^\\d{6}$' }),
        }),
        failures: options.emailOtpEnabled ? [400, 401, 403, 429, 503] : [404],
        description:
          'Codes are single-use and short-lived. The authenticated identity is resolved from the verified server-side account record.',
      },
    ),
    'POST /api/logout': operation(
      'Sign out and clear the session cookie',
      object({ authenticated: { ...bool, enum: [false] } }),
      { failures: [429] },
    ),
    'POST /api/session/logout': operation(
      'Sign out with the refresh cookie when the access cookie has expired; revokes the session family',
      object({ authenticated: { ...bool, enum: [false] } }),
      { failures: [429] },
    ),
    'POST /api/session/refresh': operation(
      'Rotate the browser refresh token and issue a short-lived access session',
      object({ authenticated: { ...bool, enum: [true] }, csrf: text() }),
      {
        code: 200,
        body: object({}),
        failures: [401, 429],
        description:
          'Uses only the HttpOnly refresh cookie, requires an exact same-origin Origin, and detects reuse of consumed refresh tokens by revoking the session family.',
      },
    ),
    'GET /api/account/sessions': operation(
      'List the authenticated owner’s active device sessions',
      object({
        sessions: array(
          object({
            id: uuid,
            createdAt: nullable(timestamp),
            lastUsedAt: nullable(timestamp),
            deviceLabel: text(),
            current: bool,
          }),
        ),
      }),
      { failures: [429] },
    ),
    'GET /api/account/legal': operation(
      'Read the terms and privacy acceptance status',
      object({
        acceptanceRequired: bool,
        acceptedTermsVersion: nullable(text()),
        acceptedPrivacyVersion: nullable(text()),
        current: object({
          termsVersion: text(),
          termsUrl: text({ format: 'uri' }),
          privacyVersion: text(),
          privacyUrl: text({ format: 'uri' }),
        }),
      }),
      {
        failures: [404, 429],
        description:
          'Requires the authenticated owner session. Reports whether a changed terms or privacy version must be accepted before changes are allowed. Reads are never blocked.',
      },
    ),
    'POST /api/account/legal/accept': operation(
      'Accept the current terms and privacy versions',
      object({ acceptanceRequired: { ...bool, enum: [false] } }),
      {
        body: object({ termsVersion: text(), privacyVersion: text() }, [
          'termsVersion',
          'privacyVersion',
        ]),
        failures: [400, 401, 403, 404, 409],
        description:
          'Requires the authenticated owner session and CSRF token. Records acceptance of the current versions only; an out-of-date version is refused with 409.',
      },
    ),
    'POST /api/account/totp/setup': operation(
      'Start authenticator setup for admin sign-in',
      object({ secret: text(), otpauthUri: text() }),
      {
        failures: [404, 409],
        description:
          'Requires the authenticated owner session and CSRF token. Returns the secret once, in base32, with an otpauth URI for authenticator apps. Refused once an authenticator is confirmed.',
      },
    ),
    'POST /api/account/totp/confirm': operation(
      'Confirm the authenticator with a code from the app',
      object({ enrolled: { ...bool, enum: [true] } }),
      {
        body: object({ code: text({ pattern: '^\\d{6}$' }) }, ['code']),
        failures: [400, 403, 404, 429],
        description:
          'Requires the authenticated owner session and CSRF token. A confirmed authenticator is required before an account can be made an admin, and is required at every admin sign-in.',
      },
    ),
    'GET /api/account/recovery-email': operation(
      'Read the recovery-address status',
      object({
        configured: bool,
        verifiedAt: nullable(text({ format: 'date-time' })),
        cooldownEndsAt: nullable(text({ format: 'date-time' })),
        available: bool,
      }),
      {
        failures: [429],
        description:
          'Requires the authenticated owner session. Returns whether a recovery address is confirmed and when recovery sign-in becomes available. The address itself is never returned.',
      },
    ),
    'POST /api/account/recovery-email/request': operation(
      'Send a confirmation code to a candidate recovery address',
      object({
        message: text(),
        expiresInSeconds: integer({ minimum: 1 }),
        resendAfterSeconds: integer({ minimum: 1 }),
      }),
      {
        code: 202,
        body: object({ email: text({ format: 'email', maxLength: 254 }), locale: emailLocale }, [
          'email',
        ]),
        failures: [400, 401, 403, 429, 503],
        description:
          'Requires the authenticated owner session and CSRF token. The same response is returned whether or not a code was sent, so the reply reveals nothing about other accounts.',
      },
    ),
    'POST /api/account/recovery-email/verify': operation(
      'Confirm the recovery address with its code',
      object({ configured: { ...bool, enum: [true] } }),
      {
        body: object(
          {
            email: text({ format: 'email', maxLength: 254 }),
            code: text({ pattern: '^\\d{6}$' }),
          },
          ['email', 'code'],
        ),
        failures: [400, 401, 403, 409, 429, 503],
        description:
          'Requires the authenticated owner session and CSRF token. Recovery sign-in becomes available 72 hours after confirmation.',
      },
    ),
    'DELETE /api/account/recovery-email': operation(
      'Remove the recovery address',
      object({ configured: { ...bool, enum: [false] } }),
      {
        failures: [401, 403, 404],
        description:
          'Requires the authenticated owner session and CSRF token. Recovery sign-in is unavailable until a new address is confirmed.',
      },
    ),
    'POST /api/recovery/request': operation(
      'Send a recovery sign-in code to the recovery address',
      object({
        message: text(),
        expiresInSeconds: integer({ minimum: 1 }),
        resendAfterSeconds: integer({ minimum: 1 }),
      }),
      {
        code: 202,
        body: object({ email: text({ format: 'email', maxLength: 254 }), locale: emailLocale }, [
          'email',
        ]),
        failures: [400, 503],
        description:
          'Anonymous. Returns the same response whether or not the account exists or has a recovery address. A code is sent only to a confirmed recovery address that has passed its cooldown.',
      },
    ),
    'POST /api/recovery/verify': operation(
      'Verify a recovery sign-in code and establish a session',
      object({ authenticated: { ...bool, enum: [true] } }),
      {
        body: object(
          {
            email: text({ format: 'email', maxLength: 254 }),
            code: text({ pattern: '^\\d{6}$' }),
          },
          ['email', 'code'],
        ),
        failures: [400, 401, 429, 503],
        description:
          'Anonymous. Accepts a code only from the confirmed recovery address, after its cooldown. Every rejected attempt returns the same 401.',
      },
    ),
    'POST /api/account/email-change/request': operation(
      options.emailOtpEnabled ? 'Request a two-address email change' : 'Email change is disabled',
      object({ message: text(), expiresInSeconds: integer({ minimum: 1 }) }),
      {
        code: 202,
        body: object({ newEmail: text({ format: 'email', maxLength: 254 }), locale: emailLocale }, [
          'newEmail',
        ]),
        failures: options.emailOtpEnabled ? [400, 401, 403, 429, 503] : [404],
        description:
          'Requires the authenticated owner session and CSRF token. Sends a five-minute, single-use code to the session-derived current address and the proposed address. The current address receives an email-change security notice; neither address nor owner id is accepted as identity input.',
      },
    ),
    'POST /api/account/email-change/verify': operation(
      options.emailOtpEnabled ? 'Verify one side of an email change' : 'Email change is disabled',
      object({ verified: text({ enum: ['current', 'new'] }), emailChanged: bool }),
      {
        body: object(
          { address: text({ enum: ['current', 'new'] }), code: text({ pattern: '^\\d{6}$' }) },
          ['address', 'code'],
        ),
        failures: options.emailOtpEnabled ? [400, 401, 403, 409, 429, 503] : [404],
        description:
          'The owner and current email are derived from the authenticated session and locked in PostgreSQL. The email changes only after both distinct address-bound codes are accepted in transactions; one-time attempt budgets and expiry are enforced server-side.',
      },
    ),
    'DELETE /api/account/sessions/:id': operation(
      'Revoke one session owned by the authenticated account',
      { type: 'null' },
      { code: 204, failures: [400, 404, 429] },
    ),
    'GET /api/account/marketing-consent': operation(
      'Read the authenticated account’s current optional marketing preference',
      object({ optedIn: bool, version: nullable(text()) }),
      { failures: [429] },
    ),
    'POST /api/account/marketing-consent': operation(
      'Record or withdraw optional marketing consent for the authenticated account',
      object({ optedIn: bool }),
      {
        body: object({ optIn: bool }),
        failures: [400, 404, 429],
        description:
          'The setting is separate from service Terms/privacy acknowledgement. Withdrawal appends an immutable event; marketing delivery remains disabled unless a separate approved sender is configured.',
      },
    ),
    'POST /api/account/sessions/revoke-others': operation(
      'Revoke other sessions, retaining this session',
      { type: 'null' },
      { code: 204, body: object({}), failures: [400, 429] },
    ),
    'GET /api/profile': operation(
      'Read the saved profile (revision zero when absent)',
      profileRecord,
      { failures: [429] },
    ),
    'GET /api/profile/photo': operation(
      'Read the authenticated candidate’s private profile picture',
      text({ format: 'binary' }),
      {
        produces: ['image/webp'],
        failures: [401, 403, 429],
        additionalResponses: {
          204: { type: 'null', description: 'No profile picture has been saved' },
        },
        description:
          'Owner-only, no-store response. The image is not exposed through recruiter first-pass views or a public URL.',
      },
    ),
    'PUT /api/profile/photo': operation(
      'Replace the authenticated candidate’s profile picture',
      { type: 'null' },
      {
        code: 204,
        consumes: [...profilePhotoContentTypes],
        body: text({ format: 'binary' }),
        failures: [400, 401, 403, 413, 415, 429],
        description:
          'Accepts JPEG, PNG, or WebP up to 5 MiB. The server validates and normalizes the image to metadata-free WebP before private owner-scoped storage.',
      },
    ),
    'DELETE /api/profile/photo': operation(
      'Remove the authenticated candidate’s profile picture',
      { type: 'null' },
      { code: 204, failures: [401, 403, 429] },
    ),
    'GET /api/profile/accessibility': operation(
      'Read only the authenticated candidate’s saved accessibility preference',
      object({ reducedMotion: bool }),
      { failures: [429] },
    ),
    'PUT /api/profile': operation('Save the profile using optimistic concurrency', profileRecord, {
      body: object({ revision: integer({ minimum: 0, maximum: 2147483646 }), profile }),
      failures: [400, 409, 429],
    }),
    'PUT /api/profile/scheduled-discovery': operation(
      'Enable or disable unattended, scheduled discovery for this owner (defaults off)',
      object({ scheduledDiscoveryEnabled: bool }),
      {
        body: object({ enabled: bool }),
        failures: [400, 409, 429],
      },
    ),
    'GET /api/profile/verification-claims': operation(
      'List the authenticated candidate’s claimed-unverified verification claims',
      object({ claims: profileFields.verificationClaims }),
      {
        failures: [429],
        description:
          'Owner-only. Claims are candidate-declared metadata; CareerScope has not verified them and no public or recruiter read path exists.',
      },
    ),
    'POST /api/profile/verification-claims': operation(
      'Add a claimed-unverified verification claim',
      object({ claim: profileFields.verificationClaims.items as Schema }),
      {
        code: 201,
        body: object({
          type: text({
            enum: [
              'education',
              'employment',
              'certification',
              'identity-document',
              'profile-link',
              'other',
            ],
          }),
          issuer: text({ minLength: 1, maxLength: 120 }),
          reference: text({ minLength: 1, maxLength: 300 }),
          date: text({ format: 'date' }),
        }),
        failures: [400, 409, 429],
        description:
          'Status is server-set to claimed-unverified and cannot be supplied. Requires a saved profile; at most 20 claims.',
      },
    ),
    'PUT /api/profile/verification-claims/:id': operation(
      'Edit one of the authenticated candidate’s verification claims',
      object({ claim: profileFields.verificationClaims.items as Schema }),
      {
        params: object({ id: uuid }),
        body: object({
          type: text({
            enum: [
              'education',
              'employment',
              'certification',
              'identity-document',
              'profile-link',
              'other',
            ],
          }),
          issuer: text({ minLength: 1, maxLength: 120 }),
          reference: text({ minLength: 1, maxLength: 300 }),
          date: text({ format: 'date' }),
        }),
        failures: [400, 404, 429],
        description: '404 when the id is not one of the caller’s claims.',
      },
    ),
    'DELETE /api/profile/verification-claims/:id': operation(
      'Delete one of the authenticated candidate’s verification claims',
      { type: 'null' },
      {
        code: 204,
        params: object({ id: uuid }),
        failures: [400, 404, 429],
        description: '404 when the id is not one of the caller’s claims.',
      },
    ),
    'GET /api/profile/visibility': operation(
      'Read profile visibility (always private)',
      object({ visibility: text({ enum: ['private'] }) }),
      { failures: [429] },
    ),
    'PUT /api/profile/visibility': operation(
      'Record the explicit profile visibility setting (private only)',
      object({ visibility: text({ enum: ['private'] }) }),
      {
        body: object({ visibility: text({ enum: ['private'] }) }),
        failures: [400, 409, 429],
        description:
          'Any public or recruiter value is rejected; no such exposure exists. Requires a saved profile.',
      },
    ),
    'GET /api/preparation': operation(
      'Rules-based preparation from the saved profile',
      object({
        method: text({ enum: ['rules-v1'] }),
        profileRevision: integer(),
        status: text({ enum: ['profile-required', 'review-required'] }),
        limitations: array(text()),
        checks: array(
          object({
            id: text(),
            title: text(),
            state: text({ enum: ['review', 'not-assessed'] }),
            detail: text(),
            evidence,
          }),
        ),
        questions: array(
          object({
            id: text(),
            kind: text({ enum: ['clarification', 'practice'] }),
            question: text(),
            evidence,
          }),
        ),
      }),
      { querystring: object({}), failures: [400, 429] },
    ),
    'GET /api/preparation/system-design': operation(
      'Deterministic system-design practice exercises',
      object({ exercises: array(object({ id: text(), title: text(), prompt: text() })) }),
      { querystring: object({}), failures: [400, 429] },
    ),
    'POST /api/preparation/system-design/review': operation(
      'Rules-based coverage review of a system-design answer (no score)',
      object({
        exerciseId: text(),
        method: text({ enum: ['rules-v1'] }),
        wordCount: integer(),
        covered: array(object({ id: text(), label: text() })),
        missing: array(object({ id: text(), label: text(), hint: text() })),
        limitations: array(text()),
      }),
      {
        body: object({ exerciseId: text(), answer: text() }),
        failures: [400, 404, 429],
      },
    ),
    'GET /api/preparation/technical': operation(
      'Deterministic technical preparation exercises (11.07)',
      object({
        exercises: array(
          object({
            id: text(),
            topic: text(),
            title: text(),
            prompt: text(),
            structure: array(text()),
            rubric: array(object({ id: text(), label: text(), terms: array(text()) })),
          }),
        ),
      }),
      { querystring: object({}), failures: [400, 429] },
    ),
    'POST /api/preparation/technical/review': operation(
      'Rules-based rubric coverage review of a technical answer (no score)',
      object({
        kind: text({ enum: ['technical', 'behavioral'] }),
        itemId: text(),
        method: text({ enum: ['rules-v1'] }),
        wordCount: integer(),
        covered: array(object({ id: text(), label: text() })),
        missing: array(object({ id: text(), label: text(), hint: text() })),
        limitations: array(text()),
      }),
      {
        body: object({ exerciseId: text(), answer: text() }),
        failures: [400, 404, 429],
      },
    ),
    'GET /api/preparation/behavioral': operation(
      'Deterministic behavioral question bank with STAR structure (11.08)',
      object({
        questions: array(
          object({
            id: text(),
            theme: text(),
            question: text(),
            structure: array(text()),
            rubric: array(object({ id: text(), label: text(), terms: array(text()) })),
          }),
        ),
      }),
      { querystring: object({}), failures: [400, 429] },
    ),
    'POST /api/preparation/behavioral/review': operation(
      'Rules-based STAR coverage review of a behavioral answer (no score)',
      object({
        kind: text({ enum: ['technical', 'behavioral'] }),
        itemId: text(),
        method: text({ enum: ['rules-v1'] }),
        wordCount: integer(),
        covered: array(object({ id: text(), label: text() })),
        missing: array(object({ id: text(), label: text(), hint: text() })),
        limitations: array(text()),
      }),
      {
        body: object({ questionId: text(), answer: text() }),
        failures: [400, 404, 429],
      },
    ),
    'POST /api/application-answers/draft': operation(
      'Deterministic application-answer draft from saved profile facts only',
      object({
        kind: text(),
        method: text({ enum: ['rules-v1'] }),
        draft: text(),
        usedFacts: array(text()),
        missingFacts: array(text()),
        limitations: array(text()),
      }),
      {
        body: object({ kind: text(), jobTitle: text(), company: text() }, ['kind']),
        failures: [400, 429],
      },
    ),
    'GET /api/resumes': operation(
      'List the latest 50 resume uploads and capability flags',
      object(
        {
          enabled: bool,
          cancellationEnabled: bool,
          items: array(
            object({
              id: uuid,
              bytes: integer(),
              contentType: text(),
              createdAt: timestamp,
              targetRole: nullable(text({ maxLength: 80 })),
              versionGroupId: uuid,
              versionNumber: integer({ minimum: 1 }),
              status: uploadStatus,
              cancellable: bool,
            }),
          ),
        },
        ['enabled', 'items'],
      ),
      { failures: [429], description: resumeDescription },
    ),
    'POST /api/resumes': operation(
      'Upload a PDF or DOCX as raw bytes with optional role version metadata',
      upload,
      {
        code: 202,
        consumes: ['application/octet-stream'],
        body: text({ format: 'binary' }),
        headers: object(
          {
            'idempotency-key': key,
            'x-resume-target-role': text({ minLength: 1, maxLength: 80 }),
            'x-resume-version-group': uuid,
          },
          ['idempotency-key'],
        ),
        failures: [400, 409, 413, 429, 503, 507],
        description: `${resumeDescription} Optional role metadata groups resumes into owner-scoped, incrementing version series. A version upload must name an existing parsed version group and keep the same target role.`,
      },
    ),
    'GET /api/resumes/:id': operation(
      'Read resume upload status and parsing result',
      object({
        id: uuid,
        status: uploadStatus,
        corrections: array(
          object({
            field: text(),
            decision: text({ enum: ['accepted', 'edited', 'rejected'] }),
            value: nullable(text({ maxLength: 4200 })),
          }),
        ),
        result: {
          oneOf: [
            { type: 'object', nullable: true, enum: [null] },
            object({
              status: text({ enum: ['parsed'] }),
              parsed: object({
                format: text({ enum: ['pdf', 'docx'] }),
                text: text({ minLength: 40, maxLength: 160000 }),
                derived: {
                  type: 'object',
                  additionalProperties: true,
                  description: 'Extracted candidate proposal; review before saving to the profile.',
                },
              }),
            }),
            object({
              status: text({ enum: ['rejected'] }),
              errorCode: text({ enum: ['invalid_document', 'processing_failed'] }),
            }),
          ],
        },
      }),
      { failures: [400, 404, 429, 503], description: resumeDescription },
    ),
    'GET /api/resumes/:id/file': operation(
      'Download the authenticated owner’s original settled resume',
      text({ format: 'binary' }),
      {
        produces: [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
        failures: [400, 404, 429, 503],
        description:
          'Returns a private, no-store PDF or DOCX attachment, not an inline document. Unknown, foreign, pending and rejected records are unavailable.',
      },
    ),
    'POST /api/resumes/:id/recover': operation('Reconcile an interrupted upload', upload, {
      failures: [400, 404, 409, 429, 503, 507],
      description: resumeDescription,
    }),
    'POST /api/resumes/:id/cancel': operation(
      'Cancel an upload when the storage capability is available',
      upload,
      {
        body: object({}),
        failures: [400, 404, 409, 429, 503, 507],
        description: `${resumeDescription} An empty JSON object is optional. Only uploading or cancelling uploads can be cancelled; queued and completed uploads return 409.`,
      },
    ),
    'DELETE /api/resumes/:id': operation(
      'Delete a settled resume and its stored object',
      { type: 'null' },
      { code: 204, failures: [400, 409, 429, 503], description: resumeDescription },
    ),
    'PUT /api/resumes/:id/corrections': operation(
      'Replace the owner’s per-field corrections for a parsed resume',
      object({
        id: uuid,
        corrections: array(
          object({
            field: text({
              enum: [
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
              ],
            }),
            decision: text({ enum: ['accepted', 'edited', 'rejected'] }),
            value: nullable(text({ maxLength: 4200 })),
          }),
        ),
      }),
      {
        body: object({
          corrections: array(
            object({
              field: text(),
              decision: text({ enum: ['accepted', 'edited', 'rejected'] }),
              value: nullable(text({ maxLength: 4200 })),
            }),
          ),
        }),
        failures: [400, 404, 413, 429, 503],
        description:
          'Accept, edit, or reject individual parsed fields. The full correction set is replaced atomically and stored against this parsed result, owner-scoped; the parsed result itself is never rewritten. Only an edited decision carries a value, validated against the profile field schemas. A resume that is not the owner’s, or has no parsed result, is 404.',
      },
    ),
    'GET /api/leads': operation(
      'List saved leads by stage',
      object({ items: array(lead), nextCursor: nullable(uuid) }),
      {
        querystring: object(
          {
            status: { ...status, default: 'saved' },
            before: uuid,
            limit: integer({ minimum: 1, maximum: 50, default: 25 }),
            q: text({ maxLength: 120 }),
          },
          [],
        ),
        failures: [400, 429],
        description:
          'Owner-scoped page in one status. Optional q (trimmed, max 120 chars) narrows it by a case-insensitive substring over notes, title, company and tags (9.02); LIKE wildcards in q are literal.',
      },
    ),
    'POST /api/leads': operation('Save a job from a completed or partial search', lead, {
      body: object({ jobId: uuid }),
      failures: [400, 404, 429],
    }),
    'POST /api/leads/bulk-archive': operation(
      'Bulk archive saved leads (9.02)',
      object({ archived: array(uuid), skipped: array(uuid) }),
      {
        body: object({
          ids: array(uuid, { minItems: 1, maxItems: 50, uniqueItems: true }),
        }),
        failures: [400, 401, 403, 429],
        description:
          'Archives only the caller saved leads among 1-50 unique ids (revision+1, status_changed_at moved, one history row each). Leads in an application status, already archived, or not the caller are skipped and reported in skipped, never confirmed; both lists keep the request order.',
      },
    ),
    'GET /api/leads/by-job/:jobId': operation(
      "Resolve the current owner's saved lead for a search job without exposing other owners",
      object({ lead: nullable(lead) }),
      { params: object({ jobId: uuid }), failures: [400, 429] },
    ),
    'PUT /api/search-jobs/:id/feedback': operation(
      'Record or update the authenticated candidate’s reason-coded feedback for an owned search result',
      object({ reason: text({ enum: [...jobFeedbackReasons] }) }),
      {
        body: object({ reason: text({ enum: [...jobFeedbackReasons] }) }),
        failures: [400, 401, 403, 404, 429, 503],
        description:
          'Stores only a reason code scoped to the authenticated owner and search result. Repeated updates replace that owner’s prior reason. The action does not change the job posting or application lifecycle.',
      },
    ),
    'GET /api/leads/:id': operation('Read a saved lead', lead, { failures: [400, 404, 429] }),
    'GET /api/leads/:id/possible-duplicates': operation(
      'List possible duplicate applications for a lead (non-blocking warning data)',
      object({
        entries: array(
          object({
            id: uuid,
            title: text(),
            company: text(),
            location: text(),
            status,
            statusChangedAt: timestamp,
            reason: text({ enum: ['same-canonical-title-company'] }),
          }),
        ),
      }),
      { failures: [400, 404, 429] },
    ),
    'GET /api/applications/export': operation(
      'Download the authenticated candidate’s application records as privacy-scoped CSV (scope=all includes saved and archived leads)',
      { content: { 'text/csv': { schema: text() } } },
      {
        querystring: object({ scope: text({ enum: ['applications', 'all'] }) }, []),
        failures: [400, 401, 403, 429],
      },
    ),
    'PUT /api/leads/:id': operation(
      'Update candidate-owned notes, tags, stage, and candidate-reported application evidence using optimistic concurrency',
      lead,
      {
        body: object(
          {
            revision,
            notes: text({ maxLength: 10000 }),
            status,
            applicationEvidence,
            tags: leadTags,
          },
          ['revision', 'notes', 'status'],
        ),
        failures: [400, 404, 409, 429],
      },
    ),
    'GET /api/leads/:id/history': operation(
      'List lead revisions, newest first (25 per page)',
      object({
        items: array(
          object({
            revision,
            previousStatus: nullable(status),
            status,
            notesChanged: bool,
            applicationEvidenceChanged: bool,
            applicationEvidence: nullable(applicationEvidence),
            tagsChanged: bool,
            tags: leadTags,
            createdAt: timestamp,
          }),
        ),
        nextCursor: nullable(integer()),
      }),
      {
        querystring: object({ before: integer({ minimum: 1, maximum: 2147483647 }) }, []),
        failures: [400, 404, 429],
      },
    ),
    'POST /api/leads/:id/acknowledgement': operation(
      'Record an employer acknowledgement the candidate received, returning the lead',
      lead,
      {
        body: employerAcknowledgement,
        failures: [400, 401, 403, 404, 409, 429],
        description:
          'Candidate-recorded report only: CareerScope does not ingest employer/ATS acknowledgements or verify the claim with the employer. Only an application-status lead (applied, interviewing, offer, rejected, withdrawn) can carry one — a saved or archived lead is 409 ACKNOWLEDGEMENT_REQUIRES_APPLICATION. A future receivedAt is 400. Acknowledgements are append-only; the newest is exposed on the lead, separate from candidate-reported application evidence.',
      },
    ),
    'GET /api/leads/:id/interview-questions': operation(
      'Deterministic job-specific interview practice questions from your saved posting (11.06)',
      object({
        method: text({ enum: ['rules-v1'] }),
        generatedFrom: text({ enum: ['saved-posting'] }),
        leadId: text(),
        title: text(),
        company: text(),
        sourceLabel: text(),
        skillsAvailable: bool,
        limitations: array(text()),
        questions: array(
          object({
            id: text(),
            kind: text({
              enum: ['role', 'company', 'matched-skill', 'missing-skill', 'experience'],
            }),
            question: text(),
            basis: evidence,
          }),
        ),
      }),
      {
        querystring: object({}),
        failures: [400, 401, 403, 404, 429],
        description:
          'Owner-scoped: generated by rules from the caller’s own saved posting (title, company, recorded matched/missing skills) only. No model call and no employer facts beyond the saved snapshot; these are practice questions, not the employer’s actual questions. 404 when the lead is not the caller’s.',
      },
    ),
    'GET /api/leads/:id/interviews': operation(
      'List candidate-owned interview rounds for an application',
      object({ items: array(interviewRound) }),
      { failures: [400, 401, 403, 404, 429] },
    ),
    'POST /api/leads/:id/interviews': operation(
      'Schedule a candidate-owned interview round without changing application status',
      interviewRound,
      {
        body: interviewRoundInput,
        failures: [400, 401, 403, 404, 429],
      },
    ),
    'PUT /api/interviews/:id': operation(
      'Update a candidate-owned interview round with optimistic concurrency',
      interviewRound,
      {
        body: interviewRoundUpdateInput,
        failures: [400, 401, 403, 404, 409, 429],
      },
    ),
    'GET /api/interviews/calendar.ics': operation(
      'Download the candidate’s interview rounds as an RFC 5545 calendar file; no invites are sent and no calendar account is synced',
      text(),
      { failures: [401, 403, 429] },
    ),
    'GET /api/notifications': operation(
      'List the authenticated candidate’s current in-app notifications of every kind',
      object({ items: array(inAppNotification, { maxItems: 50 }), unreadCount: integer() }),
      { failures: [401, 403, 429] },
    ),
    'GET /api/notifications/preferences': operation(
      'Read the authenticated candidate’s per-kind/channel notification preferences, locale, quiet hours and digest settings; defaults apply when never saved',
      notificationPreferences,
      { failures: [401, 403, 429] },
    ),
    'PUT /api/notifications/preferences': operation(
      'Merge a partial notification preference update for the authenticated candidate; applies to future notifications',
      notificationPreferences,
      {
        body: notificationPreferencesPatch,
        failures: [400, 401, 403, 429],
      },
    ),
    'PUT /api/notifications/:id/read': operation(
      'Mark an owned current in-app notification as read',
      object({}, []),
      { code: 204, failures: [400, 401, 403, 404, 429] },
    ),
    'GET /api/saved-searches': operation(
      'List the authenticated candidate’s saved searches and alert schedules',
      object({ items: array(savedSearch, { maxItems: 50 }) }),
      { failures: [401, 403, 429] },
    ),
    'POST /api/saved-searches': operation(
      'Save a named search with a daily or weekly alert schedule (at most 20)',
      savedSearch,
      { code: 201, body: savedSearchInput, failures: [400, 401, 403, 409, 429] },
    ),
    'PATCH /api/saved-searches/:id': operation(
      'Update an owned saved search name, query, schedule or alert switch',
      savedSearch,
      { body: savedSearchPatch, failures: [400, 401, 403, 404, 429] },
    ),
    'DELETE /api/saved-searches/:id': operation('Delete an owned saved search', object({}, []), {
      code: 204,
      failures: [400, 401, 403, 404, 429],
    }),
    'GET /api/offers': operation(
      'List the authenticated candidate’s captured offers with deterministic breakdowns',
      object({ items: array(offer, { maxItems: 50 }) }),
      { failures: [401, 403, 429] },
    ),
    'POST /api/offers': operation(
      'Capture an offer from its annual components (at most 20) with optional candidate-reported decision status, deadline, negotiation note and own saved-lead link; tax is the candidate estimate or labelled before-tax',
      offer,
      { code: 201, body: offerInput, failures: [400, 401, 403, 404, 409, 429] },
    ),
    'PATCH /api/offers/:id': operation('Update an owned offer', offer, {
      body: offerPatch,
      failures: [400, 401, 403, 404, 429],
    }),
    'DELETE /api/offers/:id': operation('Delete an owned offer', object({}, []), {
      code: 204,
      failures: [400, 401, 403, 404, 429],
    }),
    'GET /api/offers/compare': operation(
      'Compare two owned offers in the same currency; cross-currency is refused, never converted with an invented rate',
      object({
        a: offer,
        b: offer,
        comparison: object({
          a: offerBreakdown,
          b: offerBreakdown,
          ctcDelta: number(),
          monthlyInHandDelta: number(),
          ctcDeltaPercent: nullable(number()),
          monthlyInHandDeltaPercent: nullable(number()),
          higherCtc: text({ enum: ['a', 'b', 'equal'] }),
          higherMonthlyInHand: text({ enum: ['a', 'b', 'equal'] }),
        }),
      }),
      {
        querystring: object({ a: uuid, b: uuid }),
        failures: [400, 401, 403, 404, 422, 429],
      },
    ),
    'GET /api/offers/:id/negotiation': operation(
      'Deterministic negotiation guidance from the candidate’s own captured offer; no AI call and no market data',
      object({
        offer,
        guidance: object({
          currency: text(),
          totalCtc: number(),
          fixedCtc: number(),
          variableSharePercent: number(),
          hikePercent: nullable(number()),
          gapToTarget: nullable(number()),
          gapToCompeting: nullable(number()),
          observations: array(text()),
          levers: array(text()),
          talkingPoints: array(text()),
          cautions: array(text()),
        }),
      }),
      { failures: [400, 401, 403, 404, 422, 429] },
    ),
    'GET /api/job-sources': operation(
      'List launch discovery sources and whether each has a current approved permission profile',
      object({
        items: array(
          object({
            id: text({ enum: ['greenhouse', 'lever', 'ashby', 'workable'] }),
            label: text(),
            available: bool,
            unavailableReason: nullable(text()),
          }),
          { maxItems: 4 },
        ),
      }),
      { failures: [429] },
    ),
    'POST /api/searches': operation('Queue a search with a frozen profile snapshot', run, {
      code: 202,
      body: searchInput,
      headers: object({ 'idempotency-key': key }),
      failures: [400, 409, 429, 503],
    }),
    'GET /api/searches': operation(
      'List the latest 50 searches',
      object({
        items: array(
          object({
            id: uuid,
            request: searchInput,
            status: searchStatus,
            createdAt: timestamp,
            sourceOutcomes,
          }),
        ),
      }),
      { failures: [429] },
    ),
    'GET /api/searches/:id': operation(
      'Read a search, up to 100 ranked jobs and 100 events',
      object({
        runId: uuid,
        status: searchStatus,
        request: searchInput,
        profileRevision: nullable(integer()),
        sourceOutcomes,
        jobs: array(
          object({
            id: uuid,
            data: job,
            feedbackReason: nullable(text({ enum: [...jobFeedbackReasons] })),
            observation: nullable(
              object(
                {
                  firstSeenAt: timestamp,
                  lastSeenAt: timestamp,
                  claimedDateAdvances: integer({ minimum: 0 }),
                },
                ['firstSeenAt', 'lastSeenAt'],
              ),
            ),
          }),
        ),
        events: array(object({ cursor, type: text(), createdAt: timestamp, sourceProgress })),
      }),
      { failures: [400, 404, 429] },
    ),
    'POST /api/searches/:id/cancel': operation('Cancel an owned search', run, {
      failures: [400, 404, 429],
    }),
    'DELETE /api/searches/:id': operation(
      'Delete one settled search from the owner history, with its jobs and events',
      object({}, []),
      {
        code: 204,
        failures: [400, 401, 403, 404, 409, 429],
        description:
          'Owner-scoped. A queued or running search is 409 SEARCH_STILL_ACTIVE — cancel it first. Saved leads keep their own snapshot and are never removed.',
      },
    ),
    'DELETE /api/searches': operation(
      'Clear the owner settled search history (completed, partial, failed, cancelled)',
      object({ deleted: integer({ minimum: 0 }) }),
      {
        failures: [401, 403, 429],
        description:
          'Queued and running searches are kept. Returns how many runs were deleted. Saved leads are never removed.',
      },
    ),
    'GET /api/searches/:id/export': operation(
      'Download a completed or partial search as JSON',
      object({
        schemaVersion: integer({ enum: [1] }),
        runId: uuid,
        status: searchStatus,
        sourceOutcomes,
        request: searchInput,
        jobs: array(job),
      }),
      { failures: [400, 404, 409, 429] },
    ),
    'GET /api/searches/:id/events': operation(
      'Stream owner-scoped search progress (SSE)',
      { content: { 'text/event-stream': { schema: text() } } },
      {
        querystring: object({ after: cursor }, []),
        headers: object({ 'last-event-id': cursor }, []),
        failures: [400, 404, 429],
        description:
          'Up to 25 seconds per connection. Events: progress, reset, settled, session-expired, unavailable; heartbeat comments and retry: 2000. A progress payload is {cursor, type, createdAt, sourceProgress}; sourceProgress carries per-source detail ({source, state: started|completed|empty|failed, accepted, limited, errorCode}) on SearchSourceStarted/SearchSourceCompleted and is null otherwise (unknown). Replay with Last-Event-ID or ?after=. At most two streams per owner and 32 globally. Try It Out buffers until the connection closes; it is not a live EventSource viewer.',
      },
    ),
    'GET /api/market/postings': operation(
      'List stale or repeated postings seen by this owner',
      object({ entries: array(posting) }),
      { querystring: object({ limit: limit(50) }, []), failures: [429] },
    ),
    'GET /api/market/postings/:fingerprint': operation(
      'Read observed evidence for a posting',
      posting,
      {
        params: object({ fingerprint: text({ minLength: 1, maxLength: 256 }) }),
        failures: [400, 404, 429],
      },
    ),
    'GET /api/market/companies': operation(
      "Aggregate companies observed in this owner's searches",
      object({
        entries: array(
          object({
            company: text(),
            postings: integer(),
            reposts: integer(),
            mostSightings: integer(),
            averageDaysOpen: nullable(integer()),
            lastSeenAt: timestamp,
          }),
        ),
      }),
      { querystring: object({ limit: limit(25) }, []), failures: [429] },
    ),
    'GET /api/market/trends': operation(
      "Weekly trend series from this owner's own job sightings only (workspace-only, no market data)",
      object({
        scope: { type: 'string', enum: ['workspace-only'] },
        windowWeeks: integer(),
        weeks: array(
          object({
            weekStart: timestamp,
            newPostings: integer(),
            newCompanies: integer(),
            lastSeenPostings: integer(),
            cumulativePostings: integer(),
          }),
        ),
        totals: object({
          postings: integer(),
          companies: integer(),
          sightings: integer(),
          reposts: integer(),
          firstSeenAt: nullable(timestamp),
          lastSeenAt: nullable(timestamp),
          excludedInvalid: integer(),
        }),
      }),
      {
        querystring: object(
          {
            weeks: {
              type: 'number',
              default: 12,
              description: 'Coerced, defaults to 12 for zero/NaN, clamped to 4-26.',
            },
          },
          [],
        ),
        failures: [429],
      },
    ),
    'GET /api/pipeline': operation(
      'Count leads and stalled work by stage',
      object({
        stages: array(
          object({ status, count: integer(), oldestDays: integer(), stalled: integer() }),
        ),
        stalledActive: integer(),
      }),
      { failures: [429] },
    ),
    'GET /api/pipeline/stalled': operation(
      'List active leads that have not changed stage recently',
      object({
        entries: array(
          object({
            id: uuid,
            fingerprint: text(),
            status,
            hasNotes: bool,
            statusChangedAt: timestamp,
            daysSinceChange: integer(),
            title: text(),
            company: text(),
          }),
        ),
      }),
      {
        querystring: object(
          {
            days: {
              type: 'number',
              default: 21,
              description: 'Coerced, defaults to 21 for zero/NaN, clamped to 1-365.',
            },
            limit: limit(50),
          },
          [],
        ),
        failures: [429],
      },
    ),
    'GET /api/pipeline/analytics': operation(
      'Application analytics aggregate over the owner leads (funnel, recorded response, median, coverage)',
      object({
        total: integer(),
        funnel: array(object({ status, count: integer() })),
        response: object({
          acknowledged: integer(),
          denominator: integer(),
          fraction: nullable({ type: 'number' }),
        }),
        medianDaysInCurrentStatus: nullable({ type: 'number' }),
        coverage: object({
          withStatusChangedAt: integer(),
          total: integer(),
          fraction: nullable({ type: 'number' }),
        }),
        stalled: integer(),
        thresholds: object({ savedDays: integer(), appliedInterviewingDays: integer() }),
      }),
      { failures: [429] },
    ),
    'GET /api/moderation/reports': operation(
      'Your own moderation reports, newest first',
      object({ items: array(moderationCase) }),
      { failures: [429] },
    ),
    'GET /api/admin/users': operation(
      'Bounded searchable user list (admin and above)',
      object({
        items: array(
          object({
            id: uuid,
            email: nullable(text()),
            role: text({ enum: ['candidate', 'moderator', 'admin', 'super_admin'] }),
            createdAt: timestamp,
            emailVerified: bool,
            totpConfirmed: bool,
            suspended: bool,
          }),
        ),
      }),
      {
        querystring: object(
          {
            q: text({ maxLength: 160 }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
      },
    ),
    'GET /api/admin/analytics': operation(
      'Platform aggregate counts only (admin and above)',
      object({
        usersByRole: { type: 'object', additionalProperties: integer({ minimum: 0 }) },
        leadsByStatus: { type: 'object', additionalProperties: integer({ minimum: 0 }) },
        moderationByStatus: { type: 'object', additionalProperties: integer({ minimum: 0 }) },
        privacyByStatus: { type: 'object', additionalProperties: integer({ minimum: 0 }) },
      }),
      { failures: [403, 429], description: 'Aggregate counts only; no personal rows.' },
    ),
    'GET /api/admin/release-status': operation(
      'Release status dashboard: runtime facts with explicit unknowns (admin and above)',
      object({
        version: text(),
        registration: object({
          enabled: bool,
          state: text({ enum: ['open', 'closed'] }),
          source: text({ enum: ['runtime'] }),
        }),
        features: object({
          recruiterPortalEnabled: bool,
          referralsEnabled: bool,
          source: text({ enum: ['runtime'] }),
        }),
        providers: object({
          activation: text({ enum: ['none', 'partial'] }),
          permittedLaunchSources: integer({ minimum: 0 }),
          launchSourceCandidates: integer({ minimum: 0 }),
          gate: text({ enum: ['B-06'] }),
          source: text({ enum: ['runtime'] }),
          note: text(),
        }),
        legal: object({
          gate: text({ enum: ['B-03'] }),
          state: text({ enum: ['paused-by-owner'] }),
          source: text({ enum: ['repository-docs'] }),
          note: text(),
        }),
        checklist: object({
          counts: { type: 'object', nullable: true },
          state: text({ enum: ['unknown-at-runtime'] }),
          note: text(),
        }),
        rollback: object({
          documentedProcedure: bool,
          procedureDoc: text(),
          provenOnHost: text({ enum: ['unknown'] }),
          note: text(),
        }),
        unknowns: array(text()),
      }),
      {
        failures: [403, 429],
        description:
          'Version and flags from the running process; checklist counts are null (unknown at runtime) and rollback host proof is unknown — never fabricated.',
      },
    ),
    'GET /api/admin/system-health': operation(
      'Queue/notification health and read-only feature-flag registry (admin and above)',
      object({
        state: text({ enum: ['ok', 'attention', 'partial-unknown'] }),
        queue: object({
          outboxUnpublished: nullable(integer({ minimum: 0 })),
          oldestUnpublishedOutboxAgeSeconds: nullable(integer({ minimum: 0 })),
          executionsByStatus: {
            type: 'object',
            additionalProperties: integer({ minimum: 0 }),
            nullable: true,
          },
          searchRunsByStatus: {
            type: 'object',
            additionalProperties: integer({ minimum: 0 }),
            nullable: true,
          },
          externalQueueDepth: { type: 'integer', nullable: true },
          workerLiveness: { type: 'integer', nullable: true },
        }),
        notifications: object({
          deliveriesByStatus: {
            type: 'object',
            additionalProperties: integer({ minimum: 0 }),
            nullable: true,
          },
          deliveriesByChannel: {
            type: 'object',
            additionalProperties: integer({ minimum: 0 }),
            nullable: true,
          },
          deadLetters: nullable(integer({ minimum: 0 })),
          alerting: { type: 'integer', nullable: true },
        }),
        featureFlags: array(
          object({
            key: text(),
            enabled: nullable(bool),
            source: text({ enum: ['environment', 'runtime', 'provider-policy'] }),
            mutable: bool,
            note: text(),
          }),
        ),
        unknowns: array(text()),
      }),
      {
        failures: [403, 429],
        description:
          'Aggregate counts only, no personal rows. External queue depth, worker liveness and alerting are null (not measurable here); the flag registry is read-only — no runtime toggling, targeting or change audit.',
      },
    ),
    'GET /api/admin/providers': operation(
      'Read-only admin job-provider registry (admin and above) (16.13)',
      object({
        providers: array(
          object({
            source: text(),
            label: text(),
            kind: text({ enum: ['ats', 'api', 'remote', 'scrape', 'email'] }),
            launchCandidate: bool,
            implemented: bool,
            permittedUse: text({
              enum: ['permitted', 'not-permitted', 'not-launch-candidate'],
            }),
            enabled: bool,
            activationState: text({
              enum: ['enabled', 'blocked-permitted-use', 'not-launch-candidate'],
            }),
            credential: object({
              required: bool,
              names: array(text()),
              configured: nullable(bool),
            }),
            health: text({ enum: ['unknown'] }),
            mutable: bool,
            note: text(),
          }),
        ),
        summary: object({
          total: integer({ minimum: 0 }),
          launchCandidates: integer({ minimum: 0 }),
          permitted: integer({ minimum: 0 }),
          enabled: integer({ minimum: 0 }),
          credentialRequired: integer({ minimum: 0 }),
          credentialConfigured: integer({ minimum: 0 }),
          healthUnknown: integer({ minimum: 0 }),
        }),
        gate: text({ enum: ['B-06'] }),
        unknowns: array(text()),
      }),
      {
        querystring: object({}),
        failures: [400, 403, 429],
        description:
          'Aggregate registry only: permitted-use status, enabled/activation state and credential-configured booleans (names only, never values); provider health is explicit unknown. Read-only — nothing here enables or activates a provider, which needs permitted-use evidence under B-06.',
      },
    ),
    'GET /api/admin/me': operation(
      'Your account role and effective permissions',
      object({
        role: text({ enum: ['candidate', 'moderator', 'admin', 'super_admin'] }),
        permissions: array(text()),
      }),
      { failures: [403] },
    ),
    'POST /api/admin/users/:id/role': operation(
      'Assign an account role (super admin only, audited)',
      object({
        id: uuid,
        role: text({ enum: ['candidate', 'moderator', 'admin', 'super_admin'] }),
      }),
      {
        body: object({ role: text({ enum: ['candidate', 'moderator', 'admin', 'super_admin'] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Privileged roles require a confirmed authenticator on the target account. You cannot change your own role.',
      },
    ),
    'POST /api/admin/users/:id/suspend': operation(
      'Suspend or reinstate an account (admin and above, audited)',
      object({ id: uuid, suspended: bool, sessionsRevoked: integer({ minimum: 0 }) }),
      {
        body: object({ suspended: bool }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Suspension revokes every live session and blocks sign-in. A privileged target needs a super admin; you cannot suspend your own account.',
      },
    ),
    'POST /api/admin/users/:id/reset-credentials': operation(
      'Reset password and authenticator (admin and above, audited)',
      object({
        id: uuid,
        role: text({ enum: ['candidate'] }),
        sessionsRevoked: integer({ minimum: 0 }),
      }),
      {
        body: object({ confirm: bool }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Clears password and authenticator, demotes to candidate and revokes sessions. The person signs back in with an email code. No secret is returned.',
      },
    ),
    'POST /api/moderation/reports': operation(
      'Report a job, profile, message or account for moderation',
      object({ id: uuid, status: text({ enum: ['open'] }), createdAt: timestamp }),
      {
        code: 201,
        body: object(
          {
            subjectType: text({ enum: [...moderationSubjectTypes] }),
            subjectId: text({ minLength: 1, maxLength: 256 }),
            reason: text({ enum: [...moderationReasons] }),
            details: text({ maxLength: 2000 }),
          },
          ['subjectType', 'subjectId', 'reason'],
        ),
        failures: [400, 429],
        description: 'Opens a moderation case in the open state for a moderator to review.',
      },
    ),
    'POST /api/moderation/reports/:id/appeal': operation(
      'Appeal the decision on your own moderation report, once',
      object({ id: uuid, status: text({ enum: ['appealed'] }) }),
      {
        body: object({ reason: text({ minLength: 1, maxLength: 2000 }) }),
        failures: [400, 404, 409, 429],
        description:
          "Only the reporter can appeal, only after a decision, and only once. Another reporter's case is a plain 404.",
      },
    ),
    'GET /api/admin/moderation': operation(
      'Moderation queue, oldest first (moderator and above)',
      object({ items: array(moderationCase) }),
      {
        querystring: object(
          {
            status: text({ enum: [...moderationStatuses] }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
      },
    ),
    'GET /api/admin/moderation/quality': operation(
      'False-positive monitoring summary from recorded outcomes (moderator and above)',
      object({
        total: integer({ minimum: 0 }),
        decided: integer({ minimum: 0 }),
        dismissalRate: nullable({ type: 'number', minimum: 0, maximum: 1 }),
        appealed: integer({ minimum: 0 }),
        overturnRate: nullable({ type: 'number', minimum: 0, maximum: 1 }),
        needsAttention: bool,
        minimumSample: integer({ minimum: 1 }),
      }),
      {
        failures: [403, 429],
        description:
          'Rates are null when their denominator is zero (unknown, never estimated). needsAttention fires only on a minimum sample: dismissal above 40% or appeal overturn above 25%.',
      },
    ),
    'POST /api/admin/moderation/:id/decision': operation(
      'Move a moderation case through review (moderator and above)',
      object({
        id: uuid,
        status: text({ enum: [...moderationStatuses] }),
        subjectHidden: nullable(bool),
      }),
      {
        body: object(
          {
            action: text({ enum: ['start_review', 'action', 'dismiss', 'reopen'] }),
            note: text({ maxLength: 2000 }),
          },
          ['action'],
        ),
        failures: [400, 404, 409, 429],
        description:
          'Legal moves: open to in_review, in_review to actioned or dismissed, appealed back to in_review. Actioning hides the subject from candidate surfaces; dismissal restores it. Every decision writes an audit entry in the same transaction.',
      },
    ),
    'GET /api/admin/audit': operation(
      'Append-only audit log, newest first (admin and above)',
      object({ items: array(auditEntry) }),
      {
        querystring: object(
          {
            action: text({ pattern: '^[a-z][a-z0-9_.-]{0,127}$' }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
      },
    ),
    'POST /api/account/privacy-requests': operation(
      'Open a privacy (data-subject) request for your own account',
      object({
        id: uuid,
        type: text({ enum: [...privacyRequestTypes] }),
        status: text({ enum: ['received'] }),
        dueAt: timestamp,
        createdAt: timestamp,
        overdue: bool,
      }),
      {
        code: 201,
        body: object(
          {
            type: text({ enum: [...privacyRequestTypes] }),
            details: text({ maxLength: 2000 }),
          },
          ['type'],
        ),
        failures: [400, 409, 429],
        description:
          'Access, erasure or rectification. Due 30 days after receipt; one open request per kind.',
      },
    ),
    'GET /api/account/privacy-requests': operation(
      'Your own privacy requests, newest first',
      object({ items: array(privacyRequest) }),
      { failures: [429] },
    ),
    'GET /api/admin/privacy-requests': operation(
      'Privacy request queue, soonest due first (admin and above)',
      object({ items: array(adminPrivacyRequest) }),
      {
        querystring: object(
          {
            status: text({ enum: [...privacyRequestStatuses] }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
      },
    ),
    'POST /api/account/privacy-requests/:id/withdraw': operation(
      'Withdraw your own open privacy request',
      privacyRequest,
      { failures: [404, 429] },
    ),
    'GET /api/account/privacy-export': operation(
      'Download your data export immediately (self-service)',
      { type: 'string', format: 'binary' },
      {
        failures: [429],
        description:
          'Instant self-service JSON bundle of account, profile, saved leads, searches, resume metadata, saved builder documents, preferences, privacy requests and reports; no completed access request is required. Never includes passwords, authenticator secrets, token digests, photo bytes or resume file contents.',
      },
    ),
    'POST /api/admin/privacy-requests/:id/decision': operation(
      'Start, complete or reject a privacy request (admin and above, audited)',
      adminPrivacyRequest,
      {
        body: object(
          {
            action: text({ enum: ['start', 'complete', 'reject'] }),
            note: text({ maxLength: 2000 }),
            confirmErasure: bool,
            profilePatch: object(
              {
                fullName: text({ minLength: 1, maxLength: 120 }),
                phone: text({ maxLength: 40 }),
                location: text({ minLength: 1, maxLength: 120 }),
              },
              [],
            ),
          },
          ['action'],
        ),
        failures: [400, 403, 404, 409, 429, 503],
        description:
          'Completing rectification applies the bounded profile correction. Completing erasure requires confirmErasure, a different administrator than the account owner, stored resume object removal, then deletes the account and its rows; audit proof survives.',
      },
    ),
    'POST /api/recruiter/employers': operation(
      'Create an unverified employer and become its owner (recruiter portal, flagged off by default)',
      object({ id: uuid, verificationStatus: text({ enum: ['unverified'] }) }),
      {
        code: 201,
        body: object({
          name: text({ minLength: 1, maxLength: 200 }),
          domain: text({ minLength: 3, maxLength: 253 }),
        }),
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database write. A new employer is always unverified and cannot publish until identity verification completes.',
      },
    ),
    'POST /api/recruiter/employers/:id/postings': operation(
      'Create a draft posting for an employer you can write postings for (recruiter portal, flagged off by default)',
      object({ id: uuid, status: text({ enum: ['draft'] }) }),
      {
        code: 201,
        body: object(
          {
            title: text({ minLength: 1, maxLength: 200 }),
            description: text({ maxLength: 20000 }),
          },
          ['title'],
        ),
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, or when you are not an employer member with postings:write permission. New postings always start as draft.',
      },
    ),
    'POST /api/recruiter/postings/:id/action': operation(
      'Move a posting through its lifecycle (recruiter portal, flagged off by default)',
      object({ id: uuid, status: text({ enum: [...postingStatuses] }) }),
      {
        body: object({ action: text({ enum: [...postingActions] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Submit, approve, reject, pause, resume, expire or edit. Illegal moves are 409. Publishing additionally needs a verified employer and a second approver who did not submit the posting.',
      },
    ),
    'PUT /api/account/recruiter-consent': operation(
      'Set your own candidate discoverability consent (recruiter portal, flagged off by default)',
      object({ discoverable: bool }),
      {
        body: object({ discoverable: bool }),
        failures: [400, 403, 429],
        description:
          'Candidate-owned consent only; a recruiter can never write it. Setting discoverable false records withdrawal immediately.',
      },
    ),
    'GET /api/recruiter/candidates': operation(
      'List consenting candidates (recruiter portal, flagged off by default)',
      object({
        items: array(object({ candidateId: uuid }), { maxItems: 50 }),
      }),
      {
        failures: [403, 429],
        description:
          'Only candidates with active, non-withdrawn consent. No photo and no contact details are ever returned here.',
      },
    ),
    'POST /api/referrals/requests': operation(
      'Request a referral from a verified, available referrer (referrals, flagged off by default)',
      object({ id: uuid, status: text({ enum: ['pending'] }) }),
      {
        code: 201,
        body: object(
          {
            referrerId: uuid,
            message: text({ maxLength: 2000 }),
          },
          ['referrerId'],
        ),
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the referrals flag is off, when the referrer is unavailable, or for paid-referral wording. Self-requests are 400 and daily volume is rate-limited.',
      },
    ),
    'POST /api/referrals/requests/:id/decision': operation(
      'Decide or close a referral request you are part of (referrals, flagged off by default)',
      object({ id: uuid, status: text({ enum: [...referralRequestStatuses] }) }),
      {
        body: object({
          action: text({ enum: ['accept', 'decline', 'introduce', 'withdraw', 'revoke'] }),
        }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Only the referrer can accept or decline; a request you are not part of is a plain 404. Introduction needs consent from both sides, illegal moves are 409, and revocation erases the shared message and consent flags.',
      },
    ),
    'POST /api/resume-builder/render': operation(
      'Render a structured resume document with a template (deterministic, stateless)',
      { type: 'object', additionalProperties: true },
      { body: { type: 'object', additionalProperties: true }, failures: [400, 429] },
    ),
    'POST /api/resume-builder/analyze': operation(
      'ATS formatting analysis and optional job keyword comparison',
      { type: 'object', additionalProperties: true },
      { body: { type: 'object', additionalProperties: true }, failures: [400, 429] },
    ),
    'POST /api/resume-builder/variant': operation(
      'Job-specific variant reordering existing facts only, with diff',
      { type: 'object', additionalProperties: true },
      { body: { type: 'object', additionalProperties: true }, failures: [400, 429] },
    ),
    'POST /api/resume-builder/cover-letter': operation(
      'Deterministic cover letter from candidate facts only',
      { type: 'object', additionalProperties: true },
      { body: { type: 'object', additionalProperties: true }, failures: [400, 429] },
    ),
    'POST /api/resume-builder/variant/export.pdf': operation(
      'Export the job-specific variant directly as PDF (existing facts reordered only)',
      { type: 'string', format: 'binary' },
      { body: { type: 'object', additionalProperties: true }, failures: [400, 429] },
    ),
    'POST /api/resume-builder/export.pdf': operation(
      'Export the structured resume document as PDF',
      { type: 'string', format: 'binary' },
      { body: { type: 'object', additionalProperties: true }, failures: [400, 429] },
    ),
    'GET /api/resume-builder/documents': operation(
      'Your saved resume builder versions, newest first',
      { type: 'object', additionalProperties: true },
      { failures: [429] },
    ),
    'POST /api/resume-builder/documents': operation(
      'Save a new immutable resume builder version',
      { type: 'object', additionalProperties: true },
      {
        code: 201,
        body: { type: 'object', additionalProperties: true },
        failures: [400, 409, 429],
        description:
          'Pass an existing groupId to append the next version in that group; omit it to start a new group at version 1. At most 100 saved versions per account.',
      },
    ),
    'GET /api/resume-builder/documents/:id': operation(
      'One of your saved resume builder versions',
      { type: 'object', additionalProperties: true },
      { failures: [404, 429] },
    ),
    'DELETE /api/resume-builder/documents/:id': operation(
      'Delete one of your saved resume builder versions',
      { type: 'null' },
      { code: 204, failures: [404, 429] },
    ),
    'GET /api/insights': operation(
      'Workspace career insights and skill gaps from your saved leads',
      { type: 'object', additionalProperties: true },
      {
        failures: [429],
        description:
          'Aggregates only the caller saved leads: application funnel, disclosed-salary summary in its own currency, and missing-skill counts from stored match evidence. Not a market benchmark; undisclosed salaries are never estimated.',
      },
    ),
  };
}

/**
 * Registers Swagger and the docs UI. `transform` adds the session, CSRF and Origin details common
 * to every route and throws if a route has no contract. The UI injects the CSRF token and refuses
 * cross-origin requests, so Try It Out cannot be pointed at another host.
 */
export async function registerOpenApi(
  app: FastifyInstance,
  version: string,
  options: {
    testUsers?: boolean;
    harnessPasswordLogin?: boolean;
    emailOtpEnabled?: boolean;
    registrationEnabled?: boolean;
    registrationPolicy?: {
      termsVersion: string;
      termsUrl: string;
      privacyVersion: string;
      privacyUrl: string;
      marketingVersion: string;
    };
    resumes: boolean;
    cancellation: boolean;
  },
) {
  const documentation = contracts(options);
  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'CareerScope API',
        version,
        description:
          'Private owner workspace. Sign in through the application on this origin first. Try It Out performs real operations; use synthetic data for verification. CSRF is fetched from the current session for each mutation. Login, logout and password changes can replace or revoke this session.',
      },
      servers: [{ url: '/' }],
      components: {
        securitySchemes: {
          session: {
            type: 'apiKey',
            in: 'cookie',
            name: sessionCookie,
            description: 'Existing HttpOnly browser session; do not paste a token.',
          },
          refresh: {
            type: 'apiKey',
            in: 'cookie',
            name: 'careerscope_v2_refresh',
            description: 'HttpOnly rotating refresh cookie; do not paste a token.',
          },
          csrf: {
            type: 'apiKey',
            in: 'header',
            name: 'x-csrf-token',
            description: 'Fetched automatically by Try It Out from /api/session.',
          },
        },
      },
    },
    transform: ({ url, route }): { url: string; schema: FastifySchema } => {
      if (url === '/api/docs' || url.startsWith('/api/docs/'))
        return { url, schema: { hide: true } };
      const method = String(route.method).toUpperCase();
      const metadata = documentation[`${method === 'HEAD' ? 'GET' : method} ${url}`];
      if (!metadata) throw new Error(`Missing API documentation: ${method} ${url}`);
      // Routes that work without a session. `/api/logout` is listed because the
      // onRequest hook lets a POST without a session through, so 401 cannot occur
      // on it and the document must not publish one.
      //
      // It is still a mutation, so 403 and 413 are added below: a caller that
      // does hold a live session must still pass CSRF, which keeps forced logout
      // blocked.
      const anonymous = [
        '/api/health',
        '/api/session',
        '/api/login',
        '/api/otp/request',
        '/api/otp/verify',
        '/api/logout',
        '/api/session/logout',
        '/api/session/refresh',
        '/api/recovery/request',
        '/api/recovery/verify',
      ].includes(url);
      const refreshEndpoint = url === '/api/session/refresh';
      const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
      const response = { ...metadata.response };
      if (!anonymous)
        response[401] = {
          ...error,
          description: errors[401],
          content: { 'application/json': { schema: error } },
        };
      if (mutation) {
        response[403] = {
          ...error,
          description: errors[403],
          content: { 'application/json': { schema: error } },
        };
        response[413] = {
          ...error,
          description: errors[413],
          content: { 'application/json': { schema: error } },
        };
      }
      return {
        url,
        schema: {
          ...metadata,
          response,
          operationId: `${method.toLowerCase()}_${url.replace(/[^a-zA-Z0-9]+/g, '_')}`,
          tags: [url.split('/')[2]!],
          security: refreshEndpoint
            ? [{ refresh: [] }]
            : anonymous
              ? []
              : [mutation ? { session: [], csrf: [] } : { session: [] }],
          ...(url.includes('/:id') ? { params: object({ id: uuid }) } : {}),
          description:
            `${metadata.description ?? ''}${mutation ? ' Every write requires an exact Origin match; the browser supplies Origin automatically.' : ''}`.trim(),
        },
      };
    },
    transformObject: (document) => {
      if (!('openapiObject' in document)) throw new Error('Expected OpenAPI document');
      const { openapiObject } = document;
      const cancel = openapiObject.paths?.['/api/resumes/{id}/cancel']?.post?.requestBody;
      if (cancel && !('$ref' in cancel)) cancel.required = false;
      return openapiObject;
    },
  });
  await app.register(async (docs) => {
    docs.addHook('onSend', async (_request, reply, payload) => {
      reply.header('Cache-Control', 'no-store');
      return payload;
    });
    await docs.register(swaggerUi, {
      routePrefix: '/api/docs',
      validatorUrl: false,
      transformStaticCSP: () =>
        `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'; connect-src 'self'; img-src 'self' data:; font-src 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' ${docs.swaggerCSP.style.join(' ')}; style-src-attr 'unsafe-inline'`,
      uiConfig: {
        layout: 'BaseLayout',
        docExpansion: 'none',
        persistAuthorization: false,
        ...{ queryConfigEnabled: false },
        validatorUrl: null,
        withCredentials: true,
        showMutatedRequest: false,
        requestInterceptor: async function (request: Record<string, unknown>) {
          if (typeof request.url !== 'string') throw new Error('Invalid request URL');
          const target = new URL(request.url, window.location.origin);
          if (target.origin !== window.location.origin || !target.pathname.startsWith('/api/'))
            throw new Error('Only same-origin API requests are allowed');
          request.credentials = 'same-origin';
          if (
            !['GET', 'HEAD', 'OPTIONS'].includes(String(request.method ?? 'GET').toUpperCase()) &&
            !['/api/login', '/api/otp/request', '/api/otp/verify', '/api/session/refresh'].includes(
              target.pathname,
            )
          ) {
            const response = await fetch('/api/session', {
              credentials: 'same-origin',
              cache: 'no-store',
              redirect: 'error',
            });
            if (!response.ok) throw new Error('Session unavailable; sign in again');
            const session = await response.json();
            if (session.authenticated !== true || typeof session.csrf !== 'string' || !session.csrf)
              throw new Error('Sign in again before trying this operation');
            request.headers = {
              ...(request.headers as Record<string, string>),
              'x-csrf-token': session.csrf,
            };
          }
          return request;
        },
      },
    });
  });
}

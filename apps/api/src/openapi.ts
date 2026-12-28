/**
 * OpenAPI 3.0 document and Swagger UI for the API, served at `/api/docs`. Registered from `app.ts`.
 * Every route needs an entry in `contracts()`; a missing one fails startup, which keeps the docs complete.
 */

import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance, FastifySchema } from 'fastify';
import {
  accountRoles,
  candidateClaimDecisions,
  candidateClaimStatementMaxLength,
  candidateClaimStatuses,
  consentIds,
  contentEntryStatuses,
  employerTeamRoles,
  teamInvitationStatuses,
  employerVerificationStatuses,
  invitationStatuses,
  leadStatusSchema,
  maximumResumeBytes,
  moderationReasons,
  moderationStatuses,
  moderationSubjectTypes,
  pipelineStages,
  postingActions,
  postingStatuses,
  privacyRequestStatuses,
  privacyRequestTypes,
  referralOutcomes,
  referrerVerificationStatuses,
  referralRequestStatuses,
  recruiterScheduleFormats,
  recruiterScheduleStatuses,
  savedSearchSchedules,
  skillStudyPlanStatuses,
  networkContactRelationships,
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
/** Content management guide section (16.11): plain text only, never HTML. */
const contentSection = object(
  {
    heading: text({ maxLength: 160 }),
    paragraphs: array(text({ maxLength: 4000 }), { minItems: 1, maxItems: 20 }),
    bullets: array(text({ maxLength: 500 }), { maxItems: 20 }),
  },
  ['heading', 'paragraphs'],
);
const contentEntry = object({
  id: uuid,
  slug: text({ maxLength: 80 }),
  status: text({ enum: [...contentEntryStatuses] }),
  title: text({ maxLength: 160 }),
  summary: text({ maxLength: 400 }),
  metaTitle: text({ maxLength: 70 }),
  metaDescription: text({ maxLength: 200 }),
  sections: array(contentSection, { minItems: 1, maxItems: 20 }),
  publishedVersion: integer({ minimum: 0 }),
  publishedAt: nullable(timestamp),
  scheduledPublishAt: nullable(timestamp),
  createdAt: timestamp,
  updatedAt: timestamp,
  problems: array(text()),
  nextStatuses: array(text({ enum: [...contentEntryStatuses] })),
  hasPublishedSnapshot: bool,
});
const contentEntryInput = object({
  slug: text({ maxLength: 80 }),
  title: text({ maxLength: 160 }),
  summary: text({ maxLength: 400 }),
  metaTitle: text({ maxLength: 70 }),
  metaDescription: text({ maxLength: 200 }),
  sections: array(contentSection, { minItems: 1, maxItems: 20 }),
});
const contentEntryPatch = object(
  {
    title: text({ maxLength: 160 }),
    summary: text({ maxLength: 400 }),
    metaTitle: text({ maxLength: 70 }),
    metaDescription: text({ maxLength: 200 }),
    sections: array(contentSection, { minItems: 1, maxItems: 20 }),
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
/** Stage 15.11 candidate-owned skill study plan entry; no generated content. */
const skillStudyPlanStatus = text({ enum: [...skillStudyPlanStatuses] });
const skillStudyPlan = object({
  id: uuid,
  skill: text({ maxLength: 80 }),
  status: skillStudyPlanStatus,
  targetDate: nullable(text({ format: 'date' })),
  note: nullable(text({ maxLength: 1000 })),
  createdAt: timestamp,
  updatedAt: timestamp,
});
const skillStudyPlanInput = object(
  {
    skill: text({ maxLength: 80 }),
    status: skillStudyPlanStatus,
    targetDate: nullable(text({ format: 'date' })),
    note: nullable(text({ maxLength: 1000 })),
  },
  ['skill'],
);
const skillStudyPlanPatch = object(
  {
    skill: text({ maxLength: 80 }),
    status: skillStudyPlanStatus,
    targetDate: nullable(text({ format: 'date' })),
    note: nullable(text({ maxLength: 1000 })),
  },
  [],
);
/** Batch 129 candidate-owned networking contact; candidate-entered only. */
const networkContactRelationship = text({ enum: [...networkContactRelationships] });
const networkContactFields = {
  name: text({ maxLength: 160 }),
  company: nullable(text({ maxLength: 200 })),
  role: nullable(text({ maxLength: 160 })),
  relationship: networkContactRelationship,
  email: nullable(text({ format: 'email', maxLength: 254 })),
  profileUrl: nullable(text({ format: 'uri', maxLength: 2048 })),
  lastContactedOn: nullable(text({ format: 'date' })),
  nextFollowUpOn: nullable(text({ format: 'date' })),
  note: nullable(text({ maxLength: 2000 })),
};
const networkContact = object({
  id: uuid,
  ...networkContactFields,
  createdAt: timestamp,
  updatedAt: timestamp,
});
const networkContactInput = object(networkContactFields, ['name']);
const networkContactPatch = object(networkContactFields, []);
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
/** Stage 16 fraud investigation (16.08): internal case tooling tied to a moderation case. */
const fraudInvestigation = object({
  id: uuid,
  moderationCaseId: uuid,
  status: text({ enum: ['open', 'in_progress', 'decided', 'closed'] }),
  summary: text({ maxLength: 1000 }),
  openedBy: nullable(uuid),
  outcome: nullable(text({ enum: ['confirmed_fraud', 'not_fraud', 'inconclusive', 'referred'] })),
  decisionNote: nullable(text({ maxLength: 2000 })),
  decidedBy: nullable(uuid),
  decidedAt: nullable(timestamp),
  closedAt: nullable(timestamp),
  createdAt: timestamp,
  updatedAt: timestamp,
  evidence: array(
    object({
      id: uuid,
      note: text({ maxLength: 2000 }),
      authorId: nullable(uuid),
      createdAt: timestamp,
    }),
  ),
});
/** Stage 12 candidate-approved status proposal (12.16): classification only, never the pasted text. */
const leadStatusProposal = object({
  id: uuid,
  leadId: uuid,
  proposedStatus: text({ enum: ['applied', 'interviewing', 'offer', 'rejected'] }),
  confidence: text({ enum: ['high', 'medium', 'low'] }),
  signals: array(text({ maxLength: 64 })),
  snippetHash: text({ pattern: '^[0-9a-f]{64}$' }),
  snippetLength: integer({ minimum: 10, maximum: 8000 }),
  baseStatus: status,
  baseRevision: integer({ minimum: 1 }),
  state: text({ enum: ['pending', 'approved', 'rejected', 'superseded'] }),
  createdAt: timestamp,
  decidedAt: nullable(timestamp),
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
const withdrawal = object({
  reason: text({
    enum: [
      'accepted_other_offer',
      'role_not_fit',
      'compensation',
      'location_or_remote',
      'process_too_slow',
      'no_longer_interested',
      'other',
    ],
    description: 'Candidate-reported reason category for withdrawing (9.07).',
  }),
  note: text({ maxLength: 500 }),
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
    source: text({ enum: [...sources, 'manual'] }),
    sourceUrl: text({ format: 'uri' }),
    applyUrl: text({ format: 'uri' }),
    sourceLinks: array(
      object({ source: text({ enum: [...sources, 'manual'] }), url: text({ format: 'uri' }) }),
    ),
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
  withdrawal: nullable(withdrawal),
  employerAcknowledgement: nullable(employerAcknowledgement),
  customStageId: nullable(uuid),
  customStageName: nullable(text({ maxLength: 40 })),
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
    enum: ['security', 'application', 'interview', 'job_match', 'recruiter', 'digest', 'marketing'],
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
    recruiter: notificationKindPreferences,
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
        recruiter: notificationKindPreferencesPatch,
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
/** Consent registry (12.17): stored consent states plus their revocation endpoints. */
const consentRevokeAction = object({
  method: text({ enum: ['POST', 'PUT'] }),
  path: text({ maxLength: 128 }),
  body: { type: 'object', additionalProperties: true },
  available: bool,
});
const consentRegistryEntry = object({
  id: text({ enum: [...consentIds] }),
  state: text({ enum: ['granted', 'not_granted', 'not_recorded', 'not_available'] }),
  recordedAt: nullable(timestamp),
  version: nullable(text({ maxLength: 128 })),
  channels: nullable(
    object({
      interview: notificationKindPreferences,
      jobMatch: notificationKindPreferences,
      application: notificationKindPreferences,
      recruiter: notificationKindPreferences,
    }),
  ),
  revoke: nullable(consentRevokeAction),
});
const consentRegistry = object({
  consents: array(consentRegistryEntry, { minItems: 5, maxItems: 5 }),
  deletion: consentRevokeAction,
});
/** Application email classification (12.14/12.15): pasted text only, never stored. */
const emailClassification = object({
  category: text({
    enum: [
      'application_received',
      'assessment',
      'interview_invitation',
      'offer',
      'rejection',
      'recruiter_outreach',
      'job_alert',
      'other',
    ],
  }),
  confidence: text({ enum: ['high', 'medium', 'low'] }),
  signals: array(text({ maxLength: 64 })),
  scores: object({
    application_received: integer({ minimum: 0 }),
    assessment: integer({ minimum: 0 }),
    interview_invitation: integer({ minimum: 0 }),
    offer: integer({ minimum: 0 }),
    rejection: integer({ minimum: 0 }),
    recruiter_outreach: integer({ minimum: 0 }),
    job_alert: integer({ minimum: 0 }),
  }),
  detectedEvents: array(
    object({
      type: text({ enum: ['interview', 'offer', 'rejection', 'assessment', 'deadline'] }),
      confidence: text({ enum: ['high', 'medium', 'low'] }),
      signals: array(text({ maxLength: 64 })),
    }),
  ),
  dates: array(text({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
  times: array(text({ maxLength: 16 })),
  linkHosts: array(text({ maxLength: 253 })),
  actionRequired: bool,
  deadlineMentioned: bool,
  suggestedLeadStatus: nullable(text({ enum: ['applied', 'interviewing', 'offer', 'rejected'] })),
  requiresCandidateConfirmation: bool,
  needsReview: bool,
  textStored: { type: 'boolean', enum: [false] },
});
/** Bullet rewrite suggestion (10.07) with AI quota/cost status (10.14); no secrets. */
const bulletRewrite = object({
  suggestion: nullable(text({ maxLength: 600 })),
  source: text({ enum: ['ai', 'deterministic'] }),
  fallbackReason: nullable(
    text({
      enum: [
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
      ],
    }),
  ),
  changes: array(text({ maxLength: 64 })),
  requiresCandidateConfirmation: { type: 'boolean', enum: [true] },
  textStored: { type: 'boolean', enum: [false] },
  ai: object({
    enabled: bool,
    state: text({ enum: ['enabled', 'disabled', 'invalid-config'] }),
    requestCostMicroUsd: integer({ minimum: 0 }),
    quota: object({
      hardCapMicroUsd: integer({ minimum: 0 }),
      configuredCapMicroUsd: nullable(integer({ minimum: 0 })),
      spentMicroUsd: nullable(integer({ minimum: 0 })),
      remainingMicroUsd: nullable(integer({ minimum: 0 })),
      scope: text({ enum: ['in-process'] }),
      zeroDataRetentionRequired: { type: 'boolean', enum: [true] },
      userDaily: object({
        capMicroUsd: integer({ minimum: 0 }),
        spentMicroUsd: integer({ minimum: 0 }),
        remainingMicroUsd: integer({ minimum: 0 }),
        scope: text({ enum: ['per-user-daily'] }),
      }),
    }),
  }),
});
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
          'Codes are single-use and short-lived. The authenticated identity is resolved from the verified server-side account record. A privileged account also needs a current authenticator code (`totpCode`) on either intent when the address already has an account; every rejected attempt returns the same 401.',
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
          'Requires the authenticated owner session and CSRF token. Recovery sign-in is unavailable until a new address is confirmed. Idempotent: a repeat answers the same and sends no further notice.',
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
            totpCode: text({ pattern: '^\\d{6}$' }),
          },
          ['email', 'code'],
        ),
        failures: [400, 401, 429, 503],
        description:
          'Anonymous. Accepts a code only from the confirmed recovery address, after its cooldown, and only while that address is not a sign-in address. A privileged account also needs a current authenticator code (`totpCode`). Every rejected attempt returns the same 401.',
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
      'Revoke one live session owned by the authenticated account',
      { type: 'null' },
      {
        code: 204,
        failures: [400, 404, 429],
        description:
          '404 when the id is unknown, belongs to another account, or is already revoked or expired; the cases are indistinguishable.',
      },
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
    'GET /api/account/consents': operation(
      'Read your consent registry: stored consent states and how to revoke each',
      consentRegistry,
      {
        failures: [401, 429],
        description:
          'Owner-scoped. Aggregates the latest marketing-consent event, recruiter discoverability consent, the scheduled-discovery opt-in and saved notification channel switches, each with the existing endpoint that revokes it. A missing record is not_recorded, never inferred from defaults; mailbox integration is not_available because no such consent exists. Recruiter revocation is unavailable while the recruiter portal flag is off. Deletion names the existing erasure-request route.',
      },
    ),
    'GET /api/account/consents/receipt': operation(
      'Download a dated consent evidence receipt',
      object({
        schemaVersion: { type: 'integer', enum: [1] },
        generatedAt: timestamp,
        consents: array(consentRegistryEntry, { minItems: 5, maxItems: 5 }),
        deletion: consentRevokeAction,
        note: text({ maxLength: 512 }),
      }),
      {
        failures: [401, 429],
        description:
          'Owner-scoped JSON attachment with the same stored consent states, recorded times and revocation paths as the registry read, generated at download time. No other account data.',
      },
    ),
    'POST /api/account/email-classification': operation(
      'Classify application email text you paste and detect interview, offer or rejection events',
      emailClassification,
      {
        body: object({ text: text({ minLength: 10, maxLength: 8000 }) }),
        failures: [400, 401, 429],
        description:
          'Owner-scoped. Deterministic phrase classification of text the candidate pastes: category, confidence, matched signal ids, detected interview/offer/rejection/assessment/deadline events, explicit dates and times, and link host names only. No mailbox is read, the pasted text is never stored or logged, and a suggested lead status changes nothing until the candidate approves it on the lead. Unclear or tied wording is category other with needsReview true.',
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
    'GET /api/preparation/mock-interview': operation(
      'Deterministic mock interview practice session (11.10)',
      object({
        method: text({ enum: ['rules-v1'] }),
        source: text({ enum: ['saved-posting', 'generic-catalogue'] }),
        leadId: nullable(text()),
        title: nullable(text()),
        company: nullable(text()),
        questions: array(
          object({
            id: text(),
            kind: text(),
            question: text(),
            guidance: array(text()),
            suggestedMinutes: integer({ minimum: 0 }),
          }),
        ),
        totalSuggestedMinutes: integer({ minimum: 0 }),
        limitations: array(text()),
      }),
      {
        querystring: object({ leadId: uuid }, []),
        failures: [400, 404, 429],
        description:
          'Ordered practice session from the caller’s own saved posting (foreign lead is 404) or the generic catalogue. No model call; not the employer’s actual questions.',
      },
    ),
    'POST /api/preparation/mock-interview/review': operation(
      'Rules-based practice-coverage review of mock interview answers (11.10)',
      object({
        method: text({ enum: ['rules-v1'] }),
        source: text({ enum: ['saved-posting', 'generic-catalogue'] }),
        leadId: nullable(text()),
        answeredQuestions: integer({ minimum: 0 }),
        totalQuestions: integer({ minimum: 0 }),
        practiceCoverage: object({
          covered: integer({ minimum: 0 }),
          total: integer({ minimum: 0 }),
          percent: integer({ minimum: 0, maximum: 100 }),
        }),
        perQuestion: array(
          object({
            questionId: text(),
            wordCount: integer({ minimum: 0 }),
            covered: array(object({ id: text(), label: text() })),
            missing: array(object({ id: text(), label: text(), hint: text() })),
          }),
        ),
        limitations: array(text()),
      }),
      {
        body: object(
          {
            leadId: uuid,
            answers: array(object({ questionId: text(), answer: text() })),
          },
          ['answers'],
        ),
        failures: [400, 404, 429],
        description:
          'Structure/example/result coverage of written answers only; practice coverage is not an employer prediction. Answers are not stored.',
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
        skillCorrections: array(
          object({
            skill: text({ maxLength: 120 }),
            decision: text({ enum: ['excluded', 'renamed'] }),
            replacement: nullable(text({ maxLength: 120 })),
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
      { code: 204, failures: [400, 404, 409, 429, 503], description: resumeDescription },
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
    'PUT /api/resumes/:id/skill-corrections': operation(
      'Replace the owner’s per-skill corrections for a parsed resume',
      object({
        id: uuid,
        skillCorrections: array(
          object({
            skill: text({ maxLength: 120 }),
            decision: text({ enum: ['excluded', 'renamed'] }),
            replacement: nullable(text({ maxLength: 120 })),
          }),
        ),
      }),
      {
        body: object({
          skillCorrections: array(
            object({
              skill: text({ maxLength: 120 }),
              decision: text({ enum: ['excluded', 'renamed'] }),
              replacement: nullable(text({ maxLength: 120 })),
            }),
          ),
        }),
        failures: [400, 404, 409, 413, 429, 503],
        description:
          'Exclude or rename individual skills the parser found in this resume. The full set is replaced atomically and stored against this parsed result, owner-scoped; the parsed result itself is never rewritten. A corrected skill must be one this resume parsed (409 otherwise), only a renamed skill carries a replacement, and matching reads the corrected view. A resume that is not the owner’s, or has no parsed result, is 404.',
      },
    ),
    'GET /api/application-stages': operation(
      'List your custom application stages (9.05)',
      object({
        items: array(
          object({
            id: uuid,
            name: text({ maxLength: 40 }),
            position: integer({ minimum: 0 }),
            leadCount: integer({ minimum: 0 }),
            createdAt: timestamp,
          }),
        ),
      }),
      {
        failures: [429],
        description:
          'Owner-scoped custom pipeline labels layered over the built-in lead statuses, with assigned lead counts. A custom stage never changes a lead built-in status or application evidence.',
      },
    ),
    'POST /api/application-stages': operation(
      'Create a custom application stage (9.05)',
      object({
        id: uuid,
        name: text({ maxLength: 40 }),
        position: integer({ minimum: 0 }),
        leadCount: integer({ minimum: 0 }),
        createdAt: timestamp,
      }),
      {
        code: 201,
        body: object({ name: text({ maxLength: 80 }) }),
        failures: [400, 409, 429],
        description:
          'Name is trimmed to 1-40 characters, unique per owner case-insensitively, and cannot match a built-in status name (400); duplicate or the 20-stage limit is 409.',
      },
    ),
    'DELETE /api/application-stages/:id': operation(
      'Delete a custom application stage (9.05)',
      object({ id: uuid, removed: { type: 'boolean', enum: [true] } }),
      {
        failures: [400, 404, 429],
        description:
          'Deletes your stage and unassigns its leads; another owner stage is a plain 404. Built-in statuses are untouched.',
      },
    ),
    'PUT /api/leads/:id/custom-stage': operation(
      'Assign or clear a lead custom application stage (9.05)',
      lead,
      {
        body: object({ customStageId: nullable(uuid) }),
        failures: [400, 404, 429],
        description:
          'Assigns your lead to your custom stage, or clears it with null. Another owner lead or stage is a plain 404. The built-in status and application evidence do not change.',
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
    'POST /api/leads/manual': operation(
      'Save a posting the candidate found themselves (manual clipper)',
      lead,
      {
        body: object(
          {
            title: text({ minLength: 1, maxLength: 500 }),
            company: text({ minLength: 1, maxLength: 500 }),
            location: text({ maxLength: 500 }),
            url: text({ format: 'uri', maxLength: 4096 }),
            description: text({ maxLength: 10000 }),
          },
          ['title', 'company', 'url'],
        ),
        failures: [400, 401, 403, 429],
        description:
          'Candidate-entered title, company and HTTPS link only; CareerScope does not scrape or copy the pasted page when saving (the existing link check may later test whether the link responds), invents no match score, and saving the same role/company/link again returns the existing lead.',
      },
    ),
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
      object({
        reason: text({ enum: [...jobFeedbackReasons] }),
        reportedForReview: bool,
      }),
      {
        body: object({ reason: text({ enum: [...jobFeedbackReasons] }) }),
        failures: [400, 401, 403, 404, 429, 503],
        description:
          'Stores only a reason code scoped to the authenticated owner and search result. Repeated updates replace that owner’s prior reason. A suspicious-posting reason also opens one moderation case per reporter and posting for moderator review (reportedForReview true; repeat reports while a case is open are idempotent). Other reasons are personal signals and open no case. The action itself does not hide the posting or change application lifecycle; only a moderator decision can hide a posting.',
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
      'Update candidate-owned notes, tags, stage, candidate-reported application evidence and withdrawal reason using optimistic concurrency',
      lead,
      {
        body: object(
          {
            revision,
            notes: text({ maxLength: 10000 }),
            status,
            applicationEvidence,
            withdrawal: nullable(withdrawal),
            tags: leadTags,
          },
          ['revision', 'notes', 'status'],
        ),
        failures: [400, 404, 409, 429],
        description:
          'Entering withdrawn requires a candidate-reported withdrawal reason (category plus optional note up to 500 characters); it is recorded in CareerScope only and never sent to the employer. Leaving withdrawn clears it, and a reason with any other status is 400.',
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
            withdrawalChanged: bool,
            withdrawal: nullable(withdrawal),
            statusSource: nullable(text({ enum: ['candidate-approved-from-pasted-text'] })),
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
    'POST /api/leads/:id/status-proposals': operation(
      'Propose a status from application text the candidate pastes (12.16)',
      leadStatusProposal,
      {
        code: 201,
        body: object({ text: text({ minLength: 10, maxLength: 8000 }) }),
        failures: [400, 401, 403, 404, 409, 429],
        description:
          'A deterministic phrase classifier proposes applied, interviewing, offer or rejected with a confidence and matched signal ids. Nothing changes until the candidate approves. The pasted text is never stored: only the classification, signals, a SHA-256 of the normalised text and its length are kept. No mailbox is read and nothing is applied anywhere. Unclear or tied text is 409 STATUS_PROPOSAL_UNCLEAR and stores nothing; text matching the current status is 409 STATUS_PROPOSAL_SAME_STATUS. A new proposal supersedes a pending one.',
      },
    ),
    'GET /api/leads/:id/status-proposals': operation(
      'List status proposals for your lead, newest first (12.16)',
      object({ items: array(leadStatusProposal), truncated: bool }),
      {
        failures: [400, 401, 403, 404, 429],
        description:
          'The 20 newest proposals; truncated says when older proposals exist beyond that page. The pending proposal is always the newest, so it is never the one hidden.',
      },
    ),
    'POST /api/leads/:id/status-proposals/:proposalId/decision': operation(
      'Approve or reject a status proposal for your lead (12.16)',
      object({ lead, proposal: leadStatusProposal }),
      {
        body: object({ decision: text({ enum: ['approve', 'reject'] }) }),
        failures: [400, 401, 403, 404, 409, 429],
        description:
          'Approval is the only path that moves the lead, and only while it is still at the revision the proposal was made against (otherwise 409 STATUS_PROPOSAL_STALE). The history row is labelled candidate-approved-from-pasted-text; a lead with no application evidence yet records candidate-reported evidence naming the pasted-text approval. Rejection touches only the proposal. An already-decided proposal is 409 STATUS_PROPOSAL_DECIDED.',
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
      object({
        items: array(inAppNotification, { maxItems: 50 }),
        unreadCount: integer(),
        totalCount: integer(),
        truncated: bool,
      }),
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
      'Compare two owned offers; cross-currency is refused (422) unless the candidate supplies an explicit dated rate (fxRate, fxDate and fxSource together, where 1 unit of the second currency = fxRate units of the first) — no rate is fetched or invented, and supplying one for same-currency offers is refused (400)',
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
        conversion: nullable(
          object({
            fromCurrency: text(),
            toCurrency: text(),
            rate: number(),
            date: text({ format: 'date' }),
            source: text({ maxLength: 80 }),
            suppliedBy: text({ enum: ['candidate'] }),
          }),
        ),
      }),
      {
        querystring: object(
          {
            a: uuid,
            b: uuid,
            fxRate: text({ pattern: '^\\d+(\\.\\d+)?([eE][+-]?\\d+)?$' }),
            fxDate: text({ format: 'date' }),
            fxSource: text({ maxLength: 80 }),
          },
          ['a', 'b'],
        ),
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
    'GET /api/skill-study-plans': operation(
      'List the authenticated candidate’s own skill study plan entries',
      object({ items: array(skillStudyPlan, { maxItems: 50 }) }),
      { failures: [401, 403, 429] },
    ),
    'POST /api/skill-study-plans': operation(
      'Add a skill to the candidate’s own study plan (at most 50, one entry per skill case-insensitive); no learning-path content is generated or stored',
      skillStudyPlan,
      { code: 201, body: skillStudyPlanInput, failures: [400, 401, 403, 409, 429] },
    ),
    'PATCH /api/skill-study-plans/:id': operation(
      'Update an owned study plan entry; explicit null clears target date or note',
      skillStudyPlan,
      { body: skillStudyPlanPatch, failures: [400, 401, 403, 404, 409, 429] },
    ),
    'DELETE /api/skill-study-plans/:id': operation(
      'Delete an owned study plan entry',
      object({}, []),
      { code: 204, failures: [400, 401, 403, 404, 429] },
    ),
    'GET /api/network-contacts': operation(
      'List the authenticated candidate’s own networking contacts, follow-ups first; contacts are candidate-entered only and never shared',
      object({ items: array(networkContact, { maxItems: 200 }) }),
      { failures: [401, 403, 429] },
    ),
    'POST /api/network-contacts': operation(
      'Add a networking contact the candidate already knows (at most 200, one entry per name and company case-insensitive); CareerScope does not discover, scrape, message or verify this person',
      networkContact,
      { code: 201, body: networkContactInput, failures: [400, 401, 403, 409, 429] },
    ),
    'PATCH /api/network-contacts/:id': operation(
      'Update an owned networking contact; explicit null clears an optional field',
      networkContact,
      { body: networkContactPatch, failures: [400, 401, 403, 404, 409, 429] },
    ),
    'DELETE /api/network-contacts/:id': operation(
      'Delete an owned networking contact',
      object({}, []),
      { code: 204, failures: [400, 401, 403, 404, 429] },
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
      'List the latest 50 searches, with the total run count and whether older runs were left out',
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
        totalRuns: integer(),
        truncated: bool,
      }),
      { failures: [429] },
    ),
    'GET /api/searches/:id': operation(
      'Read a search, up to 100 ranked jobs and the latest 100 events, with the total event count',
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
        totalEvents: integer(),
        eventsTruncated: bool,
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
    'GET /api/market/benchmarks': operation(
      "Workspace-only disclosed-salary summary from this owner's own saved jobs and searches (not a market benchmark; per-currency, small groups suppressed, undisclosed excluded)",
      object({
        scope: { type: 'string', enum: ['workspace-only'] },
        minimumSample: integer(),
        valueMethod: {
          type: 'string',
          enum: ['annual-range-midpoint-or-single-bound'],
        },
        groups: array(
          object({
            currency: text(),
            count: integer(),
            suppressed: bool,
            medianAnnual: nullable(number()),
            p25Annual: nullable(number()),
            p75Annual: nullable(number()),
          }),
        ),
        coverage: object({
          totalPostings: integer(),
          disclosedPostings: integer(),
          undisclosedPostings: integer(),
          fraction: nullable(number()),
          sampledRows: integer(),
          totalRows: integer(),
          truncated: bool,
        }),
        note: text(),
      }),
      { failures: [429] },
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
    'GET /api/admin/analytics/export': operation(
      'Download the platform aggregate counts as CSV (admin and above)',
      { content: { 'text/csv': { schema: text() } } },
      {
        failures: [403, 429],
        description: 'Same grouped counts as the JSON analytics route; no personal rows.',
      },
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
    'GET /api/admin/ai-usage': operation(
      'Read-only AI usage/billing registry (admin and above) (16.17)',
      object({
        gateway: object({
          enabled: bool,
          state: text({ enum: ['enabled', 'disabled', 'invalid-config', 'not-wired'] }),
          configIssues: array(text()),
          mutable: bool,
        }),
        provider: nullable(text()),
        model: nullable(text()),
        credential: object({
          name: text({ enum: ['OPENROUTER_API_KEY'] }),
          configured: nullable(bool),
        }),
        limits: object({
          hardCapMicroUsd: integer({ minimum: 0 }),
          configuredCapMicroUsd: nullable(integer({ minimum: 0 })),
          zeroDataRetentionRequired: bool,
          dataCollection: text({ enum: ['deny'] }),
        }),
        ledger: nullable(
          object({
            scope: text({ enum: ['in-process'] }),
            spentMicroUsd: integer({ minimum: 0 }),
            remainingMicroUsd: integer({ minimum: 0 }),
          }),
        ),
        durableLedger: nullable(
          object({
            scope: text({ enum: ['durable'] }),
            entries: integer({ minimum: 0 }),
            totalCostMicroUsd: integer({ minimum: 0 }),
            lastRecordedAt: nullable(timestamp),
          }),
        ),
        settlementReconciliation: nullable(
          object({
            status: text({ enum: ['reconciled', 'counter-ahead', 'ledger-ahead', 'unknown'] }),
            ledgerEntries: integer({ minimum: 0 }),
            ledgerTotalMicroUsd: integer({ minimum: 0 }),
            counterSpentMicroUsd: nullable(integer({ minimum: 0 })),
            counterSettledAttempts: nullable(integer({ minimum: 0 })),
            counterUpdatedAt: nullable(timestamp),
            driftMicroUsd: nullable(integer()),
            alerts: array(
              object({
                code: text(),
                severity: text({ enum: ['critical', 'warning'] }),
                message: text(),
              }),
            ),
          }),
        ),
        billing: object({
          configured: bool,
          charges: text({ enum: ['none'] }),
          note: text(),
        }),
        unknowns: array(text()),
      }),
      {
        querystring: object({}),
        failures: [400, 403, 429],
        description:
          'Gateway posture from configuration only: provider/model identifiers only when configured, credential boolean (never values), recorded US$1 hard cap and zero-data-retention routing, in-process ledger when a gateway runs, durable append-only ledger totals across processes, and ledger-vs-counter settlement reconciliation with drift alerts (report-only; spend is never rewritten). Billing is not configured and no charges are made; nothing here activates a provider.',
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
    'POST /api/admin/moderation/:id/investigations': operation(
      'Open a fraud investigation from a moderation case (moderator and above, 16.08)',
      fraudInvestigation,
      {
        code: 201,
        body: object({ summary: text({ minLength: 1, maxLength: 1000 }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'One active investigation per moderation case (a second is 409). Internal tooling only: opening an investigation never hides a subject or decides the moderation case. Secret-shaped summary text is refused with 400 and never stored. Audited in the same transaction; free text is not copied into audit metadata.',
      },
    ),
    'GET /api/admin/investigations': operation(
      'Fraud investigations with evidence notes, oldest first (moderator and above, 16.08)',
      object({ items: array(fraudInvestigation) }),
      {
        querystring: object(
          {
            status: text({ enum: ['open', 'in_progress', 'decided', 'closed'] }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
        description:
          'Evidence notes are internal work product: never shown to the reporter or the subject.',
      },
    ),
    'POST /api/admin/investigations/:id/evidence': operation(
      'Add a bounded evidence note to an active investigation (moderator and above, 16.08)',
      fraudInvestigation,
      {
        code: 201,
        body: object({ note: text({ minLength: 1, maxLength: 2000 }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Only open or in-progress investigations accept evidence. Secret-shaped text is refused with 400 and never stored. Audited in the same transaction without copying the note.',
      },
    ),
    'POST /api/admin/investigations/:id/transition': operation(
      'Move a fraud investigation through its workflow (moderator and above, 16.08)',
      fraudInvestigation,
      {
        body: object(
          {
            action: text({ enum: ['start', 'decide', 'close', 'reopen'] }),
            outcome: text({
              enum: ['confirmed_fraud', 'not_fraud', 'inconclusive', 'referred'],
            }),
            note: text({ maxLength: 2000 }),
          },
          ['action'],
        ),
        failures: [400, 403, 404, 409, 429],
        description:
          'Legal moves: open to in_progress, open or in_progress to decided, decided to closed, decided or closed back to in_progress on reopen (clearing the recorded outcome). Deciding requires an outcome and at least one evidence note. Every transition is audited in the same transaction.',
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
    'GET /api/account/privacy-requests/:id/receipt': operation(
      'Download a receipt for your own privacy request',
      { type: 'string', format: 'binary' },
      {
        failures: [404, 429],
        description:
          'JSON receipt with the request type, status and timestamps for evidence; no administrator notes or other account data. Backups and third-party copies follow the published retention wording.',
      },
    ),
    'GET /api/account/privacy-export': operation(
      'Download your data export immediately (self-service)',
      { type: 'string', format: 'binary' },
      {
        failures: [429],
        description:
          'Instant self-service JSON bundle of the owner-scoped account data (account, profile, leads and their history, searches, resume metadata and parsed fields, builder documents, preferences, consents, notifications, referrals, privacy requests and reports); no completed access request is required. Sections that filled their cap are named in completeness.possiblyTruncatedSections. Never includes passwords, authenticator secrets, token digests, photo bytes, raw resume file contents, other participants identifiers or internal moderation/audit work product.',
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
          'Completing rectification applies the bounded profile correction. Completing erasure requires confirmErasure, a different administrator than the account owner, stored resume object removal (in-flight uploads are cancelled), then deletes the account, its owner-scoped rows, queued commands and one-time-code challenges in one transaction, re-checking privilege and the upload set under lock; audit proof and nulled moderation/privacy history survive.',
      },
    ),
    'GET /api/recruiter/dashboard': operation(
      'Your employer dashboard summary (recruiter portal, flagged off by default)',
      object({
        employers: array(
          object({
            id: uuid,
            name: text({ maxLength: 200 }),
            domain: text({ maxLength: 253 }),
            verificationStatus: text({ enum: [...employerVerificationStatuses] }),
            teamRole: text({ enum: [...employerTeamRoles] }),
            totalPostings: integer({ minimum: 0 }),
            postingsByStatus: object({
              draft: integer({ minimum: 0 }),
              pendingApproval: integer({ minimum: 0 }),
              published: integer({ minimum: 0 }),
              paused: integer({ minimum: 0 }),
              expired: integer({ minimum: 0 }),
              rejected: integer({ minimum: 0 }),
            }),
          }),
          { maxItems: 100 },
        ),
      }),
      {
        failures: [403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database read. When enabled, returns only employers you are a member of (at most 100), each with verification status, your team role and posting counts by status. No candidate, contact or photo data is returned.',
      },
    ),
    'GET /api/recruiter/analytics': operation(
      'Recruiting analytics for one employer you belong to (recruiter portal, flagged off by default)',
      object({
        employerId: uuid,
        total: integer({ minimum: 0 }),
        byStage: object(
          Object.fromEntries(pipelineStages.map((stage) => [stage, integer({ minimum: 0 })])),
        ),
        hireRate: nullable(number({ minimum: 0, maximum: 1 })),
      }),
      {
        querystring: object({ employerId: uuid }),
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database read. When enabled, only an employer member with candidates:search permission (recruiter and above) may read aggregate pipeline-stage counts for that employer. No candidate identity, contact or photo data is selected or returned, and hireRate is null (unknown) when the pipeline is empty, never 0%.',
      },
    ),
    'GET /api/recruiter/employers/:id/applicants': operation(
      'Review applicants for an employer you belong to (recruiter portal, flagged off by default)',
      object({
        employerId: uuid,
        items: array(
          object({
            id: uuid,
            candidateId: uuid,
            status: text({ enum: [...invitationStatuses] }),
            pipelineStage: text({ enum: [...pipelineStages] }),
            createdAt: timestamp,
            updatedAt: timestamp,
            consentState: text({ enum: ['discoverable', 'withdrawn', 'not_recorded'] }),
            skills: array(text({ maxLength: 80 })),
          }),
          { maxItems: 100 },
        ),
      }),
      {
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database read. When enabled, only an employer member with candidates:search permission (recruiter and above) may list that employer invitations (at most 100, most recently updated first), each with the candidate reference id only, status, pipeline stage and timestamps. Skills from the candidate profile preferences are included only while the candidate recorded consent is discoverable and not withdrawn; consentState is discoverable, withdrawn or not_recorded from that recorded row and is never inferred. Name, photo and contact details are never selected or returned.',
      },
    ),
    'GET /api/recruiter/employers/:id/profile': operation(
      'Company profile of an employer you belong to (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        name: text({ maxLength: 200 }),
        domain: text({ maxLength: 253 }),
        description: text({ maxLength: 2000 }),
        industry: nullable(text({ maxLength: 120 })),
        headquarters: nullable(text({ maxLength: 200 })),
        website: nullable(text({ maxLength: 500 })),
        verificationStatus: text({ enum: [...employerVerificationStatuses] }),
        createdAt: timestamp,
        updatedAt: timestamp,
        teamRole: text({ enum: [...employerTeamRoles] }),
      }),
      {
        failures: [400, 403, 404, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database read. When enabled, any member of the employer (viewer included) may read its company profile; a non-member is 403. The profile is visible to members only — there is no public company page.',
      },
    ),
    'PATCH /api/recruiter/employers/:id/profile': operation(
      'Edit the company profile of your employer (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        name: text({ maxLength: 200 }),
        domain: text({ maxLength: 253 }),
        description: text({ maxLength: 2000 }),
        industry: nullable(text({ maxLength: 120 })),
        headquarters: nullable(text({ maxLength: 200 })),
        website: nullable(text({ maxLength: 500 })),
        verificationStatus: text({ enum: [...employerVerificationStatuses] }),
        createdAt: timestamp,
        updatedAt: timestamp,
        teamRole: text({ enum: [...employerTeamRoles] }),
      }),
      {
        body: object(
          {
            description: nullable(text({ maxLength: 2000 })),
            industry: nullable(text({ maxLength: 120 })),
            headquarters: nullable(text({ maxLength: 200 })),
            website: nullable(text({ maxLength: 500 })),
          },
          [],
        ),
        failures: [400, 403, 404, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. When enabled, an employer member with team:manage permission (admin and above, owner included) may edit description, industry, headquarters and website; at least one field is required, null clears a field, and a website must be an https URL. Each edit records an employer.profile.update audit entry in the same transaction, with edited field names only, never the profile text.',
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
          'Refuses with 403 while the recruiter portal flag is off, before any database write. A new employer is always unverified and cannot publish until identity verification completes. Creation records an employer.create audit entry in the same transaction, with identifiers and state only.',
      },
    ),
    'POST /api/recruiter/employers/:id/verification-request': operation(
      'Request employer verification review (recruiter portal, flagged off by default)',
      object({ id: uuid, verificationStatus: text({ enum: ['pending'] }) }),
      {
        body: object({}, []),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. When enabled, only an employer owner (employer:manage) may request review, from unverified, rejected or suspended; any other state is 409. No identity documents are collected or stored. The request records an employer.verification.request audit entry in the same transaction, with state only.',
      },
    ),
    'GET /api/admin/employers': operation(
      'Employer verification queue, oldest first (admin and above, recruiter portal flagged off by default)',
      object({
        items: array(
          object({
            id: uuid,
            name: text({ maxLength: 200 }),
            domain: text({ maxLength: 253 }),
            verificationStatus: text({ enum: [...employerVerificationStatuses] }),
            createdAt: timestamp,
            updatedAt: timestamp,
          }),
          { maxItems: 100 },
        ),
      }),
      {
        querystring: object(
          {
            status: text({ enum: [...employerVerificationStatuses] }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database read, and requires the employers:read permission. Claimed name and domain only; no identity documents exist to show and no document or domain-control proof is claimed.',
      },
    ),
    'POST /api/admin/employers/:id/verification': operation(
      'Decide employer verification (admin and above, recruiter portal flagged off by default)',
      object({
        id: uuid,
        verificationStatus: text({ enum: ['verified', 'rejected', 'suspended'] }),
      }),
      {
        body: object({ decision: text({ enum: ['verified', 'rejected', 'suspended'] }) }, [
          'decision',
        ]),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch, and requires the employers:decide permission. Legal moves: pending to verified or rejected, verified to suspended; anything else is 409. An administrator who belongs to the employer cannot decide its verification (403, separation of duties). The decision is on the claimed name/domain only, with no document or domain-control proof. It records an employer.verification.decision audit entry in the same transaction, then notifies the employer owners and admins through the recruiter notification kind, respecting their preferences, quiet hours and digest settings.',
      },
    ),
    'GET /api/recruiter/employers/:id/postings': operation(
      'List postings for an employer you belong to (recruiter portal, flagged off by default)',
      object({
        employerId: uuid,
        items: array(
          object({
            id: uuid,
            title: text({ maxLength: 200 }),
            description: text({ maxLength: 20000 }),
            status: text({ enum: [...postingStatuses] }),
            submittedBySelf: bool,
            expiresAt: nullable(timestamp),
            createdAt: timestamp,
            updatedAt: timestamp,
          }),
          { maxItems: 100 },
        ),
      }),
      {
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database read, or when you are not an employer member with postings:read permission. Returns at most 100 of that employer postings, most recently updated first, for the job creation and approval screens. The submitter is exposed only as submittedBySelf for the four-eyes rule; no candidate, contact or photo data is returned.',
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
          'Refuses with 403 while the recruiter portal flag is off, or when you are not an employer member with postings:write permission. New postings always start as draft. Creation records an employer.posting.create audit entry in the same transaction; posting text is never copied into audit metadata.',
      },
    ),
    'POST /api/recruiter/postings/:id/action': operation(
      'Move a posting through its lifecycle (recruiter portal, flagged off by default)',
      object({ id: uuid, status: text({ enum: [...postingStatuses] }) }),
      {
        body: object({ action: text({ enum: [...postingActions] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Submit, approve, reject, pause, resume, expire or edit. Illegal moves are 409. Publishing additionally needs a verified employer and a second approver who did not submit the posting. Each action records an employer.posting.action audit entry in the same transaction.',
      },
    ),
    'PATCH /api/recruiter/postings/:id': operation(
      'Edit posting fields (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        employerId: uuid,
        title: text({ maxLength: 200 }),
        description: text({ maxLength: 20000 }),
        status: text({ enum: ['draft'] }),
        expiresAt: nullable(timestamp),
      }),
      {
        body: object(
          {
            title: text({ minLength: 1, maxLength: 200 }),
            description: text({ maxLength: 20000 }),
            expiresAt: nullable(timestamp),
          },
          [],
        ),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. When enabled, an employer member with postings:write may edit title, description and expiry (null clears it; a set expiry must be in the future) of a draft, rejected or paused posting; at least one field is required. Editing a rejected or paused posting returns it to draft and clears the submitter and approver, so approval starts fresh. Published, pending-approval and expired postings are 409. Each edit records an employer.posting.edit audit entry in the same transaction, with identifiers, state and edited field names only, never the posting text.',
      },
    ),
    'PUT /api/account/recruiter-consent': operation(
      'Set your own candidate discoverability consent (recruiter portal, flagged off by default)',
      object({ discoverable: bool }),
      {
        body: object({ discoverable: bool }),
        failures: [400, 403, 429],
        description:
          'Candidate-owned consent only; a recruiter can never write it. Setting discoverable false records withdrawal immediately and is always allowed, including while the recruiter portal flag is off; granting (discoverable true) refuses with 403 while the flag is off, before any database touch. Each update records a recruiter.consent.update audit entry in the same transaction, with the discoverable flag only.',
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
    'POST /api/recruiter/candidates/match': operation(
      'Rank consenting candidates for a verified employer (recruiter portal, flagged off by default)',
      object({
        items: array(
          object({
            candidateId: uuid,
            scorePercent: { type: 'integer', minimum: 0, maximum: 100 },
            matchedRequired: array(text({ maxLength: 80 }), { maxItems: 30 }),
            missingRequired: array(text({ maxLength: 80 }), { maxItems: 30 }),
            matchedPreferred: array(text({ maxLength: 80 }), { maxItems: 30 }),
          }),
          { maxItems: 50 },
        ),
      }),
      {
        body: object(
          {
            employerId: uuid,
            requiredSkills: array(text({ maxLength: 80 }), { maxItems: 30 }),
            preferredSkills: array(text({ maxLength: 80 }), { maxItems: 30 }),
            limit: { type: 'integer', minimum: 1, maximum: 50 },
          },
          ['employerId', 'requiredSkills'],
        ),
        failures: [400, 403, 429],
        description:
          'Deterministic skill-coverage ranking over candidates with active, non-withdrawn discoverability consent only, for a verified employer team member with candidates:search. Name, photo and contact details are never selected or returned.',
      },
    ),
    'GET /api/recruiter/invitations': operation(
      'List invitations sent to you (recruiter portal, flagged off by default)',
      object({
        items: array(
          object({
            id: uuid,
            employerId: uuid,
            employerName: text({ maxLength: 200 }),
            employerDomain: text({ maxLength: 253 }),
            employerVerificationStatus: text({ enum: [...employerVerificationStatuses] }),
            status: text({ enum: [...invitationStatuses] }),
            pipelineStage: text({ enum: [...pipelineStages] }),
            createdAt: timestamp,
            updatedAt: timestamp,
          }),
          { maxItems: 100 },
        ),
      }),
      {
        failures: [403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database read. When enabled, returns only invitations addressed to the signed-in candidate (at most 100, newest first), each with the employer claimed name and domain, its verification status, invitation status, pipeline stage and timestamps. No other candidate, recruiter identity, contact or photo data is selected or returned.',
      },
    ),
    'POST /api/recruiter/invitations': operation(
      'Invite a consenting candidate (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        employerId: uuid,
        candidateId: uuid,
        status: text({ enum: ['sent'] }),
        pipelineStage: text({ enum: ['invited'] }),
      }),
      {
        code: 201,
        body: object({ employerId: uuid, candidateId: uuid }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. When enabled, only a verified employer team member with candidates:search may invite a candidate whose recorded consent is discoverable and not withdrawn; a non-consenting or unknown candidate is a plain 404, inviting yourself is 400, and an existing invitation for the same employer/candidate pair is 409. No contact or photo data is selected or returned. Creation records a recruiter.invitation.create audit entry in the same transaction, with identifiers and state only.',
      },
    ),
    'POST /api/recruiter/invitations/:id/decision': operation(
      'Accept or decline your own invitation (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        status: text({ enum: [...invitationStatuses] }),
        pipelineStage: text({ enum: [...pipelineStages] }),
      }),
      {
        body: object({ action: text({ enum: ['accept', 'decline'] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only the invited candidate may decide; the employer and everyone else get a plain 404. Accepting moves the pipeline from invited to screening, declining moves it to withdrawn; illegal moves are 409. Each decision records a recruiter.invitation.decision audit entry in the same transaction, with identifiers and state only.',
      },
    ),
    'POST /api/recruiter/invitations/:id/withdraw': operation(
      'Withdraw an invitation for your employer (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        status: text({ enum: ['withdrawn'] }),
        pipelineStage: text({ enum: ['withdrawn'] }),
      }),
      {
        body: object({}, []),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. An employer team member with candidates:search may withdraw a sent or accepted invitation, moving its pipeline stage to withdrawn; terminal invitations are 409. Each withdrawal records a recruiter.invitation.withdraw audit entry in the same transaction, with identifiers and state only.',
      },
    ),
    'POST /api/recruiter/invitations/:id/pipeline': operation(
      'Move an accepted invitation through the talent pipeline (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        status: text({ enum: ['accepted'] }),
        pipelineStage: text({ enum: [...pipelineStages] }),
      }),
      {
        body: object({
          stage: text({ enum: ['screening', 'interview', 'offer', 'hired', 'rejected'] }),
        }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. An employer team member with candidates:search moves an accepted invitation through screening, interview, offer, hired or rejected with no skipped stages; invitations that are not accepted and illegal moves are 409, and sourced, invited and withdrawn cannot be set here. Each move records a recruiter.invitation.pipeline audit entry in the same transaction, with identifiers and state only; no candidate contact or photo data is selected or returned.',
      },
    ),
    'POST /api/recruiter/invitations/:id/messages': operation(
      'Message the other participant of an accepted invitation (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        invitationId: uuid,
        mine: { type: 'boolean' },
        body: text({ maxLength: 2000 }),
      }),
      {
        code: 201,
        body: object({ body: text({ maxLength: 2000 }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only the invited candidate or an employer team member with candidates:search may write, and only while the invitation is accepted; everyone else gets a plain 404, a non-accepted invitation or a full thread (200 messages) is 409, and writes are rate-limited. The sender is exposed only as mine; no sender identifier, name, contact or photo data is selected or returned, and the body never enters audit metadata. Each message records a recruiter.message.create audit entry in the same transaction, with identifiers and sender side only.',
      },
    ),
    'GET /api/recruiter/invitations/:id/messages': operation(
      'Read the message thread of an accepted invitation you are part of (recruiter portal, flagged off by default)',
      object({
        items: array(
          object({
            id: uuid,
            invitationId: uuid,
            mine: { type: 'boolean' },
            body: text({ maxLength: 2000 }),
            createdAt: timestamp,
          }),
          { maxItems: 200 },
        ),
      }),
      {
        failures: [400, 403, 404],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only the invited candidate or an employer team member with candidates:search may read the thread, chronologically up to 200 messages, and only while the invitation is accepted; non-participants and non-accepted invitations get a plain 404. Each message carries mine only, never a sender identifier, name, contact or photo.',
      },
    ),
    'POST /api/recruiter/invitations/:id/schedule': operation(
      'Propose an interview window for an accepted invitation (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        invitationId: uuid,
        employerId: uuid,
        candidateId: uuid,
        startsAt: timestamp,
        endsAt: timestamp,
        timeZone: text({ maxLength: 128 }),
        format: text({ enum: [...recruiterScheduleFormats] }),
        details: text({ maxLength: 500 }),
        status: text({ enum: ['proposed'] }),
      }),
      {
        code: 201,
        body: object(
          {
            startsAt: timestamp,
            endsAt: timestamp,
            timeZone: text({ maxLength: 128 }),
            format: text({ enum: [...recruiterScheduleFormats] }),
            details: text({ maxLength: 500 }),
          },
          ['startsAt', 'endsAt', 'timeZone', 'format'],
        ),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. A verified employer team member with candidates:search proposes a future window of up to 8 hours only for an accepted invitation in screening or interview; proposing books nothing on the candidate behalf. Details are participant-only and never enter audit metadata; the proposal records recruiter.schedule.propose in the same transaction.',
      },
    ),
    'GET /api/recruiter/invitations/:id/schedules': operation(
      'List interview schedules for an invitation you are part of (recruiter portal, flagged off by default)',
      object({
        items: array(
          object({
            id: uuid,
            invitationId: uuid,
            employerId: uuid,
            candidateId: uuid,
            startsAt: timestamp,
            endsAt: timestamp,
            timeZone: text({ maxLength: 128 }),
            format: text({ enum: [...recruiterScheduleFormats] }),
            details: text({ maxLength: 500 }),
            status: text({ enum: [...recruiterScheduleStatuses] }),
            createdAt: timestamp,
            updatedAt: timestamp,
          }),
        ),
      }),
      {
        failures: [403, 404],
        description:
          'Refuses with 403 while the recruiter portal flag is off. Only the invited candidate or an employer team member with candidates:search may list schedules; everyone else gets a plain 404.',
      },
    ),
    'POST /api/recruiter/schedules/:id/decision': operation(
      'Confirm, decline or cancel an interview schedule (recruiter portal, flagged off by default)',
      object({ id: uuid, status: text({ enum: [...recruiterScheduleStatuses] }) }),
      {
        body: object({ action: text({ enum: ['accept', 'decline', 'cancel'] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only the candidate confirms or declines; the candidate or an employer team member with candidates:search may cancel. Non-participants get a plain 404, terminal or already-started schedules are 409, and each decision records recruiter.schedule.decision in the same transaction.',
      },
    ),
    'GET /api/referrals/directory': operation(
      'Consenting-referrer directory (referrals, flagged off by default)',
      object({
        items: array(
          object({
            reference: uuid,
            companyName: text({ maxLength: 200 }),
            companyDomain: text({ maxLength: 253 }),
          }),
        ),
      }),
      {
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the referrals flag is off, before any database touch. Lists only referrers currently signalling availability with verified identity and verified company association, under the open-request cap, never the caller; optional q filters by company name/domain. Entries carry the request reference and claimed company only — no name, photo or contact detail.',
      },
    ),
    'GET /api/referrals/requests': operation(
      'List referral requests you are part of (referrals, flagged off by default)',
      object({
        items: array(
          object({
            id: uuid,
            role: text({ enum: ['candidate', 'referrer'] }),
            status: text({ enum: [...referralRequestStatuses] }),
            outcome: text({ enum: [...referralOutcomes] }),
            message: text({ maxLength: 2000 }),
            companyName: nullable(text({ maxLength: 200 })),
            candidateConsented: bool,
            referrerConsented: bool,
            createdAt: timestamp,
            updatedAt: timestamp,
          }),
        ),
      }),
      {
        failures: [403],
        description:
          'Refuses with 403 while the referrals flag is off, before any database touch. Returns only requests the signed-in account is part of, newest first, capped at 100. The other participant is never identified: a candidate sees the referrer claimed company name only, and a referrer sees no candidate name, photo or contact details. The message is the candidate request text, visible to the two participants only and erased on revocation.',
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
    'POST /api/referrals/requests/:id/outcome': operation(
      'Confirm the outcome of your own referral request (referrals, flagged off by default)',
      object({
        id: uuid,
        status: text({ enum: [...referralRequestStatuses] }),
        outcome: text({ enum: [...referralOutcomes] }),
      }),
      {
        body: object({
          outcome: text({
            enum: ['applied', 'interviewing', 'offer', 'hired', 'not_progressed'],
          }),
          confirmed: { type: 'boolean', enum: [true] },
        }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the referrals flag is off, before any database touch. Only the candidate who owns the request may confirm an outcome, explicitly with confirmed: true; the referrer and everyone else get a plain 404. Outcomes move forward only through applied, interviewing, offer, hired or not_progressed (hired and not_progressed are terminal), only while the request is accepted, introduced or completed; illegal moves are 409 and nothing is inferred from silence. Each update records a referral.outcome.update audit entry in the same transaction, with state only.',
      },
    ),
    'POST /api/referrals/requests/:id/messages': operation(
      'Message the other participant of an accepted referral request (referrals, flagged off by default)',
      object({
        id: uuid,
        requestId: uuid,
        mine: { type: 'boolean' },
        body: text({ maxLength: 2000 }),
      }),
      {
        code: 201,
        body: object({ body: text({ maxLength: 2000 }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the referrals flag is off, before any database touch, and for paid-referral wording. Only the two participants may message, only after acceptance with consent from both sides; non-participants get a plain 404 and a closed request is 409. The body never enters audit metadata and revocation deletes the thread.',
      },
    ),
    'GET /api/referrals/requests/:id/messages': operation(
      'Read the message thread of a referral request you are part of (referrals, flagged off by default)',
      object({
        items: array(
          object({
            id: uuid,
            requestId: uuid,
            mine: { type: 'boolean' },
            body: text({ maxLength: 2000 }),
            createdAt: timestamp,
          }),
        ),
      }),
      {
        failures: [403, 404],
        description:
          'Refuses with 403 while the referrals flag is off. Only the two participants may read the thread while the request is accepted, introduced or completed; a revoked request and non-participants get a plain 404.',
      },
    ),
    'GET /api/recruiter/employers/:id/audit': operation(
      'Employer audit history for your employer (recruiter portal, flagged off by default)',
      object({
        employerId: uuid,
        nextCursor: nullable(text({ maxLength: 32 })),
        items: array(
          object({
            id: uuid,
            actorRole: text({ enum: [...accountRoles] }),
            action: text({ maxLength: 128 }),
            targetType: text({ maxLength: 64 }),
            targetId: nullable(text({ maxLength: 256 })),
            state: { type: 'object', additionalProperties: true },
            createdAt: timestamp,
          }),
        ),
      }),
      {
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only a team member with audit:read (admin and above) may read audit entries scoped to that employer in pages of 100, newest first, following nextCursor with ?before=<cursor> for older entries, with employer/recruiter actions only; candidate consent and referral entries never appear. The actor identifier, request identifier and raw metadata are never returned — state fields are allowlisted, so candidate and member identifiers stored in metadata stay out of the response.',
      },
    ),
    'GET /api/recruiter/employers/:id/audit/export': operation(
      'Export employer audit history as CSV (recruiter portal, flagged off by default)',
      { content: { 'text/csv': { schema: text() } } },
      {
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only a team member with audit:read (admin and above) may export the same allowlisted audit rows as the history list, newest first and capped at 1000 rows, as CSV with formula-prefix neutralisation. No actor, candidate or member identifier is exported.',
      },
    ),
    'GET /api/recruiter/employers/:id/members': operation(
      'List team members of your employer (recruiter portal, flagged off by default)',
      object({
        employerId: uuid,
        items: array(
          object({
            userId: uuid,
            teamRole: text({ enum: [...employerTeamRoles] }),
            createdAt: timestamp,
          }),
        ),
      }),
      {
        failures: [403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only a team member with team:manage (admin and above) may list members; identifiers and team roles only, no name, contact or photo data.',
      },
    ),
    'POST /api/recruiter/employers/:id/members': operation(
      'Add a team member to your employer (recruiter portal, flagged off by default)',
      object({
        employerId: uuid,
        userId: uuid,
        teamRole: text({ enum: [...employerTeamRoles] }),
      }),
      {
        code: 201,
        body: object({ userId: uuid, teamRole: text({ enum: [...employerTeamRoles] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. A team member with team:manage (admin and above) adds an existing user; only an owner can grant the owner role, an unknown user is a plain 404, an existing member or a full team (100 members) is 409. Adding a member sends no invitation or message. Each add records an employer.member.add audit entry in the same transaction, with identifiers and role only.',
      },
    ),
    'PATCH /api/recruiter/employers/:id/members/:userId': operation(
      'Change a team member role for your employer (recruiter portal, flagged off by default)',
      object({
        employerId: uuid,
        userId: uuid,
        teamRole: text({ enum: [...employerTeamRoles] }),
      }),
      {
        body: object({ teamRole: text({ enum: [...employerTeamRoles] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. A team member with team:manage (admin and above) changes a member role; only an owner can grant or demote the owner role, the last owner cannot be demoted (409), and an unknown member is a plain 404. Each change records an employer.member.role audit entry in the same transaction, with identifiers and roles only.',
      },
    ),
    'DELETE /api/recruiter/employers/:id/members/:userId': operation(
      'Remove a team member from your employer (recruiter portal, flagged off by default)',
      object({ employerId: uuid, userId: uuid, removed: { type: 'boolean', enum: [true] } }),
      {
        failures: [403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. A team member with team:manage (admin and above) removes a member; only an owner can remove an owner, the last owner cannot be removed (409), and an unknown member is a plain 404. Each removal records an employer.member.remove audit entry in the same transaction, with identifiers and role only.',
      },
    ),
    'GET /api/recruiter/employers/:id/member-invitations': operation(
      'List team member invitations for your employer (recruiter portal, flagged off by default)',
      object({
        employerId: uuid,
        items: array(
          object({
            id: uuid,
            userId: uuid,
            teamRole: text({ enum: [...employerTeamRoles] }),
            status: text({ enum: [...teamInvitationStatuses] }),
            expiresAt: timestamp,
            createdAt: timestamp,
          }),
        ),
      }),
      {
        failures: [403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only a team member with team:manage (admin and above) may list invitations; identifiers, roles, status and expiry only. Expired pending invitations are swept to expired before listing.',
      },
    ),
    'POST /api/recruiter/employers/:id/member-invitations': operation(
      'Invite a user to join your employer team (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        employerId: uuid,
        userId: uuid,
        teamRole: text({ enum: [...employerTeamRoles] }),
        status: text({ enum: ['pending'] }),
        expiresAt: timestamp,
      }),
      {
        code: 201,
        body: object({ userId: uuid, teamRole: text({ enum: [...employerTeamRoles] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. A team member with team:manage invites an existing account; only an owner can invite into the owner role, an unknown user is a plain 404, an existing member, a pending invitation or a full team (100 members plus pending invitations) is 409. The invitation is in-app only — no email or message is sent — expires in 7 days, and grants nothing until the invited account accepts. Records an employer.member.invite audit entry in the same transaction.',
      },
    ),
    'DELETE /api/recruiter/employers/:id/member-invitations/:invitationId': operation(
      'Revoke a pending team member invitation (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        employerId: uuid,
        status: text({ enum: ['revoked'] }),
      }),
      {
        failures: [403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. A team member with team:manage revokes a pending invitation; only an owner can revoke an owner-role invitation, an unknown invitation is a plain 404, and a non-pending invitation is 409. Records an employer.member.invite.revoke audit entry in the same transaction.',
      },
    ),
    'GET /api/recruiter/member-invitations': operation(
      'List pending team invitations for your account (recruiter portal, flagged off by default)',
      object({
        items: array(
          object({
            id: uuid,
            employerId: uuid,
            employerName: text({ maxLength: 200 }),
            teamRole: text({ enum: [...employerTeamRoles] }),
            status: text({ enum: [...teamInvitationStatuses] }),
            expiresAt: timestamp,
            createdAt: timestamp,
          }),
        ),
      }),
      {
        failures: [403, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Lists only pending, unexpired invitations addressed to the signed-in account, with the inviting employer name and stated role.',
      },
    ),
    'POST /api/recruiter/member-invitations/:id/respond': operation(
      'Accept or decline a team invitation for your account (recruiter portal, flagged off by default)',
      object({
        id: uuid,
        employerId: uuid,
        teamRole: text({ enum: [...employerTeamRoles] }),
        status: text({ enum: ['accepted', 'declined'] }),
      }),
      {
        body: object({ decision: text({ enum: ['accept', 'decline'] }) }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the recruiter portal flag is off, before any database touch. Only the invited account may respond; anyone else gets a plain 404. Accepting creates the membership with the stated role (409 if already a member or the team is full); an expired or non-pending invitation is 409. Records an employer.member.invite.accepted or employer.member.invite.declined audit entry in the same transaction.',
      },
    ),
    'GET /api/referrals/profile': operation(
      'Read your own referrer profile (referrals, flagged off by default)',
      object({
        profile: nullable(
          object({
            ownerId: uuid,
            companyName: text({ maxLength: 200 }),
            companyDomain: text({ maxLength: 253 }),
            workEmailDomain: nullable(text({ maxLength: 253 })),
            verificationStatus: text({ enum: [...referrerVerificationStatuses] }),
            associationVerified: bool,
            available: bool,
            openRequests: integer({ minimum: 0 }),
            canSignal: bool,
            createdAt: timestamp,
            updatedAt: timestamp,
          }),
        ),
      }),
      {
        failures: [403, 429],
        description:
          'Refuses with 403 while the referrals flag is off, before any database touch. Returns only your own referrer profile, or null when none exists, with your open-request count and whether you may signal availability. Claim or re-claim through POST on this path; a verified profile cannot be changed.',
      },
    ),
    'POST /api/referrals/profile': operation(
      'Claim a referrer profile for verification review (referrals, flagged off by default)',
      object({
        profile: object({
          ownerId: uuid,
          companyName: text({ maxLength: 200 }),
          companyDomain: text({ maxLength: 253 }),
          workEmailDomain: nullable(text({ maxLength: 253 })),
          verificationStatus: text({ enum: [...referrerVerificationStatuses] }),
          associationVerified: bool,
          available: bool,
          openRequests: integer({ minimum: 0 }),
          canSignal: bool,
          createdAt: timestamp,
          updatedAt: timestamp,
        }),
      }),
      {
        body: object(
          {
            companyName: text({ minLength: 1, maxLength: 200 }),
            companyDomain: text({ minLength: 3, maxLength: 253 }),
            workEmail: text({ format: 'email', maxLength: 254 }),
          },
          ['companyName', 'companyDomain', 'workEmail'],
        ),
        failures: [400, 403, 409, 429],
        description:
          'Refuses with 403 while the referrals flag is off, before any database touch. Stores the claimed company and only the domain part of the work email, never the full address, and starts or returns the claim to pending with association and availability cleared. A verified profile cannot be re-claimed (409). No identity documents are collected and no confirmation mail is sent. Records a referral.verification.request audit entry in the same transaction, with state only.',
      },
    ),
    'GET /api/admin/referrers': operation(
      'Referrer verification queue, oldest first (admin and above, referrals flagged off by default)',
      object({
        referrers: array(
          object({
            ownerId: uuid,
            companyName: text({ maxLength: 200 }),
            companyDomain: text({ maxLength: 253 }),
            workEmailDomain: nullable(text({ maxLength: 253 })),
            verificationStatus: text({ enum: [...referrerVerificationStatuses] }),
            associationVerified: bool,
            available: bool,
            createdAt: timestamp,
            updatedAt: timestamp,
          }),
          { maxItems: 100 },
        ),
      }),
      {
        querystring: object(
          {
            status: text({ enum: [...referrerVerificationStatuses] }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
        description:
          'Refuses with 403 while the referrals flag is off, before any database read, and requires the referrers:read permission. Claimed company and domains only; no identity documents exist to show.',
      },
    ),
    'POST /api/admin/referrers/:id/verification': operation(
      'Decide referrer verification (admin and above, referrals flagged off by default)',
      object({
        ownerId: uuid,
        verificationStatus: text({ enum: ['verified', 'rejected', 'suspended'] }),
        associationVerified: bool,
      }),
      {
        body: object({ decision: text({ enum: ['verified', 'rejected', 'suspended'] }) }, [
          'decision',
        ]),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the referrals flag is off, before any database touch, and requires the referrers:decide permission. Legal moves: pending to verified or rejected, verified to suspended; anything else is 409. An administrator cannot decide their own referrer profile (403, separation of duties). Association is verified only when the claimed work email domain matches the company domain; rejection or suspension clears association and availability. The decision is on the claimed company/domains only, with no document, mailbox or domain-control proof. Records a referral.verification.decision audit entry in the same transaction, with state only.',
      },
    ),
    'GET /api/account/verification': operation(
      'Your candidate attestation claim and its review state (claims-only)',
      object({
        verification: object({
          status: text({ enum: ['none', ...candidateClaimStatuses] }),
          statement: text({ maxLength: candidateClaimStatementMaxLength }),
          confirmsOwnProfile: bool,
          confirmsAccurate: bool,
          submittedAt: nullable(timestamp),
          decidedAt: nullable(timestamp),
          updatedAt: nullable(timestamp),
        }),
      }),
      {
        failures: [403, 429],
        description:
          'Requires the verification:request permission. Status none means no attestation was submitted. verified_claim means only that the claim was reviewed; identity is not verified, no identity documents are collected and no badge exists.',
      },
    ),
    'POST /api/account/verification': operation(
      'Submit or re-submit your candidate attestation (claims-only)',
      object({
        verification: object({
          status: text({ enum: ['pending'] }),
          statement: text({ maxLength: candidateClaimStatementMaxLength }),
          confirmsOwnProfile: bool,
          confirmsAccurate: bool,
          submittedAt: nullable(timestamp),
          decidedAt: nullable(timestamp),
          updatedAt: nullable(timestamp),
        }),
      }),
      {
        body: object(
          {
            confirmsOwnProfile: bool,
            confirmsAccurate: bool,
            statement: text({ maxLength: candidateClaimStatementMaxLength }),
          },
          ['confirmsOwnProfile', 'confirmsAccurate'],
        ),
        failures: [400, 403, 409, 429],
        description:
          'Both confirmations must be true; the optional statement is bounded and unknown fields (including any identity-document field) are rejected. Allowed from none, rejected or withdrawn; pending, verified_claim and suspended are 409, so a suspension cannot be cleared by re-attesting. Records a candidate.verification.request audit entry in the same transaction, with state only.',
      },
    ),
    'POST /api/account/verification/withdraw': operation(
      'Withdraw your candidate attestation',
      object({
        verification: object({
          status: text({ enum: ['withdrawn'] }),
          statement: text({ maxLength: 0 }),
          confirmsOwnProfile: bool,
          confirmsAccurate: bool,
          submittedAt: nullable(timestamp),
          decidedAt: nullable(timestamp),
          updatedAt: nullable(timestamp),
        }),
      }),
      {
        failures: [403, 404, 409, 429],
        description:
          'Only a pending or verified_claim attestation can be withdrawn; withdrawal clears the statement and both confirmations. No claim is 404 and any other state is 409. Records a candidate.verification.withdraw audit entry in the same transaction, with state only.',
      },
    ),
    'GET /api/admin/candidates': operation(
      'Candidate claim review queue, oldest submission first (admin and above)',
      object({
        candidates: array(
          object({
            ownerId: uuid,
            status: text({ enum: [...candidateClaimStatuses] }),
            statement: text({ maxLength: candidateClaimStatementMaxLength }),
            confirmsOwnProfile: bool,
            confirmsAccurate: bool,
            submittedAt: nullable(timestamp),
            decidedAt: nullable(timestamp),
            updatedAt: timestamp,
          }),
          { maxItems: 100 },
        ),
      }),
      {
        querystring: object(
          {
            status: text({ enum: [...candidateClaimStatuses] }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
        description:
          'Requires the candidates:read permission. The attestation and its state only; no name, contact, photo or identity document exists in this queue.',
      },
    ),
    'POST /api/admin/candidates/:id/verification': operation(
      'Decide a candidate attestation claim (admin and above)',
      object({ ownerId: uuid, status: text({ enum: [...candidateClaimDecisions] }) }),
      {
        body: object({ decision: text({ enum: [...candidateClaimDecisions] }) }, ['decision']),
        failures: [400, 403, 404, 409, 429],
        description:
          'Requires the candidates:decide permission. Legal moves: pending to verified_claim or rejected, verified_claim to suspended; anything else is 409. verified_claim records that the claim was reviewed only — identity is not verified and no document proof exists. Records a candidate.verification.decision audit entry in the same transaction, with state only.',
      },
    ),
    'GET /api/content/guides': operation(
      'Published content guides (public, published snapshot only)',
      object({
        guides: array(
          object({
            slug: text({ maxLength: 80 }),
            title: text({ maxLength: 160 }),
            summary: text({ maxLength: 400 }),
            publishedVersion: integer({ minimum: 1 }),
            publishedAt: timestamp,
          }),
          { maxItems: 100 },
        ),
      }),
      {
        failures: [429],
        description:
          'No account needed. Only the published snapshot of non-archived entries is listed, or a scheduled snapshot whose publish time has been reached (served as the next version); drafts, in-review revisions and not-yet-due schedules are never exposed.',
      },
    ),
    'GET /api/content/guides/:slug': operation(
      'One published content guide (public, published snapshot only)',
      object({
        guide: object({
          slug: text({ maxLength: 80 }),
          title: text({ maxLength: 160 }),
          summary: text({ maxLength: 400 }),
          metaTitle: text({ maxLength: 70 }),
          metaDescription: text({ maxLength: 200 }),
          sections: array(contentSection, { minItems: 1, maxItems: 20 }),
          publishedVersion: integer({ minimum: 1 }),
          publishedAt: timestamp,
        }),
      }),
      {
        failures: [400, 404, 429],
        description:
          'No account needed. A scheduled snapshot is served only once its publish time is reached; until then the previous published snapshot (if any) stays live. An unpublished, archived or unknown slug is a plain 404, indistinguishable from a guide that never existed.',
      },
    ),
    'GET /api/admin/content': operation(
      'Content entries with editorial state (admin and above)',
      object({ entries: array(contentEntry, { maxItems: 100 }) }),
      {
        querystring: object(
          {
            status: text({ enum: [...contentEntryStatuses] }),
            limit: integer({ minimum: 1, maximum: 100, default: 50 }),
          },
          [],
        ),
        failures: [400, 403, 429],
        description:
          'Requires the content:read permission. Each entry carries its validation problems and allowed next transitions.',
      },
    ),
    'POST /api/admin/content': operation(
      'Create a draft content entry (admin and above)',
      object({ entry: contentEntry }),
      {
        body: contentEntryInput,
        failures: [400, 403, 409, 429],
        description:
          'Requires the content:write permission. Creates a draft only; nothing becomes public. A slug already in use is 409. Records a content.entry.create audit entry in the same transaction, with slug and state only.',
      },
    ),
    'PATCH /api/admin/content/:id': operation(
      'Edit a draft content entry (admin and above)',
      object({ entry: contentEntry }),
      {
        body: contentEntryPatch,
        failures: [400, 403, 404, 409, 429],
        description:
          'Requires the content:write permission. Only a draft working copy can be edited; any other state is 409. The published snapshot is untouched. Records a content.entry.update audit entry in the same transaction, with slug and field names only.',
      },
    ),
    'POST /api/admin/content/:id/transition': operation(
      'Move a content entry through review and publishing (admin and above)',
      object({ entry: contentEntry }),
      {
        body: object({ to: text({ enum: [...contentEntryStatuses] }), publishAt: timestamp }, [
          'to',
        ]),
        failures: [400, 403, 404, 409, 429],
        description:
          'Requires the content:write permission. Legal moves: draft to in_review or archived, in_review to published, scheduled or draft, scheduled to published (publish now), in_review (cancel the schedule) or archived, published to draft (new revision; snapshot stays live) or archived (snapshot withdrawn), archived to draft. Scheduling requires a publishAt in the future and within 366 days, and publishAt is refused for every other move. Entering review, publishing or scheduling requires a complete, placeholder-free entry. Publishing copies the working copy into the public snapshot and bumps its version; scheduling freezes it into a scheduled snapshot that public reads serve as the next version once the time is reached, leaving the current snapshot live until then. Records a content.entry.transition audit entry in the same transaction, with slug, state, version and any scheduled time only.',
      },
    ),
    'PUT /api/referrals/profile/availability': operation(
      'Set your own referral availability (referrals, flagged off by default)',
      object({
        profile: object({
          ownerId: uuid,
          companyName: text({ maxLength: 200 }),
          companyDomain: text({ maxLength: 253 }),
          workEmailDomain: nullable(text({ maxLength: 253 })),
          verificationStatus: text({ enum: [...referrerVerificationStatuses] }),
          associationVerified: bool,
          available: bool,
          openRequests: integer({ minimum: 0 }),
          canSignal: bool,
          createdAt: timestamp,
          updatedAt: timestamp,
        }),
      }),
      {
        body: object({ available: bool }),
        failures: [400, 403, 404, 409, 429],
        description:
          'Refuses with 403 while the referrals flag is off, before any database touch. Turning availability on requires a verified identity, a verified company association and open requests below the cap, otherwise 409; turning it off is always allowed. No profile is a plain 404. Each update records a referral.availability.update audit entry in the same transaction, with state only.',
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
    'POST /api/resume-builder/bullet-rewrite': operation(
      'Suggest a rewording of one resume bullet (AI off by default, deterministic fallback)',
      bulletRewrite,
      {
        body: object({ bullet: text({ minLength: 1, maxLength: 600 }) }),
        failures: [400, 401, 403, 429],
        description:
          'Authenticated, CSRF-checked and rate-limited per candidate. The AI gateway is disabled unless explicitly configured for the API process (US$1 total hard cap, zero-data-retention routing only); with AI off, unavailable or out of budget, built-in deterministic rules produce the suggestion and source/fallbackReason say so. AI wording is rejected when it invents facts absent from the bullet. The bullet is never stored or logged, nothing in the resume changes, and the candidate applies a suggestion manually only. The ai object reports enabled/state, this request settled cost and in-process quota status in micro-USD, without credential or model details.',
      },
    ),
    'POST /api/resume-builder/variant/export.pdf': operation(
      'Export the job-specific variant directly as PDF (existing facts reordered only)',
      { type: 'string', format: 'binary' },
      { body: { type: 'object', additionalProperties: true }, failures: [400, 429] },
    ),
    'POST /api/resume-builder/portfolio': operation(
      'Export a standalone personal portfolio HTML file from the candidate document (deterministic, stateless, not published by CareerScope)',
      { type: 'string', format: 'binary' },
      { body: { type: 'object', additionalProperties: true }, failures: [400, 429] },
    ),
    'POST /api/resume-builder/linkedin-checklist': operation(
      'LinkedIn profile review checklist derived only from the candidate resume document; CareerScope does not access LinkedIn',
      { type: 'object', additionalProperties: true },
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
          'Aggregates only the caller saved leads (the 500 most recent; totalLeads and truncated say when older leads exist): application funnel, disclosed-salary summary in its own currency, and missing-skill counts from stored match evidence. Not a market benchmark; undisclosed salaries are never estimated.',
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
          ...(() => {
            const names = [...url.matchAll(/:([A-Za-z][A-Za-z0-9]*)/g)].map((m) => m[1]!);
            return names.length
              ? { params: object(Object.fromEntries(names.map((n) => [n, uuid]))) }
              : {};
          })(),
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

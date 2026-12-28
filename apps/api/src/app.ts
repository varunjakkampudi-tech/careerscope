/**
 * The Fastify HTTP application: authentication (email one-time codes, sessions, CSRF), account,
 * profile, resumes, searches, leads, interviews and notifications. All persistence goes through
 * `@careerscope/core`; OpenAPI docs come from `openapi.ts`. Authorisation is server-side and every
 * query is scoped to the session's user.
 */

import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import Fastify, { LogController, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { z } from 'zod';
import {
  ALL_SOURCES,
  API_SOURCES,
  ATS_SOURCES,
  JOB_SOURCE_PERMISSION_PENDING_MESSAGE,
  LAUNCH_JOB_SOURCE_CANDIDATES,
  REMOTE_SOURCES,
  SCRAPE_SOURCES,
  SOURCE_LABELS,
  isJobSourcePermittedForCandidateDiscovery,
  careerInsights,
  jobFeedbackOpensModerationCase,
  jobFeedbackReasonSchema,
  skillGapSummary,
  salarySchema,
  resumeFieldCorrectionsSchema,
  resumeSkillCorrectionsSchema,
  resumeImportFieldsSchema,
  type Salary,
  type SourceId,
} from '@careerscope/shared';
import { registerOpenApi } from './openapi.js';
import { defaultErrorMessage, errorEnvelope } from './errors.js';
import { applicationsCsv } from './application-export.js';
import { adminAnalyticsCsv, type AdminAnalytics } from './admin-analytics-export.js';
import {
  InvalidProfilePhoto,
  maximumProfilePhotoUploadBytes,
  normalizeProfilePhoto,
  profilePhotoContentTypes,
} from './profile-photo.js';
import { isIsoCalendarDate, passesAgeScreen } from './age-screen.js';
import {
  Auth,
  createEmailOtp,
  describeError,
  errorSerializers,
  rollback,
  EmailChangeRequests,
  EmailOtpChallenges,
  emailOtpLifetimeMs,
  claimPrivilegedCodeInTransaction,
  SecondFactorRejectedError,
  beginTotpEnrolment,
  buildAuditEntry,
  accountRoles,
  can,
  isAccountRole,
  isPrivacyRequestOverdue,
  moderationReasons,
  moderationStatuses,
  moderationSubjectTypes,
  moderationQualitySummary,
  moderationTransition,
  canModerateCase,
  investigationActions,
  investigationDecisionNoteMaxLength,
  investigationEvidenceMaxLength,
  investigationOutcomes,
  investigationStatuses,
  investigationSummaryMaxLength,
  investigationText,
  investigationTransition,
  type InvestigationStatus,
  permissionsFor,
  privacyTransition,
  privacyRequestDueAt,
  privacyRequestStatuses,
  privacyRequestTypes,
  savedSearchCreateSchema,
  savedSearchPatchSchema,
  type AccountRole,
  type AuditEntry,
  type ModerationReason,
  type ModerationStatus,
  type ModerationSubjectType,
  type Permission,
  type PrivacyRequestStatus,
  type PrivacyRequestType,
  confirmTotpEnrolment,
  legalStatus,
  recordLegalAcceptance,
  recoveryStatus,
  recoveryTarget,
  RecoveryEmailRefusedError,
  removeRecoveryEmail,
  setRecoveryEmailInTransaction,
  hashOtpEmail,
  testUsers,
  testAccessAllowed,
  type TestAccess,
  sessionCookie,
  refreshCookie,
  accessSessionLifetimeSeconds,
  refreshSessionLifetimeSeconds,
  Conflict,
  createSearchSchema,
  collectedJobReadSchema,
  sourceOutcomesSchema,
  parseSourceProgressDetail,
  ProfileRepository,
  ProfilePhotoRepository,
  prepareProfile,
  LeadRepository,
  InterviewRepository,
  buildInterviewCalendar,
  SYSTEM_DESIGN_EXERCISES,
  applicationAnswerKinds,
  draftApplicationAnswer,
  getSystemDesignExercise,
  reviewSystemDesignAnswer,
  TECHNICAL_EXERCISES,
  BEHAVIORAL_QUESTIONS,
  getTechnicalExercise,
  getBehavioralQuestion,
  reviewTechnicalAnswer,
  reviewBehavioralAnswer,
  buildReleaseStatus,
  buildSystemHealth,
  buildAdminProviders,
  buildAdminAiUsage,
  readAiSettlementReconciliation,
  readAiUsageLedgerSummary,
  aiUsageDay,
  aiUserDailyQuota,
  readAiUserDailySpend,
  recordAiUserDailySpend,
  reserveAiUserDailySpend,
  settleAiUserDailySpend,
  readAiGlobalSpend,
  recordAiGlobalSpend,
  reserveAiGlobalSpend,
  settleAiGlobalSpend,
  buildMockInterviewSession,
  buildConsentRegistry,
  sanitisePrivacyExport,
  classifyApplicationEmail,
  classifyEmailSchema,
  reviewMockInterview,
  AI_GATEWAY_HARD_CAP_MICRO_USD,
  createAiGatewayFromEnv,
  bulletRewriteWorstCaseMicroUsd,
  deterministicBulletRewrite,
  suggestBulletRewrite,
  type AiGateway,
  type AiGatewayStatus,
  jobInterviewQuestions,
  compareStoredOffers,
  offerFxQuerySchema,
  negotiationGuidance,
  offerCreateSchema,
  offerPatchSchema,
  offerWithBreakdown,
  type StoredOffer,
  SkillStudyPlanRepository,
  skillStudyPlanCreateSchema,
  skillStudyPlanPatchSchema,
  NetworkContactRepository,
  networkContactCreateSchema,
  networkContactPatchSchema,
  InAppNotificationRepository,
  enqueueNotificationInTransaction,
  isValidTimeZone,
  type NotificationPreferences,
  ResumeUploadRepository,
  ResumeUploadCoordinator,
  InvalidResumeUpload,
  ResumeStorageLimit,
  maximumResumeBytes,
  MarketRepository,
  RESUME_TEMPLATES,
  analyzeResumeAts,
  buildCoverLetter,
  buildJobResumeVariant,
  compareResumeKeywords,
  renderResumeHtml,
  renderPortfolioHtml,
  linkedinProfileChecklist,
  renderResumePdf,
  renderResumeText,
  resumeDocumentSchema,
  resumeTemplateIdSchema,
  hasUnstorableResumeText,
  canIntroduce,
  canMessageReferral,
  canScheduleRecruiterInterview,
  isPaidReferralSolicitation,
  recruiterScheduleFormats,
  recruiterScheduleTransition,
  canPublishPosting,
  canSignalAvailability,
  companyAssociationVerified,
  normalizeCompanyDomain,
  referrerVerificationStatuses,
  referrerVerificationTransition,
  canSubmitCandidateClaim,
  canWithdrawCandidateClaim,
  canDecideCandidateClaim,
  candidateClaimDecisions,
  candidateClaimDecisionTransition,
  candidateClaimStatementMaxLength,
  candidateClaimStatuses,
  normalizeCandidateClaimStatement,
  canEditContentEntry,
  contentEntryNextStatuses,
  contentEntryStatuses,
  contentEntryTransition,
  validateContentEntryDraft,
  validateContentSchedule,
  type ContentEntryDraft,
  type ContentEntryStatus,
  type CandidateClaimStatus,
  type CandidateClaimViewStatus,
  type ReferrerVerificationStatus,
  canInviteTeamMember,
  employerCan,
  employerTeamRoles,
  teamInvitationExpiresAt,
  teamInvitationIsExpired,
  teamInvitationTransition,
  type TeamInvitationStatus,
  employerVerificationStatuses,
  employerVerificationTransition,
  invitationTransition,
  pipelineStages,
  pipelineTransition,
  postingActions,
  rankConsentingCandidates,
  effectivePostingStatus,
  postingTransition,
  recruitingAnalytics,
  referralOutcomeTransition,
  maxCustomApplicationStages,
  maxOpenReferralRequests,
  normalizeCustomStageName,
  normalizeReferrerDirectoryQuery,
  referralRequestAllowed,
  referralTransition,
  type EmployerTeamRole,
  type EmployerVerificationStatus,
  type InvitationStatus,
  type PipelineStage,
  type PostingStatus,
  type ReferralOutcome,
  type ReferralRequestStatus,
  type RecruiterScheduleStatus,
  type UploadStorage,
  type ParsedContentCipher,
  type EmailOtpProvider,
  type Database,
} from '@careerscope/core';

// Cap on failed OTP verifications per address AND client address, across all challenges issued
// for the address. A fixed 24 hour window that starts at the first failure. Keying by client as
// well means one caller cannot exhaust a victim's verification budget by knowing only the email.
const otpFailureBudget = 20;
const otpFailureKey = (emailHash: string, clientHash: string) =>
  `otp:verify:failed-day:${emailHash}:${clientHash}`;
// Per-address failure count across every client. It only throttles sending new codes and is never
// consulted by verification, so failures from other clients cannot stop a real user from verifying.
const otpSendThrottleBudget = 100;
const otpSendThrottleKey = (emailHash: string) => `otp:request:failed-day:${emailHash}`;

/** Counts one event for `key` in a fixed window and returns true while under `limit`. With `peek`, nothing is counted. */
export type RateLimit = (
  key: string,
  limit: number,
  seconds: number,
  peek?: boolean,
) => Promise<boolean>;

// Read from package.json so the reported version cannot drift from the package.
const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };
/** Request-body schemas. Each is `.strict()` where it validates a body, so unknown fields are rejected. */
const loginSchema = z.object({ email: z.string().trim().email().max(254) }).strict();
const harnessPasswordLoginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(256),
  })
  .strict();
// Interface language of the requester, used only to word the verification
// email. It is not stored and does not affect the challenge or the account.
const emailLocaleSchema = z.enum(['en', 'te', 'hi']).optional();
const otpRequestSchema = z
  .object({
    email: z.string().trim().email().max(254),
    intent: z.enum(['sign-in', 'sign-up']).optional(),
    locale: emailLocaleSchema,
    termsAccepted: z.boolean().optional(),
    privacyAcknowledged: z.boolean().optional(),
    marketingOptIn: z.boolean().optional(),
    dateOfBirth: z.string().refine(isIsoCalendarDate, 'Enter a valid date').optional(),
  })
  .strict()
  .superRefine((input, context) => {
    if (input.intent === 'sign-up' && input.termsAccepted !== true) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['termsAccepted'],
        message: 'Required',
      });
    }
    if (input.intent === 'sign-up' && input.privacyAcknowledged !== true) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['privacyAcknowledged'],
        message: 'Required',
      });
    }
    if (input.intent === 'sign-up' && input.dateOfBirth === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dateOfBirth'],
        message: 'Required',
      });
    }
    if (
      input.intent !== 'sign-up' &&
      (input.termsAccepted !== undefined ||
        input.privacyAcknowledged !== undefined ||
        input.marketingOptIn !== undefined ||
        input.dateOfBirth !== undefined)
    ) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'Signup acceptance is invalid' });
    }
  });
const otpVerifySchema = z
  .object({
    email: z.string().trim().email().max(254),
    code: z.string().regex(/^\d{6}$/),
    intent: z.enum(['sign-in', 'sign-up']).optional(),
    // Required only for an admin account, and sent with the email code. Other accounts ignore it.
    totpCode: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
  })
  .strict();
const emailChangeRequestSchema = z
  .object({ newEmail: z.string().trim().email().max(254), locale: emailLocaleSchema })
  .strict();
const emailChangeVerifySchema = z
  .object({ address: z.enum(['current', 'new']), code: z.string().regex(/^\d{6}$/) })
  .strict();
const jobFeedbackSchema = z.object({ reason: jobFeedbackReasonSchema }).strict();
const notificationKindPreferencesSchema = z
  .object({ inApp: z.boolean().optional(), email: z.boolean().optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
const notificationTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** Partial preference update: every field optional, at least one required, unknown fields rejected. */
const notificationPreferencesUpdateSchema = z
  .object({
    interviewRemindersInAppEnabled: z.boolean().optional(),
    kinds: z
      .object({
        interview: notificationKindPreferencesSchema.optional(),
        jobMatch: notificationKindPreferencesSchema.optional(),
        application: notificationKindPreferencesSchema.optional(),
        recruiter: notificationKindPreferencesSchema.optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0)
      .optional(),
    locale: z.enum(['en', 'te', 'hi']).optional(),
    timeZone: z.string().min(1).max(64).refine(isValidTimeZone).optional(),
    quietHours: z
      .object({
        enabled: z.boolean().optional(),
        start: notificationTimeSchema.optional(),
        end: notificationTimeSchema.optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0)
      .optional(),
    digest: z
      .object({
        mode: z.enum(['immediate', 'daily']).optional(),
        time: notificationTimeSchema.optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0)
      .optional(),
    jobMatchThresholdPercent: z.number().int().min(0).max(100).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

/** Moderation and privacy bodies (Stage 16). Enums come from core so API and database agree. */
/**
 * Free text landing in a text or JSONB column cannot hold a NUL or a lone
 * surrogate; refuse both at parse time (400) instead of failing the write
 * as a server fault (500), exactly as the saved-resume title already does.
 */
const storableText = <T extends z.ZodString>(schema: T) =>
  schema.refine((value) => !hasUnstorableResumeText(value));
const moderationReportSchema = z
  .object({
    subjectType: z.enum(moderationSubjectTypes),
    subjectId: storableText(z.string().trim().min(1).max(256)),
    reason: z.enum(moderationReasons),
    details: storableText(z.string().trim().max(2000)).optional(),
  })
  .strict();
const moderationAppealSchema = z
  .object({ reason: storableText(z.string().trim().min(1).max(2000)) })
  .strict();
// 'appeal' is the reporter's action, never a moderator decision, so it is absent here.
const moderationDecisionSchema = z
  .object({
    action: z.enum(['start_review', 'action', 'dismiss', 'reopen']),
    note: storableText(z.string().trim().max(2000)).optional(),
  })
  .strict();
const listLimitSchema = z.coerce.number().int().min(1).max(100).default(50);
const moderationListQuerySchema = z
  .object({ status: z.enum(moderationStatuses).optional(), limit: listLimitSchema })
  .strict();
const investigationOpenSchema = z.object({ summary: storableText(z.string().max(4000)) }).strict();
const investigationEvidenceSchema = z.object({ note: storableText(z.string().max(4000)) }).strict();
const investigationTransitionSchema = z
  .object({
    action: z.enum(investigationActions),
    outcome: z.enum(investigationOutcomes).optional(),
    note: storableText(z.string().max(4000)).optional(),
  })
  .strict();
const investigationListQuerySchema = z
  .object({ status: z.enum(investigationStatuses).optional(), limit: listLimitSchema })
  .strict();
const auditListQuerySchema = z
  .object({
    action: z
      .string()
      .regex(/^[a-z][a-z0-9_.-]{0,127}$/)
      .optional(),
    limit: listLimitSchema,
  })
  .strict();
const privacyRequestCreateSchema = z
  .object({
    type: z.enum(privacyRequestTypes),
    details: storableText(z.string().trim().max(2000)).optional(),
  })
  .strict();
const privacyListQuerySchema = z
  .object({ status: z.enum(privacyRequestStatuses).optional(), limit: listLimitSchema })
  .strict();
/** Administrator DSAR decision. Erasure needs an explicit confirmation flag; rectification
 * carries only the bounded candidate fields an administrator may correct. */
const privacyDecisionSchema = z
  .object({
    action: z.enum(['start', 'complete', 'reject']),
    note: storableText(z.string().trim().max(2000)).optional(),
    confirmErasure: z.boolean().optional(),
    profilePatch: z
      .object({
        fullName: storableText(z.string().trim().min(1).max(120)).optional(),
        phone: storableText(z.string().trim().max(40)).optional(),
        location: storableText(z.string().trim().min(1).max(120)).optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0)
      .optional(),
  })
  .strict();
/**
 * Candidate attestation (16.05), claims-only: both confirmations must be
 * literally true and the optional statement is bounded. Strict, so any
 * identity-document or KYC field is rejected, never stored.
 */
const candidateClaimSubmitSchema = z
  .object({
    confirmsOwnProfile: z.literal(true),
    confirmsAccurate: z.literal(true),
    statement: storableText(z.string().trim().max(candidateClaimStatementMaxLength)).optional(),
  })
  .strict();
const candidateClaimListQuerySchema = z
  .object({ status: z.enum(candidateClaimStatuses).optional(), limit: listLimitSchema })
  .strict();
const candidateClaimDecisionSchema = z
  .object({ decision: z.enum(candidateClaimDecisions) })
  .strict();
// Content management (16.11): bounded plain-text sections only. Strict
// bodies, so no HTML, script, author or status field can be smuggled in;
// status moves only through the transition route.
const contentSectionSchema = z
  .object({
    heading: storableText(z.string().trim().min(1).max(160)),
    paragraphs: z
      .array(storableText(z.string().trim().min(1).max(4000)))
      .min(1)
      .max(20),
    bullets: z
      .array(storableText(z.string().trim().min(1).max(500)))
      .max(20)
      .optional(),
  })
  .strict();
const contentEntryFieldsSchema = {
  title: storableText(z.string().trim().min(1).max(160)),
  summary: storableText(z.string().trim().min(1).max(400)),
  metaTitle: storableText(z.string().trim().min(1).max(70)),
  metaDescription: storableText(z.string().trim().min(1).max(200)),
  sections: z.array(contentSectionSchema).min(1).max(20),
};
const contentEntryCreateSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .max(80)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    ...contentEntryFieldsSchema,
  })
  .strict();
const contentEntryPatchSchema = z
  .object({
    title: contentEntryFieldsSchema.title.optional(),
    summary: contentEntryFieldsSchema.summary.optional(),
    metaTitle: contentEntryFieldsSchema.metaTitle.optional(),
    metaDescription: contentEntryFieldsSchema.metaDescription.optional(),
    sections: contentEntryFieldsSchema.sections.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: 'At least one field is required',
  });
const contentEntryListQuerySchema = z
  .object({ status: z.enum(contentEntryStatuses).optional(), limit: listLimitSchema })
  .strict();
const contentEntryTransitionSchema = z
  .object({
    to: z.enum(contentEntryStatuses),
    // Only a scheduling transition carries a publish time; the handler
    // refuses it for every other move so it can never be silently ignored.
    publishAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();
const contentGuideSlugSchema = z.object({
  slug: z
    .string()
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});
const roleAssignSchema = z
  .object({ role: z.enum(['candidate', 'moderator', 'admin', 'super_admin']) })
  .strict();

/** Full preferences plus the legacy interview in-app switch, so older clients keep working. */
const notificationPreferencesResponse = (preferences: NotificationPreferences) => ({
  interviewRemindersInAppEnabled: preferences.kinds.interview.inApp,
  ...preferences,
});

/** Coarse "Browser on Platform" label for the session list, derived from the user agent. Never stored with more detail than this. */
const deviceName = (userAgent: string | undefined) => {
  if (!userAgent) return 'Unknown device';
  // Order matters: Edge, Opera and Samsung Internet user agents also carry
  // a Chrome token, and the iOS browsers carry a Safari token, so the
  // specific tokens (including the Android/iOS Edge and Chrome/Firefox
  // forms) are matched before the generic ones they embed.
  const browser = /Edg(?:A|iOS)?\//.test(userAgent)
    ? 'Edge'
    : /OPR\/|Opera/.test(userAgent)
      ? 'Opera'
      : /SamsungBrowser\//.test(userAgent)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS\//.test(userAgent)
          ? 'Firefox'
          : /Chrome\/|CriOS\//.test(userAgent)
            ? 'Chrome'
            : /Safari\//.test(userAgent)
              ? 'Safari'
              : 'Unknown browser';
  const platform = /Android/i.test(userAgent)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(userAgent)
      ? 'iOS'
      : /Windows/i.test(userAgent)
        ? 'Windows'
        : /Macintosh|Mac OS/i.test(userAgent)
          ? 'macOS'
          : /Linux/i.test(userAgent)
            ? 'Linux'
            : 'unknown device';
  if (browser === 'Unknown browser' && platform === 'unknown device') return 'Unknown device';
  return `${browser} on ${platform}`;
};

/**
 * Sets the access and refresh cookies. Both are HttpOnly and SameSite=Strict. The refresh cookie is
 * scoped to `/api/session`, so it is sent only to the session routes. `secure` follows the origin scheme.
 */
const setSessionCookies = (
  reply: import('fastify').FastifyReply,
  credentials: { accessToken: string; refreshToken: string },
  secure: boolean,
) => {
  reply.setCookie(sessionCookie, credentials.accessToken, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/api',
    maxAge: accessSessionLifetimeSeconds,
  });
  reply.setCookie(refreshCookie, credentials.refreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/api/session',
    maxAge: refreshSessionLifetimeSeconds,
  });
};

/** Clears both cookies using the same paths they were set with. */
const clearSessionCookies = (reply: import('fastify').FastifyReply) => {
  reply.clearCookie(sessionCookie, { path: '/api' });
  reply.clearCookie(refreshCookie, { path: '/api/session' });
};
/** Resume-builder bodies (Stage 10): the structured document schema is shared with core. */
const resumeBuilderRenderSchema = z
  .object({
    document: resumeDocumentSchema,
    templateId: resumeTemplateIdSchema.default('classic'),
  })
  .strict();
const resumeBuilderAnalyzeSchema = z
  .object({
    document: resumeDocumentSchema,
    jobText: z.string().trim().max(20000).optional(),
  })
  .strict();
const resumeBuilderVariantSchema = z
  .object({
    document: resumeDocumentSchema,
    jobText: z.string().trim().min(1).max(20000),
    templateId: resumeTemplateIdSchema.default('classic'),
  })
  .strict();
const resumeBuilderCoverLetterSchema = z
  .object({
    document: resumeDocumentSchema,
    role: z.string().trim().min(1).max(160),
    organization: z.string().trim().max(160).optional(),
    jobText: z.string().trim().max(20000).optional(),
  })
  .strict();
/** Bullet rewrite (10.07): one bullet only, bounded to the core library limit. */
const bulletRewriteSchema = z
  .object({
    bullet: z.string().trim().min(1).max(600),
  })
  .strict();
const resumeBuilderSaveSchema = z
  .object({
    // The title lands in a text column, which cannot hold a NUL or a lone
    // surrogate; refuse both here (400) instead of failing the insert (500).
    title: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .refine((value) => !hasUnstorableResumeText(value))
      .optional(),
    groupId: z.string().uuid().optional(),
    document: resumeDocumentSchema,
    templateId: resumeTemplateIdSchema.default('classic'),
  })
  .strict();
/**
 * Admin provider registry catalogue (16.13): every known source with its kind
 * and the credential names it needs. Names only — credential values never
 * enter the API response; the caller reports configured/not as a boolean.
 * `foundit`/`cutshort` are vocabulary without a provider implementation.
 * `outlook` has an offline alert parser only: no credentials are accepted
 * and no mailbox access exists until the approval gates clear.
 */
const providerCredentialNames: Partial<Record<SourceId, readonly string[]>> = {
  adzuna: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'],
  jooble: ['JOOBLE_API_KEY'],
  jsearch: ['RAPIDAPI_KEY'],
  gmail: ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN'],
};
const providerKind = (source: SourceId) =>
  (ATS_SOURCES as readonly string[]).includes(source)
    ? ('ats' as const)
    : (API_SOURCES as readonly string[]).includes(source)
      ? ('api' as const)
      : (REMOTE_SOURCES as readonly string[]).includes(source)
        ? ('remote' as const)
        : (SCRAPE_SOURCES as readonly string[]).includes(source)
          ? ('scrape' as const)
          : ('email' as const);

/**
 * Per-route body limits for the core-flow writes whose own schemas allow
 * more than the 16 KiB default: a full profile, a resume-builder document
 * plus a 20,000-character job text, 20,000-character practice answers,
 * 10,000-character notes/descriptions and multi-byte text all exceed it, so
 * schema-valid payloads were refused with 413 before validation ever ran.
 * The default stays small for every other route (auth included); these
 * routes are authenticated, CSRF-checked and rate-limited.
 */
const profileBodyLimit = 262_144;
const resumeBuilderBodyLimit = 524_288;
const interviewBodyLimit = 131_072;
const longTextBodyLimit = 65_536;
const identifier = z.object({ id: z.string().uuid() });
const jobIdentifier = z.object({ jobId: z.string().uuid() });
const idempotencyKey = z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/);
/** Event cursor: a decimal string without leading zeros that fits a signed 64-bit integer (the `sequence` column). */
const eventCursor = z
  .string()
  .refine((value) => /^(0|[1-9][0-9]{0,18})$/.test(value) && BigInt(value) <= 9223372036854775807n);
/** An error with an explicit HTTP status and a client-safe message; the error handler passes the message through. */
class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    /** Overrides the default machine code for the status. */
    readonly code?: string,
  ) {
    super(message);
  }
}

// `ownerId` is the authenticated user's id, set by the onRequest hook; null on unauthenticated routes.
declare module 'fastify' {
  interface FastifyRequest {
    ownerId: string | null;
    /** The live session resolved once by the onRequest hook; null on public routes and when none matched. */
    session: Awaited<ReturnType<Auth['session']>>;
  }
}

/**
 * Builds the API. Injected dependencies keep it testable: `rateLimit` (Redis in production), the
 * email provider, resume storage, test-access policy and readiness probe. Routes are registered in
 * this function so they close over the same database and repositories.
 */
export async function createApp(
  database: Database,
  origin: string,
  rateLimit: RateLimit,
  options: {
    testAccess?: TestAccess;
    /** Enables password login for isolated test fixtures only; cannot be combined with runtime auth modes. */
    testHarnessPasswordLogin?: boolean;
    emailOtp?: { secret: Uint8Array; provider: EmailOtpProvider };
    /** Critical shared dependencies that must be healthy before this API is ready. */
    readiness?: () => Promise<void>;
    registrationEnabled?: boolean;
    /** Stage 13 recruiter portal; default off, and never implied by registration. */
    recruiterPortalEnabled?: boolean;
    /** Stage 14 verified referrals; default off, and never implied by registration. */
    referralsEnabled?: boolean;
    registrationPolicy?: {
      termsVersion: string;
      termsUrl: string;
      privacyVersion: string;
      privacyUrl: string;
      marketingVersion: string;
    };
    /** Test-only policy injection for isolated synthetic browser/integration fixtures. */
    sourcePermitted?: (source: SourceId) => boolean;
    /**
     * Whether each provider's required credentials are configured, boolean
     * only (16.13). Credential values must never be passed here.
     */
    providerCredentialConfigured?: Partial<Record<SourceId, boolean>>;
    /**
     * Secret-free AI gateway status for the admin usage registry (16.17).
     * Absent means no gateway is wired in this process (reported as such);
     * credential values must never be passed here.
     */
    aiGatewayStatus?: () => AiGatewayStatus;
    /**
     * The process-wide AI gateway singleton (10.07/10.14), built from the
     * environment once in main.ts and shared by the bullet-rewrite route and
     * the admin usage registry, so its in-process budget ledger is the same
     * one both report. Absent means a disabled gateway: the environment is
     * never read here, so tests and other embedders cannot enable paid calls
     * by inheriting a key.
     */
    aiGateway?: AiGateway;
    /** Whether the AI provider credential is configured, boolean only. */
    aiCredentialConfigured?: boolean;
    resumeStorage?: UploadStorage & {
      /** Cipher for parsed resume text at rest; production wiring always supplies it with storage. */
      parsedContentCipher?: () => ParsedContentCipher;
      cancelUpload?: (
        object: import('@careerscope/core').ResumeObject,
        signal?: AbortSignal,
      ) => Promise<void>;
      delete: (
        object: import('@careerscope/core').ResumeObject,
        version: string,
        signal?: AbortSignal,
      ) => Promise<void>;
    };
  } = {},
) {
  const auth = new Auth(database);
  // Disabled by default; main.ts injects the env-built singleton when running
  // as the API process. Building it makes no provider call.
  const aiGateway = options.aiGateway ?? createAiGatewayFromEnv({});
  // Fails closed: if the rate limiter is unreachable the request is rejected with 503, not allowed through.
  const consumeRateLimit = async (
    request: FastifyRequest,
    key: string,
    limit: number,
    seconds: number,
  ) => {
    try {
      return await rateLimit(key, limit, seconds);
    } catch {
      // Redis is a required abuse-control dependency. Fail closed with a
      // stable service-unavailable response and never log the rate-limit key,
      // which can contain a derived account or user identifier.
      request.log.error({ requestId: request.id }, 'Shared rate-limit service unavailable');
      throw new HttpError(503, 'Service temporarily unavailable');
    }
  };
  // Consumes rate-limit buckets one at a time, in the order given, and stops at
  // the first refusal. Callers list the narrowest, caller-scoped bucket first
  // (per-IP / per-owner / per-address-and-IP) and the shared per-address bucket
  // last, so a caller who is already over their own limit cannot keep burning
  // a victim's shared budget on every further attempt, which parallel
  // consumption allowed.
  const consumeSequentially = async (
    buckets: ReadonlyArray<readonly [string, number, number, boolean?]>,
  ): Promise<boolean> => {
    for (const [key, limit, seconds, peek] of buckets)
      if (!(await rateLimit(key, limit, seconds, peek))) return false;
    return true;
  };
  // Password login exists only for isolated test fixtures and is refused alongside any runtime auth mode.
  const harnessPasswordLogin =
    options.testHarnessPasswordLogin === true &&
    options.testAccess === undefined &&
    options.emailOtp === undefined;
  if (options.testHarnessPasswordLogin && !harnessPasswordLogin)
    throw new Error('Test-harness password login cannot be combined with runtime auth modes');
  const emailOtpChallenges = options.emailOtp ? new EmailOtpChallenges(database.pool) : undefined;
  const emailChangeRequests = options.emailOtp ? new EmailChangeRequests(database.pool) : undefined;
  // A code-free alert that an account was signed in from a device it has not used before. It is not
  // awaited, and a failure is logged without the address or the device label.
  const sendAccountNotice = (
    log: { warn: (obj: object, msg: string) => void },
    email: string,
    subject: string,
    text: string,
  ) => {
    const provider = options.emailOtp?.provider;
    if (!provider?.sendNotice) return;
    void provider
      .sendNotice({ email, subject, text, idempotencyKey: randomUUID() })
      .catch(() => log.warn({}, 'Account notice was not delivered'));
  };
  const sendNewDeviceAlert = (
    log: { warn: (obj: object, msg: string) => void },
    email: string,
    label: string | undefined,
  ) =>
    sendAccountNotice(
      log,
      email,
      'New sign-in to your CareerScope account',
      `Your CareerScope account was signed in from ${label ?? 'a new device'} at ${new Date().toISOString()}. If this was not you, sign out of your other sessions in account settings and secure your email account.`,
    );
  // Mutations that stay open to a signed-in account that owes a terms
  // acceptance. Exercising a privacy right or reducing exposure must never
  // be conditioned on accepting new terms: filing or withdrawing a privacy
  // (DSAR) request, withdrawing a consent, revoking sessions, removing the
  // recovery address and enrolling an authenticator all stay available, as
  // do the acceptance itself and sign-out. Granting a consent is not
  // exempt, so the consent checks are direction-aware and read the parsed
  // body; the gate therefore runs as a preHandler, after body parsing,
  // while session, Origin and CSRF checks stay in onRequest.
  const legalGateExempt = (request: FastifyRequest): boolean => {
    const path = request.routeOptions.url;
    const method = request.method;
    if (
      method === 'POST' &&
      (path === '/api/account/legal/accept' ||
        path === '/api/logout' ||
        path === '/api/session/logout' ||
        path === '/api/session/refresh' ||
        path === '/api/account/privacy-requests' ||
        path === '/api/account/privacy-requests/:id/withdraw' ||
        path === '/api/account/sessions/revoke-others' ||
        path === '/api/account/totp/setup' ||
        path === '/api/account/totp/confirm')
    )
      return true;
    if (
      method === 'DELETE' &&
      (path === '/api/account/sessions/:id' || path === '/api/account/recovery-email')
    )
      return true;
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    const fields = body as Record<string, unknown>;
    if (method === 'POST' && path === '/api/account/marketing-consent')
      return fields.optIn === false;
    if (method === 'PUT' && path === '/api/account/recruiter-consent')
      return fields.discoverable === false;
    if (method === 'PUT' && path === '/api/profile/scheduled-discovery')
      return fields.enabled === false;
    if (method === 'PUT' && path === '/api/notifications/preferences') {
      // The consent-registry revocation body: only channel switches, every
      // one off. Any other field (locale, digest, a channel left on) is a
      // preference change and stays behind the gate.
      if (Object.keys(fields).length !== 1 || !('kinds' in fields)) return false;
      const kinds = fields.kinds;
      if (!kinds || typeof kinds !== 'object' || Array.isArray(kinds)) return false;
      const switches = Object.values(kinds as Record<string, unknown>);
      return (
        switches.length > 0 &&
        switches.every(
          (kind) =>
            kind !== null &&
            typeof kind === 'object' &&
            !Array.isArray(kind) &&
            (kind as Record<string, unknown>).inApp === false &&
            (kind as Record<string, unknown>).email === false,
        )
      );
    }
    return false;
  };
  const registrationPolicy = options.registrationPolicy
    ? z
        .object({
          termsVersion: z.string().trim().min(1).max(128),
          termsUrl: z
            .string()
            .url()
            .refine((value) => new URL(value).protocol === 'https:'),
          privacyVersion: z.string().trim().min(1).max(128),
          privacyUrl: z
            .string()
            .url()
            .refine((value) => new URL(value).protocol === 'https:'),
          marketingVersion: z.string().trim().min(1).max(128),
        })
        .parse(options.registrationPolicy)
    : undefined;
  // Registration needs the flag, a valid legal policy, email codes, and no test-access mode.
  const registrationAvailable =
    options.registrationEnabled === true &&
    (options.testAccess === undefined || options.testAccess.mode === 'disabled') &&
    options.emailOtp !== undefined &&
    registrationPolicy !== undefined;
  const market = new MarketRepository(database.pool);
  const profiles = new ProfileRepository(database);
  const profilePhotos = new ProfilePhotoRepository(database);
  const leads = new LeadRepository(database);
  const interviews = new InterviewRepository(database);
  const notifications = new InAppNotificationRepository(database);
  const uploads = new ResumeUploadRepository(
    database,
    options.resumeStorage?.parsedContentCipher?.(),
  );
  const coordinator = options.resumeStorage
    ? new ResumeUploadCoordinator(uploads, options.resumeStorage)
    : undefined;
  // Open event streams mapped to their user, used to cap concurrent streams and to abort them on shutdown.
  const streams = new Map<AbortController, string>();
  // At most 32 streams overall and 2 per user, so event streams cannot exhaust connections.
  const streamCapReached = (ownerId: string) =>
    streams.size >= 32 || [...streams.values()].filter((owner) => owner === ownerId).length >= 2;
  const app = Fastify({
    bodyLimit: 16_384,
    requestTimeout: 15_000,
    connectionTimeout: 10_000,
    // Caddy is the only published service and the API shares its network
    // namespace, so the immediate peer can only be loopback. Trust the
    // forwarded client address from that peer; direct callers cannot reach the
    // API port and a spoofed header from any other peer is ignored.
    trustProxy: (address) => address === '127.0.0.1' || address === '::1',
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: () => randomUUID(),
    logger: {
      level: 'info',
      redact: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers.x-careerscope-staging-key',
        'req.headers.x-csrf-token',
        'password',
        'token',
        'secret',
        'otp',
        'code',
        'csrf',
        'sessionId',
        'session_id',
      ],
      // Error objects are logged as name and code only; the message text is never written.
      // Fastify types `err` as an object with a message and stack; this one deliberately omits both.
      serializers: errorSerializers as never,
    },
  });
  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  });
  app.decorateRequest('ownerId', null);
  app.decorateRequest('session', null);
  app.addHook('preClose', async () => {
    for (const controller of streams.keys()) controller.abort();
  });
  // Order matters: private-test-access gate, Origin check for unsafe methods, public auth routes,
  // session lookup, then CSRF for unsafe methods. Responses are never cached.
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const path = request.routeOptions.url;
    if (path === '/api/health') return;
    if (
      options.testAccess &&
      options.testAccess.mode !== 'disabled' &&
      !testAccessAllowed(
        options.testAccess,
        request.raw.socket.remoteAddress ?? '',
        request.headers['x-careerscope-staging-key'],
        request.headers,
      )
    )
      throw new HttpError(403, 'Private test access required');
    // Stage 13/14 flag-off refusal is pre-database for EVERY recruiter/referral
    // route: it fires here, before Origin/CSRF, the session lookup and the
    // legal-acceptance gate, so a disabled surface touches no table and
    // answers the same 403 authenticated or not. Handler-level
    // requireRecruiterPortal/requireReferrals remain as defence in depth.
    // Route templates (not raw URLs) are matched, so ids cannot smuggle a
    // flagged route past the gate or a public route into it.
    // One deliberate exception: PUT /api/account/recruiter-consent is the
    // owner's own consent record, and withdrawing consent must stay possible
    // while the portal is off — the handler refuses only granting
    // (discoverable: true) while the flag is off, before touching the
    // database, and still requires session, Origin and CSRF as normal.
    if (
      options.recruiterPortalEnabled !== true &&
      path !== undefined &&
      (path.startsWith('/api/recruiter/') ||
        path === '/api/admin/employers' ||
        path === '/api/admin/employers/:id/verification')
    )
      throw new HttpError(403, 'Recruiter portal is not available');
    if (
      options.referralsEnabled !== true &&
      path !== undefined &&
      (path.startsWith('/api/referrals/') ||
        path === '/api/admin/referrers' ||
        path === '/api/admin/referrers/:id/verification')
    )
      throw new HttpError(403, 'Referrals are not available');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.headers.origin !== origin) {
      throw new HttpError(403, 'Origin denied');
    }
    if (
      path === '/api/login' ||
      path === '/api/otp/request' ||
      path === '/api/otp/verify' ||
      path === '/api/recovery/request' ||
      path === '/api/recovery/verify' ||
      (request.method === 'POST' && path === '/api/session/refresh')
    )
      return;
    const session = await auth.session(request.cookies[sessionCookie]);
    request.session = session;
    if (path === '/api/session') return;
    // Published content guides are public reading (16.11): GET only, and
    // the routes below serve the published snapshot exclusively, so a
    // draft or in-review revision is never reachable without signing in.
    if (
      request.method === 'GET' &&
      (path === '/api/content/guides' || path === '/api/content/guides/:slug')
    )
      return;
    // Logging out is the one mutation that must succeed without a session.
    // Origin was already enforced above, and a caller with no session has
    // nothing to CSRF away, so the route answers the same whether or not the
    // cookie named a live session (no 401 that would reveal the difference).
    //
    // Qualified by method on purpose: a future `app.get('/api/logout')` (an
    // obvious way to add a plain sign-out link) must not inherit anonymous
    // access and skip the Origin check above, which does not apply to GET.
    if (
      !session &&
      request.method === 'POST' &&
      (path === '/api/logout' || path === '/api/session/logout')
    )
      return;
    if (!session) throw new HttpError(401, 'Authentication required');
    request.ownerId = session.ownerId;
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      !auth.validCsrf(session.csrf, request.headers['x-csrf-token'])
    ) {
      throw new HttpError(403, 'CSRF check failed');
    }
  });
  // An account must accept changed terms or privacy versions before it can
  // change anything else (2.11). Reads stay available so the client can
  // show the acceptance step, and the rights/security mutations in
  // `legalGateExempt` are never blocked. This runs as a preHandler because
  // the consent-withdrawal exemptions need the parsed body to tell granting
  // from withdrawing; session, Origin and CSRF were already enforced in
  // onRequest, and public routes have no owner to gate.
  app.addHook('preHandler', async (request) => {
    if (!registrationPolicy || !request.ownerId) return;
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
    if (legalGateExempt(request)) return;
    if ((await legalStatus(database, request.ownerId, registrationPolicy)).required)
      throw new HttpError(403, 'Accept the updated terms to continue');
  });
  // Correlation without private data: route templates only, never URLs or bodies.
  app.addHook('onResponse', async (request, reply) => {
    if (request.routeOptions.url === '/api/health') return;
    const record = {
      requestId: request.id,
      method: request.method,
      route: request.routeOptions.url ?? 'unmatched',
      status: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
      authenticated: request.ownerId !== null,
    };
    if (reply.statusCode >= 500) app.log.error(record, 'Request failed');
    else if (reply.statusCode >= 400) app.log.warn(record, 'Request rejected');
    else app.log.info(record, 'Request completed');
  });
  // Client-facing message per stable `Conflict.code`, so each 409 can tell the
  // user what to do. 'CONFLICT' (the default for internal invariants) and any
  // code missing from this table fall back to a generic message; the raw
  // `Error.message` is never exposed for those, since it is not a stable
  // client contract.
  const conflictMessages: Record<string, string> = {
    PROFILE_REVISION_CONFLICT: 'Record changed; reload before saving',
    LEAD_REVISION_CONFLICT: 'Record changed; reload before saving',
    INTERVIEW_REVISION_CONFLICT: 'Interview round changed; reload before saving',
    PROFILE_NOT_SAVED: 'Save your profile before enabling this option',
    CLAIM_LIMIT_REACHED: 'Remove a verification claim before adding another',
    MISSING_TARGET_ROLES: 'Add target roles to your profile before starting this search',
    IDEMPOTENCY_KEY_REUSED: 'This request already completed with different details; try again',
    UPLOAD_CANCELLED: 'This upload was already cancelled',
    UPLOAD_NOT_CANCELLABLE: 'This upload can no longer be cancelled',
    UPLOAD_VERSION_CONFLICT: 'This upload changed; refresh and try again',
    ACKNOWLEDGEMENT_REQUIRES_APPLICATION:
      'Record the application before recording an employer acknowledgement',
    SEARCH_STILL_ACTIVE: 'Cancel the search before deleting it',
    STATUS_PROPOSAL_UNCLEAR:
      'No clear status update was found in that text. Check the text or update the status yourself.',
    STATUS_PROPOSAL_SAME_STATUS: 'That text matches the status already recorded.',
    STATUS_PROPOSAL_DECIDED: 'This suggestion was already decided.',
    STATUS_PROPOSAL_STALE:
      'This application changed since the suggestion was made. Paste the text again.',
    RESUME_VERSION_CONFLICT:
      'This resume version series is unavailable. Refresh and check the latest parsed version first.',
    SKILL_NOT_PARSED:
      'A skill correction must name a skill parsed from this resume. Refresh the parsed skills and try again.',
  };
  app.setErrorHandler((error, request, reply) => {
    const frameworkStatus =
      error instanceof Error && 'statusCode' in error ? error.statusCode : undefined;
    const status =
      error instanceof z.ZodError || error instanceof InvalidResumeUpload
        ? 400
        : error instanceof ResumeStorageLimit
          ? 507
          : error instanceof Conflict
            ? 409
            : error instanceof HttpError
              ? error.statusCode
              : typeof frameworkStatus === 'number' &&
                  frameworkStatus >= 400 &&
                  frameworkStatus < 500
                ? frameworkStatus
                : 500;
    if (status === 500)
      request.log.error({ requestId: request.id, ...describeError(error) }, 'Request failed');
    reply.code(status).send(
      errorEnvelope(status, request.id, {
        // The storage-limit error is a Conflict subclass but answers 507 with the default code.
        ...(error instanceof Conflict && status === 409
          ? {
              code: error.code,
              message: conflictMessages[error.code] ?? defaultErrorMessage(409),
            }
          : {}),
        ...(error instanceof HttpError
          ? { message: error.message, ...(error.code ? { code: error.code } : {}) }
          : {}),
        // Field paths and issue codes only: a zod message can echo the submitted value.
        ...(error instanceof z.ZodError
          ? {
              details: {
                issues: error.issues.map((issue) => ({
                  path: issue.path.join('.'),
                  code: issue.code,
                })),
              },
            }
          : {}),
      }),
    );
  });
  // Unmatched routes answer in the same envelope instead of Fastify's default body.
  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send(errorEnvelope(404, request.id));
  });
  await registerOpenApi(app, version, {
    testUsers: options.testAccess !== undefined && options.testAccess.mode !== 'disabled',
    harnessPasswordLogin,
    emailOtpEnabled: options.emailOtp !== undefined,
    registrationEnabled: registrationAvailable,
    registrationPolicy,
    resumes: !!coordinator,
    cancellation: !!options.resumeStorage?.cancelUpload,
  });
  // Unauthenticated, so it is rate-limited per client address before it touches the database, and it
  // reports no version or other build detail.
  app.get('/api/health', async (request) => {
    const addressHash = createHash('sha256').update(request.ip).digest('hex');
    if (!(await consumeRateLimit(request, `health:ip:${addressHash}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    try {
      await database.pool.query('SELECT 1');
      await options.readiness?.();
    } catch {
      request.log.error({ requestId: request.id }, 'Critical readiness dependency unavailable');
      throw new HttpError(503, 'Service temporarily unavailable');
    }
    return { status: 'ok' };
  });
  app.get('/api/session', async (request) => {
    // Unauthenticated callers reach this too, so it has a generous per-address budget.
    const addressHash = createHash('sha256').update(request.ip).digest('hex');
    if (!(await consumeRateLimit(request, `session-read:ip:${addressHash}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    const session = request.session;
    if (!session) {
      return {
        authenticated: false,
        registrationEnabled: registrationAvailable,
        legalDocuments: registrationAvailable
          ? {
              termsVersion: registrationPolicy!.termsVersion,
              termsUrl: registrationPolicy!.termsUrl,
              privacyVersion: registrationPolicy!.privacyVersion,
              privacyUrl: registrationPolicy!.privacyUrl,
            }
          : undefined,
        emailOtpEnabled: options.emailOtp !== undefined,
        testUsersEnabled:
          options.testAccess?.mode === 'local' || options.testAccess?.mode === 'proxy',
        testAccounts:
          options.testAccess && options.testAccess.mode !== 'disabled'
            ? testUsers.map(({ email, role }) => ({ email, role }))
            : [],
      };
    }
    // Returning a user's own email to their own authenticated session is not a
    // privacy leak (the web app uses it for the initials avatar). It is queried
    // here rather than in Auth.session(), which many other routes rely on
    // staying minimal.
    const owner = await database.pool.query<{
      email: string | null;
      email_verified_at: Date | null;
    }>('SELECT email, email_verified_at FROM users WHERE id = $1', [session.ownerId]);
    return {
      authenticated: true,
      csrf: session.csrf,
      sessionId: session.sessionId,
      email: owner.rows[0]?.email,
      emailVerifiedAt: owner.rows[0]?.email_verified_at?.toISOString() ?? null,
      emailOtpEnabled: options.emailOtp !== undefined,
      legalAcceptanceEnabled: registrationPolicy !== undefined,
      testUser: options.testAccess
        ? testUsers.find((user) => user.id === session.ownerId)?.role
        : undefined,
      // A stable per-user value the client puts inside its query-cache keys.
      // Keys such as ['leads', status] carry no user, so one user's cached
      // response could be shown to the next user who signs in on the same tab.
      // Keying every user-scoped query on this value prevents that.
      //
      // A digest, not `session.ownerId`: the client only needs to tell users
      // apart, and every route derives the user id from the session, never from
      // input, so the raw id is not published. The digest is stable across
      // logins of the same user (they keep their cache) and differs between
      // users. It is not derived from the session token: a per-session value
      // would clear the cache on every sign-in with no extra isolation.
      owner: createHash('sha256').update(`owner:${session.ownerId}`).digest('hex'),
      aiEnabled: aiGateway.status().enabled,
    };
  });
  app.post('/api/otp/request', async (request, reply) => {
    if (!emailOtpChallenges || !options.emailOtp) throw new HttpError(404, 'Sign-in unavailable');
    const input = otpRequestSchema.parse(request.body);
    const intent = input.intent ?? 'sign-in';
    if (intent === 'sign-up' && !registrationAvailable)
      throw new HttpError(404, 'Registration unavailable');
    if (intent === 'sign-up' && !passesAgeScreen(input.dateOfBirth!))
      throw new HttpError(400, 'You must be at least 18 to create an account');
    const email = input.email.toLowerCase();
    const emailHash = hashOtpEmail(email, options.emailOtp.secret);
    const ipHash = createHash('sha256').update(request.ip).digest('hex');
    let ipAllowed: boolean;
    try {
      ipAllowed = await rateLimit(`otp:request:ip:${ipHash}`, 10, 3600);
    } catch {
      request.log.error({ requestId: request.id }, 'OTP abuse protection unavailable');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    if (!ipAllowed) throw new HttpError(429, 'Too many requests. Try again later.');

    let emailAllowed: boolean;
    try {
      // Sequential, shortest window first: rapid repeats are refused by the
      // cooldown and must not also burn the hour and day budgets.
      emailAllowed = await consumeSequentially([
        [`otp:request:email-cooldown:${emailHash}`, 1, 60],
        [`otp:request:email-hour:${emailHash}`, 5, 3600],
        [`otp:request:email-day:${emailHash}`, 10, 86400],
        [otpSendThrottleKey(emailHash), otpSendThrottleBudget, 86400, true],
      ]);
    } catch {
      request.log.error({ requestId: request.id }, 'OTP abuse protection unavailable');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }

    // Email-specific throttling is deliberately hidden behind the exact same
    // accepted response. A caller cannot distinguish a known account, an
    // unknown address, or an address still in cooldown.
    if (!emailAllowed)
      return reply.code(202).send({
        message: 'If the request can be completed, check your inbox for a verification code.',
        expiresInSeconds: emailOtpLifetimeMs / 1000,
        resendAfterSeconds: 60,
      });

    const id = randomUUID();
    const otp = createEmailOtp(id, options.emailOtp.secret);
    let stored: boolean;
    try {
      stored = await emailOtpChallenges.replaceActive(
        {
          id,
          email,
          digest: otp.digest,
          expiresAt: otp.expiresAt,
          intent,
          ...(intent === 'sign-up'
            ? {
                termsVersion: registrationPolicy!.termsVersion,
                privacyVersion: registrationPolicy!.privacyVersion,
                ageScreenPassed: true,
                marketingOptIn: input.marketingOptIn === true,
                ...(input.marketingOptIn
                  ? { marketingVersion: registrationPolicy!.marketingVersion }
                  : {}),
              }
            : {}),
        },
        options.emailOtp.secret,
        { cooldownMs: 60_000 },
      );
    } catch {
      request.log.error({ requestId: request.id }, 'OTP challenge persistence failed');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    // A code issued within the cooldown stays valid; nothing new is sent.
    if (!stored)
      return reply.code(202).send({
        message: 'If the request can be completed, check your inbox for a verification code.',
        expiresInSeconds: emailOtpLifetimeMs / 1000,
        resendAfterSeconds: 60,
      });
    try {
      await options.emailOtp.provider.send({
        email,
        code: otp.code,
        idempotencyKey: id,
        locale: input.locale,
      });
    } catch {
      try {
        await emailOtpChallenges.invalidate(id, email, options.emailOtp.secret);
      } catch {
        request.log.error({ requestId: request.id }, 'Failed to invalidate undelivered OTP');
      }
      request.log.warn({ requestId: request.id }, 'OTP provider unavailable');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    return reply.code(202).send({
      message: 'If the request can be completed, check your inbox for a verification code.',
      expiresInSeconds: emailOtpLifetimeMs / 1000,
      resendAfterSeconds: 60,
    });
  });
  app.post('/api/otp/verify', async (request, reply) => {
    if (!emailOtpChallenges || !options.emailOtp) throw new HttpError(404, 'Sign-in unavailable');
    const {
      email: suppliedEmail,
      code,
      intent: suppliedIntent,
      totpCode,
    } = otpVerifySchema.parse(request.body);
    const intent = suppliedIntent ?? 'sign-in';
    if (intent === 'sign-up' && !registrationAvailable)
      throw new HttpError(404, 'Registration unavailable');
    const email = suppliedEmail.toLowerCase();
    const emailHash = hashOtpEmail(email, options.emailOtp.secret);
    const ipHash = createHash('sha256').update(request.ip).digest('hex');
    let allowed: boolean;
    try {
      // Sequential, caller-scoped first. The per-attempt budget is scoped to
      // address AND client so one caller cannot exhaust a victim's budget;
      // the higher per-address backstop keeps guessing across many IPs
      // bounded, and is only consumed by attempts that pass both narrower
      // buckets, so one attacker cannot burn it alone.
      allowed = await consumeSequentially([
        [`otp:verify:ip:${ipHash}`, 30, 600],
        [`otp:verify:email-ip:${emailHash}:${ipHash}`, 5, 600],
        [`otp:verify:email:${emailHash}`, 30, 600],
        [otpFailureKey(emailHash, ipHash), otpFailureBudget, 86400, true],
      ]);
    } catch {
      request.log.error({ requestId: request.id }, 'OTP abuse protection unavailable');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    if (!allowed) throw new HttpError(429, 'Too many attempts. Request a new code later.');

    // A privileged account (moderator, admin or super admin) also needs a current authenticator
    // code (V12-4.1-012), on every intent that can reach an existing account: sign-in, and
    // sign-up for an address that already has an account. The check runs inside the transaction
    // that consumes the email code and creates the session, after the email code has been
    // verified, so neither code is burned by the other failing and a caller without the email
    // code cannot probe the authenticator. A missing or wrong authenticator code gets the same
    // response as a wrong email code, so a caller cannot tell which accounts are privileged.
    const label = deviceName(
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined,
    );
    // Checked before the session exists, so this sign-in does not count as a known device.
    // Best effort: a failed check sends no alert, but the failure is logged rather than silently dropped.
    // Both intents: sign-up for an address that already has an account signs
    // into that account, so it needs the same alert. A genuinely new account
    // has no sessions yet, so isNewDevice returns false for it.
    const newDevice = await auth.isNewDevice(email, label).catch((error: unknown) => {
      request.log.warn(
        { requestId: request.id, ...describeError(error) },
        'New-device check unavailable',
      );
      return false;
    });

    let challengeId: string | null;
    try {
      challengeId = await emailOtpChallenges.activeId(email, options.emailOtp.secret);
    } catch {
      request.log.error({ requestId: request.id }, 'OTP challenge store unavailable');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    let verification;
    let credentials: Awaited<ReturnType<Auth['loginWithVerifiedEmailInTransaction']>> | undefined;
    try {
      if (!challengeId) {
        verification = 'invalid';
      } else if (intent === 'sign-up') {
        verification = await emailOtpChallenges.consume({
          id: challengeId,
          email,
          code,
          secret: options.emailOtp.secret,
          expectedIntent: 'sign-up',
          onAccepted: async (client, challenge) => {
            if (
              !challenge.termsVersion ||
              !challenge.privacyVersion ||
              challenge.ageScreenPassed !== true ||
              challenge.termsVersion !== registrationPolicy?.termsVersion ||
              challenge.privacyVersion !== registrationPolicy?.privacyVersion ||
              (challenge.marketingOptIn &&
                challenge.marketingVersion !== registrationPolicy?.marketingVersion)
            )
              throw new Error('OTP signup policy version does not match current configuration');
            credentials = await auth.createOtpAccountInTransaction(
              client,
              email,
              {
                termsVersion: challenge.termsVersion,
                privacyVersion: challenge.privacyVersion,
                ageScreenPassed: true,
                marketingOptIn: challenge.marketingOptIn === true,
                marketingVersion: challenge.marketingVersion,
              },
              {
                accessToken: request.cookies[sessionCookie],
                refreshToken: request.cookies[refreshCookie],
              },
              label,
              { code: totpCode, secret: options.emailOtp!.secret },
            );
          },
        });
      } else {
        verification = await emailOtpChallenges.consume({
          id: challengeId,
          email,
          code,
          secret: options.emailOtp.secret,
          expectedIntent: 'sign-in',
          onAccepted: async (client) => {
            const claim = await claimPrivilegedCodeInTransaction(
              client,
              email,
              totpCode,
              options.emailOtp!.secret,
            );
            if (claim === 'rejected') throw new SecondFactorRejectedError();
            credentials = await auth.loginWithVerifiedEmailInTransaction(
              client,
              email,
              {
                accessToken: request.cookies[sessionCookie],
                refreshToken: request.cookies[refreshCookie],
              },
              label,
            );
          },
        });
      }
    } catch (error) {
      if (!(error instanceof SecondFactorRejectedError)) {
        request.log.error({ requestId: request.id }, 'OTP challenge verification unavailable');
        throw new HttpError(503, 'Sign-in is temporarily unavailable');
      }
      // The transaction rolled back, so the email code is still usable with a fresh
      // authenticator code; the attempt still counts against the failure budgets below.
      verification = 'invalid';
    }
    if (verification !== 'accepted' || !credentials) {
      // Every non-accepted outcome counts, including "no active code", so a known address and an
      // unknown one reach the same limit after the same number of attempts.
      await consumeRateLimit(request, otpFailureKey(emailHash, ipHash), otpFailureBudget, 86400);
      await consumeRateLimit(request, otpSendThrottleKey(emailHash), otpSendThrottleBudget, 86400);
      throw new HttpError(401, 'Invalid or expired verification code');
    }

    // This path commits in its own transaction first, so it sweeps here.
    await auth.sweepExpiredSessions();
    if (newDevice) sendNewDeviceAlert(request.log, email, label);
    setSessionCookies(reply, credentials, new URL(origin).protocol === 'https:');
    return { authenticated: true };
  });
  // Authenticator setup for admin sign-in (V12-4.1-012). Setup starts with a secret shown once; the account
  // is not protected until a code from that secret is confirmed.
  const totpCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
  app.post('/api/account/totp/setup', async (request) => {
    if (!options.emailOtp) throw new HttpError(404, 'Authenticator setup is unavailable');
    // Each call mints and returns a fresh enrolment secret; bound it like the
    // confirm route so a stolen session cannot churn secrets unbounded.
    if (!(await consumeRateLimit(request, `totp:setup:owner:${request.ownerId!}`, 5, 3600)))
      throw new HttpError(429, 'Too many attempts. Try again later.');
    const email = await primaryEmailOf(request.ownerId!);
    if (!email) throw new HttpError(409, 'Authenticator setup is unavailable for this account');
    const result = await beginTotpEnrolment(
      database,
      request.ownerId!,
      email,
      options.emailOtp.secret,
    );
    if (result === 'already-enrolled')
      throw new HttpError(409, 'An authenticator is already set up');
    return { secret: result.secret, otpauthUri: result.uri };
  });
  app.post('/api/account/totp/confirm', async (request) => {
    if (!options.emailOtp) throw new HttpError(404, 'Authenticator setup is unavailable');
    const { code } = totpCodeSchema.parse(request.body);
    const allowed = await consumeRateLimit(
      request,
      `totp:confirm:owner:${request.ownerId!}`,
      10,
      600,
    );
    if (!allowed) throw new HttpError(429, 'Too many attempts. Try again later.');
    const confirmed = await confirmTotpEnrolment(
      database,
      request.ownerId!,
      code,
      options.emailOtp.secret,
    );
    if (!confirmed) throw new HttpError(400, 'The code is not valid. Check the app and try again.');
    // Enrolling an authenticator is a security change: every other session is
    // signed out (the current one stays) and the primary address is told, so a
    // stolen session cannot silently add its own second factor. Enrolment has
    // already committed, so a revocation failure is logged and the notice
    // still goes out rather than reporting the enrolment as failed.
    let othersRevoked = false;
    try {
      othersRevoked = await auth.revokeOtherSessions(
        request.ownerId!,
        request.cookies[sessionCookie] ?? '',
      );
    } catch {
      othersRevoked = false;
    }
    if (!othersRevoked)
      request.log.warn(
        { requestId: request.id },
        'Authenticator enrolled without revoking other sessions',
      );
    const primary = await primaryEmailOf(request.ownerId!);
    if (primary)
      sendAccountNotice(
        request.log,
        primary,
        'Authenticator added to your CareerScope account',
        `An authenticator app was confirmed for your CareerScope account.${
          othersRevoked ? ' Your other sessions were signed out.' : ''
        } If this was not you, sign out of your other sessions in account settings and secure your email account.`,
      );
    return { enrolled: true };
  });
  // Lost-email recovery (item 2.17). A recovery address is confirmed with a code sent to it. Recovery
  // sign-in to the account is refused during the cooldown after confirmation. The anonymous recovery
  // routes return the same response whether or not an account or recovery address exists.
  const recoveryAddressSchema = z
    .object({ email: z.string().trim().email().max(254), locale: emailLocaleSchema })
    .strict();
  const recoveryCodeSchema = z
    .object({ email: z.string().trim().email().max(254), code: z.string().regex(/^\d{6}$/) })
    .strict();
  // Recovery sign-in also accepts the authenticator code a privileged account needs; other
  // accounts ignore it, exactly as on the sign-in route.
  const recoverySignInCodeSchema = z
    .object({
      email: z.string().trim().email().max(254),
      code: z.string().regex(/^\d{6}$/),
      totpCode: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
    })
    .strict();
  const recoveryAccepted = (reply: import('fastify').FastifyReply) =>
    reply.code(202).send({
      message: 'If recovery is available for this account, check its recovery address for a code.',
      expiresInSeconds: emailOtpLifetimeMs / 1000,
      resendAfterSeconds: 60,
    });
  const primaryEmailOf = async (ownerId: string) =>
    (
      await database.pool.query<{ email: string | null }>('SELECT email FROM users WHERE id = $1', [
        ownerId,
      ])
    ).rows[0]?.email ?? null;
  app.get('/api/account/recovery-email', async (request) => {
    if (!options.emailOtp) throw new HttpError(404, 'Recovery is unavailable');
    const status = await recoveryStatus(database, request.ownerId!);
    return {
      configured: status.configured,
      verifiedAt: status.verifiedAt?.toISOString() ?? null,
      cooldownEndsAt: status.cooldownEndsAt?.toISOString() ?? null,
      available: status.configured && (status.cooldownEndsAt?.getTime() ?? 0) <= Date.now(),
    };
  });
  app.post('/api/account/recovery-email/request', async (request, reply) => {
    if (!emailOtpChallenges || !options.emailOtp)
      throw new HttpError(404, 'Recovery is unavailable');
    const { email: suppliedEmail, locale } = recoveryAddressSchema.parse(request.body);
    const email = suppliedEmail.toLowerCase();
    await consumeRateLimit(request, `recovery:setup:owner:${request.ownerId!}`, 3, 3600).then(
      (allowed) => {
        if (!allowed) throw new HttpError(429, 'Too many requests. Try again later.');
      },
    );
    const primary = await primaryEmailOf(request.ownerId!);
    // An address that is already a sign-in address, or another account's recovery address, is
    // never sent a code, so a code cannot reach another account's mailbox through this route and
    // one address cannot recover two accounts.
    const taken = (
      await database.pool.query(
        `SELECT 1 FROM users
         WHERE lower(email) = $1 OR (id <> $2 AND lower(recovery_email) = $1)`,
        [email, request.ownerId!],
      )
    ).rowCount;
    if (!primary || primary === email || taken) return recoveryAccepted(reply);
    const id = randomUUID();
    const otp = createEmailOtp(id, options.emailOtp.secret);
    let stored: boolean;
    try {
      stored = await emailOtpChallenges.replaceActive(
        { id, email, digest: otp.digest, expiresAt: otp.expiresAt, intent: 'recovery-setup' },
        options.emailOtp.secret,
        { cooldownMs: 60_000 },
      );
    } catch {
      request.log.error({ requestId: request.id }, 'Recovery challenge persistence failed');
      throw new HttpError(503, 'Recovery is temporarily unavailable');
    }
    if (stored) {
      try {
        await options.emailOtp.provider.send({
          email,
          code: otp.code,
          idempotencyKey: id,
          purpose: 'recovery-setup',
          locale,
        });
      } catch {
        try {
          await emailOtpChallenges.invalidate(id, email, options.emailOtp.secret);
        } catch {
          request.log.error({ requestId: request.id }, 'Failed to invalidate undelivered code');
        }
        request.log.warn({ requestId: request.id }, 'Recovery code delivery unavailable');
        throw new HttpError(503, 'Recovery is temporarily unavailable');
      }
    }
    return recoveryAccepted(reply);
  });
  app.post('/api/account/recovery-email/verify', async (request) => {
    if (!emailOtpChallenges || !options.emailOtp)
      throw new HttpError(404, 'Recovery is unavailable');
    const input = recoveryCodeSchema.parse(request.body);
    const email = input.email.toLowerCase();
    await consumeRateLimit(
      request,
      `recovery:setup-verify:owner:${request.ownerId!}`,
      10,
      600,
    ).then((allowed) => {
      if (!allowed) throw new HttpError(429, 'Too many attempts. Request a new code later.');
    });
    let verification: string = 'invalid';
    try {
      const challengeId = await emailOtpChallenges.activeId(email, options.emailOtp.secret);
      if (challengeId)
        verification = await emailOtpChallenges.consume({
          id: challengeId,
          email,
          code: input.code,
          secret: options.emailOtp.secret,
          expectedIntent: 'recovery-setup',
          // Store inside the consuming transaction: a refusal or a store
          // failure rolls the challenge delete back with it, so the code
          // stays usable instead of being burned by an address that was
          // never stored.
          onAccepted: async (client) => {
            const stored = await setRecoveryEmailInTransaction(client, request.ownerId!, email);
            if (!stored) throw new RecoveryEmailRefusedError();
          },
        });
    } catch (error) {
      if (error instanceof RecoveryEmailRefusedError)
        throw new HttpError(409, 'This address cannot be used for recovery');
      request.log.error({ requestId: request.id }, 'Recovery challenge verification unavailable');
      throw new HttpError(503, 'Recovery is temporarily unavailable');
    }
    if (verification !== 'accepted')
      throw new HttpError(401, 'Invalid or expired verification code');
    const primary = await primaryEmailOf(request.ownerId!);
    if (primary)
      sendAccountNotice(
        request.log,
        primary,
        'Recovery address added to your CareerScope account',
        'A recovery address was confirmed for your CareerScope account. Recovery sign-in can be used 72 hours from now. If this was not you, sign out of your other sessions in account settings and secure your email account.',
      );
    return { configured: true };
  });
  app.delete('/api/account/recovery-email', async (request) => {
    if (!options.emailOtp) throw new HttpError(404, 'Recovery is unavailable');
    const primary = await primaryEmailOf(request.ownerId!);
    // Idempotent: removing when none is configured still answers
    // { configured: false }, but sends no notice — nothing was removed.
    const removed = await removeRecoveryEmail(database, request.ownerId!);
    if (removed && primary)
      sendAccountNotice(
        request.log,
        primary,
        'Recovery address removed from your CareerScope account',
        'The recovery address was removed from your CareerScope account. If this was not you, sign out of your other sessions and secure your email account.',
      );
    return { configured: false };
  });
  app.post('/api/recovery/request', async (request, reply) => {
    if (!emailOtpChallenges || !options.emailOtp)
      throw new HttpError(404, 'Recovery is unavailable');
    const recoveryRequest = recoveryAddressSchema.parse(request.body);
    const primary = recoveryRequest.email.toLowerCase();
    const ipHash = createHash('sha256').update(request.ip).digest('hex');
    const primaryHash = hashOtpEmail(primary, options.emailOtp.secret);
    let allowed: boolean;
    try {
      allowed = await consumeSequentially([
        [`recovery:request:ip:${ipHash}`, 10, 3600],
        [`recovery:request:email:${primaryHash}`, 5, 3600],
      ]);
    } catch {
      request.log.error({ requestId: request.id }, 'Recovery abuse protection unavailable');
      throw new HttpError(503, 'Recovery is temporarily unavailable');
    }
    if (!allowed) return recoveryAccepted(reply);
    const target = await recoveryTarget(database, primary);
    if (!target) return recoveryAccepted(reply);
    const id = randomUUID();
    const otp = createEmailOtp(id, options.emailOtp.secret);
    let stored: boolean;
    try {
      stored = await emailOtpChallenges.replaceActive(
        {
          id,
          email: target.recoveryEmail,
          digest: otp.digest,
          expiresAt: otp.expiresAt,
          intent: 'recovery-sign-in',
        },
        options.emailOtp.secret,
        { cooldownMs: 60_000 },
      );
    } catch {
      request.log.error({ requestId: request.id }, 'Recovery challenge persistence failed');
      return recoveryAccepted(reply);
    }
    if (stored) {
      try {
        await options.emailOtp.provider.send({
          email: target.recoveryEmail,
          code: otp.code,
          idempotencyKey: id,
          purpose: 'recovery-sign-in',
          locale: recoveryRequest.locale,
        });
        sendAccountNotice(
          request.log,
          primary,
          'Recovery sign-in requested for your CareerScope account',
          'A recovery sign-in code was sent to your recovery address. If you did not request it, change your sign-in email and secure your account.',
        );
      } catch {
        try {
          await emailOtpChallenges.invalidate(id, target.recoveryEmail, options.emailOtp.secret);
        } catch {
          request.log.error({ requestId: request.id }, 'Failed to invalidate undelivered code');
        }
        request.log.warn({ requestId: request.id }, 'Recovery code delivery unavailable');
      }
    }
    return recoveryAccepted(reply);
  });
  app.post('/api/recovery/verify', async (request, reply) => {
    if (!emailOtpChallenges || !options.emailOtp)
      throw new HttpError(404, 'Recovery is unavailable');
    const input = recoverySignInCodeSchema.parse(request.body);
    const primary = input.email.toLowerCase();
    const ipHash = createHash('sha256').update(request.ip).digest('hex');
    const primaryHash = hashOtpEmail(primary, options.emailOtp.secret);
    let allowed: boolean;
    try {
      // Sequential, caller-scoped first, mirroring OTP verification: the
      // address-and-client bucket stops one caller burning the shared
      // per-address recovery budget.
      allowed = await consumeSequentially([
        [`recovery:verify:ip:${ipHash}`, 30, 600],
        [`recovery:verify:email-ip:${primaryHash}:${ipHash}`, 5, 600],
        [`recovery:verify:email:${primaryHash}`, 10, 600],
      ]);
    } catch {
      request.log.error({ requestId: request.id }, 'Recovery abuse protection unavailable');
      throw new HttpError(503, 'Recovery is temporarily unavailable');
    }
    if (!allowed) throw new HttpError(429, 'Too many attempts. Request a new code later.');
    const target = await recoveryTarget(database, primary);
    const label = deviceName(
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined,
    );
    let verification: string = 'invalid';
    let credentials: Awaited<ReturnType<Auth['loginWithVerifiedEmailInTransaction']>> | undefined;
    if (target) {
      try {
        const challengeId = await emailOtpChallenges.activeId(
          target.recoveryEmail,
          options.emailOtp.secret,
        );
        if (challengeId)
          verification = await emailOtpChallenges.consume({
            id: challengeId,
            email: target.recoveryEmail,
            code: input.code,
            secret: options.emailOtp.secret,
            expectedIntent: 'recovery-sign-in',
            // A privileged account needs its authenticator code here too: recovery must not be a
            // way around the second factor. Checked inside the consumption transaction, after
            // the recovery code is verified, so neither code is burned by the other failing.
            onAccepted: async (client) => {
              const claim = await claimPrivilegedCodeInTransaction(
                client,
                primary,
                input.totpCode,
                options.emailOtp!.secret,
              );
              if (claim === 'rejected') throw new SecondFactorRejectedError();
              // Recovery means the sign-in mailbox may be compromised, so every other live
              // session is revoked in this transaction; only the recovered session survives.
              credentials = await auth.loginWithVerifiedEmailInTransaction(
                client,
                primary,
                {
                  accessToken: request.cookies[sessionCookie],
                  refreshToken: request.cookies[refreshCookie],
                },
                label,
                { revokeOtherSessions: true },
              );
            },
          });
      } catch (error) {
        if (!(error instanceof SecondFactorRejectedError)) {
          request.log.error(
            { requestId: request.id },
            'Recovery challenge verification unavailable',
          );
          throw new HttpError(503, 'Recovery is temporarily unavailable');
        }
        verification = 'invalid';
      }
    }
    if (!target || verification !== 'accepted' || !credentials)
      throw new HttpError(401, 'Invalid or expired verification code');
    await auth.sweepExpiredSessions();
    sendAccountNotice(
      request.log,
      primary,
      'Your CareerScope account was recovered',
      `Your CareerScope account was signed in with your recovery address from ${label ?? 'a device'} at ${new Date().toISOString()}. Your other sessions were signed out. If this was not you, secure your email account and change your sign-in email.`,
    );
    setSessionCookies(reply, credentials, new URL(origin).protocol === 'https:');
    return { authenticated: true };
  });
  app.post('/api/account/email-change/request', async (request, reply) => {
    if (!emailChangeRequests || !options.emailOtp)
      throw new HttpError(404, 'Email change is unavailable');
    const { newEmail, locale } = emailChangeRequestSchema.parse(request.body);
    const ipHash = createHash('sha256').update(request.ip).digest('hex');
    const targetHash = hashOtpEmail(newEmail, options.emailOtp.secret);
    let allowed: boolean;
    try {
      allowed = await consumeSequentially([
        [`email-change:request:owner:${request.ownerId!}`, 3, 3600],
        [`email-change:request:ip:${ipHash}`, 10, 3600],
        [`email-change:request:target:${targetHash}`, 5, 3600],
      ]);
    } catch {
      request.log.error({ requestId: request.id }, 'Email-change abuse protection unavailable');
      throw new HttpError(503, 'Email change is temporarily unavailable');
    }
    if (!allowed) throw new HttpError(429, 'Too many requests. Try again later.');

    let challenge;
    try {
      challenge = await emailChangeRequests.begin(
        request.ownerId!,
        newEmail,
        options.emailOtp.secret,
      );
    } catch {
      request.log.error({ requestId: request.id }, 'Email-change challenge creation failed');
      throw new HttpError(503, 'Email change is temporarily unavailable');
    }
    if (!challenge) throw new HttpError(400, 'Choose a different email address');
    try {
      await Promise.all([
        options.emailOtp.provider.send({
          email: challenge.currentEmail,
          code: challenge.currentCode,
          idempotencyKey: challenge.currentChallengeId,
          purpose: 'email-change-current',
          locale,
        }),
        options.emailOtp.provider.send({
          email: challenge.newEmail,
          code: challenge.newCode,
          idempotencyKey: challenge.newChallengeId,
          purpose: 'email-change-new',
          locale,
        }),
      ]);
    } catch {
      try {
        await emailChangeRequests.cancel(request.ownerId!, challenge.requestId);
      } catch {
        request.log.error(
          { requestId: request.id },
          'Failed to invalidate undelivered email change',
        );
      }
      request.log.warn({ requestId: request.id }, 'Email-change code delivery unavailable');
      throw new HttpError(503, 'Email change is temporarily unavailable');
    }
    return reply.code(202).send({
      message: 'Verification codes were requested for the current and new email addresses.',
      expiresInSeconds: emailOtpLifetimeMs / 1000,
    });
  });
  app.post('/api/account/email-change/verify', async (request, reply) => {
    if (!emailChangeRequests || !options.emailOtp)
      throw new HttpError(404, 'Email change is unavailable');
    const input = emailChangeVerifySchema.parse(request.body);
    const ipHash = createHash('sha256').update(request.ip).digest('hex');
    let allowed: boolean;
    try {
      allowed = await consumeSequentially([
        [`email-change:verify:owner:${request.ownerId!}`, 10, 600],
        [`email-change:verify:ip:${ipHash}`, 30, 600],
      ]);
    } catch {
      request.log.error({ requestId: request.id }, 'Email-change abuse protection unavailable');
      throw new HttpError(503, 'Email change is temporarily unavailable');
    }
    if (!allowed) throw new HttpError(429, 'Too many attempts. Try again later.');

    // On completion every session of the account ends, and the replacement session is created in the same
    // transaction as the change (see email-change-requests.ts), so the browser gets fresh cookies here.
    let replacement: import('@careerscope/core').SessionCredentials | undefined;
    const label = deviceName(
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined,
    );
    let result;
    try {
      result = await emailChangeRequests.verify({
        ownerId: request.ownerId!,
        address: input.address,
        code: input.code,
        secret: options.emailOtp.secret,
        onCompleted: async (client) => {
          replacement = await auth.sessionInTransaction(client, request.ownerId!, label);
        },
      });
    } catch {
      request.log.error({ requestId: request.id }, 'Email-change verification unavailable');
      throw new HttpError(503, 'Email change is temporarily unavailable');
    }
    if (result === 'conflict') throw new HttpError(409, 'Email address could not be changed');
    if (!['accepted', 'already-verified', 'completed'].includes(result))
      throw new HttpError(401, 'Invalid or expired verification code');
    if (result === 'completed' && replacement)
      setSessionCookies(reply, replacement, new URL(origin).protocol === 'https:');
    return { verified: input.address, emailChanged: result === 'completed' };
  });
  app.post('/api/login', async (request, reply) => {
    if (options.testAccess?.mode === 'disabled' || (!options.testAccess && !harnessPasswordLogin))
      throw new HttpError(404, 'Password sign-in is unavailable');
    const key = createHash('sha256').update(request.ip).digest('hex');
    if (!(await consumeRateLimit(request, `login:${key}`, 10, 60)))
      throw new HttpError(429, 'Too many attempts');
    const previous = {
      accessToken: request.cookies[sessionCookie],
      refreshToken: request.cookies[refreshCookie],
    };
    const device = deviceName(
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined,
    );
    let credentials;
    if (harnessPasswordLogin) {
      const input = harnessPasswordLoginSchema.parse(request.body);
      credentials = await auth.loginSession(input.email, input.password, previous, device);
    } else {
      credentials = await auth.testLoginSession(
        loginSchema.parse(request.body).email,
        previous,
        device,
      );
    }
    if (!credentials)
      throw new HttpError(
        401,
        harnessPasswordLogin ? 'Invalid credentials' : 'Test account unavailable',
      );
    setSessionCookies(reply, credentials, new URL(origin).protocol === 'https:');
    return { authenticated: true };
  });
  // Sign-out is served on two paths. The access cookie expires after 15 minutes
  // and is scoped to /api, while the refresh cookie is scoped to /api/session.
  // Only /api/session/logout receives the refresh cookie after the access cookie
  // has expired, so the web client uses it and revokes the whole session family.
  // /api/logout remains for callers that still send only the access cookie.
  const signOut = async (
    request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    // The onRequest hook does not guarantee a cookie on this path, so the token
    // is checked, not asserted. With no token there is no session to destroy;
    // the cookies are still cleared and the same body is returned, so the
    // response reveals nothing about whether a session existed.
    //
    // Rate limited by a hash of the presented token, never by client IP: a
    // per-IP limiter broke a more important property, that a user who has
    // exhausted the login limiter must still be able to sign out. A request with
    // no token has nothing to revoke and touches no state.
    const presented = request.cookies[sessionCookie] ?? request.cookies[refreshCookie];
    if (
      presented &&
      !(await consumeRateLimit(
        request,
        `logout:${createHash('sha256').update(presented).digest('hex')}`,
        30,
        600,
      ))
    )
      throw new HttpError(429, 'Too many attempts');
    await auth.logout(request.cookies[sessionCookie], request.cookies[refreshCookie]);
    clearSessionCookies(reply);
    return { authenticated: false };
  };
  app.post('/api/logout', signOut);
  app.post('/api/session/logout', signOut);
  app.post('/api/session/refresh', async (request, reply) => {
    // Keyed by the presented refresh token. A legitimate chain rotates the token on every call, so
    // only replay of one token accumulates against this budget.
    const presented = request.cookies[refreshCookie];
    if (
      presented &&
      !(await consumeRateLimit(
        request,
        `session-refresh:${createHash('sha256').update(presented).digest('hex')}`,
        20,
        60,
      ))
    )
      throw new HttpError(429, 'Too many attempts');
    const result = await auth.refresh(request.cookies[refreshCookie]);
    if (result.status === 'reused') {
      request.log.warn(
        { requestId: request.id },
        'Refresh-token reuse detected; session family revoked',
      );
      clearSessionCookies(reply);
      throw new HttpError(401, 'Authentication required');
    }
    if (result.status === 'invalid') {
      clearSessionCookies(reply);
      throw new HttpError(401, 'Authentication required');
    }
    setSessionCookies(reply, result.credentials, new URL(origin).protocol === 'https:');
    return {
      authenticated: true,
      csrf: auth.csrfForAccessToken(result.credentials.accessToken),
    };
  });
  app.get('/api/account/sessions', async (request) => {
    if (!(await consumeRateLimit(request, `sessions-read:${request.ownerId!}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    const current = request.session;
    if (!current) throw new HttpError(401, 'Authentication required');
    return { sessions: await auth.listSessions(request.ownerId!, current.sessionId) };
  });
  app.delete('/api/account/sessions/:id', async (request, reply) => {
    if (!(await consumeRateLimit(request, `session-revoke:${request.ownerId!}`, 10, 3600)))
      throw new HttpError(429, 'Too many attempts');
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const current = request.session;
    // The UPDATE is scoped to the caller's own live sessions, so an unknown id, another user's
    // id and an already revoked or expired id are indistinguishable: all are 404 and none reveals
    // whether the id exists for someone else.
    if (!(await auth.revokeSession(request.ownerId!, id)))
      throw new HttpError(404, 'Session not found');
    if (current?.sessionId === id) clearSessionCookies(reply);
    return reply.code(204).send();
  });
  app.post('/api/account/sessions/revoke-others', async (request, reply) => {
    if (!(await consumeRateLimit(request, `sessions:${request.ownerId!}`, 5, 3600)))
      throw new HttpError(429, 'Too many attempts');
    z.object({}).strict().parse(request.body);
    if (!(await auth.revokeOtherSessions(request.ownerId!, request.cookies[sessionCookie]!)))
      throw new HttpError(401, 'Authentication required');
    return reply.code(204).send();
  });
  app.get('/api/account/legal', async (request) => {
    if (!registrationPolicy) throw new HttpError(404, 'Legal acceptance is unavailable');
    const status = await legalStatus(database, request.ownerId!, registrationPolicy);
    return {
      acceptanceRequired: status.required,
      acceptedTermsVersion: status.acceptedTermsVersion,
      acceptedPrivacyVersion: status.acceptedPrivacyVersion,
      current: {
        termsVersion: registrationPolicy.termsVersion,
        termsUrl: registrationPolicy.termsUrl,
        privacyVersion: registrationPolicy.privacyVersion,
        privacyUrl: registrationPolicy.privacyUrl,
      },
    };
  });
  app.post('/api/account/legal/accept', async (request) => {
    if (!registrationPolicy) throw new HttpError(404, 'Legal acceptance is unavailable');
    const input = z
      .object({
        termsVersion: z.string().min(1).max(128),
        privacyVersion: z.string().min(1).max(128),
      })
      .strict()
      .parse(request.body);
    if (
      input.termsVersion !== registrationPolicy.termsVersion ||
      input.privacyVersion !== registrationPolicy.privacyVersion
    )
      throw new HttpError(409, 'The terms have changed. Reload and review the current version.');
    await recordLegalAcceptance(database, request.ownerId!, registrationPolicy);
    return { acceptanceRequired: false };
  });
  app.get('/api/account/marketing-consent', async (request) => {
    if (!(await consumeRateLimit(request, `marketing-consent-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const current = await database.pool.query<{ version: string; accepted: boolean }>(
      `SELECT version, accepted FROM account_acceptances
       WHERE owner_id = $1 AND document = 'marketing'
       ORDER BY sequence DESC LIMIT 1`,
      [request.ownerId!],
    );
    return {
      optedIn: current.rows[0]?.accepted ?? false,
      version: current.rows[0]?.version ?? null,
    };
  });
  app.post('/api/account/marketing-consent', async (request) => {
    if (!(await consumeRateLimit(request, `marketing-consent:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many attempts');
    const { optIn } = z.object({ optIn: z.boolean() }).strict().parse(request.body);
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [request.ownerId!]);
      const current = await client.query<{ version: string; accepted: boolean }>(
        `SELECT version, accepted FROM account_acceptances
         WHERE owner_id = $1 AND document = 'marketing'
         ORDER BY sequence DESC LIMIT 1`,
        [request.ownerId!],
      );
      const previous = current.rows[0];
      // Re-affirming an opt-in after the marketing version changed records
      // consent to the current version; otherwise the ledger would keep
      // showing agreement to a superseded text the owner just re-approved.
      const versionChanged =
        optIn &&
        previous?.accepted === true &&
        registrationPolicy !== undefined &&
        previous.version !== registrationPolicy.marketingVersion;
      if ((previous?.accepted ?? false) !== optIn || versionChanged) {
        const version = optIn ? registrationPolicy?.marketingVersion : previous?.version;
        if (!version) throw new HttpError(404, 'Marketing preferences unavailable');
        await client.query(
          `INSERT INTO account_acceptances (id, owner_id, document, version, accepted)
           VALUES ($1, $2, 'marketing', $3, $4)`,
          [randomUUID(), request.ownerId!, version, optIn],
        );
      }
      await client.query('COMMIT');
      return { optedIn: optIn };
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  });
  // Consent registry (12.17): the owner's actual stored consent states in one
  // read — latest marketing event, recruiter discoverability, scheduled
  // discovery and saved notification switches — each with the existing
  // endpoint that revokes it. Missing records stay not_recorded; mailbox
  // integration is not_available because no such consent exists. Owner comes
  // only from the session; every query below is scoped to that owner.
  const readConsentRegistry = async (ownerId: string) => {
    const [marketing, recruiter, profile, preferences] = await Promise.all([
      database.pool.query<{ accepted: boolean; version: string; recordedAt: Date | string }>(
        `SELECT accepted, version, recorded_at AS "recordedAt" FROM account_acceptances
         WHERE owner_id = $1 AND document = 'marketing'
         ORDER BY sequence DESC LIMIT 1`,
        [ownerId],
      ),
      database.pool.query<{
        discoverable: boolean;
        withdrawnAt: Date | string | null;
        updatedAt: Date | string;
      }>(
        `SELECT discoverable, withdrawn_at AS "withdrawnAt", updated_at AS "updatedAt"
         FROM candidate_consents WHERE owner_id = $1`,
        [ownerId],
      ),
      database.pool.query<{ scheduledDiscoveryEnabled: boolean }>(
        `SELECT scheduled_discovery_enabled AS "scheduledDiscoveryEnabled"
         FROM candidate_profiles WHERE owner_id = $1`,
        [ownerId],
      ),
      database.pool.query<{
        interviewInApp: boolean;
        interviewEmail: boolean;
        jobMatchInApp: boolean;
        jobMatchEmail: boolean;
        applicationInApp: boolean;
        applicationEmail: boolean;
        recruiterInApp: boolean;
        recruiterEmail: boolean;
        updatedAt: Date | string;
      }>(
        `SELECT interview_reminders_in_app_enabled AS "interviewInApp",
                interview_email_enabled AS "interviewEmail",
                job_match_in_app_enabled AS "jobMatchInApp",
                job_match_email_enabled AS "jobMatchEmail",
                application_in_app_enabled AS "applicationInApp",
                application_email_enabled AS "applicationEmail",
                recruiter_in_app_enabled AS "recruiterInApp",
                recruiter_email_enabled AS "recruiterEmail",
                updated_at AS "updatedAt"
         FROM notification_preferences WHERE owner_id = $1`,
        [ownerId],
      ),
    ]);
    const marketingRow = marketing.rows[0];
    const recruiterRow = recruiter.rows[0];
    const profileRow = profile.rows[0];
    const preferencesRow = preferences.rows[0];
    return buildConsentRegistry({
      marketing: marketingRow
        ? {
            accepted: marketingRow.accepted,
            version: marketingRow.version,
            recordedAt: new Date(marketingRow.recordedAt),
          }
        : null,
      recruiter: recruiterRow
        ? {
            discoverable: recruiterRow.discoverable,
            withdrawnAt: recruiterRow.withdrawnAt ? new Date(recruiterRow.withdrawnAt) : null,
            updatedAt: new Date(recruiterRow.updatedAt),
          }
        : null,
      scheduledDiscovery: profileRow ? { enabled: profileRow.scheduledDiscoveryEnabled } : null,
      notifications: preferencesRow
        ? {
            channels: {
              interview: {
                inApp: preferencesRow.interviewInApp,
                email: preferencesRow.interviewEmail,
              },
              jobMatch: {
                inApp: preferencesRow.jobMatchInApp,
                email: preferencesRow.jobMatchEmail,
              },
              application: {
                inApp: preferencesRow.applicationInApp,
                email: preferencesRow.applicationEmail,
              },
              recruiter: {
                inApp: preferencesRow.recruiterInApp,
                email: preferencesRow.recruiterEmail,
              },
            },
            updatedAt: new Date(preferencesRow.updatedAt),
          }
        : null,
    });
  };
  app.get('/api/account/consents', async (request) => {
    if (!(await consumeRateLimit(request, `consents-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    return readConsentRegistry(request.ownerId!);
  });
  // Consent evidence receipt (12.17): the owner can download the same
  // registry as a dated JSON receipt — states, recorded times and
  // revocation paths only, no other account data — so consent and its
  // withdrawal can be evidenced outside the settings screen.
  app.get('/api/account/consents/receipt', async (request, reply) => {
    if (!(await consumeRateLimit(request, `consents-receipt:${request.ownerId!}`, 20, 60)))
      throw new HttpError(429, 'Too many requests');
    const registry = await readConsentRegistry(request.ownerId!);
    return reply
      .header('Content-Disposition', 'attachment; filename="careerscope-consent-receipt.json"')
      .type('application/json; charset=utf-8')
      .send({
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        consents: registry.consents,
        deletion: registry.deletion,
        note: 'States are read from stored records at generation time; a consent with no record is reported as not_recorded, never inferred.',
      });
  });
  // Application email classification (12.14) and interview/rejection/offer
  // detection (12.15) over text the candidate pastes. No mailbox is read,
  // the text is classified in memory and never stored or logged, and a
  // suggested status changes nothing until the candidate approves it on
  // the lead through the candidate-approved proposal flow (12.16).
  app.post(
    '/api/account/email-classification',
    { bodyLimit: longTextBodyLimit },
    async (request) => {
      const input = classifyEmailSchema.parse(request.body);
      if (!(await consumeRateLimit(request, `email-classification:${request.ownerId!}`, 30, 60)))
        throw new HttpError(429, 'Too many classification requests');
      return classifyApplicationEmail(input.text);
    },
  );
  await app.register(async (photos) => {
    photos.addContentTypeParser(
      [...profilePhotoContentTypes],
      { parseAs: 'buffer', bodyLimit: maximumProfilePhotoUploadBytes },
      (_request, body, done) => done(null, body),
    );
    photos.get('/api/profile/photo', async (request, reply) => {
      if (!(await consumeRateLimit(request, `profile-photo-read:${request.ownerId!}`, 120, 60)))
        throw new HttpError(429, 'Too many profile photo requests');
      const photo = await profilePhotos.get(request.ownerId!);
      if (!photo) return reply.code(204).send();
      return reply
        .type('image/webp')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Disposition', 'inline; filename="profile.webp"')
        .send(photo.image);
    });
    photos.put(
      '/api/profile/photo',
      {
        bodyLimit: maximumProfilePhotoUploadBytes,
        onRequest: async (request) => {
          const contentType = request.headers['content-type']
            ?.split(';', 1)[0]
            ?.trim()
            .toLowerCase();
          if (
            !profilePhotoContentTypes.includes(
              contentType as (typeof profilePhotoContentTypes)[number],
            )
          )
            throw new HttpError(415, 'Use a JPEG, PNG, or WebP image');
          if (
            !(await consumeRateLimit(request, `profile-photo-write:${request.ownerId!}`, 10, 3600))
          )
            throw new HttpError(429, 'Too many profile photo uploads');
        },
      },
      async (request, reply) => {
        if (!Buffer.isBuffer(request.body)) throw new HttpError(400, 'Image data is required');
        let normalized: Buffer;
        try {
          normalized = await normalizeProfilePhoto(request.body, request.headers['content-type']);
        } catch (error) {
          if (error instanceof InvalidProfilePhoto)
            throw new HttpError(400, 'Choose a valid JPEG, PNG, or WebP image');
          throw error;
        }
        await profilePhotos.save(request.ownerId!, normalized);
        return reply.code(204).send();
      },
    );
    photos.delete('/api/profile/photo', async (request, reply) => {
      if (!(await consumeRateLimit(request, `profile-photo-delete:${request.ownerId!}`, 20, 60)))
        throw new HttpError(429, 'Too many profile photo requests');
      await profilePhotos.delete(request.ownerId!);
      return reply.code(204).send();
    });
  });

  await app.register(async (resumes) => {
    resumes.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: maximumResumeBytes },
      (_request, body, done) => done(null, body),
    );
    resumes.get('/api/resumes', async (request) => {
      if (!(await consumeRateLimit(request, `resumes-read:${request.ownerId!}`, 120, 60)))
        throw new HttpError(429, 'Too many requests');
      if (!coordinator) return { enabled: false, items: [] };
      const result = await database.pool.query(
        `SELECT upload.id, upload.bytes, upload.content_type AS "contentType",
         upload.created_at AS "createdAt", upload.target_role AS "targetRole",
         upload.version_group_id AS "versionGroupId", upload.version_number AS "versionNumber",
         COALESCE(result.status, upload.status) AS status
         FROM resume_uploads upload LEFT JOIN resume_results result
         ON result.upload_id = upload.id AND result.owner_id = upload.owner_id
         WHERE upload.owner_id = $1 ORDER BY upload.created_at DESC, upload.id DESC LIMIT 50`,
        [request.ownerId],
      );
      const cancellationEnabled = !!options.resumeStorage?.cancelUpload;
      return {
        enabled: true,
        cancellationEnabled,
        // The server decides: only an unfinished upload can be cancelled; once queued the object is stored and a parse is durable.
        items: result.rows.map((row: { status: string }) => ({
          ...row,
          cancellable: cancellationEnabled && ['uploading', 'cancelling'].includes(row.status),
        })),
      };
    });
    resumes.post(
      '/api/resumes',
      {
        bodyLimit: maximumResumeBytes,
        onRequest: async (request) => {
          if (!coordinator) throw new HttpError(503, 'Resume uploads unavailable');
          if (!(await consumeRateLimit(request, `upload:${request.ownerId!}`, 5, 3600)))
            throw new HttpError(429, 'Too many uploads');
        },
      },
      async (request, reply) => {
        if (!Buffer.isBuffer(request.body))
          throw new HttpError(400, 'A PDF or DOCX file is required');
        const controller = new AbortController();
        // `aborted` on the request only fires while the body is still arriving. The body is fully
        // buffered here, so a later disconnect is only visible as the response closing unfinished.
        const abort = () => {
          if (!reply.raw.writableEnded) controller.abort();
        };
        request.raw.once('aborted', abort);
        reply.raw.once('close', abort);
        try {
          const targetRoleHeader = request.headers['x-resume-target-role'];
          const versionGroupHeader = request.headers['x-resume-version-group'];
          if (Array.isArray(targetRoleHeader) || Array.isArray(versionGroupHeader))
            throw new HttpError(400, 'Invalid resume version metadata');
          const targetRole = targetRoleHeader
            ? z.string().trim().min(1).max(80).parse(targetRoleHeader)
            : null;
          const versionGroupId = versionGroupHeader
            ? z.string().uuid().parse(versionGroupHeader)
            : null;
          if (versionGroupId && !targetRole)
            throw new HttpError(400, 'A target role is required to add a resume version');
          const upload = await coordinator!.upload(
            request.ownerId!,
            idempotencyKey.parse(request.headers['idempotency-key']),
            request.body,
            controller.signal,
            { targetRole, versionGroupId },
          );
          if (!upload) throw new HttpError(409, 'Upload changed; retry');
          return reply.code(202).send({ id: upload.id, status: upload.status });
        } finally {
          request.raw.removeListener('aborted', abort);
          reply.raw.removeListener('close', abort);
        }
      },
    );
    resumes.get('/api/resumes/:id', async (request) => {
      if (!coordinator) throw new HttpError(503, 'Resume uploads unavailable');
      // Status polling is expected while a parse runs, so this budget is generous.
      if (!(await consumeRateLimit(request, `resume-read:${request.ownerId!}`, 300, 60)))
        throw new HttpError(429, 'Too many requests');
      const { id } = identifier.parse(request.params);
      const upload = await uploads.get(request.ownerId!, id);
      if (!upload) throw new HttpError(404, 'Resume not found');
      const result = await uploads.result(request.ownerId!, id);
      const corrections =
        result?.status === 'parsed' ? await uploads.corrections(request.ownerId!, id) : [];
      const skillCorrections =
        result?.status === 'parsed' ? await uploads.skillCorrections(request.ownerId!, id) : [];
      return { id, status: result?.status ?? upload.status, result, corrections, skillCorrections };
    });
    // Per-field manual correction of the parsed result (accept/edit/reject).
    // Owner-scoped like every resume route; a resume that is not the owner's,
    // or has no parsed result yet, is the same 404. The full correction set
    // is replaced atomically; the parsed result itself is never rewritten.
    resumes.put('/api/resumes/:id/corrections', { bodyLimit: 65_536 }, async (request) => {
      if (!coordinator) throw new HttpError(503, 'Resume uploads unavailable');
      if (!(await consumeRateLimit(request, `resume-corrections:${request.ownerId!}`, 30, 60)))
        throw new HttpError(429, 'Too many requests');
      const { id } = identifier.parse(request.params);
      const { corrections } = z
        .object({ corrections: resumeFieldCorrectionsSchema })
        .strict()
        .parse(request.body);
      const saved = await uploads.saveCorrections(request.ownerId!, id, corrections);
      if (!saved) throw new HttpError(404, 'Resume not found');
      return { id, corrections: saved };
    });
    // Per-skill correction of the parsed skill list (exclude/rename, Stage
    // 7.02). Same owner scoping and atomic replace as field corrections; a
    // corrected skill must be one this resume actually parsed (409 otherwise),
    // and matching reads the corrected view from the next snapshot/recompute.
    resumes.put('/api/resumes/:id/skill-corrections', { bodyLimit: 65_536 }, async (request) => {
      if (!coordinator) throw new HttpError(503, 'Resume uploads unavailable');
      if (
        !(await consumeRateLimit(request, `resume-skill-corrections:${request.ownerId!}`, 30, 60))
      )
        throw new HttpError(429, 'Too many requests');
      const { id } = identifier.parse(request.params);
      const { skillCorrections } = z
        .object({ skillCorrections: resumeSkillCorrectionsSchema })
        .strict()
        .parse(request.body);
      const saved = await uploads.saveSkillCorrections(request.ownerId!, id, skillCorrections);
      if (!saved) throw new HttpError(404, 'Resume not found');
      return { id, skillCorrections: saved };
    });
    resumes.get('/api/resumes/:id/file', async (request, reply) => {
      const storage = options.resumeStorage;
      if (!storage) throw new HttpError(503, 'Resume uploads unavailable');
      const ownerId = request.ownerId!;
      if (!(await consumeRateLimit(request, `resume-file:${ownerId}`, 30, 60)))
        throw new HttpError(429, 'Too many requests');
      const { id } = identifier.parse(request.params);
      const upload = await uploads.get(ownerId, id);
      const extension =
        upload?.contentType === 'application/pdf'
          ? 'pdf'
          : upload?.contentType ===
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            ? 'docx'
            : null;

      // Ineligible records share the same response, before reading private storage.
      if (
        !upload ||
        !extension ||
        upload.status !== 'queued' ||
        upload.bucket !== storage.bucket ||
        !upload.objectVersion ||
        !(await uploads.hasParsedResult(ownerId, id))
      )
        throw new HttpError(404, 'Resume file not found');

      const body = await storage.get(
        {
          ownerId,
          resumeId: id,
          sha256: upload.sha256,
          bytes: upload.bytes,
          contentType: upload.contentType,
        },
        upload.objectVersion,
        AbortSignal.timeout(15_000),
      );
      return reply
        .type(upload.contentType)
        .header('Content-Length', String(body.byteLength))
        .header('Content-Disposition', `attachment; filename="resume.${extension}"`)
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .send(body);
    });
    resumes.post('/api/resumes/:id/recover', async (request, reply) => {
      if (!coordinator) throw new HttpError(503, 'Resume uploads unavailable');
      if (!(await consumeRateLimit(request, `resume-recover:${request.ownerId!}`, 10, 3600)))
        throw new HttpError(429, 'Too many attempts');
      const { id } = identifier.parse(request.params);
      const controller = new AbortController();
      const abort = () => {
        if (!reply.raw.writableEnded) controller.abort();
      };
      reply.raw.once('close', abort);
      try {
        const record = await coordinator.reconcile(request.ownerId!, id, controller.signal);
        if (!record) throw new HttpError(404, 'Resume not found');
        return { id: record.id, status: record.status };
      } finally {
        reply.raw.removeListener('close', abort);
      }
    });
    resumes.post('/api/resumes/:id/cancel', async (request, reply) => {
      const storage = options.resumeStorage;
      if (!storage?.cancelUpload) throw new HttpError(503, 'Upload cancellation unavailable');
      if (!(await consumeRateLimit(request, `resume-cancel:${request.ownerId!}`, 20, 60)))
        throw new HttpError(429, 'Too many requests');
      const { id } = identifier.parse(request.params);
      if (request.body !== undefined) z.object({}).strict().parse(request.body);
      const controller = new AbortController();
      const abort = () => {
        if (!reply.raw.writableEnded) controller.abort();
      };
      reply.raw.once('close', abort);
      try {
        const record = await uploads.cancelUpload(
          request.ownerId!,
          id,
          storage.bucket,
          async (upload) => {
            await storage.cancelUpload!(
              {
                ownerId: upload.ownerId,
                resumeId: upload.id,
                sha256: upload.sha256,
                bytes: upload.bytes,
                contentType: upload.contentType,
              },
              AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
            );
          },
        );
        if (!record) throw new HttpError(404, 'Resume not found');
        return { id: record.id, status: record.status };
      } finally {
        reply.raw.removeListener('close', abort);
      }
    });
    resumes.delete('/api/resumes/:id', async (request, reply) => {
      if (!options.resumeStorage) throw new HttpError(503, 'Resume uploads unavailable');
      if (!(await consumeRateLimit(request, `resume-delete:${request.ownerId!}`, 20, 60)))
        throw new HttpError(429, 'Too many requests');
      const { id } = identifier.parse(request.params);
      // deleteSettled is owner-scoped and answers false when no row matched,
      // so a foreign id and a nonexistent id share this one 404 and neither
      // reveals whether the resume exists.
      const deleted = await uploads.deleteSettled(request.ownerId!, id, async (record) => {
        if (record.bucket !== options.resumeStorage!.bucket || !record.objectVersion)
          throw new HttpError(409, 'Resume storage changed');
        await options.resumeStorage!.delete(
          {
            ownerId: record.ownerId,
            resumeId: record.id,
            sha256: record.sha256,
            bytes: record.bytes,
            contentType: record.contentType as 'application/pdf',
          },
          record.objectVersion,
          AbortSignal.timeout(15000),
        );
      });
      if (!deleted) throw new HttpError(404, 'Resume not found');
      return reply.code(204).send();
    });
  });
  // Per-user budget for authenticated read routes. The key is the user id from
  // the session, never from input, so a caller cannot choose the bucket. It is
  // not keyed by IP: `request.ip` can be the proxy address for every request,
  // which would turn an IP key into one limit shared by all readers.
  //
  // The limits are set well above the client's real polling rate: the Jobs page
  // polls /api/searches every 5 s (12 per minute) and /api/searches/:id every
  // 10 s while a run is active, and a user may have several tabs open. They
  // bound the damage from a runaway client or a stolen session; they are not a
  // tuning knob for normal use.
  const readBudget = async (request: FastifyRequest, bucket: string, limit: number) => {
    if (!(await consumeRateLimit(request, `${bucket}:${request.ownerId!}`, limit, 60)))
      throw new HttpError(429, 'Too many requests');
  };
  app.get('/api/profile', async (request) => {
    await readBudget(request, 'profile-read', 120);
    return (
      (await profiles.get(request.ownerId!)) ?? {
        revision: 0,
        profile: null,
        updatedAt: null,
        scheduledDiscoveryEnabled: false,
      }
    );
  });
  app.get('/api/profile/accessibility', async (request) => {
    await readBudget(request, 'profile-accessibility-read', 120);
    const saved = await profiles.get(request.ownerId!);
    return { reducedMotion: saved?.profile.accessibility?.reducedMotion === true };
  });
  app.get('/api/preparation', async (request) => {
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `preparation:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    return prepareProfile(await profiles.get(request.ownerId!));
  });
  // System-design practice (11.09) and deterministic application-answer
  // drafts (10.13). Rules-based only: no model call, no score, nothing
  // submitted on the candidate's behalf.
  app.get('/api/preparation/system-design', async (request) => {
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `system-design:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    return { exercises: SYSTEM_DESIGN_EXERCISES };
  });
  app.post(
    '/api/preparation/system-design/review',
    { bodyLimit: longTextBodyLimit },
    async (request) => {
      const input = z
        .object({ exerciseId: z.string().trim().min(1).max(60), answer: z.string().max(20000) })
        .strict()
        .parse(request.body);
      if (!(await consumeRateLimit(request, `system-design-review:${request.ownerId!}`, 30, 60)))
        throw new HttpError(429, 'Too many preparation requests');
      const exercise = getSystemDesignExercise(input.exerciseId);
      if (!exercise) throw new HttpError(404, 'Exercise not found');
      return reviewSystemDesignAnswer(exercise, input.answer);
    },
  );
  // Technical (11.07) and behavioral (11.08) preparation: deterministic
  // catalogue + rules-based STAR/rubric coverage review. No model call, no
  // score, nothing stored.
  app.get('/api/preparation/technical', async (request) => {
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `technical-prep:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    return { exercises: TECHNICAL_EXERCISES };
  });
  app.post(
    '/api/preparation/technical/review',
    { bodyLimit: longTextBodyLimit },
    async (request) => {
      const input = z
        .object({ exerciseId: z.string().trim().min(1).max(60), answer: z.string().max(20000) })
        .strict()
        .parse(request.body);
      if (!(await consumeRateLimit(request, `technical-prep-review:${request.ownerId!}`, 30, 60)))
        throw new HttpError(429, 'Too many preparation requests');
      const exercise = getTechnicalExercise(input.exerciseId);
      if (!exercise) throw new HttpError(404, 'Exercise not found');
      return reviewTechnicalAnswer(exercise, input.answer);
    },
  );
  app.get('/api/preparation/behavioral', async (request) => {
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `behavioral-prep:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    return { questions: BEHAVIORAL_QUESTIONS };
  });
  app.post(
    '/api/preparation/behavioral/review',
    { bodyLimit: longTextBodyLimit },
    async (request) => {
      const input = z
        .object({ questionId: z.string().trim().min(1).max(60), answer: z.string().max(20000) })
        .strict()
        .parse(request.body);
      if (!(await consumeRateLimit(request, `behavioral-prep-review:${request.ownerId!}`, 30, 60)))
        throw new HttpError(429, 'Too many preparation requests');
      const question = getBehavioralQuestion(input.questionId);
      if (!question) throw new HttpError(404, 'Question not found');
      return reviewBehavioralAnswer(question, input.answer);
    },
  );
  // Mock interview practice (11.10): deterministic ordered session from the
  // caller's own saved posting (owner-scoped, foreign lead is 404) or the
  // generic catalogue. No model call — the gateway stays disabled and an
  // AI-generated mock remains gated; answers are reviewed in memory only
  // and never stored. Practice coverage only, no employer prediction.
  const mockSessionFor = async (ownerId: string, leadId: string | undefined) => {
    if (!leadId) return buildMockInterviewSession(null);
    const lead = await leads.get(ownerId, leadId);
    if (!lead) throw new HttpError(404, 'Lead not found');
    const match = lead.data.match;
    return buildMockInterviewSession({
      leadId: lead.id,
      title: lead.data.title,
      company: lead.data.company,
      skillsAvailable: match !== null && match !== undefined,
      matchedSkills: match?.matchedSkills ?? [],
      missingSkills: match?.missingSkills ?? [],
      missingRequiredSkills: match?.missingRequiredSkills ?? [],
      missingPreferredSkills: match?.missingPreferredSkills ?? [],
    });
  };
  app.get('/api/preparation/mock-interview', async (request) => {
    const query = z.object({ leadId: z.string().uuid().optional() }).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `mock-interview:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    return mockSessionFor(request.ownerId!, query.leadId);
  });
  app.post(
    '/api/preparation/mock-interview/review',
    { bodyLimit: interviewBodyLimit },
    async (request) => {
      const input = z
        .object({
          leadId: z.string().uuid().optional(),
          answers: z
            .array(
              z
                .object({
                  questionId: z.string().trim().min(1).max(60),
                  answer: z.string().max(5000),
                })
                .strict(),
            )
            .max(8),
        })
        .strict()
        .parse(request.body);
      if (!(await consumeRateLimit(request, `mock-interview-review:${request.ownerId!}`, 30, 60)))
        throw new HttpError(429, 'Too many preparation requests');
      const session = await mockSessionFor(request.ownerId!, input.leadId);
      try {
        return reviewMockInterview(session, input.answers);
      } catch {
        throw new HttpError(400, 'Answers must match the practice session questions');
      }
    },
  );
  app.post('/api/application-answers/draft', async (request) => {
    const input = z
      .object({
        kind: z.enum(applicationAnswerKinds),
        jobTitle: z.string().trim().max(160).optional(),
        company: z.string().trim().max(160).optional(),
      })
      .strict()
      .parse(request.body);
    if (!(await consumeRateLimit(request, `answer-draft:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many draft requests');
    const record = await profiles.get(request.ownerId!);
    const profile = record?.profile;
    return draftApplicationAnswer(
      input.kind,
      {
        targetTitles: profile?.preferences.titles ?? [],
        techStack: profile?.preferences.techStack ?? [],
        yearsOfExperience: profile?.application.yearsOfExperience ?? null,
        availabilityStatus: profile?.application.availabilityStatus ?? null,
        noticePeriodDays: profile?.application.noticePeriodDays ?? null,
        location: null,
      },
      { title: input.jobTitle, company: input.company },
    );
  });
  // Deterministic resume builder (Stage 10). Stateless: the document arrives
  // in the body, nothing is stored, and every route sits behind the same
  // authenticated + CSRF hook as the profile routes. The shared per-user
  // budget covers the editor's debounced live preview plus on-demand
  // analysis, variant, cover-letter and export calls.
  const resumeBuilderBudget = async (request: FastifyRequest) => {
    if (!(await consumeRateLimit(request, `resume-builder:${request.ownerId!}`, 120, 60)))
      throw new HttpError(429, 'Too many resume builder requests');
  };
  app.post('/api/resume-builder/render', { bodyLimit: resumeBuilderBodyLimit }, async (request) => {
    await resumeBuilderBudget(request);
    const { document, templateId } = resumeBuilderRenderSchema.parse(request.body);
    return {
      templateId,
      templates: RESUME_TEMPLATES,
      html: renderResumeHtml(document, templateId),
      text: renderResumeText(document),
    };
  });
  app.post(
    '/api/resume-builder/analyze',
    { bodyLimit: resumeBuilderBodyLimit },
    async (request) => {
      await resumeBuilderBudget(request);
      const { document, jobText } = resumeBuilderAnalyzeSchema.parse(request.body);
      return {
        ats: analyzeResumeAts(document),
        keywords: jobText ? compareResumeKeywords(document, jobText) : null,
      };
    },
  );
  app.post(
    '/api/resume-builder/variant',
    { bodyLimit: resumeBuilderBodyLimit },
    async (request) => {
      await resumeBuilderBudget(request);
      const { document, jobText, templateId } = resumeBuilderVariantSchema.parse(request.body);
      const variant = buildJobResumeVariant(document, jobText);
      return {
        ...variant,
        templateId,
        html: renderResumeHtml(variant.document, templateId),
        text: renderResumeText(variant.document),
      };
    },
  );
  app.post(
    '/api/resume-builder/cover-letter',
    { bodyLimit: resumeBuilderBodyLimit },
    async (request) => {
      await resumeBuilderBudget(request);
      const { document, role, organization, jobText } = resumeBuilderCoverLetterSchema.parse(
        request.body,
      );
      return buildCoverLetter(document, { role, organization, jobText });
    },
  );
  // Bullet rewrite suggestion (10.07) with AI quota/cost status (10.14).
  // Authenticated + CSRF via the shared hook, rate-limited per candidate.
  // The gateway is disabled unless the API process was explicitly configured
  // (US$1 hard cap, zero-data-retention routing, deterministic fallback and
  // anti-invention checks live in @careerscope/core); with AI off this route
  // makes no provider call and returns the deterministic suggestion. The
  // bullet is processed in memory and never stored or logged, nothing in the
  // candidate's resume changes, and the response carries quota/cost status
  // only — no credential, model or config-issue details.
  app.post('/api/resume-builder/bullet-rewrite', async (request) => {
    const input = bulletRewriteSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `bullet-rewrite:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many bullet rewrite requests');
    // Per-user daily quota (10.14): one account may spend at most its
    // daily share of the shared hard cap. The request's worst-case cost
    // is reserved atomically before any provider call and settled to the
    // actual cost afterwards, so concurrent requests cannot each pass a
    // read-only check and collectively overspend the quota. Reservation
    // runs only when the gateway is enabled, so a disabled gateway still
    // writes and reads nothing; an account whose quota cannot cover the
    // reservation gets the deterministic suggestion with fallbackReason
    // budget-exhausted and no provider call.
    const usageDay = aiUsageDay(new Date());
    const query = (sql: string, params?: unknown[]) => database.pool.query(sql, params);
    let userSpentMicroUsd = 0;
    let quotaExhausted = false;
    let reservedMicroUsd = 0;
    let globalReservedMicroUsd = 0;
    // Settles (or refunds, with actual 0) both reservations, each
    // attempted independently (10.14): a failure settling one counter
    // must neither skip settling the other nor lose the response for a
    // call the provider already billed. Settlement is a delta, so a
    // failed settle is never retried blindly — an ambiguous failure
    // could have landed, and re-applying the delta would refund other
    // requests' reservations. The failed counter keeps its reservation
    // counted (fail-closed) and the failure is logged with the request
    // id only. Returns the per-user counter after settling, or null.
    const settleReservations = async (actualCostMicroUsd: number): Promise<number | null> => {
      let settledUserSpentMicroUsd: number | null = null;
      if (reservedMicroUsd > 0) {
        const amount = reservedMicroUsd;
        reservedMicroUsd = 0;
        try {
          settledUserSpentMicroUsd = await settleAiUserDailySpend(
            query,
            request.ownerId!,
            usageDay,
            amount,
            actualCostMicroUsd,
          );
        } catch {
          request.log.error(
            { requestId: request.id },
            'AI per-user reservation settle failed; reservation stays counted',
          );
        }
      }
      if (globalReservedMicroUsd > 0) {
        const amount = globalReservedMicroUsd;
        globalReservedMicroUsd = 0;
        try {
          await settleAiGlobalSpend(query, amount, actualCostMicroUsd);
        } catch {
          request.log.error(
            { requestId: request.id },
            'AI global reservation settle failed; reservation stays counted',
          );
        }
      }
      return settledUserSpentMicroUsd;
    };
    if (aiGateway.status().enabled) {
      const worstCaseMicroUsd = bulletRewriteWorstCaseMicroUsd(input.bullet, aiGateway);
      // Durable global cap (10.14): the configured budget is also reserved
      // atomically in PostgreSQL (ai_budget_counter, seeded from the ledger
      // by migration 0040), so a restart or a second API process cannot
      // reset or duplicate the in-process budget and overspend the cap.
      const globalCapMicroUsd =
        aiGateway.status().budget?.capMicroUsd ?? AI_GATEWAY_HARD_CAP_MICRO_USD;
      if (worstCaseMicroUsd === 0) {
        // No reservation can be taken (unusable bullet or zero prices);
        // report the recorded counter without reserving anything. A
        // zero-price call can still be billed by the provider and recorded
        // afterwards, so an already-exhausted daily quota must stop the
        // call here too — otherwise billed zero-price calls would keep
        // running past the per-user cap they already exhausted. An
        // unusable bullet makes no call either way and keeps its plain
        // deterministic result.
        userSpentMicroUsd = await readAiUserDailySpend(query, request.ownerId!, usageDay);
        if (
          (aiUserDailyQuota(userSpentMicroUsd).exhausted ||
            (await readAiGlobalSpend(query)) >= globalCapMicroUsd) &&
          deterministicBulletRewrite(input.bullet).suggestion !== null
        )
          quotaExhausted = true;
      } else {
        const reserved = await reserveAiUserDailySpend(
          query,
          request.ownerId!,
          usageDay,
          worstCaseMicroUsd,
        );
        if (reserved === null) {
          quotaExhausted = true;
          userSpentMicroUsd = await readAiUserDailySpend(query, request.ownerId!, usageDay);
        } else {
          reservedMicroUsd = worstCaseMicroUsd;
          userSpentMicroUsd = reserved;
          let globalReserved: number | null;
          try {
            globalReserved = await reserveAiGlobalSpend(
              query,
              globalCapMicroUsd,
              worstCaseMicroUsd,
            );
          } catch (error) {
            // The per-user reservation is already held: refund it before
            // surfacing the failure, or it would leak against the
            // account's daily quota with no provider call ever made.
            await settleReservations(0);
            throw error;
          }
          if (globalReserved === null) {
            // Global cap cannot cover this request: refund the per-user
            // reservation in full and make no provider call.
            await settleReservations(0);
            userSpentMicroUsd = await readAiUserDailySpend(query, request.ownerId!, usageDay);
            quotaExhausted = true;
          } else {
            globalReservedMicroUsd = worstCaseMicroUsd;
          }
        }
      }
    }
    let result;
    try {
      result = quotaExhausted
        ? {
            ...(await suggestBulletRewrite(input.bullet, createAiGatewayFromEnv({}))),
            fallbackReason: 'budget-exhausted' as const,
          }
        : await suggestBulletRewrite(input.bullet, aiGateway);
    } catch (error) {
      // Refund both reservations in full; nothing settled, nothing
      // billed through this route's accounting.
      await settleReservations(0);
      throw error;
    }
    const hadUserReservation = reservedMicroUsd > 0;
    const hadGlobalReservation = globalReservedMicroUsd > 0;
    const settled = await settleReservations(result.costMicroUsd);
    if (settled !== null) userSpentMicroUsd = settled;
    if (!hadGlobalReservation && aiGateway.status().enabled && result.costMicroUsd > 0) {
      await recordAiGlobalSpend(query, result.costMicroUsd).catch(() => null);
    }
    if (!hadUserReservation && aiGateway.status().enabled && result.costMicroUsd > 0) {
      // A zero worst case (zero-price model) reserved nothing, but the
      // provider still reported a billed cost: record it against the
      // per-user quota or repeated billed calls would never count there.
      const recorded = await recordAiUserDailySpend(
        query,
        request.ownerId!,
        usageDay,
        result.costMicroUsd,
      ).catch(() => null);
      if (recorded !== null) userSpentMicroUsd = recorded;
    }
    const userQuota = aiUserDailyQuota(userSpentMicroUsd);
    const status = aiGateway.status();
    return {
      suggestion: result.suggestion,
      source: result.source,
      fallbackReason: result.fallbackReason ?? null,
      changes: result.changes,
      requiresCandidateConfirmation: true,
      textStored: false,
      ai: {
        enabled: status.enabled,
        state: status.enabled ? 'enabled' : status.reason,
        requestCostMicroUsd: result.costMicroUsd,
        quota: {
          hardCapMicroUsd: AI_GATEWAY_HARD_CAP_MICRO_USD,
          configuredCapMicroUsd: status.budget?.capMicroUsd ?? null,
          spentMicroUsd: status.budget?.spentMicroUsd ?? null,
          remainingMicroUsd: status.budget?.remainingMicroUsd ?? null,
          scope: 'in-process',
          zeroDataRetentionRequired: true,
          userDaily: {
            capMicroUsd: userQuota.capMicroUsd,
            spentMicroUsd: userQuota.spentMicroUsd,
            remainingMicroUsd: userQuota.remainingMicroUsd,
            scope: 'per-user-daily',
          },
        },
      },
    };
  });
  // Direct role-variant PDF export (10.11): builds the same facts-only
  // job variant as /variant (existing facts reordered, nothing invented)
  // and renders that document with the deterministic PDF exporter, so the
  // candidate need not apply the variant to the editor first.
  app.post(
    '/api/resume-builder/variant/export.pdf',
    { bodyLimit: resumeBuilderBodyLimit },
    async (request, reply) => {
      await resumeBuilderBudget(request);
      const { document, jobText, templateId } = resumeBuilderVariantSchema.parse(request.body);
      const variant = buildJobResumeVariant(document, jobText);
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', 'attachment; filename="resume-job-version.pdf"')
        .send(Buffer.from(renderResumePdf(variant.document, templateId)));
    },
  );
  // Batch 130: personal portfolio export + LinkedIn profile review
  // checklist, both deterministic and stateless from the candidate's own
  // document. The portfolio is a single HTML file the candidate hosts
  // themselves; CareerScope does not publish it or access LinkedIn.
  app.post(
    '/api/resume-builder/portfolio',
    { bodyLimit: resumeBuilderBodyLimit },
    async (request, reply) => {
      await resumeBuilderBudget(request);
      const { document } = resumeBuilderAnalyzeSchema.parse(request.body);
      return reply
        .header('Content-Type', 'text/html; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="portfolio.html"')
        .send(renderPortfolioHtml(document));
    },
  );
  app.post(
    '/api/resume-builder/linkedin-checklist',
    { bodyLimit: resumeBuilderBodyLimit },
    async (request) => {
      await resumeBuilderBudget(request);
      const { document } = resumeBuilderAnalyzeSchema.parse(request.body);
      const items = linkedinProfileChecklist(document);
      return {
        items,
        doneCount: items.filter((item) => item.status === 'done').length,
        total: items.length,
        note: 'Derived only from your resume document. CareerScope does not access LinkedIn; compare your profile yourself and make any change there.',
      };
    },
  );
  app.post(
    '/api/resume-builder/export.pdf',
    { bodyLimit: resumeBuilderBodyLimit },
    async (request, reply) => {
      await resumeBuilderBudget(request);
      const { document, templateId } = resumeBuilderRenderSchema.parse(request.body);
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', 'attachment; filename="resume.pdf"')
        .send(Buffer.from(renderResumePdf(document, templateId)));
    },
  );
  // Saved builder versions (10.02): immutable, owner-scoped, append-only history.
  // Saving into an existing group appends the next version under an advisory lock;
  // a group id that belongs to another owner is indistinguishable from a new group
  // only in shape, never in data — the insert is always scoped to the caller and
  // the version sequence is computed inside the caller's own rows.
  const resumeBuilderDocumentColumns = `id, group_id AS "groupId", version, title,
    template_id AS "templateId", created_at AS "createdAt"`;
  app.get('/api/resume-builder/documents', async (request) => {
    await resumeBuilderBudget(request);
    const result = await database.pool.query(
      `SELECT ${resumeBuilderDocumentColumns} FROM resume_builder_documents
       WHERE owner_id = $1 ORDER BY created_at DESC, version DESC LIMIT 100`,
      [request.ownerId!],
    );
    return { items: result.rows };
  });
  app.post(
    '/api/resume-builder/documents',
    { bodyLimit: resumeBuilderBodyLimit },
    async (request, reply) => {
      await resumeBuilderBudget(request);
      const input = resumeBuilderSaveSchema.parse(request.body);
      const groupId = input.groupId ?? randomUUID();
      const title =
        input.title ??
        (input.document.headline
          ? // Slice by code point: the title bound counts characters, and a
            // UTF-16 slice can cut an astral character into a lone surrogate.
            [...`${input.document.fullName} — ${input.document.headline}`].slice(0, 160).join('')
          : input.document.fullName);
      const client = await database.pool.connect();
      let committed = false;
      try {
        await client.query('BEGIN');
        // Owner-scoped, not group-scoped: the saved-version limit below
        // counts every group the owner has, so concurrent saves into
        // different groups must serialise against each other or both can
        // pass the count check and exceed the limit. The same lock also
        // serialises the per-group version sequence computed on insert.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `resume-builder:${request.ownerId!}`,
        ]);
        const count = await client.query<{ total: string }>(
          'SELECT count(*)::text AS total FROM resume_builder_documents WHERE owner_id = $1',
          [request.ownerId!],
        );
        if (Number(count.rows[0]?.total ?? 0) >= 100)
          throw new HttpError(
            409,
            'Saved resume version limit reached. Delete an old version first.',
          );
        const created = await client.query(
          `INSERT INTO resume_builder_documents
           (id, owner_id, group_id, version, title, template_id, document)
         SELECT $1, $2, $3,
                COALESCE((SELECT max(version) FROM resume_builder_documents
                          WHERE owner_id = $2 AND group_id = $3), 0) + 1,
                $4, $5, $6::jsonb
         RETURNING ${resumeBuilderDocumentColumns}`,
          [
            randomUUID(),
            request.ownerId!,
            groupId,
            title,
            input.templateId,
            JSON.stringify(input.document),
          ],
        );
        await client.query('COMMIT');
        committed = true;
        return reply.code(201).send(created.rows[0]);
      } catch (error) {
        if (!committed) await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  );
  app.get('/api/resume-builder/documents/:id', async (request) => {
    await resumeBuilderBudget(request);
    const { id } = identifier.parse(request.params);
    const result = await database.pool.query(
      `SELECT ${resumeBuilderDocumentColumns}, document FROM resume_builder_documents
       WHERE owner_id = $1 AND id = $2`,
      [request.ownerId!, id],
    );
    if (!result.rows[0]) throw new HttpError(404, 'Saved resume version not found');
    return result.rows[0];
  });
  app.delete('/api/resume-builder/documents/:id', async (request, reply) => {
    await resumeBuilderBudget(request);
    const { id } = identifier.parse(request.params);
    const result = await database.pool.query(
      'DELETE FROM resume_builder_documents WHERE owner_id = $1 AND id = $2',
      [request.ownerId!, id],
    );
    if (!result.rowCount) throw new HttpError(404, 'Saved resume version not found');
    return reply.code(204).send();
  });
  // Career insights (15.11/15.12): aggregates over the caller's own saved leads
  // only. Salary figures stay in their disclosed currency, missing skills are
  // counted from stored match evidence, and the response states plainly that
  // this is a workspace summary, never a market benchmark.
  app.get('/api/insights', async (request) => {
    await readBudget(request, 'insights-read', 60);
    const result = await database.pool.query<{
      status: string;
      salary: unknown;
      missingSkills: unknown;
      totalLeads: string;
    }>(
      `SELECT status,
              data->'salary' AS salary,
              data->'match'->'missingSkills' AS "missingSkills",
              count(*) OVER ()::text AS "totalLeads"
       FROM saved_leads WHERE owner_id = $1
       ORDER BY created_at DESC, id DESC LIMIT 500`,
      [request.ownerId!],
    );
    const emptySalary: Salary = {
      min: null,
      max: null,
      currency: null,
      period: null,
      annualMin: null,
      annualMax: null,
      raw: null,
    };
    // Stored salary JSON is re-validated, never cast: a malformed row counts
    // as undisclosed instead of feeding strings or invented figures into the
    // disclosed-salary summary. Partial, because legacy rows may simply lack
    // fields a current row always carries; present fields must still be the
    // right type.
    const postings = result.rows.map((row) => {
      const salary = salarySchema.partial().safeParse(row.salary);
      return {
        salary: salary.success ? { ...emptySalary, ...salary.data } : emptySalary,
        missingSkills: Array.isArray(row.missingSkills)
          ? row.missingSkills.filter((skill): skill is string => typeof skill === 'string')
          : [],
      };
    });
    const totalLeads = Number(result.rows[0]?.totalLeads ?? 0);
    return {
      insights: careerInsights({
        applications: result.rows.map((row) => ({ status: row.status })),
        postings,
      }),
      skillGaps: skillGapSummary(postings),
      sampledLeads: result.rows.length,
      // The sample is the 500 most recent leads; say so when older leads
      // exist instead of presenting a partial funnel as the whole pipeline.
      totalLeads,
      truncated: totalLeads > result.rows.length,
    };
  });
  app.put('/api/profile', { bodyLimit: profileBodyLimit }, async (request) => {
    if (!(await consumeRateLimit(request, `profile:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many profile updates');
    let profilePayload: unknown = request.body;
    const resumeSource = z
      .object({
        profile: z
          .object({
            resumeId: z.string().uuid().nullable(),
            resumeImportFields: resumeImportFieldsSchema,
          })
          .passthrough(),
      })
      .passthrough()
      .safeParse(request.body);
    if (resumeSource.success && resumeSource.data.profile.resumeId) {
      const existing = await profiles.get(request.ownerId!);
      const resumeId = resumeSource.data.profile.resumeId;
      const upload = await uploads.get(request.ownerId!, resumeId);
      const parsed = await uploads.result(request.ownerId!, resumeId);
      if (!upload || parsed?.status !== 'parsed') {
        if (resumeId !== existing?.profile.resumeId)
          throw new HttpError(409, 'The selected resume is no longer available for review');
        // Retain the candidate's profile values while dropping stale, unverified source metadata.
        profilePayload = {
          ...(request.body as Record<string, unknown>),
          profile: {
            ...resumeSource.data.profile,
            resumeId: null,
            resumeImportFields: [],
          },
        };
      }
    }
    return profiles.save(request.ownerId!, profilePayload);
  });
  // A separate endpoint from PUT /api/profile on purpose: enabling or disabling
  // unattended discovery is not an edit to the revisioned profile data, so it
  // must not be blocked by, or consume, a profile revision.
  app.put('/api/profile/scheduled-discovery', async (request) => {
    if (!(await consumeRateLimit(request, `profile:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many profile updates');
    const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(request.body);
    const scheduledDiscoveryEnabled = await profiles.setScheduledDiscoveryEnabled(
      request.ownerId!,
      enabled,
    );
    return { scheduledDiscoveryEnabled };
  });
  // Verification claims (3.14) and visibility (3.15). Owner comes only from
  // the session; every route here sits behind the authenticated hook, so
  // there is no public or recruiter read path. Claims are always returned as
  // claimed-unverified and visibility only ever as private.
  app.get('/api/profile/verification-claims', async (request) => {
    await readBudget(request, 'profile-claims-read', 120);
    return { claims: await profiles.listVerificationClaims(request.ownerId!) };
  });
  app.post('/api/profile/verification-claims', async (request, reply) => {
    if (!(await consumeRateLimit(request, `profile-claims:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many profile updates');
    const claim = await profiles.addVerificationClaim(request.ownerId!, request.body);
    return reply.code(201).send({ claim });
  });
  app.put('/api/profile/verification-claims/:id', async (request) => {
    if (!(await consumeRateLimit(request, `profile-claims:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many profile updates');
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(request.params);
    const claim = await profiles.updateVerificationClaim(request.ownerId!, id, request.body);
    if (!claim) throw new HttpError(404, 'Verification claim not found');
    return { claim };
  });
  app.delete('/api/profile/verification-claims/:id', async (request, reply) => {
    if (!(await consumeRateLimit(request, `profile-claims:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many profile updates');
    const { id } = z.object({ id: z.string().uuid() }).strict().parse(request.params);
    if (!(await profiles.deleteVerificationClaim(request.ownerId!, id)))
      throw new HttpError(404, 'Verification claim not found');
    return reply.code(204).send();
  });
  app.get('/api/profile/visibility', async (request) => {
    await readBudget(request, 'profile-visibility-read', 120);
    return profiles.getVisibility(request.ownerId!);
  });
  app.put('/api/profile/visibility', async (request) => {
    if (!(await consumeRateLimit(request, `profile-visibility:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many profile updates');
    return profiles.setVisibility(request.ownerId!, request.body);
  });
  // Market evidence. Read-only and user-scoped, derived entirely from what this
  // user's own searches have already seen: no shared corpus, no other user's
  // data, nothing inferred.
  app.get('/api/market/postings', async (request) => {
    await readBudget(request, 'market-read', 120);
    const query = request.query as Record<string, unknown>;
    return { entries: await market.stalePostings(request.ownerId!, { limit: query.limit }) };
  });

  app.get('/api/market/postings/:fingerprint', async (request) => {
    await readBudget(request, 'market-read', 120);
    const { fingerprint } = z
      .object({ fingerprint: z.string().min(1).max(256) })
      .parse(request.params);
    const evidence = await market.posting(request.ownerId!, fingerprint);
    if (!evidence) throw new HttpError(404, 'No sightings recorded for this posting');
    return evidence;
  });

  app.get('/api/market/trends', async (request) => {
    await readBudget(request, 'market-read', 120);
    const query = request.query as Record<string, unknown>;
    return market.trends(request.ownerId!, { weeks: query.weeks });
  });

  // Workspace-only salary summary (15.09): disclosed annual figures from
  // the caller's own saved leads and search-collected postings, grouped
  // per currency with small groups suppressed. Labelled workspace-only;
  // never a market benchmark, never converted, never estimated.
  app.get('/api/market/benchmarks', async (request) => {
    await readBudget(request, 'market-read', 120);
    return market.salaryBenchmarks(request.ownerId!);
  });

  app.get('/api/market/companies', async (request) => {
    await readBudget(request, 'market-read', 120);
    const query = request.query as Record<string, unknown>;
    return { entries: await market.companies(request.ownerId!, { limit: query.limit }) };
  });

  app.get('/api/pipeline', async (request) => {
    await readBudget(request, 'market-read', 120);
    return market.pipeline(request.ownerId!);
  });

  app.get('/api/pipeline/stalled', async (request) => {
    await readBudget(request, 'market-read', 120);
    const query = request.query as Record<string, unknown>;
    return {
      entries: await market.stalled(request.ownerId!, { days: query.days, limit: query.limit }),
    };
  });

  app.get('/api/pipeline/analytics', async (request) => {
    await readBudget(request, 'market-read', 120);
    return market.analytics(request.ownerId!);
  });

  // Custom application stages (9.05): owner-defined pipeline labels over
  // the built-in statuses. Creating, deleting and assigning stages never
  // changes a lead's built-in status or application evidence; deleting a
  // stage unassigns its leads. Everything is owner-scoped — another
  // owner's stage or lead is a plain 404.
  app.get('/api/application-stages', async (request) => {
    await readBudget(request, 'leads-read', 240);
    const result = await database.pool.query<{
      id: string;
      name: string;
      position: number;
      leadCount: string;
      createdAt: Date;
    }>(
      `SELECT stage.id, stage.name, stage.position,
              (SELECT count(*) FROM saved_leads lead
               WHERE lead.custom_stage_id = stage.id
                 AND lead.owner_id = stage.owner_id)::text AS "leadCount",
              stage.created_at AS "createdAt"
       FROM application_stages stage WHERE stage.owner_id = $1
       ORDER BY stage.position ASC, stage.created_at ASC, stage.id ASC
       LIMIT ${maxCustomApplicationStages}`,
      [request.ownerId!],
    );
    return {
      items: result.rows.map((row) => ({ ...row, leadCount: Number(row.leadCount) })),
    };
  });
  app.post('/api/application-stages', async (request, reply) => {
    const input = z
      .object({ name: z.string().max(80) })
      .strict()
      .parse(request.body);
    if (!(await consumeRateLimit(request, `leads:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many lead updates');
    const name = normalizeCustomStageName(input.name);
    if (!name)
      throw new HttpError(
        400,
        'Stage name must be 1-40 characters and cannot match a built-in status',
      );
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [request.ownerId!]);
      const existing = await client.query<{
        count: string;
        duplicate: boolean;
        nextPosition: number;
      }>(
        `SELECT count(*)::text AS count,
                bool_or(lower(btrim(name)) = lower($2)) AS duplicate,
                COALESCE(max(position), -1) + 1 AS "nextPosition"
         FROM application_stages WHERE owner_id = $1`,
        [request.ownerId!, name],
      );
      if (existing.rows[0]?.duplicate)
        throw new HttpError(409, 'A stage with this name already exists');
      const count = Number(existing.rows[0]?.count ?? 0);
      if (count >= maxCustomApplicationStages)
        throw new HttpError(409, 'You have reached the custom stage limit');
      const id = randomUUID();
      const created = await client.query<{
        id: string;
        name: string;
        position: number;
        createdAt: Date;
      }>(
        `INSERT INTO application_stages (id, owner_id, name, position)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, position, created_at AS "createdAt"`,
        // After the current maximum, not the row count: deleting a stage
        // leaves a gap, and the count would reuse a live stage's position.
        [id, request.ownerId!, name, existing.rows[0]?.nextPosition ?? count],
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send({ ...created.rows[0], leadCount: 0 });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.delete('/api/application-stages/:id', async (request) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `leads:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many lead updates');
    const result = await database.pool.query(
      'DELETE FROM application_stages WHERE id = $1 AND owner_id = $2',
      [id, request.ownerId!],
    );
    if (!result.rowCount) throw new HttpError(404, 'Stage not found');
    return { id, removed: true as const };
  });
  app.put('/api/leads/:id/custom-stage', async (request) => {
    const { id } = identifier.parse(request.params);
    const input = z
      .object({ customStageId: z.string().uuid().nullable() })
      .strict()
      .parse(request.body);
    if (!(await consumeRateLimit(request, `leads:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many lead updates');
    // One statement: the stage-ownership check is part of the update, so a
    // stage deleted between a separate check and the write cannot turn this
    // into a foreign-key 500, and another owner's stage is never assignable.
    const updated = await database.pool.query(
      `UPDATE saved_leads SET custom_stage_id = $3, updated_at = now()
       WHERE owner_id = $1 AND id = $2
         AND ($3::uuid IS NULL OR EXISTS (
           SELECT 1 FROM application_stages stage
           WHERE stage.id = $3 AND stage.owner_id = $1
         ))`,
      [request.ownerId!, id, input.customStageId],
    );
    if (!updated.rowCount) {
      const lead = await database.pool.query(
        'SELECT id FROM saved_leads WHERE owner_id = $1 AND id = $2',
        [request.ownerId!, id],
      );
      throw new HttpError(404, lead.rows[0] ? 'Stage not found' : 'Lead not found');
    }
    const lead = await leads.get(request.ownerId!, id);
    if (!lead) throw new HttpError(404, 'Lead not found');
    return lead;
  });
  app.get('/api/leads', async (request) => {
    await readBudget(request, 'leads-read', 240);
    return leads.list(request.ownerId!, request.query);
  });
  app.post('/api/leads', async (request) => {
    if (!(await consumeRateLimit(request, `leads:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many lead updates');
    const lead = await leads.save(request.ownerId!, request.body);
    if (!lead) throw new HttpError(404, 'Completed job not found');
    return lead;
  });
  // Batch 128 manual clipper: candidate-entered title/company/link only.
  // Saving does not fetch or scrape the pasted page.
  app.post('/api/leads/manual', { bodyLimit: longTextBodyLimit }, async (request) => {
    if (!(await consumeRateLimit(request, `leads:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many lead updates');
    return leads.saveManual(request.ownerId!, request.body);
  });
  // 9.02 bulk archive: registered ahead of the /api/leads/:id routes so the
  // literal path part can never be read as a lead id. Only the caller's saved
  // leads archive; the rest are reported skipped.
  app.post('/api/leads/bulk-archive', async (request) => {
    if (!(await consumeRateLimit(request, `leads:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many lead updates');
    return leads.bulkArchive(request.ownerId!, request.body);
  });
  app.get('/api/leads/by-job/:jobId', async (request) => {
    await readBudget(request, 'leads-read', 240);
    const { jobId } = jobIdentifier.parse(request.params);
    return { lead: await leads.getByJob(request.ownerId!, jobId) };
  });
  app.get('/api/leads/:id', async (request) => {
    await readBudget(request, 'leads-read', 240);
    const { id } = identifier.parse(request.params);
    const lead = await leads.get(request.ownerId!, id);
    if (!lead) throw new HttpError(404, 'Lead not found');
    return lead;
  });
  app.get('/api/leads/:id/possible-duplicates', async (request) => {
    await readBudget(request, 'leads-read', 240);
    const { id } = identifier.parse(request.params);
    const entries = await leads.possibleDuplicateApplications(request.ownerId!, id);
    if (!entries) throw new HttpError(404, 'Lead not found');
    return { entries };
  });
  app.get('/api/applications/export', async (request, reply) => {
    if (!(await consumeRateLimit(request, `applications-export:${request.ownerId!}`, 5, 60)))
      throw new HttpError(429, 'Too many exports');
    // 9.08: default scope is application statuses (unchanged); scope=all
    // exports the whole owner pipeline including saved/archived leads.
    const scope = (request.query as Record<string, unknown>).scope;
    if (scope !== undefined && scope !== 'applications' && scope !== 'all')
      throw new HttpError(400, 'Export scope must be applications or all');
    const applications = await leads.listLeadsForExport(
      request.ownerId!,
      scope === 'all' ? 'all' : 'applications',
    );
    return reply
      .header('Cache-Control', 'private, no-store')
      .header(
        'Content-Disposition',
        `attachment; filename="careerscope-${scope === 'all' ? 'leads' : 'applications'}.csv"`,
      )
      .type('text/csv; charset=utf-8')
      .send(applicationsCsv(applications));
  });
  app.get('/api/leads/:id/history', async (request) => {
    await readBudget(request, 'leads-read', 240);
    const { id } = identifier.parse(request.params);
    const history = await leads.history(request.ownerId!, id, request.query);
    if (!history) throw new HttpError(404, 'Lead not found');
    return history;
  });
  app.put('/api/leads/:id', { bodyLimit: longTextBodyLimit }, async (request) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `leads:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many lead updates');
    const lead = await leads.update(request.ownerId!, id, request.body);
    if (!lead) throw new HttpError(404, 'Lead not found');
    return lead;
  });
  // Stage 9.09: the candidate records an employer acknowledgement they
  // received. CareerScope does not ingest employer/ATS acknowledgements;
  // the record is the candidate's report, kept separate from their
  // application evidence, and only an application-status lead can carry it.
  app.post('/api/leads/:id/acknowledgement', async (request) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `leads:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many lead updates');
    const lead = await leads.recordAcknowledgement(request.ownerId!, id, request.body);
    if (!lead) throw new HttpError(404, 'Lead not found');
    return lead;
  });
  // Candidate-approved status updates from pasted text (12.16): the
  // candidate pastes application email text, a deterministic classifier
  // proposes a status, and only the candidate's explicit approval moves
  // the lead. No mailbox is read, nothing is applied anywhere, and the
  // pasted text is never stored — only its classification, matched
  // signals, hash and length.
  app.post(
    '/api/leads/:id/status-proposals',
    { bodyLimit: longTextBodyLimit },
    async (request, reply) => {
      const { id } = identifier.parse(request.params);
      if (!(await consumeRateLimit(request, `lead-status-proposals:${request.ownerId!}`, 30, 3600)))
        throw new HttpError(429, 'Too many status suggestions');
      const proposal = await leads.createStatusProposal(request.ownerId!, id, request.body);
      if (!proposal) throw new HttpError(404, 'Lead not found');
      return reply.code(201).send(proposal);
    },
  );
  app.get('/api/leads/:id/status-proposals', async (request) => {
    await readBudget(request, 'leads-read', 240);
    const { id } = identifier.parse(request.params);
    const proposals = await leads.listStatusProposals(request.ownerId!, id);
    if (!proposals) throw new HttpError(404, 'Lead not found');
    return proposals;
  });
  app.post('/api/leads/:id/status-proposals/:proposalId/decision', async (request) => {
    const { id, proposalId } = z
      .object({ id: z.string().uuid(), proposalId: z.string().uuid() })
      .parse(request.params);
    if (!(await consumeRateLimit(request, `lead-status-proposals:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many status suggestions');
    const result = await leads.decideStatusProposal(request.ownerId!, id, proposalId, request.body);
    if (!result) throw new HttpError(404, 'Lead not found');
    return result;
  });
  // Job-specific interview questions (11.06): deterministic practice
  // questions from the caller's own saved posting only (title, company and
  // the recorded matched/missing skills). No model call, no employer facts
  // beyond the saved snapshot, nothing stored.
  app.get('/api/leads/:id/interview-questions', async (request) => {
    const { id } = identifier.parse(request.params);
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `job-questions:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    const lead = await leads.get(request.ownerId!, id);
    if (!lead) throw new HttpError(404, 'Lead not found');
    const match = lead.data.match;
    return jobInterviewQuestions({
      leadId: lead.id,
      title: lead.data.title,
      company: lead.data.company,
      skillsAvailable: match !== null && match !== undefined,
      matchedSkills: match?.matchedSkills ?? [],
      missingSkills: match?.missingSkills ?? [],
      missingRequiredSkills: match?.missingRequiredSkills ?? [],
      missingPreferredSkills: match?.missingPreferredSkills ?? [],
    });
  });
  app.get('/api/leads/:id/interviews', async (request) => {
    await readBudget(request, 'interviews-read', 120);
    const { id } = identifier.parse(request.params);
    const items = await interviews.listForLead(request.ownerId!, id);
    if (!items) throw new HttpError(404, 'Application not found');
    return { items };
  });
  app.post('/api/leads/:id/interviews', { bodyLimit: interviewBodyLimit }, async (request) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `interviews:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many interview updates');
    const round = await interviews.create(request.ownerId!, id, request.body);
    if (!round) throw new HttpError(404, 'Application not found');
    return round;
  });
  app.put('/api/interviews/:id', { bodyLimit: interviewBodyLimit }, async (request) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `interviews:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many interview updates');
    const round = await interviews.update(request.ownerId!, id, request.body);
    if (!round) throw new HttpError(404, 'Interview round not found');
    return round;
  });
  // Stage 11.13: consent-based calendar export. Download only — no invites are
  // sent and no calendar account is connected or synced.
  app.get('/api/interviews/calendar.ics', async (request, reply) => {
    await readBudget(request, 'interviews-calendar', 30);
    const { rounds, truncated } = await interviews.listAll(request.ownerId!);
    return (
      reply
        .header('content-type', 'text/calendar; charset=utf-8')
        .header('content-disposition', 'attachment; filename="careerscope-interviews.ics"')
        // Never silent about a bounded export: upcoming rounds are always
        // included first, and this header says when older rounds were left out.
        .header('x-careerscope-truncated', truncated ? 'true' : 'false')
        .send(buildInterviewCalendar(rounds, new Date()))
    );
  });
  app.get('/api/notifications', async (request) => {
    await readBudget(request, 'notifications-read', 120);
    return notifications.list(request.ownerId!);
  });
  app.get('/api/notifications/preferences', async (request) => {
    await readBudget(request, 'notification-preferences-read', 60);
    return notificationPreferencesResponse(await notifications.preferences(request.ownerId!));
  });
  app.put('/api/notifications/preferences', async (request) => {
    const input = notificationPreferencesUpdateSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `notification-preferences:${request.ownerId!}`, 20, 60)))
      throw new HttpError(429, 'Too many notification preference updates');
    return notificationPreferencesResponse(
      await notifications.updatePreferences(request.ownerId!, input),
    );
  });
  app.put('/api/notifications/:id/read', async (request, reply) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `notifications:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many notification updates');
    if (!(await notifications.markRead(request.ownerId!, id)))
      throw new HttpError(404, 'Notification not found');
    return reply.code(204).send();
  });
  app.get('/api/job-sources', async (request) => {
    await readBudget(request, 'job-sources-read', 120);
    const sourcePermitted = options.sourcePermitted ?? isJobSourcePermittedForCandidateDiscovery;
    return {
      items: LAUNCH_JOB_SOURCE_CANDIDATES.map((source) => {
        const available = sourcePermitted(source);
        return {
          id: source,
          label: SOURCE_LABELS[source],
          available,
          unavailableReason: available ? null : JOB_SOURCE_PERMISSION_PENDING_MESSAGE,
        };
      }),
    };
  });
  app.post('/api/searches', async (request, reply) => {
    if (!(await consumeRateLimit(request, `search:${request.ownerId!}`, 10, 60)))
      throw new HttpError(429, 'Too many searches');
    const searchInput = createSearchSchema.parse(request.body);
    if (
      searchInput.sources.some(
        (source) => !(options.sourcePermitted ?? isJobSourcePermittedForCandidateDiscovery)(source),
      )
    )
      throw new HttpError(503, JOB_SOURCE_PERMISSION_PENDING_MESSAGE);
    const search = await database.createSearch(
      request.ownerId!,
      idempotencyKey.parse(request.headers['idempotency-key']),
      searchInput,
    );
    // Links the run to the request that created it for end-to-end tracing.
    request.log.info(
      { requestId: request.id, runId: search.id, status: search.status },
      'Search run created',
    );
    return reply.code(202).send({ runId: search.id, status: search.status });
  });
  app.get('/api/searches', async (request) => {
    await readBudget(request, 'searches-read', 240);
    const result = await database.pool.query<{
      id: string;
      request: unknown;
      status: string;
      createdAt: Date;
      sourceOutcomes: unknown;
      totalRuns: string;
    }>(
      `SELECT id, request, status, created_at AS "createdAt", source_outcomes AS "sourceOutcomes",
              count(*) OVER ()::text AS "totalRuns"
      FROM search_runs WHERE owner_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [request.ownerId],
    );
    const totalRuns = Number(result.rows[0]?.totalRuns ?? 0);
    return {
      items: result.rows.map(({ sourceOutcomes, totalRuns: _totalRuns, ...run }) => {
        const parsed = sourceOutcomesSchema.safeParse(sourceOutcomes);
        return { ...run, sourceOutcomes: parsed.success ? parsed.data : null };
      }),
      // History is bounded to the 50 newest runs; say so instead of
      // presenting a partial history as the whole of it. Older runs stay
      // reachable by id and removable through clear-history.
      totalRuns,
      truncated: totalRuns > result.rows.length,
    };
  });
  app.put('/api/search-jobs/:id/feedback', async (request, reply) => {
    if (!(await consumeRateLimit(request, `job-feedback:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many feedback updates');
    const { id } = identifier.parse(request.params);
    const { reason } = jobFeedbackSchema.parse(request.body);
    // Candidate reporting (6.10): a suspicious-posting report also opens a
    // moderation case, in the same transaction as the feedback write, so a
    // report can never be recorded without reaching the moderator queue
    // (or the reverse). The case subject is the posting fingerprint, the
    // identifier moderator hide/restore already filters on. One open case
    // per reporter and posting: repeat reports are idempotent, while a
    // report after a moderator decision opens a fresh case. A report alone
    // never hides the posting or changes application status; only a
    // moderator decision does. Other reasons stay personal signals.
    const reportedForReview = jobFeedbackOpensModerationCase(reason);
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const result = await client.query<{ reason: string; fingerprint: string }>(
        `WITH owned AS (
           SELECT owner_id, id, fingerprint FROM search_jobs
           WHERE owner_id = $2 AND id = $4
         ), saved AS (
           INSERT INTO job_feedback (id, owner_id, job_id, reason)
           SELECT $1, owner_id, id, $3 FROM owned
           ON CONFLICT (owner_id, job_id) DO UPDATE
           SET reason = EXCLUDED.reason, updated_at = now()
           RETURNING reason
         )
         SELECT saved.reason, owned.fingerprint FROM saved, owned`,
        [randomUUID(), request.ownerId, reason, id],
      );
      if (!result.rowCount) throw new HttpError(404, 'Job not found');
      if (reportedForReview) {
        await client.query(
          `INSERT INTO moderation_cases (id, reporter_id, subject_type, subject_id, reason, details)
           SELECT $1, $2, 'job', $3, 'suspicious', ''
           WHERE NOT EXISTS (
             SELECT 1 FROM moderation_cases
             WHERE reporter_id = $2 AND subject_type = 'job' AND subject_id = $3
               AND reason = 'suspicious'
               AND status IN ('open', 'in_review', 'appealed')
           )`,
          [randomUUID(), request.ownerId, result.rows[0]!.fingerprint],
        );
      }
      await client.query('COMMIT');
      committed = true;
      return reply.code(200).send({ reason: result.rows[0]!.reason, reportedForReview });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/searches/:id/cancel', async (request) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `cancel:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many cancellations');
    const search = await database.cancelSearch(request.ownerId!, id);
    if (!search) throw new HttpError(404, 'Search not found');
    return { runId: search.id, status: search.status };
  });
  // Stage 8.05 search-history delete/clear. Owner-scoped; a queued/running
  // run is a 409 (cancel first), clear removes only settled runs and keeps
  // active ones. Saved leads keep their own snapshot and are never removed.
  app.delete('/api/searches/:id', async (request, reply) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `search-delete:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many search deletions');
    if (!(await database.deleteSearch(request.ownerId!, id)))
      throw new HttpError(404, 'Search not found');
    return reply.code(204).send();
  });
  app.delete('/api/searches', async (request) => {
    if (!(await consumeRateLimit(request, `search-delete:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many search deletions');
    return { deleted: await database.clearSearchHistory(request.ownerId!) };
  });
  app.get('/api/searches/:id/export', async (request, reply) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `export:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many exports');
    const search = await database.getSearch(request.ownerId!, id);
    if (!search) throw new HttpError(404, 'Search not found');
    if (!['completed', 'partial'].includes(search.status))
      throw new HttpError(409, 'Search is not complete');
    const jobs = await database.pool.query(
      `SELECT data FROM search_jobs WHERE owner_id = $1 AND run_id = $2
         AND NOT EXISTS (
           SELECT 1 FROM moderated_subjects hidden
           WHERE hidden.subject_type = 'job' AND hidden.subject_id = search_jobs.fingerprint
         )
       ORDER BY CASE
                  WHEN data->'match' IS NULL OR data->'match' = 'null'::jsonb THEN 2
                  WHEN data->'match'->>'excludedReason' IS NOT NULL THEN 1
                  ELSE 0
                END,
                COALESCE(
                  (data->'match'->'ranking'->>'hybridScore')::double precision,
                  (data->'match'->>'score')::double precision
                ) DESC NULLS LAST,
                id LIMIT 100`,
      [request.ownerId, id],
    );
    return reply
      .header('Content-Disposition', `attachment; filename="careerscope-search-${id}.json"`)
      .type('application/json; charset=utf-8')
      .send({
        schemaVersion: 1,
        runId: id,
        status: search.status,
        sourceOutcomes: search.sourceOutcomes
          ? sourceOutcomesSchema.parse(search.sourceOutcomes)
          : null,
        request: createSearchSchema.parse(search.request),
        jobs: jobs.rows.map((row) => {
          const { matchingInput: _privateMatchingInput, ...publicJob } = row.data;
          return collectedJobReadSchema.parse(publicJob);
        }),
      });
  });
  app.get('/api/searches/:id/events', async (request, reply) => {
    const { id } = identifier.parse(request.params);
    const query = z.object({ after: eventCursor.optional() }).strict().parse(request.query);
    let cursor = eventCursor.parse(request.headers['last-event-id'] ?? query.after ?? '0');
    const ownerId = request.ownerId!;
    // The budget check comes before any database work, so a caller over budget
    // costs no queries. Parsing stays above it so malformed input is always a
    // 400 rather than a 429 that depends on how often the client retried.
    if (!(await consumeRateLimit(request, `events:${ownerId}`, 30, 60)))
      throw new HttpError(429, 'Too many event streams');
    // Checked before the search lookup and the cursor queries, so a caller at the cap costs no queries.
    if (streamCapReached(ownerId)) throw new HttpError(429, 'Too many event streams');
    const initialSearch = await database.getSearch(ownerId, id);
    if (!initialSearch) throw new HttpError(404, 'Search not found');
    // A cursor that predates the retained window means the client missed events,
    // which is recoverable by resynchronising rather than a client error.
    let resynchronise = false;
    let retainedFrom: string | null = null;
    let latestCursor: string | null = null;
    if (cursor !== '0') {
      const known = await database.pool.query<{ retained: string | null }>(
        `SELECT
           (SELECT min(sequence)::text FROM run_events WHERE owner_id = $1 AND run_id = $2)
             AS retained,
           (SELECT max(sequence)::text FROM run_events WHERE owner_id = $1 AND run_id = $2)
             AS latest,
           EXISTS (
             SELECT 1 FROM run_events
             WHERE owner_id = $1 AND run_id = $2 AND sequence = $3::bigint
           ) AS present`,
        [ownerId, id, cursor],
      );
      const row = known.rows[0] as unknown as {
        retained: string | null;
        latest: string | null;
        present: boolean;
      };
      if (!row?.present) {
        // No retained events at all also means the cursor expired: refusing it
        // would strand a client whose history was pruned entirely.
        if (!row?.retained || BigInt(cursor) < BigInt(row.retained)) {
          resynchronise = true;
          retainedFrom = row?.retained ?? null;
          latestCursor = row?.latest ?? null;
          cursor = '0';
        } else {
          throw new HttpError(400, 'Invalid event cursor');
        }
      }
    }
    // Checked again because the awaits above can let concurrent requests fill the cap.
    if (streamCapReached(ownerId)) throw new HttpError(429, 'Too many event streams');
    const controller = new AbortController();
    streams.set(controller, ownerId);
    // Bounds how long one stream lives; the client reconnects with Last-Event-ID after the `retry` delay.
    const timer = setTimeout(() => controller.abort(), 25_000);
    const close = () => controller.abort();
    const cleanup = () => {
      controller.abort();
      clearTimeout(timer);
      streams.delete(controller);
      reply.raw.off('close', close);
    };
    reply.raw.once('close', close);
    const body = Readable.from(
      (async function* () {
        try {
          yield 'retry: 2000\n\n';
          if (resynchronise) {
            yield 'event: reset\ndata: {"reason":"cursor-expired"}\n\n';
            // Replay beyond the retained window (8.08): a snapshot of the
            // run state plus the retained window bounds, then the retained
            // events replay from the start below, so the client can
            // resynchronise honestly instead of guessing what it missed.
            yield `event: snapshot\ndata: ${JSON.stringify({
              reason: 'cursor-expired',
              status: initialSearch.status,
              retainedFrom,
              latestCursor,
            })}\n\n`;
          }
          while (!controller.signal.aborted) {
            const session = await auth.session(request.cookies[sessionCookie]);
            if (!session || session.ownerId !== ownerId) {
              yield 'event: session-expired\ndata: {}\n\n';
              break;
            }
            const events = await database.pool.query<{
              cursor: string;
              type: string;
              createdAt: Date;
              detail: unknown;
            }>(
              `SELECT sequence::text AS cursor, type, created_at AS "createdAt", detail FROM run_events
             WHERE owner_id = $1 AND run_id = $2 AND sequence > $3::bigint ORDER BY sequence LIMIT 50`,
              [ownerId, id, cursor],
            );
            controller.signal.throwIfAborted();
            for (const event of events.rows) {
              cursor = event.cursor;
              // Per-source progress (8.06): the stored detail is re-validated
              // on read; legacy or malformed detail streams as null
              // (unknown), never as an invented state.
              const { detail, ...progressEvent } = event;
              yield `id: ${cursor}\nevent: progress\ndata: ${JSON.stringify({
                ...progressEvent,
                sourceProgress: parseSourceProgressDetail(detail),
              })}\n\n`;
              if (
                ['SearchCompleted', 'SearchPartial', 'SearchFailed', 'SearchCancelled'].includes(
                  event.type,
                )
              ) {
                yield 'event: settled\ndata: {}\n\n';
                return;
              }
            }
            if (events.rows.length === 50) continue;
            const search = await database.getSearch(ownerId, id);
            if (!search) break;
            if (
              ['completed', 'partial', 'failed', 'cancelled'].includes(search.status) &&
              !events.rows.length
            ) {
              const pending = await database.pool.query(
                'SELECT sequence FROM run_events WHERE owner_id = $1 AND run_id = $2 AND sequence > $3::bigint LIMIT 1',
                [ownerId, id, cursor],
              );
              if (pending.rowCount) continue;
              yield 'event: settled\ndata: {}\n\n';
              break;
            }
            yield ': heartbeat\n\n';
            await delay(1000, undefined, { signal: controller.signal });
          }
        } catch {
          if (!controller.signal.aborted) {
            request.log.error({ requestId: request.id }, 'Event stream failed');
            yield 'event: unavailable\ndata: {}\n\n';
          }
        } finally {
          cleanup();
        }
      })(),
    );
    body.once('close', cleanup);
    return reply
      .type('text/event-stream')
      .header('Cache-Control', 'no-store, no-transform')
      .header('X-Accel-Buffering', 'no')
      .send(body);
  });
  app.get('/api/searches/:id', async (request) => {
    // The most expensive read in the application: two 100-row JSONB queries
    // plus a 100-row event scan, every row re-parsed through Zod - and the one
    // the Jobs page polls while a run is active.
    await readBudget(request, 'searches-read', 240);
    const { id } = identifier.parse(request.params);
    const search = await database.getSearch(request.ownerId!, id);
    if (!search) throw new HttpError(404, 'Search not found');
    const jobs = await database.pool.query(
      `SELECT j.id, j.data, f.reason AS "feedbackReason",
              s.first_seen_at AS "firstSeenAt", s.last_seen_at AS "lastSeenAt",
              s.repost_count AS "claimedDateAdvances"
       FROM search_jobs j
       LEFT JOIN job_feedback f ON f.owner_id = j.owner_id AND f.job_id = j.id
       LEFT JOIN job_sightings s ON s.owner_id = j.owner_id AND s.fingerprint = j.fingerprint
       WHERE j.owner_id = $1 AND j.run_id = $2
         AND NOT EXISTS (
           SELECT 1 FROM moderated_subjects hidden
           WHERE hidden.subject_type = 'job' AND hidden.subject_id = j.fingerprint
         )
       ORDER BY CASE
                  WHEN j.data->'match' IS NULL OR j.data->'match' = 'null'::jsonb THEN 2
                  WHEN j.data->'match'->>'excludedReason' IS NOT NULL THEN 1
                  ELSE 0
                END,
                COALESCE(
                  (j.data->'match'->'ranking'->>'hybridScore')::double precision,
                  (j.data->'match'->>'score')::double precision
                ) DESC NULLS LAST,
                j.id LIMIT 100`,
      [request.ownerId, id],
    );
    const events = await database.pool.query<{
      cursor: string;
      type: string;
      createdAt: Date;
      detail: unknown;
      totalEvents: string;
    }>(
      // Latest 100 events, returned chronologically: the oldest 100 would
      // hide the terminal event and the freshest per-source progress behind
      // early progress noise on a long run. The total says when the window
      // is partial instead of truncating silently.
      `SELECT cursor, type, "createdAt", detail, "totalEvents" FROM (
         SELECT sequence::text AS cursor, type, created_at AS "createdAt", detail,
                sequence, count(*) OVER ()::text AS "totalEvents"
         FROM run_events WHERE owner_id = $1 AND run_id = $2
         ORDER BY sequence DESC LIMIT 100
       ) latest ORDER BY sequence`,
      [request.ownerId, id],
    );
    const totalEvents = Number(events.rows[0]?.totalEvents ?? 0);
    return {
      runId: id,
      status: search.status,
      request: search.request,
      profileRevision: search.profileRevision,
      sourceOutcomes: search.sourceOutcomes
        ? sourceOutcomesSchema.parse(search.sourceOutcomes)
        : null,
      // Re-validate on read, as the export route does, instead of relying on
      // write-time validation in Database.settle(). A direct write to
      // search_jobs.data or a tightened schema must not reach the client
      // unfiltered here.
      jobs: jobs.rows.map((row) => {
        const { matchingInput: _privateMatchingInput, ...publicJob } = row.data;
        return {
          id: row.id,
          data: collectedJobReadSchema.parse(publicJob),
          feedbackReason: row.feedbackReason,
          observation:
            row.firstSeenAt && row.lastSeenAt
              ? {
                  firstSeenAt: row.firstSeenAt,
                  lastSeenAt: row.lastSeenAt,
                  claimedDateAdvances: row.claimedDateAdvances,
                }
              : null,
        };
      }),
      events: events.rows.map(({ detail, totalEvents: _totalEvents, ...event }) => ({
        ...event,
        sourceProgress: parseSourceProgressDetail(detail),
      })),
      totalEvents,
      eventsTruncated: totalEvents > events.rows.length,
    };
  });
  // Stage 12 saved searches: the candidate's own named queries with a
  // daily/weekly alert schedule. Alerts are generated on the notification
  // spine from the candidate's own collected results; a saved search never
  // runs a provider search or applies to anything by itself.
  const savedSearchColumns = `id, name, query, schedule,
    alert_enabled AS "alertEnabled", last_alerted_at AS "lastAlertedAt",
    created_at AS "createdAt", updated_at AS "updatedAt"`;
  app.get('/api/saved-searches', async (request) => {
    await readBudget(request, 'saved-searches-read', 120);
    const result = await database.pool.query(
      `SELECT ${savedSearchColumns} FROM saved_searches
       WHERE owner_id = $1 ORDER BY created_at ASC, id ASC LIMIT 50`,
      [request.ownerId],
    );
    return { items: result.rows };
  });
  app.post('/api/saved-searches', async (request, reply) => {
    if (!(await consumeRateLimit(request, `saved-search-create:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many saved searches. Try again later.');
    const input = savedSearchCreateSchema.parse(request.body);
    // The 20-search cap is a count-then-insert: one statement alone does
    // not serialise it, because two concurrent creates can both count 19
    // under read-committed and both insert. Serialise this owner's
    // creates on an advisory lock, exactly as offer creation does.
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `saved-searches:${request.ownerId!}`,
      ]);
      const created = await client.query(
        `INSERT INTO saved_searches (id, owner_id, name, query, schedule, alert_enabled)
         SELECT $1, $2, $3, $4, $5, $6
         WHERE (SELECT count(*) FROM saved_searches WHERE owner_id = $2) < 20
         ON CONFLICT (owner_id, lower(name)) DO NOTHING
         RETURNING ${savedSearchColumns}`,
        [
          randomUUID(),
          request.ownerId,
          input.name,
          input.query,
          input.schedule,
          input.alertEnabled,
        ],
      );
      if (!created.rows[0])
        throw new HttpError(409, 'Saved search limit reached or that name is already used');
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send(created.rows[0]);
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.patch('/api/saved-searches/:id', async (request) => {
    if (!(await consumeRateLimit(request, `saved-search-update:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many updates. Try again later.');
    const { id } = identifier.parse(request.params);
    const input = savedSearchPatchSchema.parse(request.body);
    let updated;
    try {
      updated = await database.pool.query(
        // Changing the query, changing the schedule to an alerting one, or
        // switching alerts back on restarts the alert clock, exactly as
        // creation does: without that, a search edited or re-enabled after
        // weeks disabled was immediately due and alerted on up to eight
        // days of results the candidate had just seen, instead of one
        // schedule interval later. A rename alone keeps the clock.
        `UPDATE saved_searches
       SET name = COALESCE($3, name), query = COALESCE($4, query),
           schedule = COALESCE($5, schedule),
           alert_enabled = COALESCE($6, alert_enabled),
           last_alerted_at = CASE
             WHEN ($4::text IS NOT NULL AND $4 <> query)
               OR ($5::text IS NOT NULL AND $5 <> schedule AND $5 <> 'off')
               OR ($6::boolean IS TRUE AND NOT alert_enabled)
             THEN now() ELSE last_alerted_at END,
           updated_at = now()
       WHERE owner_id = $1 AND id = $2
         AND NOT EXISTS (
           SELECT 1 FROM saved_searches other
           WHERE other.owner_id = $1 AND other.id <> $2
             AND lower(other.name) = lower(COALESCE($3, saved_searches.name))
         )
       RETURNING ${savedSearchColumns}`,
        [
          request.ownerId,
          id,
          input.name ?? null,
          input.query ?? null,
          input.schedule ?? null,
          input.alertEnabled ?? null,
        ],
      );
    } catch (error) {
      // A concurrent rename can win the unique index after this update's
      // NOT EXISTS check; that is the same conflict the check returns.
      if ((error as { code?: string }).code === '23505')
        throw new HttpError(409, 'A saved search with this name already exists');
      throw error;
    }
    if (!updated.rows[0]) {
      // The update also refuses a name another of the owner's saved searches
      // already uses; that is a conflict, not a missing record.
      const existing = await database.pool.query(
        'SELECT id FROM saved_searches WHERE owner_id = $1 AND id = $2',
        [request.ownerId!, id],
      );
      if (existing.rows[0])
        throw new HttpError(409, 'A saved search with this name already exists');
      throw new HttpError(404, 'Saved search not found');
    }
    return updated.rows[0];
  });
  app.delete('/api/saved-searches/:id', async (request, reply) => {
    if (!(await consumeRateLimit(request, `saved-search-delete:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many deletes. Try again later.');
    const { id } = identifier.parse(request.params);
    const deleted = await database.pool.query(
      'DELETE FROM saved_searches WHERE owner_id = $1 AND id = $2',
      [request.ownerId, id],
    );
    if (!deleted.rowCount) throw new HttpError(404, 'Saved search not found');
    return reply.code(204).send();
  });

  // Stages 11.14 / 15.08: candidate-captured offers with deterministic
  // breakdowns computed on read. Private to the owner, never shared; a
  // cross-currency comparison is refused instead of inventing a rate,
  // unless the candidate supplies an explicit dated rate (15.02).
  const offerColumns = `id, label, currency, components,
    lead_id AS "leadId", decision_status AS "decisionStatus",
    decision_deadline::text AS "decisionDeadline",
    negotiation_note AS "negotiationNote",
    created_at AS "createdAt", updated_at AS "updatedAt"`;
  // 9.11: an offer may link only to the candidate's own saved lead.
  const requireOwnedLead = async (ownerId: string, leadId: string | null | undefined) => {
    if (!leadId) return;
    const lead = await database.pool.query(
      'SELECT 1 FROM saved_leads WHERE owner_id = $1 AND id = $2',
      [ownerId, leadId],
    );
    if (!lead.rowCount) throw new HttpError(404, 'Saved job not found');
  };
  const readOffer = async (ownerId: string, id: string): Promise<StoredOffer | null> => {
    const result = await database.pool.query<StoredOffer>(
      `SELECT ${offerColumns} FROM offers WHERE owner_id = $1 AND id = $2`,
      [ownerId, id],
    );
    return result.rows[0] ?? null;
  };
  app.get('/api/offers', async (request) => {
    await readBudget(request, 'offers-read', 120);
    const result = await database.pool.query<StoredOffer>(
      `SELECT ${offerColumns} FROM offers
       WHERE owner_id = $1 ORDER BY created_at ASC, id ASC LIMIT 50`,
      [request.ownerId],
    );
    return { items: result.rows.map((row) => offerWithBreakdown(row)) };
  });
  app.post('/api/offers', async (request, reply) => {
    if (!(await consumeRateLimit(request, `offer-create:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many offers. Try again later.');
    const input = offerCreateSchema.parse(request.body);
    await requireOwnedLead(request.ownerId!, input.leadId);
    // The 20-offer cap is a count-then-insert: serialise this owner's
    // creates on an advisory lock so a parallel burst cannot each count
    // 19 and all insert past the cap.
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `offers:${request.ownerId!}`,
      ]);
      const created = await client.query<StoredOffer>(
        `INSERT INTO offers (id, owner_id, label, currency, components,
           lead_id, decision_status, decision_deadline, negotiation_note)
         SELECT $1, $2, $3, $4, $5::jsonb, $6, $7, $8::date, $9
         WHERE (SELECT count(*) FROM offers WHERE owner_id = $2) < 20
         RETURNING ${offerColumns}`,
        [
          randomUUID(),
          request.ownerId,
          input.label,
          input.currency,
          JSON.stringify(input.components),
          input.leadId ?? null,
          input.decisionStatus ?? 'pending',
          input.decisionDeadline ?? null,
          input.negotiationNote ?? '',
        ],
      );
      if (!created.rows[0]) throw new HttpError(409, 'Offer limit reached (20)');
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send(offerWithBreakdown(created.rows[0]));
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.patch('/api/offers/:id', async (request) => {
    if (!(await consumeRateLimit(request, `offer-update:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many updates. Try again later.');
    const { id } = identifier.parse(request.params);
    const input = offerPatchSchema.parse(request.body);
    await requireOwnedLead(request.ownerId!, input.leadId);
    // leadId/decisionDeadline are clearable, so presence flags distinguish
    // "leave unchanged" (absent) from "clear" (explicit null).
    const updated = await database.pool.query<StoredOffer>(
      `UPDATE offers
       SET label = COALESCE($3, label), currency = COALESCE($4, currency),
           components = COALESCE($5::jsonb, components),
           lead_id = CASE WHEN $6 THEN $7 ELSE lead_id END,
           decision_status = COALESCE($8, decision_status),
           decision_deadline = CASE WHEN $9 THEN $10::date ELSE decision_deadline END,
           negotiation_note = COALESCE($11, negotiation_note),
           updated_at = now()
       WHERE owner_id = $1 AND id = $2
       RETURNING ${offerColumns}`,
      [
        request.ownerId,
        id,
        input.label ?? null,
        input.currency ?? null,
        input.components ? JSON.stringify(input.components) : null,
        input.leadId !== undefined,
        input.leadId ?? null,
        input.decisionStatus ?? null,
        input.decisionDeadline !== undefined,
        input.decisionDeadline ?? null,
        input.negotiationNote ?? null,
      ],
    );
    if (!updated.rows[0]) throw new HttpError(404, 'Offer not found');
    return offerWithBreakdown(updated.rows[0]);
  });
  app.delete('/api/offers/:id', async (request, reply) => {
    if (!(await consumeRateLimit(request, `offer-delete:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many deletes. Try again later.');
    const { id } = identifier.parse(request.params);
    const deleted = await database.pool.query(
      'DELETE FROM offers WHERE owner_id = $1 AND id = $2',
      [request.ownerId, id],
    );
    if (!deleted.rowCount) throw new HttpError(404, 'Offer not found');
    return reply.code(204).send();
  });
  app.get('/api/offers/compare', async (request) => {
    await readBudget(request, 'offers-compare', 120);
    // 15.02: optional explicit candidate-supplied dated FX. fxRate, fxDate
    // and fxSource are required together or not at all (400 otherwise);
    // 1 unit of the second offer's currency = fxRate units of the first.
    // No rate is fetched or invented, and a rate for two offers already in
    // the same currency is refused (400) rather than silently ignored.
    const {
      a: aId,
      b: bId,
      ...fxQuery
    } = z
      .object({
        a: z.string().uuid(),
        b: z.string().uuid(),
        fxRate: z.string().optional(),
        fxDate: z.string().optional(),
        fxSource: z.string().optional(),
      })
      .strict()
      .parse(request.query);
    const fx = offerFxQuerySchema.parse(fxQuery);
    const [a, b] = await Promise.all([
      readOffer(request.ownerId!, aId),
      readOffer(request.ownerId!, bId),
    ]);
    if (!a || !b) throw new HttpError(404, 'Offer not found');
    if (fx && a.currency === b.currency)
      throw new HttpError(
        400,
        'Exchange-rate parameters are not needed when both offers use the same currency',
      );
    try {
      const { comparison, conversion } = compareStoredOffers(a, b, fx);
      return {
        a: offerWithBreakdown(a),
        b: offerWithBreakdown(b),
        comparison,
        conversion,
      };
    } catch (error) {
      if (error instanceof RangeError) throw new HttpError(422, error.message);
      throw error;
    }
  });

  // Stage 15.10: deterministic negotiation guidance from the candidate's own
  // captured offer. No AI call and no market data; an ask appears only when
  // the candidate supplied their own target.
  app.get('/api/offers/:id/negotiation', async (request) => {
    await readBudget(request, 'offers-negotiation', 120);
    const { id } = identifier.parse(request.params);
    const query = z
      .object({
        currentTotalCtc: z.coerce.number().positive().max(1_000_000_000).optional(),
        targetTotalCtc: z.coerce.number().positive().max(1_000_000_000).optional(),
        competingOfferId: z.string().uuid().optional(),
      })
      .strict()
      .parse(request.query);
    const offer = await readOffer(request.ownerId!, id);
    if (!offer) throw new HttpError(404, 'Offer not found');
    let competingTotalCtc: number | undefined;
    if (query.competingOfferId) {
      const competing = await readOffer(request.ownerId!, query.competingOfferId);
      if (!competing) throw new HttpError(404, 'Offer not found');
      if (competing.currency !== offer.currency)
        throw new HttpError(
          422,
          'Cannot use a competing offer in a different currency without an exchange rate',
        );
      competingTotalCtc = offerWithBreakdown(competing).breakdown.totalCtc;
    }
    const withBreakdown = offerWithBreakdown(offer);
    return {
      offer: withBreakdown,
      guidance: negotiationGuidance(offer.components, withBreakdown.breakdown, {
        currentTotalCtc: query.currentTotalCtc,
        targetTotalCtc: query.targetTotalCtc,
        competingTotalCtc,
      }),
    };
  });

  // Stage 15.11: the candidate's own skill study plan against the
  // missing-skill summary. Candidate-owned only — no learning-path content
  // is generated, recommended or stored, and nothing is shared.
  const skillStudyPlans = new SkillStudyPlanRepository(database);
  app.get('/api/skill-study-plans', async (request) => {
    await readBudget(request, 'skill-study-plans-read', 120);
    return { items: await skillStudyPlans.list(request.ownerId!) };
  });
  app.post('/api/skill-study-plans', async (request, reply) => {
    if (!(await consumeRateLimit(request, `skill-study-plan-create:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many study plan changes. Try again later.');
    const input = skillStudyPlanCreateSchema.parse(request.body);
    const created = await skillStudyPlans.create(request.ownerId!, input);
    if (created.outcome === 'conflict')
      throw new HttpError(
        409,
        'Study plan limit reached (50) or that skill is already in your plan',
      );
    return reply.code(201).send(created.plan);
  });
  app.patch('/api/skill-study-plans/:id', async (request) => {
    if (!(await consumeRateLimit(request, `skill-study-plan-update:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many updates. Try again later.');
    const { id } = identifier.parse(request.params);
    const input = skillStudyPlanPatchSchema.parse(request.body);
    const updated = await skillStudyPlans.update(request.ownerId!, id, input);
    if (updated === 'duplicate')
      throw new HttpError(409, 'That skill is already in your study plan');
    if (!updated) throw new HttpError(404, 'Study plan entry not found');
    return updated;
  });
  app.delete('/api/skill-study-plans/:id', async (request, reply) => {
    if (!(await consumeRateLimit(request, `skill-study-plan-delete:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many deletes. Try again later.');
    const { id } = identifier.parse(request.params);
    if (!(await skillStudyPlans.delete(request.ownerId!, id)))
      throw new HttpError(404, 'Study plan entry not found');
    return reply.code(204).send();
  });

  // Batch 129: candidate-owned networking contacts. Candidate-entered
  // records only — CareerScope never discovers, scrapes, messages or
  // verifies these people, and contacts are never shared.
  const networkContacts = new NetworkContactRepository(database);
  app.get('/api/network-contacts', async (request) => {
    await readBudget(request, 'network-contacts-read', 120);
    return { items: await networkContacts.list(request.ownerId!) };
  });
  app.post('/api/network-contacts', async (request, reply) => {
    if (!(await consumeRateLimit(request, `network-contact-create:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many contact changes. Try again later.');
    const input = networkContactCreateSchema.parse(request.body);
    const created = await networkContacts.create(request.ownerId!, input);
    if (created.outcome === 'conflict')
      throw new HttpError(
        409,
        'Contact limit reached (200) or that person is already in your contacts',
      );
    return reply.code(201).send(created.contact);
  });
  app.patch('/api/network-contacts/:id', async (request) => {
    if (!(await consumeRateLimit(request, `network-contact-update:${request.ownerId!}`, 120, 3600)))
      throw new HttpError(429, 'Too many updates. Try again later.');
    const { id } = identifier.parse(request.params);
    const input = networkContactPatchSchema.parse(request.body);
    const updated = await networkContacts.update(request.ownerId!, id, input);
    if (updated === 'duplicate')
      throw new HttpError(409, 'That person is already in your contacts');
    if (!updated) throw new HttpError(404, 'Contact not found');
    return updated;
  });
  app.delete('/api/network-contacts/:id', async (request, reply) => {
    if (!(await consumeRateLimit(request, `network-contact-delete:${request.ownerId!}`, 120, 3600)))
      throw new HttpError(429, 'Too many deletes. Try again later.');
    const { id } = identifier.parse(request.params);
    if (!(await networkContacts.delete(request.ownerId!, id)))
      throw new HttpError(404, 'Contact not found');
    return reply.code(204).send();
  });

  // Stage 16: RBAC, moderation, audit log and privacy (DSAR) requests. Authorisation is
  // permission-based and the role is re-read from the database on every request, so a role
  // change or revocation takes effect immediately and no client-supplied role is trusted.
  // An unknown stored role fails closed. Registration and recruiter restrictions are
  // untouched: there is still no recruiter role, and these routes need a live session.
  const requirePermission = async (
    request: FastifyRequest,
    permission: Permission,
  ): Promise<AccountRole> => {
    // Suspension is re-checked with the role: a session resolved just
    // before suspension must not carry a privileged action through.
    const result = await database.pool.query<{ role: string }>(
      'SELECT role FROM users WHERE id = $1 AND suspended_at IS NULL',
      [request.ownerId!],
    );
    const role = result.rows[0]?.role;
    if (!isAccountRole(role) || !can(role, permission))
      throw new HttpError(403, 'You do not have permission to do this');
    return role;
  };
  // Audit rows are written in the same transaction as the change they record, so an action
  // can never commit without its audit entry (or the other way round). Metadata was already
  // secret-redacted by buildAuditEntry; free-text notes are never copied into it.
  const insertAuditEntry = async (
    writer: Pick<Database['pool'], 'query'>,
    entry: AuditEntry,
  ): Promise<void> => {
    await writer.query(
      `INSERT INTO audit_logs
         (id, actor_id, actor_role, action, target_type, target_id, metadata, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [
        randomUUID(),
        entry.actorId,
        entry.actorRole,
        entry.action,
        entry.targetType,
        entry.targetId,
        JSON.stringify(entry.metadata),
        entry.requestId,
      ],
    );
  };
  const moderationCaseColumns = `id, reporter_id AS "reporterId", subject_type AS "subjectType",
    subject_id AS "subjectId", reason, details, status, assigned_to AS "assignedTo",
    decided_by AS "decidedBy", decision_note AS "decisionNote", decided_at AS "decidedAt",
    appeal_reason AS "appealReason", appeal_count AS "appealCount",
    created_at AS "createdAt", updated_at AS "updatedAt"`;
  app.post('/api/moderation/reports', async (request, reply) => {
    await requirePermission(request, 'moderation:report');
    const input = moderationReportSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `moderation-report:${request.ownerId!}`, 10, 3600)))
      throw new HttpError(429, 'Too many reports. Try again later.');
    const created = await database.pool.query<{ id: string; status: string; createdAt: Date }>(
      `INSERT INTO moderation_cases (id, reporter_id, subject_type, subject_id, reason, details)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, status, created_at AS "createdAt"`,
      [
        randomUUID(),
        request.ownerId!,
        input.subjectType,
        input.subjectId,
        input.reason,
        input.details ?? '',
      ],
    );
    return reply.code(201).send(created.rows[0]);
  });
  app.post('/api/moderation/reports/:id/appeal', async (request) => {
    const role = await requirePermission(request, 'moderation:report');
    const { id } = identifier.parse(request.params);
    const input = moderationAppealSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `moderation-appeal:${request.ownerId!}`, 5, 3600)))
      throw new HttpError(429, 'Too many appeals. Try again later.');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      // Scoped to the reporter, so another user's case and an unknown id are both 404.
      const found = await client.query<{ status: ModerationStatus; appealCount: number }>(
        `SELECT status, appeal_count AS "appealCount" FROM moderation_cases
         WHERE id = $1 AND reporter_id = $2 FOR UPDATE`,
        [id, request.ownerId!],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Report not found');
      if (current.appealCount >= 1 || moderationTransition(current.status, 'appeal') !== 'appealed')
        throw new HttpError(409, 'This report cannot be appealed');
      await client.query(
        `UPDATE moderation_cases
         SET status = 'appealed', appeal_reason = $2, appeal_count = appeal_count + 1,
             updated_at = now()
         WHERE id = $1`,
        [id, input.reason],
      );
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'moderation.appeal',
          targetType: 'moderation_case',
          targetId: id,
          metadata: { from: current.status, to: 'appealed' },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return { id, status: 'appealed' };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/admin/moderation', async (request) => {
    await requirePermission(request, 'moderation:read');
    const query = moderationListQuerySchema.parse(request.query);
    if (!(await consumeRateLimit(request, `admin-moderation-read:${request.ownerId!}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    // Oldest first: this is a work queue, not a feed. Separation of
    // duties covers reading the queue too, exactly as investigations:
    // a moderator never lists their own report, or a case whose subject
    // is their own account/profile (reporter identity and details would
    // otherwise reach the person complained about).
    const result = await database.pool.query(
      `SELECT ${moderationCaseColumns} FROM moderation_cases
       WHERE ($1::text IS NULL OR status = $1)
         AND (reporter_id IS NULL OR reporter_id <> $3)
         AND NOT (subject_type IN ('account', 'profile') AND subject_id = $3::text)
       ORDER BY created_at ASC, id ASC LIMIT $2`,
      [query.status ?? null, query.limit, request.ownerId!],
    );
    return { items: result.rows };
  });
  app.get('/api/admin/moderation/quality', async (request) => {
    await requirePermission(request, 'moderation:read');
    if (!(await consumeRateLimit(request, `admin-moderation-quality:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    // False-positive monitoring (6.12): grouped recorded outcomes only.
    const result = await database.pool.query<{
      status: ModerationStatus;
      reason: ModerationReason;
      subjectType: ModerationSubjectType;
      appealed: boolean;
      count: number;
    }>(
      `SELECT status, reason, subject_type AS "subjectType",
              appeal_count > 0 AS appealed, count(*)::int AS count
       FROM moderation_cases
       GROUP BY status, reason, subject_type, appeal_count > 0`,
    );
    return moderationQualitySummary(result.rows);
  });
  app.post('/api/admin/moderation/:id/decision', async (request) => {
    const role = await requirePermission(request, 'moderation:decide');
    const { id } = identifier.parse(request.params);
    const input = moderationDecisionSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `admin-moderation-decide:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many moderation decisions');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      // Decisions on cases about the same subject are serialised on a
      // per-subject advisory lock (taken before the case row lock, so two
      // decisions can never deadlock on each other's rows): whether a
      // dismissal may unhide the subject depends on the other cases, and
      // that answer must not change mid-transaction. The subject of a case
      // never changes, so the unlocked read only picks the lock key.
      const subject = await client.query<{ subjectType: string; subjectId: string }>(
        `SELECT subject_type AS "subjectType", subject_id AS "subjectId"
         FROM moderation_cases WHERE id = $1`,
        [id],
      );
      if (!subject.rows[0]) throw new HttpError(404, 'Moderation case not found');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `moderation-subject:${subject.rows[0].subjectType}:${subject.rows[0].subjectId}`,
      ]);
      const found = await client.query<{
        status: ModerationStatus;
        reporterId: string | null;
        subjectType: string;
        subjectId: string;
      }>(
        `SELECT status, reporter_id AS "reporterId",
                subject_type AS "subjectType", subject_id AS "subjectId"
         FROM moderation_cases WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Moderation case not found');
      // Separation of duties: nobody decides (or reopens) their own report,
      // or a case whose subject is their own account/profile.
      if (
        !canModerateCase({
          actorId: request.ownerId!,
          reporterId: current.reporterId,
          subjectType: current.subjectType as ModerationSubjectType,
          subjectId: current.subjectId,
        })
      )
        throw new HttpError(403, 'You cannot decide a case you reported or that is about you');
      const next = moderationTransition(current.status, input.action);
      if (!next) throw new HttpError(409, 'This case cannot move to that state');
      if (next === 'actioned' || next === 'dismissed') {
        await client.query(
          `UPDATE moderation_cases
           SET status = $2, assigned_to = $3, decided_by = $3, decision_note = $4,
               decided_at = now(), updated_at = now()
           WHERE id = $1`,
          [id, next, request.ownerId!, input.note ?? null],
        );
      } else {
        await client.query(
          `UPDATE moderation_cases
           SET status = $2, assigned_to = $3, updated_at = now()
           WHERE id = $1`,
          [id, next, request.ownerId!],
        );
      }
      // Hide/restore effect (16.07): an actioned case hides its subject from
      // candidate surfaces (for jobs, the fingerprint filtered by market,
      // search and alert reads); a dismissal — including an appeal overturned
      // on reopen — restores visibility only when no other case about the
      // same subject is still actioned. Several reports can action one
      // subject, so dismissing one must not unhide what another still
      // actions: the hide then stays and is re-pointed at a remaining
      // actioned case. Same transaction as the decision and its audit entry.
      // An appeal (actioned -> appealed -> in_review) deliberately leaves the
      // hide in force until a dismissal overturns it: hide until overturned.
      let subjectHidden: boolean | null = null;
      if (next === 'actioned') {
        await client.query(
          `INSERT INTO moderated_subjects (subject_type, subject_id, case_id, hidden_by)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (subject_type, subject_id) DO UPDATE
           SET case_id = EXCLUDED.case_id, hidden_by = EXCLUDED.hidden_by, hidden_at = now()`,
          [current.subjectType, current.subjectId, id, request.ownerId!],
        );
        subjectHidden = true;
      } else if (next === 'dismissed') {
        const remaining = await client.query<{ id: string; decidedBy: string | null }>(
          `SELECT id, decided_by AS "decidedBy" FROM moderation_cases
           WHERE subject_type = $1 AND subject_id = $2 AND id <> $3 AND status = 'actioned'
           ORDER BY decided_at ASC NULLS LAST, id ASC LIMIT 1`,
          [current.subjectType, current.subjectId, id],
        );
        const stillActioned = remaining.rows[0];
        if (stillActioned) {
          await client.query(
            `INSERT INTO moderated_subjects (subject_type, subject_id, case_id, hidden_by)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (subject_type, subject_id) DO UPDATE
             SET case_id = EXCLUDED.case_id, hidden_by = EXCLUDED.hidden_by,
                 hidden_at = now()`,
            [
              current.subjectType,
              current.subjectId,
              stillActioned.id,
              stillActioned.decidedBy ?? request.ownerId!,
            ],
          );
          subjectHidden = true;
        } else {
          await client.query(
            'DELETE FROM moderated_subjects WHERE subject_type = $1 AND subject_id = $2',
            [current.subjectType, current.subjectId],
          );
          subjectHidden = false;
        }
      }
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'moderation.decision',
          targetType: 'moderation_case',
          targetId: id,
          metadata: { decision: input.action, from: current.status, to: next, subjectHidden },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return { id, status: next, subjectHidden };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  // Fraud investigation case tooling (16.08), tied to a moderation case.
  // Internal only: opening, evidence and decisions never hide a subject or
  // decide the moderation case (that stays the decision route above), the
  // free text is never shown to the reporter/subject and never copied into
  // audit metadata, and secret-shaped text is refused. Every write is
  // audited in the same transaction.
  const investigationColumns = `inv.id, inv.moderation_case_id AS "moderationCaseId",
    inv.status, inv.summary, inv.opened_by AS "openedBy", inv.outcome,
    inv.decision_note AS "decisionNote", inv.decided_by AS "decidedBy",
    inv.decided_at AS "decidedAt", inv.closed_at AS "closedAt",
    inv.created_at AS "createdAt", inv.updated_at AS "updatedAt",
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', ev.id, 'note', ev.note, 'authorId', ev.author_id,
        'createdAt', ev.created_at) ORDER BY ev.created_at ASC, ev.id ASC)
      FROM (SELECT * FROM fraud_investigation_evidence
            WHERE investigation_id = inv.id
            ORDER BY created_at ASC, id ASC LIMIT 50) ev), '[]'::jsonb) AS evidence`;
  const investigationById = async (writer: Pick<Database['pool'], 'query'>, id: string) =>
    (
      await writer.query(
        `SELECT ${investigationColumns} FROM fraud_investigations inv WHERE inv.id = $1`,
        [id],
      )
    ).rows[0];
  app.post('/api/admin/moderation/:id/investigations', async (request, reply) => {
    const role = await requirePermission(request, 'moderation:decide');
    const { id } = identifier.parse(request.params);
    const input = investigationOpenSchema.parse(request.body);
    const summary = investigationText(input.summary, investigationSummaryMaxLength, true);
    if (!summary)
      throw new HttpError(
        400,
        'Summary must be 1-1000 characters and must not contain credentials',
      );
    if (!(await consumeRateLimit(request, `admin-investigations:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many investigation updates');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        reporterId: string | null;
        subjectType: ModerationSubjectType;
        subjectId: string;
      }>(
        `SELECT reporter_id AS "reporterId", subject_type AS "subjectType",
                subject_id AS "subjectId"
         FROM moderation_cases WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!found.rows[0]) throw new HttpError(404, 'Moderation case not found');
      // Separation of duties: nobody investigates their own report, or a
      // case whose subject is their own account/profile.
      if (
        !canModerateCase({
          actorId: request.ownerId!,
          reporterId: found.rows[0].reporterId,
          subjectType: found.rows[0].subjectType,
          subjectId: found.rows[0].subjectId,
        })
      )
        throw new HttpError(403, 'You cannot investigate a case you reported or that is about you');
      const active = await client.query(
        `SELECT id FROM fraud_investigations
         WHERE moderation_case_id = $1 AND status IN ('open', 'in_progress')`,
        [id],
      );
      if (active.rows[0]) throw new HttpError(409, 'This case already has an active investigation');
      const investigationId = randomUUID();
      await client.query(
        `INSERT INTO fraud_investigations (id, moderation_case_id, summary, opened_by)
         VALUES ($1, $2, $3, $4)`,
        [investigationId, id, summary, request.ownerId!],
      );
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'moderation.investigation',
          targetType: 'fraud_investigation',
          targetId: investigationId,
          metadata: { event: 'opened', moderationCaseId: id, summaryLength: summary.length },
          requestId: request.id,
        }),
      );
      const created = await investigationById(client, investigationId);
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send(created);
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/admin/investigations', async (request) => {
    await requirePermission(request, 'moderation:read');
    const query = investigationListQuerySchema.parse(request.query);
    if (
      !(await consumeRateLimit(request, `admin-investigations-read:${request.ownerId!}`, 120, 60))
    )
      throw new HttpError(429, 'Too many requests');
    // Separation of duties covers reading too: evidence notes are internal
    // work product that must never reach the reporter or the subject, so a
    // moderator who reported a case (or is its account/profile subject)
    // does not see that case's investigation in the list at all.
    const result = await database.pool.query(
      `SELECT ${investigationColumns} FROM fraud_investigations inv
       JOIN moderation_cases mc ON mc.id = inv.moderation_case_id
       WHERE ($1::text IS NULL OR inv.status = $1)
         AND (mc.reporter_id IS NULL OR mc.reporter_id <> $3)
         AND NOT (mc.subject_type IN ('account', 'profile') AND mc.subject_id = $3::text)
       ORDER BY inv.created_at ASC, inv.id ASC LIMIT $2`,
      [query.status ?? null, query.limit, request.ownerId!],
    );
    return { items: result.rows };
  });
  app.post('/api/admin/investigations/:id/evidence', async (request, reply) => {
    const role = await requirePermission(request, 'moderation:decide');
    const { id } = identifier.parse(request.params);
    const input = investigationEvidenceSchema.parse(request.body);
    const note = investigationText(input.note, investigationEvidenceMaxLength, true);
    if (!note)
      throw new HttpError(
        400,
        'Evidence note must be 1-2000 characters and must not contain credentials',
      );
    if (!(await consumeRateLimit(request, `admin-investigations:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many investigation updates');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        status: InvestigationStatus;
        reporterId: string | null;
        subjectType: ModerationSubjectType;
        subjectId: string;
      }>(
        `SELECT inv.status, mc.reporter_id AS "reporterId",
                mc.subject_type AS "subjectType", mc.subject_id AS "subjectId"
         FROM fraud_investigations inv
         JOIN moderation_cases mc ON mc.id = inv.moderation_case_id
         WHERE inv.id = $1 FOR UPDATE OF inv`,
        [id],
      );
      if (!found.rows[0]) throw new HttpError(404, 'Investigation not found');
      // Separation of duties: nobody investigates their own report, or a
      // case whose subject is their own account/profile.
      if (
        !canModerateCase({
          actorId: request.ownerId!,
          reporterId: found.rows[0].reporterId,
          subjectType: found.rows[0].subjectType,
          subjectId: found.rows[0].subjectId,
        })
      )
        throw new HttpError(403, 'You cannot investigate a case you reported or that is about you');
      if (found.rows[0].status !== 'open' && found.rows[0].status !== 'in_progress')
        throw new HttpError(409, 'Evidence can only be added to an active investigation');
      // Evidence is returned bounded to the first 50 notes; accepting a
      // 51st would store a note no reader can ever see, so the cap is
      // enforced on write instead of silently hiding evidence.
      const evidenceCount = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM fraud_investigation_evidence WHERE investigation_id = $1',
        [id],
      );
      if ((evidenceCount.rows[0]?.count ?? 0) >= 50)
        throw new HttpError(409, 'This investigation already holds the maximum evidence notes');
      const evidenceId = randomUUID();
      await client.query(
        `INSERT INTO fraud_investigation_evidence (id, investigation_id, author_id, note)
         VALUES ($1, $2, $3, $4)`,
        [evidenceId, id, request.ownerId!, note],
      );
      await client.query('UPDATE fraud_investigations SET updated_at = now() WHERE id = $1', [id]);
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'moderation.investigation',
          targetType: 'fraud_investigation',
          targetId: id,
          metadata: { event: 'evidence_added', evidenceId, noteLength: note.length },
          requestId: request.id,
        }),
      );
      const updated = await investigationById(client, id);
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send(updated);
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/admin/investigations/:id/transition', async (request) => {
    const role = await requirePermission(request, 'moderation:decide');
    const { id } = identifier.parse(request.params);
    const input = investigationTransitionSchema.parse(request.body);
    const note =
      input.note === undefined
        ? ''
        : investigationText(input.note, investigationDecisionNoteMaxLength, false);
    if (note === null)
      throw new HttpError(
        400,
        'Decision note must be at most 2000 characters and must not contain credentials',
      );
    if (input.action === 'decide' && !input.outcome)
      throw new HttpError(400, 'A decision outcome is required');
    if (input.action !== 'decide' && input.outcome)
      throw new HttpError(400, 'An outcome can only be recorded with a decision');
    if (!(await consumeRateLimit(request, `admin-investigations:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many investigation updates');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        status: InvestigationStatus;
        moderationCaseId: string;
        reporterId: string | null;
        subjectType: ModerationSubjectType;
        subjectId: string;
      }>(
        `SELECT inv.status, inv.moderation_case_id AS "moderationCaseId",
                mc.reporter_id AS "reporterId",
                mc.subject_type AS "subjectType", mc.subject_id AS "subjectId"
         FROM fraud_investigations inv
         JOIN moderation_cases mc ON mc.id = inv.moderation_case_id
         WHERE inv.id = $1 FOR UPDATE OF inv`,
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Investigation not found');
      // Separation of duties: nobody investigates their own report, or a
      // case whose subject is their own account/profile.
      if (
        !canModerateCase({
          actorId: request.ownerId!,
          reporterId: current.reporterId,
          subjectType: current.subjectType,
          subjectId: current.subjectId,
        })
      )
        throw new HttpError(403, 'You cannot investigate a case you reported or that is about you');
      const next = investigationTransition(current.status, input.action);
      if (!next) throw new HttpError(409, 'This investigation cannot move to that state');
      if (input.action === 'reopen') {
        // One active investigation per case, on reopen too: a second
        // investigation may have been opened while this one was decided
        // or closed. The case row lock serialises against that create.
        await client.query('SELECT id FROM moderation_cases WHERE id = $1 FOR UPDATE', [
          current.moderationCaseId,
        ]);
        const active = await client.query(
          `SELECT id FROM fraud_investigations
           WHERE moderation_case_id = $1 AND id <> $2
             AND status IN ('open', 'in_progress')`,
          [current.moderationCaseId, id],
        );
        if (active.rows[0])
          throw new HttpError(409, 'This case already has an active investigation');
      }
      if (input.action === 'decide') {
        const evidence = await client.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM fraud_investigation_evidence WHERE investigation_id = $1',
          [id],
        );
        if ((evidence.rows[0]?.count ?? 0) === 0)
          throw new HttpError(409, 'Record at least one evidence note before deciding');
        await client.query(
          `UPDATE fraud_investigations
           SET status = 'decided', outcome = $2, decision_note = $3, decided_by = $4,
               decided_at = now(), closed_at = NULL, updated_at = now()
           WHERE id = $1`,
          [id, input.outcome!, note || null, request.ownerId!],
        );
      } else if (input.action === 'close') {
        await client.query(
          `UPDATE fraud_investigations
           SET status = 'closed', closed_at = now(), updated_at = now() WHERE id = $1`,
          [id],
        );
      } else if (input.action === 'reopen') {
        await client.query(
          `UPDATE fraud_investigations
           SET status = 'in_progress', outcome = NULL, decision_note = NULL,
               decided_by = NULL, decided_at = NULL, closed_at = NULL, updated_at = now()
           WHERE id = $1`,
          [id],
        );
      } else {
        await client.query(
          `UPDATE fraud_investigations SET status = 'in_progress', updated_at = now()
           WHERE id = $1`,
          [id],
        );
      }
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'moderation.investigation',
          targetType: 'fraud_investigation',
          targetId: id,
          metadata: {
            event: input.action,
            from: current.status,
            to: next,
            ...(input.outcome ? { outcome: input.outcome } : {}),
          },
          requestId: request.id,
        }),
      );
      const updated = await investigationById(client, id);
      await client.query('COMMIT');
      committed = true;
      return updated;
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/admin/audit', async (request) => {
    await requirePermission(request, 'audit:read');
    const query = auditListQuerySchema.parse(request.query);
    if (!(await consumeRateLimit(request, `admin-audit-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query(
      `SELECT id, sequence::text AS sequence, actor_id AS "actorId",
              actor_role AS "actorRole", action, target_type AS "targetType",
              target_id AS "targetId", metadata, request_id AS "requestId",
              created_at AS "createdAt"
       FROM audit_logs
       WHERE ($1::text IS NULL OR action = $1)
       ORDER BY sequence DESC LIMIT $2`,
      [query.action ?? null, query.limit],
    );
    return { items: result.rows };
  });
  const privacyRequestColumns = `id, type, status, details, due_at AS "dueAt",
    resolved_at AS "resolvedAt", created_at AS "createdAt", updated_at AS "updatedAt"`;
  const withOverdue = <Row extends { status: PrivacyRequestStatus; dueAt: Date }>(row: Row) => ({
    ...row,
    overdue: isPrivacyRequestOverdue(row.status, new Date(row.dueAt), new Date()),
  });
  app.post('/api/account/privacy-requests', async (request, reply) => {
    await requirePermission(request, 'privacy:request');
    const input = privacyRequestCreateSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `privacy-request:${request.ownerId!}`, 5, 86400)))
      throw new HttpError(429, 'Too many privacy requests. Try again later.');
    // One open request per kind: a duplicate adds no information and would split the
    // response. NOT EXISTS alone does not serialise two concurrent creates
    // (both can observe no open row), so the check-and-insert runs under a
    // per-owner advisory lock in one transaction.
    const client = await database.pool.connect();
    let created;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `privacy-requests:${request.ownerId!}:${input.type}`,
      ]);
      created = await client.query<{
        id: string;
        type: string;
        status: PrivacyRequestStatus;
        dueAt: Date;
        createdAt: Date;
      }>(
        `INSERT INTO privacy_requests (id, owner_id, type, details, due_at)
       SELECT $1, $2, $3, $4, $5
       WHERE NOT EXISTS (
         SELECT 1 FROM privacy_requests
         WHERE owner_id = $2 AND type = $3 AND status IN ('received', 'in_progress')
       )
       RETURNING id, type, status, due_at AS "dueAt", created_at AS "createdAt"`,
        [
          randomUUID(),
          request.ownerId!,
          input.type,
          input.details ?? '',
          privacyRequestDueAt(new Date()),
        ],
      );
      if (!created.rows[0])
        throw new HttpError(409, 'You already have an open request of this kind');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return reply.code(201).send(withOverdue(created.rows[0]));
  });
  app.get('/api/account/privacy-requests', async (request) => {
    await requirePermission(request, 'privacy:request');
    if (!(await consumeRateLimit(request, `privacy-requests-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query<{
      status: PrivacyRequestStatus;
      dueAt: Date;
      [key: string]: unknown;
    }>(
      `SELECT ${privacyRequestColumns} FROM privacy_requests
       WHERE owner_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [request.ownerId!],
    );
    return { items: result.rows.map(withOverdue) };
  });
  app.get('/api/admin/privacy-requests', async (request) => {
    await requirePermission(request, 'privacy:read');
    const query = privacyListQuerySchema.parse(request.query);
    if (!(await consumeRateLimit(request, `admin-privacy-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    // Soonest due first: the 30-day deadline drives the queue order.
    const result = await database.pool.query<{
      status: PrivacyRequestStatus;
      dueAt: Date;
      [key: string]: unknown;
    }>(
      `SELECT ${privacyRequestColumns}, owner_id AS "ownerId",
              handled_by AS "handledBy", resolution_note AS "resolutionNote"
       FROM privacy_requests
       WHERE ($1::text IS NULL OR status = $1)
       ORDER BY due_at ASC, id ASC LIMIT $2`,
      [query.status ?? null, query.limit],
    );
    return { items: result.rows.map(withOverdue) };
  });

  // Administration surface (16.02/16.03): the caller's own role and permissions,
  // reporter-visible own cases (16.09), and super-admin role assignment. Role
  // changes are audited in the same transaction; a privileged target role is
  // refused until the account has a confirmed authenticator, and nobody can
  // change their own role, so the last super admin cannot lock the platform out
  // through this route.

  // User management (16.04) and platform analytics (16.12), admin+.
  // Users list is bounded and searchable; analytics returns aggregate
  // counts only — no emails, names or per-person rows leave this route.
  app.get('/api/admin/users', async (request) => {
    await requirePermission(request, 'users:read');
    const query = z
      .object({
        q: z.string().trim().max(160).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .strict()
      .parse(request.query);
    if (!(await consumeRateLimit(request, `admin-users-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query(
      `SELECT id, email, role, created_at AS "createdAt",
              email_verified_at IS NOT NULL AS "emailVerified",
              totp_enabled_at IS NOT NULL AS "totpConfirmed",
              suspended_at IS NOT NULL AS suspended
       FROM users
       WHERE ($1::text IS NULL OR email ILIKE '%' || $1 || '%' ESCAPE '\\' OR id::text = $2)
       ORDER BY created_at DESC, id DESC LIMIT $3`,
      // Escape LIKE wildcards so a search for "%" or "_" is a literal
      // search, never a match-every-account enumeration.
      [
        query.q ? query.q.replace(/[\\%_]/g, (ch) => `\\${ch}`) : null,
        query.q || null,
        query.limit,
      ],
    );
    return { items: result.rows };
  });
  const readAdminAnalytics = async (): Promise<AdminAnalytics> => {
    const grouped = async (sql: string) => {
      const r = await database.pool.query<{ key: string; count: number }>(sql);
      return Object.fromEntries(r.rows.map((row) => [row.key, row.count]));
    };
    const [usersByRole, leadsByStatus, moderationByStatus, privacyByStatus] = await Promise.all([
      grouped(`SELECT role AS key, count(*)::int AS count FROM users GROUP BY role`),
      grouped(`SELECT status AS key, count(*)::int AS count FROM saved_leads GROUP BY status`),
      grouped(`SELECT status AS key, count(*)::int AS count FROM moderation_cases GROUP BY status`),
      grouped(`SELECT status AS key, count(*)::int AS count FROM privacy_requests GROUP BY status`),
    ]);
    return { usersByRole, leadsByStatus, moderationByStatus, privacyByStatus };
  };
  app.get('/api/admin/analytics', async (request) => {
    await requirePermission(request, 'analytics:read');
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `admin-analytics-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    return readAdminAnalytics();
  });
  // Same aggregate counts as the JSON route, as a downloadable CSV report.
  // Grouped counts only, so the export carries no personal data; the
  // tighter rate limit matches the other export routes.
  app.get('/api/admin/analytics/export', async (request, reply) => {
    await requirePermission(request, 'analytics:read');
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `admin-analytics-export:${request.ownerId!}`, 10, 3600)))
      throw new HttpError(429, 'Too many exports');
    return reply
      .header('content-disposition', 'attachment; filename="careerscope-admin-analytics.csv"')
      .type('text/csv; charset=utf-8')
      .send(adminAnalyticsCsv(await readAdminAnalytics()));
  });
  // Release status dashboard (16.18), admin+ via analytics:read. Runtime
  // facts only; checklist counts and host rollback proof are explicit
  // unknowns, never fabricated (see packages/core/src/release-status.ts).
  app.get('/api/admin/release-status', async (request) => {
    await requirePermission(request, 'analytics:read');
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `admin-release-status-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const sourcePermitted = options.sourcePermitted ?? isJobSourcePermittedForCandidateDiscovery;
    return buildReleaseStatus({
      version,
      registrationEnabled: registrationAvailable,
      recruiterPortalEnabled: options.recruiterPortalEnabled === true,
      referralsEnabled: options.referralsEnabled === true,
      permittedLaunchSourceCount: LAUNCH_JOB_SOURCE_CANDIDATES.filter((source) =>
        sourcePermitted(source),
      ).length,
      launchSourceCandidateCount: LAUNCH_JOB_SOURCE_CANDIDATES.length,
    });
  });
  // Queue/notification health (16.14) + feature-flag registry (16.15),
  // admin+ via analytics:read. Aggregate counts only — no personal rows;
  // external queue depth, worker liveness and alerting are explicit nulls,
  // and the flag registry is read-only (no runtime toggling claimed).
  app.get('/api/admin/system-health', async (request) => {
    await requirePermission(request, 'analytics:read');
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `admin-system-health-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const grouped = async (sql: string) => {
      const r = await database.pool.query<{ key: string; count: number }>(sql);
      return Object.fromEntries(r.rows.map((row) => [row.key, row.count]));
    };
    const [
      outbox,
      executionsByStatus,
      searchRunsByStatus,
      deliveriesByStatus,
      deliveriesByChannel,
      deadLetters,
    ] = await Promise.all([
      database.pool.query<{ unpublished: number; oldestAgeSeconds: number | null }>(
        `SELECT count(*) FILTER (WHERE published_at IS NULL)::int AS unpublished,
                  floor(extract(epoch FROM now() - min(created_at) FILTER (WHERE published_at IS NULL)))::int
                    AS "oldestAgeSeconds"
           FROM outbox_events`,
      ),
      grouped(
        `SELECT status AS key, count(*)::int AS count FROM command_executions GROUP BY status`,
      ),
      grouped(`SELECT status AS key, count(*)::int AS count FROM search_runs GROUP BY status`),
      grouped(
        `SELECT status AS key, count(*)::int AS count FROM notification_deliveries GROUP BY status`,
      ),
      grouped(
        `SELECT channel AS key, count(*)::int AS count FROM notification_deliveries GROUP BY channel`,
      ),
      database.pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM notification_dead_letters`,
      ),
    ]);
    const sourcePermitted = options.sourcePermitted ?? isJobSourcePermittedForCandidateDiscovery;
    return buildSystemHealth(
      {
        outboxUnpublished: outbox.rows[0]?.unpublished ?? null,
        oldestUnpublishedOutboxAgeSeconds: outbox.rows[0]?.oldestAgeSeconds ?? null,
        executionsByStatus,
        searchRunsByStatus,
        notificationDeliveriesByStatus: deliveriesByStatus,
        notificationDeliveriesByChannel: deliveriesByChannel,
        notificationDeadLetters: deadLetters.rows[0]?.count ?? null,
      },
      {
        registrationFlagEnabled: options.registrationEnabled === true,
        registrationEffective: registrationAvailable,
        recruiterPortalEnabled: options.recruiterPortalEnabled === true,
        referralsEnabled: options.referralsEnabled === true,
        emailOtpEnabled: options.emailOtp !== undefined,
        legalAcceptanceConfigured: registrationPolicy !== undefined,
        providerFlags: LAUNCH_JOB_SOURCE_CANDIDATES.map((source) => ({
          source,
          permitted: sourcePermitted(source),
        })),
      },
    );
  });
  // Admin provider management (16.13), read-only, admin+ via analytics:read.
  // Aggregate registry only: permitted-use status, enabled/activation state
  // and credential-configured booleans (never values); health is explicit
  // unknown. Nothing here enables or activates a provider — that needs
  // permitted-use evidence under B-06, outside this view.
  app.get('/api/admin/providers', async (request) => {
    await requirePermission(request, 'analytics:read');
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `admin-providers-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const sourcePermitted = options.sourcePermitted ?? isJobSourcePermittedForCandidateDiscovery;
    return buildAdminProviders(
      ALL_SOURCES.map((source) => {
        const credentialNames = providerCredentialNames[source] ?? [];
        return {
          source,
          label: SOURCE_LABELS[source],
          kind: providerKind(source),
          launchCandidate: (LAUNCH_JOB_SOURCE_CANDIDATES as readonly string[]).includes(source),
          permitted: sourcePermitted(source),
          implemented: source !== 'foundit' && source !== 'cutshort',
          credentialNames,
          credentialConfigured:
            credentialNames.length > 0
              ? (options.providerCredentialConfigured?.[source] ?? null)
              : null,
        };
      }),
    );
  });
  // Admin AI usage/billing registry (16.17), read-only, admin+ via
  // analytics:read. Gateway posture from configuration only: provider/model
  // identifiers only when configured, credential boolean (never values),
  // recorded US$1 hard cap and zero-data-retention routing, in-process
  // ledger when a gateway runs, plus durable ledger totals across
  // processes (10.14/16.17). Billing is not configured, no charges are
  // made, and nothing here activates a provider or makes a paid call.
  app.get('/api/admin/ai-usage', async (request) => {
    await requirePermission(request, 'analytics:read');
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `admin-ai-usage-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    return buildAdminAiUsage({
      status: options.aiGatewayStatus ? options.aiGatewayStatus() : aiGateway.status(),
      credentialConfigured: options.aiCredentialConfigured ?? null,
      durableLedger: await readAiUsageLedgerSummary((sql, params) =>
        database.pool.query(sql, params),
      ),
      settlementReconciliation: await readAiSettlementReconciliation((sql, params) =>
        database.pool.query(sql, params),
      ),
    });
  });
  app.get('/api/admin/me', async (request) => {
    if (!(await consumeRateLimit(request, `admin-me-read:${request.ownerId!}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query<{ role: string }>(
      'SELECT role FROM users WHERE id = $1 AND suspended_at IS NULL',
      [request.ownerId!],
    );
    const role = result.rows[0]?.role;
    if (!isAccountRole(role)) throw new HttpError(403, 'Account role is not recognised');
    return { role, permissions: permissionsFor(role) };
  });
  app.get('/api/moderation/reports', async (request) => {
    await requirePermission(request, 'moderation:report');
    if (!(await consumeRateLimit(request, `moderation-own-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    // The reporter's own facts only: assignment, decider and the internal
    // decision note are administrator work product, exactly as excluded
    // from the DSAR export.
    const result = await database.pool.query(
      `SELECT id, subject_type AS "subjectType", subject_id AS "subjectId",
              reason, details, status, decided_at AS "decidedAt",
              appeal_reason AS "appealReason", appeal_count AS "appealCount",
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM moderation_cases
       WHERE reporter_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [request.ownerId!],
    );
    return { items: result.rows };
  });
  app.post('/api/admin/users/:id/role', async (request) => {
    const actorRole = await requirePermission(request, 'roles:assign');
    const { id } = identifier.parse(request.params);
    const input = roleAssignSchema.parse(request.body);
    if (id === request.ownerId) throw new HttpError(409, 'You cannot change your own role');
    if (!(await consumeRateLimit(request, `admin-role-assign:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const target = await client.query<{ role: string; totpConfirmed: boolean }>(
        `SELECT role, totp_enabled_at IS NOT NULL AS "totpConfirmed"
         FROM users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!target.rows[0]) throw new HttpError(404, 'User not found');
      if (input.role !== 'candidate' && !target.rows[0].totpConfirmed)
        throw new HttpError(
          409,
          'That account must confirm an authenticator before it can hold a privileged role',
        );
      await client.query('UPDATE users SET role = $2 WHERE id = $1', [id, input.role]);
      // A promotion revokes every live session of the target in the same transaction: a session
      // established at the lower role never presented the authenticator code the higher role
      // requires, so it must not silently gain the new permissions. The target signs in again
      // and completes the second-factor step-up.
      const fromRole = target.rows[0].role;
      const promotion = isAccountRole(fromRole)
        ? accountRoles.indexOf(input.role) > accountRoles.indexOf(fromRole)
        : input.role !== 'candidate';
      let sessionsRevoked = 0;
      if (promotion) {
        const revoked = await client.query(
          `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now())
           WHERE owner_id = $1 AND revoked_at IS NULL`,
          [id],
        );
        sessionsRevoked = revoked.rowCount ?? 0;
      }
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole,
          action: 'roles.assign',
          targetType: 'user',
          targetId: id,
          metadata: { from: fromRole, to: input.role, sessionsRevoked },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return { id, role: input.role, sessionsRevoked };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  // Account suspension and credential reset (16.04), admin+ via users:manage.
  // Nobody acts on their own account; a privileged target needs a super admin,
  // so an admin cannot lock out a peer. Suspension revokes every live session
  // in the same transaction and sign-in/session resolution refuse suspended
  // accounts (auth.ts). Credential reset clears the password and authenticator,
  // demotes a privileged account to candidate (the TOTP check constraint
  // requires it), clears the recovery address and invalidates every pending
  // one-time-code challenge for the account's addresses, so no code issued
  // before the reset — sign-in, recovery or email-change — can be used after
  // it; the person signs back in with a fresh email code and re-enrols.
  // Both actions are audited in the same transaction; no secret is returned.
  const requireManageableTarget = (actorRole: AccountRole, targetRole: string) => {
    if (!isAccountRole(targetRole)) throw new HttpError(409, 'Account role is not recognised');
    if (targetRole !== 'candidate' && actorRole !== 'super_admin')
      throw new HttpError(403, 'Only a super admin can manage a privileged account');
  };
  app.post('/api/admin/users/:id/suspend', async (request) => {
    const actorRole = await requirePermission(request, 'users:manage');
    const { id } = identifier.parse(request.params);
    const input = z.object({ suspended: z.boolean() }).strict().parse(request.body);
    if (id === request.ownerId) throw new HttpError(409, 'You cannot suspend your own account');
    if (!(await consumeRateLimit(request, `admin-user-suspend:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const target = await client.query<{ role: string; suspended: boolean }>(
        `SELECT role, suspended_at IS NOT NULL AS suspended
         FROM users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!target.rows[0]) throw new HttpError(404, 'User not found');
      requireManageableTarget(actorRole, target.rows[0].role);
      await client.query(
        'UPDATE users SET suspended_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1',
        [id, input.suspended],
      );
      let sessionsRevoked = 0;
      if (input.suspended) {
        const revoked = await client.query(
          `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now())
           WHERE owner_id = $1 AND revoked_at IS NULL`,
          [id],
        );
        sessionsRevoked = revoked.rowCount ?? 0;
      }
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole,
          action: 'users.suspend',
          targetType: 'user',
          targetId: id,
          metadata: { from: target.rows[0].suspended, to: input.suspended, sessionsRevoked },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return { id, suspended: input.suspended, sessionsRevoked };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/admin/users/:id/reset-credentials', async (request) => {
    const actorRole = await requirePermission(request, 'users:manage');
    const { id } = identifier.parse(request.params);
    z.object({ confirm: z.literal(true) })
      .strict()
      .parse(request.body);
    if (id === request.ownerId)
      throw new HttpError(409, 'You cannot reset your own credentials here');
    if (!(await consumeRateLimit(request, `admin-user-reset:${request.ownerId!}`, 10, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const target = await client.query<{
        role: string;
        email: string | null;
        recoveryEmail: string | null;
      }>(
        `SELECT role, email, recovery_email AS "recoveryEmail"
         FROM users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!target.rows[0]) throw new HttpError(404, 'User not found');
      requireManageableTarget(actorRole, target.rows[0].role);
      await client.query(
        `UPDATE users
         SET password_hash = NULL, totp_secret_enc = NULL, totp_enabled_at = NULL,
             totp_last_counter = NULL, role = 'candidate',
             recovery_email = NULL, recovery_email_verified_at = NULL
         WHERE id = $1`,
        [id],
      );
      const revoked = await client.query(
        `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now())
         WHERE owner_id = $1 AND revoked_at IS NULL`,
        [id],
      );
      // One-time-code challenges are keyed by an HMAC of the address, not by
      // owner; delete the ones for the sign-in and (former) recovery
      // addresses. Without the OTP secret configured they cannot be located
      // and simply expire on their short lifetime instead.
      let otpChallengesInvalidated = 0;
      const challengeEmails = [target.rows[0].email, target.rows[0].recoveryEmail].filter(
        (email): email is string => Boolean(email),
      );
      if (options.emailOtp && challengeEmails.length > 0) {
        const hashes = [
          ...new Set(challengeEmails.map((email) => hashOtpEmail(email, options.emailOtp!.secret))),
        ];
        const challenges = await client.query(
          'DELETE FROM email_otp_challenges WHERE email_hash = ANY($1::text[])',
          [hashes],
        );
        otpChallengesInvalidated = challenges.rowCount ?? 0;
      }
      // A pending email change carries its own codes; it must not survive the
      // reset either.
      const emailChange = await client.query(
        'DELETE FROM email_change_requests WHERE owner_id = $1',
        [id],
      );
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole,
          action: 'users.reset_credentials',
          targetType: 'user',
          targetId: id,
          metadata: {
            fromRole: target.rows[0].role,
            toRole: 'candidate',
            sessionsRevoked: revoked.rowCount ?? 0,
            recoveryEmailCleared: target.rows[0].recoveryEmail !== null,
            otpChallengesInvalidated,
            emailChangeRequestsInvalidated: emailChange.rowCount ?? 0,
          },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return {
        id,
        role: 'candidate',
        sessionsRevoked: revoked.rowCount ?? 0,
        recoveryEmailCleared: target.rows[0].recoveryEmail !== null,
        otpChallengesInvalidated,
      };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  // DSAR execution (16.10). The owner may withdraw an open request and, once an
  // access request is completed, download a JSON export of their own stored
  // data. The export never contains password/TOTP material, token digests,
  // photo bytes or resume file contents. Administrators start, complete or
  // reject from the queue; completing rectification applies a bounded profile
  // correction, and completing erasure deletes the account and its rows in one
  // transaction after any stored resume objects are removed. Audit rows and
  // the completed request itself survive with the owner link nulled, as proof
  // the request was honoured. Backups and third-party copies are outside this
  // route and stay governed by the published retention wording.
  app.post('/api/account/privacy-requests/:id/withdraw', async (request) => {
    await requirePermission(request, 'privacy:request');
    if (!(await consumeRateLimit(request, `privacy-withdraw:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many requests');
    const { id } = identifier.parse(request.params);
    const updated = await database.pool.query(
      `UPDATE privacy_requests
       SET status = 'withdrawn', resolved_at = now(), updated_at = now()
       WHERE id = $1 AND owner_id = $2 AND status IN ('received', 'in_progress')
       RETURNING ${privacyRequestColumns}`,
      [id, request.ownerId!],
    );
    if (!updated.rows[0]) throw new HttpError(404, 'Open privacy request not found');
    return withOverdue(updated.rows[0] as never);
  });
  app.get('/api/account/privacy-requests/:id/receipt', async (request, reply) => {
    await requirePermission(request, 'privacy:request');
    if (!(await consumeRateLimit(request, `privacy-receipt:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const { id } = identifier.parse(request.params);
    // Deletion/consent evidence (12.17): the owner can download a receipt
    // for their own request at any status. It carries request facts only —
    // no administrator notes, no other account data — and states plainly
    // that backups and third-party copies follow the retention wording.
    const found = await database.pool.query(
      `SELECT ${privacyRequestColumns} FROM privacy_requests
       WHERE id = $1 AND owner_id = $2`,
      [id, request.ownerId!],
    );
    if (!found.rows[0]) throw new HttpError(404, 'Privacy request not found');
    const row = withOverdue(found.rows[0] as never) as unknown as Record<string, unknown>;
    return reply
      .header(
        'Content-Disposition',
        `attachment; filename="careerscope-privacy-receipt-${id}.json"`,
      )
      .type('application/json; charset=utf-8')
      .send({
        schemaVersion: 1,
        requestId: row.id,
        type: row.type,
        status: row.status,
        createdAt: row.createdAt,
        dueAt: row.dueAt,
        resolvedAt: row.resolvedAt,
        overdue: row.overdue,
        note: 'Backups and third-party copies are governed by the published retention wording.',
      });
  });
  app.get('/api/account/privacy-export', async (request, reply) => {
    await requirePermission(request, 'privacy:request');
    if (!(await consumeRateLimit(request, `privacy-export:${request.ownerId!}`, 5, 86400)))
      throw new HttpError(429, 'Too many exports. Try again later.');
    // Instant self-service export (18.15): any signed-in owner can download
    // their own bundle immediately; the access-request flow remains for
    // assisted/rectification/erasure handling. Rate-limited above.
    const ownerId = request.ownerId!;
    const [
      account,
      profile,
      leads,
      searchesList,
      uploadsList,
      builder,
      preferences,
      requests,
      reports,
      savedSearchesList,
      offersList,
      interviewRoundsList,
      statusProposalsList,
      skillStudyPlansList,
      networkContactsList,
      referralMessagesList,
      recruiterSchedulesList,
      recruiterMessagesList,
      candidateVerification,
      acceptancesList,
      sessionsList,
      pendingEmailChange,
      profilePhoto,
      applicationStagesList,
      leadHistoryList,
      acknowledgementsList,
      jobFeedbackList,
      searchJobsList,
      runEventsList,
      interviewDocumentsList,
      resumeResultsList,
      resumeFieldCorrectionsList,
      resumeSkillCorrectionsList,
      resumeVersionGroupsList,
      jobSightingsList,
      notificationEventsList,
      notificationDeliveriesList,
      supportCasesList,
      candidateConsent,
      referrerProfile,
      referralRequestsList,
      recruiterInvitationsList,
      employerMembershipsList,
      employerInvitationsList,
      aiUsageList,
      moderatedSubjectsList,
      authoredContentList,
      submittedPostingsList,
    ] = await Promise.all([
      database.pool.query(
        `SELECT id, email, role, email_verified_at AS "emailVerifiedAt",
                  recovery_email AS "recoveryEmail",
                  recovery_email_verified_at AS "recoveryEmailVerifiedAt",
                  age_screen_passed AS "ageScreenPassed",
                  suspended_at AS "suspendedAt",
                  totp_enabled_at AS "totpEnabledAt",
                  created_at AS "createdAt" FROM users WHERE id = $1`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT data, revision,
                scheduled_discovery_enabled AS "scheduledDiscoveryEnabled",
                updated_at AS "updatedAt"
           FROM candidate_profiles WHERE owner_id = $1`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, status, notes, tags, data, revision,
                status_changed_at AS "statusChangedAt",
                liveness_status AS "livenessStatus",
                liveness_checked_at AS "livenessCheckedAt",
                application_evidence AS "applicationEvidence", withdrawal,
                custom_stage_id AS "customStageId",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM saved_leads WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 500`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, status, request, matching_profile AS "matchingProfile",
                profile_revision AS "profileRevision",
                source_outcomes AS "sourceOutcomes", created_at AS "createdAt"
           FROM search_runs WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 200`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, content_type AS "contentType", bytes, target_role AS "targetRole",
                  version_group_id AS "versionGroupId",
                  version_number AS "versionNumber", status,
                  created_at AS "createdAt", updated_at AS "updatedAt"
           FROM resume_uploads WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, group_id AS "groupId", version, title, template_id AS "templateId",
                  document, created_at AS "createdAt"
           FROM resume_builder_documents WHERE owner_id = $1
           ORDER BY created_at DESC LIMIT 100`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT interview_reminders_in_app_enabled AS "interviewRemindersInAppEnabled",
                interview_email_enabled AS "interviewEmailEnabled",
                job_match_in_app_enabled AS "jobMatchInAppEnabled",
                job_match_email_enabled AS "jobMatchEmailEnabled",
                application_in_app_enabled AS "applicationInAppEnabled",
                application_email_enabled AS "applicationEmailEnabled",
                recruiter_in_app_enabled AS "recruiterInAppEnabled",
                recruiter_email_enabled AS "recruiterEmailEnabled",
                locale, time_zone AS "timeZone",
                quiet_hours_enabled AS "quietHoursEnabled",
                quiet_hours_start AS "quietHoursStart",
                quiet_hours_end AS "quietHoursEnd",
                digest_mode AS "digestMode", digest_time AS "digestTime",
                job_match_threshold_percent AS "jobMatchThresholdPercent",
                updated_at AS "updatedAt"
           FROM notification_preferences WHERE owner_id = $1`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT ${privacyRequestColumns} FROM privacy_requests
           WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, subject_type AS "subjectType", subject_id AS "subjectId",
                reason, details, status, decided_at AS "decidedAt",
                appeal_reason AS "appealReason", appeal_count AS "appealCount",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM moderation_cases
           WHERE reporter_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, name, query, schedule, alert_enabled AS "alertEnabled",
                last_alerted_at AS "lastAlertedAt", created_at AS "createdAt",
                updated_at AS "updatedAt"
           FROM saved_searches WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, label, currency, components, lead_id AS "leadId",
                decision_status AS "decisionStatus",
                decision_deadline::text AS "decisionDeadline",
                negotiation_note AS "negotiationNote",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM offers WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [ownerId],
      ),
      // Interview rounds including candidate-recorded feedback (11.12);
      // erasure already deletes the whole table by owner.
      database.pool.query(
        `SELECT id, lead_id AS "leadId", title, starts_at AS "startsAt",
                time_zone AS "timeZone", format, status, contacts, checklist,
                notes, reminder_at AS "reminderAt",
                feedback_outcome AS "feedbackOutcome",
                feedback_outcome_reason AS "feedbackOutcomeReason",
                feedback_strengths AS "feedbackStrengths",
                feedback_improvements AS "feedbackImprovements",
                feedback_follow_up_action AS "feedbackFollowUpAction",
                feedback_follow_up_at AS "feedbackFollowUpAt",
                revision, created_at AS "createdAt", updated_at AS "updatedAt"
           FROM interview_rounds WHERE owner_id = $1
           ORDER BY starts_at, id LIMIT 500`,
        [ownerId],
      ),
      // Status proposals (12.16): classification, signals, hash and length
      // only — the pasted text was never stored, so none can be exported.
      // Fraud-investigation notes are internal moderation work product and
      // are not part of a reporter's export.
      database.pool.query(
        `SELECT id, lead_id AS "leadId", proposed_status AS "proposedStatus",
                confidence, signals, snippet_hash AS "snippetHash",
                snippet_length AS "snippetLength", base_status AS "baseStatus",
                state, created_at AS "createdAt", decided_at AS "decidedAt"
           FROM lead_status_proposals WHERE owner_id = $1
           ORDER BY created_at DESC LIMIT 500`,
        [ownerId],
      ),
      // Skill study plan (15.11): the candidate's own entries only; no
      // learning-path content exists to export.
      database.pool.query(
        `SELECT id, skill, status, target_date::text AS "targetDate", note,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM skill_study_plans WHERE owner_id = $1
           ORDER BY created_at ASC, id ASC LIMIT 50`,
        [ownerId],
      ),
      // Networking contacts (Batch 129): the candidate's own records only.
      database.pool.query(
        `SELECT id, name, company, role, relationship, email,
                profile_url AS "profileUrl",
                last_contacted_on::text AS "lastContactedOn",
                next_follow_up_on::text AS "nextFollowUpOn", note,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM network_contacts WHERE owner_id = $1
           ORDER BY next_follow_up_on ASC NULLS LAST, lower(name) ASC, id ASC LIMIT 200`,
        [ownerId],
      ),
      // Referral messages (14.06) the owner sent; messages received from the
      // other participant are that person's data and are not exported here.
      database.pool.query(
        `SELECT id, request_id AS "requestId", body, created_at AS "createdAt"
           FROM referral_messages WHERE sender_id = $1
           ORDER BY created_at ASC, id ASC LIMIT 500`,
        [ownerId],
      ),
      // Recruiter interview schedules (13.13) proposed to the owner as
      // candidate, including participant-only details.
      database.pool.query(
        `SELECT id, invitation_id AS "invitationId", employer_id AS "employerId",
                starts_at AS "startsAt", ends_at AS "endsAt",
                time_zone AS "timeZone", format, details, status,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM recruiter_interview_schedules WHERE candidate_id = $1
           ORDER BY starts_at ASC, id ASC LIMIT 200`,
        [ownerId],
      ),
      // Recruiter messages (13.11) the owner sent; messages received from
      // the other participant are that person's data and are not exported
      // here.
      database.pool.query(
        `SELECT id, invitation_id AS "invitationId", body, created_at AS "createdAt"
           FROM recruiter_messages WHERE sender_id = $1
           ORDER BY created_at ASC, id ASC LIMIT 500`,
        [ownerId],
      ),
      // Candidate attestation (16.05): the owner's own claim and its review
      // state. No identity documents exist, so none can be exported; the
      // decider reference is an administrator identifier and is omitted.
      database.pool.query(
        `SELECT status, statement,
                confirms_own_profile AS "confirmsOwnProfile",
                confirms_accurate AS "confirmsAccurate",
                submitted_at AS "submittedAt", decided_at AS "decidedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM candidate_verifications WHERE owner_id = $1`,
        [ownerId],
      ),
      // Remaining owner-scoped tables (DSAR completeness). Every query names
      // its columns explicitly: digests, hashes, token material, encrypted
      // parsed text, photo bytes and other participants' identifiers are
      // never selected, so a future column cannot leak by default.
      database.pool.query(
        `SELECT id, document, version, accepted,
                recorded_at AS "recordedAt", sequence::text AS sequence
           FROM account_acceptances WHERE owner_id = $1
           ORDER BY sequence ASC LIMIT 500`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, device_label AS "deviceLabel", created_at AS "createdAt",
                last_used_at AS "lastUsedAt", expires_at AS "expiresAt",
                access_expires_at AS "accessExpiresAt",
                revoked_at AS "revokedAt"
           FROM sessions WHERE owner_id = $1
           ORDER BY created_at DESC NULLS LAST LIMIT 100`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT new_email AS "newEmail",
                current_verified_at AS "currentVerifiedAt",
                new_verified_at AS "newVerifiedAt",
                expires_at AS "expiresAt", created_at AS "createdAt"
           FROM email_change_requests WHERE owner_id = $1`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT octet_length(image) AS bytes, updated_at AS "updatedAt"
           FROM profile_photos WHERE owner_id = $1`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, name, position, created_at AS "createdAt"
           FROM application_stages WHERE owner_id = $1
           ORDER BY position ASC, id ASC LIMIT 100`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, lead_id AS "leadId", revision, status,
                previous_status AS "previousStatus",
                notes_changed AS "notesChanged",
                application_evidence_changed AS "applicationEvidenceChanged",
                application_evidence AS "applicationEvidence",
                withdrawal_changed AS "withdrawalChanged", withdrawal,
                status_source AS "statusSource",
                tags_changed AS "tagsChanged", tags,
                created_at AS "createdAt"
           FROM lead_history WHERE owner_id = $1
           ORDER BY created_at DESC, id DESC LIMIT 1000`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, lead_id AS "leadId", received_at AS "receivedAt",
                source, reference
           FROM employer_application_acknowledgements WHERE owner_id = $1
           ORDER BY received_at DESC, id DESC LIMIT 500`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, job_id AS "jobId", reason,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM job_feedback WHERE owner_id = $1
           ORDER BY created_at DESC LIMIT 500`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, run_id AS "runId", fingerprint, data
           FROM search_jobs WHERE owner_id = $1 ORDER BY id ASC LIMIT 1000`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, run_id AS "runId", type, detail,
                sequence::text AS sequence, created_at AS "createdAt"
           FROM run_events WHERE owner_id = $1
           ORDER BY sequence DESC LIMIT 1000`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT round_id AS "roundId", upload_id AS "uploadId",
                created_at AS "createdAt"
           FROM interview_round_documents WHERE owner_id = $1
           ORDER BY created_at DESC LIMIT 500`,
        [ownerId],
      ),
      // Parsed resume fields are the owner's own data and are included; the
      // raw file and the encrypted extracted text are not.
      database.pool.query(
        `SELECT upload_id AS "uploadId", status, parsed,
                error_code AS "errorCode", created_at AS "createdAt"
           FROM resume_results WHERE owner_id = $1
           ORDER BY created_at DESC LIMIT 100`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT upload_id AS "uploadId", field, decision, value,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM resume_field_corrections WHERE owner_id = $1
           ORDER BY upload_id ASC, field ASC LIMIT 1000`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT upload_id AS "uploadId", skill, decision, replacement,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM resume_skill_corrections WHERE owner_id = $1
           ORDER BY upload_id ASC, skill ASC LIMIT 1000`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, target_role AS "targetRole",
                next_version_number AS "nextVersionNumber"
           FROM resume_version_groups WHERE owner_id = $1
           ORDER BY target_role ASC LIMIT 100`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT fingerprint, title, company,
                first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt",
                sightings, first_posted_at AS "firstPostedAt",
                last_posted_at AS "lastPostedAt",
                repost_count AS "repostCount", last_run_id AS "lastRunId"
           FROM job_sightings WHERE owner_id = $1
           ORDER BY last_seen_at DESC LIMIT 1000`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, kind, template, locale, payload,
                created_at AS "createdAt", read_at AS "readAt",
                retired_at AS "retiredAt"
           FROM notification_events WHERE owner_id = $1
           ORDER BY created_at DESC LIMIT 500`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT d.event_id AS "eventId", d.channel, d.status, d.attempts,
                d.available_at AS "availableAt",
                d.delivered_at AS "deliveredAt"
           FROM notification_deliveries d
           JOIN notification_events e ON e.id = d.event_id
           WHERE e.owner_id = $1
           ORDER BY d.available_at DESC LIMIT 1000`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, reason, opened_at AS "openedAt",
                expires_at AS "expiresAt", closed_at AS "closedAt"
           FROM support_cases WHERE owner_id = $1
           ORDER BY opened_at DESC LIMIT 100`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT discoverable, withdrawn_at AS "withdrawnAt",
                updated_at AS "updatedAt"
           FROM candidate_consents WHERE owner_id = $1`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT company_name AS "companyName",
                company_domain AS "companyDomain",
                work_email_domain AS "workEmailDomain",
                verification_status AS "verificationStatus",
                association_verified AS "associationVerified", available,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM referrer_profiles WHERE owner_id = $1`,
        [ownerId],
      ),
      // The request message is the candidate's words: exported only when the
      // owner sent it, never when they merely received it as referrer. The
      // other participant's identifier is omitted either way.
      database.pool.query(
        `SELECT id,
                CASE WHEN candidate_id = $1 THEN 'candidate' ELSE 'referrer' END
                  AS role,
                status,
                CASE WHEN candidate_id = $1 THEN message END AS message,
                candidate_consented AS "candidateConsented",
                referrer_consented AS "referrerConsented", outcome,
                revoked_at AS "revokedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM referral_requests
           WHERE candidate_id = $1 OR referrer_id = $1
           ORDER BY created_at DESC LIMIT 200`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, employer_id AS "employerId", status,
                pipeline_stage AS "pipelineStage",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM recruiter_invitations WHERE candidate_id = $1
           ORDER BY created_at DESC LIMIT 200`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT employer_id AS "employerId", team_role AS "teamRole",
                created_at AS "createdAt"
           FROM employer_members WHERE user_id = $1
           ORDER BY created_at ASC LIMIT 100`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, employer_id AS "employerId", team_role AS "teamRole",
                status, expires_at AS "expiresAt",
                responded_at AS "respondedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM employer_member_invitations WHERE invited_user_id = $1
           ORDER BY created_at DESC LIMIT 100`,
        [ownerId],
      ),
      // Usage counts only; internal cost figures are not the owner's data.
      database.pool.query(
        `SELECT usage_day::text AS "usageDay",
                settled_attempts AS "settledAttempts",
                updated_at AS "updatedAt"
           FROM ai_user_usage WHERE owner_id = $1
           ORDER BY usage_day DESC LIMIT 400`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT subject_type AS "subjectType", subject_id AS "subjectId",
                hidden_at AS "hiddenAt"
           FROM moderated_subjects
           WHERE subject_type IN ('account', 'profile') AND subject_id = $1::text`,
        [ownerId],
      ),
      // Authored content is the owner's own free text: draft, published
      // and scheduled wording are all included, not just slug/status
      // metadata.
      database.pool.query(
        `SELECT slug, status, title, summary,
                meta_title AS "metaTitle", meta_description AS "metaDescription",
                sections, published_title AS "publishedTitle",
                published_summary AS "publishedSummary",
                published_meta_title AS "publishedMetaTitle",
                published_meta_description AS "publishedMetaDescription",
                published_sections AS "publishedSections",
                published_version AS "publishedVersion",
                published_at AS "publishedAt",
                scheduled_title AS "scheduledTitle",
                scheduled_summary AS "scheduledSummary",
                scheduled_meta_title AS "scheduledMetaTitle",
                scheduled_meta_description AS "scheduledMetaDescription",
                scheduled_sections AS "scheduledSections",
                scheduled_publish_at AS "scheduledPublishAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM content_entries WHERE author_id = $1
           ORDER BY created_at DESC LIMIT 200`,
        [ownerId],
      ),
      // Postings the owner submitted are their own free text too; the
      // approver identifier is an administrator reference and is omitted.
      database.pool.query(
        `SELECT id, employer_id AS "employerId", title, description, status,
                expires_at AS "expiresAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM employer_postings WHERE submitted_by = $1
           ORDER BY created_at DESC LIMIT 200`,
        [ownerId],
      ),
    ]);
    // A section that filled its cap may be incomplete; say so in the bundle
    // instead of silently truncating a data-subject export.
    const capped: Array<[string, unknown[], number]> = [
      ['savedLeads', leads.rows, 500],
      ['searches', searchesList.rows, 200],
      ['resumeUploads', uploadsList.rows, 100],
      ['resumeBuilderDocuments', builder.rows, 100],
      ['privacyRequests', requests.rows, 50],
      ['moderationReports', reports.rows, 50],
      ['savedSearches', savedSearchesList.rows, 50],
      ['offers', offersList.rows, 50],
      ['interviewRounds', interviewRoundsList.rows, 500],
      ['statusProposals', statusProposalsList.rows, 500],
      ['skillStudyPlans', skillStudyPlansList.rows, 50],
      ['networkContacts', networkContactsList.rows, 200],
      ['referralMessagesSent', referralMessagesList.rows, 500],
      ['recruiterInterviewSchedules', recruiterSchedulesList.rows, 200],
      ['recruiterMessagesSent', recruiterMessagesList.rows, 500],
      ['accountAcceptances', acceptancesList.rows, 500],
      ['sessions', sessionsList.rows, 100],
      ['applicationStages', applicationStagesList.rows, 100],
      ['leadHistory', leadHistoryList.rows, 1000],
      ['employerApplicationAcknowledgements', acknowledgementsList.rows, 500],
      ['jobFeedback', jobFeedbackList.rows, 500],
      ['searchJobs', searchJobsList.rows, 1000],
      ['runEvents', runEventsList.rows, 1000],
      ['interviewRoundDocuments', interviewDocumentsList.rows, 500],
      ['resumeResults', resumeResultsList.rows, 100],
      ['resumeFieldCorrections', resumeFieldCorrectionsList.rows, 1000],
      ['resumeSkillCorrections', resumeSkillCorrectionsList.rows, 1000],
      ['resumeVersionGroups', resumeVersionGroupsList.rows, 100],
      ['jobSightings', jobSightingsList.rows, 1000],
      ['notificationEvents', notificationEventsList.rows, 500],
      ['notificationDeliveries', notificationDeliveriesList.rows, 1000],
      ['supportCases', supportCasesList.rows, 100],
      ['referralRequests', referralRequestsList.rows, 200],
      ['recruiterInvitations', recruiterInvitationsList.rows, 200],
      ['employerMemberships', employerMembershipsList.rows, 100],
      ['employerMemberInvitations', employerInvitationsList.rows, 100],
      ['aiUsage', aiUsageList.rows, 400],
      ['authoredContent', authoredContentList.rows, 200],
      ['submittedPostings', submittedPostingsList.rows, 200],
    ];
    const bundle = {
      exportedAt: new Date().toISOString(),
      account: account.rows[0] ?? null,
      profile: profile.rows[0] ?? null,
      savedLeads: leads.rows,
      searches: searchesList.rows,
      resumeUploads: uploadsList.rows,
      resumeBuilderDocuments: builder.rows,
      notificationPreferences: preferences.rows[0] ?? null,
      privacyRequests: requests.rows,
      moderationReports: reports.rows,
      savedSearches: savedSearchesList.rows,
      offers: offersList.rows,
      interviewRounds: interviewRoundsList.rows,
      statusProposals: statusProposalsList.rows,
      skillStudyPlans: skillStudyPlansList.rows,
      networkContacts: networkContactsList.rows,
      referralMessagesSent: referralMessagesList.rows,
      recruiterInterviewSchedules: recruiterSchedulesList.rows,
      recruiterMessagesSent: recruiterMessagesList.rows,
      candidateVerification: candidateVerification.rows[0] ?? null,
      accountAcceptances: acceptancesList.rows,
      sessions: sessionsList.rows,
      pendingEmailChange: pendingEmailChange.rows[0] ?? null,
      profilePhoto: profilePhoto.rows[0] ?? null,
      applicationStages: applicationStagesList.rows,
      leadHistory: leadHistoryList.rows,
      employerApplicationAcknowledgements: acknowledgementsList.rows,
      jobFeedback: jobFeedbackList.rows,
      searchJobs: searchJobsList.rows,
      runEvents: runEventsList.rows,
      interviewRoundDocuments: interviewDocumentsList.rows,
      resumeResults: resumeResultsList.rows,
      resumeFieldCorrections: resumeFieldCorrectionsList.rows,
      resumeSkillCorrections: resumeSkillCorrectionsList.rows,
      resumeVersionGroups: resumeVersionGroupsList.rows,
      jobSightings: jobSightingsList.rows,
      notificationEvents: notificationEventsList.rows,
      notificationDeliveries: notificationDeliveriesList.rows,
      supportCases: supportCasesList.rows,
      candidateConsent: candidateConsent.rows[0] ?? null,
      referrerProfile: referrerProfile.rows[0] ?? null,
      referralRequests: referralRequestsList.rows,
      recruiterInvitations: recruiterInvitationsList.rows,
      employerMemberships: employerMembershipsList.rows,
      employerMemberInvitations: employerInvitationsList.rows,
      aiUsage: aiUsageList.rows,
      moderatedSubjects: moderatedSubjectsList.rows,
      authoredContent: authoredContentList.rows,
      submittedPostings: submittedPostingsList.rows,
      completeness: {
        possiblyTruncatedSections: capped
          .filter(([, rows, cap]) => rows.length >= cap)
          .map(([section]) => section),
        excluded: [
          'passwords, authenticator secrets, session and one-time-code digests',
          'raw resume file contents and encrypted extracted resume text',
          'profile photo bytes (size and update time only)',
          'messages and identifiers belonging to other participants',
          'internal moderation, fraud-investigation and audit work product (including moderation decision notes and privacy-request resolution notes, which are administrator work product; the request outcome and dates are included)',
          'internal cost figures, delivery error details and support-case opener references',
          'internal identifiers: request fingerprints/hashes, idempotency and dedupe keys, storage bucket/object references',
          'secret-shaped values found inside free text or JSON documents are redacted, and over-long values are truncated with a marker (see completeness.sanitisation)',
        ],
      },
      note: 'Resume file contents, profile photo bytes, passwords, authenticator secrets and session tokens are never included.',
    };
    // Final pass over the assembled bundle: JSON/free-text sections are
    // bounded and secret-shaped content is redacted (see admin.ts), with the
    // counts stated in completeness instead of silently altering the export.
    const sanitised = sanitisePrivacyExport(bundle);
    const exportBundle = sanitised.value as typeof bundle;
    (exportBundle.completeness as Record<string, unknown>).sanitisation = {
      redactedFields: sanitised.redactedCount,
      truncatedFields: sanitised.truncatedCount,
    };
    return reply
      .header('content-type', 'application/json; charset=utf-8')
      .header('content-disposition', 'attachment; filename="careerscope-export.json"')
      .send(JSON.stringify(exportBundle, null, 2));
  });
  app.post('/api/admin/privacy-requests/:id/decision', async (request) => {
    const actorRole = await requirePermission(request, 'privacy:decide');
    const { id } = identifier.parse(request.params);
    const input = privacyDecisionSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `admin-privacy-decide:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many requests');
    const existing = await database.pool.query<{
      ownerId: string | null;
      type: PrivacyRequestType;
      status: PrivacyRequestStatus;
    }>('SELECT owner_id AS "ownerId", type, status FROM privacy_requests WHERE id = $1', [id]);
    if (!existing.rows[0]) throw new HttpError(404, 'Privacy request not found');
    const next = privacyTransition(existing.rows[0].status, input.action);
    if (!next) throw new HttpError(409, 'That decision is not available for this request');
    const ownerId = existing.rows[0].ownerId;
    const completing = input.action === 'complete';
    // Fields that do not match this request must never be silently
    // ignored while the decision completes as if they had been applied:
    // a profile patch belongs only to a completing rectification, and an
    // erasure confirmation only to a completing erasure.
    if (input.profilePatch && !(completing && existing.rows[0].type === 'rectification'))
      throw new HttpError(
        409,
        'Profile corrections apply only when completing a rectification request',
      );
    if (input.confirmErasure !== undefined && !(completing && existing.rows[0].type === 'erasure'))
      throw new HttpError(
        409,
        'Erasure confirmation applies only when completing an erasure request',
      );
    // Uploads whose stored object this attempt has removed or cancelled.
    // The transaction re-reads the upload set under lock and refuses if a
    // new upload appeared meanwhile: deleting its row without removing its
    // object would orphan resume content after erasure.
    const handledUploadIds = new Set<string>();
    const removedObjectIds = new Set<string>();
    if (completing && existing.rows[0].type === 'erasure') {
      if (input.confirmErasure !== true)
        throw new HttpError(409, 'Erasure needs explicit confirmation');
      if (!ownerId) throw new HttpError(409, 'This account has already been erased');
      if (ownerId === request.ownerId)
        throw new HttpError(409, 'Another administrator must complete your own erasure');
      const target = await database.pool.query<{ role: string }>(
        'SELECT role FROM users WHERE id = $1',
        [ownerId],
      );
      if (!target.rows[0]) throw new HttpError(409, 'This account has already been erased');
      if (target.rows[0].role !== 'candidate' && actorRole !== 'super_admin')
        throw new HttpError(403, 'Only a super admin can erase a privileged account');
      // Stored resume objects go first; if storage cannot remove them the
      // account stays intact and the request stays open for a retry. An
      // upload still in flight has no object version yet but may already
      // have published its object, so it is cancelled (the marker blocks a
      // late publish) rather than ignored. A cancelled upload's marker is
      // an HMAC only and is reclaimed by the storage sweep.
      const stored = await database.pool.query<{
        id: string;
        bucket: string;
        sha256: string;
        bytes: number;
        contentType: string;
        objectVersion: string | null;
        status: string;
      }>(
        `SELECT id, bucket, sha256, bytes, content_type AS "contentType",
                object_version AS "objectVersion", status
         FROM resume_uploads WHERE owner_id = $1`,
        [ownerId],
      );
      const live = stored.rows.filter((record) => record.status !== 'cancelled');
      if (live.length > 0 && !options.resumeStorage)
        throw new HttpError(503, 'Resume storage unavailable; erasure cannot complete yet');
      for (const record of stored.rows) {
        handledUploadIds.add(record.id);
        if (record.status === 'cancelled') continue;
        const storage = options.resumeStorage!;
        if (record.bucket !== storage.bucket)
          throw new HttpError(409, 'Resume storage changed; erasure cannot complete yet');
        const object = {
          ownerId,
          resumeId: record.id,
          sha256: record.sha256,
          bytes: record.bytes,
          contentType: record.contentType as 'application/pdf',
        };
        if (record.objectVersion) {
          await storage.delete(object, record.objectVersion, AbortSignal.timeout(15000));
          removedObjectIds.add(record.id);
        } else if (storage.cancelUpload) {
          await storage.cancelUpload(object, AbortSignal.timeout(15000));
        } else {
          throw new HttpError(
            409,
            'A resume upload is still in progress; erasure cannot complete yet',
          );
        }
      }
    }
    if (completing && existing.rows[0].type === 'rectification' && !input.profilePatch)
      throw new HttpError(409, 'Rectification needs the corrected profile fields');
    if (completing && existing.rows[0].type === 'rectification' && !ownerId)
      throw new HttpError(409, 'This account has already been erased');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const locked = await client.query<{
        ownerId: string | null;
        type: PrivacyRequestType;
        status: PrivacyRequestStatus;
      }>(
        'SELECT owner_id AS "ownerId", type, status FROM privacy_requests WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!locked.rows[0] || privacyTransition(locked.rows[0].status, input.action) !== next)
        throw new HttpError(409, 'That decision is not available for this request');
      // Erasure guards are re-checked under lock: the pre-transaction reads
      // can race a role promotion, a new resume upload, or another erasure.
      let erasureEmails: string[] = [];
      if (completing && locked.rows[0].type === 'erasure') {
        const targetId = locked.rows[0].ownerId;
        if (!targetId) throw new HttpError(409, 'This account has already been erased');
        if (targetId === request.ownerId)
          throw new HttpError(409, 'Another administrator must complete your own erasure');
        const target = await client.query<{
          role: string;
          email: string | null;
          recoveryEmail: string | null;
        }>(
          `SELECT role, email, recovery_email AS "recoveryEmail"
             FROM users WHERE id = $1 FOR UPDATE`,
          [targetId],
        );
        if (!target.rows[0]) throw new HttpError(409, 'This account has already been erased');
        if (target.rows[0].role !== 'candidate' && actorRole !== 'super_admin')
          throw new HttpError(403, 'Only a super admin can erase a privileged account');
        const uploadsNow = await client.query<{
          id: string;
          objectVersion: string | null;
        }>(
          `SELECT id, object_version AS "objectVersion"
             FROM resume_uploads WHERE owner_id = $1 FOR UPDATE`,
          [targetId],
        );
        for (const upload of uploadsNow.rows) {
          if (
            !handledUploadIds.has(upload.id) ||
            (upload.objectVersion && !removedObjectIds.has(upload.id))
          )
            throw new HttpError(
              409,
              'Resume storage changed; erasure cannot complete yet. Retry the decision.',
            );
        }
        const pending = await client.query<{ newEmail: string }>(
          'SELECT new_email AS "newEmail" FROM email_change_requests WHERE owner_id = $1',
          [targetId],
        );
        erasureEmails = [
          target.rows[0].email,
          target.rows[0].recoveryEmail,
          pending.rows[0]?.newEmail ?? null,
        ].filter((email): email is string => Boolean(email));
      }
      const metadata: Record<string, string | number> = {
        type: locked.rows[0].type,
        from: locked.rows[0].status,
        to: next,
      };
      if (completing && locked.rows[0].type === 'rectification' && locked.rows[0].ownerId) {
        const patch = input.profilePatch!;
        const corrected = await client.query(
          `UPDATE candidate_profiles
           SET data = jsonb_set(
                 jsonb_set(
                   jsonb_set(data, '{candidate,fullName}',
                     COALESCE(to_jsonb($2::text), data->'candidate'->'fullName')),
                   '{candidate,phone}',
                   COALESCE(to_jsonb($3::text), data->'candidate'->'phone')),
                 '{candidate,location}',
                 COALESCE(to_jsonb($4::text), data->'candidate'->'location')),
               revision = revision + 1, updated_at = now()
           WHERE owner_id = $1`,
          [
            locked.rows[0].ownerId,
            patch.fullName ?? null,
            patch.phone ?? null,
            patch.location ?? null,
          ],
        );
        if (!corrected.rowCount)
          throw new HttpError(409, 'This account has no profile to correct yet');
        metadata.correctedFields = Object.keys(patch).join(',');
        // Location is matching-relevant: a rectified location must rescore
        // stored matches exactly like a profile save does (7.12), otherwise
        // matches stay stale until some unrelated trigger. Same durable
        // command, same transaction; name/phone corrections enqueue nothing.
        if (patch.location !== undefined) {
          const searches = await client.query(
            `SELECT 1 FROM search_runs WHERE owner_id = $1
             AND status IN ('queued', 'running', 'completed', 'partial') LIMIT 1`,
            [locked.rows[0].ownerId],
          );
          if (searches.rowCount) {
            const recompute = {
              id: randomUUID(),
              type: 'search.recompute',
              version: 1,
              aggregateId: locked.rows[0].ownerId,
              ownerId: locked.rows[0].ownerId,
              occurredAt: new Date().toISOString(),
              correlationId: locked.rows[0].ownerId,
            };
            await client.query('INSERT INTO outbox_events (id, command) VALUES ($1, $2::jsonb)', [
              recompute.id,
              JSON.stringify(recompute),
            ]);
          }
        }
      }
      const updated = await client.query(
        `UPDATE privacy_requests
         SET status = $2, handled_by = $3,
             resolution_note = COALESCE($4, resolution_note),
             resolved_at = CASE WHEN $2 IN ('completed', 'rejected') THEN now() ELSE resolved_at END,
             updated_at = now()
         WHERE id = $1
         RETURNING ${privacyRequestColumns}, owner_id AS "ownerId",
                   handled_by AS "handledBy", resolution_note AS "resolutionNote"`,
        [id, next, request.ownerId!, input.note ?? null],
      );
      if (completing && locked.rows[0].type === 'erasure' && locked.rows[0].ownerId) {
        const targetId = locked.rows[0].ownerId;
        // Every owner-scoped table is deleted explicitly in dependency
        // order, including tables that would also cascade: erasure must not
        // silently depend on a foreign key staying CASCADE, and the audit
        // count must reflect what was actually removed. Retained by design,
        // with the owner link nulled by their foreign keys: privacy and
        // moderation cases, fraud investigations, employer postings and
        // authored content; audit rows keep the actor id as proof of who
        // acted. Messages the owner received belong to their senders and
        // stay in those threads; the owner's sent messages are deleted.
        const deletions: Array<[string, string]> = [
          [
            'notification_dead_letters',
            'event_id IN (SELECT id FROM notification_events WHERE owner_id = $1)',
          ],
          [
            'notification_deliveries',
            'event_id IN (SELECT id FROM notification_events WHERE owner_id = $1)',
          ],
          ['notification_events', 'owner_id = $1'],
          ['referral_messages', 'sender_id = $1'],
          ['recruiter_messages', 'sender_id = $1'],
          ['recruiter_interview_schedules', 'candidate_id = $1 OR proposed_by = $1'],
          ['referral_requests', 'candidate_id = $1 OR referrer_id = $1'],
          ['recruiter_invitations', 'candidate_id = $1'],
          ['interview_round_documents', 'owner_id = $1'],
          ['interview_rounds', 'owner_id = $1'],
          ['lead_status_proposals', 'owner_id = $1'],
          ['lead_history', 'owner_id = $1'],
          ['employer_application_acknowledgements', 'owner_id = $1'],
          ['job_feedback', 'owner_id = $1'],
          ['offers', 'owner_id = $1'],
          ['saved_searches', 'owner_id = $1'],
          ['skill_study_plans', 'owner_id = $1'],
          ['network_contacts', 'owner_id = $1'],
          ['saved_leads', 'owner_id = $1'],
          ['application_stages', 'owner_id = $1'],
          ['run_events', 'owner_id = $1'],
          ['search_jobs', 'owner_id = $1'],
          ['search_runs', 'owner_id = $1'],
          ['resume_field_corrections', 'owner_id = $1'],
          ['resume_skill_corrections', 'owner_id = $1'],
          ['resume_results', 'owner_id = $1'],
          ['resume_uploads', 'owner_id = $1'],
          ['resume_version_groups', 'owner_id = $1'],
          ['resume_builder_documents', 'owner_id = $1'],
          ['job_sightings', 'owner_id = $1'],
          ['candidate_profiles', 'owner_id = $1'],
          ['profile_photos', 'owner_id = $1'],
          ['notification_preferences', 'owner_id = $1'],
          ['candidate_consents', 'owner_id = $1'],
          ['candidate_verifications', 'owner_id = $1'],
          ['referrer_profiles', 'owner_id = $1'],
          ['support_cases', 'owner_id = $1'],
          ['email_change_requests', 'owner_id = $1'],
          ['employer_member_invitations', 'invited_user_id = $1'],
          ['employer_members', 'user_id = $1'],
          ['ai_user_usage', 'owner_id = $1'],
          ['account_acceptances', 'owner_id = $1'],
          ['sessions', 'owner_id = $1'],
          [
            'moderated_subjects',
            "subject_type IN ('account', 'profile') AND subject_id = $1::text",
          ],
          // Queued commands carry the owner id in their envelope and have no
          // foreign key to users; without this they (and their execution
          // leases) would outlive erasure indefinitely. Upload/result rows
          // referencing a command are already gone above.
          [
            'command_executions',
            "id IN (SELECT id FROM outbox_events WHERE command->>'ownerId' = $1::text)",
          ],
          ['outbox_events', "command->>'ownerId' = $1::text"],
        ];
        let removed = 0;
        for (const [table, predicate] of deletions) {
          const result = await client.query(`DELETE FROM ${table} WHERE ${predicate}`, [targetId]);
          removed += result.rowCount ?? 0;
        }
        // One-time-code challenges are keyed by an HMAC of the address, not
        // by owner; remove the ones for every address this account held.
        // Without the OTP secret configured they simply expire on their
        // short lifetime instead.
        if (options.emailOtp && erasureEmails.length > 0) {
          const hashes = erasureEmails.map((email) =>
            hashOtpEmail(email, options.emailOtp!.secret),
          );
          const challenges = await client.query(
            'DELETE FROM email_otp_challenges WHERE email_hash = ANY($1::text[])',
            [hashes],
          );
          removed += challenges.rowCount ?? 0;
        }
        // The request rows survive as proof (type, status, timestamps) with
        // the owner link nulled by the user deletion, but their free text
        // is the erased person's own words and does not survive with them.
        await client.query(
          `UPDATE privacy_requests SET details = '', resolution_note = NULL
            WHERE owner_id = $1`,
          [targetId],
        );
        // Moderation cases the erased person reported survive as queue
        // records with the reporter link nulled, but their own report and
        // appeal words do not survive with them (appeal_count resets so
        // the appeal-reason check constraint still holds).
        await client.query(
          `UPDATE moderation_cases SET details = '', appeal_reason = NULL, appeal_count = 0
            WHERE reporter_id = $1`,
          [targetId],
        );
        const erased = await client.query('DELETE FROM users WHERE id = $1', [targetId]);
        if (!erased.rowCount) throw new HttpError(409, 'This account has already been erased');
        metadata.erasedRows = removed;
      }
      // Through buildAuditEntry like every other privileged write, so
      // metadata redaction and identifier validation can never be
      // bypassed by this route.
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole,
          action: 'privacy.decide',
          targetType: 'privacy_request',
          targetId: id,
          metadata,
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return withOverdue(updated.rows[0] as never);
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  // Candidate verification (16.05), claims-only attestation. The candidate
  // confirms the profile details are their own and accurate, with an
  // optional bounded statement; an administrator reviews that claim
  // (candidates:read / candidates:decide, admin and above). No identity
  // documents are collected, no KYC happens, and `verified_claim` means
  // only that the claim was reviewed — never that identity was verified,
  // and no badge is exposed anywhere. Submission, withdrawal and decision
  // are audited in the same transaction with state only (the statement is
  // never copied into audit metadata). Registration stays closed (B-03);
  // these routes need a live session like every other account route.
  const candidateClaimColumns = `status, statement,
    confirms_own_profile AS "confirmsOwnProfile",
    confirms_accurate AS "confirmsAccurate",
    submitted_at AS "submittedAt", decided_at AS "decidedAt",
    updated_at AS "updatedAt"`;
  type CandidateClaimRow = {
    status: CandidateClaimStatus;
    statement: string;
    confirmsOwnProfile: boolean;
    confirmsAccurate: boolean;
    submittedAt: Date | null;
    decidedAt: Date | null;
    updatedAt: Date;
  };
  const candidateClaimView = (row: CandidateClaimRow | undefined) => ({
    verification: row ?? {
      status: 'none' as CandidateClaimViewStatus,
      statement: '',
      confirmsOwnProfile: false,
      confirmsAccurate: false,
      submittedAt: null,
      decidedAt: null,
      updatedAt: null,
    },
  });
  app.get('/api/account/verification', async (request) => {
    await requirePermission(request, 'verification:request');
    const result = await database.pool.query<CandidateClaimRow>(
      `SELECT ${candidateClaimColumns} FROM candidate_verifications WHERE owner_id = $1`,
      [request.ownerId!],
    );
    return candidateClaimView(result.rows[0]);
  });
  app.post('/api/account/verification', async (request, reply) => {
    const role = await requirePermission(request, 'verification:request');
    const input = candidateClaimSubmitSchema.parse(request.body);
    const statement = normalizeCandidateClaimStatement(input.statement);
    if (statement === null) throw new HttpError(400, 'Statement is too long');
    if (!(await consumeRateLimit(request, `candidate-verification:${request.ownerId!}`, 10, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{ status: CandidateClaimStatus }>(
        'SELECT status FROM candidate_verifications WHERE owner_id = $1 FOR UPDATE',
        [request.ownerId!],
      );
      const current: CandidateClaimViewStatus = found.rows[0]?.status ?? 'none';
      if (!canSubmitCandidateClaim(current))
        throw new HttpError(409, 'This claim cannot be submitted again right now');
      const saved = await client.query<CandidateClaimRow>(
        `INSERT INTO candidate_verifications
           (owner_id, status, statement, confirms_own_profile, confirms_accurate,
            submitted_at, decided_by, decided_at)
         VALUES ($1, 'pending', $2, true, true, now(), NULL, NULL)
         ON CONFLICT (owner_id) DO UPDATE SET
           status = 'pending', statement = EXCLUDED.statement,
           confirms_own_profile = true, confirms_accurate = true,
           submitted_at = now(), decided_by = NULL, decided_at = NULL,
           updated_at = now()
         RETURNING ${candidateClaimColumns}`,
        [request.ownerId!, statement],
      );
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'candidate.verification.request',
          targetType: 'candidate_verification',
          targetId: request.ownerId!,
          metadata: { from: current, to: 'pending' },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(current === 'none' ? 201 : 200).send(candidateClaimView(saved.rows[0]));
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/account/verification/withdraw', async (request) => {
    const role = await requirePermission(request, 'verification:request');
    if (
      !(await consumeRateLimit(
        request,
        `candidate-verification-withdraw:${request.ownerId!}`,
        20,
        3600,
      ))
    )
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{ status: CandidateClaimStatus }>(
        'SELECT status FROM candidate_verifications WHERE owner_id = $1 FOR UPDATE',
        [request.ownerId!],
      );
      const current = found.rows[0]?.status;
      if (!current) throw new HttpError(404, 'No claim to withdraw');
      if (!canWithdrawCandidateClaim(current))
        throw new HttpError(409, 'This claim cannot be withdrawn');
      const saved = await client.query<CandidateClaimRow>(
        `UPDATE candidate_verifications
         SET status = 'withdrawn', statement = '', confirms_own_profile = false,
             confirms_accurate = false, submitted_at = NULL, decided_by = NULL,
             decided_at = NULL, updated_at = now()
         WHERE owner_id = $1
         RETURNING ${candidateClaimColumns}`,
        [request.ownerId!],
      );
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'candidate.verification.withdraw',
          targetType: 'candidate_verification',
          targetId: request.ownerId!,
          metadata: { from: current, to: 'withdrawn' },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return candidateClaimView(saved.rows[0]);
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/admin/candidates', async (request) => {
    await requirePermission(request, 'candidates:read');
    const query = candidateClaimListQuerySchema.parse(request.query);
    if (!(await consumeRateLimit(request, `admin-candidates-read:${request.ownerId!}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query(
      `SELECT owner_id AS "ownerId", ${candidateClaimColumns}
       FROM candidate_verifications
       WHERE ($1::text IS NULL OR status = $1)
       ORDER BY submitted_at ASC NULLS LAST, updated_at ASC LIMIT $2`,
      [query.status ?? null, query.limit],
    );
    return { candidates: result.rows };
  });
  app.post('/api/admin/candidates/:id/verification', async (request) => {
    const role = await requirePermission(request, 'candidates:decide');
    const { id } = identifier.parse(request.params);
    const input = candidateClaimDecisionSchema.parse(request.body);
    // Separation of duties: an administrator never decides their own claim;
    // a different administrator must review it.
    if (!canDecideCandidateClaim({ actorId: request.ownerId!, ownerId: id }))
      throw new HttpError(403, 'You cannot decide your own verification claim');
    if (!(await consumeRateLimit(request, `admin-candidates-decide:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many verification decisions');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{ status: CandidateClaimStatus }>(
        'SELECT status FROM candidate_verifications WHERE owner_id = $1 FOR UPDATE',
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Candidate claim not found');
      if (!candidateClaimDecisionTransition(current.status, input.decision))
        throw new HttpError(409, 'This claim cannot move to that state');
      await client.query(
        `UPDATE candidate_verifications
         SET status = $2, decided_by = $3, decided_at = now(), updated_at = now()
         WHERE owner_id = $1`,
        [id, input.decision, request.ownerId!],
      );
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'candidate.verification.decision',
          targetType: 'candidate_verification',
          targetId: id,
          metadata: { from: current.status, to: input.decision },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return { ownerId: id, status: input.decision };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  // Content management (16.11): administrator-only editor over
  // database-backed guides. The working copy moves draft -> in_review ->
  // published -> archived, or in_review -> scheduled for a future publish
  // time; publishing copies it into the published snapshot in the same
  // transaction as the audit row, and the public routes below serve that
  // snapshot only. Scheduling freezes it into a separate scheduled
  // snapshot that public reads serve as the next version once its time is
  // reached, so a scheduled revision never takes the live version down
  // early and no worker is needed. A draft or in-review revision of a
  // published guide therefore changes nothing a reader sees, and
  // archiving withdraws the snapshot. The withdrawal is recorded in
  // snapshot_withdrawn (set on archiving, cleared only by publishing),
  // so returning an archived entry to draft never resurrects it; a due
  // scheduled snapshot is an explicit republication and is served even
  // while the previous snapshot is withdrawn. Audit metadata carries
  // slug, state, version and any scheduled time only, never article
  // text. Registration stays closed; reading a published guide needs
  // no account.
  type ContentEntryRow = {
    id: string;
    slug: string;
    status: ContentEntryStatus;
    title: string;
    summary: string;
    metaTitle: string;
    metaDescription: string;
    sections: ContentEntryDraft['sections'];
    publishedVersion: number;
    publishedAt: Date | null;
    scheduledPublishAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  };
  const contentEntryColumns = `id, slug, status, title, summary,
    meta_title AS "metaTitle", meta_description AS "metaDescription", sections,
    published_version AS "publishedVersion", published_at AS "publishedAt",
    scheduled_publish_at AS "scheduledPublishAt",
    created_at AS "createdAt", updated_at AS "updatedAt"`;
  const contentEntryView = (row: ContentEntryRow) => ({
    ...row,
    problems: validateContentEntryDraft(row),
    nextStatuses: contentEntryNextStatuses(row.status),
    hasPublishedSnapshot: row.publishedVersion >= 1,
  });
  app.get('/api/content/guides', async (request) => {
    const addressHash = createHash('sha256').update(request.ip).digest('hex');
    if (!(await consumeRateLimit(request, `content-guides:ip:${addressHash}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query(
      `SELECT slug,
         CASE WHEN scheduled_publish_at <= now() THEN scheduled_title
              ELSE published_title END AS title,
         CASE WHEN scheduled_publish_at <= now() THEN scheduled_summary
              ELSE published_summary END AS summary,
         published_version
           + CASE WHEN scheduled_publish_at <= now() THEN 1 ELSE 0 END
           AS "publishedVersion",
         CASE WHEN scheduled_publish_at <= now() THEN scheduled_publish_at
              ELSE published_at END AS "publishedAt"
       FROM content_entries
       WHERE status <> 'archived'
         AND (scheduled_publish_at <= now()
              OR (published_version >= 1 AND NOT snapshot_withdrawn))
       ORDER BY "publishedAt" DESC, slug ASC LIMIT 100`,
    );
    return { guides: result.rows };
  });
  app.get('/api/content/guides/:slug', async (request) => {
    const addressHash = createHash('sha256').update(request.ip).digest('hex');
    if (!(await consumeRateLimit(request, `content-guide:ip:${addressHash}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    const { slug } = contentGuideSlugSchema.parse(request.params);
    const result = await database.pool.query(
      `SELECT slug,
         CASE WHEN scheduled_publish_at <= now() THEN scheduled_title
              ELSE published_title END AS title,
         CASE WHEN scheduled_publish_at <= now() THEN scheduled_summary
              ELSE published_summary END AS summary,
         CASE WHEN scheduled_publish_at <= now() THEN scheduled_meta_title
              ELSE published_meta_title END AS "metaTitle",
         CASE WHEN scheduled_publish_at <= now()
              THEN scheduled_meta_description
              ELSE published_meta_description END AS "metaDescription",
         CASE WHEN scheduled_publish_at <= now() THEN scheduled_sections
              ELSE published_sections END AS sections,
         published_version
           + CASE WHEN scheduled_publish_at <= now() THEN 1 ELSE 0 END
           AS "publishedVersion",
         CASE WHEN scheduled_publish_at <= now() THEN scheduled_publish_at
              ELSE published_at END AS "publishedAt"
       FROM content_entries
       WHERE slug = $1 AND status <> 'archived'
         AND (scheduled_publish_at <= now()
              OR (published_version >= 1 AND NOT snapshot_withdrawn))`,
      [slug],
    );
    const guide = result.rows[0];
    if (!guide) throw new HttpError(404, 'Guide not found');
    return { guide };
  });
  app.get('/api/admin/content', async (request) => {
    await requirePermission(request, 'content:read');
    const query = contentEntryListQuerySchema.parse(request.query);
    if (!(await consumeRateLimit(request, `admin-content-read:${request.ownerId!}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query<ContentEntryRow>(
      `SELECT ${contentEntryColumns} FROM content_entries
       WHERE ($1::text IS NULL OR status = $1)
       ORDER BY updated_at DESC, slug ASC LIMIT $2`,
      [query.status ?? null, query.limit],
    );
    return { entries: result.rows.map(contentEntryView) };
  });
  app.post('/api/admin/content', async (request, reply) => {
    const role = await requirePermission(request, 'content:write');
    const input = contentEntryCreateSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `admin-content-write:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many content changes');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const existing = await client.query('SELECT id FROM content_entries WHERE slug = $1', [
        input.slug,
      ]);
      if (existing.rows[0]) throw new HttpError(409, 'A guide with this slug already exists');
      const created = await client.query<ContentEntryRow>(
        `INSERT INTO content_entries
           (id, slug, status, title, summary, meta_title, meta_description,
            sections, author_id, updated_by)
         VALUES ($1, $2, 'draft', $3, $4, $5, $6, $7::jsonb, $8, $8)
         RETURNING ${contentEntryColumns}`,
        [
          randomUUID(),
          input.slug,
          input.title,
          input.summary,
          input.metaTitle,
          input.metaDescription,
          JSON.stringify(input.sections),
          request.ownerId!,
        ],
      );
      const entry = created.rows[0]!;
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'content.entry.create',
          targetType: 'content_entry',
          targetId: entry.id,
          metadata: { slug: entry.slug, to: 'draft' },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send({ entry: contentEntryView(entry) });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      // A concurrent create of the same slug loses the unique-index race
      // as the same 409 the pre-check returns.
      if ((error as { code?: string }).code === '23505')
        throw new HttpError(409, 'A guide with this slug already exists');
      throw error;
    } finally {
      client.release();
    }
  });
  app.patch('/api/admin/content/:id', async (request) => {
    const role = await requirePermission(request, 'content:write');
    const { id } = identifier.parse(request.params);
    const input = contentEntryPatchSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `admin-content-write:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many content changes');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<ContentEntryRow>(
        `SELECT ${contentEntryColumns} FROM content_entries WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Content entry not found');
      if (!canEditContentEntry(current.status))
        throw new HttpError(409, 'Only a draft can be edited; return it to draft first');
      const saved = await client.query<ContentEntryRow>(
        `UPDATE content_entries
         SET title = $2, summary = $3, meta_title = $4, meta_description = $5,
             sections = $6::jsonb, updated_by = $7, updated_at = now()
         WHERE id = $1
         RETURNING ${contentEntryColumns}`,
        [
          id,
          input.title ?? current.title,
          input.summary ?? current.summary,
          input.metaTitle ?? current.metaTitle,
          input.metaDescription ?? current.metaDescription,
          JSON.stringify(input.sections ?? current.sections),
          request.ownerId!,
        ],
      );
      const entry = saved.rows[0]!;
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'content.entry.update',
          targetType: 'content_entry',
          targetId: id,
          metadata: { slug: entry.slug, fields: Object.keys(input).sort() },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return { entry: contentEntryView(entry) };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/admin/content/:id/transition', async (request) => {
    const role = await requirePermission(request, 'content:write');
    const { id } = identifier.parse(request.params);
    const input = contentEntryTransitionSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `admin-content-write:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many content changes');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<ContentEntryRow>(
        `SELECT ${contentEntryColumns} FROM content_entries WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Content entry not found');
      if (!contentEntryTransition(current.status, input.to))
        throw new HttpError(409, 'This entry cannot move to that state');
      // A publish time belongs to scheduling only, and scheduling needs
      // one: refuse both mismatches instead of silently ignoring the time.
      if (input.to === 'scheduled' && !input.publishAt)
        throw new HttpError(400, 'Scheduling requires a publishAt time');
      if (input.to !== 'scheduled' && input.publishAt)
        throw new HttpError(400, 'publishAt is only accepted when scheduling');
      const publishAt = input.publishAt ? new Date(input.publishAt) : null;
      if (publishAt) {
        const problem = validateContentSchedule(publishAt, new Date());
        if (problem) throw new HttpError(400, problem);
      }
      // Review, publish and scheduling all require a complete,
      // placeholder-free working copy, so unfinished copy can never
      // reach readers, now or at the scheduled time.
      if (input.to === 'in_review' || input.to === 'published' || input.to === 'scheduled') {
        const problems = validateContentEntryDraft(current);
        if (problems.length > 0)
          throw new HttpError(
            409,
            'Fix the entry first; validation problems are listed on the entry',
          );
      }
      // Publishing now (including from scheduled) copies the working copy
      // into the published snapshot, clears any schedule and clears any
      // withdrawal; scheduling freezes it into the scheduled snapshot and
      // leaves the published snapshot as it was (live, or withdrawn
      // until the scheduled time); every other move clears the schedule,
      // so returning a scheduled entry to review cancels it, archiving
      // withdraws the snapshot, and returning an archived entry to draft
      // keeps that withdrawal until explicit republication.
      const clearSchedule = `scheduled_title = NULL, scheduled_summary = NULL,
                   scheduled_meta_title = NULL,
                   scheduled_meta_description = NULL,
                   scheduled_sections = NULL, scheduled_publish_at = NULL`;
      const saved =
        input.to === 'published'
          ? await client.query<ContentEntryRow>(
              `UPDATE content_entries
               SET status = 'published',
                   published_title = title, published_summary = summary,
                   published_meta_title = meta_title,
                   published_meta_description = meta_description,
                   published_sections = sections,
                   published_version = published_version + 1,
                   published_at = now(), snapshot_withdrawn = false,
                   ${clearSchedule},
                   updated_by = $2, updated_at = now()
               WHERE id = $1
               RETURNING ${contentEntryColumns}`,
              [id, request.ownerId!],
            )
          : input.to === 'scheduled'
            ? await client.query<ContentEntryRow>(
                `UPDATE content_entries
                 SET status = 'scheduled',
                     scheduled_title = title, scheduled_summary = summary,
                     scheduled_meta_title = meta_title,
                     scheduled_meta_description = meta_description,
                     scheduled_sections = sections,
                     scheduled_publish_at = $2,
                     updated_by = $3, updated_at = now()
                 WHERE id = $1
                 RETURNING ${contentEntryColumns}`,
                [id, publishAt, request.ownerId!],
              )
            : await client.query<ContentEntryRow>(
                `UPDATE content_entries
                 SET status = $2,
                     snapshot_withdrawn = snapshot_withdrawn OR $2 = 'archived',
                     ${clearSchedule},
                     updated_by = $3, updated_at = now()
                 WHERE id = $1
                 RETURNING ${contentEntryColumns}`,
                [id, input.to, request.ownerId!],
              );
      const entry = saved.rows[0]!;
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'content.entry.transition',
          targetType: 'content_entry',
          targetId: id,
          metadata: {
            slug: entry.slug,
            from: current.status,
            to: input.to,
            publishedVersion: entry.publishedVersion,
            ...(publishAt ? { scheduledPublishAt: publishAt.toISOString() } : {}),
          },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return { entry: contentEntryView(entry) };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  // Stage 13/14: recruiter portal and verified referrals, feature-flagged OFF by default.
  // While a flag is off every route below refuses with 403 before touching the database
  // (except withdrawing one's own recruiter consent, which is always allowed),
  // so no recruiter/referral surface exists in production until the operator enables it
  // after owner self-approved legal text is published (B-03) and a consent model are in place. Candidate
  // consent is written only by the candidate; photos are never exposed to recruiters.
  const requireRecruiterPortal = () => {
    if (options.recruiterPortalEnabled !== true)
      throw new HttpError(403, 'Recruiter portal is not available');
  };
  const requireReferrals = () => {
    if (options.referralsEnabled !== true) throw new HttpError(403, 'Referrals are not available');
  };
  const employerCreateSchema = z
    .object({
      name: z.string().trim().min(1).max(200),
      domain: z.string().trim().min(3).max(253),
    })
    .strict();
  const postingCreateSchema = z
    .object({
      title: z.string().trim().min(1).max(200),
      description: z.string().trim().max(20000).optional(),
    })
    .strict();
  const postingActionSchema = z.object({ action: z.enum(postingActions) }).strict();
  // Posting field editing (13.07): at least one field, same bounds as
  // creation, and an expiry that is either cleared (null) or in the
  // future. Which statuses may be edited is decided by the lifecycle
  // transition table in the route, not by this schema.
  const postingEditSchema = z
    .object({
      title: z.string().trim().min(1).max(200).optional(),
      description: z.string().trim().max(20000).optional(),
      expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
    })
    .strict()
    .refine(
      (input) =>
        input.title !== undefined ||
        input.description !== undefined ||
        input.expiresAt !== undefined,
      { message: 'At least one field is required' },
    )
    .refine(
      (input) =>
        input.expiresAt === undefined ||
        input.expiresAt === null ||
        new Date(input.expiresAt).getTime() > Date.now(),
      { message: 'Expiry must be in the future' },
    );
  const consentSchema = z.object({ discoverable: z.boolean() }).strict();
  // Employer verification (16.06): the request carries no body and collects no
  // identity documents; the admin decision is on the claimed name/domain only.
  const verificationRequestSchema = z.object({}).strict().optional();
  const employerVerificationDecisionSchema = z
    .object({ decision: z.enum(['verified', 'rejected', 'suspended']) })
    .strict();
  const employerListQuerySchema = z
    .object({ status: z.enum(employerVerificationStatuses).optional(), limit: listLimitSchema })
    .strict();
  const candidateMatchSchema = z
    .object({
      employerId: z.string().uuid(),
      requiredSkills: z.array(z.string().trim().min(1).max(80)).min(1).max(30),
      preferredSkills: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    })
    .strict();
  const referralCreateSchema = z
    .object({
      referrerId: z.string().uuid(),
      message: z.string().trim().max(2000).optional(),
    })
    .strict();
  const referralDecisionSchema = z
    .object({ action: z.enum(['accept', 'decline', 'introduce', 'withdraw', 'revoke']) })
    .strict();
  const recruiterAnalyticsQuerySchema = z.object({ employerId: z.string().uuid() }).strict();
  // Company profile (13.03): bounded plain text, member-visible only and
  // never a public page. At least one field is required; each field is
  // nullable (null clears it, description clears to empty) or a bounded
  // string, and a website must be an https URL — http, javascript: and
  // every other scheme are refused before any database touch.
  const employerProfileEditSchema = z
    .object({
      description: z.string().trim().max(2000).nullable().optional(),
      industry: z.string().trim().max(120).nullable().optional(),
      headquarters: z.string().trim().max(200).nullable().optional(),
      website: z
        .string()
        .trim()
        .max(500)
        .refine((value) => {
          try {
            const url = new URL(value);
            return url.protocol === 'https:' && !url.username && !url.password;
          } catch {
            return false;
          }
        }, 'Website must be an https URL')
        .nullable()
        .optional(),
    })
    .strict()
    .refine(
      (input) =>
        input.description !== undefined ||
        input.industry !== undefined ||
        input.headquarters !== undefined ||
        input.website !== undefined,
      { message: 'At least one field is required' },
    );
  // Invitation lifecycle (13.11) and talent pipeline (13.12): bodies carry
  // identifiers and state only, except the message body on the messaging
  // routes below. There is no contact or photo data anywhere in these
  // routes. Pipeline moves are limited to the post-acceptance stages, so
  // sourced/invited/withdrawn can never be set through the pipeline route.
  const invitationCreateSchema = z
    .object({ employerId: z.string().uuid(), candidateId: z.string().uuid() })
    .strict();
  const invitationDecisionSchema = z.object({ action: z.enum(['accept', 'decline']) }).strict();
  const invitationWithdrawSchema = z.object({}).strict().optional();
  const invitationPipelineSchema = z
    .object({ stage: z.enum(['screening', 'interview', 'offer', 'hired', 'rejected']) })
    .strict();
  // Referral outcome (14.09) is candidate-confirmed only: the explicit
  // confirmation flag is required, `unknown` is never a writable outcome,
  // and nothing is inferred from silence or from the referrer.
  const referralOutcomeSchema = z
    .object({
      outcome: z.enum(['applied', 'interviewing', 'offer', 'hired', 'not_progressed']),
      confirmed: z.literal(true),
    })
    .strict();
  // Recruiter interview scheduling (13.13): the employer proposes a future,
  // bounded window for an accepted invitation and only the candidate can
  // confirm or decline it. `details` (meeting link or place) is
  // participant-only and never enters audit metadata.
  const scheduleCreateSchema = z
    .object({
      startsAt: z.string().datetime({ offset: true }),
      endsAt: z.string().datetime({ offset: true }),
      timeZone: z.string().trim().min(1).max(128),
      format: z.enum(recruiterScheduleFormats),
      details: z.string().trim().max(500).optional(),
    })
    .strict();
  const scheduleDecisionSchema = z
    .object({ action: z.enum(['accept', 'decline', 'cancel']) })
    .strict();
  // Referral messaging (14.06): participants only, after acceptance and
  // consent from both sides; paid-referral wording is refused, and
  // revocation deletes the whole thread.
  const referralMessageSchema = z.object({ body: z.string().trim().min(1).max(2000) }).strict();
  // Recruiter messaging (13.11): participants of an accepted invitation
  // only; the body is bounded and never enters audit metadata.
  const recruiterMessageSchema = z.object({ body: z.string().trim().min(1).max(2000) }).strict();
  // Team permissions management (13.15): identifiers and team roles only.
  // No member name, contact or photo data is selected or returned, and
  // adding a member never sends an invitation or message.
  const maxEmployerMembers = 100;
  const teamMemberParams = z.object({ id: z.string().uuid(), userId: z.string().uuid() });
  const teamMemberAddSchema = z
    .object({ userId: z.string().uuid(), teamRole: z.enum(employerTeamRoles) })
    .strict();
  const teamMemberRoleSchema = z.object({ teamRole: z.enum(employerTeamRoles) }).strict();
  // Team member invitations (13.15): a team manager invites an existing
  // account; membership is created only when that account accepts before
  // the seven-day expiry. In-app only — no email or message is sent.
  // Expired pending invites are swept to `expired` on read/write so the
  // stored state never claims an invite is still open. Flag-off refuses
  // every route with 403 before any database touch.
  const teamInvitationParams = z.object({
    id: z.string().uuid(),
    invitationId: z.string().uuid(),
  });
  const teamInvitationRespondSchema = z
    .object({ decision: z.enum(['accept', 'decline']) })
    .strict();
  const sweepExpiredTeamInvitations = async (
    writer: Pick<Database['pool'], 'query'>,
    employerId?: string,
  ) => {
    await writer.query(
      `UPDATE employer_member_invitations
       SET status = 'expired', responded_at = now(), updated_at = now()
       WHERE status = 'pending' AND expires_at <= now()
         AND ($1::uuid IS NULL OR employer_id = $1)`,
      [employerId ?? null],
    );
  };
  app.get('/api/recruiter/employers/:id/member-invitations', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `recruiter-team-list:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    await requireTeamManager(id, request.ownerId!);
    await sweepExpiredTeamInvitations(database.pool, id);
    const result = await database.pool.query<{
      id: string;
      userId: string;
      teamRole: EmployerTeamRole;
      status: TeamInvitationStatus;
      expiresAt: Date;
      createdAt: Date;
    }>(
      `SELECT id, invited_user_id AS "userId", team_role AS "teamRole", status,
              expires_at AS "expiresAt", created_at AS "createdAt"
       FROM employer_member_invitations WHERE employer_id = $1
       ORDER BY created_at DESC, id DESC LIMIT 100`,
      [id],
    );
    return { employerId: id, items: result.rows };
  });
  app.post('/api/recruiter/employers/:id/member-invitations', async (request, reply) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const input = teamMemberAddSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-team-member:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM employers WHERE id = $1 FOR UPDATE', [id]);
      const actor = await requireTeamManager(id, request.ownerId!, client);
      if (!canInviteTeamMember(actor.teamRole, input.teamRole))
        throw new HttpError(403, 'Only an owner can grant the owner role');
      await sweepExpiredTeamInvitations(client, id);
      const user = await client.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [
        input.userId,
      ]);
      if (!user.rows[0]) throw new HttpError(404, 'User not found');
      const existing = await client.query(
        `SELECT 1 FROM employer_members WHERE employer_id = $1 AND user_id = $2
         UNION ALL
         SELECT 1 FROM employer_member_invitations
         WHERE employer_id = $1 AND invited_user_id = $2 AND status = 'pending'`,
        [id, input.userId],
      );
      if (existing.rows[0])
        throw new HttpError(409, 'This user is already a team member or has a pending invitation');
      const count = await client.query<{ count: string }>(
        `SELECT (SELECT count(*) FROM employer_members WHERE employer_id = $1)
              + (SELECT count(*) FROM employer_member_invitations
                 WHERE employer_id = $1 AND status = 'pending') AS count`,
        [id],
      );
      if (Number(count.rows[0]?.count ?? 0) >= maxEmployerMembers)
        throw new HttpError(409, 'This team is full');
      const invitationId = randomUUID();
      const expiresAt = teamInvitationExpiresAt(new Date());
      await client.query(
        `INSERT INTO employer_member_invitations
           (id, employer_id, invited_user_id, invited_by, team_role, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [invitationId, id, input.userId, request.ownerId!, input.teamRole, expiresAt],
      );
      await auditRecruiterAction(client, request, 'employer.member.invite', 'employer', id, {
        userId: input.userId,
        teamRole: input.teamRole,
        status: 'pending',
      });
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send({
        id: invitationId,
        employerId: id,
        userId: input.userId,
        teamRole: input.teamRole,
        status: 'pending' as const,
        expiresAt,
      });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.delete('/api/recruiter/employers/:id/member-invitations/:invitationId', async (request) => {
    requireRecruiterPortal();
    const { id, invitationId } = teamInvitationParams.parse(request.params);
    if (!(await consumeRateLimit(request, `recruiter-team-member:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM employers WHERE id = $1 FOR UPDATE', [id]);
      const actor = await requireTeamManager(id, request.ownerId!, client);
      await sweepExpiredTeamInvitations(client, id);
      const found = await client.query<{
        userId: string;
        teamRole: EmployerTeamRole;
        status: TeamInvitationStatus;
      }>(
        `SELECT invited_user_id AS "userId", team_role AS "teamRole", status
           FROM employer_member_invitations WHERE id = $1 AND employer_id = $2 FOR UPDATE`,
        [invitationId, id],
      );
      const invitation = found.rows[0];
      if (!invitation) throw new HttpError(404, 'Invitation not found');
      if (invitation.teamRole === 'owner' && actor.teamRole !== 'owner')
        throw new HttpError(403, 'Only an owner can revoke an owner invitation');
      if (!teamInvitationTransition(invitation.status, 'revoked'))
        throw new HttpError(409, 'This invitation is no longer pending');
      await client.query(
        `UPDATE employer_member_invitations
           SET status = 'revoked', responded_at = now(), updated_at = now() WHERE id = $1`,
        [invitationId],
      );
      await auditRecruiterAction(client, request, 'employer.member.invite.revoke', 'employer', id, {
        userId: invitation.userId,
        teamRole: invitation.teamRole,
        status: 'revoked',
      });
      await client.query('COMMIT');
      committed = true;
      return { id: invitationId, employerId: id, status: 'revoked' as const };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/recruiter/member-invitations', async (request) => {
    requireRecruiterPortal();
    if (!(await consumeRateLimit(request, `recruiter-team-list:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    await sweepExpiredTeamInvitations(database.pool);
    const result = await database.pool.query<{
      id: string;
      employerId: string;
      employerName: string;
      teamRole: EmployerTeamRole;
      status: TeamInvitationStatus;
      expiresAt: Date;
      createdAt: Date;
    }>(
      `SELECT i.id, i.employer_id AS "employerId", e.name AS "employerName",
              i.team_role AS "teamRole", i.status,
              i.expires_at AS "expiresAt", i.created_at AS "createdAt"
       FROM employer_member_invitations i JOIN employers e ON e.id = i.employer_id
       WHERE i.invited_user_id = $1 AND i.status = 'pending'
       ORDER BY i.created_at DESC, i.id DESC LIMIT 100`,
      [request.ownerId!],
    );
    return { items: result.rows };
  });
  app.post('/api/recruiter/member-invitations/:id/respond', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const input = teamInvitationRespondSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-team-member:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      // Lock order matches invite/revoke (employer row first, then the
      // invitation): the unlocked read only picks the employer lock key
      // and the invited-account check, then the row is re-read locked.
      // The reverse order deadlocked against a concurrent revoke.
      const peek = await client.query<{ employerId: string; userId: string }>(
        `SELECT employer_id AS "employerId", invited_user_id AS "userId"
         FROM employer_member_invitations WHERE id = $1`,
        [id],
      );
      // Only the invited account may respond; anyone else gets a plain 404
      // so invitation existence is never confirmed to a third party.
      if (!peek.rows[0] || peek.rows[0].userId !== request.ownerId!)
        throw new HttpError(404, 'Invitation not found');
      await client.query('SELECT id FROM employers WHERE id = $1 FOR UPDATE', [
        peek.rows[0].employerId,
      ]);
      const found = await client.query<{
        employerId: string;
        userId: string;
        teamRole: EmployerTeamRole;
        status: TeamInvitationStatus;
        expiresAt: Date;
      }>(
        `SELECT employer_id AS "employerId", invited_user_id AS "userId",
                team_role AS "teamRole", status, expires_at AS "expiresAt"
         FROM employer_member_invitations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const invitation = found.rows[0];
      if (!invitation || invitation.userId !== request.ownerId!)
        throw new HttpError(404, 'Invitation not found');
      if (
        invitation.status === 'pending' &&
        teamInvitationIsExpired(new Date(invitation.expiresAt), new Date())
      ) {
        await client.query(
          `UPDATE employer_member_invitations
           SET status = 'expired', responded_at = now(), updated_at = now() WHERE id = $1`,
          [id],
        );
        await client.query('COMMIT');
        committed = true;
        throw new HttpError(409, 'This invitation has expired');
      }
      const next: TeamInvitationStatus = input.decision === 'accept' ? 'accepted' : 'declined';
      if (!teamInvitationTransition(invitation.status, next))
        throw new HttpError(409, 'This invitation is no longer pending');
      if (next === 'accepted') {
        const existing = await client.query(
          'SELECT 1 FROM employer_members WHERE employer_id = $1 AND user_id = $2',
          [invitation.employerId, request.ownerId!],
        );
        if (existing.rows[0]) throw new HttpError(409, 'This user is already a team member');
        const count = await client.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM employer_members WHERE employer_id = $1',
          [invitation.employerId],
        );
        if (Number(count.rows[0]?.count ?? 0) >= maxEmployerMembers)
          throw new HttpError(409, 'This team is full');
        await client.query(
          'INSERT INTO employer_members (employer_id, user_id, team_role) VALUES ($1, $2, $3)',
          [invitation.employerId, request.ownerId!, invitation.teamRole],
        );
      }
      await client.query(
        `UPDATE employer_member_invitations
         SET status = $2, responded_at = now(), updated_at = now() WHERE id = $1`,
        [id, next],
      );
      await auditRecruiterAction(
        client,
        request,
        `employer.member.invite.${next}`,
        'employer',
        invitation.employerId,
        { userId: request.ownerId!, teamRole: invitation.teamRole, status: next },
      );
      await client.query('COMMIT');
      committed = true;
      return {
        id,
        employerId: invitation.employerId,
        teamRole: invitation.teamRole,
        status: next,
      };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  // Referral availability self-service (14.03): the owner flips only their
  // own availability flag. Company and identity fields are not editable
  // here; no verification flow exists yet to change them honestly.
  const referralAvailabilitySchema = z.object({ available: z.boolean() }).strict();
  // Referrer verification claim (14.01/14.02): claimed company plus a work
  // email whose domain part only is stored. No identity documents are
  // collected and no confirmation mail is sent; an admin decision on the
  // claim is what moves it, exactly like employer verification (16.06).
  const referralClaimSchema = z
    .object({
      companyName: z.string().trim().min(1).max(200),
      companyDomain: z.string().trim().min(3).max(253),
      workEmail: z.string().trim().email().max(254),
    })
    .strict();
  const referrerListQuerySchema = z
    .object({ status: z.enum(referrerVerificationStatuses).optional(), limit: listLimitSchema })
    .strict();
  const referrerDecisionSchema = z
    .object({ decision: z.enum(['verified', 'rejected', 'suspended']) })
    .strict();
  const employerMembership = async (
    employerId: string,
    userId: string,
    writer: Pick<Database['pool'], 'query'> = database.pool,
  ) => {
    const result = await writer.query<{
      teamRole: EmployerTeamRole;
      verificationStatus: EmployerVerificationStatus;
    }>(
      `SELECT m.team_role AS "teamRole", e.verification_status AS "verificationStatus"
       FROM employer_members m JOIN employers e ON e.id = m.employer_id
       WHERE m.employer_id = $1 AND m.user_id = $2`,
      [employerId, userId],
    );
    return result.rows[0] ?? null;
  };
  // Employer audit history (13.16): every employer, posting, consent and
  // referral-outcome write below records an append-only audit entry in the
  // same transaction as the change, through the same
  // insertAuditEntry/buildAuditEntry path as Stage
  // 16 (metadata secret-redacted there). Metadata carries identifiers and
  // state only — never candidate contact details, photos, posting text or
  // employer name/domain. The actor role is re-read from the database and an
  // unknown stored role fails closed, as on the admin routes. While the
  // portal flag is off, requireRecruiterPortal refuses before any of this.
  const auditRecruiterAction = async (
    writer: Pick<Database['pool'], 'query'>,
    request: FastifyRequest,
    action: string,
    targetType: string,
    targetId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> => {
    const result = await writer.query<{ role: string }>(
      'SELECT role FROM users WHERE id = $1 AND suspended_at IS NULL',
      [request.ownerId!],
    );
    const role = result.rows[0]?.role;
    if (!isAccountRole(role)) throw new HttpError(403, 'You do not have permission to do this');
    await insertAuditEntry(
      writer,
      buildAuditEntry({
        actorId: request.ownerId!,
        actorRole: role,
        action,
        targetType,
        targetId,
        metadata,
        requestId: request.id,
      }),
    );
  };
  // Withdrawn discoverability consent stops employer-initiated contact:
  // pipeline moves, schedule proposals and employer messages re-check the
  // candidate's recorded consent inside their transaction, so withdrawal
  // wins over an earlier accepted invitation. The candidate's own writes
  // are never blocked by their own consent state.
  const requireActiveCandidateConsent = async (
    writer: Pick<Database['pool'], 'query'>,
    candidateId: string,
  ) => {
    const consent = await writer.query<{ discoverable: boolean; withdrawnAt: Date | null }>(
      `SELECT discoverable, withdrawn_at AS "withdrawnAt" FROM candidate_consents WHERE owner_id = $1
         AND EXISTS (SELECT 1 FROM users u
                     WHERE u.id = candidate_consents.owner_id AND u.suspended_at IS NULL)`,
      [candidateId],
    );
    const row = consent.rows[0];
    if (!row || !row.discoverable || row.withdrawnAt !== null)
      throw new HttpError(409, 'This candidate is no longer available');
  };
  // Suspension must actually stop contact, not only new invitations: an
  // employer or referrer whose verification was suspended (or never
  // completed) cannot keep moving candidates, messaging them, accepting
  // or introducing referrals on the strength of an earlier acceptance.
  // Safe exits stay open: declining, withdrawing, revoking and cancelling
  // never call these guards.
  const requireVerifiedEmployer = async (
    writer: Pick<Database['pool'], 'query'>,
    employerId: string,
  ) => {
    const result = await writer.query<{ verificationStatus: string }>(
      'SELECT verification_status AS "verificationStatus" FROM employers WHERE id = $1',
      [employerId],
    );
    if (result.rows[0]?.verificationStatus !== 'verified')
      throw new HttpError(409, 'This employer is not currently verified');
  };
  const requireVerifiedReferrer = async (
    writer: Pick<Database['pool'], 'query'>,
    referrerId: string,
  ) => {
    const result = await writer.query<{
      verificationStatus: string;
      associationVerified: boolean;
    }>(
      `SELECT verification_status AS "verificationStatus",
              association_verified AS "associationVerified"
       FROM referrer_profiles WHERE owner_id = $1
         AND EXISTS (SELECT 1 FROM users u
                     WHERE u.id = referrer_profiles.owner_id AND u.suspended_at IS NULL)`,
      [referrerId],
    );
    const row = result.rows[0];
    if (!row || row.verificationStatus !== 'verified' || !row.associationVerified)
      throw new HttpError(409, 'This referrer is not currently verified');
  };
  // A suspended candidate is not contactable through referrals either:
  // accepting, introducing or messaging on their thread stops, while
  // decline/withdraw/revoke safe exits never call this guard.
  const requireActiveReferralCandidate = async (
    writer: Pick<Database['pool'], 'query'>,
    candidateId: string,
  ) => {
    const result = await writer.query<{ suspended: boolean }>(
      'SELECT suspended_at IS NOT NULL AS suspended FROM users WHERE id = $1',
      [candidateId],
    );
    if (!result.rows[0] || result.rows[0].suspended)
      throw new HttpError(409, 'This candidate is no longer available');
  };
  app.get('/api/recruiter/dashboard', async (request) => {
    requireRecruiterPortal();
    // Membership-scoped summary only (13.04): employers the caller belongs to,
    // with posting counts by effective status: a pending, published or paused
    // posting whose expiry has passed counts as expired, never as live, while
    // draft and rejected postings keep their status. No candidate, contact or
    // photo data is selected here.
    if (!(await consumeRateLimit(request, `recruiter-dashboard:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query<{
      id: string;
      name: string;
      domain: string;
      verificationStatus: EmployerVerificationStatus;
      teamRole: EmployerTeamRole;
      totalPostings: number;
      draft: number;
      pendingApproval: number;
      published: number;
      paused: number;
      expired: number;
      rejected: number;
    }>(
      `SELECT e.id, e.name, e.domain,
              e.verification_status AS "verificationStatus",
              m.team_role AS "teamRole",
              count(p.id)::int AS "totalPostings",
              count(p.id) FILTER (WHERE p.status = 'draft')::int AS draft,
              count(p.id) FILTER (WHERE p.status = 'pending_approval'
                AND (p.expires_at IS NULL OR p.expires_at > now()))::int AS "pendingApproval",
              count(p.id) FILTER (WHERE p.status = 'published'
                AND (p.expires_at IS NULL OR p.expires_at > now()))::int AS published,
              count(p.id) FILTER (WHERE p.status = 'paused'
                AND (p.expires_at IS NULL OR p.expires_at > now()))::int AS paused,
              count(p.id) FILTER (WHERE p.status = 'expired'
                OR (p.status IN ('pending_approval', 'published', 'paused')
                  AND p.expires_at <= now()))::int AS expired,
              count(p.id) FILTER (WHERE p.status = 'rejected')::int AS rejected
       FROM employer_members m
       JOIN employers e ON e.id = m.employer_id
       LEFT JOIN employer_postings p ON p.employer_id = e.id
       WHERE m.user_id = $1
       GROUP BY e.id, e.name, e.domain, e.verification_status, m.team_role
       ORDER BY e.name, e.id
       LIMIT 100`,
      [request.ownerId!],
    );
    return {
      employers: result.rows.map((row) => ({
        id: row.id,
        name: row.name,
        domain: row.domain,
        verificationStatus: row.verificationStatus,
        teamRole: row.teamRole,
        totalPostings: Number(row.totalPostings),
        postingsByStatus: {
          draft: Number(row.draft),
          pendingApproval: Number(row.pendingApproval),
          published: Number(row.published),
          paused: Number(row.paused),
          expired: Number(row.expired),
          rejected: Number(row.rejected),
        },
      })),
    };
  });
  app.get('/api/recruiter/analytics', async (request) => {
    requireRecruiterPortal();
    // Recruiting analytics (13.14): aggregate counts over this employer's
    // own pipeline only, for a team member with candidates:search
    // (recruiter and above; a viewer cannot read pipeline counts). Only
    // pipeline_stage is selected — no candidate identity, contact or
    // photo data — and an empty pipeline reports hireRate null (unknown),
    // never 0%. While the portal flag is off the 403 above fires before
    // any database query.
    const query = recruiterAnalyticsQuerySchema.parse(request.query);
    if (!(await consumeRateLimit(request, `recruiter-analytics:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const membership = await employerMembership(query.employerId, request.ownerId!);
    if (!membership || !employerCan(membership.teamRole, 'candidates:search'))
      throw new HttpError(403, 'You do not have permission to do this');
    const result = await database.pool.query<{ stage: string; count: number }>(
      `SELECT pipeline_stage AS stage, count(*)::int AS count
       FROM recruiter_invitations
       WHERE employer_id = $1
       GROUP BY pipeline_stage`,
      [query.employerId],
    );
    const knownStages = new Set<string>(pipelineStages);
    const stages: PipelineStage[] = [];
    for (const row of result.rows) {
      // An unknown stored stage or malformed count must not be silently
      // dropped from totals presented as exact; refuse the read instead.
      const count = Number(row.count);
      if (!knownStages.has(row.stage) || !Number.isInteger(count) || count < 0 || count > 100_000)
        throw new HttpError(409, 'Pipeline data is not recognised');
      for (let index = 0; index < count; index += 1) stages.push(row.stage as PipelineStage);
    }
    return { employerId: query.employerId, ...recruitingAnalytics(stages) };
  });
  app.get('/api/recruiter/employers/:id/applicants', async (request) => {
    requireRecruiterPortal();
    // Applicant review (13.08): this employer's invitations for a team
    // member with candidates:search (recruiter and above; a viewer or
    // non-member is refused before any pipeline query). Each row is the
    // invitation id, the candidate reference id only, status, pipeline
    // stage and timestamps. Skills come from the candidate's own profile
    // preferences and are shown only while the candidate's recorded
    // consent is discoverable and not withdrawn AND this employer is
    // currently verified — consent was given to verified employers, so a
    // suspension stops candidate data here exactly as in search/match;
    // consentState is derived
    // from that recorded row (discoverable / withdrawn / not_recorded)
    // and is never inferred from the invitation. Name, photo and contact
    // details are never selected. While the portal flag is off the 403
    // above fires before any database query.
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `recruiter-applicants:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const membership = await employerMembership(id, request.ownerId!);
    if (!membership || !employerCan(membership.teamRole, 'candidates:search'))
      throw new HttpError(403, 'You do not have permission to do this');
    const result = await database.pool.query<{
      id: string;
      candidateId: string;
      status: InvitationStatus;
      pipelineStage: PipelineStage;
      createdAt: Date;
      updatedAt: Date;
      discoverable: boolean | null;
      withdrawnAt: Date | null;
      candidateSuspended: boolean;
      skills: unknown;
    }>(
      `SELECT i.id, i.candidate_id AS "candidateId", i.status,
              i.pipeline_stage AS "pipelineStage",
              i.created_at AS "createdAt", i.updated_at AS "updatedAt",
              c.discoverable, c.withdrawn_at AS "withdrawnAt",
              EXISTS (SELECT 1 FROM users u
                      WHERE u.id = i.candidate_id
                        AND u.suspended_at IS NOT NULL) AS "candidateSuspended",
              COALESCE(p.data->'preferences'->'techStack', '[]'::jsonb) AS skills
       FROM recruiter_invitations i
       LEFT JOIN candidate_consents c ON c.owner_id = i.candidate_id
       LEFT JOIN candidate_profiles p ON p.owner_id = i.candidate_id
       WHERE i.employer_id = $1
       ORDER BY i.updated_at DESC, i.id DESC
       LIMIT 100`,
      [id],
    );
    return {
      employerId: id,
      items: result.rows.map((row) => {
        const consentState =
          row.discoverable === null || row.discoverable === undefined
            ? ('not_recorded' as const)
            : row.withdrawnAt !== null || !row.discoverable
              ? ('withdrawn' as const)
              : ('discoverable' as const);
        return {
          id: row.id,
          candidateId: row.candidateId,
          status: row.status,
          pipelineStage: row.pipelineStage,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          consentState,
          skills:
            membership.verificationStatus === 'verified' &&
            consentState === 'discoverable' &&
            row.candidateSuspended !== true &&
            Array.isArray(row.skills)
              ? row.skills.filter((skill): skill is string => typeof skill === 'string')
              : [],
        };
      }),
    };
  });
  // Company profile (13.03): membership-scoped read for any team member
  // (viewer included); editing needs team:manage (admin and above, which
  // includes the owner) rather than employer:manage alone, so an admin
  // who runs the team day to day can keep the profile current. The
  // profile is visible to members only — there is no public company
  // page. Each edit records an employer.profile.update audit entry in
  // the same transaction, with edited field names only, never the
  // profile text. While the portal flag is off both routes refuse with
  // 403 before any database touch.
  const employerProfileSelect = `
    SELECT id, name, domain, description, industry, headquarters, website,
           verification_status AS "verificationStatus",
           created_at AS "createdAt", updated_at AS "updatedAt"
    FROM employers WHERE id = $1`;
  app.get('/api/recruiter/employers/:id/profile', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `recruiter-profile:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const membership = await employerMembership(id, request.ownerId!);
    if (!membership) throw new HttpError(403, 'You do not have permission to do this');
    const result = await database.pool.query(employerProfileSelect, [id]);
    const profile = result.rows[0];
    if (!profile) throw new HttpError(404, 'Employer not found');
    return { ...profile, teamRole: membership.teamRole };
  });
  app.patch('/api/recruiter/employers/:id/profile', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const input = employerProfileEditSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-profile-edit:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const fields = (['description', 'industry', 'headquarters', 'website'] as const).filter(
      (field) => input[field] !== undefined,
    );
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const membership = await employerMembership(id, request.ownerId!, client);
      if (!membership || !employerCan(membership.teamRole, 'team:manage'))
        throw new HttpError(403, 'You do not have permission to do this');
      const found = await client.query(`${employerProfileSelect} FOR UPDATE`, [id]);
      const current = found.rows[0] as
        | {
            description: string;
            industry: string | null;
            headquarters: string | null;
            website: string | null;
          }
        | undefined;
      if (!current) throw new HttpError(404, 'Employer not found');
      const next = {
        description:
          input.description === undefined ? current.description : (input.description ?? ''),
        industry:
          input.industry === undefined
            ? current.industry
            : input.industry === ''
              ? null
              : input.industry,
        headquarters:
          input.headquarters === undefined
            ? current.headquarters
            : input.headquarters === ''
              ? null
              : input.headquarters,
        website: input.website === undefined ? current.website : input.website,
      };
      const updated = await client.query(
        `UPDATE employers
         SET description = $2, industry = $3, headquarters = $4, website = $5,
             updated_at = now()
         WHERE id = $1
         RETURNING id, name, domain, description, industry, headquarters, website,
                   verification_status AS "verificationStatus",
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
        [id, next.description, next.industry, next.headquarters, next.website],
      );
      await auditRecruiterAction(client, request, 'employer.profile.update', 'employer', id, {
        fields,
      });
      await client.query('COMMIT');
      committed = true;
      return { ...updated.rows[0], teamRole: membership.teamRole };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/recruiter/employers', async (request, reply) => {
    requireRecruiterPortal();
    const input = employerCreateSchema.parse(request.body);
    // The claimed domain is stored only in its bare normalised form (case,
    // surrounding spaces, one leading www. and one trailing dot removed);
    // a scheme, path, port or inner spaces are refused, so the stored
    // domain can be compared with referrer/work-email domains as-is.
    const domain = normalizeCompanyDomain(input.domain);
    if (!domain) throw new HttpError(400, 'Enter a valid company domain');
    if (!(await consumeRateLimit(request, `recruiter-employer:${request.ownerId!}`, 5, 86400)))
      throw new HttpError(429, 'Too many requests');
    const employerId = randomUUID();
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO employers (id, name, domain) VALUES ($1, $2, $3)', [
        employerId,
        input.name,
        domain,
      ]);
      await client.query(
        "INSERT INTO employer_members (employer_id, user_id, team_role) VALUES ($1, $2, 'owner')",
        [employerId, request.ownerId!],
      );
      await auditRecruiterAction(client, request, 'employer.create', 'employer', employerId, {
        verificationStatus: 'unverified',
        teamRole: 'owner',
      });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return reply.code(201).send({ id: employerId, verificationStatus: 'unverified' });
  });
  // Employer verification (16.06): the employer owner asks for review, an
  // administrator decides from the queue below. No identity documents are
  // collected or stored; the decision is on the claimed name/domain only and
  // proves no document or domain control. Every route here refuses with 403
  // while the portal flag is off, before any database touch, so no
  // verification or notification producer is reachable in production (B-03).
  app.post('/api/recruiter/employers/:id/verification-request', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    verificationRequestSchema.parse(request.body);
    if (
      !(await consumeRateLimit(
        request,
        `recruiter-verification-request:${request.ownerId!}`,
        10,
        86400,
      ))
    )
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const membership = await employerMembership(id, request.ownerId!, client);
      if (!membership || !employerCan(membership.teamRole, 'employer:manage'))
        throw new HttpError(403, 'You do not have permission to do this');
      const found = await client.query<{ verificationStatus: EmployerVerificationStatus }>(
        'SELECT verification_status AS "verificationStatus" FROM employers WHERE id = $1 FOR UPDATE',
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Employer not found');
      if (!employerVerificationTransition(current.verificationStatus, 'pending'))
        throw new HttpError(409, 'This employer cannot request verification now');
      await client.query(
        "UPDATE employers SET verification_status = 'pending', updated_at = now() WHERE id = $1",
        [id],
      );
      await auditRecruiterAction(client, request, 'employer.verification.request', 'employer', id, {
        from: current.verificationStatus,
        to: 'pending',
      });
      await client.query('COMMIT');
      committed = true;
      return { id, verificationStatus: 'pending' as const };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/admin/employers', async (request) => {
    requireRecruiterPortal();
    await requirePermission(request, 'employers:read');
    const query = employerListQuerySchema.parse(request.query);
    if (!(await consumeRateLimit(request, `admin-employers-read:${request.ownerId!}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    // Oldest first: this is a verification work queue, not a feed. Claimed
    // name/domain only; no documents exist to show.
    const result = await database.pool.query<{
      id: string;
      name: string;
      domain: string;
      verificationStatus: EmployerVerificationStatus;
      createdAt: Date;
      updatedAt: Date;
    }>(
      `SELECT id, name, domain, verification_status AS "verificationStatus",
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM employers
       WHERE ($1::text IS NULL OR verification_status = $1)
       ORDER BY created_at ASC, id ASC LIMIT $2`,
      [query.status ?? null, query.limit],
    );
    return { items: result.rows };
  });
  app.post('/api/admin/employers/:id/verification', async (request) => {
    requireRecruiterPortal();
    const role = await requirePermission(request, 'employers:decide');
    const { id } = identifier.parse(request.params);
    const input = employerVerificationDecisionSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `admin-employers-decide:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many verification decisions');
    const client = await database.pool.connect();
    let committed = false;
    let recipients: string[] = [];
    let decisionAt = '';
    try {
      await client.query('BEGIN');
      const found = await client.query<{ verificationStatus: EmployerVerificationStatus }>(
        'SELECT verification_status AS "verificationStatus" FROM employers WHERE id = $1 FOR UPDATE',
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Employer not found');
      if (!employerVerificationTransition(current.verificationStatus, input.decision))
        throw new HttpError(409, 'This employer cannot move to that verification state');
      // Separation of duties: an administrator who belongs to the employer
      // (any team role) never decides its verification — self-verification
      // would unlock publishing and candidate access for their own team.
      const membership = await client.query(
        'SELECT 1 FROM employer_members WHERE employer_id = $1 AND user_id = $2',
        [id, request.ownerId!],
      );
      if (membership.rows[0])
        throw new HttpError(403, 'You cannot decide verification for an employer you belong to');
      const updatedEmployer = await client.query<{ updatedAt: Date }>(
        `UPDATE employers SET verification_status = $2, updated_at = now()
         WHERE id = $1 RETURNING updated_at AS "updatedAt"`,
        [id, input.decision],
      );
      decisionAt = updatedEmployer.rows[0]?.updatedAt
        ? new Date(updatedEmployer.rows[0].updatedAt).toISOString()
        : '';
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'employer.verification.decision',
          targetType: 'employer',
          targetId: id,
          metadata: { from: current.verificationStatus, to: input.decision },
          requestId: request.id,
        }),
      );
      // Recruiter notifications (12.06) go to the employer's owners and
      // admins only, read inside this transaction so the recipient set
      // matches the decision. Candidate data is never involved.
      const members = await client.query<{ userId: string }>(
        `SELECT user_id AS "userId" FROM employer_members
         WHERE employer_id = $1 AND team_role IN ('owner', 'admin')
         ORDER BY user_id ASC LIMIT 100`,
        [id],
      );
      recipients = members.rows.map((row) => row.userId);
      // Enqueue inside this transaction (12.06): the notification events
      // commit or roll back with the audited decision, so an enqueue
      // failure can never leave a committed decision whose notification
      // was silently lost — the decision is refused and can be retried.
      // Preferences, quiet hours and digest holding resolve under the
      // per-owner advisory lock in the same transaction. The dedupe key
      // carries the decision time, so the same decision in a later cycle
      // (verified, suspended, verified again) notifies again instead of
      // being swallowed as a duplicate. Recipients are already ordered
      // by user id, so concurrent decisions take the locks in one order.
      for (const recipient of recipients) {
        await enqueueNotificationInTransaction(database, client, {
          ownerId: recipient,
          kind: 'recruiter',
          template: 'recruiter_update',
          payload: { employerId: id },
          dedupeKey: `recruiter:employer:${id}:verification:${input.decision}:${decisionAt}`,
        });
      }
      await client.query('COMMIT');
      committed = true;
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return { id, verificationStatus: input.decision };
  });
  app.get('/api/recruiter/employers/:id/postings', async (request) => {
    requireRecruiterPortal();
    // Posting list (13.05/13.06): membership-scoped read for the job
    // creation and approval screens. Only this employer's postings are
    // selected, with no candidate, contact or photo data; the submitter
    // is exposed only as whether it was the caller, so the approval
    // screen can explain the four-eyes rule without naming anyone. The
    // returned status is the effective status: a pending, published or
    // paused posting past its expiry reads as expired, not live.
    // While the portal flag is off the 403 above fires before any
    // database query.
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `recruiter-postings-list:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const membership = await employerMembership(id, request.ownerId!);
    if (!membership || !employerCan(membership.teamRole, 'postings:read'))
      throw new HttpError(403, 'You do not have permission to do this');
    const result = await database.pool.query<{
      id: string;
      title: string;
      description: string;
      status: PostingStatus;
      submittedBySelf: boolean;
      expiresAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }>(
      `SELECT id, title, description, status,
              (submitted_by = $2) AS "submittedBySelf",
              expires_at AS "expiresAt",
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM employer_postings
       WHERE employer_id = $1
       ORDER BY updated_at DESC, id ASC
       LIMIT 100`,
      [id, request.ownerId!],
    );
    const now = new Date();
    return {
      employerId: id,
      items: result.rows.map((row) => {
        const status = effectivePostingStatus(
          row.status,
          row.expiresAt === null ? null : new Date(row.expiresAt),
          now,
        );
        // An unrecognised stored status is never presented as live.
        if (status === null) throw new HttpError(409, 'Posting data is not recognised');
        return { ...row, status };
      }),
    };
  });
  app.post('/api/recruiter/employers/:id/postings', async (request, reply) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const input = postingCreateSchema.parse(request.body);
    if (
      !(await consumeRateLimit(request, `recruiter-posting-create:${request.ownerId!}`, 30, 3600))
    )
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const membership = await employerMembership(id, request.ownerId!, client);
      if (!membership || !employerCan(membership.teamRole, 'postings:write'))
        throw new HttpError(403, 'You do not have permission to do this');
      const postingId = randomUUID();
      const created = await client.query<{ id: string; status: string }>(
        `INSERT INTO employer_postings (id, employer_id, title, description)
         VALUES ($1, $2, $3, $4) RETURNING id, status`,
        [postingId, id, input.title, input.description ?? ''],
      );
      await auditRecruiterAction(
        client,
        request,
        'employer.posting.create',
        'employer_posting',
        postingId,
        { employerId: id, status: 'draft' },
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send(created.rows[0]);
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/recruiter/postings/:id/action', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const input = postingActionSchema.parse(request.body);
    if (
      !(await consumeRateLimit(request, `recruiter-posting-action:${request.ownerId!}`, 60, 3600))
    )
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    let recipients: string[] = [];
    let employerId = '';
    let decisionAt = '';
    let nextStatus: PostingStatus | null = null;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        employerId: string;
        status: PostingStatus;
        submittedBy: string | null;
        expiresAt: Date | null;
      }>(
        'SELECT employer_id AS "employerId", status, submitted_by AS "submittedBy", expires_at AS "expiresAt" FROM employer_postings WHERE id = $1 FOR UPDATE',
        [id],
      );
      const posting = found.rows[0];
      if (!posting) throw new HttpError(404, 'Posting not found');
      const membership = await employerMembership(posting.employerId, request.ownerId!, client);
      if (!membership || !employerCan(membership.teamRole, 'postings:write'))
        throw new HttpError(403, 'You do not have permission to do this');
      // Expiry is enforced on every move: a pending, published or paused
      // posting past its expiry can only be expired — never approved,
      // paused, resumed, rejected or edited back towards live.
      const now = new Date();
      const expiresAt = posting.expiresAt === null ? null : new Date(posting.expiresAt);
      const next = postingTransition(posting.status, input.action, { expiresAt, now });
      if (!next) throw new HttpError(409, 'This posting cannot move to that state');
      nextStatus = next;
      // Resume is publishing again: it needs the same verified employer,
      // publish role and second person as approve, so a paused posting can
      // never return live on the submitter's say-so or after suspension.
      if (
        (input.action === 'approve' || input.action === 'resume') &&
        !canPublishPosting({
          verification: membership.verificationStatus,
          role: membership.teamRole,
          submittedBy: posting.submittedBy ?? '',
          approverId: request.ownerId!,
          expiresAt,
          now,
        })
      )
        throw new HttpError(403, 'Publishing needs a verified employer and a second approver');
      const updated = await client.query<{ updatedAt: Date }>(
        // Returning to draft through `edit` clears submitter/approver
        // exactly like the field-edit route, so approval (four-eyes
        // included) always starts fresh.
        `UPDATE employer_postings SET status = $2,
           submitted_by = CASE WHEN $3 = 'submit' THEN $4
                               WHEN $3 = 'edit' THEN NULL ELSE submitted_by END,
           approved_by = CASE WHEN $3 = 'approve' THEN $4
                              WHEN $3 = 'edit' THEN NULL ELSE approved_by END,
           updated_at = now() WHERE id = $1
         RETURNING updated_at AS "updatedAt"`,
        [id, next, input.action, request.ownerId!],
      );
      if (!updated.rows[0]) throw new HttpError(404, 'Posting not found');
      await auditRecruiterAction(
        client,
        request,
        'employer.posting.action',
        'employer_posting',
        id,
        { employerId: posting.employerId, action: input.action, from: posting.status, to: next },
      );
      // Recruiter notifications (12.06): an approve/reject decision
      // notifies the employer's other owners and admins, read inside
      // this transaction so the recipient set matches the decision.
      // The actor is not notified about their own decision, recruiter
      // and viewer members are not recipients, and candidate data is
      // never involved. Other actions notify nobody.
      if (input.action === 'approve' || input.action === 'reject') {
        employerId = posting.employerId;
        decisionAt = new Date(updated.rows[0].updatedAt).toISOString();
        const members = await client.query<{ userId: string; teamRole: string }>(
          `SELECT user_id AS "userId", team_role AS "teamRole" FROM employer_members
           WHERE employer_id = $1 AND team_role IN ('owner', 'admin') AND user_id <> $2
           ORDER BY user_id ASC LIMIT 100`,
          [posting.employerId, request.ownerId!],
        );
        // Rechecked here so a widened query can never notify the actor
        // or a recruiter/viewer member.
        recipients = members.rows
          .filter(
            (row) =>
              (row.teamRole === 'owner' || row.teamRole === 'admin') &&
              row.userId !== request.ownerId,
          )
          .map((row) => row.userId);
      }
      // Enqueue inside this transaction, as with employer verification
      // decisions (12.06): the notification events commit or roll back
      // with the audited decision, so an enqueue failure refuses the
      // decision for retry instead of silently losing the notification.
      // The dedupe key carries the decision time, so approving or
      // rejecting the same posting again in a later cycle notifies again
      // instead of being swallowed as a duplicate. Recipients are
      // already ordered by user id (one lock order, no deadlock).
      for (const recipient of recipients) {
        await enqueueNotificationInTransaction(database, client, {
          ownerId: recipient,
          kind: 'recruiter',
          template: 'recruiter_update',
          payload: { employerId, postingId: id },
          dedupeKey: `recruiter:posting:${id}:${input.action}:${decisionAt}`,
        });
      }
      await client.query('COMMIT');
      committed = true;
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return { id, status: nextStatus };
  });
  app.patch('/api/recruiter/postings/:id', async (request) => {
    requireRecruiterPortal();
    // Posting field editing (13.07): only draft, rejected and paused
    // postings are editable, per the lifecycle transition table; editing
    // a rejected or paused posting returns it to draft and clears the
    // submitter/approver so approval starts fresh (four-eyes included).
    // A paused posting past its expiry is effectively expired and cannot
    // be edited back to draft, while a draft or rejected posting past its
    // expiry may still be edited so the expiry can be fixed or cleared.
    // Published, pending-approval and expired postings are 409, so a
    // live posting can never be silently changed. While the portal flag
    // is off the 403 above fires before any database query. The audit
    // entry carries identifiers, state and edited field names only —
    // never the posting text.
    const { id } = identifier.parse(request.params);
    const input = postingEditSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-posting-edit:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        employerId: string;
        title: string;
        description: string;
        status: PostingStatus;
        expiresAt: Date | null;
      }>(
        `SELECT employer_id AS "employerId", title, description, status,
                expires_at AS "expiresAt"
         FROM employer_postings WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const posting = found.rows[0];
      if (!posting) throw new HttpError(404, 'Posting not found');
      const membership = await employerMembership(posting.employerId, request.ownerId!, client);
      if (!membership || !employerCan(membership.teamRole, 'postings:write'))
        throw new HttpError(403, 'You do not have permission to do this');
      const next = postingTransition(posting.status, 'edit', {
        expiresAt: posting.expiresAt === null ? null : new Date(posting.expiresAt),
        now: new Date(),
      });
      if (!next) throw new HttpError(409, 'This posting cannot be edited in its current state');
      const title = input.title ?? posting.title;
      const description = input.description ?? posting.description;
      const expiresAt =
        input.expiresAt === undefined
          ? posting.expiresAt
          : input.expiresAt === null
            ? null
            : new Date(input.expiresAt);
      await client.query(
        `UPDATE employer_postings
         SET title = $2, description = $3, expires_at = $4, status = $5,
             submitted_by = NULL, approved_by = NULL, updated_at = now()
         WHERE id = $1`,
        [id, title, description, expiresAt, next],
      );
      await auditRecruiterAction(client, request, 'employer.posting.edit', 'employer_posting', id, {
        employerId: posting.employerId,
        from: posting.status,
        to: next,
        fields: (['title', 'description', 'expiresAt'] as const).filter(
          (field) => input[field] !== undefined,
        ),
      });
      await client.query('COMMIT');
      committed = true;
      return {
        id,
        employerId: posting.employerId,
        title,
        description,
        status: next,
        expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
      };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.put('/api/account/recruiter-consent', async (request) => {
    const input = consentSchema.parse(request.body);
    // Granting discoverability needs the portal; withdrawing it never
    // does. Both directions share one rate-limit bucket: withdrawal stays
    // available while the flag is off, but repeated writes cannot flood
    // the audit log unbounded.
    if (input.discoverable) requireRecruiterPortal();
    if (!(await consumeRateLimit(request, `recruiter-consent:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO candidate_consents (owner_id, discoverable, withdrawn_at)
         VALUES ($1, $2, CASE WHEN $2 THEN NULL ELSE now() END)
         ON CONFLICT (owner_id) DO UPDATE
           SET discoverable = EXCLUDED.discoverable,
               withdrawn_at = EXCLUDED.withdrawn_at, updated_at = now()`,
        [request.ownerId!, input.discoverable],
      );
      await auditRecruiterAction(
        client,
        request,
        'recruiter.consent.update',
        'candidate_consent',
        request.ownerId!,
        { discoverable: input.discoverable },
      );
      await client.query('COMMIT');
      committed = true;
      return { discoverable: input.discoverable };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/recruiter/candidates', async (request) => {
    requireRecruiterPortal();
    // Consenting candidates only, and only for a verified employer's team
    // member with candidates:search (same gate as matching): consent to be
    // discoverable by verified employers is not consent to be enumerated by
    // any signed-in account. The caller is never listed. No photo and no
    // contact details are ever selected here.
    if (!(await consumeRateLimit(request, `recruiter-candidates:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const membership = await database.pool.query<{ teamRole: EmployerTeamRole }>(
      `SELECT m.team_role AS "teamRole" FROM employer_members m
       JOIN employers e ON e.id = m.employer_id
       WHERE m.user_id = $1 AND e.verification_status = 'verified'`,
      [request.ownerId!],
    );
    if (!membership.rows.some((row) => employerCan(row.teamRole, 'candidates:search')))
      throw new HttpError(403, 'You do not have permission to do this');
    const result = await database.pool.query<{ candidateId: string }>(
      `SELECT c.owner_id AS "candidateId" FROM candidate_consents c
       JOIN users u ON u.id = c.owner_id AND u.suspended_at IS NULL
       WHERE c.discoverable = true AND c.withdrawn_at IS NULL AND c.owner_id <> $1
       ORDER BY c.owner_id ASC LIMIT 50`,
      [request.ownerId!],
    );
    return { items: result.rows.map((row) => ({ candidateId: row.candidateId })) };
  });
  app.post('/api/recruiter/candidates/match', async (request) => {
    requireRecruiterPortal();
    // Consent-gated candidate matching (13.10): only a verified employer's
    // team member with candidates:search may rank, and only candidates with
    // active, non-withdrawn discoverability consent are read. Skills come
    // from the candidate's own profile preferences; name, photo and contact
    // details are never selected, so identity cannot affect the ranking.
    const input = candidateMatchSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-match:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests. Please try again later.');
    const membership = await employerMembership(input.employerId, request.ownerId!);
    if (
      !membership ||
      membership.verificationStatus !== 'verified' ||
      !employerCan(membership.teamRole, 'candidates:search')
    )
      throw new HttpError(403, 'You do not have permission to do this');
    const result = await database.pool.query<{ candidateId: string; skills: unknown }>(
      `SELECT c.owner_id AS "candidateId",
              COALESCE(p.data->'preferences'->'techStack', '[]'::jsonb) AS skills
       FROM candidate_consents c
       JOIN users u ON u.id = c.owner_id AND u.suspended_at IS NULL
       LEFT JOIN candidate_profiles p ON p.owner_id = c.owner_id
       WHERE c.discoverable = true AND c.withdrawn_at IS NULL AND c.owner_id <> $1
       LIMIT 500`,
      [request.ownerId!],
    );
    const items = rankConsentingCandidates({
      requiredSkills: input.requiredSkills,
      preferredSkills: input.preferredSkills,
      limit: input.limit,
      candidates: result.rows.map((row) => ({
        candidateId: row.candidateId,
        skills: Array.isArray(row.skills)
          ? row.skills.filter((skill): skill is string => typeof skill === 'string')
          : [],
        consent: { discoverable: true, invitationAccepted: false, withdrawn: false },
      })),
    });
    return { items };
  });
  app.get('/api/recruiter/invitations', async (request) => {
    requireRecruiterPortal();
    // Candidate-side invitations (13.11): only invitations addressed to
    // the signed-in candidate, newest first and capped at 100. Each row
    // carries the employer's claimed name and domain with its
    // verification status, so a claim is never presented as verified
    // fact, plus invitation status, pipeline stage and timestamps. No
    // other candidate, recruiter identity, contact or photo data is
    // selected or returned. While the portal flag is off the 403 above
    // fires before any database query.
    if (!(await consumeRateLimit(request, `recruiter-invitations:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query<{
      id: string;
      employerId: string;
      employerName: string;
      employerDomain: string;
      employerVerificationStatus: EmployerVerificationStatus;
      status: InvitationStatus;
      pipelineStage: PipelineStage;
      createdAt: Date;
      updatedAt: Date;
    }>(
      `SELECT i.id, i.employer_id AS "employerId",
              e.name AS "employerName", e.domain AS "employerDomain",
              e.verification_status AS "employerVerificationStatus",
              i.status, i.pipeline_stage AS "pipelineStage",
              i.created_at AS "createdAt", i.updated_at AS "updatedAt"
       FROM recruiter_invitations i
       JOIN employers e ON e.id = i.employer_id
       WHERE i.candidate_id = $1
       ORDER BY i.created_at DESC, i.id DESC
       LIMIT 100`,
      [request.ownerId!],
    );
    return {
      items: result.rows.map((row) => ({
        id: row.id,
        employerId: row.employerId,
        employerName: row.employerName,
        employerDomain: row.employerDomain,
        employerVerificationStatus: row.employerVerificationStatus,
        status: row.status,
        pipelineStage: row.pipelineStage,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
    };
  });
  app.post('/api/recruiter/invitations', async (request, reply) => {
    requireRecruiterPortal();
    // Invitation creation (13.11): only a verified employer's team member
    // with candidates:search may invite, and only a candidate whose
    // recorded consent is discoverable and not withdrawn. A candidate who
    // has not consented (or does not exist) is a plain 404, so consent
    // state cannot be probed. No contact or photo data is selected or
    // returned. The insert and its
    // audit entry (identifiers and state only) commit in one transaction.
    const input = invitationCreateSchema.parse(request.body);
    if (input.candidateId === request.ownerId!)
      throw new HttpError(400, 'You cannot invite yourself');
    if (!(await consumeRateLimit(request, `recruiter-invitation:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const invitationId = randomUUID();
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const membership = await employerMembership(input.employerId, request.ownerId!, client);
      if (
        !membership ||
        membership.verificationStatus !== 'verified' ||
        !employerCan(membership.teamRole, 'candidates:search')
      )
        throw new HttpError(403, 'You do not have permission to do this');
      const consent = await client.query<{ discoverable: boolean; withdrawnAt: Date | null }>(
        `SELECT discoverable, withdrawn_at AS "withdrawnAt" FROM candidate_consents WHERE owner_id = $1
           AND EXISTS (SELECT 1 FROM users u
                       WHERE u.id = candidate_consents.owner_id AND u.suspended_at IS NULL)`,
        [input.candidateId],
      );
      const consentRow = consent.rows[0];
      if (!consentRow || !consentRow.discoverable || consentRow.withdrawnAt !== null)
        throw new HttpError(404, 'Candidate not found');
      const existing = await client.query(
        'SELECT id FROM recruiter_invitations WHERE employer_id = $1 AND candidate_id = $2',
        [input.employerId, input.candidateId],
      );
      if (existing.rows.length > 0)
        throw new HttpError(409, 'This candidate already has an invitation from this employer');
      await client.query(
        `INSERT INTO recruiter_invitations (id, employer_id, candidate_id, status, pipeline_stage)
         VALUES ($1, $2, $3, 'sent', 'invited')`,
        [invitationId, input.employerId, input.candidateId],
      );
      await auditRecruiterAction(
        client,
        request,
        'recruiter.invitation.create',
        'recruiter_invitation',
        invitationId,
        {
          employerId: input.employerId,
          candidateId: input.candidateId,
          status: 'sent',
          pipelineStage: 'invited',
        },
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send({
        id: invitationId,
        employerId: input.employerId,
        candidateId: input.candidateId,
        status: 'sent' as const,
        pipelineStage: 'invited' as const,
      });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      // A concurrent create of the same employer/candidate pair loses the
      // unique-index race as the same 409 the pre-check returns.
      if ((error as { code?: string }).code === '23505')
        throw new HttpError(409, 'This candidate already has an invitation from this employer');
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/recruiter/invitations/:id/decision', async (request) => {
    requireRecruiterPortal();
    // Candidate decision (13.11): only the invited candidate may accept or
    // decline; the employer and everyone else get a plain 404, so the
    // invitation cannot be probed or decided by anyone else. Accepting
    // moves the pipeline invited -> screening; declining moves it to
    // withdrawn (the candidate withdrew), never rejected. Both moves are
    // transition-validated and audited in the same transaction.
    const { id } = identifier.parse(request.params);
    const input = invitationDecisionSchema.parse(request.body);
    if (
      !(await consumeRateLimit(
        request,
        `recruiter-invitation-decision:${request.ownerId!}`,
        60,
        3600,
      ))
    )
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        employerId: string;
        candidateId: string;
        status: InvitationStatus;
        pipelineStage: PipelineStage;
      }>(
        `SELECT employer_id AS "employerId", candidate_id AS "candidateId", status,
                pipeline_stage AS "pipelineStage"
         FROM recruiter_invitations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const invitation = found.rows[0];
      if (!invitation || invitation.candidateId !== request.ownerId)
        throw new HttpError(404, 'Invitation not found');
      const target: InvitationStatus = input.action === 'accept' ? 'accepted' : 'declined';
      const targetStage: PipelineStage = input.action === 'accept' ? 'screening' : 'withdrawn';
      if (
        !invitationTransition(invitation.status, target) ||
        !pipelineTransition(invitation.pipelineStage, targetStage)
      )
        throw new HttpError(409, 'This invitation cannot move to that state');
      if (input.action === 'accept') await requireVerifiedEmployer(client, invitation.employerId);
      await client.query(
        'UPDATE recruiter_invitations SET status = $2, pipeline_stage = $3, updated_at = now() WHERE id = $1',
        [id, target, targetStage],
      );
      await auditRecruiterAction(
        client,
        request,
        'recruiter.invitation.decision',
        'recruiter_invitation',
        id,
        {
          employerId: invitation.employerId,
          candidateId: invitation.candidateId,
          action: input.action,
          from: invitation.status,
          to: target,
          fromStage: invitation.pipelineStage,
          toStage: targetStage,
        },
      );
      await client.query('COMMIT');
      committed = true;
      return { id, status: target, pipelineStage: targetStage };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/recruiter/invitations/:id/withdraw', async (request) => {
    requireRecruiterPortal();
    // Employer withdrawal (13.11): an employer team member with
    // candidates:search may withdraw a sent or accepted invitation; the
    // pipeline stage moves to withdrawn with it. Terminal invitations
    // (declined, withdrawn, expired, or a hired/rejected pipeline) are
    // 409. Audited in the same transaction, identifiers and state only.
    const { id } = identifier.parse(request.params);
    invitationWithdrawSchema.parse(request.body);
    if (
      !(await consumeRateLimit(
        request,
        `recruiter-invitation-withdraw:${request.ownerId!}`,
        60,
        3600,
      ))
    )
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        employerId: string;
        candidateId: string;
        status: InvitationStatus;
        pipelineStage: PipelineStage;
      }>(
        `SELECT employer_id AS "employerId", candidate_id AS "candidateId", status,
                pipeline_stage AS "pipelineStage"
         FROM recruiter_invitations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const invitation = found.rows[0];
      if (!invitation) throw new HttpError(404, 'Invitation not found');
      const membership = await employerMembership(invitation.employerId, request.ownerId!, client);
      if (!membership || !employerCan(membership.teamRole, 'candidates:search'))
        throw new HttpError(403, 'You do not have permission to do this');
      if (
        !invitationTransition(invitation.status, 'withdrawn') ||
        !pipelineTransition(invitation.pipelineStage, 'withdrawn')
      )
        throw new HttpError(409, 'This invitation cannot move to that state');
      await client.query(
        'UPDATE recruiter_invitations SET status = $2, pipeline_stage = $3, updated_at = now() WHERE id = $1',
        [id, 'withdrawn', 'withdrawn'],
      );
      await auditRecruiterAction(
        client,
        request,
        'recruiter.invitation.withdraw',
        'recruiter_invitation',
        id,
        {
          employerId: invitation.employerId,
          candidateId: invitation.candidateId,
          from: invitation.status,
          to: 'withdrawn',
          fromStage: invitation.pipelineStage,
          toStage: 'withdrawn',
        },
      );
      await client.query('COMMIT');
      committed = true;
      return { id, status: 'withdrawn' as const, pipelineStage: 'withdrawn' as const };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/recruiter/invitations/:id/pipeline', async (request) => {
    requireRecruiterPortal();
    // Talent pipeline (13.12): an employer team member with
    // candidates:search moves an accepted invitation through screening,
    // interview, offer, hired or rejected, transition-validated with no
    // skipped stages. Invitations that are not accepted cannot move, and
    // sourced/invited/withdrawn are not settable here. Audited in the
    // same transaction, identifiers and state only; no candidate contact
    // or photo data is selected or returned.
    const { id } = identifier.parse(request.params);
    const input = invitationPipelineSchema.parse(request.body);
    if (
      !(await consumeRateLimit(
        request,
        `recruiter-invitation-pipeline:${request.ownerId!}`,
        60,
        3600,
      ))
    )
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        employerId: string;
        candidateId: string;
        status: InvitationStatus;
        pipelineStage: PipelineStage;
      }>(
        `SELECT employer_id AS "employerId", candidate_id AS "candidateId", status,
                pipeline_stage AS "pipelineStage"
         FROM recruiter_invitations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const invitation = found.rows[0];
      if (!invitation) throw new HttpError(404, 'Invitation not found');
      const membership = await employerMembership(invitation.employerId, request.ownerId!, client);
      if (!membership || !employerCan(membership.teamRole, 'candidates:search'))
        throw new HttpError(403, 'You do not have permission to do this');
      if (membership.verificationStatus !== 'verified')
        throw new HttpError(409, 'This employer is not currently verified');
      await requireActiveCandidateConsent(client, invitation.candidateId);
      if (
        invitation.status !== 'accepted' ||
        !pipelineTransition(invitation.pipelineStage, input.stage)
      )
        throw new HttpError(409, 'This invitation cannot move to that pipeline stage');
      await client.query(
        'UPDATE recruiter_invitations SET pipeline_stage = $2, updated_at = now() WHERE id = $1',
        [id, input.stage],
      );
      await auditRecruiterAction(
        client,
        request,
        'recruiter.invitation.pipeline',
        'recruiter_invitation',
        id,
        {
          employerId: invitation.employerId,
          candidateId: invitation.candidateId,
          status: invitation.status,
          fromStage: invitation.pipelineStage,
          toStage: input.stage,
        },
      );
      await client.query('COMMIT');
      committed = true;
      return { id, status: invitation.status, pipelineStage: input.stage };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/recruiter/invitations/:id/messages', async (request, reply) => {
    requireRecruiterPortal();
    // Recruiter messaging (13.11): only the invited candidate or an
    // employer team member with candidates:search may write, and only
    // while the invitation is accepted; everyone else gets a plain 404
    // and a non-accepted invitation is 409. The sender is exposed only
    // as mine; no sender identifier, name, contact or photo data is
    // selected or returned, and the body never enters audit metadata.
    const { id } = identifier.parse(request.params);
    const input = recruiterMessageSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-message:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many requests');
    const messageId = randomUUID();
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        employerId: string;
        candidateId: string;
        status: InvitationStatus;
      }>(
        `SELECT employer_id AS "employerId", candidate_id AS "candidateId", status
         FROM recruiter_invitations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const invitation = found.rows[0];
      if (!invitation) throw new HttpError(404, 'Invitation not found');
      const isCandidate = invitation.candidateId === request.ownerId;
      if (!isCandidate) {
        const membership = await employerMembership(
          invitation.employerId,
          request.ownerId!,
          client,
        );
        if (!membership || !employerCan(membership.teamRole, 'candidates:search'))
          throw new HttpError(404, 'Invitation not found');
        await requireActiveCandidateConsent(client, invitation.candidateId);
      }
      await requireVerifiedEmployer(client, invitation.employerId);
      if (invitation.status !== 'accepted')
        throw new HttpError(409, 'Messaging is not open for this invitation');
      const count = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM recruiter_messages WHERE invitation_id = $1',
        [id],
      );
      if (Number(count.rows[0]?.count ?? 0) >= 200)
        throw new HttpError(409, 'This message thread is full');
      await client.query(
        'INSERT INTO recruiter_messages (id, invitation_id, sender_id, body) VALUES ($1, $2, $3, $4)',
        [messageId, id, request.ownerId!, input.body],
      );
      await auditRecruiterAction(
        client,
        request,
        'recruiter.message.create',
        'recruiter_invitation',
        id,
        {
          employerId: invitation.employerId,
          candidateId: invitation.candidateId,
          sender: isCandidate ? 'candidate' : 'employer',
        },
      );
      await client.query('COMMIT');
      committed = true;
      return reply
        .code(201)
        .send({ id: messageId, invitationId: id, mine: true, body: input.body });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/recruiter/invitations/:id/messages', async (request) => {
    requireRecruiterPortal();
    // Thread read (13.11): participants only, and only while the
    // invitation is accepted (a hired or rejected pipeline stage keeps
    // the accepted status, so the thread stays readable then).
    // Non-participants and non-accepted invitations are a plain 404.
    if (!(await consumeRateLimit(request, `recruiter-message-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const { id } = identifier.parse(request.params);
    const found = await database.pool.query<{
      employerId: string;
      candidateId: string;
      status: InvitationStatus;
    }>(
      `SELECT employer_id AS "employerId", candidate_id AS "candidateId", status
       FROM recruiter_invitations WHERE id = $1`,
      [id],
    );
    const invitation = found.rows[0];
    if (!invitation || invitation.status !== 'accepted')
      throw new HttpError(404, 'Invitation not found');
    if (invitation.candidateId !== request.ownerId) {
      const membership = await employerMembership(invitation.employerId, request.ownerId!);
      if (!membership || !employerCan(membership.teamRole, 'candidates:search'))
        throw new HttpError(404, 'Invitation not found');
    }
    const result = await database.pool.query(
      `SELECT id, invitation_id AS "invitationId", (sender_id = $2) AS mine, body,
              created_at AS "createdAt"
       FROM recruiter_messages WHERE invitation_id = $1
       ORDER BY created_at ASC, id ASC LIMIT 200`,
      [id, request.ownerId],
    );
    return { items: result.rows };
  });
  app.get('/api/referrals/directory', async (request) => {
    requireReferrals();
    // Consenting-referrer directory (14.04): only referrers currently
    // signalling availability (verified identity + verified company
    // association, under the open-request cap) are listed, never the
    // caller themself. Entries carry the request reference and claimed
    // company name/domain only — no name, photo or contact detail.
    // Flag-off refuses 403 before any database touch.
    const { q } = z
      .object({ q: z.string().trim().max(100).optional() })
      .strict()
      .parse(request.query);
    if (!(await consumeRateLimit(request, `referral-directory:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const query = normalizeReferrerDirectoryQuery(q);
    const pattern = query ? `%${query.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : null;
    const found = await database.pool.query<{
      reference: string;
      companyName: string;
      companyDomain: string;
    }>(
      `SELECT p.owner_id AS reference, p.company_name AS "companyName",
              p.company_domain AS "companyDomain"
       FROM referrer_profiles p
       JOIN users u ON u.id = p.owner_id AND u.suspended_at IS NULL
       WHERE p.available = true
         AND p.verification_status = 'verified'
         AND p.association_verified = true
         AND p.owner_id <> $1
         AND (SELECT count(*) FROM referral_requests r
              WHERE r.referrer_id = p.owner_id
                AND r.status IN ('pending', 'accepted', 'introduced')) < ${maxOpenReferralRequests}
         AND ($2::text IS NULL OR p.company_name ILIKE $2 ESCAPE '\\'
              OR p.company_domain ILIKE $2 ESCAPE '\\')
       ORDER BY p.company_name ASC, p.owner_id ASC
       LIMIT 50`,
      [request.ownerId!, pattern],
    );
    return { items: found.rows };
  });
  app.get('/api/referrals/requests', async (request) => {
    requireReferrals();
    // Referral request list (14.04/14.07): only requests the signed-in
    // account is part of, newest first and capped. The other participant
    // is never identified: a candidate sees the referrer's claimed company
    // name only, a referrer sees no candidate name, photo or contact data.
    // The message is the candidate's own request text, shown to the two
    // participants only; revocation has already erased it. While the
    // referrals flag is off the 403 above fires before any database touch.
    if (!(await consumeRateLimit(request, `referral-requests:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const found = await database.pool.query<{
      id: string;
      role: string;
      status: ReferralRequestStatus;
      outcome: ReferralOutcome;
      message: string;
      companyName: string | null;
      candidateConsented: boolean;
      referrerConsented: boolean;
      createdAt: string;
      updatedAt: string;
    }>(
      `SELECT r.id,
              CASE WHEN r.candidate_id = $1 THEN 'candidate' ELSE 'referrer' END AS role,
              r.status, r.outcome, r.message,
              p.company_name AS "companyName",
              r.candidate_consented AS "candidateConsented",
              r.referrer_consented AS "referrerConsented",
              r.created_at AS "createdAt", r.updated_at AS "updatedAt"
       FROM referral_requests r
       LEFT JOIN referrer_profiles p ON p.owner_id = r.referrer_id
       WHERE r.candidate_id = $1 OR r.referrer_id = $1
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 100`,
      [request.ownerId!],
    );
    return { items: found.rows };
  });
  app.post('/api/referrals/requests', async (request, reply) => {
    requireReferrals();
    const input = referralCreateSchema.parse(request.body);
    if (input.referrerId === request.ownerId!)
      throw new HttpError(400, 'You cannot request a referral from yourself');
    // Paid-referral wording is refused before any database touch.
    if (isPaidReferralSolicitation(input.message ?? ''))
      throw new HttpError(403, 'Paid referrals are not allowed');
    if (!(await consumeRateLimit(request, `referral-request:${request.ownerId!}`, 10, 3600)))
      throw new HttpError(429, 'Too many requests');
    const requestId = randomUUID();
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      // Serialise this candidate's creates first: the per-day cap counts
      // across every referrer, so locking only one referrer profile would
      // let concurrent requests to different referrers each pass it.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `referral-requests:${request.ownerId!}`,
      ]);
      // Lock the referrer profile so the open-request cap and the
      // duplicate-open check below serialise against concurrent creates
      // instead of racing past them.
      const profile = await client.query<{
        verificationStatus: string;
        associationVerified: boolean;
        available: boolean;
        openRequests: string;
      }>(
        `SELECT p.verification_status AS "verificationStatus",
                p.association_verified AS "associationVerified", p.available,
                (SELECT count(*) FROM referral_requests r
                 WHERE r.referrer_id = p.owner_id AND r.status IN ('pending', 'accepted', 'introduced'))::text AS "openRequests"
         FROM referrer_profiles p WHERE p.owner_id = $1
           AND EXISTS (SELECT 1 FROM users u
                       WHERE u.id = p.owner_id AND u.suspended_at IS NULL)
         FOR UPDATE OF p`,
        [input.referrerId],
      );
      const referrer = profile.rows[0];
      const today = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM referral_requests
         WHERE candidate_id = $1 AND created_at >= date_trunc('day', now())`,
        [request.ownerId!],
      );
      const decision = referralRequestAllowed({
        requestsToday: Number(today.rows[0]?.count ?? 0),
        message: input.message ?? '',
        referrerAvailable:
          referrer !== undefined &&
          referrer.available &&
          canSignalAvailability({
            verification: referrer.verificationStatus as never,
            associationVerified: referrer.associationVerified,
            openRequests: Number(referrer.openRequests),
          }),
      });
      if (!decision.allowed)
        throw new HttpError(
          decision.reason === 'rate_limit' ? 429 : 403,
          decision.reason === 'paid_referral'
            ? 'Paid referrals are not allowed'
            : decision.reason === 'rate_limit'
              ? 'Too many referral requests today'
              : 'This referrer is not available',
        );
      const duplicate = await client.query(
        `SELECT id FROM referral_requests
         WHERE candidate_id = $1 AND referrer_id = $2
           AND status IN ('pending', 'accepted', 'introduced')`,
        [request.ownerId!, input.referrerId],
      );
      if (duplicate.rows.length > 0)
        throw new HttpError(409, 'You already have an open request with this referrer');
      const created = await client.query<{ id: string; status: string }>(
        `INSERT INTO referral_requests (id, candidate_id, referrer_id, message, candidate_consented)
         VALUES ($1, $2, $3, $4, true) RETURNING id, status`,
        [requestId, request.ownerId!, input.referrerId, input.message ?? ''],
      );
      await auditRecruiterAction(
        client,
        request,
        'referral.request.create',
        'referral_request',
        requestId,
        { status: 'pending' },
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send(created.rows[0]);
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/referrals/requests/:id/decision', async (request) => {
    requireReferrals();
    const { id } = identifier.parse(request.params);
    const input = referralDecisionSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `referral-decision:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      // Row-locked: a concurrent revoke/accept/message can no longer race
      // this decision into resurrecting an erased request or writing into
      // a deleted thread.
      const found = await client.query<{
        candidateId: string;
        referrerId: string;
        status: ReferralRequestStatus;
        candidateConsented: boolean;
        referrerConsented: boolean;
      }>(
        `SELECT candidate_id AS "candidateId", referrer_id AS "referrerId", status,
                candidate_consented AS "candidateConsented",
                referrer_consented AS "referrerConsented"
         FROM referral_requests WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = found.rows[0];
      if (!row || (row.candidateId !== request.ownerId && row.referrerId !== request.ownerId))
        throw new HttpError(404, 'Referral request not found');
      const isReferrer = row.referrerId === request.ownerId;
      const target: ReferralRequestStatus =
        input.action === 'accept'
          ? 'accepted'
          : input.action === 'decline'
            ? 'declined'
            : input.action === 'introduce'
              ? 'introduced'
              : input.action === 'withdraw'
                ? 'withdrawn'
                : 'revoked';
      if ((input.action === 'accept' || input.action === 'decline') && !isReferrer)
        throw new HttpError(403, 'Only the referrer can decide this request');
      if (!referralTransition(row.status, target))
        throw new HttpError(409, 'This request cannot move to that state');
      if (input.action === 'accept' || input.action === 'introduce') {
        await requireVerifiedReferrer(client, row.referrerId);
        await requireActiveReferralCandidate(client, row.candidateId);
      }
      // Introduction uses the recorded consent flags only; neither side's
      // consent is ever assumed from the action or the actor.
      if (
        input.action === 'introduce' &&
        !canIntroduce({
          status: row.status,
          candidateConsented: row.candidateConsented,
          referrerConsented: row.referrerConsented,
          revoked: false,
        })
      )
        throw new HttpError(403, 'Introduction needs consent from both sides');
      if (target === 'revoked' || target === 'withdrawn' || target === 'declined') {
        // Terminal erasure: shared message, consent flags, outcome and the
        // whole message thread are deleted in this transaction, keeping
        // only the audit stub written below (ids/state, no content).
        await client.query('DELETE FROM referral_messages WHERE request_id = $1', [id]);
        await client.query(
          `UPDATE referral_requests SET status = $2, message = '',
             candidate_consented = false, referrer_consented = false,
             outcome = 'unknown',
             revoked_at = CASE WHEN $2 = 'revoked' THEN now() ELSE revoked_at END,
             updated_at = now() WHERE id = $1`,
          [id, target],
        );
      } else {
        await client.query(
          `UPDATE referral_requests SET status = $2,
             referrer_consented = CASE WHEN $3 THEN true ELSE referrer_consented END,
             updated_at = now() WHERE id = $1`,
          [id, target, input.action === 'accept'],
        );
      }
      await auditRecruiterAction(
        client,
        request,
        'referral.request.decision',
        'referral_request',
        id,
        { action: input.action, from: row.status, to: target },
      );
      await client.query('COMMIT');
      committed = true;
      return { id, status: target };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/referrals/requests/:id/outcome', async (request) => {
    requireReferrals();
    // Referral outcome tracking (14.09): only the candidate who owns the
    // request may confirm an outcome, explicitly (confirmed: true), and
    // only forward through the coarse states — hired and not_progressed
    // are terminal. The referrer and everyone else get a plain 404, so
    // the outcome can never be set or probed by anyone else, and nothing
    // is inferred from silence. While the referrals flag is off the 403
    // above fires before any database touch. The update and its audit
    // entry commit in one transaction, metadata state only.
    const { id } = identifier.parse(request.params);
    const input = referralOutcomeSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `referral-outcome:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        candidateId: string;
        status: ReferralRequestStatus;
        outcome: ReferralOutcome;
      }>(
        `SELECT candidate_id AS "candidateId", status, outcome
         FROM referral_requests WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = found.rows[0];
      if (!row || row.candidateId !== request.ownerId)
        throw new HttpError(404, 'Referral request not found');
      if (row.status !== 'accepted' && row.status !== 'introduced' && row.status !== 'completed')
        throw new HttpError(409, 'This request cannot record an outcome now');
      if (!referralOutcomeTransition(row.outcome, input.outcome))
        throw new HttpError(409, 'This outcome cannot move to that state');
      await client.query(
        'UPDATE referral_requests SET outcome = $2, updated_at = now() WHERE id = $1',
        [id, input.outcome],
      );
      await auditRecruiterAction(
        client,
        request,
        'referral.outcome.update',
        'referral_request',
        id,
        {
          from: row.outcome,
          to: input.outcome,
        },
      );
      await client.query('COMMIT');
      committed = true;
      return { id, status: row.status, outcome: input.outcome };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/recruiter/invitations/:id/schedule', async (request, reply) => {
    requireRecruiterPortal();
    // Interview scheduling (13.13): a verified employer's team member with
    // candidates:search proposes a future, bounded window only for an
    // accepted invitation in screening/interview. The candidate alone
    // confirms or declines (decision route below); proposing never books
    // anything on the candidate's behalf. Details stay participant-only
    // and out of audit metadata.
    const { id } = identifier.parse(request.params);
    const input = scheduleCreateSchema.parse(request.body);
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (!isValidTimeZone(input.timeZone)) throw new HttpError(400, 'Enter a valid time zone');
    if (!(await consumeRateLimit(request, `recruiter-schedule:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const scheduleId = randomUUID();
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        employerId: string;
        candidateId: string;
        status: InvitationStatus;
        pipelineStage: PipelineStage;
      }>(
        `SELECT employer_id AS "employerId", candidate_id AS "candidateId", status,
                pipeline_stage AS "pipelineStage"
         FROM recruiter_invitations WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const invitation = found.rows[0];
      if (!invitation) throw new HttpError(404, 'Invitation not found');
      const membership = await employerMembership(invitation.employerId, request.ownerId!, client);
      if (
        !membership ||
        membership.verificationStatus !== 'verified' ||
        !employerCan(membership.teamRole, 'candidates:search')
      )
        throw new HttpError(403, 'You do not have permission to do this');
      await requireActiveCandidateConsent(client, invitation.candidateId);
      if (invitation.pipelineStage !== 'screening' && invitation.pipelineStage !== 'interview')
        throw new HttpError(409, 'This invitation cannot be scheduled now');
      if (
        !canScheduleRecruiterInterview({
          invitation: invitation.status,
          startsAt,
          endsAt,
          now: new Date(),
        })
      )
        throw new HttpError(400, 'Choose a future interview window of up to 8 hours');
      const open = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM recruiter_interview_schedules
         WHERE invitation_id = $1 AND status IN ('proposed', 'confirmed')`,
        [id],
      );
      if (Number(open.rows[0]?.count ?? 0) >= 10)
        throw new HttpError(409, 'Too many open interview proposals for this invitation');
      await client.query(
        `INSERT INTO recruiter_interview_schedules
           (id, invitation_id, employer_id, candidate_id, proposed_by,
            starts_at, ends_at, time_zone, format, details, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'proposed')`,
        [
          scheduleId,
          id,
          invitation.employerId,
          invitation.candidateId,
          request.ownerId!,
          startsAt.toISOString(),
          endsAt.toISOString(),
          input.timeZone,
          input.format,
          input.details ?? '',
        ],
      );
      await auditRecruiterAction(
        client,
        request,
        'recruiter.schedule.propose',
        'recruiter_interview_schedule',
        scheduleId,
        {
          employerId: invitation.employerId,
          candidateId: invitation.candidateId,
          invitationId: id,
          status: 'proposed',
          format: input.format,
        },
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send({
        id: scheduleId,
        invitationId: id,
        employerId: invitation.employerId,
        candidateId: invitation.candidateId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        timeZone: input.timeZone,
        format: input.format,
        details: input.details ?? '',
        status: 'proposed' as const,
      });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/recruiter/invitations/:id/schedules', async (request) => {
    requireRecruiterPortal();
    // Schedule list (13.13): participants only — the invited candidate or
    // an employer team member with candidates:search. Everyone else gets
    // a plain 404, so proposals and their details cannot be probed.
    if (!(await consumeRateLimit(request, `recruiter-schedule-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const { id } = identifier.parse(request.params);
    const found = await database.pool.query<{ employerId: string; candidateId: string }>(
      `SELECT employer_id AS "employerId", candidate_id AS "candidateId"
       FROM recruiter_invitations WHERE id = $1`,
      [id],
    );
    const invitation = found.rows[0];
    if (!invitation) throw new HttpError(404, 'Invitation not found');
    if (invitation.candidateId !== request.ownerId) {
      const membership = await employerMembership(invitation.employerId, request.ownerId!);
      if (!membership || !employerCan(membership.teamRole, 'candidates:search'))
        throw new HttpError(404, 'Invitation not found');
    }
    const result = await database.pool.query(
      `SELECT id, invitation_id AS "invitationId", employer_id AS "employerId",
              candidate_id AS "candidateId", starts_at AS "startsAt",
              ends_at AS "endsAt", time_zone AS "timeZone", format, details,
              status, created_at AS "createdAt", updated_at AS "updatedAt"
       FROM recruiter_interview_schedules WHERE invitation_id = $1
       ORDER BY starts_at ASC, id ASC LIMIT 100`,
      [id],
    );
    return { items: result.rows };
  });
  app.post('/api/recruiter/schedules/:id/decision', async (request) => {
    requireRecruiterPortal();
    // Schedule decision (13.13): only the candidate confirms or declines;
    // the candidate or an employer team member with candidates:search may
    // cancel. Non-participants get a plain 404 and a schedule that has
    // already started cannot change state.
    const { id } = identifier.parse(request.params);
    const input = scheduleDecisionSchema.parse(request.body);
    if (
      !(await consumeRateLimit(
        request,
        `recruiter-schedule-decision:${request.ownerId!}`,
        60,
        3600,
      ))
    )
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        invitationId: string;
        employerId: string;
        candidateId: string;
        status: RecruiterScheduleStatus;
        startsAt: Date | string;
      }>(
        `SELECT invitation_id AS "invitationId", employer_id AS "employerId",
                candidate_id AS "candidateId", status, starts_at AS "startsAt"
         FROM recruiter_interview_schedules WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const schedule = found.rows[0];
      if (!schedule) throw new HttpError(404, 'Interview schedule not found');
      const isCandidate = schedule.candidateId === request.ownerId;
      if (!isCandidate) {
        const membership = await employerMembership(schedule.employerId, request.ownerId!, client);
        if (!membership || !employerCan(membership.teamRole, 'candidates:search'))
          throw new HttpError(404, 'Interview schedule not found');
        if (input.action !== 'cancel')
          throw new HttpError(403, 'Only the candidate can confirm or decline this interview');
      }
      const target: RecruiterScheduleStatus =
        input.action === 'accept'
          ? 'confirmed'
          : input.action === 'decline'
            ? 'declined'
            : 'cancelled';
      if (
        new Date(schedule.startsAt).getTime() <= Date.now() ||
        !recruiterScheduleTransition(schedule.status, target)
      )
        throw new HttpError(409, 'This interview schedule cannot move to that state');
      if (input.action === 'accept') {
        await requireVerifiedEmployer(client, schedule.employerId);
        // The invitation must still be accepted in a schedulable stage:
        // a proposal made before the employer withdrew the invitation
        // (or the pipeline moved on) cannot be confirmed into a live
        // interview afterwards. Decline/cancel stay open as safe exits.
        const invitation = await client.query<{ status: string; pipelineStage: string }>(
          `SELECT status, pipeline_stage AS "pipelineStage"
           FROM recruiter_invitations WHERE id = $1 FOR UPDATE`,
          [schedule.invitationId],
        );
        const current = invitation.rows[0];
        if (
          !current ||
          current.status !== 'accepted' ||
          (current.pipelineStage !== 'screening' && current.pipelineStage !== 'interview')
        )
          throw new HttpError(409, 'This interview schedule cannot move to that state');
      }
      await client.query(
        'UPDATE recruiter_interview_schedules SET status = $2, updated_at = now() WHERE id = $1',
        [id, target],
      );
      await auditRecruiterAction(
        client,
        request,
        'recruiter.schedule.decision',
        'recruiter_interview_schedule',
        id,
        {
          employerId: schedule.employerId,
          candidateId: schedule.candidateId,
          invitationId: schedule.invitationId,
          action: input.action,
          from: schedule.status,
          to: target,
        },
      );
      await client.query('COMMIT');
      committed = true;
      return { id, status: target };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.post('/api/referrals/requests/:id/messages', async (request, reply) => {
    requireReferrals();
    // Referral messaging (14.06): only the two participants, only after
    // acceptance with consent from both sides. Paid-referral wording is
    // refused with a clear reason; the body never enters audit metadata,
    // and revocation deletes the thread.
    const { id } = identifier.parse(request.params);
    const input = referralMessageSchema.parse(request.body);
    if (isPaidReferralSolicitation(input.body))
      throw new HttpError(403, 'Paid referrals are not allowed');
    if (!(await consumeRateLimit(request, `referral-message:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many requests');
    const messageId = randomUUID();
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        candidateId: string;
        referrerId: string;
        status: ReferralRequestStatus;
        candidateConsented: boolean;
        referrerConsented: boolean;
      }>(
        `SELECT candidate_id AS "candidateId", referrer_id AS "referrerId", status,
                candidate_consented AS "candidateConsented",
                referrer_consented AS "referrerConsented"
         FROM referral_requests WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = found.rows[0];
      if (!row || (row.candidateId !== request.ownerId && row.referrerId !== request.ownerId))
        throw new HttpError(404, 'Referral request not found');
      if (!canMessageReferral(row.status) || !row.candidateConsented || !row.referrerConsented)
        throw new HttpError(409, 'Messaging is not open for this request');
      await requireVerifiedReferrer(client, row.referrerId);
      await requireActiveReferralCandidate(client, row.candidateId);
      const count = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM referral_messages WHERE request_id = $1',
        [id],
      );
      if (Number(count.rows[0]?.count ?? 0) >= 200)
        throw new HttpError(409, 'This message thread is full');
      await client.query(
        'INSERT INTO referral_messages (id, request_id, sender_id, body) VALUES ($1, $2, $3, $4)',
        [messageId, id, request.ownerId!, input.body],
      );
      await auditRecruiterAction(
        client,
        request,
        'referral.message.create',
        'referral_request',
        id,
        {
          sender: row.candidateId === request.ownerId ? 'candidate' : 'referrer',
        },
      );
      await client.query('COMMIT');
      committed = true;
      return reply.code(201).send({ id: messageId, requestId: id, mine: true, body: input.body });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/referrals/requests/:id/messages', async (request) => {
    requireReferrals();
    // Thread read (14.06): participants only, and only while the request
    // is accepted, introduced or completed. A revoked request (thread
    // deleted) and non-participants are a plain 404.
    if (!(await consumeRateLimit(request, `referral-message-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const { id } = identifier.parse(request.params);
    const found = await database.pool.query<{
      candidateId: string;
      referrerId: string;
      status: ReferralRequestStatus;
    }>(
      `SELECT candidate_id AS "candidateId", referrer_id AS "referrerId", status
       FROM referral_requests WHERE id = $1`,
      [id],
    );
    const row = found.rows[0];
    if (
      !row ||
      (row.candidateId !== request.ownerId && row.referrerId !== request.ownerId) ||
      (row.status !== 'accepted' && row.status !== 'introduced' && row.status !== 'completed')
    )
      throw new HttpError(404, 'Referral request not found');
    const result = await database.pool.query(
      `SELECT id, request_id AS "requestId", (sender_id = $2) AS mine, body,
              created_at AS "createdAt"
       FROM referral_messages WHERE request_id = $1
       ORDER BY created_at ASC, id ASC LIMIT 200`,
      [id, request.ownerId],
    );
    return { items: result.rows };
  });

  // Team permissions management (13.15): a team member with team:manage
  // (admin and above) lists, adds, re-roles and removes members of their
  // own employer. Only an owner can grant, remove or demote the owner
  // role, and the last owner can never be removed or demoted, so an
  // employer always keeps an owner. Writes lock the employer row, which
  // serialises the duplicate, cap and last-owner checks, and each write
  // records its audit entry in the same transaction with identifiers and
  // roles only. While the portal flag is off every route refuses with
  // 403 before any database touch.
  const requireTeamManager = async (
    employerId: string,
    userId: string,
    writer: Pick<Database['pool'], 'query'> = database.pool,
  ) => {
    const membership = await employerMembership(employerId, userId, writer);
    if (!membership || !employerCan(membership.teamRole, 'team:manage'))
      throw new HttpError(403, 'You do not have permission to do this');
    return membership;
  };
  const employerOwnerCount = async (
    writer: Pick<Database['pool'], 'query'>,
    employerId: string,
  ): Promise<number> => {
    const result = await writer.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM employer_members
       WHERE employer_id = $1 AND team_role = 'owner'`,
      [employerId],
    );
    return Number(result.rows[0]?.count ?? 0);
  };
  // Employer audit history (13.16): the read surface for the append-only
  // entries every employer write already records. Only a member with
  // audit:read (admin and above) may read, and only entries scoped to
  // this employer — target employer rows plus rows whose metadata
  // carries this employerId — with employer/recruiter actions only, so
  // candidate consent and referral entries can never appear here. The
  // actor identifier, request identifier and raw metadata are never
  // returned; state fields are allowlisted so candidate and member
  // identifiers stored in metadata stay out of every response, including
  // the CSV export, which shares this exact row builder.
  const employerAuditStateKeys = [
    'action',
    'fields',
    'format',
    'from',
    'fromStage',
    'sender',
    'status',
    'teamRole',
    'to',
    'toStage',
    'verificationStatus',
  ] as const;
  const employerAuditRows = async (employerId: string, before: string | null, limit: number) => {
    const result = await database.pool.query<{
      id: string;
      actorRole: string;
      action: string;
      targetType: string;
      targetId: string | null;
      metadata: Record<string, unknown>;
      createdAt: Date;
      sequence: string;
    }>(
      `SELECT id, actor_role AS "actorRole", action,
              target_type AS "targetType", target_id AS "targetId",
              metadata, created_at AS "createdAt", sequence::text AS sequence
       FROM audit_logs
       WHERE (action LIKE 'employer.%' OR action LIKE 'recruiter.%')
         AND action <> 'recruiter.consent.update'
         AND ((target_type = 'employer' AND target_id = $1)
              OR metadata->>'employerId' = $1)
         AND ($2::bigint IS NULL OR sequence < $2::bigint)
       ORDER BY sequence DESC LIMIT $3`,
      [employerId, before, limit],
    );
    return result.rows.map((row) => ({
      id: row.id,
      actorRole: row.actorRole,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      state: Object.fromEntries(
        employerAuditStateKeys
          .filter((key) => key in (row.metadata ?? {}))
          .map((key) => [key, row.metadata[key]]),
      ) as Record<string, unknown>,
      createdAt: row.createdAt,
      sequence: row.sequence,
    }));
  };
  const requireEmployerAuditReader = async (employerId: string, userId: string) => {
    const membership = await employerMembership(employerId, userId);
    if (!membership || !employerCan(membership.teamRole, 'audit:read'))
      throw new HttpError(403, 'You do not have permission to do this');
  };
  app.get('/api/recruiter/employers/:id/audit', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const { before } = z
      .object({
        // Bounded so the ::bigint cast can never overflow into a 500.
        before: z
          .string()
          .regex(/^\d{1,18}$/)
          .optional(),
      })
      .strict()
      .parse(request.query);
    if (!(await consumeRateLimit(request, `recruiter-audit-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    await requireEmployerAuditReader(id, request.ownerId!);
    const rows = await employerAuditRows(id, before ?? null, 101);
    const page = rows.slice(0, 100);
    const nextCursor = rows.length > 100 ? (page[page.length - 1]?.sequence ?? null) : null;
    return {
      employerId: id,
      nextCursor,
      items: page.map(({ sequence: _sequence, ...item }) => item),
    };
  });
  app.get('/api/recruiter/employers/:id/audit/export', async (request, reply) => {
    requireRecruiterPortal();
    // Audit export (13.16): the same allowlisted rows as the history
    // list, as CSV, newest first and capped at 1000 rows. No actor,
    // candidate or member identifier is exported; cells are quoted and
    // spreadsheet formula prefixes are neutralised.
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `recruiter-audit-export:${request.ownerId!}`, 10, 3600)))
      throw new HttpError(429, 'Too many exports');
    await requireEmployerAuditReader(id, request.ownerId!);
    const rows = await employerAuditRows(id, null, 1000);
    const cell = (value: unknown) => {
      const text =
        value === null || value === undefined
          ? ''
          : Array.isArray(value)
            ? value.join(', ')
            : String(value);
      const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const lines = [
      'created_at,actor_role,action,target_type,target_id,state',
      ...rows.map((row) =>
        [
          cell(row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt),
          cell(row.actorRole),
          cell(row.action),
          cell(row.targetType),
          cell(row.targetId),
          cell(
            Object.entries(row.state)
              .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`)
              .join('; '),
          ),
        ].join(','),
      ),
    ];
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="careerscope-employer-audit.csv"')
      .send(`${lines.join('\r\n')}\r\n`);
  });
  app.get('/api/recruiter/employers/:id/members', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `recruiter-team-list:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    await requireTeamManager(id, request.ownerId!);
    const result = await database.pool.query<{
      userId: string;
      teamRole: EmployerTeamRole;
      createdAt: Date;
    }>(
      `SELECT user_id AS "userId", team_role AS "teamRole", created_at AS "createdAt"
       FROM employer_members WHERE employer_id = $1
       ORDER BY created_at ASC, user_id ASC LIMIT ${maxEmployerMembers}`,
      [id],
    );
    return { employerId: id, items: result.rows };
  });
  app.post('/api/recruiter/employers/:id/members', async (request, reply) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const input = teamMemberAddSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-team-member:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM employers WHERE id = $1 FOR UPDATE', [id]);
      const actor = await requireTeamManager(id, request.ownerId!, client);
      if (input.teamRole === 'owner' && actor.teamRole !== 'owner')
        throw new HttpError(403, 'Only an owner can grant the owner role');
      const user = await client.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [
        input.userId,
      ]);
      if (!user.rows[0]) throw new HttpError(404, 'User not found');
      const existing = await client.query<{ teamRole: EmployerTeamRole }>(
        `SELECT team_role AS "teamRole" FROM employer_members
         WHERE employer_id = $1 AND user_id = $2`,
        [id, input.userId],
      );
      if (existing.rows[0]) throw new HttpError(409, 'This user is already a team member');
      const count = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM employer_members WHERE employer_id = $1',
        [id],
      );
      if (Number(count.rows[0]?.count ?? 0) >= maxEmployerMembers)
        throw new HttpError(409, 'This team is full');
      await client.query(
        'INSERT INTO employer_members (employer_id, user_id, team_role) VALUES ($1, $2, $3)',
        [id, input.userId, input.teamRole],
      );
      await auditRecruiterAction(client, request, 'employer.member.add', 'employer', id, {
        userId: input.userId,
        teamRole: input.teamRole,
      });
      await client.query('COMMIT');
      committed = true;
      return reply
        .code(201)
        .send({ employerId: id, userId: input.userId, teamRole: input.teamRole });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.patch('/api/recruiter/employers/:id/members/:userId', async (request) => {
    requireRecruiterPortal();
    const { id, userId } = teamMemberParams.parse(request.params);
    const input = teamMemberRoleSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-team-member:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM employers WHERE id = $1 FOR UPDATE', [id]);
      const actor = await requireTeamManager(id, request.ownerId!, client);
      const found = await client.query<{ teamRole: EmployerTeamRole }>(
        `SELECT team_role AS "teamRole" FROM employer_members
         WHERE employer_id = $1 AND user_id = $2`,
        [id, userId],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Team member not found');
      if (
        (current.teamRole === 'owner' || input.teamRole === 'owner') &&
        actor.teamRole !== 'owner'
      )
        throw new HttpError(403, 'Only an owner can change the owner role');
      if (current.teamRole === input.teamRole) {
        await client.query('COMMIT');
        committed = true;
        return { employerId: id, userId, teamRole: input.teamRole };
      }
      if (
        current.teamRole === 'owner' &&
        input.teamRole !== 'owner' &&
        (await employerOwnerCount(client, id)) <= 1
      )
        throw new HttpError(409, 'The last owner cannot be demoted');
      await client.query(
        'UPDATE employer_members SET team_role = $3 WHERE employer_id = $1 AND user_id = $2',
        [id, userId, input.teamRole],
      );
      await auditRecruiterAction(client, request, 'employer.member.role', 'employer', id, {
        userId,
        from: current.teamRole,
        to: input.teamRole,
      });
      await client.query('COMMIT');
      committed = true;
      return { employerId: id, userId, teamRole: input.teamRole };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.delete('/api/recruiter/employers/:id/members/:userId', async (request) => {
    requireRecruiterPortal();
    const { id, userId } = teamMemberParams.parse(request.params);
    if (!(await consumeRateLimit(request, `recruiter-team-member:${request.ownerId!}`, 30, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM employers WHERE id = $1 FOR UPDATE', [id]);
      const actor = await requireTeamManager(id, request.ownerId!, client);
      const found = await client.query<{ teamRole: EmployerTeamRole }>(
        `SELECT team_role AS "teamRole" FROM employer_members
         WHERE employer_id = $1 AND user_id = $2`,
        [id, userId],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Team member not found');
      if (current.teamRole === 'owner' && actor.teamRole !== 'owner')
        throw new HttpError(403, 'Only an owner can remove an owner');
      if (current.teamRole === 'owner' && (await employerOwnerCount(client, id)) <= 1)
        throw new HttpError(409, 'The last owner cannot be removed');
      await client.query('DELETE FROM employer_members WHERE employer_id = $1 AND user_id = $2', [
        id,
        userId,
      ]);
      await auditRecruiterAction(client, request, 'employer.member.remove', 'employer', id, {
        userId,
        teamRole: current.teamRole,
      });
      await client.query('COMMIT');
      committed = true;
      return { employerId: id, userId, removed: true as const };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  // Referral availability self-service (14.03): the owner reads their own
  // referrer profile (or null when none exists) and flips only their own
  // availability. Turning availability on requires a verified identity, a
  // verified company association and open requests below the cap
  // (canSignalAvailability, also enforced by the schema check); turning
  // it off is always allowed. Company and identity fields cannot be
  // edited here — no verification flow exists yet, so claiming them
  // through this route would be unverified. While the referrals flag is
  // off both routes refuse with 403 before any database touch.
  type ReferrerProfileRow = {
    ownerId: string;
    companyName: string;
    companyDomain: string;
    workEmailDomain: string | null;
    verificationStatus: string;
    associationVerified: boolean;
    available: boolean;
    openRequests: string;
    createdAt: Date;
    updatedAt: Date;
  };
  const referrerProfileView = (row: ReferrerProfileRow, available = row.available) => ({
    ownerId: row.ownerId,
    companyName: row.companyName,
    companyDomain: row.companyDomain,
    workEmailDomain: row.workEmailDomain,
    verificationStatus: row.verificationStatus,
    associationVerified: row.associationVerified,
    available,
    openRequests: Number(row.openRequests),
    canSignal: canSignalAvailability({
      verification: row.verificationStatus as never,
      associationVerified: row.associationVerified,
      openRequests: Number(row.openRequests),
    }),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
  const referrerProfileSelect = (lock: boolean) => `
    SELECT p.owner_id AS "ownerId", p.company_name AS "companyName",
           p.company_domain AS "companyDomain", p.work_email_domain AS "workEmailDomain",
           p.verification_status AS "verificationStatus",
           p.association_verified AS "associationVerified", p.available,
           (SELECT count(*) FROM referral_requests r
            WHERE r.referrer_id = p.owner_id
              AND r.status IN ('pending', 'accepted', 'introduced'))::text AS "openRequests",
           p.created_at AS "createdAt", p.updated_at AS "updatedAt"
    FROM referrer_profiles p WHERE p.owner_id = $1${lock ? ' FOR UPDATE OF p' : ''}`;
  app.get('/api/referrals/profile', async (request) => {
    requireReferrals();
    if (!(await consumeRateLimit(request, `referral-profile:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query<ReferrerProfileRow>(referrerProfileSelect(false), [
      request.ownerId!,
    ]);
    const row = result.rows[0];
    return { profile: row ? referrerProfileView(row) : null };
  });
  app.put('/api/referrals/profile/availability', async (request) => {
    requireReferrals();
    const input = referralAvailabilitySchema.parse(request.body);
    if (!(await consumeRateLimit(request, `referral-availability:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<ReferrerProfileRow>(referrerProfileSelect(true), [
        request.ownerId!,
      ]);
      const row = found.rows[0];
      if (!row) throw new HttpError(404, 'Referrer profile not found');
      if (input.available && !referrerProfileView(row).canSignal)
        throw new HttpError(409, 'You cannot signal availability yet');
      await client.query(
        'UPDATE referrer_profiles SET available = $2, updated_at = now() WHERE owner_id = $1',
        [request.ownerId!, input.available],
      );
      await auditRecruiterAction(
        client,
        request,
        'referral.availability.update',
        'referrer_profile',
        request.ownerId!,
        { available: input.available },
      );
      await client.query('COMMIT');
      committed = true;
      return { profile: referrerProfileView(row, input.available) };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  // Referrer verification claim (14.01) + company association (14.02): the
  // owner claims a company and a work email; only the email domain is
  // stored. The claim starts (or returns to) pending with association and
  // availability cleared, so a changed claim can never keep an old
  // verification. A verified profile cannot be re-claimed (409) until an
  // admin suspends it. The admin queue/decision below mirrors employer
  // verification: transition-validated, row locked, audited in the same
  // transaction, and association is verified only when the claimed work
  // email domain matches the company domain. No identity documents are
  // collected and no domain-control or mailbox proof is claimed.
  app.post('/api/referrals/profile', async (request, reply) => {
    requireReferrals();
    const input = referralClaimSchema.parse(request.body);
    const companyDomain = normalizeCompanyDomain(input.companyDomain);
    const workEmailDomain = normalizeCompanyDomain(input.workEmail.split('@').pop() ?? '');
    if (!companyDomain || !workEmailDomain)
      throw new HttpError(400, 'Enter a valid company domain and work email');
    if (!(await consumeRateLimit(request, `referral-claim:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many requests');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<ReferrerProfileRow>(referrerProfileSelect(true), [
        request.ownerId!,
      ]);
      const existing = found.rows[0];
      if (existing?.verificationStatus === 'verified')
        throw new HttpError(409, 'A verified referrer profile cannot be changed');
      await client.query(
        `INSERT INTO referrer_profiles
           (owner_id, company_name, company_domain, work_email_domain,
            verification_status, association_verified, available)
         VALUES ($1, $2, $3, $4, 'pending', false, false)
         ON CONFLICT (owner_id) DO UPDATE SET
           company_name = EXCLUDED.company_name,
           company_domain = EXCLUDED.company_domain,
           work_email_domain = EXCLUDED.work_email_domain,
           verification_status = 'pending', association_verified = false,
           available = false, updated_at = now()`,
        [request.ownerId!, input.companyName, companyDomain, workEmailDomain],
      );
      await auditRecruiterAction(
        client,
        request,
        'referral.verification.request',
        'referrer_profile',
        request.ownerId!,
        { from: existing?.verificationStatus ?? 'none', to: 'pending' },
      );
      const saved = await client.query<ReferrerProfileRow>(referrerProfileSelect(false), [
        request.ownerId!,
      ]);
      await client.query('COMMIT');
      committed = true;
      return reply
        .code(existing ? 200 : 201)
        .send({ profile: referrerProfileView(saved.rows[0]!) });
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.get('/api/admin/referrers', async (request) => {
    requireReferrals();
    await requirePermission(request, 'referrers:read');
    const query = referrerListQuerySchema.parse(request.query);
    if (!(await consumeRateLimit(request, `admin-referrers-read:${request.ownerId!}`, 120, 60)))
      throw new HttpError(429, 'Too many requests');
    const result = await database.pool.query(
      `SELECT owner_id AS "ownerId", company_name AS "companyName",
              company_domain AS "companyDomain",
              work_email_domain AS "workEmailDomain",
              verification_status AS "verificationStatus",
              association_verified AS "associationVerified", available,
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM referrer_profiles
       WHERE ($1::text IS NULL OR verification_status = $1)
       ORDER BY created_at ASC LIMIT $2`,
      [query.status ?? null, query.limit],
    );
    return { referrers: result.rows };
  });
  app.post('/api/admin/referrers/:id/verification', async (request) => {
    requireReferrals();
    const role = await requirePermission(request, 'referrers:decide');
    const { id } = identifier.parse(request.params);
    const input = referrerDecisionSchema.parse(request.body);
    // Separation of duties: an administrator never decides their own
    // referrer profile — self-verification would manufacture the verified
    // identity and company association referrals rely on.
    if (id === request.ownerId!)
      throw new HttpError(403, 'You cannot decide your own referrer verification');
    if (!(await consumeRateLimit(request, `admin-referrers-decide:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many verification decisions');
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const found = await client.query<{
        companyDomain: string;
        workEmailDomain: string | null;
        verificationStatus: ReferrerVerificationStatus;
      }>(
        `SELECT company_domain AS "companyDomain",
                work_email_domain AS "workEmailDomain",
                verification_status AS "verificationStatus"
         FROM referrer_profiles WHERE owner_id = $1 FOR UPDATE`,
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Referrer profile not found');
      if (!referrerVerificationTransition(current.verificationStatus, input.decision))
        throw new HttpError(409, 'This referrer cannot move to that verification state');
      const associationVerified =
        input.decision === 'verified' &&
        companyAssociationVerified({
          workEmailDomain: current.workEmailDomain ?? '',
          companyDomain: current.companyDomain,
          domainConfirmed: true,
        });
      await client.query(
        `UPDATE referrer_profiles
         SET verification_status = $2, association_verified = $3,
             available = CASE WHEN $2 = 'verified' THEN available ELSE false END,
             updated_at = now()
         WHERE owner_id = $1`,
        [id, input.decision, associationVerified],
      );
      await insertAuditEntry(
        client,
        buildAuditEntry({
          actorId: request.ownerId!,
          actorRole: role,
          action: 'referral.verification.decision',
          targetType: 'referrer_profile',
          targetId: id,
          metadata: {
            from: current.verificationStatus,
            to: input.decision,
            associationVerified,
          },
          requestId: request.id,
        }),
      );
      await client.query('COMMIT');
      committed = true;
      return { ownerId: id, verificationStatus: input.decision, associationVerified };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  return app;
}

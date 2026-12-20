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
  jobFeedbackReasonSchema,
  skillGapSummary,
  resumeFieldCorrectionsSchema,
  resumeImportFieldsSchema,
  type Salary,
  type SourceId,
} from '@careerscope/shared';
import { registerOpenApi } from './openapi.js';
import { defaultErrorMessage, errorEnvelope } from './errors.js';
import { applicationsCsv } from './application-export.js';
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
  accountSecondFactor,
  beginTotpEnrolment,
  buildAuditEntry,
  can,
  isAccountRole,
  isPrivacyRequestOverdue,
  isPrivilegedRole,
  moderationReasons,
  moderationStatuses,
  moderationSubjectTypes,
  moderationQualitySummary,
  moderationTransition,
  permissionsFor,
  privacyTransition,
  privacyRequestDueAt,
  privacyRequestStatuses,
  privacyRequestTypes,
  savedSearchSchedules,
  type AccountRole,
  type AuditEntry,
  type ModerationReason,
  type ModerationStatus,
  type ModerationSubjectType,
  type Permission,
  type PrivacyRequestStatus,
  type PrivacyRequestType,
  claimAdminCode,
  confirmTotpEnrolment,
  legalStatus,
  recordLegalAcceptance,
  recoveryStatus,
  recoveryTarget,
  removeRecoveryEmail,
  setRecoveryEmail,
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
  jobInterviewQuestions,
  compareStoredOffers,
  negotiationGuidance,
  offerCreateSchema,
  offerPatchSchema,
  offerWithBreakdown,
  type StoredOffer,
  InAppNotificationRepository,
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
  renderResumePdf,
  renderResumeText,
  resumeDocumentSchema,
  resumeTemplateIdSchema,
  canIntroduce,
  canPublishPosting,
  canSignalAvailability,
  employerCan,
  postingActions,
  postingTransition,
  referralRequestAllowed,
  referralTransition,
  type EmployerTeamRole,
  type EmployerVerificationStatus,
  type PostingStatus,
  type ReferralRequestStatus,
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
const moderationReportSchema = z
  .object({
    subjectType: z.enum(moderationSubjectTypes),
    subjectId: z.string().trim().min(1).max(256),
    reason: z.enum(moderationReasons),
    details: z.string().trim().max(2000).optional(),
  })
  .strict();
const moderationAppealSchema = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();
// 'appeal' is the reporter's action, never a moderator decision, so it is absent here.
const moderationDecisionSchema = z
  .object({
    action: z.enum(['start_review', 'action', 'dismiss', 'reopen']),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();
const listLimitSchema = z.coerce.number().int().min(1).max(100).default(50);
const moderationListQuerySchema = z
  .object({ status: z.enum(moderationStatuses).optional(), limit: listLimitSchema })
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
    details: z.string().trim().max(2000).optional(),
  })
  .strict();
const privacyListQuerySchema = z
  .object({ status: z.enum(privacyRequestStatuses).optional(), limit: listLimitSchema })
  .strict();
/** Saved-search bodies (Stage 12). Schedule enum comes from core. */
const savedSearchCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    query: z.string().trim().min(1).max(200),
    schedule: z.enum(savedSearchSchedules).default('daily'),
    alertEnabled: z.boolean().default(true),
  })
  .strict();
const savedSearchPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    query: z.string().trim().min(1).max(200).optional(),
    schedule: z.enum(savedSearchSchedules).optional(),
    alertEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
/** Administrator DSAR decision. Erasure needs an explicit confirmation flag; rectification
 * carries only the bounded candidate fields an administrator may correct. */
const privacyDecisionSchema = z
  .object({
    action: z.enum(['start', 'complete', 'reject']),
    note: z.string().trim().max(2000).optional(),
    confirmErasure: z.boolean().optional(),
    profilePatch: z
      .object({
        fullName: z.string().trim().min(1).max(120).optional(),
        phone: z.string().trim().max(40).optional(),
        location: z.string().trim().min(1).max(120).optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0)
      .optional(),
  })
  .strict();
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
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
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
const resumeBuilderSaveSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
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
  // Routes that stay open to a signed-in account that owes a terms acceptance: the acceptance itself and sign-out.
  const legalExemptPaths = new Set([
    '/api/account/legal/accept',
    '/api/logout',
    '/api/session/logout',
    '/api/session/refresh',
  ]);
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
        'password',
        'token',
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
    // An account must accept changed terms or privacy versions before it can change anything (2.11).
    // Reads stay available so the client can show the acceptance step. Sign-out and the acceptance
    // route itself are never blocked.
    if (
      registrationPolicy &&
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      !legalExemptPaths.has(path ?? '') &&
      (await legalStatus(database, request.ownerId!, registrationPolicy)).required
    ) {
      throw new HttpError(403, 'Accept the updated terms to continue');
    }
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
      aiEnabled: false,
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
      const limits = await Promise.all([
        rateLimit(`otp:request:email-cooldown:${emailHash}`, 1, 60),
        rateLimit(`otp:request:email-hour:${emailHash}`, 5, 3600),
        rateLimit(`otp:request:email-day:${emailHash}`, 10, 86400),
        rateLimit(otpSendThrottleKey(emailHash), otpSendThrottleBudget, 86400, true),
      ]);
      emailAllowed = limits.every(Boolean);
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
      const limits = await Promise.all([
        rateLimit(`otp:verify:ip:${ipHash}`, 30, 600),
        // Per-attempt budget is scoped to address AND client so one caller
        // cannot exhaust a victim's budget; the higher per-address backstop
        // keeps guessing across many IPs bounded.
        rateLimit(`otp:verify:email-ip:${emailHash}:${ipHash}`, 5, 600),
        rateLimit(`otp:verify:email:${emailHash}`, 30, 600),
        rateLimit(otpFailureKey(emailHash, ipHash), otpFailureBudget, 86400, true),
      ]);
      allowed = limits.every(Boolean);
    } catch {
      request.log.error({ requestId: request.id }, 'OTP abuse protection unavailable');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    if (!allowed) throw new HttpError(429, 'Too many attempts. Request a new code later.');

    if (intent === 'sign-in') {
      // A privileged account (moderator, admin or super admin) also needs a current authenticator
      // code (V12-4.1-012). A missing or wrong code gets the same response as a wrong email code,
      // so a caller cannot tell which accounts are privileged.
      const factor = await accountSecondFactor(database, email).catch(() => {
        throw new HttpError(503, 'Sign-in is temporarily unavailable');
      });
      if (factor && isPrivilegedRole(factor.role)) {
        const accepted =
          totpCode !== undefined &&
          (await claimAdminCode(database, email, totpCode, options.emailOtp.secret).catch(
            () => false,
          ));
        if (!accepted) {
          await consumeRateLimit(
            request,
            otpFailureKey(emailHash, ipHash),
            otpFailureBudget,
            86400,
          );
          await consumeRateLimit(
            request,
            otpSendThrottleKey(emailHash),
            otpSendThrottleBudget,
            86400,
          );
          throw new HttpError(401, 'Invalid or expired verification code');
        }
      }
    }

    let challengeId: string | null;
    try {
      challengeId = await emailOtpChallenges.activeId(email, options.emailOtp.secret);
    } catch {
      request.log.error({ requestId: request.id }, 'OTP challenge store unavailable');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    let verification;
    try {
      if (!challengeId) {
        verification = 'invalid';
      } else if (intent === 'sign-up') {
        let finalized: Awaited<ReturnType<Auth['createOtpAccountInTransaction']>> | undefined;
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
            finalized = await auth.createOtpAccountInTransaction(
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
              deviceName(
                typeof request.headers['user-agent'] === 'string'
                  ? request.headers['user-agent']
                  : undefined,
              ),
            );
          },
        });
        if (verification === 'accepted') {
          if (!finalized) throw new HttpError(503, 'Sign-in is temporarily unavailable');
          // Sign-in paths that call createSession sweep inside Auth; this OTP sign-up
          // path commits in its own transaction first, so it sweeps here.
          await auth.sweepExpiredSessions();
          setSessionCookies(reply, finalized, new URL(origin).protocol === 'https:');
          return { authenticated: true };
        }
      } else {
        verification = await emailOtpChallenges.consume({
          id: challengeId,
          email,
          code,
          secret: options.emailOtp.secret,
          expectedIntent: 'sign-in',
        });
      }
    } catch {
      request.log.error({ requestId: request.id }, 'OTP challenge verification unavailable');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    if (verification !== 'accepted') {
      // Every non-accepted outcome counts, including "no active code", so a known address and an
      // unknown one reach the same limit after the same number of attempts.
      await consumeRateLimit(request, otpFailureKey(emailHash, ipHash), otpFailureBudget, 86400);
      await consumeRateLimit(request, otpSendThrottleKey(emailHash), otpSendThrottleBudget, 86400);
      throw new HttpError(401, 'Invalid or expired verification code');
    }

    const label = deviceName(
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined,
    );
    // Checked before the session exists, so this sign-in does not count as a known device.
    // Best effort: a failed check sends no alert, but the failure is logged rather than silently dropped.
    const newDevice = await auth.isNewDevice(email, label).catch((error: unknown) => {
      request.log.warn(
        { requestId: request.id, ...describeError(error) },
        'New-device check unavailable',
      );
      return false;
    });
    let credentials;
    try {
      credentials = await auth.loginWithVerifiedEmail(
        email,
        {
          accessToken: request.cookies[sessionCookie],
          refreshToken: request.cookies[refreshCookie],
        },
        label,
      );
    } catch {
      request.log.error({ requestId: request.id }, 'OTP session establishment failed');
      throw new HttpError(503, 'Sign-in is temporarily unavailable');
    }
    if (!credentials) throw new HttpError(401, 'Invalid or expired verification code');
    if (newDevice) sendNewDeviceAlert(request.log, email, label);
    setSessionCookies(reply, credentials, new URL(origin).protocol === 'https:');
    return { authenticated: true };
  });
  // Authenticator setup for admin sign-in (V12-4.1-012). Setup starts with a secret shown once; the account
  // is not protected until a code from that secret is confirmed.
  const totpCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
  app.post('/api/account/totp/setup', async (request) => {
    if (!options.emailOtp) throw new HttpError(404, 'Authenticator setup is unavailable');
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
    // An address that is already a sign-in address is never sent a code, so a code cannot reach
    // another account's mailbox through this route.
    const taken = (await database.pool.query('SELECT 1 FROM users WHERE email = $1', [email]))
      .rowCount;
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
        });
    } catch {
      request.log.error({ requestId: request.id }, 'Recovery challenge verification unavailable');
      throw new HttpError(503, 'Recovery is temporarily unavailable');
    }
    if (verification !== 'accepted')
      throw new HttpError(401, 'Invalid or expired verification code');
    let stored: boolean;
    try {
      stored = await setRecoveryEmail(database, request.ownerId!, email);
    } catch {
      request.log.error({ requestId: request.id }, 'Recovery address could not be stored');
      throw new HttpError(503, 'Recovery is temporarily unavailable');
    }
    if (!stored) throw new HttpError(409, 'This address cannot be used for recovery');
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
    await removeRecoveryEmail(database, request.ownerId!);
    if (primary)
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
      allowed = (
        await Promise.all([
          rateLimit(`recovery:request:ip:${ipHash}`, 10, 3600),
          rateLimit(`recovery:request:email:${primaryHash}`, 5, 3600),
        ])
      ).every(Boolean);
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
    const input = recoveryCodeSchema.parse(request.body);
    const primary = input.email.toLowerCase();
    const ipHash = createHash('sha256').update(request.ip).digest('hex');
    const primaryHash = hashOtpEmail(primary, options.emailOtp.secret);
    let allowed: boolean;
    try {
      allowed = (
        await Promise.all([
          rateLimit(`recovery:verify:ip:${ipHash}`, 30, 600),
          rateLimit(`recovery:verify:email:${primaryHash}`, 10, 600),
        ])
      ).every(Boolean);
    } catch {
      request.log.error({ requestId: request.id }, 'Recovery abuse protection unavailable');
      throw new HttpError(503, 'Recovery is temporarily unavailable');
    }
    if (!allowed) throw new HttpError(429, 'Too many attempts. Request a new code later.');
    const target = await recoveryTarget(database, primary);
    let verification: string = 'invalid';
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
          });
      } catch {
        request.log.error({ requestId: request.id }, 'Recovery challenge verification unavailable');
        throw new HttpError(503, 'Recovery is temporarily unavailable');
      }
    }
    if (!target || verification !== 'accepted')
      throw new HttpError(401, 'Invalid or expired verification code');
    const label = deviceName(
      typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined,
    );
    let credentials;
    try {
      credentials = await auth.loginWithVerifiedEmail(
        primary,
        {
          accessToken: request.cookies[sessionCookie],
          refreshToken: request.cookies[refreshCookie],
        },
        label,
      );
    } catch {
      request.log.error({ requestId: request.id }, 'Recovery session establishment failed');
      throw new HttpError(503, 'Recovery is temporarily unavailable');
    }
    if (!credentials) throw new HttpError(401, 'Invalid or expired verification code');
    sendAccountNotice(
      request.log,
      primary,
      'Your CareerScope account was recovered',
      `Your CareerScope account was signed in with your recovery address from ${label ?? 'a device'} at ${new Date().toISOString()}. If this was not you, sign out of your other sessions and secure your email account.`,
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
      allowed = (
        await Promise.all([
          rateLimit(`email-change:request:owner:${request.ownerId!}`, 3, 3600),
          rateLimit(`email-change:request:ip:${ipHash}`, 10, 3600),
          rateLimit(`email-change:request:target:${targetHash}`, 5, 3600),
        ])
      ).every(Boolean);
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
      allowed = (
        await Promise.all([
          rateLimit(`email-change:verify:owner:${request.ownerId!}`, 10, 600),
          rateLimit(`email-change:verify:ip:${ipHash}`, 30, 600),
        ])
      ).every(Boolean);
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
    // The UPDATE is scoped to the caller's own sessions, so an unknown id and another user's id are
    // indistinguishable: both are 404 and neither reveals whether the id exists for someone else.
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
      if ((previous?.accepted ?? false) !== optIn) {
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
      return { id, status: result?.status ?? upload.status, result, corrections };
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
      await uploads.deleteSettled(request.ownerId!, id, async (record) => {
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
  app.post('/api/preparation/system-design/review', async (request) => {
    const input = z
      .object({ exerciseId: z.string().trim().min(1).max(60), answer: z.string().max(20000) })
      .strict()
      .parse(request.body);
    if (!(await consumeRateLimit(request, `system-design-review:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    const exercise = getSystemDesignExercise(input.exerciseId);
    if (!exercise) throw new HttpError(404, 'Exercise not found');
    return reviewSystemDesignAnswer(exercise, input.answer);
  });
  // Technical (11.07) and behavioral (11.08) preparation: deterministic
  // catalogue + rules-based STAR/rubric coverage review. No model call, no
  // score, nothing stored.
  app.get('/api/preparation/technical', async (request) => {
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `technical-prep:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    return { exercises: TECHNICAL_EXERCISES };
  });
  app.post('/api/preparation/technical/review', async (request) => {
    const input = z
      .object({ exerciseId: z.string().trim().min(1).max(60), answer: z.string().max(20000) })
      .strict()
      .parse(request.body);
    if (!(await consumeRateLimit(request, `technical-prep-review:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    const exercise = getTechnicalExercise(input.exerciseId);
    if (!exercise) throw new HttpError(404, 'Exercise not found');
    return reviewTechnicalAnswer(exercise, input.answer);
  });
  app.get('/api/preparation/behavioral', async (request) => {
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `behavioral-prep:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    return { questions: BEHAVIORAL_QUESTIONS };
  });
  app.post('/api/preparation/behavioral/review', async (request) => {
    const input = z
      .object({ questionId: z.string().trim().min(1).max(60), answer: z.string().max(20000) })
      .strict()
      .parse(request.body);
    if (!(await consumeRateLimit(request, `behavioral-prep-review:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many preparation requests');
    const question = getBehavioralQuestion(input.questionId);
    if (!question) throw new HttpError(404, 'Question not found');
    return reviewBehavioralAnswer(question, input.answer);
  });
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
  app.post('/api/resume-builder/render', async (request) => {
    await resumeBuilderBudget(request);
    const { document, templateId } = resumeBuilderRenderSchema.parse(request.body);
    return {
      templateId,
      templates: RESUME_TEMPLATES,
      html: renderResumeHtml(document, templateId),
      text: renderResumeText(document),
    };
  });
  app.post('/api/resume-builder/analyze', async (request) => {
    await resumeBuilderBudget(request);
    const { document, jobText } = resumeBuilderAnalyzeSchema.parse(request.body);
    return {
      ats: analyzeResumeAts(document),
      keywords: jobText ? compareResumeKeywords(document, jobText) : null,
    };
  });
  app.post('/api/resume-builder/variant', async (request) => {
    await resumeBuilderBudget(request);
    const { document, jobText, templateId } = resumeBuilderVariantSchema.parse(request.body);
    const variant = buildJobResumeVariant(document, jobText);
    return {
      ...variant,
      templateId,
      html: renderResumeHtml(variant.document, templateId),
      text: renderResumeText(variant.document),
    };
  });
  app.post('/api/resume-builder/cover-letter', async (request) => {
    await resumeBuilderBudget(request);
    const { document, role, organization, jobText } = resumeBuilderCoverLetterSchema.parse(
      request.body,
    );
    return buildCoverLetter(document, { role, organization, jobText });
  });
  // Direct role-variant PDF export (10.11): builds the same facts-only
  // job variant as /variant (existing facts reordered, nothing invented)
  // and renders that document with the deterministic PDF exporter, so the
  // candidate need not apply the variant to the editor first.
  app.post('/api/resume-builder/variant/export.pdf', async (request, reply) => {
    await resumeBuilderBudget(request);
    const { document, jobText, templateId } = resumeBuilderVariantSchema.parse(request.body);
    const variant = buildJobResumeVariant(document, jobText);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="resume-job-version.pdf"')
      .send(Buffer.from(renderResumePdf(variant.document, templateId)));
  });
  app.post('/api/resume-builder/export.pdf', async (request, reply) => {
    await resumeBuilderBudget(request);
    const { document, templateId } = resumeBuilderRenderSchema.parse(request.body);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="resume.pdf"')
      .send(Buffer.from(renderResumePdf(document, templateId)));
  });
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
  app.post('/api/resume-builder/documents', async (request, reply) => {
    await resumeBuilderBudget(request);
    const input = resumeBuilderSaveSchema.parse(request.body);
    const groupId = input.groupId ?? randomUUID();
    const title =
      input.title ??
      (input.document.headline
        ? `${input.document.fullName} — ${input.document.headline}`.slice(0, 160)
        : input.document.fullName);
    const client = await database.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `resume-builder:${request.ownerId!}:${groupId}`,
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
  });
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
    }>(
      `SELECT status,
              data->'salary' AS salary,
              data->'match'->'missingSkills' AS "missingSkills"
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
    const postings = result.rows.map((row) => ({
      salary:
        row.salary && typeof row.salary === 'object'
          ? ({ ...emptySalary, ...(row.salary as Record<string, unknown>) } as Salary)
          : emptySalary,
      missingSkills: Array.isArray(row.missingSkills)
        ? row.missingSkills.filter((skill): skill is string => typeof skill === 'string')
        : [],
    }));
    return {
      insights: careerInsights({
        applications: result.rows.map((row) => ({ status: row.status })),
        postings,
      }),
      skillGaps: skillGapSummary(postings),
      sampledLeads: result.rows.length,
    };
  });
  app.put('/api/profile', async (request) => {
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
  app.put('/api/leads/:id', async (request) => {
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
  app.post('/api/leads/:id/interviews', async (request) => {
    const { id } = identifier.parse(request.params);
    if (!(await consumeRateLimit(request, `interviews:${request.ownerId!}`, 30, 60)))
      throw new HttpError(429, 'Too many interview updates');
    const round = await interviews.create(request.ownerId!, id, request.body);
    if (!round) throw new HttpError(404, 'Application not found');
    return round;
  });
  app.put('/api/interviews/:id', async (request) => {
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
    const rounds = await interviews.listAll(request.ownerId!);
    return reply
      .header('content-type', 'text/calendar; charset=utf-8')
      .header('content-disposition', 'attachment; filename="careerscope-interviews.ics"')
      .send(buildInterviewCalendar(rounds, new Date()));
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
    }>(
      `SELECT id, request, status, created_at AS "createdAt", source_outcomes AS "sourceOutcomes"
      FROM search_runs WHERE owner_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [request.ownerId],
    );
    return {
      items: result.rows.map(({ sourceOutcomes, ...run }) => {
        const parsed = sourceOutcomesSchema.safeParse(sourceOutcomes);
        return { ...run, sourceOutcomes: parsed.success ? parsed.data : null };
      }),
    };
  });
  app.put('/api/search-jobs/:id/feedback', async (request, reply) => {
    if (!(await consumeRateLimit(request, `job-feedback:${request.ownerId!}`, 20, 3600)))
      throw new HttpError(429, 'Too many feedback updates');
    const { id } = identifier.parse(request.params);
    const { reason } = jobFeedbackSchema.parse(request.body);
    const result = await database.pool.query<{ id: string; reason: string; updatedAt: Date }>(
      `INSERT INTO job_feedback (id, owner_id, job_id, reason)
       SELECT $1, owner_id, id, $3 FROM search_jobs WHERE owner_id = $2 AND id = $4
       ON CONFLICT (owner_id, job_id) DO UPDATE
       SET reason = EXCLUDED.reason, updated_at = now()
       RETURNING id, reason, updated_at AS "updatedAt"`,
      [randomUUID(), request.ownerId, reason, id],
    );
    if (!result.rowCount) throw new HttpError(404, 'Job not found');
    return reply.code(200).send({ reason: result.rows[0]!.reason });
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
       ORDER BY (data->'match'->>'score')::double precision DESC NULLS LAST, id LIMIT 100`,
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
    if (!(await database.getSearch(ownerId, id))) throw new HttpError(404, 'Search not found');
    // A cursor that predates the retained window means the client missed events,
    // which is recoverable by resynchronising rather than a client error.
    let resynchronise = false;
    if (cursor !== '0') {
      const known = await database.pool.query<{ retained: string | null }>(
        `SELECT
           (SELECT min(sequence)::text FROM run_events WHERE owner_id = $1 AND run_id = $2)
             AS retained,
           EXISTS (
             SELECT 1 FROM run_events
             WHERE owner_id = $1 AND run_id = $2 AND sequence = $3::bigint
           ) AS present`,
        [ownerId, id, cursor],
      );
      const row = known.rows[0] as unknown as { retained: string | null; present: boolean };
      if (!row?.present) {
        // No retained events at all also means the cursor expired: refusing it
        // would strand a client whose history was pruned entirely.
        if (!row?.retained || BigInt(cursor) < BigInt(row.retained)) {
          resynchronise = true;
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
          if (resynchronise) yield 'event: reset\ndata: {"reason":"cursor-expired"}\n\n';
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
       ORDER BY (j.data->'match'->>'score')::double precision DESC NULLS LAST, j.id LIMIT 100`,
      [request.ownerId, id],
    );
    const events = await database.pool.query<{
      cursor: string;
      type: string;
      createdAt: Date;
      detail: unknown;
    }>(
      `SELECT sequence::text AS cursor, type, created_at AS "createdAt", detail
      FROM run_events WHERE owner_id = $1 AND run_id = $2 ORDER BY sequence LIMIT 100`,
      [request.ownerId, id],
    );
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
      events: events.rows.map(({ detail, ...event }) => ({
        ...event,
        sourceProgress: parseSourceProgressDetail(detail),
      })),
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
    // Cap and insert in one statement so concurrent creates cannot pass 20.
    const created = await database.pool.query(
      `INSERT INTO saved_searches (id, owner_id, name, query, schedule, alert_enabled)
       SELECT $1, $2, $3, $4, $5, $6
       WHERE (SELECT count(*) FROM saved_searches WHERE owner_id = $2) < 20
       ON CONFLICT (owner_id, lower(name)) DO NOTHING
       RETURNING ${savedSearchColumns}`,
      [randomUUID(), request.ownerId, input.name, input.query, input.schedule, input.alertEnabled],
    );
    if (!created.rows[0])
      throw new HttpError(409, 'Saved search limit reached or that name is already used');
    return reply.code(201).send(created.rows[0]);
  });
  app.patch('/api/saved-searches/:id', async (request) => {
    if (!(await consumeRateLimit(request, `saved-search-update:${request.ownerId!}`, 60, 3600)))
      throw new HttpError(429, 'Too many updates. Try again later.');
    const { id } = identifier.parse(request.params);
    const input = savedSearchPatchSchema.parse(request.body);
    const updated = await database.pool.query(
      `UPDATE saved_searches
       SET name = COALESCE($3, name), query = COALESCE($4, query),
           schedule = COALESCE($5, schedule),
           alert_enabled = COALESCE($6, alert_enabled), updated_at = now()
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
    if (!updated.rows[0]) throw new HttpError(404, 'Saved search not found');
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
  // cross-currency comparison is refused instead of inventing a rate.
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
    const created = await database.pool.query<StoredOffer>(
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
    return reply.code(201).send(offerWithBreakdown(created.rows[0]));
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
    const query = z
      .object({ a: z.string().uuid(), b: z.string().uuid() })
      .strict()
      .parse(request.query);
    const [a, b] = await Promise.all([
      readOffer(request.ownerId!, query.a),
      readOffer(request.ownerId!, query.b),
    ]);
    if (!a || !b) throw new HttpError(404, 'Offer not found');
    try {
      return {
        a: offerWithBreakdown(a),
        b: offerWithBreakdown(b),
        comparison: compareStoredOffers(a, b),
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

  // Stage 16: RBAC, moderation, audit log and privacy (DSAR) requests. Authorisation is
  // permission-based and the role is re-read from the database on every request, so a role
  // change or revocation takes effect immediately and no client-supplied role is trusted.
  // An unknown stored role fails closed. Registration and recruiter restrictions are
  // untouched: there is still no recruiter role, and these routes need a live session.
  const requirePermission = async (
    request: FastifyRequest,
    permission: Permission,
  ): Promise<AccountRole> => {
    const result = await database.pool.query<{ role: string }>(
      'SELECT role FROM users WHERE id = $1',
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
    // Oldest first: this is a work queue, not a feed.
    const result = await database.pool.query(
      `SELECT ${moderationCaseColumns} FROM moderation_cases
       WHERE ($1::text IS NULL OR status = $1)
       ORDER BY created_at ASC, id ASC LIMIT $2`,
      [query.status ?? null, query.limit],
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
      const found = await client.query<{
        status: ModerationStatus;
        subjectType: string;
        subjectId: string;
      }>(
        `SELECT status, subject_type AS "subjectType", subject_id AS "subjectId"
         FROM moderation_cases WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new HttpError(404, 'Moderation case not found');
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
      // on reopen — removes the hide and restores visibility. Same
      // transaction as the decision and its audit entry.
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
        await client.query(
          'DELETE FROM moderated_subjects WHERE subject_type = $1 AND subject_id = $2',
          [current.subjectType, current.subjectId],
        );
        subjectHidden = false;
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
    // response. The NOT EXISTS guard makes the check and the insert one atomic statement.
    const created = await database.pool.query<{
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
    if (!created.rows[0]) throw new HttpError(409, 'You already have an open request of this kind');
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
       WHERE ($1::text IS NULL OR email ILIKE '%' || $1 || '%' OR id::text = $1)
       ORDER BY created_at DESC, id DESC LIMIT $2`,
      [query.q || null, query.limit],
    );
    return { items: result.rows };
  });
  app.get('/api/admin/analytics', async (request) => {
    await requirePermission(request, 'analytics:read');
    z.object({}).strict().parse(request.query);
    if (!(await consumeRateLimit(request, `admin-analytics-read:${request.ownerId!}`, 60, 60)))
      throw new HttpError(429, 'Too many requests');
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
  app.get('/api/admin/me', async (request) => {
    const result = await database.pool.query<{ role: string }>(
      'SELECT role FROM users WHERE id = $1',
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
    const result = await database.pool.query(
      `SELECT ${moderationCaseColumns} FROM moderation_cases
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
      await insertAuditEntry(client, {
        actorId: request.ownerId!,
        actorRole,
        action: 'roles.assign',
        targetType: 'user',
        targetId: id,
        metadata: { from: target.rows[0].role, to: input.role },
        requestId: request.id,
      });
      await client.query('COMMIT');
      committed = true;
      return { id, role: input.role };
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
  // accounts (auth.ts). Credential reset clears the password and authenticator
  // and demotes a privileged account to candidate (the TOTP check constraint
  // requires it); the person signs back in with an email code and re-enrols.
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
      await insertAuditEntry(client, {
        actorId: request.ownerId!,
        actorRole,
        action: 'users.suspend',
        targetType: 'user',
        targetId: id,
        metadata: { from: target.rows[0].suspended, to: input.suspended, sessionsRevoked },
        requestId: request.id,
      });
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
      const target = await client.query<{ role: string }>(
        'SELECT role FROM users WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!target.rows[0]) throw new HttpError(404, 'User not found');
      requireManageableTarget(actorRole, target.rows[0].role);
      await client.query(
        `UPDATE users
         SET password_hash = NULL, totp_secret_enc = NULL, totp_enabled_at = NULL,
             totp_last_counter = NULL, role = 'candidate'
         WHERE id = $1`,
        [id],
      );
      const revoked = await client.query(
        `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now())
         WHERE owner_id = $1 AND revoked_at IS NULL`,
        [id],
      );
      await insertAuditEntry(client, {
        actorId: request.ownerId!,
        actorRole,
        action: 'users.reset_credentials',
        targetType: 'user',
        targetId: id,
        metadata: {
          fromRole: target.rows[0].role,
          toRole: 'candidate',
          sessionsRevoked: revoked.rowCount ?? 0,
        },
        requestId: request.id,
      });
      await client.query('COMMIT');
      committed = true;
      return { id, role: 'candidate', sessionsRevoked: revoked.rowCount ?? 0 };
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
    ] = await Promise.all([
      database.pool.query(
        `SELECT id, email, role, email_verified_at AS "emailVerifiedAt",
                  created_at AS "createdAt" FROM users WHERE id = $1`,
        [ownerId],
      ),
      database.pool.query(
        'SELECT data, revision, updated_at AS "updatedAt" FROM candidate_profiles WHERE owner_id = $1',
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, status, notes, tags, data, created_at AS "createdAt",
                  updated_at AS "updatedAt"
           FROM saved_leads WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 500`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, status, request, created_at AS "createdAt"
           FROM search_runs WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 200`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT id, content_type AS "contentType", bytes, target_role AS "targetRole",
                  version_number AS "versionNumber", status, created_at AS "createdAt"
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
      database.pool.query('SELECT * FROM notification_preferences WHERE owner_id = $1', [ownerId]),
      database.pool.query(
        `SELECT ${privacyRequestColumns} FROM privacy_requests
           WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [ownerId],
      ),
      database.pool.query(
        `SELECT ${moderationCaseColumns} FROM moderation_cases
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
    ]);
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
      note: 'Resume file contents, profile photo bytes, passwords, authenticator secrets and session tokens are never included.',
    };
    return reply
      .header('content-type', 'application/json; charset=utf-8')
      .header('content-disposition', 'attachment; filename="careerscope-export.json"')
      .send(JSON.stringify(bundle, null, 2));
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
      if (target.rows[0] && target.rows[0].role !== 'candidate' && actorRole !== 'super_admin')
        throw new HttpError(403, 'Only a super admin can erase a privileged account');
      // Stored resume objects go first; if storage cannot remove them the
      // account stays intact and the request stays open for a retry.
      const stored = await database.pool.query<{
        id: string;
        bucket: string;
        sha256: string;
        bytes: number;
        contentType: string;
        objectVersion: string | null;
      }>(
        `SELECT id, bucket, sha256, bytes, content_type AS "contentType",
                object_version AS "objectVersion"
         FROM resume_uploads WHERE owner_id = $1 AND object_version IS NOT NULL`,
        [ownerId],
      );
      if (stored.rows.length > 0) {
        if (!options.resumeStorage)
          throw new HttpError(503, 'Resume storage unavailable; erasure cannot complete yet');
        for (const record of stored.rows) {
          if (record.bucket !== options.resumeStorage.bucket || !record.objectVersion)
            throw new HttpError(409, 'Resume storage changed; erasure cannot complete yet');
          await options.resumeStorage.delete(
            {
              ownerId,
              resumeId: record.id,
              sha256: record.sha256,
              bytes: record.bytes,
              contentType: record.contentType as 'application/pdf',
            },
            record.objectVersion,
            AbortSignal.timeout(15000),
          );
        }
      }
    }
    if (completing && existing.rows[0].type === 'rectification' && !input.profilePatch)
      throw new HttpError(409, 'Rectification needs the corrected profile fields');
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
        // Child rows without ON DELETE CASCADE are removed in dependency order;
        // cascading tables (photo, preferences, consents, builder documents,
        // notifications, referrals) follow the user row. Moderation and privacy
        // rows keep their history with the owner link nulled.
        const deletions: Array<[string, string]> = [
          ['interview_round_documents', 'owner_id'],
          ['interview_rounds', 'owner_id'],
          ['lead_history', 'owner_id'],
          ['employer_application_acknowledgements', 'owner_id'],
          ['job_feedback', 'owner_id'],
          ['saved_searches', 'owner_id'],
          ['offers', 'owner_id'],
          ['saved_leads', 'owner_id'],
          ['run_events', 'owner_id'],
          ['search_jobs', 'owner_id'],
          ['search_runs', 'owner_id'],
          ['resume_results', 'owner_id'],
          ['resume_uploads', 'owner_id'],
          ['job_sightings', 'owner_id'],
          ['candidate_profiles', 'owner_id'],
          ['account_acceptances', 'owner_id'],
          ['sessions', 'owner_id'],
        ];
        let removed = 0;
        for (const [table, column] of deletions) {
          const result = await client.query(`DELETE FROM ${table} WHERE ${column} = $1`, [
            targetId,
          ]);
          removed += result.rowCount ?? 0;
        }
        await client.query('DELETE FROM users WHERE id = $1', [targetId]);
        metadata.erasedRows = removed;
      }
      await insertAuditEntry(client, {
        actorId: request.ownerId!,
        actorRole,
        action: 'privacy.decide',
        targetType: 'privacy_request',
        targetId: id,
        metadata,
        requestId: request.id,
      });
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

  // Stage 13/14: recruiter portal and verified referrals, feature-flagged OFF by default.
  // While a flag is off every route below refuses with 403 before touching the database,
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
  const consentSchema = z.object({ discoverable: z.boolean() }).strict();
  const referralCreateSchema = z
    .object({
      referrerId: z.string().uuid(),
      message: z.string().trim().max(2000).optional(),
    })
    .strict();
  const referralDecisionSchema = z
    .object({ action: z.enum(['accept', 'decline', 'introduce', 'withdraw', 'revoke']) })
    .strict();
  const employerMembership = async (employerId: string, userId: string) => {
    const result = await database.pool.query<{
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
  app.post('/api/recruiter/employers', async (request, reply) => {
    requireRecruiterPortal();
    const input = employerCreateSchema.parse(request.body);
    if (!(await consumeRateLimit(request, `recruiter-employer:${request.ownerId!}`, 5, 86400)))
      throw new HttpError(429, 'Too many requests');
    const employerId = randomUUID();
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO employers (id, name, domain) VALUES ($1, $2, $3)', [
        employerId,
        input.name,
        input.domain.toLowerCase(),
      ]);
      await client.query(
        "INSERT INTO employer_members (employer_id, user_id, team_role) VALUES ($1, $2, 'owner')",
        [employerId, request.ownerId!],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return reply.code(201).send({ id: employerId, verificationStatus: 'unverified' });
  });
  app.post('/api/recruiter/employers/:id/postings', async (request, reply) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const input = postingCreateSchema.parse(request.body);
    const membership = await employerMembership(id, request.ownerId!);
    if (!membership || !employerCan(membership.teamRole, 'postings:write'))
      throw new HttpError(403, 'You do not have permission to do this');
    const created = await database.pool.query<{ id: string; status: string }>(
      `INSERT INTO employer_postings (id, employer_id, title, description)
       VALUES ($1, $2, $3, $4) RETURNING id, status`,
      [randomUUID(), id, input.title, input.description ?? ''],
    );
    return reply.code(201).send(created.rows[0]);
  });
  app.post('/api/recruiter/postings/:id/action', async (request) => {
    requireRecruiterPortal();
    const { id } = identifier.parse(request.params);
    const input = postingActionSchema.parse(request.body);
    const found = await database.pool.query<{
      employerId: string;
      status: PostingStatus;
      submittedBy: string | null;
    }>(
      'SELECT employer_id AS "employerId", status, submitted_by AS "submittedBy" FROM employer_postings WHERE id = $1',
      [id],
    );
    const posting = found.rows[0];
    if (!posting) throw new HttpError(404, 'Posting not found');
    const membership = await employerMembership(posting.employerId, request.ownerId!);
    if (!membership || !employerCan(membership.teamRole, 'postings:write'))
      throw new HttpError(403, 'You do not have permission to do this');
    const next = postingTransition(posting.status, input.action);
    if (!next) throw new HttpError(409, 'This posting cannot move to that state');
    if (
      input.action === 'approve' &&
      !canPublishPosting({
        verification: membership.verificationStatus,
        role: membership.teamRole,
        submittedBy: posting.submittedBy ?? '',
        approverId: request.ownerId!,
      })
    )
      throw new HttpError(403, 'Publishing needs a verified employer and a second approver');
    await database.pool.query(
      `UPDATE employer_postings SET status = $2,
         submitted_by = CASE WHEN $3 = 'submit' THEN $4 ELSE submitted_by END,
         approved_by = CASE WHEN $3 = 'approve' THEN $4 ELSE approved_by END,
         updated_at = now() WHERE id = $1`,
      [id, next, input.action, request.ownerId!],
    );
    return { id, status: next };
  });
  app.put('/api/account/recruiter-consent', async (request) => {
    requireRecruiterPortal();
    const input = consentSchema.parse(request.body);
    await database.pool.query(
      `INSERT INTO candidate_consents (owner_id, discoverable, withdrawn_at)
       VALUES ($1, $2, CASE WHEN $2 THEN NULL ELSE now() END)
       ON CONFLICT (owner_id) DO UPDATE
         SET discoverable = EXCLUDED.discoverable,
             withdrawn_at = EXCLUDED.withdrawn_at, updated_at = now()`,
      [request.ownerId!, input.discoverable],
    );
    return { discoverable: input.discoverable };
  });
  app.get('/api/recruiter/candidates', async (request) => {
    requireRecruiterPortal();
    // Consenting candidates only; no photo and no contact details are ever selected here.
    const result = await database.pool.query(
      `SELECT c.owner_id AS "candidateId" FROM candidate_consents c
       WHERE c.discoverable = true AND c.withdrawn_at IS NULL LIMIT 50`,
    );
    void request;
    return { items: result.rows };
  });
  app.post('/api/referrals/requests', async (request, reply) => {
    requireReferrals();
    const input = referralCreateSchema.parse(request.body);
    if (input.referrerId === request.ownerId!)
      throw new HttpError(400, 'You cannot request a referral from yourself');
    const profile = await database.pool.query<{
      verificationStatus: string;
      associationVerified: boolean;
      available: boolean;
      openRequests: string;
    }>(
      `SELECT p.verification_status AS "verificationStatus",
              p.association_verified AS "associationVerified", p.available,
              (SELECT count(*) FROM referral_requests r
               WHERE r.referrer_id = p.owner_id AND r.status IN ('pending', 'accepted'))::text AS "openRequests"
       FROM referrer_profiles p WHERE p.owner_id = $1`,
      [input.referrerId],
    );
    const referrer = profile.rows[0];
    const today = await database.pool.query<{ count: string }>(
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
    const created = await database.pool.query<{ id: string; status: string }>(
      `INSERT INTO referral_requests (id, candidate_id, referrer_id, message, candidate_consented)
       VALUES ($1, $2, $3, $4, true) RETURNING id, status`,
      [randomUUID(), request.ownerId!, input.referrerId, input.message ?? ''],
    );
    return reply.code(201).send(created.rows[0]);
  });
  app.post('/api/referrals/requests/:id/decision', async (request) => {
    requireReferrals();
    const { id } = identifier.parse(request.params);
    const input = referralDecisionSchema.parse(request.body);
    const found = await database.pool.query<{
      candidateId: string;
      referrerId: string;
      status: ReferralRequestStatus;
      candidateConsented: boolean;
      referrerConsented: boolean;
    }>(
      `SELECT candidate_id AS "candidateId", referrer_id AS "referrerId", status,
              candidate_consented AS "candidateConsented",
              referrer_consented AS "referrerConsented"
       FROM referral_requests WHERE id = $1`,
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
    if (
      input.action === 'introduce' &&
      !canIntroduce({
        status: row.status,
        candidateConsented: row.candidateConsented,
        referrerConsented: true,
        revoked: false,
      })
    )
      throw new HttpError(403, 'Introduction needs consent from both sides');
    if (target === 'revoked') {
      // Revocation erases shared details and consent flags, keeping an audit stub.
      await database.pool.query(
        `UPDATE referral_requests SET status = 'revoked', message = '',
           candidate_consented = false, referrer_consented = false,
           revoked_at = now(), updated_at = now() WHERE id = $1`,
        [id],
      );
    } else {
      await database.pool.query(
        `UPDATE referral_requests SET status = $2,
           referrer_consented = CASE WHEN $3 THEN true ELSE referrer_consented END,
           updated_at = now() WHERE id = $1`,
        [id, target, input.action === 'accept' || input.action === 'introduce'],
      );
    }
    return { id, status: target };
  });
  return app;
}

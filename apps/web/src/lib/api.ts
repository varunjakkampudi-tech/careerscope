/**
 * Browser client for the CareerScope API: attaches the CSRF token, refreshes an expired session once,
 * and turns failures into `ApiError` with fixed, user-safe messages. Used by every screen.
 */

/** Failed API call. `code` is set only for a 409 whose code this client recognises. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    // The stable machine code the API emits with a 409, so a caller can offer
    // the recovery action that fits the conflict. `undefined` whenever the
    // response did not carry a code this client knows about; callers must treat
    // that as the generic conflict.
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Retry keys belong to one selected file and its exact normalized request metadata. */
export function resumeUploadIntentHeaders(
  keys: Map<string, string>,
  targetRole: string,
  versionGroupId: string,
  createKey: () => string = () => crypto.randomUUID(),
): Record<string, string> {
  const role = targetRole.trim();
  const intent = JSON.stringify([role, versionGroupId]);
  let key = keys.get(intent);
  if (key === undefined) {
    key = createKey();
    keys.set(intent, key);
  }
  return {
    'idempotency-key': key,
    ...(role ? { 'x-resume-target-role': role } : {}),
    ...(versionGroupId ? { 'x-resume-version-group': versionGroupId } : {}),
  };
}

// The client's own allowlist of the conflict codes the API emits, each mapped to
// the message this client shows. It is a client-side table rather than the
// server's `error` string because server text is not a client contract and
// echoing it would put server-chosen content on screen. An unknown code (a
// newer server, a proxy, a hostile response) is not in the table, so it falls
// back to the generic conflict message and leaves `code` undefined. A Map, not
// an object literal, because the key arrives off the wire: `{}['__proto__']` is
// Object.prototype, not undefined.
const CONFLICT_MESSAGES = new Map<string, string>([
  [
    'PROFILE_REVISION_CONFLICT',
    'This record changed in another session. Your edits have not been saved.',
  ],
  [
    'LEAD_REVISION_CONFLICT',
    'This record changed in another session. Your edits have not been saved.',
  ],
  [
    'PROFILE_NOT_SAVED',
    'Save your profile before enabling this option. Your edits are still here.',
  ],
  [
    'CLAIM_LIMIT_REACHED',
    'Remove a verification claim before adding another. Your edits are still here.',
  ],
  ['MISSING_TARGET_ROLES', 'Add target roles to your profile before starting this search.'],
  ['IDEMPOTENCY_KEY_REUSED', 'This request already completed with different details. Try again.'],
  ['UPLOAD_CANCELLED', 'This upload was already cancelled.'],
  ['UPLOAD_NOT_CANCELLABLE', 'This upload can no longer be cancelled.'],
  ['UPLOAD_VERSION_CONFLICT', 'This upload changed. Refresh and try again.'],
  [
    'ACKNOWLEDGEMENT_REQUIRES_APPLICATION',
    'Record the application before recording an employer acknowledgement.',
  ],
  ['SEARCH_STILL_ACTIVE', 'Cancel the search before deleting it.'],
]);

// The only conflicts whose correct recovery is to throw local edits away and
// reload. Every other known code is a conflict the edits survive.
const REVISION_CONFLICT_CODES = ['PROFILE_REVISION_CONFLICT', 'LEAD_REVISION_CONFLICT'];

/**
 * Whether a failed mutation should offer "discard edits and reload".
 *
 * True for a revision conflict, and for a 409 whose code this client does not
 * recognise (an older or newer server, or a malformed body); that is the safe
 * fallback, because a stale record is the only conflict a reload can repair. False for every other known code, so
 * unsaved profile or lead edits are not offered for destruction over a
 * conflict that has nothing to do with staleness.
 */
export function offersDiscardAndReload(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  return error.code === undefined || REVISION_CONFLICT_CODES.includes(error.code);
}

/**
 * True for a 404 from the API. `DELETE /account/sessions/:id` answers 404 when the session is not
 * one of the caller's, for example because it was already signed out elsewhere, so the caller can
 * treat the goal (that device is signed out) as met and refresh its list.
 */
export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * Reads the machine code off a 409 body without ever letting a malformed body
 * become a success or a thrown parse error: anything that is not an object
 * carrying a known string `code` yields `undefined`.
 */
async function readConflict(
  response: Response,
): Promise<{ code: string; message: string } | undefined> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined;
    const code = (body as { code?: unknown }).code;
    if (typeof code !== 'string') return undefined;
    const message = CONFLICT_MESSAGES.get(code);
    return message === undefined ? undefined : { code, message };
  } catch {
    return undefined;
  }
}

// The single place a 401 is announced, instead of each route deciding whether to
// react. AuthenticatedShell is the one listener, so an expired session is
// handled the same way on every screen.
export const SESSION_EXPIRED_EVENT = 'careerscope:session-expired';
// CSRF token from the last `/session` or refresh response; sent on every non-GET request, cleared on login, logout and expiry.
let csrfToken: string | undefined;
// Shared promise so concurrent 401s trigger one refresh, not one each.
let refreshInFlight: Promise<'refreshed' | 'expired' | 'unavailable'> | undefined;

async function refreshSession(): Promise<'refreshed' | 'expired' | 'unavailable'> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const response = await fetch('/api/session/refresh', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 401) {
        csrfToken = undefined;
        await response.body?.cancel();
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        return 'expired';
      }
      if (!response.ok) {
        await response.body?.cancel();
        return 'unavailable';
      }
      const body: unknown = await response.json();
      if (
        typeof body !== 'object' ||
        body === null ||
        !('authenticated' in body) ||
        body.authenticated !== true ||
        !('csrf' in body) ||
        typeof body.csrf !== 'string' ||
        !/^[a-f0-9]{64}$/.test(body.csrf)
      ) {
        csrfToken = undefined;
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        return 'expired';
      }
      csrfToken = body.csrf;
      return 'refreshed';
    } catch {
      return 'unavailable';
    }
  })();
  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = undefined;
  }
}

/**
 * Calls `/api${path}` with a 15 second timeout and resolves the JSON body as `unknown`
 * (`undefined` for a 204). On a 401 it refreshes the session once and retries; other failures
 * throw `ApiError`. Use it when the body is not read (a 204 or an ignored result); otherwise use
 * `apiParsed` with a parser from `api-schemas.ts`.
 */
export async function apiJson(path: string, options: RequestInit = {}): Promise<unknown> {
  return request(path, options, true);
}

/** Like `apiJson`, but passes the body through `parse`, which must throw on an unexpected shape. */
export async function apiParsed<T>(
  path: string,
  parse: (body: unknown) => T,
  options: RequestInit = {},
): Promise<T> {
  return parse(await request(path, options, true));
}

/**
 * Like `apiJson`, but resolves the raw body as a `Blob` for file downloads
 * (the resume-builder PDF export). Same CSRF, session-refresh and error
 * handling; the caller owns the object URL lifecycle.
 */
export async function apiBlob(path: string, options: RequestInit = {}): Promise<Blob> {
  return (await request(path, options, true, true)) as Blob;
}

/**
 * GitHub Pages frontend preview (NEXT_PUBLIC_PREVIEW_MODE=1): no backend, no
 * secrets, no data collection. Registration and sign-in stay disabled; every
 * screen renders its real empty state so the UI can be reviewed live. Any
 * write is refused locally instead of pretending it saved.
 */
export const PREVIEW_MODE = process.env.NEXT_PUBLIC_PREVIEW_MODE === '1';

/**
 * Preview bullet rewrite (10.07): deterministic wording rules only, mirroring
 * the core library's normalisation, with AI reported off. Preview has no
 * backend and no provider, so it must never present a suggestion as AI-made.
 * Exported for tests; the panel reaches it through previewResponse.
 */
export function previewBulletRewriteResponse(body: unknown): unknown {
  const bullet =
    typeof body === 'object' && body !== null && 'bullet' in body
      ? (body as { bullet?: unknown }).bullet
      : undefined;
  const verbs: Record<string, string> = {
    building: 'Built',
    creating: 'Created',
    designing: 'Designed',
    developing: 'Developed',
    handling: 'Handled',
    implementing: 'Implemented',
    leading: 'Led',
    maintaining: 'Maintained',
    managing: 'Managed',
    supporting: 'Supported',
    testing: 'Tested',
    writing: 'Wrote',
  };
  const changes: string[] = [];
  let suggestion: string | null = null;
  if (typeof bullet === 'string') {
    let text = bullet.replace(/\s+/g, ' ').trim();
    if (text !== bullet.trim()) changes.push('normalised-whitespace');
    const withoutMarker = text.replace(/^[-\u2022*\u00b7]\s*/, '');
    if (withoutMarker !== text) changes.push('removed-bullet-marker');
    text = withoutMarker;
    if (text !== '' && text.length <= 600) {
      const responsible = /^responsible for ([a-z]+)\b(.*)$/i.exec(text);
      const mapped = responsible ? verbs[responsible[1]!.toLowerCase()] : undefined;
      if (responsible && mapped) {
        text = mapped + responsible[2]!;
        changes.push('strengthened-opener');
      } else {
        const firstPerson = /^I\s+(?=[a-z])/i.exec(text);
        if (firstPerson) {
          text = text.slice(firstPerson[0].length);
          changes.push('removed-first-person');
        }
      }
      const capitalised = text.replace(/^[a-z]/, (letter) => letter.toUpperCase());
      if (capitalised !== text) changes.push('capitalised-opener');
      text = capitalised;
      if (/\w{3,}\.$/.test(text) && !/\b(?:etc|e\.g|i\.e)\.$/i.test(text)) {
        text = text.slice(0, -1);
        changes.push('removed-trailing-full-stop');
      }
      suggestion = text;
    }
  }
  return {
    suggestion,
    source: 'deterministic',
    fallbackReason: 'disabled',
    changes,
    requiresCandidateConfirmation: true,
    textStored: false,
    ai: {
      enabled: false,
      state: 'disabled',
      requestCostMicroUsd: 0,
      quota: {
        hardCapMicroUsd: 1_000_000,
        configuredCapMicroUsd: null,
        spentMicroUsd: null,
        remainingMicroUsd: null,
        scope: 'in-process',
        zeroDataRetentionRequired: true,
        userDaily: {
          capMicroUsd: 50_000,
          spentMicroUsd: 0,
          remainingMicroUsd: 50_000,
          scope: 'per-user-daily',
        },
      },
    },
  };
}

// Exported for tests, like previewBulletRewriteResponse above: the preview
// stub must refuse writes and invent no data for the Skills and AI
// Assistant routes, exactly as it does for insights and study plans.
export function previewResponse(path: string, method: string, body?: unknown): unknown {
  const route = path.split('?')[0] ?? path;
  // Referrals and the admin verification queues are flagged off; preview
  // refuses every method with 403 and invents no profile, employer or
  // referrer, exactly as the flagged-off API does.
  if (route.startsWith('/referrals/')) throw new ApiError(403, 'Referrals are not available');
  if (route === '/admin/employers' || route.startsWith('/admin/employers/'))
    throw new ApiError(403, 'Employer verification is not available');
  if (route === '/admin/referrers' || route.startsWith('/admin/referrers/'))
    throw new ApiError(403, 'Referrer verification is not available');
  // The candidate claim review queue is an administrator surface; preview
  // refuses it and invents no candidate claim.
  if (route === '/admin/candidates' || route.startsWith('/admin/candidates/'))
    throw new ApiError(403, 'Candidate claim review is not available');
  // The content editor is an administrator surface; preview refuses it and
  // invents no entry. Published guides need the database, so preview
  // honestly lists none and the built-in static guides remain.
  if (route === '/admin/content' || route.startsWith('/admin/content/'))
    throw new ApiError(403, 'Content management is not available');
  if (route === '/content/guides' && method === 'GET') return { guides: [] };
  if (route.startsWith('/content/guides/') && method === 'GET')
    throw new ApiError(404, 'Guide not found');
  // Applicant review, company profile, employer registration,
  // verification requests, candidate invitations and their decisions,
  // invitation messages, interview schedules, team members and audit history are flagged
  // off; preview refuses every method with 403 and invents no applicant,
  // profile, employer, invitation, message, schedule, team member or
  // audit entry.
  if (
    route === '/recruiter/employers' ||
    route === '/recruiter/invitations' ||
    /^\/recruiter\/employers\/[^/]+\/(applicants|profile|verification-request|audit|audit\/export)$/.test(
      route,
    ) ||
    /^\/recruiter\/employers\/[^/]+\/members(\/[^/]+)?$/.test(route) ||
    /^\/recruiter\/invitations\/[^/]+\/(messages|decision|schedule|schedules)$/.test(route) ||
    /^\/recruiter\/schedules\/[^/]+\/decision$/.test(route)
  )
    throw new ApiError(403, 'Recruiter portal is not available');
  // Bullet rewrite is the one preview write that is honest locally: the
  // deterministic rules run in the browser, AI is reported off, and nothing
  // is saved or sent anywhere.
  if (route === '/resume-builder/bullet-rewrite' && method === 'POST')
    return previewBulletRewriteResponse(body);
  if (method !== 'GET')
    throw new ApiError(503, 'Changes cannot be saved while registration is closed.');
  switch (route) {
    case '/session':
      return {
        authenticated: true,
        owner: 'preview',
        emailVerifiedAt: null,
        registrationEnabled: false,
        emailOtpEnabled: false,
        testUsersEnabled: false,
        aiEnabled: false,
      };
    case '/profile':
      return { revision: 0, profile: null, updatedAt: null };
    case '/profile/visibility':
      return { visibility: 'private' };
    case '/profile/verification-claims':
      return { claims: [] };
    case '/profile/accessibility':
      return { reducedMotion: false };
    case '/leads':
      return { items: [], nextCursor: null };
    case '/pipeline':
      return { stages: [], stalledActive: 0 };
    case '/pipeline/stalled':
      return { entries: [] };
    case '/pipeline/analytics':
      return {
        total: 0,
        funnel: [],
        response: { acknowledged: 0, denominator: 0, fraction: null },
        medianDaysInCurrentStatus: null,
        coverage: { withStatusChangedAt: 0, total: 0, fraction: null },
        stalled: 0,
        thresholds: { savedDays: 7, appliedInterviewingDays: 14 },
        followUps: {
          items: [],
          totalDue: 0,
          truncated: 0,
          excludedUndated: 0,
          byAction: {},
          thresholdsDays: { saved: 7, applied: 14, interviewing: 14, offer: 3 },
        },
      };
    case '/market/trends':
      return {
        scope: 'workspace-only',
        windowWeeks: 12,
        weeks: [],
        totals: {
          postings: 0,
          companies: 0,
          sightings: 0,
          reposts: 0,
          firstSeenAt: null,
          lastSeenAt: null,
          excludedInvalid: 0,
        },
      };
    case '/market/benchmarks':
      // Workspace-only salary summary: preview has no workspace, so it
      // returns the honest empty summary and invents no figures.
      return {
        scope: 'workspace-only',
        minimumSample: 5,
        valueMethod: 'annual-range-midpoint-or-single-bound',
        groups: [],
        coverage: {
          totalPostings: 0,
          disclosedPostings: 0,
          undisclosedPostings: 0,
          fraction: null,
        },
        note: 'Workspace summary only.',
      };
    case '/insights':
      return {
        insights: {
          applicationsByStatus: {},
          totalApplications: 0,
          postingsSeen: 0,
          salaryDisclosedPostings: 0,
          salaryDisclosureShare: 0,
          medianAnnualDisclosed: null,
          medianCurrency: null,
          note: 'Workspace summary only.',
        },
        skillGaps: [],
        sampledLeads: 0,
      };
    case '/referrals/requests':
      // Referrals are flagged off; preview must not invent requests.
      throw new ApiError(403, 'Referrals are not available');
    case '/recruiter/dashboard':
    case '/recruiter/analytics':
      // The recruiter portal is flagged off; preview must not invent employers.
      throw new ApiError(403, 'Recruiter portal is not available');
    case '/admin/me':
      return {
        role: 'candidate',
        permissions: ['moderation:report', 'privacy:request', 'verification:request'],
      };
    case '/account/verification':
      // No backend in preview, so no claim exists; writes are refused above.
      return {
        verification: {
          status: 'none',
          statement: '',
          confirmsOwnProfile: false,
          confirmsAccurate: false,
          submittedAt: null,
          decidedAt: null,
          updatedAt: null,
        },
      };
    case '/admin/moderation/quality':
      return {
        total: 0,
        decided: 0,
        dismissalRate: null,
        appealed: 0,
        overturnRate: null,
        needsAttention: false,
        minimumSample: 20,
      };
    case '/resume-builder/documents':
    case '/saved-searches':
    case '/offers':
    case '/skill-study-plans':
    case '/network-contacts':
      return { items: [] };
    case '/moderation/reports':
    case '/admin/investigations':
    case '/account/privacy-requests':
      return { items: [] };
    case '/searches':
      return { items: [] };
    case '/job-sources':
      return { items: [] };
    case '/resumes':
      return { enabled: false, items: [] };
    case '/notifications':
      return { items: [], unreadCount: 0 };
    case '/notifications/preferences':
      return {
        interviewRemindersInAppEnabled: true,
        kinds: {
          interview: { inApp: true, email: false },
          jobMatch: { inApp: true, email: false },
          application: { inApp: true, email: false },
          recruiter: { inApp: true, email: false },
        },
        locale: 'en',
        timeZone: 'Asia/Kolkata',
        quietHours: { enabled: false, start: '22:00', end: '07:00' },
        digest: { mode: 'immediate', time: '08:00' },
        jobMatchThresholdPercent: 70,
        marketingOptIn: false,
      };
    case '/preparation/system-design':
      return { exercises: [] };
    case '/preparation/technical':
      return { exercises: [] };
    case '/preparation/behavioral':
      return { questions: [] };
    case '/preparation/mock-interview':
      return {
        method: 'rules-v1',
        source: 'generic-catalogue',
        leadId: null,
        title: null,
        company: null,
        questions: [],
        totalSuggestedMinutes: 0,
        limitations: ['Not available while registration is closed.'],
      };
    case '/admin/ai-usage':
      return {
        gateway: { enabled: false, state: 'disabled', configIssues: [], mutable: false },
        provider: null,
        model: null,
        credential: { name: 'OPENROUTER_API_KEY', configured: false },
        limits: {
          hardCapMicroUsd: 1_000_000,
          configuredCapMicroUsd: null,
          zeroDataRetentionRequired: true,
          dataCollection: 'deny',
        },
        ledger: null,
        billing: {
          configured: false,
          charges: 'none',
          note: 'Not available while registration is closed.',
        },
        unknowns: ['Not available while registration is closed.'],
      };
    case '/admin/release-status':
      return {
        version: 'preview',
        registration: { enabled: false, state: 'closed' },
        features: { recruiterPortalEnabled: false, referralsEnabled: false },
        providers: {
          activation: 'none',
          permittedLaunchSources: 0,
          launchSourceCandidates: 0,
          gate: 'B-06',
          note: 'Not available while registration is closed.',
        },
        legal: {
          gate: 'B-03',
          state: 'paused-by-owner',
          note: 'Not available while registration is closed.',
        },
        checklist: {
          counts: null,
          state: 'unknown-at-runtime',
          note: 'Not available while registration is closed.',
        },
        rollback: {
          documentedProcedure: true,
          procedureDoc: 'docs/operations/ROLLBACK.md',
          provenOnHost: 'unknown',
          note: 'Not available while registration is closed.',
        },
        unknowns: ['Not available while registration is closed.'],
      };
    case '/admin/system-health':
      return {
        state: 'partial-unknown',
        queue: {
          outboxUnpublished: null,
          oldestUnpublishedOutboxAgeSeconds: null,
          executionsByStatus: null,
          searchRunsByStatus: null,
          externalQueueDepth: null,
          workerLiveness: null,
        },
        notifications: {
          deliveriesByStatus: null,
          deliveriesByChannel: null,
          deadLetters: null,
          alerting: null,
        },
        featureFlags: [
          {
            key: 'REGISTRATION_ENABLED',
            enabled: false,
            source: 'environment',
            mutable: false,
            note: 'Not available while registration is closed.',
          },
          {
            key: 'registration.effective',
            enabled: false,
            source: 'runtime',
            mutable: false,
            note: 'Not available while registration is closed.',
          },
          {
            key: 'RECRUITER_PORTAL_ENABLED',
            enabled: false,
            source: 'environment',
            mutable: false,
            note: 'Not available while registration is closed.',
          },
          {
            key: 'REFERRALS_ENABLED',
            enabled: false,
            source: 'environment',
            mutable: false,
            note: 'Not available while registration is closed.',
          },
        ],
        unknowns: ['Not available while registration is closed.'],
      };
    case '/admin/providers':
      return {
        providers: ['greenhouse', 'lever', 'ashby', 'workable'].map((source) => ({
          source,
          label: source,
          kind: 'ats',
          launchCandidate: true,
          implemented: true,
          permittedUse: 'not-permitted',
          enabled: false,
          activationState: 'blocked-permitted-use',
          credential: { required: false, names: [], configured: null },
          health: 'unknown',
          mutable: false,
          note: 'Not available while registration is closed.',
        })),
        summary: {
          total: 4,
          launchCandidates: 4,
          permitted: 0,
          enabled: 0,
          credentialRequired: 0,
          credentialConfigured: 0,
          healthUnknown: 4,
        },
        gate: 'B-06',
        unknowns: ['Not available while registration is closed.'],
      };
    case '/admin/users':
      return { items: [] };
    case '/admin/analytics':
      return { usersByRole: {}, leadsByStatus: {}, moderationByStatus: {}, privacyByStatus: {} };
    case '/preparation':
      return {
        profileRevision: 0,
        status: 'profile-required',
        limitations: [],
        checks: [],
        questions: [],
      };
    case '/account/sessions':
      return { sessions: [] };
    case '/account/marketing-consent':
      return { optedIn: false, version: null };
    case '/account/consents':
      // Batch 142: preview had no consent-registry case, so Settings
      // rendered that section as a load error. Preview records nothing:
      // every registry entry is honestly not_recorded (mailbox
      // integration not_available, as the real API reports) and no
      // revoke/deletion action is available because preview writes are
      // refused above.
      return {
        consents: [
          'marketing',
          'recruiter_discoverability',
          'scheduled_discovery',
          'notification_channels',
        ]
          .map((id) => ({
            id,
            state: 'not_recorded',
            recordedAt: null,
            version: null,
            channels: null,
            revoke: null,
          }))
          .concat([
            {
              id: 'mailbox_integration',
              state: 'not_available',
              recordedAt: null,
              version: null,
              channels: null,
              revoke: null,
            },
          ]),
        deletion: {
          method: 'POST',
          path: '/api/account/privacy-requests',
          body: { type: 'erasure' },
          available: false,
        },
      };
    case '/account/recovery-email':
      return { configured: false, verifiedAt: null, cooldownEndsAt: null, available: false };
    case '/account/legal':
      return {
        acceptanceRequired: false,
        acceptedTermsVersion: null,
        acceptedPrivacyVersion: null,
        current: {
          termsVersion: 'preview',
          termsUrl: '#',
          privacyVersion: 'preview',
          privacyUrl: '#',
        },
      };
    default:
      if (route.endsWith('/possible-duplicates')) return { entries: [] };
      if (route.endsWith('/status-proposals')) return { items: [] };
      if (route.endsWith('/interview-questions'))
        return {
          method: 'rules-v1',
          generatedFrom: 'saved-posting',
          leadId: 'preview',
          title: 'Preview role',
          company: 'Preview company',
          sourceLabel: 'Generated from your saved posting: Preview role at Preview company',
          skillsAvailable: false,
          limitations: ['Not available while registration is closed.'],
          questions: [],
        };
      // Employer postings list: flagged off; preview must not invent postings.
      if (/^\/recruiter\/employers\/[^/]+\/postings$/.test(route))
        throw new ApiError(403, 'Recruiter portal is not available');
      if (route.startsWith('/leads/')) return { items: [], nextCursor: null };
      if (route.startsWith('/interviews')) return { items: [] };
      throw new ApiError(503, 'Not available while registration is closed.');
  }
}

async function request(
  path: string,
  options: RequestInit,
  mayRefresh: boolean,
  asBlob = false,
): Promise<unknown> {
  if (PREVIEW_MODE) {
    let body: unknown;
    if (typeof options.body === 'string') {
      try {
        body = JSON.parse(options.body) as unknown;
      } catch {
        body = undefined;
      }
    }
    return previewResponse(path, (options.method ?? 'GET').toUpperCase(), body);
  }
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const method = (options.method ?? 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken)
    headers.set('x-csrf-token', csrfToken);
  const response = await fetch(`/api${path}`, {
    ...options,
    cache: 'no-store',
    credentials: 'same-origin',
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(15_000)])
      : AbortSignal.timeout(15_000),
    headers,
  });
  const isCodeVerification = path === '/otp/verify' || path === '/recovery/verify';
  if (
    response.status === 401 &&
    mayRefresh &&
    typeof window !== 'undefined' &&
    !isCodeVerification &&
    !['/session', '/session/refresh', '/login', '/otp/request'].includes(path) &&
    !(typeof ReadableStream !== 'undefined' && options.body instanceof ReadableStream)
  ) {
    await response.body?.cancel();
    const refresh = await refreshSession();
    if (refresh === 'refreshed') return request(path, options, false, asBlob);
    throw new ApiError(
      refresh === 'expired' ? 401 : 503,
      refresh === 'expired'
        ? 'Please sign in again.'
        : 'Your session could not be refreshed. Check your connection and try again.',
    );
  }
  if (response.ok && path === '/session') {
    const body: unknown = await response.clone().json();
    csrfToken =
      typeof body === 'object' &&
      body !== null &&
      'authenticated' in body &&
      body.authenticated === true &&
      'csrf' in body &&
      typeof body.csrf === 'string'
        ? body.csrf
        : undefined;
  }
  if (response.ok && ['/login', '/otp/verify', '/logout', '/session/logout'].includes(path))
    csrfToken = undefined;
  if (!response.ok) {
    const messages: Record<number, string> = {
      400: 'Check the fields and try again.',
      401: isCodeVerification
        ? 'The code is invalid or expired. Request a new code and try again.'
        : path === '/login'
          ? 'Invalid email or password.'
          : 'Please sign in again.',
      409: 'This record changed in another session. Your edits have not been saved.',
      413: 'The submitted data is too large.',
      429: 'Too many requests. Try again shortly.',
      503: 'Service temporarily unavailable. Please try again shortly.',
      507: 'Resume storage capacity reached. Remove an unneeded completed resume or try again later.',
    };
    if (
      response.status === 401 &&
      path !== '/login' &&
      !isCodeVerification &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    const conflict = response.status === 409 ? await readConflict(response) : undefined;
    // A non-409 error has no structured body contract in this client. Cancel
    // it before throwing so the underlying connection is not left with an
    // unread response stream when callers immediately retry or navigate away.
    if (response.status !== 409) await response.body?.cancel();
    throw new ApiError(
      response.status,
      conflict?.message ??
        (response.status === 503 && ['/otp/request', '/otp/verify'].includes(path)
          ? 'Sign-in is temporarily unavailable. Please try again shortly.'
          : messages[response.status]) ??
        'Request failed. Please try again.',
      conflict?.code,
    );
  }
  if (response.status === 204) return undefined;
  if (asBlob) return response.blob();
  const body: unknown = await response.json();
  return body;
}

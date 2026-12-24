import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ApiError,
  apiJson,
  apiParsed,
  isNotFound,
  offersDiscardAndReload,
  previewBulletRewriteResponse,
  previewResponse,
  resumeUploadIntentHeaders,
  SESSION_EXPIRED_EVENT,
} from './api';
import {
  parseAccountSessions,
  parseBulletRewrite,
  parseAdminEmployerDecision,
  parseAdminEmployers,
  parseAdminReferrerDecision,
  parseAdminReferrers,
  parseAdminCandidateDecision,
  parseAdminCandidates,
  parseCandidateClaim,
  parseCandidateInvitationDecision,
  parseCandidateInvitations,
  parseMarketingConsent,
  parseRecruiterApplicants,
  parseRecruiterAuditHistory,
  parseRecruiterCandidateMatches,
  parseRecruiterEmployerCreated,
  parseRecruiterEmployerProfile,
  parseRecruiterMessageSent,
  parseRecruiterMessages,
  parseRecruiterPipelineMove,
  parseRecruiterScheduleDecision,
  parseRecruiterScheduleProposed,
  parseRecruiterSchedules,
  parseRecruiterVerificationRequested,
  parseReferralDecision,
  parseReferralRequestCreated,
  parseReferralRequests,
  parseReferrerProfile,
  parseReferrerProfileSaved,
  parseRecruiterPostingEdited,
  parseRecruiterTeamMemberRemoved,
  parseRecruiterTeamMemberSaved,
  parseRecruiterTeamMembers,
  parseOfferComparison,
  parseResumeDetail,
  parseSalaryBenchmarks,
  parseSearchDetail,
  parseSearchRuns,
  parseSession,
} from './api-schemas';
import { summarizeRecentSourceHealth } from './source-health';

/**
 * CS-35 AC3, client half: every supported conflict code, an unknown code and a
 * set of malformed 409 bodies, asserted against the real `apiJson()` helper the
 * components call - not a copy of its logic.
 *
 * The fetch stub returns a real `Response`, so body parsing runs for real; a
 * body that cannot be parsed has to be handled by `apiJson()` itself rather than by
 * the test.
 */
const GENERIC_CONFLICT = 'This record changed in another session. Your edits have not been saved.';

// Deliberately shaped like something an internal error could leak: if any of
// these tests ever sees this string, the client is echoing server text.
const SERVER_DETAIL = 'relation "searches" does not exist at character 42';

function parseRevision(body: unknown): { revision: number } {
  if (
    typeof body === 'object' &&
    body !== null &&
    'revision' in body &&
    typeof body.revision === 'number'
  )
    return { revision: body.revision };
  throw new Error('unexpected body');
}

function parseOk(body: unknown): { ok: boolean } {
  if (typeof body === 'object' && body !== null && 'ok' in body && typeof body.ok === 'boolean')
    return { ok: body.ok };
  throw new Error('unexpected body');
}

function stubFetch(body: string, init: ResponseInit = { status: 409 }) {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(body, { headers: { 'Content-Type': 'application/json' }, ...init });
  return () => {
    globalThis.fetch = original;
  };
}

async function conflictFrom(body: string): Promise<ApiError> {
  const restore = stubFetch(body);
  try {
    // A malformed or unknown conflict must never resolve: `apiJson()` returning a
    // value here would mean the caller treated a 409 as a saved record.
    const result = await apiJson('/profile', { method: 'PUT', body: '{}' }).then(
      (value) => ({ resolved: true, value }) as const,
      (error: unknown) => ({ resolved: false, error }) as const,
    );
    assert.equal(result.resolved, false, 'a 409 must reject, never resolve');
    assert.ok(result.resolved === false && result.error instanceof ApiError);
    return result.error;
  } finally {
    restore();
  }
}

const SUPPORTED: [code: string, message: string][] = [
  ['PROFILE_REVISION_CONFLICT', GENERIC_CONFLICT],
  ['LEAD_REVISION_CONFLICT', GENERIC_CONFLICT],
  [
    'PROFILE_NOT_SAVED',
    'Save your profile before enabling this option. Your edits are still here.',
  ],
  ['MISSING_TARGET_ROLES', 'Add target roles to your profile before starting this search.'],
  ['IDEMPOTENCY_KEY_REUSED', 'This request already completed with different details. Try again.'],
  ['UPLOAD_CANCELLED', 'This upload was already cancelled.'],
  ['UPLOAD_NOT_CANCELLABLE', 'This upload can no longer be cancelled.'],
  ['UPLOAD_VERSION_CONFLICT', 'This upload changed. Refresh and try again.'],
];

test('CS-35: every supported conflict code reaches the client and picks its own message', async () => {
  const seen = new Set<string>();
  for (const [code, message] of SUPPORTED) {
    const error = await conflictFrom(
      JSON.stringify({ message: SERVER_DETAIL, code, requestId: 'r-1' }),
    );
    assert.equal(error.status, 409);
    assert.equal(error.code, code, `${code} must survive the network boundary`);
    assert.equal(error.message, message);
    assert.ok(!error.message.includes(SERVER_DETAIL), `${code} must not echo server text`);
    seen.add(message);
  }
  // The bug this ticket exists to fix: several distinct conflicts sharing one
  // message. The two revision conflicts legitimately share one, so seven of the
  // eight messages must still be distinct from each other.
  assert.equal(seen.size, 7);
});

test('CS-35: an unknown code falls back to the generic conflict without carrying the code', async () => {
  const error = await conflictFrom(
    JSON.stringify({ message: SERVER_DETAIL, code: 'SOME_FUTURE_CODE', requestId: 'r-2' }),
  );
  assert.equal(error.status, 409);
  assert.equal(error.code, undefined);
  assert.equal(error.message, GENERIC_CONFLICT);
  assert.ok(!error.message.includes(SERVER_DETAIL));
});

test('CS-35: malformed conflict bodies fall back safely and never read as success', async () => {
  const malformed = [
    'not json at all',
    '',
    'null',
    '[{"code":"PROFILE_REVISION_CONFLICT"}]',
    '"PROFILE_REVISION_CONFLICT"',
    '{"code":42}',
    '{"code":null}',
    '{"code":{"toString":"PROFILE_REVISION_CONFLICT"}}',
    `{"code":["PROFILE_REVISION_CONFLICT"],"message":${JSON.stringify(SERVER_DETAIL)},"requestId":"r-3"}`,
    '{"message":"no code field","requestId":"r-4"}',
    '{"code":"__proto__"}',
    '{"code":"toString"}',
  ];
  for (const body of malformed) {
    const error = await conflictFrom(body);
    assert.equal(error.status, 409, body);
    assert.equal(error.code, undefined, body);
    assert.equal(error.message, GENERIC_CONFLICT, body);
    assert.ok(!error.message.includes(SERVER_DETAIL), body);
  }
});

test('CS-35: only a revision or unrecognised conflict offers to discard unsaved edits', async () => {
  for (const code of ['PROFILE_REVISION_CONFLICT', 'LEAD_REVISION_CONFLICT']) {
    assert.equal(offersDiscardAndReload(new ApiError(409, GENERIC_CONFLICT, code)), true, code);
  }
  // A 409 with no recognised code keeps the pre-CS-35 behaviour, so a genuine
  // stale record is still recoverable when the code is missing.
  assert.equal(offersDiscardAndReload(new ApiError(409, GENERIC_CONFLICT)), true);

  for (const [code] of SUPPORTED.filter(([value]) => !value.endsWith('_REVISION_CONFLICT'))) {
    assert.equal(
      offersDiscardAndReload(new ApiError(409, 'irrelevant', code)),
      false,
      `${code} must not invite the owner to discard unsaved edits`,
    );
  }
  assert.equal(offersDiscardAndReload(new ApiError(400, 'Check the fields and try again.')), false);
  assert.equal(offersDiscardAndReload(new Error('not an ApiError')), false);
  assert.equal(offersDiscardAndReload(undefined), false);
});

test('a 404 from DELETE /account/sessions/:id is recognised as "already gone" and nothing else is', async () => {
  const restore = stubFetch(JSON.stringify({ code: 'NOT_FOUND', message: 'Session not found' }), {
    status: 404,
  });
  try {
    await assert.rejects(
      apiJson('/account/sessions/33333333-3333-4333-8333-333333333333', { method: 'DELETE' }),
      (error: unknown) => error instanceof ApiError && error.status === 404 && isNotFound(error),
    );
  } finally {
    restore();
  }
  assert.equal(isNotFound(new ApiError(404, 'x')), true);
  for (const status of [400, 403, 409, 429, 500, 503])
    assert.equal(isNotFound(new ApiError(status, 'x')), false, String(status));
  assert.equal(isNotFound(new Error('network')), false);
  assert.equal(isNotFound(undefined), false);
});

test('CS-35: non-conflict statuses keep their existing messages and carry no code', async () => {
  for (const [status, message] of [
    [400, 'Check the fields and try again.'],
    [413, 'The submitted data is too large.'],
    [429, 'Too many requests. Try again shortly.'],
    [503, 'Service temporarily unavailable. Please try again shortly.'],
    [500, 'Request failed. Please try again.'],
  ] as [number, string][]) {
    const restore = stubFetch(
      JSON.stringify({ message: SERVER_DETAIL, code: 'UPLOAD_CANCELLED', requestId: 'r-5' }),
      {
        status,
      },
    );
    try {
      await assert.rejects(
        apiJson('/profile', { method: 'PUT', body: '{}' }),
        (error: unknown) =>
          error instanceof ApiError &&
          error.status === status &&
          error.message === message &&
          error.code === undefined,
      );
    } finally {
      restore();
    }
  }
});

test('OTP outages use the approved sign-in unavailable message without exposing server details', async () => {
  const restore = stubFetch(
    JSON.stringify({ code: 'UNAVAILABLE', message: SERVER_DETAIL, requestId: 'r-6' }),
    { status: 503 },
  );
  try {
    await assert.rejects(
      apiJson('/otp/request', { method: 'POST', body: '{}' }),
      (error: unknown) =>
        error instanceof ApiError &&
        error.status === 503 &&
        error.message === 'Sign-in is temporarily unavailable. Please try again shortly.' &&
        !error.message.includes(SERVER_DETAIL),
    );
  } finally {
    restore();
  }
});

test('expired access session rotates once, retries with the new CSRF token, and preserves the request', async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
  const oldCsrf = 'a'.repeat(64);
  const newCsrf = 'b'.repeat(64);
  const requests: { url: string; csrf: string | null }[] = [];
  let refreshCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({ url, csrf: headers.get('x-csrf-token') });
    if (url === '/api/session') return Response.json({ authenticated: true, csrf: oldCsrf });
    if (url === '/api/session/refresh') {
      refreshCalls += 1;
      return Response.json({ authenticated: true, csrf: newCsrf });
    }
    if (url === '/api/profile' && headers.get('x-csrf-token') === oldCsrf)
      return Response.json(
        { code: 'SESSION_EXPIRED', message: 'expired', requestId: 'r-7' },
        { status: 401 },
      );
    if (url === '/api/profile' && headers.get('x-csrf-token') === newCsrf)
      return Response.json({ revision: 2 });
    return Response.json(
      { code: 'UNEXPECTED', message: 'unexpected request', requestId: 'r-8' },
      { status: 500 },
    );
  };
  try {
    await apiJson('/session');
    const result = await apiParsed('/profile', parseRevision, {
      method: 'PUT',
      headers: { 'x-csrf-token': oldCsrf },
      body: JSON.stringify({ revision: 1 }),
    });
    assert.equal(result.revision, 2);
    assert.equal(refreshCalls, 1);
    assert.deepEqual(
      requests.filter(({ url }) => url === '/api/profile').map(({ csrf }) => csrf),
      [oldCsrf, newCsrf],
    );
  } finally {
    globalThis.fetch = async () => Response.json({ authenticated: false });
    await apiJson('/session');
    globalThis.fetch = originalFetch;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('concurrent expired requests share one refresh operation', async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
  const oldCsrf = 'c'.repeat(64);
  const newCsrf = 'd'.repeat(64);
  let refreshCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const csrf = new Headers(init?.headers).get('x-csrf-token');
    if (url === '/api/session') return Response.json({ authenticated: true, csrf: oldCsrf });
    if (url === '/api/session/refresh') {
      refreshCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 0));
      return Response.json({ authenticated: true, csrf: newCsrf });
    }
    if (url === '/api/profile' && csrf === oldCsrf)
      return Response.json(
        { code: 'SESSION_EXPIRED', message: 'expired', requestId: 'r-7' },
        { status: 401 },
      );
    if (url === '/api/profile' && csrf === newCsrf) return Response.json({ ok: true });
    return Response.json(
      { code: 'UNEXPECTED', message: 'unexpected request', requestId: 'r-8' },
      { status: 500 },
    );
  };
  try {
    await apiJson('/session');
    const [first, second] = await Promise.all([
      apiParsed('/profile', parseOk, { method: 'POST', body: '{}' }),
      apiParsed('/profile', parseOk, { method: 'POST', body: '{}' }),
    ]);
    assert.deepEqual([first.ok, second.ok], [true, true]);
    assert.equal(refreshCalls, 1);
  } finally {
    globalThis.fetch = async () => Response.json({ authenticated: false });
    await apiJson('/session');
    globalThis.fetch = originalFetch;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('an invalid recovery sign-in code does not trigger session refresh or expiry handling', async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let sessionExpiredEvents = 0;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      dispatchEvent: (event: Event) => {
        if (event.type === SESSION_EXPIRED_EVENT) sessionExpiredEvents += 1;
        return true;
      },
    },
  });
  let refreshCalls = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === '/api/session/refresh') refreshCalls += 1;
    if (url === '/api/recovery/verify')
      return Response.json(
        { error: 'Invalid or expired recovery code', requestId: 'r-recovery' },
        { status: 401 },
      );
    return Response.json({ error: 'unexpected request' }, { status: 500 });
  };
  try {
    await assert.rejects(
      apiJson('/recovery/verify', { method: 'POST', body: '{}' }),
      (error: unknown) =>
        error instanceof ApiError &&
        error.status === 401 &&
        error.message === 'The code is invalid or expired. Request a new code and try again.',
    );
    assert.equal(refreshCalls, 0);
    assert.equal(sessionExpiredEvents, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('CS-75: non-OK responses cancel their unread body before rejecting', async () => {
  for (const status of [400, 404]) {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('server detail that must not be echoed'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const original = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(stream, { status, headers: { 'Content-Type': 'text/plain' } });
    try {
      await assert.rejects(apiJson('/profile'), (error: unknown) => {
        return error instanceof ApiError && error.status === status;
      });
      assert.equal(cancelled, true, `${status} response body must be cancelled`);
    } finally {
      globalThis.fetch = original;
    }
  }
});

test('apiParsed rejects a response whose shape does not match, without echoing it', async () => {
  const restore = stubFetch(JSON.stringify({ sessions: 'not-a-list', detail: SERVER_DETAIL }), {
    status: 200,
  });
  try {
    await assert.rejects(apiParsed('/account/sessions', parseAccountSessions), (error: unknown) => {
      return error instanceof Error && !error.message.includes(SERVER_DETAIL);
    });
  } finally {
    restore();
  }
});

test('apiParsed returns the typed body, dropping fields the screens do not read', async () => {
  const restore = stubFetch(
    JSON.stringify({ optedIn: true, version: null, internalNote: 'dropped' }),
    { status: 200 },
  );
  try {
    const consent = await apiParsed('/account/marketing-consent', parseMarketingConsent);
    assert.deepEqual(consent, { optedIn: true, version: null });
  } finally {
    restore();
  }
});

test('session parsers accept both real branches of GET /session', () => {
  assert.deepEqual(
    parseSession({ authenticated: false, emailOtpEnabled: true, testAccounts: [] }),
    { authenticated: false, emailOtpEnabled: true, testAccounts: [] },
  );
  const owner = 'a'.repeat(64);
  assert.equal(
    parseSession({ authenticated: true, csrf: 'c'.repeat(64), owner, emailVerifiedAt: null }).owner,
    owner,
  );
  assert.throws(() => parseSession({ authenticated: 'yes' }));
});

test('resume upload retry keys stay stable only for the same file and intent', () => {
  const keys = new Map<string, string>();
  let count = 0;
  const key = () => 'key-' + ++count;
  const first = resumeUploadIntentHeaders(keys, ' Developer ', '', key);
  assert.deepEqual(first, { 'idempotency-key': 'key-1', 'x-resume-target-role': 'Developer' });
  assert.deepEqual(resumeUploadIntentHeaders(keys, 'Developer', '', key), first);
  assert.equal(resumeUploadIntentHeaders(keys, 'Designer', '', key)['idempotency-key'], 'key-2');
  assert.deepEqual(resumeUploadIntentHeaders(keys, 'Developer', 'series-1', key), {
    'idempotency-key': 'key-3',
    'x-resume-target-role': 'Developer',
    'x-resume-version-group': 'series-1',
  });
  assert.deepEqual(resumeUploadIntentHeaders(keys, 'Developer', '', key), first);
  assert.deepEqual(resumeUploadIntentHeaders(keys, '  ', '', key), { 'idempotency-key': 'key-4' });
  keys.clear();
  assert.equal(resumeUploadIntentHeaders(keys, 'Developer', '', key)['idempotency-key'], 'key-5');
});

test('source history summarizes stored outcomes without treating legacy rows as observations', () => {
  const rows = [
    {
      id: 'new',
      status: 'partial',
      createdAt: '2026-11-03T08:00:00.000Z',
      request: { query: 'react' },
      sourceOutcomes: [
        {
          source: 'remoteok',
          status: 'failed',
          accepted: 0,
          limited: false,
          errorCode: 'source_permission_pending',
          durationMs: null,
        },
      ],
    },
    {
      id: 'previous',
      status: 'completed',
      createdAt: '2026-11-02T08:00:00.000Z',
      request: { query: 'react' },
      sourceOutcomes: [
        {
          source: 'remoteok',
          status: 'completed',
          accepted: 2,
          limited: true,
          errorCode: null,
          durationMs: 125,
        },
        {
          source: 'himalayas',
          status: 'empty',
          accepted: 0,
          limited: false,
          errorCode: null,
          durationMs: 0,
        },
      ],
    },
    {
      id: 'legacy',
      status: 'completed',
      createdAt: '2026-11-01T08:00:00.000Z',
      request: { query: 'react' },
    },
  ];
  const [remoteok, himalayas] = summarizeRecentSourceHealth(parseSearchRuns({ items: rows }).items);
  assert.deepEqual(remoteok, {
    source: 'remoteok',
    observations: 2,
    completed: 1,
    empty: 0,
    failed: 1,
    accepted: 2,
    permissionPending: 1,
    suspended: 0,
    latestStatus: 'failed',
    latestErrorCode: 'source_permission_pending',
    latestRunAt: rows[0]!.createdAt,
    latestDurationMs: null,
  });
  const [suspended] = summarizeRecentSourceHealth(
    parseSearchRuns({
      items: [
        {
          ...rows[0],
          sourceOutcomes: [
            {
              source: 'remoteok',
              status: 'failed',
              accepted: 0,
              limited: false,
              errorCode: 'source_suspended',
              durationMs: null,
            },
          ],
        },
      ],
    }).items,
  );
  assert.equal(suspended?.suspended, 1);
  assert.equal(suspended?.latestErrorCode, 'source_suspended');
  assert.throws(
    () =>
      parseSearchRuns({
        items: [
          {
            ...rows[0],
            sourceOutcomes: [
              {
                source: 'remoteok',
                status: 'failed',
                accepted: 0,
                limited: false,
                errorCode: 'source_suspended',
                durationMs: 5,
              },
            ],
          },
        ],
      }),
    /unexpected response/,
  );
  assert.equal(himalayas?.empty, 1);
  assert.equal(himalayas?.latestDurationMs, 0);
  for (const durationMs of [-1, 0.5, 120_001]) {
    assert.throws(
      () =>
        parseSearchRuns({
          items: [
            {
              ...rows[0],
              sourceOutcomes: [{ ...rows[1]!.sourceOutcomes![0], durationMs }],
            },
          ],
        }),
      /unexpected response/,
    );
  }
  assert.deepEqual(
    summarizeRecentSourceHealth(
      parseSearchRuns({ items: [rows[2], { ...rows[2], sourceOutcomes: null }] }).items,
    ),
    [],
  );
});

test('history and detail reject a timed permission-pending outcome but keep absent or null timing', () => {
  const blockedOutcome = {
    source: 'himalayas',
    status: 'failed',
    accepted: 0,
    limited: false,
    errorCode: 'source_permission_pending',
  };
  const readOutcomes = [
    (outcome: unknown) =>
      parseSearchRuns({
        items: [
          {
            id: 'run',
            status: 'partial',
            createdAt: '2026-11-03T08:00:00.000Z',
            request: { query: 'react' },
            sourceOutcomes: [outcome],
          },
        ],
      }).items[0]!.sourceOutcomes,
    (outcome: unknown) =>
      parseSearchDetail({
        runId: 'run',
        status: 'partial',
        request: { query: 'react', sources: ['himalayas'] },
        sourceOutcomes: [outcome],
        jobs: [],
        events: [],
      }).sourceOutcomes,
  ];
  for (const read of readOutcomes) {
    assert.deepEqual(read(blockedOutcome), [blockedOutcome]);
    assert.deepEqual(read({ ...blockedOutcome, durationMs: null }), [
      { ...blockedOutcome, durationMs: null },
    ]);
    assert.throws(() => read({ ...blockedOutcome, durationMs: 0 }), /unexpected response/);
  }
});

test('resume review accepts only the requested document version', async (context) => {
  const payload = {
    id: 'version-two',
    status: 'processing',
    result: null,
    corrections: [],
    skillCorrections: [],
  };
  context.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  assert.deepEqual(
    await apiParsed('/resumes/version-two', parseResumeDetail('version-two')),
    payload,
  );
  await assert.rejects(apiParsed('/resumes/version-one', parseResumeDetail('version-one')), {
    message: 'The server returned the wrong résumé version.',
  });
});

test('recruiter candidate match parser keeps reference and skills only (13.09)', () => {
  const parsed = parseRecruiterCandidateMatches({
    items: [
      {
        candidateId: 'candidate-1',
        scorePercent: 90,
        matchedRequired: ['React'],
        missingRequired: ['TypeScript'],
        matchedPreferred: ['Node'],
        // Identity fields are dropped at the boundary even if a server
        // ever sent them; the search screen has nothing to render.
        name: 'Example Person',
        photo: 'photo-url',
        email: 'person@example.com',
      },
    ],
  });
  assert.deepEqual(parsed, {
    items: [
      {
        candidateId: 'candidate-1',
        scorePercent: 90,
        matchedRequired: ['React'],
        missingRequired: ['TypeScript'],
        matchedPreferred: ['Node'],
      },
    ],
  });
  assert.deepEqual(parseRecruiterCandidateMatches({ items: [] }), { items: [] });
  assert.throws(
    () => parseRecruiterCandidateMatches({ items: [{ candidateId: 'candidate-1' }] }),
    /unexpected response/,
  );
  assert.throws(() => parseRecruiterCandidateMatches({}), /unexpected response/);
});

test('recruiter posting edited parser accepts only a draft result (13.07)', () => {
  const edited = {
    id: 'posting-1',
    employerId: 'employer-1',
    title: 'Edited role',
    description: 'Edited description',
    status: 'draft',
    expiresAt: null,
  };
  assert.deepEqual(parseRecruiterPostingEdited(edited), edited);
  assert.throws(
    () => parseRecruiterPostingEdited({ ...edited, status: 'published' }),
    /unexpected response/,
  );
});

test('recruiter applicant parser drops identity fields at the boundary (13.08)', () => {
  const item = {
    id: 'invitation-1',
    candidateId: 'candidate-1',
    status: 'accepted',
    pipelineStage: 'screening',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T11:00:00.000Z',
    consentState: 'discoverable',
    skills: ['React', 'TypeScript'],
  };
  const parsed = parseRecruiterApplicants({
    employerId: 'employer-1',
    items: [
      {
        ...item,
        // Identity fields are dropped at the boundary even if a server
        // ever sent them; the review screen has nothing to render.
        name: 'Example Person',
        photo: 'photo-url',
        email: 'person@example.com',
        phone: '+91 90000 00000',
        resumeUrl: 'https://example.com/resume.pdf',
      },
    ],
  });
  assert.deepEqual(parsed, { employerId: 'employer-1', items: [item] });
  assert.deepEqual(parseRecruiterApplicants({ employerId: 'employer-1', items: [] }), {
    employerId: 'employer-1',
    items: [],
  });
  assert.throws(
    () =>
      parseRecruiterApplicants({
        employerId: 'employer-1',
        items: [{ ...item, consentState: 'assumed' }],
      }),
    /unexpected response/,
  );
  assert.throws(() => parseRecruiterApplicants({ items: [] }), /unexpected response/);
  // A pipeline move result is accepted only for an accepted invitation.
  assert.deepEqual(
    parseRecruiterPipelineMove({ id: 'invitation-1', status: 'accepted', pipelineStage: 'offer' }),
    { id: 'invitation-1', status: 'accepted', pipelineStage: 'offer' },
  );
  assert.throws(
    () =>
      parseRecruiterPipelineMove({
        id: 'invitation-1',
        status: 'sent',
        pipelineStage: 'screening',
      }),
    /unexpected response/,
  );
});

test('recruiter audit history parser drops identifier fields (13.16)', () => {
  const item = {
    id: 'audit-1',
    actorRole: 'candidate',
    action: 'recruiter.invitation.pipeline',
    targetType: 'recruiter_invitation',
    targetId: 'invitation-1',
    state: { fromStage: 'screening', toStage: 'interview' },
    createdAt: '2026-12-20T12:00:00.000Z',
  };
  assert.deepEqual(
    parseRecruiterAuditHistory({
      employerId: 'employer-1',
      items: [
        {
          ...item,
          // Actor/candidate/member identifiers and contact fields are
          // dropped at the boundary even if a server ever sent them.
          actorId: 'user-1',
          candidateId: 'candidate-1',
          email: 'person@example.com',
          photo: 'photo-url',
        },
      ],
    }),
    { employerId: 'employer-1', nextCursor: null, items: [item] },
  );
  assert.deepEqual(parseRecruiterAuditHistory({ employerId: 'employer-1', items: [] }), {
    employerId: 'employer-1',
    nextCursor: null,
    items: [],
  });
  assert.equal(
    parseRecruiterAuditHistory({ employerId: 'employer-1', nextCursor: '42', items: [] })
      .nextCursor,
    '42',
  );
  assert.throws(
    () =>
      parseRecruiterAuditHistory({
        employerId: 'employer-1',
        items: [{ ...item, state: { count: 3 } }],
      }),
    /unexpected response/,
  );
});

test('recruiter company profile parser drops unknown fields (13.03)', () => {
  const profile = {
    id: 'employer-1',
    name: 'Example Employer',
    domain: 'example.com',
    description: 'Example company profile.',
    industry: 'Software',
    headquarters: null,
    website: 'https://example.com',
    verificationStatus: 'verified',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    teamRole: 'admin',
  };
  assert.deepEqual(
    parseRecruiterEmployerProfile({ ...profile, ownerEmail: 'person@example.com', internal: true }),
    profile,
  );
  assert.throws(
    () => parseRecruiterEmployerProfile({ ...profile, teamRole: 'superadmin' }),
    /unexpected response/,
  );
  assert.throws(() => parseRecruiterEmployerProfile({}), /unexpected response/);
});

test('recruiter message parser drops sender identity fields (13.11)', () => {
  const item = {
    id: 'message-1',
    invitationId: 'invitation-1',
    mine: false,
    body: 'Thank you for applying.',
    createdAt: '2026-12-20T10:00:00.000Z',
  };
  const parsed = parseRecruiterMessages({
    items: [
      {
        ...item,
        // Sender identity fields are dropped at the boundary even if a
        // server ever sent them; the thread has nothing to render.
        senderId: 'candidate-1',
        name: 'Example Person',
        photo: 'photo-url',
        email: 'person@example.com',
        phone: '+91 90000 00000',
      },
    ],
  });
  assert.deepEqual(parsed, { items: [item] });
  assert.deepEqual(parseRecruiterMessages({ items: [] }), { items: [] });
  assert.throws(
    () => parseRecruiterMessages({ items: [{ ...item, mine: 'yes' }] }),
    /unexpected response/,
  );
  assert.deepEqual(
    parseRecruiterMessageSent({
      id: 'message-2',
      invitationId: 'invitation-1',
      mine: true,
      body: 'Hello',
      senderId: 'owner-1',
    }),
    { id: 'message-2', invitationId: 'invitation-1', mine: true, body: 'Hello' },
  );
  assert.throws(
    () =>
      parseRecruiterMessageSent({
        id: 'message-2',
        invitationId: 'invitation-1',
        mine: false,
        body: 'Hello',
      }),
    /unexpected response/,
  );
});

test('recruiter registration and verification parsers accept only honest states (13.01/13.02)', () => {
  assert.deepEqual(
    parseRecruiterEmployerCreated({
      id: 'employer-1',
      verificationStatus: 'unverified',
      ownerEmail: 'person@example.com',
    }),
    { id: 'employer-1', verificationStatus: 'unverified' },
  );
  assert.throws(
    () => parseRecruiterEmployerCreated({ id: 'employer-1', verificationStatus: 'verified' }),
    /unexpected response/,
  );
  assert.deepEqual(
    parseRecruiterVerificationRequested({
      id: 'employer-1',
      verificationStatus: 'pending',
      internal: true,
    }),
    { id: 'employer-1', verificationStatus: 'pending' },
  );
  assert.throws(
    () => parseRecruiterVerificationRequested({ id: 'employer-1', verificationStatus: 'verified' }),
    /unexpected response/,
  );
});

test('candidate invitation parser drops identity fields at the boundary (13.11)', () => {
  const item = {
    id: 'invitation-1',
    employerId: 'employer-1',
    employerName: 'Example Employer',
    employerDomain: 'example.com',
    employerVerificationStatus: 'pending',
    status: 'sent',
    pipelineStage: 'invited',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  const parsed = parseCandidateInvitations({
    items: [
      {
        ...item,
        // Other-candidate and recruiter identity fields are dropped at
        // the boundary even if a server ever sent them; the screen has
        // nothing to render.
        candidateId: 'candidate-2',
        candidateName: 'Example Person',
        recruiterId: 'recruiter-1',
        recruiterEmail: 'person@example.com',
        photo: 'photo-url',
        phone: '+91 90000 00000',
      },
    ],
  });
  assert.deepEqual(parsed, { items: [item] });
  assert.deepEqual(parseCandidateInvitations({ items: [] }), { items: [] });
  assert.throws(
    () =>
      parseCandidateInvitations({
        items: [{ ...item, employerVerificationStatus: 'assumed' }],
      }),
    /unexpected response/,
  );
  assert.throws(() => parseCandidateInvitations({}), /unexpected response/);
  // A decision result is accepted only for the two candidate decisions.
  assert.deepEqual(
    parseCandidateInvitationDecision({
      id: 'invitation-1',
      status: 'accepted',
      pipelineStage: 'screening',
      candidateId: 'candidate-1',
    }),
    { id: 'invitation-1', status: 'accepted', pipelineStage: 'screening' },
  );
  assert.throws(
    () =>
      parseCandidateInvitationDecision({
        id: 'invitation-1',
        status: 'withdrawn',
        pipelineStage: 'withdrawn',
      }),
    /unexpected response/,
  );
});

test('team member parsers drop identity fields at the boundary (13.15)', () => {
  const item = {
    userId: 'user-1',
    teamRole: 'admin',
    createdAt: '2026-12-20T10:00:00.000Z',
  };
  const parsed = parseRecruiterTeamMembers({
    employerId: 'employer-1',
    items: [
      {
        ...item,
        // Member identity fields are dropped at the boundary even if a
        // server ever sent them; the team screen has nothing to render.
        name: 'Example Person',
        email: 'person@example.com',
        photo: 'photo-url',
        phone: '+91 90000 00000',
      },
    ],
  });
  assert.deepEqual(parsed, { employerId: 'employer-1', items: [item] });
  assert.deepEqual(parseRecruiterTeamMembers({ employerId: 'employer-1', items: [] }), {
    employerId: 'employer-1',
    items: [],
  });
  assert.throws(
    () =>
      parseRecruiterTeamMembers({
        employerId: 'employer-1',
        items: [{ ...item, teamRole: 'superadmin' }],
      }),
    /unexpected response/,
  );
  assert.deepEqual(
    parseRecruiterTeamMemberSaved({
      employerId: 'employer-1',
      userId: 'user-1',
      teamRole: 'viewer',
      email: 'person@example.com',
    }),
    { employerId: 'employer-1', userId: 'user-1', teamRole: 'viewer' },
  );
  assert.deepEqual(
    parseRecruiterTeamMemberRemoved({
      employerId: 'employer-1',
      userId: 'user-1',
      removed: true,
      name: 'Example Person',
    }),
    { employerId: 'employer-1', userId: 'user-1', removed: true },
  );
  assert.throws(
    () =>
      parseRecruiterTeamMemberRemoved({
        employerId: 'employer-1',
        userId: 'user-1',
        removed: false,
      }),
    /unexpected response/,
  );
});

test('referral request parser drops other-party identity fields (14.04/14.07)', () => {
  const item = {
    id: 'request-1',
    role: 'referrer',
    status: 'pending',
    outcome: 'unknown',
    message: 'Please consider my application.',
    companyName: 'Example Employer',
    candidateConsented: true,
    referrerConsented: false,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  const parsed = parseReferralRequests({
    items: [
      {
        ...item,
        // Identity fields are dropped at the boundary even if a server
        // ever sent them; the referrals screen has nothing to render.
        candidateId: 'candidate-1',
        referrerId: 'referrer-1',
        name: 'Example Person',
        photo: 'photo-url',
        email: 'person@example.com',
      },
    ],
  });
  assert.deepEqual(parsed, { items: [item] });
  assert.deepEqual(parseReferralRequests({ items: [] }), { items: [] });
  assert.throws(
    () => parseReferralRequests({ items: [{ ...item, status: 'unknown-state' }] }),
    /unexpected response/,
  );
  assert.deepEqual(parseReferralRequestCreated({ id: 'request-1', status: 'pending' }), {
    id: 'request-1',
    status: 'pending',
  });
  assert.throws(
    () => parseReferralRequestCreated({ id: 'request-1', status: 'accepted' }),
    /unexpected response/,
  );
  assert.deepEqual(parseReferralDecision({ id: 'request-1', status: 'declined' }), {
    id: 'request-1',
    status: 'declined',
  });
});

test('referrer profile parser drops identity fields (14.01/14.03)', () => {
  const profile = {
    companyName: 'Example Employer',
    companyDomain: 'example.com',
    workEmailDomain: 'example.com',
    verificationStatus: 'pending',
    associationVerified: false,
    available: false,
    openRequests: 0,
    canSignal: false,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  const parsed = parseReferrerProfile({
    profile: {
      ...profile,
      // Identity fields are dropped at the boundary even if a server
      // ever sent them; the profile screen has nothing to render.
      ownerId: 'owner-1',
      name: 'Example Person',
      photo: 'photo-url',
      workEmail: 'person@example.com',
    },
  });
  assert.deepEqual(parsed, { profile });
  assert.deepEqual(parseReferrerProfile({ profile: null }), { profile: null });
  assert.deepEqual(parseReferrerProfileSaved({ profile }), { profile });
  assert.throws(() => parseReferrerProfileSaved({ profile: null }), /unexpected response/);
  assert.throws(
    () => parseReferrerProfile({ profile: { ...profile, verificationStatus: 'unknown-state' } }),
    /unexpected response/,
  );
  assert.throws(() => parseReferrerProfile({}), /unexpected response/);
});

test('admin verification parsers drop identity fields (16.06/14.02)', () => {
  const employer = {
    id: 'employer-1',
    name: 'Example Employer',
    domain: 'example.com',
    verificationStatus: 'pending',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  assert.deepEqual(
    parseAdminEmployers({
      items: [
        {
          ...employer,
          // No documents exist; identity/contact fields are dropped.
          documentUrl: 'document-url',
          contactEmail: 'person@example.com',
          photo: 'photo-url',
        },
      ],
    }),
    { items: [employer] },
  );
  assert.deepEqual(parseAdminEmployers({ items: [] }), { items: [] });
  assert.deepEqual(
    parseAdminEmployerDecision({ id: 'employer-1', verificationStatus: 'verified' }),
    {
      id: 'employer-1',
      verificationStatus: 'verified',
    },
  );
  assert.throws(
    () => parseAdminEmployerDecision({ id: 'employer-1', verificationStatus: 'pending' }),
    /unexpected response/,
  );
  const referrer = {
    ownerId: 'owner-1',
    companyName: 'Example Employer',
    companyDomain: 'example.com',
    workEmailDomain: 'example.com',
    verificationStatus: 'verified',
    associationVerified: true,
    available: true,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  assert.deepEqual(
    parseAdminReferrers({
      referrers: [
        {
          ...referrer,
          name: 'Example Person',
          photo: 'photo-url',
          workEmail: 'person@example.com',
          phone: 'phone-number',
        },
      ],
    }),
    { referrers: [referrer] },
  );
  assert.deepEqual(parseAdminReferrers({ referrers: [] }), { referrers: [] });
  assert.deepEqual(
    parseAdminReferrerDecision({
      ownerId: 'owner-1',
      verificationStatus: 'suspended',
      associationVerified: false,
    }),
    { ownerId: 'owner-1', verificationStatus: 'suspended', associationVerified: false },
  );
  assert.throws(
    () =>
      parseAdminReferrerDecision({
        ownerId: 'owner-1',
        verificationStatus: 'pending',
        associationVerified: false,
      }),
    /unexpected response/,
  );
});

test('candidate claim parsers drop identity fields and keep verified_claim honest (16.05)', () => {
  const claim = {
    status: 'verified_claim',
    statement: 'These are my own profile details.',
    confirmsOwnProfile: true,
    confirmsAccurate: true,
    submittedAt: '2026-12-21T10:00:00.000Z',
    decidedAt: '2026-12-21T11:00:00.000Z',
    updatedAt: '2026-12-21T11:00:00.000Z',
  };
  assert.deepEqual(
    parseCandidateClaim({
      verification: {
        ...claim,
        name: 'Example Person',
        email: 'person@example.com',
        photo: 'photo-url',
        documentNumber: 'should-never-render',
      },
    }),
    { verification: claim },
  );
  assert.deepEqual(
    parseAdminCandidates({
      candidates: [{ ownerId: 'owner-1', ...claim, phone: 'phone-number' }],
    }),
    { candidates: [{ ownerId: 'owner-1', ...claim }] },
  );
  assert.deepEqual(parseAdminCandidates({ candidates: [] }), { candidates: [] });
  assert.deepEqual(parseAdminCandidateDecision({ ownerId: 'owner-1', status: 'verified_claim' }), {
    ownerId: 'owner-1',
    status: 'verified_claim',
  });
  // A plain "verified" identity state does not exist in this surface.
  assert.throws(
    () => parseAdminCandidateDecision({ ownerId: 'owner-1', status: 'verified' }),
    /unexpected response/,
  );
  assert.throws(
    () => parseCandidateClaim({ verification: { ...claim, status: 'verified' } }),
    /unexpected response/,
  );
});

test('salary benchmark parser drops unknown fields and keeps suppression honest (15.09)', () => {
  const parsed = parseSalaryBenchmarks({
    scope: 'workspace-only',
    minimumSample: 5,
    valueMethod: 'annual-range-midpoint-or-single-bound',
    groups: [
      {
        currency: 'INR',
        count: 3,
        suppressed: true,
        medianAnnual: null,
        p25Annual: null,
        p75Annual: null,
        company: 'Example',
        title: 'Engineer',
      },
    ],
    coverage: { totalPostings: 9, disclosedPostings: 3, undisclosedPostings: 6, fraction: 1 / 3 },
    note: 'Workspace only.',
    marketMedian: 123,
  });
  assert.deepEqual(parsed.groups, [
    {
      currency: 'INR',
      count: 3,
      suppressed: true,
      medianAnnual: null,
      p25Annual: null,
      p75Annual: null,
    },
  ]);
  assert.equal('marketMedian' in parsed, false);
  assert.throws(
    () =>
      parseSalaryBenchmarks({
        scope: 'market',
        minimumSample: 5,
        valueMethod: 'annual-range-midpoint-or-single-bound',
        groups: [],
        coverage: {
          totalPostings: 0,
          disclosedPostings: 0,
          undisclosedPostings: 0,
          fraction: null,
        },
        note: 'x',
      }),
    /unexpected response/,
  );
});

test('bullet rewrite parser drops secret and identity fields (10.07/10.14)', () => {
  const body = {
    suggestion: 'Maintained the billing API',
    source: 'deterministic',
    fallbackReason: 'disabled',
    changes: ['strengthened-opener'],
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
        apiKey: 'must-not-survive',
      },
      model: 'example/cheap-model',
    },
    ownerId: 'owner-1',
  };
  const parsed = parseBulletRewrite(body);
  assert.equal(parsed.suggestion, 'Maintained the billing API');
  assert.equal('ownerId' in parsed, false);
  assert.equal('model' in parsed.ai, false);
  assert.equal('apiKey' in parsed.ai.quota, false);
  assert.throws(() => parseBulletRewrite({ ...body, source: 'magic' }), /unexpected response/);
  assert.throws(
    () => parseBulletRewrite({ ...body, fallbackReason: 'whatever' }),
    /unexpected response/,
  );
  assert.throws(() => parseBulletRewrite({ ...body, textStored: true }), /unexpected response/);
});

test('preview bullet rewrite is deterministic-only with AI reported off (10.07)', () => {
  const parsed = parseBulletRewrite(
    previewBulletRewriteResponse({ bullet: '- responsible for maintaining the billing API.' }),
  );
  assert.equal(parsed.suggestion, 'Maintained the billing API');
  assert.equal(parsed.source, 'deterministic');
  assert.equal(parsed.fallbackReason, 'disabled');
  assert.equal(parsed.ai.enabled, false);
  assert.equal(parsed.ai.requestCostMicroUsd, 0);
  assert.equal(parsed.ai.quota.hardCapMicroUsd, 1_000_000);
  const empty = parseBulletRewrite(previewBulletRewriteResponse({ bullet: '   ' }));
  assert.equal(empty.suggestion, null);
  assert.equal(empty.source, 'deterministic');
});

test('preview invents no skills data, refuses study-plan writes and reports AI off', () => {
  const insights = previewResponse('/insights', 'GET') as {
    skillGaps: unknown[];
    sampledLeads: number;
  };
  assert.deepEqual(insights.skillGaps, []);
  assert.equal(insights.sampledLeads, 0);
  assert.deepEqual(previewResponse('/skill-study-plans', 'GET'), { items: [] });
  for (const [path, method] of [
    ['/skill-study-plans', 'POST'],
    ['/skill-study-plans/plan-1', 'PATCH'],
    ['/skill-study-plans/plan-1', 'DELETE'],
  ] as const) {
    assert.throws(
      () => previewResponse(path, method, { skill: 'React' }),
      (error: unknown) => error instanceof ApiError && error.status === 503,
    );
  }
  const session = previewResponse('/session', 'GET') as {
    aiEnabled: boolean;
    registrationEnabled: boolean;
  };
  assert.equal(session.aiEnabled, false);
  assert.equal(session.registrationEnabled, false);
});

test('preview consent registry records nothing and offers no revoke action (Batch 142)', () => {
  const registry = previewResponse('/account/consents', 'GET') as {
    consents: { id: string; state: string; recordedAt: unknown; revoke: unknown }[];
    deletion: { available: boolean };
  };
  assert.deepEqual(
    registry.consents.map((entry) => [entry.id, entry.state]),
    [
      ['marketing', 'not_recorded'],
      ['recruiter_discoverability', 'not_recorded'],
      ['scheduled_discovery', 'not_recorded'],
      ['notification_channels', 'not_recorded'],
      ['mailbox_integration', 'not_available'],
    ],
  );
  for (const entry of registry.consents) {
    assert.equal(entry.recordedAt, null);
    assert.equal(entry.revoke, null);
  }
  assert.equal(registry.deletion.available, false);
});

test('offer comparison parser keeps candidate FX metadata and drops unknown fields (15.02)', () => {
  const offer = (currency: string) => ({
    id: 'offer-1',
    label: 'Example',
    currency,
    components: { baseSalary: 10_000 },
    leadId: null,
    decisionStatus: 'pending',
    decisionDeadline: null,
    negotiationNote: '',
    deadlineState: 'none',
    breakdown: {
      currency,
      totalCtc: 10_000,
      fixedCtc: 10_000,
      expectedVariablePay: 0,
      grossAnnualCash: 10_000,
      firstYearGrossCash: 10_000,
      effectiveAnnualCtc: 10_000,
      totalDeductions: 0,
      estimatedAnnualInHand: 10_000,
      estimatedMonthlyInHand: 833.33,
      assumptions: [],
    },
    createdAt: '2026-12-20T00:00:00Z',
    updatedAt: '2026-12-20T00:00:00Z',
    ownerId: 'owner-1',
  });
  const parsed = parseOfferComparison({
    a: offer('INR'),
    b: offer('USD'),
    comparison: {
      ctcDelta: -100_000,
      monthlyInHandDelta: -8_333.33,
      ctcDeltaPercent: -11.11,
      monthlyInHandDeltaPercent: null,
      higherCtc: 'a',
      higherMonthlyInHand: 'a',
      internalNote: 'drop me',
    },
    conversion: {
      fromCurrency: 'USD',
      toCurrency: 'INR',
      rate: 80,
      date: '2026-12-01',
      source: 'Candidate note',
      suppliedBy: 'candidate',
      provider: 'drop me',
    },
    ownerId: 'owner-1',
  });
  assert.equal(parsed.conversion?.rate, 80);
  assert.equal(parsed.conversion?.suppliedBy, 'candidate');
  assert.equal('ownerId' in parsed, false);
  assert.equal('ownerId' in parsed.a, false);
  assert.equal('provider' in (parsed.conversion ?? {}), false);
  assert.equal('internalNote' in parsed.comparison, false);
});

test('interview schedule parsers drop account references at the boundary (13.13)', () => {
  const item = {
    id: 'schedule-1',
    invitationId: 'invitation-1',
    startsAt: '2026-12-22T10:00:00.000Z',
    endsAt: '2026-12-22T11:00:00.000Z',
    timeZone: 'Asia/Kolkata',
    format: 'video',
    details: 'Video link shared by the employer.',
    status: 'proposed',
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
  };
  const parsed = parseRecruiterSchedules({
    items: [
      {
        ...item,
        candidateId: 'candidate-1',
        employerId: 'employer-1',
        proposedBy: 'recruiter-1',
        candidateName: 'Example Person',
        photo: 'photo-url',
      },
    ],
  });
  assert.deepEqual(parsed, { items: [item] });
  assert.deepEqual(parseRecruiterSchedules({ items: [] }), { items: [] });
  assert.throws(
    () => parseRecruiterSchedules({ items: [{ ...item, format: 'chat' }] }),
    /unexpected response/,
  );
  assert.throws(
    () => parseRecruiterSchedules({ items: [{ ...item, status: 'booked' }] }),
    /unexpected response/,
  );
  assert.deepEqual(parseRecruiterScheduleProposed({ ...item, candidateId: 'candidate-1' }), item);
  assert.deepEqual(
    parseRecruiterScheduleDecision({
      id: 'schedule-1',
      status: 'confirmed',
      candidateId: 'candidate-1',
    }),
    { id: 'schedule-1', status: 'confirmed' },
  );
  assert.throws(
    () => parseRecruiterScheduleDecision({ id: 'schedule-1', status: 'proposed' }),
    /unexpected response/,
  );
});

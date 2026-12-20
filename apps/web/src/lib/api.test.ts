import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ApiError,
  apiJson,
  apiParsed,
  isNotFound,
  offersDiscardAndReload,
  resumeUploadIntentHeaders,
  SESSION_EXPIRED_EVENT,
} from './api';
import {
  parseAccountSessions,
  parseMarketingConsent,
  parseResumeDetail,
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
  const payload = { id: 'version-two', status: 'processing', result: null, corrections: [] };
  context.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  assert.deepEqual(
    await apiParsed('/resumes/version-two', parseResumeDetail('version-two')),
    payload,
  );
  await assert.rejects(apiParsed('/resumes/version-one', parseResumeDetail('version-one')), {
    message: 'The server returned the wrong résumé version.',
  });
});

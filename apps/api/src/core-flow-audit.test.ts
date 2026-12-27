import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmailOtp, hashOtpEmail, type Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Core-flow audit regressions, proven without PostgreSQL: schema-valid
 * payloads larger than the 16 KiB default body limit must reach validation
 * instead of a 413, insights must not cast malformed stored salary JSON or
 * hide sample truncation, custom-stage assignment must check stage
 * ownership inside the update statement, and a duplicate saved-search name
 * is a 409 rather than a misleading 404. Bounded reads (search history,
 * search events, notifications) disclose their truncation, search detail
 * returns the latest events rather than the oldest, and a skill correction
 * naming an unparsed skill explains itself instead of a generic conflict.
 */
const origin = 'http://localhost:5280';
const cookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const leadId = '22222222-2222-4222-8222-222222222222';
const stageId = '33333333-3333-4333-8333-333333333333';
const savedSearchId = '44444444-4444-4444-8444-444444444444';
const searchId = '55555555-5555-4555-8555-555555555555';
const resumeId = '66666666-6666-4666-8666-666666666666';

function fakeDatabase(savedSearchRace = false) {
  const statements: string[] = [];
  const validSalary = {
    raw: 'INR 900000 per year',
    min: 900_000,
    max: 900_000,
    currency: 'INR',
    period: 'year',
    annualMin: 900_000,
    annualMax: 900_000,
  };
  const client = {
    async query(text: string) {
      statements.push(text);
      if (text.includes('SELECT data AS profile')) return { rows: [], rowCount: 0 };
      if (text.includes('INSERT INTO candidate_profiles'))
        return {
          rows: [
            {
              revision: 1,
              profile: { verificationClaims: [], privacy: { visibility: 'private' } },
              updatedAt: new Date(),
              scheduledDiscoveryEnabled: false,
            },
          ],
          rowCount: 1,
        };
      if (text.includes("parsed->'derived'"))
        return {
          rows: [{ derived: { techStack: ['React'], recentSkills: [] } }],
          rowCount: 1,
        };
      if (text.includes('FROM search_runs')) return { rows: [], rowCount: 0 };
      if (text.includes('INSERT INTO saved_searches'))
        return {
          rows: [
            {
              id: savedSearchId,
              name: 'React roles',
              query: 'react developer',
              schedule: 'daily',
              alertEnabled: true,
              lastAlertedAt: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
          rowCount: 1,
        };
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const database = {
    pool: {
      connect: async () => client,
      query: async (text: string) => {
        statements.push(text);
        if (text.includes('token_hash') && text.includes('access_expires_at > now()'))
          return { rows: [{ id: 'session', owner_id: ownerId }], rowCount: 1 };
        if (text.includes('count(*) OVER ()') && text.includes('totalLeads'))
          return {
            rows: [
              {
                status: 'applied',
                salary: validSalary,
                missingSkills: ['React'],
                totalLeads: '501',
              },
              {
                status: 'saved',
                // Malformed stored JSON: must count as undisclosed, never
                // feed a string figure into the salary summary.
                salary: { annualMin: '5000000', currency: 'INR' },
                missingSkills: 'not-an-array',
                totalLeads: '501',
              },
            ],
            rowCount: 2,
          };
        if (text.includes('UPDATE saved_leads SET custom_stage_id'))
          return { rows: [], rowCount: 0 };
        if (text.includes('SELECT id FROM saved_leads'))
          return { rows: [{ id: leadId }], rowCount: 1 };
        if (text.includes('UPDATE saved_searches')) {
          // A concurrent rename wins the unique index after this update's
          // NOT EXISTS check: Postgres answers 23505.
          if (savedSearchRace) throw Object.assign(new Error('duplicate key'), { code: '23505' });
          return { rows: [], rowCount: 0 };
        }
        if (text.includes('SELECT id FROM saved_searches'))
          return { rows: [{ id: savedSearchId }], rowCount: 1 };
        if (text.includes('source_outcomes') && text.includes('totalRuns'))
          return {
            rows: [
              {
                id: searchId,
                request: {},
                status: 'completed',
                createdAt: new Date(),
                sourceOutcomes: null,
                totalRuns: '51',
              },
            ],
            rowCount: 1,
          };
        if (text.includes('FROM search_jobs')) return { rows: [], rowCount: 0 };
        if (text.includes('FROM run_events') && text.includes('totalEvents'))
          return {
            rows: [
              {
                cursor: '101',
                type: 'SearchCompleted',
                createdAt: new Date(),
                detail: null,
                totalEvents: '101',
              },
            ],
            rowCount: 1,
          };
        if (text.includes('FROM notification_events'))
          return {
            rows: [
              {
                id: '77777777-7777-4777-8777-777777777777',
                kind: 'application',
                template: 'application_follow_up',
                locale: 'en',
                payload: {},
                roundId: null,
                leadId: null,
                createdAt: new Date(),
                readAt: null,
                unreadCount: '51',
                totalCount: '75',
              },
            ],
            rowCount: 1,
          };
        return { rows: [], rowCount: 0 };
      },
    },
    getSearch: async () => ({
      id: searchId,
      status: 'completed',
      request: {},
      profileRevision: 1,
      sourceOutcomes: null,
    }),
  } as unknown as Database;
  return { database, statements };
}

async function authedApp(options?: Parameters<typeof createApp>[3], savedSearchRace = false) {
  const fake = fakeDatabase(savedSearchRace);
  const app = await createApp(fake.database, origin, async () => true, options);
  const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
  assert.equal(session.json().authenticated, true);
  const headers = { cookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, headers, ...fake };
}

test('schema-valid core-flow payloads over 16 KiB are not refused with 413', async () => {
  const { app, headers } = await authedApp();
  try {
    // 20,000-character practice answer: the schema maximum.
    const review = await app.inject({
      method: 'POST',
      url: '/api/preparation/technical/review',
      headers,
      payload: { exerciseId: 'dsa-complexity', answer: 'x'.repeat(20_000) },
    });
    assert.equal(review.statusCode, 200, review.body.slice(0, 200));

    // A full profile whose excluded-company list alone exceeds 16 KiB.
    const profile = await app.inject({
      method: 'PUT',
      url: '/api/profile',
      headers,
      payload: {
        revision: 0,
        profile: {
          candidate: {
            fullName: 'Synthetic Candidate',
            email: 'candidate@example.test',
            location: 'Hyderabad',
          },
          preferences: {
            titles: ['Frontend Engineer'],
            techStack: ['React'],
            excludeCompanies: Array.from({ length: 200 }, (_, index) =>
              `Excluded Company ${index} ${'x'.repeat(80)}`.slice(0, 120),
            ),
          },
          application: {},
        },
      },
    });
    assert.equal(profile.statusCode, 200, profile.body);

    // A resume-builder document with long experience bullets.
    const render = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/render',
      headers,
      payload: {
        document: {
          fullName: 'Synthetic Candidate',
          experience: Array.from({ length: 5 }, (_, index) => ({
            role: `Engineer ${index}`,
            organization: 'Example',
            bullets: Array.from({ length: 20 }, () => 'y'.repeat(400)),
          })),
        },
      },
    });
    assert.equal(render.statusCode, 200, render.body.slice(0, 200));
  } finally {
    await app.close();
  }
});

test('insights validates stored salary JSON and discloses sample truncation', async () => {
  const { app, headers } = await authedApp();
  try {
    const response = await app.inject({ method: 'GET', url: '/api/insights', headers });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json();
    assert.equal(body.sampledLeads, 2);
    assert.equal(body.totalLeads, 501);
    assert.equal(body.truncated, true);
    assert.equal(body.insights.salaryDisclosedPostings, 1);
    assert.equal(body.insights.medianAnnualDisclosed, 900_000);
  } finally {
    await app.close();
  }
});

test('custom-stage assignment checks stage ownership inside the update', async () => {
  const { app, headers, statements } = await authedApp();
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/api/leads/${leadId}/custom-stage`,
      headers,
      payload: { customStageId: stageId },
    });
    // The lead exists, so the refusal names the stage, not the lead.
    assert.equal(response.statusCode, 404, response.body);
    assert.match(response.body, /Stage not found/);
    const update = statements.find((statement) =>
      statement.includes('UPDATE saved_leads SET custom_stage_id'),
    );
    assert.ok(update?.includes('EXISTS'), 'stage ownership must be part of the update statement');
    assert.ok(update?.includes('application_stages'));
  } finally {
    await app.close();
  }
});

test('renaming a saved search onto an existing name is a 409, not a 404', async () => {
  const { app, headers } = await authedApp();
  try {
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/saved-searches/${savedSearchId}`,
      headers,
      payload: { name: 'Already used' },
    });
    assert.equal(response.statusCode, 409, response.body);
  } finally {
    await app.close();
  }
});

test('saved-search create serialises the cap count and insert per owner', async () => {
  const { app, headers, statements } = await authedApp();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/saved-searches',
      headers,
      payload: { name: 'React roles', query: 'react developer' },
    });
    assert.equal(created.statusCode, 201, created.body);
    // Count-then-insert in one statement still races under read-committed:
    // two creates can both count 19 and both insert past the cap. The
    // advisory lock must precede the insert, inside one transaction.
    const lockAt = statements.findIndex((sql) => sql.includes('pg_advisory_xact_lock'));
    const insertAt = statements.findIndex((sql) => sql.includes('INSERT INTO saved_searches'));
    assert.ok(lockAt >= 0 && insertAt > lockAt, 'advisory lock precedes saved-search insert');
  } finally {
    await app.close();
  }
});

test('saved-search patch refuses dead queries and restarts the alert clock on edit', async () => {
  const { app, headers, statements } = await authedApp();
  try {
    for (const payload of [
      { query: 'a' },
      { query: 'react\u0000developer' },
      { name: 'Re\u0000act' },
    ]) {
      const refused = await app.inject({
        method: 'PATCH',
        url: `/api/saved-searches/${savedSearchId}`,
        headers,
        payload,
      });
      assert.equal(refused.statusCode, 400, refused.body);
    }
    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/saved-searches/${savedSearchId}`,
      headers,
      payload: { query: 'typescript developer', alertEnabled: true },
    });
    // The fake update matches nothing and the row exists: a 409, and
    // the statement itself carries the alert-clock restart so an edit
    // or re-enable cannot alert immediately on stale results.
    assert.equal(edited.statusCode, 409, edited.body);
    const update = statements.find((statement) => statement.includes('UPDATE saved_searches'));
    assert.ok(update?.includes('last_alerted_at = CASE'), 'patch restarts the alert clock');
    assert.ok(update?.includes('THEN now() ELSE last_alerted_at END'));
  } finally {
    await app.close();
  }
});

test('bounded core-flow reads disclose truncation instead of hiding it', async () => {
  const { app, headers, statements } = await authedApp();
  try {
    const history = await app.inject({ method: 'GET', url: '/api/searches', headers });
    assert.equal(history.statusCode, 200, history.body);
    assert.equal(history.json().items.length, 1);
    assert.equal(history.json().totalRuns, 51);
    assert.equal(history.json().truncated, true);
    assert.equal('totalRuns' in history.json().items[0], false);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/searches/${searchId}`,
      headers,
    });
    assert.equal(detail.statusCode, 200, detail.body);
    assert.equal(detail.json().totalEvents, 101);
    assert.equal(detail.json().eventsTruncated, true);
    assert.equal(detail.json().events[0].type, 'SearchCompleted');
    const eventsSql = statements.find(
      (statement) => statement.includes('FROM run_events') && statement.includes('totalEvents'),
    );
    assert.match(eventsSql ?? '', /ORDER BY sequence DESC LIMIT 100/);

    const notifications = await app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers,
    });
    assert.equal(notifications.statusCode, 200, notifications.body);
    assert.equal(notifications.json().unreadCount, 51);
    assert.equal(notifications.json().totalCount, 75);
    assert.equal(notifications.json().truncated, true);
    assert.equal('totalCount' in notifications.json().items[0], false);
  } finally {
    await app.close();
  }
});

test('skill correction for an unparsed skill explains the conflict', async () => {
  const { app, headers } = await authedApp({
    resumeStorage: { bucket: 'synthetic' } as never,
  });
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/api/resumes/${resumeId}/skill-corrections`,
      headers,
      payload: {
        skillCorrections: [{ skill: 'Cobol', decision: 'excluded', replacement: null }],
      },
    });
    assert.equal(response.statusCode, 409, response.body);
    assert.equal(response.json().code, 'SKILL_NOT_PARSED');
    assert.match(response.json().message, /parsed from this resume/);
  } finally {
    await app.close();
  }
});

test('manual lead save refuses a scheme-less link with 400, not a server fault', async () => {
  const { app, headers } = await authedApp();
  try {
    // The common paste has no scheme; the URL refinement must answer a
    // validation failure instead of throwing out of safeParse as a 500.
    for (const url of ['jobs.example.test/roles/1', 'https://jobs.example.test/a b']) {
      const refused = await app.inject({
        method: 'POST',
        url: '/api/leads/manual',
        headers,
        payload: { title: 'Frontend Engineer', company: 'Example Labs', url },
      });
      assert.equal(refused.statusCode, 400, refused.body);
    }
  } finally {
    await app.close();
  }
});

test('a saved-search rename losing the unique-index race is a 409, not a 500', async () => {
  const { app, headers } = await authedApp(undefined, true);
  try {
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/saved-searches/${savedSearchId}`,
      headers,
      payload: { name: 'Raced name' },
    });
    assert.equal(response.statusCode, 409, response.body);
  } finally {
    await app.close();
  }
});

// Recovery-email verification must not burn the one-time code when storing
// the confirmed address is refused or fails: the store runs in the same
// transaction that consumes the challenge, so either outcome rolls the
// challenge back and the same code can be retried. The fake pool models
// transaction, savepoint and aborted-transaction semantics faithfully
// enough that a store outside that transaction (challenge already deleted
// and committed) fails here.
const recoveryChallengeId = '88888888-8888-4888-8888-888888888888';
const recoveryAddress = 'backup@example.test';

type RecoveryStoreMode = 'available' | 'taken' | 'unique-race' | 'failing';

async function recoveryVerifyApp(initialMode: RecoveryStoreMode) {
  const secret = Buffer.alloc(32, 7);
  const otp = createEmailOtp(recoveryChallengeId, secret);
  const state = {
    mode: initialMode,
    recoveryEmail: null as string | null,
    statements: [] as string[],
    challenge: {
      id: recoveryChallengeId,
      emailHash: hashOtpEmail(recoveryAddress, secret),
      digest: otp.digest,
      attempts: 0,
      expires_at: new Date(otp.expiresAt),
      intent: 'recovery-setup',
      terms_version: null,
      privacy_version: null,
      marketing_opt_in: false,
      marketing_version: null,
      age_screen_passed: null,
    } as Record<string, unknown> | null,
  };
  const snapshot = () => ({
    challenge: state.challenge ? { ...state.challenge } : null,
    recoveryEmail: state.recoveryEmail,
  });
  const restore = (saved: ReturnType<typeof snapshot>) => {
    state.challenge = saved.challenge ? { ...saved.challenge } : null;
    state.recoveryEmail = saved.recoveryEmail;
  };
  // The guarded store: a taken address matches no row, a lost unique-index
  // race answers 23505, and a store failure throws.
  const storeRecoveryEmail = (params: unknown[]) => {
    if (state.mode === 'failing') throw new Error('recovery store unavailable');
    if (state.mode === 'unique-race')
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    if (state.mode === 'taken') return { rows: [], rowCount: 0 };
    state.recoveryEmail = params[1] as string;
    return { rows: [], rowCount: 1 };
  };
  const runQuery = (sql: string, params: unknown[] = []) => {
    state.statements.push(sql);
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 1 };
    if (sql.includes('SELECT id FROM email_otp_challenges')) {
      const challenge = state.challenge;
      const live =
        challenge &&
        challenge.emailHash === params[0] &&
        (challenge.expires_at as Date).getTime() > Date.now();
      return { rows: live ? [{ id: challenge.id }] : [], rowCount: live ? 1 : 0 };
    }
    if (sql.includes('FROM email_otp_challenges') && sql.includes('FOR UPDATE')) {
      const challenge = state.challenge;
      const match = challenge && challenge.id === params[0] && challenge.emailHash === params[1];
      return { rows: match ? [{ ...challenge }] : [], rowCount: match ? 1 : 0 };
    }
    if (sql.includes('DELETE FROM email_otp_challenges')) {
      if (state.challenge?.id !== params[0]) return { rows: [], rowCount: 0 };
      state.challenge = null;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE email_otp_challenges SET attempts')) {
      if (state.challenge) state.challenge.attempts = params[1];
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE users SET recovery_email = $2')) return storeRecoveryEmail(params);
    if (sql.includes('FROM users'))
      return {
        rows: [{ email: 'owner@example.test', email_verified_at: new Date() }],
        rowCount: 1,
      };
    return { rows: [], rowCount: 0 };
  };
  const connect = async () => {
    let transaction: ReturnType<typeof snapshot> | null = null;
    const savepoints = new Map<string, ReturnType<typeof snapshot>>();
    let aborted = false;
    return {
      query: async (sql: string, params: unknown[] = []) => {
        const statement = sql.trim();
        if (statement === 'BEGIN') {
          transaction = snapshot();
          savepoints.clear();
          aborted = false;
          state.statements.push(sql);
          return { rows: [], rowCount: 0 };
        }
        if (statement === 'COMMIT') {
          transaction = null;
          savepoints.clear();
          aborted = false;
          state.statements.push(sql);
          return { rows: [], rowCount: 0 };
        }
        if (statement === 'ROLLBACK') {
          if (transaction) restore(transaction);
          transaction = null;
          savepoints.clear();
          aborted = false;
          state.statements.push(sql);
          return { rows: [], rowCount: 0 };
        }
        const rollbackTo = /^ROLLBACK TO SAVEPOINT (\w+)$/.exec(statement);
        if (rollbackTo) {
          const saved = savepoints.get(rollbackTo[1]!);
          if (!saved) throw Object.assign(new Error('no such savepoint'), { code: '3B001' });
          restore(saved);
          aborted = false;
          state.statements.push(sql);
          return { rows: [], rowCount: 0 };
        }
        // Inside an aborted transaction Postgres refuses every other
        // statement until the transaction or a savepoint is rolled back.
        if (aborted)
          throw Object.assign(new Error('current transaction is aborted'), { code: '25P02' });
        const savepoint = /^SAVEPOINT (\w+)$/.exec(statement);
        if (savepoint) {
          savepoints.set(savepoint[1]!, snapshot());
          state.statements.push(sql);
          return { rows: [], rowCount: 0 };
        }
        const release = /^RELEASE SAVEPOINT (\w+)$/.exec(statement);
        if (release) {
          if (!savepoints.delete(release[1]!))
            throw Object.assign(new Error('no such savepoint'), { code: '3B001' });
          state.statements.push(sql);
          return { rows: [], rowCount: 0 };
        }
        try {
          return runQuery(sql, params);
        } catch (error) {
          if (transaction) aborted = true;
          throw error;
        }
      },
      release: () => undefined,
    };
  };
  const database = {
    pool: {
      connect,
      query: async (sql: string, params: unknown[] = []) => {
        if (sql.includes('token_hash') && sql.includes('access_expires_at > now()'))
          return { rows: [{ id: 'session', owner_id: ownerId }], rowCount: 1 };
        return runQuery(sql, params);
      },
    },
  } as unknown as Database;
  const notices: string[] = [];
  const app = await createApp(database, origin, async () => true, {
    emailOtp: {
      secret,
      provider: {
        send: async () => undefined,
        sendNotice: async (notice: { subject: string }) => {
          notices.push(notice.subject);
        },
      },
    },
  });
  const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
  assert.equal(session.json().authenticated, true);
  const headers = { cookie, origin, 'x-csrf-token': session.json().csrf as string };
  const verify = () =>
    app.inject({
      method: 'POST',
      url: '/api/account/recovery-email/verify',
      headers,
      payload: { email: recoveryAddress, code: otp.code },
    });
  return { app, state, notices, verify };
}

test('recovery-email verify refusal keeps the code usable for a retry', async () => {
  for (const mode of ['taken', 'unique-race'] as const) {
    const { app, state, notices, verify } = await recoveryVerifyApp(mode);
    try {
      const refused = await verify();
      assert.equal(refused.statusCode, 409, `${mode}: ${refused.body}`);
      assert.match(refused.body, /cannot be used for recovery/);
      assert.notEqual(state.challenge, null, `${mode}: challenge must survive the refusal`);
      assert.equal(state.recoveryEmail, null);
      assert.equal(notices.length, 0, 'no notice for a refused store');
      if (mode === 'unique-race') {
        // The 23505 aborts the transaction; only rolling back to a
        // savepoint taken before the update clears that state.
        const savepointAt = state.statements.findIndex((sql) => sql.trim().startsWith('SAVEPOINT'));
        const updateAt = state.statements.findIndex((sql) =>
          sql.includes('UPDATE users SET recovery_email = $2'),
        );
        const rollbackToAt = state.statements.findIndex((sql) =>
          sql.trim().startsWith('ROLLBACK TO SAVEPOINT'),
        );
        assert.ok(savepointAt >= 0 && updateAt > savepointAt, 'savepoint precedes the update');
        assert.ok(rollbackToAt > updateAt, 'unique race rolls back to the savepoint');
      }

      // Once the refusal cause is gone, the same code still works.
      state.mode = 'available';
      const retried = await verify();
      assert.equal(retried.statusCode, 200, `${mode}: ${retried.body}`);
      assert.deepEqual(retried.json(), { configured: true });
      assert.equal(state.challenge, null, 'accepted code is consumed exactly once');
      assert.equal(state.recoveryEmail, recoveryAddress);
      assert.equal(notices.length, 1);
      assert.match(notices[0]!, /Recovery address added/);
    } finally {
      await app.close();
    }
  }
});

test('recovery-email verify store failure keeps the code usable for a retry', async () => {
  const { app, state, notices, verify } = await recoveryVerifyApp('failing');
  try {
    const failed = await verify();
    assert.equal(failed.statusCode, 503, failed.body);
    assert.notEqual(state.challenge, null, 'challenge must survive the store failure');
    assert.equal(state.recoveryEmail, null);
    assert.equal(notices.length, 0, 'no notice for a failed store');

    state.mode = 'available';
    const retried = await verify();
    assert.equal(retried.statusCode, 200, retried.body);
    assert.deepEqual(retried.json(), { configured: true });
    assert.equal(state.challenge, null, 'accepted code is consumed exactly once');
    assert.equal(state.recoveryEmail, recoveryAddress);
    assert.equal(notices.length, 1);
    assert.match(notices[0]!, /Recovery address added/);
  } finally {
    await app.close();
  }
});

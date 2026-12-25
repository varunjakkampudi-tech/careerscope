import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AiGateway,
  createAiGatewayFromEnv,
  type AiEnabledConfig,
  type AiGateway as AiGatewayType,
  type Database,
} from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Bullet rewrite wiring (10.07) and AI quota/cost status (10.14):
 * POST /api/resume-builder/bullet-rewrite is authenticated, CSRF-checked and
 * rate-limited. The gateway is disabled by default, so the deterministic
 * suggestion is returned and no provider call is made; an enabled gateway is
 * only ever exercised here with a mock fetch, never a paid call.
 */

const origin = 'http://localhost:5280';
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const url = '/api/resume-builder/bullet-rewrite';

function fakeDatabase(
  initialUserSpentMicroUsd = 0,
  initialGlobalSpentMicroUsd = 0,
  failOnceSqlIncludes: string[] = [],
) {
  const pendingFailures = [...failOnceSqlIncludes];
  const queries: string[] = [];
  const userUsageInserts: unknown[][] = [];
  // Stateful counter modelling the atomic reserve/settle SQL: a
  // reservation only lands when it fits under the cap, settling applies
  // the (actual - reserved) delta.
  let userSpentMicroUsd = initialUserSpentMicroUsd;
  let globalSpentMicroUsd = initialGlobalSpentMicroUsd;
  const query = async (sql: string, params?: unknown[]) => {
    queries.push(sql);
    const failureIndex = pendingFailures.findIndex((fragment) => sql.includes(fragment));
    if (failureIndex >= 0) {
      pendingFailures.splice(failureIndex, 1);
      throw new Error('injected database failure');
    }
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (sql.includes('INSERT INTO ai_user_usage')) {
      userUsageInserts.push(params ?? []);
      const reserve = Number(params?.[2] ?? 0);
      const cap = Number(params?.[3] ?? 50_000);
      if (userSpentMicroUsd + reserve > cap) return { rows: [], rowCount: 0 };
      userSpentMicroUsd += reserve;
      return { rows: [{ spentMicroUsd: userSpentMicroUsd }], rowCount: 1 };
    }
    if (sql.includes('UPDATE ai_user_usage')) {
      userSpentMicroUsd = Math.max(
        0,
        userSpentMicroUsd + Number(params?.[2] ?? 0) - Number(params?.[3] ?? 0),
      );
      return { rows: [{ spentMicroUsd: userSpentMicroUsd }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO ai_budget_counter')) {
      const reserve = Number(params?.[0] ?? 0);
      const cap = Number(params?.[1] ?? 1_000_000);
      // recordAiGlobalSpend passes no cap param; it always lands (clamped).
      if (params?.[1] !== undefined && globalSpentMicroUsd + reserve > cap)
        return { rows: [], rowCount: 0 };
      globalSpentMicroUsd = Math.min(1_000_000, globalSpentMicroUsd + reserve);
      return { rows: [{ spentMicroUsd: globalSpentMicroUsd }], rowCount: 1 };
    }
    if (sql.includes('UPDATE ai_budget_counter')) {
      globalSpentMicroUsd = Math.max(
        0,
        globalSpentMicroUsd + Number(params?.[0] ?? 0) - Number(params?.[1] ?? 0),
      );
      return { rows: [{ spentMicroUsd: globalSpentMicroUsd }], rowCount: 1 };
    }
    if (sql.includes('FROM ai_budget_counter'))
      return { rows: [{ spentMicroUsd: globalSpentMicroUsd }], rowCount: 1 };
    if (sql.includes('FROM ai_user_usage'))
      return {
        rows: userSpentMicroUsd > 0 ? [{ spentMicroUsd: userSpentMicroUsd }] : [],
        rowCount: userSpentMicroUsd > 0 ? 1 : 0,
      };
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: { query, connect: async () => ({ query, release: () => undefined }) },
  } as unknown as Database;
  return {
    database,
    queries,
    userUsageInserts,
    globalSpent: () => globalSpentMicroUsd,
    userSpent: () => userSpentMicroUsd,
  };
}

async function authedApp(
  options: {
    aiGateway?: AiGatewayType;
    rateLimit?: (key: string, limit: number, seconds: number) => Promise<boolean>;
    userSpentMicroUsd?: number;
    globalSpentMicroUsd?: number;
    failOnceSqlIncludes?: string[];
  } = {},
) {
  const { database, queries, userUsageInserts, globalSpent, userSpent } = fakeDatabase(
    options.userSpentMicroUsd,
    options.globalSpentMicroUsd,
    options.failOnceSqlIncludes,
  );
  const app = await createApp(database, origin, options.rateLimit ?? (async () => true), {
    aiGateway: options.aiGateway,
  });
  const session = await app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { cookie: sessionCookie },
  });
  const headers = { cookie: sessionCookie, origin, 'x-csrf-token': session.json().csrf as string };
  return {
    app,
    headers,
    queries,
    userUsageInserts,
    globalSpent,
    userSpent,
    session: session.json(),
  };
}

test('disabled gateway returns deterministic suggestion, quota status and no provider call', async () => {
  let calls = 0;
  const gateway = createAiGatewayFromEnv(
    {},
    {
      fetchFn: async () => {
        calls += 1;
        return new Response(null, { status: 200 });
      },
    },
  );
  const { app, headers, queries, session } = await authedApp({ aiGateway: gateway });
  try {
    assert.equal(session.aiEnabled, false);
    const before = queries.length;
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: '- responsible for maintaining the billing API.' },
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.suggestion, 'Maintained the billing API');
    assert.equal(body.source, 'deterministic');
    assert.equal(body.fallbackReason, 'disabled');
    assert.deepEqual(body.changes, [
      'removed-bullet-marker',
      'strengthened-opener',
      'removed-trailing-full-stop',
    ]);
    assert.equal(body.requiresCandidateConfirmation, true);
    assert.equal(body.textStored, false);
    assert.deepEqual(body.ai, {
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
    });
    assert.equal(calls, 0);
    // No credential, model or owner detail ever reaches the candidate.
    assert.doesNotMatch(response.body, /apiKey|OPENROUTER|model|ownerId/i);
    // The route writes nothing: only the session lookup ran.
    assert.ok(queries.slice(before).every((sql) => !/INSERT|UPDATE|DELETE/i.test(sql)));
    assert.ok(queries.slice(before).every((sql) => !sql.includes('ai_user_usage')));
  } finally {
    await app.close();
  }
});

test('no injected gateway is disabled by default and never reads the environment', async () => {
  const { app, headers, session } = await authedApp();
  try {
    assert.equal(session.aiEnabled, false);
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'I developed payment retries for 3 services' },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().suggestion, 'Developed payment retries for 3 services');
    assert.equal(response.json().source, 'deterministic');
    assert.equal(response.json().fallbackReason, 'disabled');
    assert.equal(response.json().ai.requestCostMicroUsd, 0);
  } finally {
    await app.close();
  }
});

test('anonymous, CSRF-less and invalid bullet requests are refused', async () => {
  const { app, headers } = await authedApp();
  try {
    const anonymous = await app.inject({
      method: 'POST',
      url,
      headers: { origin },
      payload: { bullet: 'Built checkout flows' },
    });
    assert.equal(anonymous.statusCode, 401);
    const csrfLess = await app.inject({
      method: 'POST',
      url,
      headers: { cookie: sessionCookie, origin },
      payload: { bullet: 'Built checkout flows' },
    });
    assert.equal(csrfLess.statusCode, 403);
    for (const payload of [
      {},
      { bullet: '' },
      { bullet: '   ' },
      { bullet: 'x'.repeat(601) },
      { bullet: 42 },
      { bullet: 'Built checkout flows', extra: true },
    ]) {
      const refused = await app.inject({ method: 'POST', url, headers, payload });
      assert.equal(refused.statusCode, 400, JSON.stringify(payload).slice(0, 80));
    }
  } finally {
    await app.close();
  }
});

test('bullet rewrite is rate-limited per candidate', async () => {
  const seen: Array<[string, number, number]> = [];
  const { app, headers } = await authedApp({
    rateLimit: async (key, limit, seconds) => {
      seen.push([key, limit, seconds]);
      return !key.startsWith('bullet-rewrite:');
    },
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'Built checkout flows' },
    });
    assert.equal(response.statusCode, 429);
    assert.deepEqual(
      seen.filter(([key]) => key.startsWith('bullet-rewrite:')),
      [[`bullet-rewrite:${ownerId}`, 30, 60]],
    );
  } finally {
    await app.close();
  }
});

test('enabled gateway output that invents facts is rejected with cost and quota status', async () => {
  const config: AiEnabledConfig = {
    enabled: true,
    apiKey: 'test-only-key-0123456789',
    model: 'example/cheap-model',
    budgetMicroUsd: 1_000_000,
    spentSeedMicroUsd: 0,
    inputPriceMicroUsdPerMillionTokens: 100_000,
    outputPriceMicroUsdPerMillionTokens: 400_000,
    timeoutMs: 1_000,
    maxRetries: 0,
    maxOutputTokens: 256,
  };
  let sentBody: { provider?: unknown } = {};
  const gateway = new AiGateway(config, {
    fetchFn: async (_input, init) => {
      sentBody = JSON.parse(String(init.body)) as { provider?: unknown };
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Maintained billing API, cutting errors by 40%' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0001 },
        }),
        { status: 200 },
      );
    },
    sleep: async () => undefined,
  });
  const { app, headers, session, userUsageInserts } = await authedApp({ aiGateway: gateway });
  try {
    assert.equal(session.aiEnabled, true);
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'responsible for maintaining billing API' },
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    // Hallucination check: the invented 40% never reaches the candidate.
    assert.equal(body.suggestion, 'Maintained billing API');
    assert.equal(body.source, 'deterministic');
    assert.equal(body.fallbackReason, 'ai-output-rejected');
    assert.equal(body.ai.enabled, true);
    assert.equal(body.ai.state, 'enabled');
    assert.equal(body.ai.requestCostMicroUsd, 100);
    assert.equal(body.ai.quota.configuredCapMicroUsd, 1_000_000);
    assert.equal(body.ai.quota.spentMicroUsd, 100);
    assert.equal(body.ai.quota.remainingMicroUsd, 999_900);
    assert.deepEqual(body.ai.quota.userDaily, {
      capMicroUsd: 50_000,
      spentMicroUsd: 100,
      remainingMicroUsd: 49_900,
      scope: 'per-user-daily',
    });
    assert.equal(userUsageInserts.length, 1);
    assert.equal(userUsageInserts[0]?.[0], ownerId);
    // The insert reserves the estimated worst case before the call;
    // settling adjusts by delta to the 100 actual provider cost.
    assert.ok(Number(userUsageInserts[0]?.[2]) > 0);
    assert.equal(userUsageInserts[0]?.[3], 50_000);
    // Zero-data-retention routing is pinned on the provider request.
    assert.deepEqual(sentBody.provider, { zdr: true, data_collection: 'deny' });
    assert.doesNotMatch(response.body, /test-only-key|example\/cheap-model/);
  } finally {
    await app.close();
  }
});

test('exhausted per-user daily quota makes no provider call and falls back deterministically', async () => {
  const config: AiEnabledConfig = {
    enabled: true,
    apiKey: 'test-only-key-0123456789',
    model: 'example/cheap-model',
    budgetMicroUsd: 1_000_000,
    spentSeedMicroUsd: 0,
    inputPriceMicroUsdPerMillionTokens: 100_000,
    outputPriceMicroUsdPerMillionTokens: 400_000,
    timeoutMs: 1_000,
    maxRetries: 0,
    maxOutputTokens: 256,
  };
  let calls = 0;
  const gateway = new AiGateway(config, {
    fetchFn: async () => {
      calls += 1;
      return new Response(null, { status: 200 });
    },
    sleep: async () => undefined,
  });
  const { app, headers, userUsageInserts } = await authedApp({
    aiGateway: gateway,
    userSpentMicroUsd: 50_000,
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'responsible for maintaining billing API' },
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(calls, 0);
    assert.equal(body.source, 'deterministic');
    assert.equal(body.fallbackReason, 'budget-exhausted');
    assert.equal(body.ai.requestCostMicroUsd, 0);
    assert.deepEqual(body.ai.quota.userDaily, {
      capMicroUsd: 50_000,
      spentMicroUsd: 50_000,
      remainingMicroUsd: 0,
      scope: 'per-user-daily',
    });
    assert.equal(userUsageInserts.length, 1); // reservation attempted, did not fit
  } finally {
    await app.close();
  }
});

test('concurrent requests cannot collectively overspend the per-user daily quota', async () => {
  const config: AiEnabledConfig = {
    enabled: true,
    apiKey: 'test-only-key-0123456789',
    model: 'example/cheap-model',
    budgetMicroUsd: 1_000_000,
    spentSeedMicroUsd: 0,
    inputPriceMicroUsdPerMillionTokens: 100_000,
    outputPriceMicroUsdPerMillionTokens: 100_000,
    timeoutMs: 1_000,
    maxRetries: 0,
    maxOutputTokens: 256,
  };
  let calls = 0;
  const gateway = new AiGateway(config, {
    fetchFn: async () => {
      calls += 1;
      // Hold the provider call open so both requests overlap: with the
      // old read-check-record flow both would pass the quota check.
      await new Promise((resolve) => setTimeout(resolve, 25));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Maintained billing API' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.00001 },
        }),
        { status: 200 },
      );
    },
    sleep: async () => undefined,
  });
  // Worst case per request is ~29 micro-USD; 49,950 + 29 fits once only.
  const { app, headers } = await authedApp({ aiGateway: gateway, userSpentMicroUsd: 49_950 });
  try {
    const payload = { bullet: 'responsible for maintaining billing API' };
    const [first, second] = await Promise.all([
      app.inject({ method: 'POST', url, headers, payload }),
      app.inject({ method: 'POST', url, headers, payload }),
    ]);
    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);
    assert.equal(calls, 1);
    const reasons = [first.json().fallbackReason, second.json().fallbackReason];
    assert.equal(reasons.filter((reason) => reason === null).length, 1);
    assert.equal(reasons.filter((reason) => reason === 'budget-exhausted').length, 1);
  } finally {
    await app.close();
  }
});

test('a billed zero-price call still records the per-user daily quota', async () => {
  const config: AiEnabledConfig = {
    enabled: true,
    apiKey: 'test-only-key-0123456789',
    model: 'example/free-model:free',
    budgetMicroUsd: 1_000_000,
    spentSeedMicroUsd: 0,
    inputPriceMicroUsdPerMillionTokens: 0,
    outputPriceMicroUsdPerMillionTokens: 0,
    timeoutMs: 1_000,
    maxRetries: 0,
    maxOutputTokens: 256,
  };
  const gateway = new AiGateway(config, {
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Maintained billing API' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0001 },
        }),
        { status: 200 },
      ),
    sleep: async () => undefined,
  });
  const { app, headers } = await authedApp({ aiGateway: gateway });
  try {
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'responsible for maintaining billing API' },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().ai.requestCostMicroUsd, 100);
    assert.deepEqual(response.json().ai.quota.userDaily, {
      capMicroUsd: 50_000,
      spentMicroUsd: 100,
      remainingMicroUsd: 49_900,
      scope: 'per-user-daily',
    });
  } finally {
    await app.close();
  }
});

test('an exhausted daily quota stops even zero-price provider calls', async () => {
  // A :free model reserves nothing, but a billed call is recorded against
  // the quota afterwards; once that quota is exhausted the next request
  // must not make another provider call just because its worst case is 0.
  const config: AiEnabledConfig = {
    enabled: true,
    apiKey: 'test-only-key-0123456789',
    model: 'example/free-model:free',
    budgetMicroUsd: 1_000_000,
    spentSeedMicroUsd: 0,
    inputPriceMicroUsdPerMillionTokens: 0,
    outputPriceMicroUsdPerMillionTokens: 0,
    timeoutMs: 1_000,
    maxRetries: 0,
    maxOutputTokens: 256,
  };
  let calls = 0;
  const gateway = new AiGateway(config, {
    fetchFn: async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Maintained billing API' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0001 },
        }),
        { status: 200 },
      );
    },
    sleep: async () => undefined,
  });
  const { app, headers } = await authedApp({ aiGateway: gateway, userSpentMicroUsd: 50_000 });
  try {
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'responsible for maintaining billing API' },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(calls, 0);
    assert.equal(response.json().source, 'deterministic');
    assert.equal(response.json().fallbackReason, 'budget-exhausted');
    assert.equal(response.json().ai.requestCostMicroUsd, 0);
  } finally {
    await app.close();
  }
});

test('durable global cap stops provider calls after restart and refunds the per-user reservation', async () => {
  // The in-process ledger starts fresh (spentSeed 0, as after a restart),
  // but the durable counter already holds the full configured cap from
  // before the restart: no provider call may be made, and the per-user
  // reservation taken first must be refunded in full.
  const config: AiEnabledConfig = {
    enabled: true,
    apiKey: 'test-only-key-0123456789',
    model: 'example/cheap-model',
    budgetMicroUsd: 1_000_000,
    spentSeedMicroUsd: 0,
    inputPriceMicroUsdPerMillionTokens: 100_000,
    outputPriceMicroUsdPerMillionTokens: 100_000,
    timeoutMs: 1_000,
    maxRetries: 0,
    maxOutputTokens: 256,
  };
  let calls = 0;
  const gateway = new AiGateway(config, {
    fetchFn: async () => {
      calls += 1;
      return new Response(null, { status: 200 });
    },
    sleep: async () => undefined,
  });
  const { app, headers, globalSpent } = await authedApp({
    aiGateway: gateway,
    globalSpentMicroUsd: 1_000_000,
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'responsible for maintaining billing API' },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(calls, 0);
    assert.equal(response.json().fallbackReason, 'budget-exhausted');
    assert.equal(response.json().ai.quota.userDaily.spentMicroUsd, 0);
    assert.equal(globalSpent(), 1_000_000);
  } finally {
    await app.close();
  }
});

const settleFailureConfig: AiEnabledConfig = {
  enabled: true,
  apiKey: 'test-only-key-1234567890',
  model: 'example/cheap-model',
  budgetMicroUsd: 1_000_000,
  spentSeedMicroUsd: 0,
  inputPriceMicroUsdPerMillionTokens: 100_000,
  outputPriceMicroUsdPerMillionTokens: 400_000,
  timeoutMs: 1_000,
  maxRetries: 0,
  maxOutputTokens: 256,
};

function settleFailureGateway(calls: { count: number }) {
  return new AiGateway(settleFailureConfig, {
    fetchFn: async () => {
      calls.count += 1;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Maintained billing API' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0001 },
        }),
        { status: 200 },
      );
    },
    sleep: async () => undefined,
  });
}

test('a failed global reservation refunds the per-user reservation instead of leaking it (10.14)', async () => {
  const calls = { count: 0 };
  const { app, headers, userSpent, globalSpent } = await authedApp({
    aiGateway: settleFailureGateway(calls),
    failOnceSqlIncludes: ['INSERT INTO ai_budget_counter'],
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'responsible for maintaining billing API' },
    });
    // The database failure still surfaces, no provider call was made, and
    // the per-user reservation taken first is released in full.
    assert.equal(response.statusCode, 500);
    assert.equal(calls.count, 0);
    assert.equal(userSpent(), 0);
    assert.equal(globalSpent(), 0);
  } finally {
    await app.close();
  }
});

test('a failed per-user settle still settles the global reservation to the actual cost (10.14)', async () => {
  const calls = { count: 0 };
  const { app, headers, userSpent, globalSpent } = await authedApp({
    aiGateway: settleFailureGateway(calls),
    failOnceSqlIncludes: ['UPDATE ai_user_usage'],
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'responsible for maintaining billing API' },
    });
    // The provider call already happened and was billed 100 micro-USD:
    // the response is not lost, the global counter settles to the actual
    // cost, and the per-user counter keeps its reservation unsettled —
    // fail-closed, never a free retry.
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().ai.requestCostMicroUsd, 100);
    assert.equal(globalSpent(), 100);
    assert.ok(userSpent() > 0 && userSpent() !== 100);
  } finally {
    await app.close();
  }
});

test('a failed global settle still settles the per-user reservation to the actual cost (10.14)', async () => {
  const calls = { count: 0 };
  const { app, headers, userSpent, globalSpent } = await authedApp({
    aiGateway: settleFailureGateway(calls),
    failOnceSqlIncludes: ['UPDATE ai_budget_counter'],
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { bullet: 'responsible for maintaining billing API' },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().ai.requestCostMicroUsd, 100);
    assert.equal(userSpent(), 100);
    assert.ok(globalSpent() > 0 && globalSpent() !== 100);
  } finally {
    await app.close();
  }
});

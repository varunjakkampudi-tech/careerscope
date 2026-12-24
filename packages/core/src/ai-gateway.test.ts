import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AiBudgetLedger,
  AiGateway,
  createAiGatewayFromEnv,
  estimateAiAttemptCostMicroUsd,
  parseAiGatewayConfig,
  redactSensitiveText,
  type AiEnabledConfig,
  type AiGatewayLogEvent,
  type AiUsageRecord,
} from './ai-gateway.js';

const SYNTHETIC_KEY = 'test-key-0123456789abcdef';

function enabledConfig(overrides: Partial<AiEnabledConfig> = {}): AiEnabledConfig {
  return {
    enabled: true,
    apiKey: SYNTHETIC_KEY,
    model: 'example/cheap-model',
    budgetMicroUsd: 1_000_000,
    spentSeedMicroUsd: 0,
    // $0.10 / $0.40 per million tokens, in micro-USD.
    inputPriceMicroUsdPerMillionTokens: 100_000,
    outputPriceMicroUsdPerMillionTokens: 400_000,
    timeoutMs: 1_000,
    maxRetries: 1,
    maxOutputTokens: 256,
    ...overrides,
  };
}

function okResponse(body: Record<string, unknown> = {}): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: 'Rewritten bullet' } }],
      usage: { prompt_tokens: 42, completion_tokens: 7, cost: 0.0002 },
      ...body,
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

const request = { feature: 'bullet-rewrite', prompt: 'maintained the billing service' };

test('disabled by default: a present key alone never enables or calls', async () => {
  let calls = 0;
  const gateway = createAiGatewayFromEnv(
    { OPENROUTER_API_KEY: SYNTHETIC_KEY, AI_MODEL: 'example/cheap-model' },
    {
      fetchFn: async () => {
        calls += 1;
        return okResponse();
      },
    },
  );
  assert.equal(gateway.status().enabled, false);
  const result = await gateway.complete(request);
  assert.equal(result.status, 'fallback');
  assert.equal(result.status === 'fallback' && result.reason, 'disabled');
  assert.equal(calls, 0);
});

test('env config fails closed on any invalid setting, naming variables only', () => {
  const valid = {
    AI_GATEWAY_ENABLED: 'true',
    OPENROUTER_API_KEY: SYNTHETIC_KEY,
    AI_MODEL: 'example/cheap-model',
    AI_INPUT_PRICE_USD_PER_MILLION_TOKENS: '0.10',
    AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS: '0.40',
  };
  assert.equal(parseAiGatewayConfig(valid).enabled, true);
  const invalidCases: Array<[Record<string, string>, string]> = [
    [{ AI_GATEWAY_ENABLED: 'yes' }, 'AI_GATEWAY_ENABLED'],
    [{ ...valid, OPENROUTER_API_KEY: 'short' }, 'OPENROUTER_API_KEY'],
    [{ ...valid, AI_MODEL: 'bad model!' }, 'AI_MODEL'],
    [{ ...valid, AI_TOTAL_BUDGET_USD: '1.01' }, 'AI_TOTAL_BUDGET_USD'],
    [{ ...valid, AI_TOTAL_BUDGET_USD: '0' }, 'AI_TOTAL_BUDGET_USD'],
    [{ ...valid, AI_BUDGET_SPENT_USD: '2' }, 'AI_BUDGET_SPENT_USD'],
    [
      { ...valid, AI_INPUT_PRICE_USD_PER_MILLION_TOKENS: '' },
      'AI_INPUT_PRICE_USD_PER_MILLION_TOKENS',
    ],
    [
      { ...valid, AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS: '-1' },
      'AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS',
    ],
    [{ ...valid, AI_MAX_RETRIES: '9' }, 'AI_MAX_RETRIES'],
    [{ ...valid, AI_REQUEST_TIMEOUT_MS: '10' }, 'AI_REQUEST_TIMEOUT_MS'],
    [{ ...valid, AI_MAX_OUTPUT_TOKENS: '99999' }, 'AI_MAX_OUTPUT_TOKENS'],
  ];
  for (const [env, issue] of invalidCases) {
    const config = parseAiGatewayConfig(env);
    assert.equal(config.enabled, false, JSON.stringify(env));
    assert.equal(config.enabled === false && config.reason, 'invalid-config');
    assert.ok(config.enabled === false && config.issues.includes(issue), issue);
    assert.ok(!JSON.stringify(config).includes(SYNTHETIC_KEY));
  }
  // Missing prices and zero prices for a paid model both fail closed.
  const { AI_INPUT_PRICE_USD_PER_MILLION_TOKENS: _drop, ...missingPrice } = valid;
  assert.equal(parseAiGatewayConfig(missingPrice).enabled, false);
  assert.equal(
    parseAiGatewayConfig({
      ...valid,
      AI_INPUT_PRICE_USD_PER_MILLION_TOKENS: '0',
      AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS: '0',
    }).enabled,
    false,
  );
  // A zero price on only one side also fails closed: that side could still
  // be billed, so the reservation would understate the worst case.
  for (const zeroSide of [
    { AI_INPUT_PRICE_USD_PER_MILLION_TOKENS: '0' },
    { AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS: '0' },
  ]) {
    const config = parseAiGatewayConfig({ ...valid, ...zeroSide });
    assert.equal(config.enabled, false, JSON.stringify(zeroSide));
    assert.deepEqual(config.enabled === false ? config.issues : [], Object.keys(zeroSide));
  }
  // ...but a :free model may declare zero prices.
  assert.equal(
    parseAiGatewayConfig({
      ...valid,
      AI_MODEL: 'example/model:free',
      AI_INPUT_PRICE_USD_PER_MILLION_TOKENS: '0',
      AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS: '0',
    }).enabled,
    true,
  );
});

test('test environment without an injected fetch can never make a paid call', async () => {
  const env = {
    NODE_ENV: 'test',
    AI_GATEWAY_ENABLED: 'true',
    OPENROUTER_API_KEY: SYNTHETIC_KEY,
    AI_MODEL: 'example/cheap-model',
    AI_INPUT_PRICE_USD_PER_MILLION_TOKENS: '0.10',
    AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS: '0.40',
  };
  const guarded = createAiGatewayFromEnv(env);
  assert.equal(guarded.status().enabled, false);
  assert.deepEqual(guarded.status().issues, ['NODE_ENV']);
  let calls = 0;
  const mocked = createAiGatewayFromEnv(env, {
    fetchFn: async () => {
      calls += 1;
      return okResponse();
    },
  });
  assert.equal(mocked.status().enabled, true);
  assert.equal((await mocked.complete(request)).status, 'ok');
  assert.equal(calls, 1);
});

test('success pins ZDR/no-collection routing and settles provider cost', async () => {
  let url = '';
  let init: RequestInit | undefined;
  const logs: AiGatewayLogEvent[] = [];
  const usage: AiUsageRecord[] = [];
  const gateway = new AiGateway(enabledConfig(), {
    fetchFn: async (input, requestInit) => {
      url = input;
      init = requestInit;
      return okResponse();
    },
    logger: (event) => logs.push(event),
    onUsage: (record) => {
      usage.push(record);
    },
  });
  const result = await gateway.complete({
    ...request,
    prompt: 'email candidate@example.test about the billing service',
  });
  assert.equal(result.status, 'ok');
  assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(init?.method, 'POST');
  assert.equal(init?.redirect, 'error');
  assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + SYNTHETIC_KEY);
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
  assert.deepEqual(body.provider, { zdr: true, data_collection: 'deny' });
  assert.deepEqual(body.usage, { include: true });
  assert.equal(body.max_tokens, 256);
  assert.equal(body.stream, false);
  // $0.0002 provider cost settles as 200 micro-USD.
  assert.equal(result.usage.costMicroUsd, 200);
  assert.equal(result.usage.costSource, 'provider');
  assert.equal(result.usage.promptTokens, 42);
  assert.equal(gateway.status().budget?.spentMicroUsd, 200);
  assert.equal(usage.length, 1);
  // Default logs carry metadata only: no prompt, email, response or key.
  const logged = JSON.stringify(logs);
  assert.ok(!logged.includes('candidate@example.test'));
  assert.ok(!logged.includes('billing service'));
  assert.ok(!logged.includes('Rewritten bullet'));
  assert.ok(!logged.includes(SYNTHETIC_KEY));
  assert.equal(logs[0]?.promptPreview, undefined);
});

test('$1 cap: reservation that does not fit makes no request', async () => {
  let calls = 0;
  const gateway = new AiGateway(enabledConfig({ spentSeedMicroUsd: 999_999 }), {
    fetchFn: async () => {
      calls += 1;
      return okResponse();
    },
  });
  const result = await gateway.complete(request);
  assert.equal(result.status === 'fallback' && result.reason, 'budget-exhausted');
  assert.equal(calls, 0);
  // A lower configured budget is honoured the same way.
  const small = new AiGateway(enabledConfig({ budgetMicroUsd: 100 }), {
    fetchFn: async () => {
      calls += 1;
      return okResponse();
    },
  });
  assert.equal((await small.complete(request)).status, 'fallback');
  assert.equal(calls, 0);
});

test('concurrent calls cannot collectively reserve past the cap', async () => {
  let calls = 0;
  let release: (() => void) | undefined;
  // One attempt reserves ~106 micro-USD at these prices; a 150 budget fits
  // exactly one concurrent reservation.
  const gateway = new AiGateway(enabledConfig({ budgetMicroUsd: 150, maxRetries: 0 }), {
    fetchFn: async () => {
      calls += 1;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return okResponse();
    },
  });
  const first = gateway.complete(request);
  const second = await gateway.complete(request);
  assert.equal(second.status === 'fallback' && second.reason, 'budget-exhausted');
  release?.();
  assert.equal((await first).status, 'ok');
  assert.equal(calls, 1);
});

test('retryable 5xx retries within bounds and charges the possibly-billed attempt', async () => {
  let calls = 0;
  const sleeps: number[] = [];
  const gateway = new AiGateway(enabledConfig(), {
    fetchFn: async () => {
      calls += 1;
      return calls === 1 ? new Response(null, { status: 503 }) : okResponse();
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0,
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'ok');
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [250]);
  const estimate = estimateAiAttemptCostMicroUsd(enabledConfig(), '\n' + request.prompt, 256);
  assert.equal(result.usage.costMicroUsd, estimate + 200);
  assert.equal(result.usage.costSource, 'mixed');
});

test('429 exhausts retries uncharged; Retry-After is honoured but capped', async () => {
  const sleeps: number[] = [];
  const gateway = new AiGateway(enabledConfig({ maxRetries: 2 }), {
    fetchFn: async () => new Response(null, { status: 429, headers: { 'retry-after': '3600' } }),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  const result = await gateway.complete(request);
  assert.equal(result.status === 'fallback' && result.reason, 'unavailable');
  assert.equal(result.usage.attempts, 3);
  assert.equal(result.usage.costMicroUsd, 0);
  assert.equal(gateway.status().budget?.spentMicroUsd, 0);
  assert.deepEqual(sleeps, [5_000, 5_000]);
});

test('4xx does not retry; 402 maps to budget-exhausted; neither charges', async () => {
  for (const [status, reason] of [
    [400, 'provider-error'],
    [401, 'provider-error'],
    [402, 'budget-exhausted'],
  ] as const) {
    let calls = 0;
    const gateway = new AiGateway(enabledConfig(), {
      fetchFn: async () => {
        calls += 1;
        return new Response(null, { status });
      },
      sleep: async () => undefined,
    });
    const result = await gateway.complete(request);
    assert.equal(result.status === 'fallback' && result.reason, reason);
    assert.equal(calls, 1);
    assert.equal(gateway.status().budget?.spentMicroUsd, 0);
  }
});

test('timeout is bounded, falls back, and charges the estimate per attempt', async () => {
  const gateway = new AiGateway(enabledConfig({ timeoutMs: 20, maxRetries: 1 }), {
    fetchFn: (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      }),
    sleep: async () => undefined,
  });
  const result = await gateway.complete(request);
  assert.equal(result.status === 'fallback' && result.reason, 'timeout');
  assert.equal(result.usage.attempts, 2);
  const estimate = estimateAiAttemptCostMicroUsd(enabledConfig(), '\n' + request.prompt, 256);
  assert.equal(result.usage.costMicroUsd, estimate * 2);
  assert.equal(result.usage.costSource, 'estimate');
});

test('invalid provider responses fall back without retry and charge the estimate', async () => {
  for (const body of [
    'not json',
    JSON.stringify({ choices: [] }),
    JSON.stringify({ choices: [{ message: { content: '   ' } }] }),
    JSON.stringify({ error: { message: 'no zdr endpoint' } }),
  ]) {
    let calls = 0;
    const gateway = new AiGateway(enabledConfig(), {
      fetchFn: async () => {
        calls += 1;
        return new Response(body, { status: 200 });
      },
      sleep: async () => undefined,
    });
    const result = await gateway.complete(request);
    assert.equal(result.status === 'fallback' && result.reason, 'invalid-response');
    assert.equal(calls, 1);
    assert.ok(result.usage.costMicroUsd > 0);
  }
});

test('missing provider cost settles at the conservative estimate', async () => {
  const gateway = new AiGateway(enabledConfig(), {
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'Text' } }], usage: {} }), {
        status: 200,
      }),
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'ok');
  assert.equal(result.usage.costSource, 'estimate');
  assert.equal(
    result.usage.costMicroUsd,
    estimateAiAttemptCostMicroUsd(enabledConfig(), '\n' + request.prompt, 256),
  );
});

test('actual cost above the reservation is recorded honestly and then blocks', async () => {
  let calls = 0;
  const gateway = new AiGateway(enabledConfig({ budgetMicroUsd: 1_000, maxRetries: 0 }), {
    fetchFn: async () => {
      calls += 1;
      return okResponse({ usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.002 } });
    },
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'ok');
  assert.equal(gateway.status().budget?.spentMicroUsd, 2_000);
  const next = await gateway.complete(request);
  assert.equal(next.status === 'fallback' && next.reason, 'budget-exhausted');
  assert.equal(calls, 1);
});

test('invalid and oversized requests fall back before any call', async () => {
  let calls = 0;
  const gateway = new AiGateway(enabledConfig(), {
    fetchFn: async () => {
      calls += 1;
      return okResponse();
    },
  });
  assert.equal(
    (await gateway.complete({ feature: 'Bad Feature', prompt: 'x' })).status,
    'fallback',
  );
  const oversized = await gateway.complete({
    feature: 'bullet-rewrite',
    prompt: 'x'.repeat(8_001),
  });
  assert.equal(oversized.status === 'fallback' && oversized.reason, 'input-too-large');
  assert.equal(calls, 0);
});

test('opt-in previews are redacted; redaction masks PII and secrets', async () => {
  const logs: AiGatewayLogEvent[] = [];
  const gateway = new AiGateway(enabledConfig(), {
    fetchFn: async () => okResponse(),
    logger: (event) => logs.push(event),
    logContentPreview: true,
  });
  await gateway.complete({
    feature: 'bullet-rewrite',
    prompt: 'mail candidate@example.test or call +91 98765 43210 with Bearer abcdefghijklmnop',
  });
  const preview = logs[0]?.promptPreview ?? '';
  assert.ok(!preview.includes('candidate@example.test'));
  assert.ok(!preview.includes('98765'));
  assert.ok(!preview.includes('abcdefghijklmnop'));
  assert.match(preview, /\[email\]/);
  assert.equal(
    redactSensitiveText('see https://example.test/x?token=secretvalue now'),
    'see [url] now',
  );
});

test('ledger reserves, settles and blocks at the cap including zero-cost calls', () => {
  const ledger = new AiBudgetLedger(1_000, 900);
  const reservation = ledger.reserve(100);
  assert.notEqual(reservation, null);
  assert.equal(ledger.reserve(1), null);
  ledger.settle(reservation!, 40);
  assert.equal(ledger.spentMicroUsd, 940);
  assert.equal(ledger.remainingMicroUsd, 60);
  const full = new AiBudgetLedger(100, 100);
  assert.equal(full.reserve(0), null);
  assert.throws(() => new AiBudgetLedger(1_000_001), RangeError);
});

test('oversized provider body is refused while streaming, not buffered whole', async () => {
  let cancelled = false;
  const chunk = new TextEncoder().encode('x'.repeat(40_000));
  const gateway = new AiGateway(enabledConfig({ maxRetries: 0 }), {
    fetchFn: async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(chunk);
          },
          cancel() {
            cancelled = true;
          },
        }),
        { status: 200 },
      ),
    sleep: async () => undefined,
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'fallback');
  assert.equal(result.status === 'fallback' && result.reason, 'invalid-response');
  assert.equal(cancelled, true);
});

test('non-finite maxOutputTokens clamps to the configured cap, never NaN', async () => {
  const gateway = new AiGateway(enabledConfig(), {
    fetchFn: async () => okResponse(),
    sleep: async () => undefined,
  });
  const worst = gateway.worstCaseCostMicroUsd({ prompt: 'x', maxOutputTokens: Number.NaN });
  assert.ok(Number.isInteger(worst) && worst > 0);
  const result = await gateway.complete({ ...request, maxOutputTokens: Number.NaN });
  assert.equal(result.status, 'ok');
});

test('implausible provider cost never settles as zero/Infinity spend', async () => {
  const gateway = new AiGateway(enabledConfig({ maxRetries: 0 }), {
    fetchFn: async () =>
      okResponse({ usage: { prompt_tokens: 1e20, completion_tokens: 7, cost: 1e308 } }),
    sleep: async () => undefined,
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'ok');
  assert.ok(Number.isFinite(result.usage.costMicroUsd) && result.usage.costMicroUsd > 0);
  assert.equal(result.usage.promptTokens, null);
  const ledger = new AiBudgetLedger(1000, 0);
  const id = ledger.reserve(100)!;
  ledger.settle(id, Number.POSITIVE_INFINITY);
  assert.equal(ledger.spentMicroUsd, 100);
});

test('throwing sleep returns fallback and releases the reservation', async () => {
  const gateway = new AiGateway(enabledConfig(), {
    fetchFn: async () => new Response(null, { status: 500 }),
    sleep: async () => {
      throw new Error('sleep failed');
    },
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'fallback');
  const budget = gateway.status().budget!;
  assert.equal(budget.remainingMicroUsd + budget.spentMicroUsd, budget.capMicroUsd);
});

test('invalid settle amounts charge the reservation, only exact zero releases', () => {
  for (const actual of [-5, 0.5, Number.NaN]) {
    const ledger = new AiBudgetLedger(1_000, 0);
    const id = ledger.reserve(100)!;
    ledger.settle(id, actual);
    assert.equal(ledger.spentMicroUsd, 100, String(actual));
    assert.equal(ledger.reservedMicroUsd, 0);
  }
  const ledger = new AiBudgetLedger(1_000, 0);
  ledger.settle(ledger.reserve(100)!, 0);
  assert.equal(ledger.spentMicroUsd, 0);
});

test('truncated/filtered provider replies fall back instead of passing as output', async () => {
  for (const finishReason of ['length', 'content_filter', 'tool_calls', 'error']) {
    const gateway = new AiGateway(enabledConfig({ maxRetries: 0 }), {
      fetchFn: async () =>
        okResponse({
          choices: [{ message: { content: 'Partial bullet' }, finish_reason: finishReason }],
        }),
    });
    const result = await gateway.complete(request);
    assert.equal(result.status, 'fallback', finishReason);
    assert.equal(result.status === 'fallback' && result.reason, 'invalid-response');
    assert.ok(result.usage.costMicroUsd > 0, 'a billed attempt still settles');
  }
  const stopped = new AiGateway(enabledConfig({ maxRetries: 0 }), {
    fetchFn: async () =>
      okResponse({ choices: [{ message: { content: 'Done bullet' }, finish_reason: 'stop' }] }),
  });
  assert.equal((await stopped.complete(request)).status, 'ok');
});

test('Retry-After HTTP-date is honoured and broken clocks cannot throw', async () => {
  const sleeps: number[] = [];
  let calls = 0;
  const nowMs = Date.parse('2026-12-23T00:00:00Z');
  const gateway = new AiGateway(enabledConfig({ maxRetries: 1 }), {
    now: () => nowMs,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    fetchFn: async () => {
      calls += 1;
      if (calls === 1)
        return new Response(null, {
          status: 429,
          headers: { 'retry-after': new Date(nowMs + 2_000).toUTCString() },
        });
      return okResponse();
    },
  });
  assert.equal((await gateway.complete(request)).status, 'ok');
  assert.deepEqual(sleeps, [2_000]);
  const brokenClock = new AiGateway(enabledConfig({ maxRetries: 0 }), {
    now: () => Number.MAX_SAFE_INTEGER,
    random: () => Number.NaN,
    fetchFn: async () => okResponse(),
  });
  assert.equal((await brokenClock.complete(request)).status, 'ok');
});

test('a hand-built enabled config that bypasses env parsing still fails closed', async () => {
  let calls = 0;
  const fetchFn = async () => {
    calls += 1;
    return okResponse();
  };
  for (const overrides of [
    { inputPriceMicroUsdPerMillionTokens: 0 },
    { outputPriceMicroUsdPerMillionTokens: 0 },
    { budgetMicroUsd: 2_000_000 },
    { spentSeedMicroUsd: 2_000_000 },
    { maxRetries: 99 },
    { maxOutputTokens: 100_000 },
    { timeoutMs: 0 },
    { model: 'bad model!' },
    { apiKey: 'short' },
  ] as Array<Partial<AiEnabledConfig>>) {
    const gateway = new AiGateway(enabledConfig(overrides), { fetchFn });
    assert.equal(gateway.status().enabled, false, JSON.stringify(overrides));
    assert.equal(gateway.status().reason, 'invalid-config');
    const result = await gateway.complete(request);
    assert.equal(result.status === 'fallback' && result.reason, 'invalid-config');
  }
  assert.equal(calls, 0);
});

test('under-reported provider cost settles at the token-derived floor', async () => {
  const gateway = new AiGateway(enabledConfig({ maxRetries: 0 }), {
    fetchFn: async () =>
      okResponse({ usage: { prompt_tokens: 100_000, completion_tokens: 100_000, cost: 0 } }),
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'ok');
  // 100k tokens at $0.10/M + 100k at $0.40/M = 10,000 + 40,000 micro-USD,
  // never the reported zero.
  assert.equal(result.usage.costMicroUsd, 50_000);
  assert.equal(result.usage.costSource, 'estimate');
  assert.equal(gateway.status().budget?.spentMicroUsd, 50_000);
});

test('408 retries as possibly billed instead of a free final error', async () => {
  let calls = 0;
  const gateway = new AiGateway(enabledConfig({ maxRetries: 1 }), {
    fetchFn: async () => {
      calls += 1;
      return calls === 1 ? new Response(null, { status: 408 }) : okResponse();
    },
    sleep: async () => undefined,
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'ok');
  assert.equal(calls, 2);
  const estimate = estimateAiAttemptCostMicroUsd(enabledConfig(), '\n' + request.prompt, 256);
  assert.equal(result.usage.costMicroUsd, estimate + 200);
  assert.equal(result.usage.costSource, 'mixed');
});

test('preview redaction covers labelled credentials and short token shapes', () => {
  const redacted = redactSensitiveText(
    'password: hunter2 jwt ' +
      'eyJhbGciOiJIUzI1NiJ9' +
      '.eyJzdWIiOiIxIn0.signature slack xoxb-' +
      '1234567890',
  );
  assert.equal(redacted.includes('hunter2'), false);
  assert.equal(redacted.includes('eyJhbGciOiJIUzI1NiJ9'), false);
  assert.equal(redacted.includes('xoxb-' + '1234567890'), false);
  assert.equal(redactSensitiveText('hello world', Number.NaN), 'hello world');
});

test('a tokenless tiny reported cost settles at the estimate, never near-free', async () => {
  for (const usage of [
    { cost: 0.000001 },
    { prompt_tokens: 0, completion_tokens: 0, cost: 0.000001 },
    { prompt_tokens: 42, cost: 0.000001 },
  ]) {
    const gateway = new AiGateway(enabledConfig({ maxRetries: 0 }), {
      fetchFn: async () => okResponse({ usage }),
    });
    const result = await gateway.complete(request);
    assert.equal(result.status, 'ok');
    const estimate = estimateAiAttemptCostMicroUsd(enabledConfig(), '\n' + request.prompt, 256);
    assert.equal(result.usage.costMicroUsd, estimate, JSON.stringify(usage));
    assert.equal(result.usage.costSource, 'estimate');
  }
});

test('redacted previews never split a surrogate pair at the bound', () => {
  const preview = redactSensitiveText(`${'word '.repeat(23)}abcd\u{1f600} tail`, 120);
  assert.equal(preview, `${'word '.repeat(23)}abcd…`);
});

test('redactSensitiveText covers key-material and PIN assignments', () => {
  const redacted = redactSensitiveText(
    'encryptionKey=abc123 signing key: xyz masterKey=m userPin=1234',
  );
  for (const secret of ['abc123', 'xyz', 'masterKey=m', '1234'])
    assert.equal(redacted.includes(secret), false, secret);
});

test('preview redaction covers prose credential assignments', () => {
  const redacted = redactSensitiveText('password is hunter2secret and otp was 123456');
  assert.equal(redacted.includes('hunter2secret'), false);
  assert.equal(redacted.includes('123456'), false);
  assert.equal(redactSensitiveText('password is required'), 'password is required');
});

test('async usage-ledger failure alerts through the logger instead of vanishing', async () => {
  const logs: AiGatewayLogEvent[] = [];
  const gateway = new AiGateway(enabledConfig(), {
    fetchFn: async () => okResponse(),
    logger: (event) => logs.push(event),
    onUsage: async () => {
      throw new Error('ledger unavailable');
    },
  });
  const result = await gateway.complete(request);
  assert.equal(result.status, 'ok', 'accounting failure never breaks the feature');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(logs.length, 2);
  assert.equal(logs[0]?.usageCallbackFailed, undefined);
  assert.equal(logs[1]?.usageCallbackFailed, true);
  assert.equal(logs[1]?.costMicroUsd, result.usage.costMicroUsd);
});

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

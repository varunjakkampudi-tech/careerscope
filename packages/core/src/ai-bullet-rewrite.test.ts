import assert from 'node:assert/strict';
import test from 'node:test';
import { AiGateway, createAiGatewayFromEnv, type AiEnabledConfig } from './ai-gateway.js';
import {
  deterministicBulletRewrite,
  isAcceptableAiBullet,
  suggestBulletRewrite,
} from './ai-bullet-rewrite.js';

test('deterministic rewrite normalises form without inventing facts', () => {
  assert.deepEqual(deterministicBulletRewrite('- responsible for maintaining the billing API.'), {
    suggestion: 'Maintained the billing API',
    changes: ['removed-bullet-marker', 'strengthened-opener', 'removed-trailing-full-stop'],
  });
  assert.equal(
    deterministicBulletRewrite('I  developed   payment retries for 3 services').suggestion,
    'Developed payment retries for 3 services',
  );
  assert.equal(
    deterministicBulletRewrite('worked on internal tools').suggestion,
    'Worked on internal tools',
  );
  // Unknown gerund: opener is kept rather than guessed at.
  assert.equal(
    deterministicBulletRewrite('responsible for onboarding new engineers').suggestion,
    'Responsible for onboarding new engineers',
  );
  assert.equal(deterministicBulletRewrite('   ').suggestion, null);
  assert.equal(deterministicBulletRewrite('x'.repeat(601)).suggestion, null);
});

test('disabled gateway returns the deterministic suggestion', async () => {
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
  const result = await suggestBulletRewrite('responsible for testing the checkout flow', gateway);
  assert.deepEqual(result, {
    suggestion: 'Tested the checkout flow',
    source: 'deterministic',
    fallbackReason: 'disabled',
    changes: ['strengthened-opener'],
    costMicroUsd: 0,
  });
  assert.equal(calls, 0);
});

function enabledGateway(content: string, status = 200): AiGateway {
  const config: AiEnabledConfig = {
    enabled: true,
    apiKey: 'test-key-0123456789abcdef',
    model: 'example/cheap-model',
    budgetMicroUsd: 1_000_000,
    spentSeedMicroUsd: 0,
    inputPriceMicroUsdPerMillionTokens: 100_000,
    outputPriceMicroUsdPerMillionTokens: 400_000,
    timeoutMs: 1_000,
    maxRetries: 0,
    maxOutputTokens: 256,
  };
  return new AiGateway(config, {
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0001 },
        }),
        { status },
      ),
    sleep: async () => undefined,
  });
}

test('valid AI wording is used when the gateway is enabled', async () => {
  const gateway = enabledGateway('Maintained billing API serving 3 internal services');
  const result = await suggestBulletRewrite(
    'responsible for maintaining billing API for 3 internal services',
    gateway,
  );
  assert.equal(result.source, 'ai');
  assert.equal(result.suggestion, 'Maintained billing API serving 3 internal services');
  // Provider-reported US$0.0001 settles as 100 micro-USD.
  assert.equal(result.costMicroUsd, 100);
});

test('AI output that invents numbers or contact details is rejected', async () => {
  for (const content of [
    'Maintained billing API, cutting errors by 40%',
    'Maintained billing API\nContact candidate@example.test',
    'Maintained billing API, see https://example.test/profile',
  ]) {
    const result = await suggestBulletRewrite(
      'responsible for maintaining billing API',
      enabledGateway(content),
    );
    assert.equal(result.source, 'deterministic');
    assert.equal(result.fallbackReason, 'ai-output-rejected');
    assert.equal(result.suggestion, 'Maintained billing API');
    // The billed call is still accounted, even though its output was rejected.
    assert.equal(result.costMicroUsd, 100);
  }
  assert.equal(isAcceptableAiBullet('served 3 services', 'Served 3 services'), true);
  assert.equal(isAcceptableAiBullet('served services', 'Served 3 services'), false);
  // A missing source or candidate is never acceptable and never throws.
  assert.equal(isAcceptableAiBullet('', 'Built dashboard'), false);
  assert.equal(isAcceptableAiBullet(null as never, 'Built dashboard'), false);
  assert.equal(isAcceptableAiBullet('built dashboard', null as never), false);
  assert.equal(isAcceptableAiBullet('built dashboard', undefined as never), false);
});

test('provider failure falls back to deterministic wording', async () => {
  const result = await suggestBulletRewrite(
    'responsible for designing the search index',
    enabledGateway('', 503),
  );
  assert.equal(result.source, 'deterministic');
  assert.equal(result.fallbackReason, 'unavailable');
  assert.equal(result.suggestion, 'Designed the search index');
});

test('empty bullet yields no suggestion and no gateway call', async () => {
  const gateway = enabledGateway('anything');
  const result = await suggestBulletRewrite('  ', gateway);
  assert.equal(result.suggestion, null);
  assert.equal(result.source, 'deterministic');
});

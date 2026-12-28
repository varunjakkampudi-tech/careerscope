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
  // Copula/auxiliary openers keep their subject: stripping "I" there
  // mangles the sentence instead of normalising form.
  assert.equal(
    deterministicBulletRewrite('I am a frontend engineer with React experience').suggestion,
    'I am a frontend engineer with React experience',
  );
  assert.equal(
    deterministicBulletRewrite('I have led a team of 4 engineers').suggestion,
    'I have led a team of 4 engineers',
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

test('AI output that invents a multiplier or magnitude is rejected', async () => {
  // A bare source count does not support a multiplier claim on that count,
  // in any spelling of the suffix.
  for (const candidate of [
    'Improved report speed 10x',
    'Improved report speed 10×',
    'Improved report speed 10X',
    'Improved report speed 10 x',
    'Improved report speed ×10',
    'Improved report speed 10-fold',
    'Improved report speed 10 times',
    // Look-alike / zero-width spellings must not hide the suffix.
    'Improved report speed 10х',
    'Improved report speed 10\u200bx',
  ]) {
    assert.equal(isAcceptableAiBullet('improved report speed for 10 reports', candidate), false);
  }
  // A multiplier on a different number in the source supports nothing here.
  assert.equal(
    isAcceptableAiBullet(
      'improved report speed 5x across 10 reports',
      'Improved report speed 10x across 10 reports',
    ),
    false,
  );
  // Plural magnitude words must appear in the source themselves: neither a
  // bare count nor the singular form supports them.
  for (const [original, candidate] of [
    ['supported users', 'Supported thousands of users'],
    ['supported users', 'Supported hundreds of users'],
    ['supported 1000 users', 'Supported thousands of users'],
    ['supported a thousand users', 'Supported thousands of users'],
    ['supported hundreds of users', 'Supported thousands of users'],
    ['supported users', 'Supported thou\u200bsands of users'],
  ] as const) {
    assert.equal(isAcceptableAiBullet(original, candidate), false);
  }
  // The gateway path falls back to deterministic wording, not the invention.
  const result = await suggestBulletRewrite(
    'improved report speed for 10 reports',
    enabledGateway('Improved report speed 10x'),
  );
  assert.equal(result.source, 'deterministic');
  assert.equal(result.fallbackReason, 'ai-output-rejected');
});

test('multiplier and magnitude already in the source are preserved', () => {
  assert.equal(
    isAcceptableAiBullet('improved report speed 10x', 'Improved report speed 10x'),
    true,
  );
  // The x and × spellings of the same supported multiplier are equivalent.
  assert.equal(
    isAcceptableAiBullet('improved report speed 10×', 'Improved report speed 10x'),
    true,
  );
  assert.equal(
    isAcceptableAiBullet('improved report speed 10x', 'Improved report speed 10 times'),
    true,
  );
  // A supported multiplier swapped onto another subject still rejects:
  // subject binding lives in the evaluation, this path inherits it.
  assert.equal(
    isAcceptableAiBullet(
      'improved API speed 2x, improved dashboard speed 3x',
      'Improved API speed 3x, improved dashboard speed 2x',
    ),
    false,
  );
  // Percent/currency subject binding is inherited the same way.
  assert.equal(isAcceptableAiBullet('cut errors by 40%', 'Cut costs by 40%'), false);
  assert.equal(isAcceptableAiBullet('cut errors by 40%', 'Cut errors by 40%'), true);
  assert.equal(isAcceptableAiBullet('saved $500 on hosting', 'Saved $500 on support'), false);
  assert.equal(
    isAcceptableAiBullet('supported thousands of users', 'Supported thousands of users'),
    true,
  );
  assert.equal(
    isAcceptableAiBullet('supported hundreds of users', 'Supported hundreds of users'),
    true,
  );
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

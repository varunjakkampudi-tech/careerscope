import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAdminAiUsage } from './admin-ai-usage.js';
import { AiGateway, parseAiGatewayConfig } from './ai-gateway.js';

test('AI usage registry is disabled by default with no billing (16.17)', () => {
  const gateway = new AiGateway(parseAiGatewayConfig({}));
  const usage = buildAdminAiUsage({ status: gateway.status(), credentialConfigured: false });
  assert.equal(usage.gateway.enabled, false);
  assert.equal(usage.gateway.state, 'disabled');
  assert.equal(usage.gateway.mutable, false);
  // No provider/model identifiers while nothing is configured.
  assert.equal(usage.provider, null);
  assert.equal(usage.model, null);
  assert.equal(usage.credential.name, 'OPENROUTER_API_KEY');
  assert.equal(usage.credential.configured, false);
  // Recorded limits: US$1 hard cap and zero-data-retention routing.
  assert.equal(usage.limits.hardCapMicroUsd, 1_000_000);
  assert.equal(usage.limits.configuredCapMicroUsd, null);
  assert.equal(usage.limits.zeroDataRetentionRequired, true);
  assert.equal(usage.limits.dataCollection, 'deny');
  assert.equal(usage.ledger, null);
  assert.equal(usage.billing.configured, false);
  assert.equal(usage.billing.charges, 'none');
  assert.ok(usage.unknowns.length >= 3);
});

test('AI usage registry reports configured identifiers and ledger, never secrets (16.17)', () => {
  const gateway = new AiGateway(
    parseAiGatewayConfig({
      AI_GATEWAY_ENABLED: 'true',
      OPENROUTER_API_KEY: 'test-key-value-must-not-appear',
      AI_MODEL: 'example/model:free',
      AI_INPUT_PRICE_USD_PER_MILLION_TOKENS: '0',
      AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS: '0',
      AI_TOTAL_BUDGET_USD: '0.50',
      AI_BUDGET_SPENT_USD: '0.10',
    }),
  );
  const usage = buildAdminAiUsage({ status: gateway.status(), credentialConfigured: true });
  assert.equal(usage.gateway.state, 'enabled');
  assert.equal(usage.provider, 'openrouter');
  assert.equal(usage.model, 'example/model:free');
  assert.equal(usage.limits.configuredCapMicroUsd, 500_000);
  assert.deepEqual(usage.ledger, {
    scope: 'in-process',
    spentMicroUsd: 100_000,
    remainingMicroUsd: 400_000,
  });
  assert.equal(usage.billing.configured, false);
  const serialized = JSON.stringify(usage);
  assert.ok(!serialized.includes('test-key-value-must-not-appear'));
  assert.ok(!/apiKey|secret|password|token/i.test(serialized.replace('OPENROUTER_API_KEY', '')));
});

test('AI usage registry names invalid config and unwired state honestly (16.17)', () => {
  const invalid = buildAdminAiUsage({
    status: {
      enabled: false,
      reason: 'invalid-config',
      issues: ['AI_MODEL'],
      model: null,
      budget: null,
    },
    credentialConfigured: null,
  });
  assert.equal(invalid.gateway.state, 'invalid-config');
  assert.deepEqual(invalid.gateway.configIssues, ['AI_MODEL']);
  assert.equal(invalid.credential.configured, null);
  const unwired = buildAdminAiUsage({ status: null, credentialConfigured: null });
  assert.equal(unwired.gateway.state, 'not-wired');
  assert.equal(unwired.gateway.enabled, false);
  assert.equal(unwired.ledger, null);
});

test('AI usage registry re-bounds caller-supplied facts (16.17)', () => {
  const usage = buildAdminAiUsage({
    status: {
      enabled: true,
      reason: null,
      issues: ['AI_MODEL', 'sk-1234567890abcdef'],
      model: 'not a model!',
      budget: { capMicroUsd: 5_000_000, spentMicroUsd: -1, remainingMicroUsd: 5_000_000 },
    },
    credentialConfigured: true,
  });
  assert.equal(usage.limits.configuredCapMicroUsd, 1_000_000);
  assert.equal(usage.ledger, null);
  assert.equal(usage.model, null);
  assert.deepEqual(usage.gateway.configIssues, ['AI_MODEL']);
  assert.equal(JSON.stringify(usage).includes('sk-1234567890abcdef'), false);
});

test('AI usage registry rebuilds the durable ledger field by field', () => {
  const usage = buildAdminAiUsage({
    status: {
      enabled: true,
      reason: null,
      issues: [],
      model: 'example/model',
      budget: { capMicroUsd: 500_000, spentMicroUsd: 400_000, remainingMicroUsd: 900_000 },
    },
    credentialConfigured: 'yes' as never,
    durableLedger: {
      scope: 'durable',
      entries: -3,
      totalCostMicroUsd: -1,
      lastRecordedAt: 'not-a-timestamp',
      secret: 'must-not-appear',
    } as never,
  });
  // Remaining is clamped to what the cap leaves after spend.
  assert.equal(usage.ledger?.remainingMicroUsd, 100_000);
  assert.equal(usage.credential.configured, null);
  assert.deepEqual(usage.durableLedger, {
    scope: 'durable',
    entries: 0,
    totalCostMicroUsd: 1_000_000,
    lastRecordedAt: null,
  });
  assert.equal(JSON.stringify(usage).includes('must-not-appear'), false);
});

test('AI usage registry never echoes an impossible durable timestamp', () => {
  for (const lastRecordedAt of ['2026-02-30T00:00:00Z', '2026-01-01T24:00:00Z']) {
    const usage = buildAdminAiUsage({
      status: null,
      credentialConfigured: null,
      durableLedger: { scope: 'durable', entries: 1, totalCostMicroUsd: 5, lastRecordedAt },
    });
    assert.equal(usage.durableLedger?.lastRecordedAt, null, lastRecordedAt);
  }
  const usage = buildAdminAiUsage({
    status: null,
    credentialConfigured: null,
    durableLedger: {
      scope: 'durable',
      entries: 1,
      totalCostMicroUsd: 5,
      lastRecordedAt: '2026-02-28T23:59:59.123456+05:30',
    },
  });
  assert.equal(usage.durableLedger?.lastRecordedAt, '2026-02-28T23:59:59.123456+05:30');
});

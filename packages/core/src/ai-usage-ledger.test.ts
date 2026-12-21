import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiUsageRecord } from './ai-gateway.js';
import {
  aiUsageLedgerEntry,
  appendAiUsageLedger,
  readAiUsageLedgerSummary,
} from './ai-usage-ledger.js';

const settled: AiUsageRecord = {
  feature: 'bullet-rewrite',
  model: 'example/model',
  outcome: 'ok',
  attempts: 1,
  promptTokens: 120,
  completionTokens: 40,
  costMicroUsd: 250,
  costSource: 'provider',
  spentMicroUsd: 250,
  remainingMicroUsd: 999_750,
  at: '2026-12-21T00:00:00.000Z',
};

describe('durable AI usage ledger (10.14/16.17)', () => {
  it('records settled attempts with metadata only', () => {
    assert.deepEqual(aiUsageLedgerEntry(settled), {
      feature: 'bullet-rewrite',
      model: 'example/model',
      outcome: 'ok',
      attempts: 1,
      promptTokens: 120,
      completionTokens: 40,
      costMicroUsd: 250,
      costSource: 'provider',
      spentAfterMicroUsd: 250,
      remainingAfterMicroUsd: 999_750,
    });
  });

  it('never persists refused zero-attempt calls or malformed records', () => {
    assert.equal(aiUsageLedgerEntry({ ...settled, outcome: 'disabled', attempts: 0 }), null);
    assert.equal(aiUsageLedgerEntry({ ...settled, feature: 'Bad Feature!' }), null);
    assert.equal(aiUsageLedgerEntry({ ...settled, costMicroUsd: -1 }), null);
    assert.equal(aiUsageLedgerEntry({ ...settled, costMicroUsd: 1_000_001 }), null);
    assert.equal(aiUsageLedgerEntry({ ...settled, spentMicroUsd: 1.5 }), null);
  });

  it('appends through the injected query and reads durable totals', async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const query = async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('INSERT INTO ai_usage_ledger')) return { rows: [] };
      return {
        rows: [
          {
            entries: '3',
            totalCostMicroUsd: '750',
            lastRecordedAt: new Date('2026-12-21T01:00:00.000Z'),
          },
        ],
      };
    };
    assert.equal(await appendAiUsageLedger(query, 'id-1', settled), true);
    assert.equal(await appendAiUsageLedger(query, 'id-2', { ...settled, attempts: 0 }), false);
    assert.equal(calls.filter((call) => call.sql.includes('INSERT')).length, 1);
    assert.deepEqual(await readAiUsageLedgerSummary(query), {
      scope: 'durable',
      entries: 3,
      totalCostMicroUsd: 750,
      lastRecordedAt: '2026-12-21T01:00:00.000Z',
    });
  });
});

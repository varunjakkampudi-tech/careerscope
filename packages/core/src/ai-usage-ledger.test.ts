import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiUsageRecord } from './ai-gateway.js';
import {
  AI_USER_DAILY_QUOTA_MICRO_USD,
  aiUsageDay,
  aiUsageLedgerEntry,
  aiUserDailyQuota,
  appendAiUsageLedger,
  readAiUsageLedgerSummary,
  readAiUserDailySpend,
  recordAiUserDailySpend,
  reserveAiUserDailySpend,
  settleAiUserDailySpend,
  readAiGlobalSpend,
  recordAiGlobalSpend,
  reserveAiGlobalSpend,
  settleAiGlobalSpend,
  reconcileAiSettlement,
  readAiSettlementReconciliation,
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
    assert.equal(aiUsageLedgerEntry({ ...settled, spentMicroUsd: 1.5 }), null);
  });

  it('clamps an overspend to the cap instead of dropping the record', () => {
    // Provider-reported cost can beat the reservation; the durable row must
    // still show the cap was reached after a restart, not vanish.
    const entry = aiUsageLedgerEntry({
      ...settled,
      costMicroUsd: 1_250_000,
      spentMicroUsd: 1_250_000,
      remainingMicroUsd: 0,
    });
    assert.equal(entry?.costMicroUsd, 1_000_000);
    assert.equal(entry?.spentAfterMicroUsd, 1_000_000);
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

  it('per-user daily quota caps one account and fails closed on malformed spend', () => {
    assert.equal(AI_USER_DAILY_QUOTA_MICRO_USD, 50_000);
    assert.deepEqual(aiUserDailyQuota(0), {
      capMicroUsd: 50_000,
      spentMicroUsd: 0,
      remainingMicroUsd: 50_000,
      exhausted: false,
    });
    assert.equal(aiUserDailyQuota(49_999).exhausted, false);
    assert.deepEqual(aiUserDailyQuota(50_000), {
      capMicroUsd: 50_000,
      spentMicroUsd: 50_000,
      remainingMicroUsd: 0,
      exhausted: true,
    });
    assert.equal(aiUserDailyQuota(999_999).spentMicroUsd, 50_000);
    assert.equal(aiUserDailyQuota(-1).exhausted, true);
    assert.equal(aiUserDailyQuota(1.5).exhausted, true);
    assert.equal(aiUsageDay(new Date('2026-12-21T23:59:59.000Z')), '2026-12-21');
  });

  it('reads and records the owner-scoped daily counter, ignoring zero or malformed cost', async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const query = async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('INSERT INTO ai_user_usage')) return { rows: [{ spentMicroUsd: 350 }] };
      return { rows: [{ spentMicroUsd: 250 }] };
    };
    assert.equal(await readAiUserDailySpend(query, 'owner-1', '2026-12-21'), 250);
    assert.equal(await recordAiUserDailySpend(query, 'owner-1', '2026-12-21', 100), 350);
    assert.equal(await recordAiUserDailySpend(query, 'owner-1', '2026-12-21', 0), null);
    assert.equal(await recordAiUserDailySpend(query, 'owner-1', '2026-12-21', -5), null);
    // An overspend is clamped and recorded, so the quota still exhausts.
    assert.equal(await recordAiUserDailySpend(query, 'owner-1', '2026-12-21', 2_000_000), 350);
    assert.deepEqual(calls.at(-1)?.params, ['owner-1', '2026-12-21', 1_000_000]);
    assert.ok(calls.at(-1)?.sql.includes('LEAST(1000000'));
    assert.equal(calls.filter((call) => call.sql.includes('INSERT')).length, 2);
    assert.deepEqual(calls[0]?.params, ['owner-1', '2026-12-21']);
    assert.deepEqual(calls[1]?.params, ['owner-1', '2026-12-21', 100]);
    const empty = async () => ({ rows: [] });
    assert.equal(await readAiUserDailySpend(empty, 'owner-1', '2026-12-21'), 0);
    const malformed = async () => ({ rows: [{ spentMicroUsd: 'not-a-number' }] });
    assert.equal(
      await readAiUserDailySpend(malformed, 'owner-1', '2026-12-21'),
      AI_USER_DAILY_QUOTA_MICRO_USD,
    );
  });
  it('reserves atomically under the cap and settles by delta', async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    let spent = 49_950;
    const query = async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('INSERT INTO ai_user_usage')) {
        const reserve = Number(params?.[2]);
        const cap = Number(params?.[3]);
        if (spent + reserve > cap) return { rows: [] };
        spent += reserve;
        return { rows: [{ spentMicroUsd: spent }] };
      }
      if (sql.includes('UPDATE ai_user_usage')) {
        spent = Math.max(0, spent + Number(params?.[2]) - Number(params?.[3]));
        return { rows: [{ spentMicroUsd: spent }] };
      }
      return { rows: [] };
    };
    // Only one 40 micro-USD reservation fits under the 50,000 cap.
    assert.equal(await reserveAiUserDailySpend(query, 'owner-1', '2026-12-21', 40), 49_990);
    assert.equal(await reserveAiUserDailySpend(query, 'owner-1', '2026-12-21', 40), null);
    assert.ok(calls[0]?.sql.includes('WHERE ai_user_usage.spent_micro_usd'));
    // Settling refunds the unused part of the reservation.
    assert.equal(await settleAiUserDailySpend(query, 'owner-1', '2026-12-21', 40, 15), 49_965);
    // Malformed or over-cap reservations never reach the database.
    const before = calls.length;
    assert.equal(await reserveAiUserDailySpend(query, 'owner-1', '2026-12-21', 0), null);
    assert.equal(await reserveAiUserDailySpend(query, 'owner-1', '2026-12-21', 50_001), null);
    assert.equal(await settleAiUserDailySpend(query, 'owner-1', '2026-12-21', 40, -1), null);
    assert.equal(calls.length, before);
  });
});

describe('AI ledger fail-closed hardening', () => {
  it('refuses unknown cost sources and malformed usage days without querying', async () => {
    assert.equal(aiUsageLedgerEntry({ ...settled, costSource: 'bogus' as never }), null);
    let queried = false;
    const query = async () => {
      queried = true;
      return { rows: [{ spentMicroUsd: 0 }] };
    };
    for (const day of ['2026-02-30', '23-12-2026', 'not-a-day', '']) {
      assert.equal(
        await readAiUserDailySpend(query, 'owner-1', day),
        AI_USER_DAILY_QUOTA_MICRO_USD,
      );
      assert.equal(await recordAiUserDailySpend(query, 'owner-1', day, 100), null);
      assert.equal(await reserveAiUserDailySpend(query, 'owner-1', day, 100), null);
      assert.equal(await settleAiUserDailySpend(query, 'owner-1', day, 100, 50), null);
    }
    assert.equal(queried, false);
  });
  it('malformed durable aggregates never present spend as safely low', async () => {
    const summary = await readAiUsageLedgerSummary(async () => ({
      rows: [{ entries: 'bogus', totalCostMicroUsd: 'bogus', lastRecordedAt: null }],
    }));
    assert.equal(summary.entries, 0);
    assert.equal(summary.totalCostMicroUsd, 1_000_000);
  });
});

describe('AI ledger reservation settlement bounds', () => {
  it('an over-quota settle claim never refunds other reservations', async () => {
    let queried = false;
    const query = async () => {
      queried = true;
      return { rows: [{ spentMicroUsd: 0 }] };
    };
    // A reservation above the daily quota can never have been taken, so
    // settling it must not apply a huge negative delta to the counter.
    assert.equal(await settleAiUserDailySpend(query, 'owner-1', '2026-12-21', 1_000_000, 0), null);
    assert.equal(await settleAiUserDailySpend(query, '', '2026-12-21', 40, 0), null);
    assert.equal(await reserveAiUserDailySpend(query, '', '2026-12-21', 40), null);
    assert.equal(
      await readAiUserDailySpend(query, '', '2026-12-21'),
      AI_USER_DAILY_QUOTA_MICRO_USD,
    );
    assert.equal(queried, false);
    // An unreadable clock yields no quota day, and quota reads fail closed.
    assert.equal(aiUsageDay(new Date(Number.NaN)), '');
    assert.equal(
      await readAiUserDailySpend(query, 'owner-1', aiUsageDay(new Date(Number.NaN))),
      AI_USER_DAILY_QUOTA_MICRO_USD,
    );
    assert.equal(queried, false);
  });

  it('a malformed durable timestamp is never echoed as a fact', async () => {
    const summary = await readAiUsageLedgerSummary(async () => ({
      rows: [{ entries: '2', totalCostMicroUsd: '500', lastRecordedAt: 'yesterday-ish' }],
    }));
    assert.equal(summary.entries, 2);
    assert.equal(summary.totalCostMicroUsd, 500);
    assert.equal(summary.lastRecordedAt, null);
  });
});

describe('ai usage ledger malformed-record hardening', () => {
  it('a missing or malformed record records nothing instead of throwing', () => {
    assert.equal(aiUsageLedgerEntry(null as never), null);
    assert.equal(aiUsageLedgerEntry(undefined as never), null);
    // A numeric feature must not coerce through the pattern test.
    assert.equal(aiUsageLedgerEntry({ ...settled, feature: 123 as never }), null);
    assert.notEqual(aiUsageLedgerEntry(settled), null);
  });

  it('an impossible durable timestamp is never echoed as a fact', async () => {
    for (const lastRecordedAt of [
      '2026-02-30T00:00:00Z',
      '2026-04-31T12:00:00+05:30',
      '2026-01-01T24:00:00Z',
      '2026-01-01T00:00:00+99:99',
    ]) {
      const summary = await readAiUsageLedgerSummary(async () => ({
        rows: [{ entries: '1', totalCostMicroUsd: '5', lastRecordedAt }],
      }));
      assert.equal(summary.lastRecordedAt, null, lastRecordedAt);
    }
    const summary = await readAiUsageLedgerSummary(async () => ({
      rows: [{ entries: '1', totalCostMicroUsd: '5', lastRecordedAt: '2024-02-29T00:00:00Z' }],
    }));
    assert.equal(summary.lastRecordedAt, '2024-02-29T00:00:00Z');
  });
});

describe('durable global AI budget counter (10.14)', () => {
  it('reserves atomically under the cap across processes and settles by delta', async () => {
    // Two "processes" share one counter: only the reservations that fit
    // under the cap land, exactly like the per-user quota.
    let spent = 999_950;
    const calls: string[] = [];
    const query = async (sql: string, params?: unknown[]) => {
      calls.push(sql);
      if (sql.includes('INSERT INTO ai_budget_counter')) {
        const reserve = Number(params?.[0]);
        const cap = Number(params?.[1] ?? 1_000_000);
        if (params?.[1] !== undefined && spent + reserve > cap) return { rows: [] };
        spent = Math.min(1_000_000, spent + reserve);
        return { rows: [{ spentMicroUsd: spent }] };
      }
      if (sql.includes('UPDATE ai_budget_counter')) {
        spent = Math.max(0, spent + Number(params?.[0]) - Number(params?.[1]));
        return { rows: [{ spentMicroUsd: spent }] };
      }
      return { rows: [{ spentMicroUsd: spent }] };
    };
    assert.equal(await reserveAiGlobalSpend(query, 1_000_000, 40), 999_990);
    assert.equal(await reserveAiGlobalSpend(query, 1_000_000, 40), null);
    assert.ok(calls[0]?.includes('WHERE ai_budget_counter.spent_micro_usd'));
    assert.equal(await settleAiGlobalSpend(query, 40, 15), 999_965);
    assert.equal(await readAiGlobalSpend(query), 999_965);
    // Billed zero-price cost still records; zero/malformed never queries.
    assert.equal(await recordAiGlobalSpend(query, 100), 1_000_000);
    const before = calls.length;
    assert.equal(await recordAiGlobalSpend(query, 0), null);
    assert.equal(await reserveAiGlobalSpend(query, 1_000_000, 0), null);
    assert.equal(await reserveAiGlobalSpend(query, 100, 101), null);
    assert.equal(await reserveAiGlobalSpend(query, 2_000_000, 10), null);
    assert.equal(await settleAiGlobalSpend(query, 40, -1), null);
    assert.equal(calls.length, before);
    // A malformed counter reads as the hard cap, never as low spend.
    assert.equal(
      await readAiGlobalSpend(async () => ({ rows: [{ spentMicroUsd: 'x' }] })),
      1_000_000,
    );
    assert.equal(await readAiGlobalSpend(async () => ({ rows: [] })), 0);
  });
});

describe('AI settlement reconciliation and alerts', () => {
  const now = new Date('2026-12-25T00:00:00.000Z');
  it('reconciled totals raise no alert', () => {
    const result = reconcileAiSettlement(
      { ledgerEntries: 2, ledgerTotalMicroUsd: 500, counterSpentMicroUsd: 500 },
      now,
    );
    assert.equal(result.status, 'reconciled');
    assert.equal(result.driftMicroUsd, 0);
    assert.deepEqual(result.alerts, []);
  });
  it('ledger ahead of counter is a critical alert', () => {
    const result = reconcileAiSettlement(
      { ledgerEntries: 2, ledgerTotalMicroUsd: 700, counterSpentMicroUsd: 500 },
      now,
    );
    assert.equal(result.status, 'ledger-ahead');
    assert.equal(result.driftMicroUsd, -200);
    assert.equal(result.alerts[0]?.code, 'ledger-ahead-of-counter');
    assert.equal(result.alerts[0]?.severity, 'critical');
  });
  it('fresh counter-ahead drift warns as possibly in flight; stale drift is critical', () => {
    const fresh = reconcileAiSettlement(
      {
        ledgerEntries: 1,
        ledgerTotalMicroUsd: 100,
        counterSpentMicroUsd: 300,
        counterUpdatedAt: '2026-12-24T23:59:00.000Z',
      },
      now,
    );
    assert.equal(fresh.alerts[0]?.code, 'counter-ahead-in-flight');
    assert.equal(fresh.alerts[0]?.severity, 'warning');
    const stale = reconcileAiSettlement(
      {
        ledgerEntries: 1,
        ledgerTotalMicroUsd: 100,
        counterSpentMicroUsd: 300,
        counterUpdatedAt: '2026-12-24T20:00:00.000Z',
      },
      now,
    );
    assert.equal(stale.alerts[0]?.code, 'counter-ahead-stale');
    assert.equal(stale.alerts[0]?.severity, 'critical');
  });
  it('missing counter is unknown and critical, never reconciled', async () => {
    const result = await readAiSettlementReconciliation(
      async () => ({
        rows: [
          {
            ledgerEntries: '3',
            ledgerTotalMicroUsd: '900',
            counterSpentMicroUsd: null,
            counterSettledAttempts: null,
            counterUpdatedAt: null,
          },
        ],
      }),
      now,
    );
    assert.equal(result.status, 'unknown');
    assert.equal(result.driftMicroUsd, null);
    assert.equal(result.alerts[0]?.code, 'counter-missing');
  });
  it('reads ledger and counter together from one query', async () => {
    let sql = '';
    const result = await readAiSettlementReconciliation(async (querySql) => {
      sql = querySql;
      return {
        rows: [
          {
            ledgerEntries: '2',
            ledgerTotalMicroUsd: '500',
            counterSpentMicroUsd: 500,
            counterSettledAttempts: 2,
            counterUpdatedAt: new Date('2026-12-24T23:00:00.000Z'),
          },
        ],
      };
    }, now);
    assert.ok(sql.includes('ai_usage_ledger') && sql.includes('ai_budget_counter'));
    assert.equal(result.status, 'reconciled');
    assert.equal(result.counterUpdatedAt, '2026-12-24T23:00:00.000Z');
  });
});

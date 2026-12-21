/**
 * Durable AI usage ledger (10.14/16.17): append-only rows for every settled
 * gateway attempt, so spend survives restarts and is visible across
 * processes. Rows carry metadata only — feature, model, outcome, attempts,
 * token counts and cost in integer micro-USD. Prompt/response text and
 * account identifiers never enter the ledger. The gateway stays disabled
 * by default; with no settled attempt nothing is written, and this module
 * never activates a provider or makes a paid call.
 */

import type { AiUsageRecord } from './ai-gateway.js';

export interface AiUsageLedgerEntry {
  feature: string;
  model: string | null;
  outcome: string;
  attempts: number;
  promptTokens: number | null;
  completionTokens: number | null;
  costMicroUsd: number;
  costSource: AiUsageRecord['costSource'];
  spentAfterMicroUsd: number;
  remainingAfterMicroUsd: number;
}

export interface AiUsageLedgerSummary {
  scope: 'durable';
  entries: number;
  totalCostMicroUsd: number;
  lastRecordedAt: string | null;
}

const FEATURE_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const OUTCOMES = new Set([
  'ok',
  'disabled',
  'invalid-config',
  'invalid-request',
  'input-too-large',
  'budget-exhausted',
  'unavailable',
  'timeout',
  'provider-error',
  'invalid-response',
]);

function boundedCount(value: number | null): number | null {
  if (value === null) return null;
  return Number.isInteger(value) && value >= 0 && value <= 10_000_000 ? value : null;
}

function boundedMicroUsd(value: number): number | null {
  return Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : null;
}

/**
 * Validates a gateway usage record into a ledger entry, or null when there
 * is nothing durable to record: refused calls that never reached a provider
 * (zero attempts) and malformed records are not persisted, so the ledger
 * can never overstate or invent spend.
 */
export function aiUsageLedgerEntry(record: AiUsageRecord): AiUsageLedgerEntry | null {
  if (!FEATURE_PATTERN.test(record.feature)) return null;
  if (!OUTCOMES.has(record.outcome)) return null;
  if (!Number.isInteger(record.attempts) || record.attempts < 1 || record.attempts > 10)
    return null;
  const costMicroUsd = boundedMicroUsd(record.costMicroUsd);
  const spentAfterMicroUsd = boundedMicroUsd(record.spentMicroUsd);
  const remainingAfterMicroUsd = boundedMicroUsd(record.remainingMicroUsd);
  if (costMicroUsd === null || spentAfterMicroUsd === null || remainingAfterMicroUsd === null)
    return null;
  const model =
    typeof record.model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._~:/-]{0,127}$/.test(record.model)
      ? record.model
      : null;
  return {
    feature: record.feature,
    model,
    outcome: record.outcome,
    attempts: record.attempts,
    promptTokens: boundedCount(record.promptTokens),
    completionTokens: boundedCount(record.completionTokens),
    costMicroUsd,
    costSource: record.costSource,
    spentAfterMicroUsd,
    remainingAfterMicroUsd,
  };
}

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;

/** Appends one settled usage record; returns false when nothing was recorded. */
export async function appendAiUsageLedger(
  query: Query,
  id: string,
  record: AiUsageRecord,
): Promise<boolean> {
  const entry = aiUsageLedgerEntry(record);
  if (!entry) return false;
  await query(
    `INSERT INTO ai_usage_ledger
       (id, feature, model, outcome, attempts, prompt_tokens, completion_tokens,
        cost_micro_usd, cost_source, spent_after_micro_usd, remaining_after_micro_usd)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      id,
      entry.feature,
      entry.model,
      entry.outcome,
      entry.attempts,
      entry.promptTokens,
      entry.completionTokens,
      entry.costMicroUsd,
      entry.costSource,
      entry.spentAfterMicroUsd,
      entry.remainingAfterMicroUsd,
    ],
  );
  return true;
}

/** Aggregate durable totals across every process that wrote to the ledger. */
export async function readAiUsageLedgerSummary(query: Query): Promise<AiUsageLedgerSummary> {
  const result = await query(
    `SELECT count(*)::text AS entries,
            COALESCE(sum(cost_micro_usd), 0)::text AS "totalCostMicroUsd",
            max(created_at) AS "lastRecordedAt"
     FROM ai_usage_ledger`,
  );
  const row = result.rows[0] ?? {};
  const last = row.lastRecordedAt;
  return {
    scope: 'durable',
    entries: Number(row.entries ?? 0),
    totalCostMicroUsd: Number(row.totalCostMicroUsd ?? 0),
    lastRecordedAt:
      last instanceof Date ? last.toISOString() : typeof last === 'string' ? last : null,
  };
}

/**
 * Per-user daily AI quota (10.14): one account may spend at most this much
 * of the US$1 total hard cap per UTC day, so a single account can never
 * exhaust the shared budget. The durable ledger above stays
 * account-free; the per-user counter lives in its own owner-scoped table
 * (cascade-deleted with the account) and stores cost and attempt counts
 * only — never prompt or response text.
 */
export const AI_USER_DAILY_QUOTA_MICRO_USD = 50_000;

export interface AiUserDailyQuota {
  capMicroUsd: number;
  spentMicroUsd: number;
  remainingMicroUsd: number;
  exhausted: boolean;
}

/** Quota state for a day's recorded spend; malformed spend fails closed. */
export function aiUserDailyQuota(spentMicroUsd: number): AiUserDailyQuota {
  const spent =
    Number.isInteger(spentMicroUsd) && spentMicroUsd >= 0
      ? Math.min(spentMicroUsd, AI_USER_DAILY_QUOTA_MICRO_USD)
      : AI_USER_DAILY_QUOTA_MICRO_USD;
  return {
    capMicroUsd: AI_USER_DAILY_QUOTA_MICRO_USD,
    spentMicroUsd: spent,
    remainingMicroUsd: AI_USER_DAILY_QUOTA_MICRO_USD - spent,
    exhausted: spent >= AI_USER_DAILY_QUOTA_MICRO_USD,
  };
}

/** UTC day key (`YYYY-MM-DD`) for the per-user quota window. */
export function aiUsageDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** Recorded spend for one account on one day; 0 when no row exists. */
export async function readAiUserDailySpend(
  query: Query,
  ownerId: string,
  day: string,
): Promise<number> {
  const result = await query(
    `SELECT spent_micro_usd AS "spentMicroUsd" FROM ai_user_usage
     WHERE owner_id = $1 AND usage_day = $2::date`,
    [ownerId, day],
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? 0);
  return Number.isInteger(spent) && spent >= 0 ? spent : AI_USER_DAILY_QUOTA_MICRO_USD;
}

/**
 * Adds one settled request's cost to the account's day counter and
 * returns the new total. Zero-cost and malformed costs record nothing.
 */
export async function recordAiUserDailySpend(
  query: Query,
  ownerId: string,
  day: string,
  costMicroUsd: number,
): Promise<number | null> {
  if (!Number.isInteger(costMicroUsd) || costMicroUsd <= 0 || costMicroUsd > 1_000_000) return null;
  const result = await query(
    `INSERT INTO ai_user_usage (owner_id, usage_day, spent_micro_usd, settled_attempts)
     VALUES ($1, $2::date, $3, 1)
     ON CONFLICT (owner_id, usage_day) DO UPDATE SET
       spent_micro_usd = ai_user_usage.spent_micro_usd + EXCLUDED.spent_micro_usd,
       settled_attempts = ai_user_usage.settled_attempts + 1,
       updated_at = now()
     RETURNING spent_micro_usd AS "spentMicroUsd"`,
    [ownerId, day, costMicroUsd],
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? Number.NaN);
  return Number.isInteger(spent) && spent >= 0 ? spent : null;
}

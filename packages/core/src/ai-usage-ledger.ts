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
const COST_SOURCES = new Set(['provider', 'estimate', 'mixed', 'none']);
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
  if (!Number.isInteger(value) || value < 0) return null;
  // A settled actual can exceed the US$1 cap when provider-reported cost
  // beats the reservation (wrong price config). Clamp to the cap instead of
  // dropping the row: dropping it would erase exactly the overspend the
  // durable ledger exists to survive a restart, and the table constraint
  // bounds every column at the same ceiling.
  return Math.min(value, 1_000_000);
}

/**
 * Validates a gateway usage record into a ledger entry, or null when there
 * is nothing durable to record: refused calls that never reached a provider
 * (zero attempts) and malformed records are not persisted, so the ledger
 * can never overstate or invent spend.
 */
export function aiUsageLedgerEntry(record: AiUsageRecord): AiUsageLedgerEntry | null {
  // A missing or non-object record is malformed, not an exception: the
  // caller records settled usage on a best-effort path and must never
  // fail the feature because accounting received nothing usable. The
  // feature must be a string in its own right — the pattern test would
  // otherwise coerce a number like 123 into a passing feature name.
  if (!record || typeof record !== 'object') return null;
  if (typeof record.feature !== 'string' || !FEATURE_PATTERN.test(record.feature)) return null;
  if (!OUTCOMES.has(record.outcome)) return null;
  // An unknown cost source would fail the table check at insert time and
  // lose the whole row; refuse it here as malformed instead.
  if (!COST_SOURCES.has(record.costSource)) return null;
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

/**
 * Whether `value` is a real ISO timestamp, not merely ISO-shaped.
 * `Date.parse` alone rolls impossible components over (`2026-02-30`
 * becomes 2 March, `T24:00` the next day), so a malformed stored value
 * would be echoed as a fact; the calendar components must round-trip.
 */
export function isAiUsageTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (hour > 23 || minute > 59 || second > 59) return false;
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return false;
  const offset = match[8]!;
  if (offset !== 'Z') {
    const digits = offset.slice(1).replace(':', '');
    const offsetHour = Number(digits.slice(0, 2));
    const offsetMinute = Number(digits.slice(2));
    if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0))
      return false;
  }
  return Number.isFinite(Date.parse(value));
}

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;

/** Appends one settled usage record; returns false when nothing was recorded. */
export async function appendAiUsageLedger(
  query: Query,
  id: string,
  record: AiUsageRecord,
): Promise<boolean> {
  if (typeof id !== 'string' || id.trim() === '') return false;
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
  const entries = Number(row.entries ?? 0);
  const totalCostMicroUsd = Number(row.totalCostMicroUsd ?? 0);
  return {
    scope: 'durable',
    // Malformed aggregates read as unknown-zero entries but a reached cap
    // for cost, so a broken read never presents spend as safely low.
    entries: Number.isSafeInteger(entries) && entries >= 0 ? entries : 0,
    totalCostMicroUsd:
      Number.isSafeInteger(totalCostMicroUsd) && totalCostMicroUsd >= 0
        ? totalCostMicroUsd
        : 1_000_000,
    // A string timestamp is echoed only when it is a real ISO instant;
    // anything else in that column is malformed, not a fact to present.
    lastRecordedAt:
      last instanceof Date && Number.isFinite(last.getTime())
        ? last.toISOString()
        : isAiUsageTimestamp(last)
          ? last
          : null,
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
  // An unreadable clock yields no day at all; every quota function below
  // refuses a malformed day, so the quota fails closed instead of throwing.
  if (!(at instanceof Date) || !Number.isFinite(at.getTime())) return '';
  return at.toISOString().slice(0, 10);
}

function validOwnerId(ownerId: string): boolean {
  return typeof ownerId === 'string' && ownerId.trim() !== '';
}

/** Whether `day` is a real calendar day in `YYYY-MM-DD` form. */
function isAiUsageDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && aiUsageDay(parsed) === day;
}

/** Recorded spend for one account on one day; 0 when no row exists. */
export async function readAiUserDailySpend(
  query: Query,
  ownerId: string,
  day: string,
): Promise<number> {
  // A malformed day (or owner) cannot be read honestly; fail closed.
  if (!validOwnerId(ownerId) || !isAiUsageDay(day)) return AI_USER_DAILY_QUOTA_MICRO_USD;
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
  if (!validOwnerId(ownerId) || !isAiUsageDay(day)) return null;
  if (!Number.isInteger(costMicroUsd) || costMicroUsd <= 0) return null;
  // Clamp like the durable ledger: an overspend must still exhaust the
  // account's quota, and the table constraint caps the stored total.
  const boundedCostMicroUsd = Math.min(costMicroUsd, 1_000_000);
  const result = await query(
    `INSERT INTO ai_user_usage (owner_id, usage_day, spent_micro_usd, settled_attempts)
     VALUES ($1, $2::date, $3, 1)
     ON CONFLICT (owner_id, usage_day) DO UPDATE SET
       spent_micro_usd = LEAST(1000000, ai_user_usage.spent_micro_usd + EXCLUDED.spent_micro_usd),
       settled_attempts = ai_user_usage.settled_attempts + 1,
       updated_at = now()
     RETURNING spent_micro_usd AS "spentMicroUsd"`,
    [ownerId, day, boundedCostMicroUsd],
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? Number.NaN);
  return Number.isInteger(spent) && spent >= 0 ? spent : null;
}

/**
 * Atomically reserves a request's worst-case cost against the account's
 * daily quota before any provider call. The reservation is added to the
 * same spent counter in one conditional upsert, so concurrent requests
 * cannot each pass a read-only check and collectively overspend the
 * quota: exactly the requests that fit under the cap get a row back.
 * Returns the counter after reserving (settled spend plus in-flight
 * reservations), or null when the reservation does not fit — including a
 * single request whose worst case exceeds the whole daily quota.
 * A reservation that is never settled (process crash mid-call) stays
 * counted for the day: fail-closed, never a free retry.
 */
export async function reserveAiUserDailySpend(
  query: Query,
  ownerId: string,
  day: string,
  reserveMicroUsd: number,
): Promise<number | null> {
  if (!validOwnerId(ownerId) || !isAiUsageDay(day)) return null;
  if (
    !Number.isInteger(reserveMicroUsd) ||
    reserveMicroUsd <= 0 ||
    reserveMicroUsd > AI_USER_DAILY_QUOTA_MICRO_USD
  )
    return null;
  const result = await query(
    `INSERT INTO ai_user_usage (owner_id, usage_day, spent_micro_usd, settled_attempts)
     VALUES ($1, $2::date, $3, 0)
     ON CONFLICT (owner_id, usage_day) DO UPDATE SET
       spent_micro_usd = ai_user_usage.spent_micro_usd + EXCLUDED.spent_micro_usd,
       updated_at = now()
     WHERE ai_user_usage.spent_micro_usd + EXCLUDED.spent_micro_usd <= $4
     RETURNING spent_micro_usd AS "spentMicroUsd"`,
    [ownerId, day, reserveMicroUsd, AI_USER_DAILY_QUOTA_MICRO_USD],
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? Number.NaN);
  return Number.isInteger(spent) && spent >= 0 ? spent : null;
}

/**
 * Settles a reservation taken by reserveAiUserDailySpend: the counter is
 * adjusted by (actual − reserved) in one atomic update, refunding the
 * unused part or recording an actual that beat the estimate. Concurrent
 * reservations/settlements commute because each applies only its own
 * delta. Returns the counter after settling, or null when there is no
 * counter row to settle against.
 */
export async function settleAiUserDailySpend(
  query: Query,
  ownerId: string,
  day: string,
  reserveMicroUsd: number,
  actualCostMicroUsd: number,
): Promise<number | null> {
  if (!validOwnerId(ownerId) || !isAiUsageDay(day)) return null;
  // A reservation can never have exceeded the daily quota (the reserve
  // path refuses it), so a larger settle claim is a caller bug: applying
  // its delta would refund other requests' live reservations and reopen
  // the quota. Refuse it without touching the counter.
  if (
    !Number.isInteger(reserveMicroUsd) ||
    reserveMicroUsd <= 0 ||
    reserveMicroUsd > AI_USER_DAILY_QUOTA_MICRO_USD
  )
    return null;
  if (!Number.isInteger(actualCostMicroUsd) || actualCostMicroUsd < 0) return null;
  const actual = Math.min(actualCostMicroUsd, 1_000_000);
  const result = await query(
    `UPDATE ai_user_usage SET
       spent_micro_usd = LEAST(1000000, GREATEST(0, spent_micro_usd + $3 - $4)),
       settled_attempts = settled_attempts + CASE WHEN $3 > 0 THEN 1 ELSE 0 END,
       updated_at = now()
     WHERE owner_id = $1 AND usage_day = $2::date
     RETURNING spent_micro_usd AS "spentMicroUsd"`,
    [ownerId, day, actual, reserveMicroUsd],
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? Number.NaN);
  return Number.isInteger(spent) && spent >= 0 ? spent : null;
}

/**
 * Durable global budget counter (10.14): the shared configured cap (at most
 * the US$1 hard cap) enforced in PostgreSQL, not only in one process's
 * memory. The append-only ledger above records settled attempts, but on its
 * own it enforced nothing: a restart reset the in-process ledger to its
 * manual env seed and a second API process each held its own budget, so
 * concurrent processes or a restart could collectively overspend the cap.
 * This singleton counter is seeded from the ledger total by migration 0040
 * and then reserved/settled atomically exactly like the per-user daily
 * quota, so the cap survives restarts and holds across processes. A
 * reservation never settled (crash mid-call) stays counted: fail-closed.
 */
export async function readAiGlobalSpend(query: Query): Promise<number> {
  const result = await query(
    `SELECT spent_micro_usd AS "spentMicroUsd" FROM ai_budget_counter WHERE id = 1`,
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? 0);
  // A malformed counter reads as the hard cap, never as safely low spend.
  return Number.isInteger(spent) && spent >= 0 ? spent : 1_000_000;
}

/**
 * Atomically reserves a request's worst-case cost against the global cap
 * before any provider call. Returns the counter after reserving, or null
 * when the reservation does not fit under `capMicroUsd` — including a
 * single request whose worst case exceeds the whole cap.
 */
export async function reserveAiGlobalSpend(
  query: Query,
  capMicroUsd: number,
  reserveMicroUsd: number,
): Promise<number | null> {
  if (!Number.isInteger(capMicroUsd) || capMicroUsd <= 0 || capMicroUsd > 1_000_000) return null;
  if (!Number.isInteger(reserveMicroUsd) || reserveMicroUsd <= 0 || reserveMicroUsd > capMicroUsd)
    return null;
  const result = await query(
    `INSERT INTO ai_budget_counter (id, spent_micro_usd, settled_attempts)
     VALUES (1, $1, 0)
     ON CONFLICT (id) DO UPDATE SET
       spent_micro_usd = ai_budget_counter.spent_micro_usd + EXCLUDED.spent_micro_usd,
       updated_at = now()
     WHERE ai_budget_counter.spent_micro_usd + EXCLUDED.spent_micro_usd <= $2
     RETURNING spent_micro_usd AS "spentMicroUsd"`,
    [reserveMicroUsd, capMicroUsd],
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? Number.NaN);
  return Number.isInteger(spent) && spent >= 0 ? spent : null;
}

/**
 * Settles a global reservation by its (actual − reserved) delta in one
 * atomic update; concurrent reservations/settlements commute. Returns the
 * counter after settling, or null when there is no counter row.
 */
export async function settleAiGlobalSpend(
  query: Query,
  reserveMicroUsd: number,
  actualCostMicroUsd: number,
): Promise<number | null> {
  if (!Number.isInteger(reserveMicroUsd) || reserveMicroUsd <= 0 || reserveMicroUsd > 1_000_000)
    return null;
  if (!Number.isInteger(actualCostMicroUsd) || actualCostMicroUsd < 0) return null;
  const actual = Math.min(actualCostMicroUsd, 1_000_000);
  const result = await query(
    `UPDATE ai_budget_counter SET
       spent_micro_usd = LEAST(1000000, GREATEST(0, spent_micro_usd + $1 - $2)),
       settled_attempts = settled_attempts + CASE WHEN $1 > 0 THEN 1 ELSE 0 END,
       updated_at = now()
     WHERE id = 1
     RETURNING spent_micro_usd AS "spentMicroUsd"`,
    [actual, reserveMicroUsd],
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? Number.NaN);
  return Number.isInteger(spent) && spent >= 0 ? spent : null;
}

/**
 * Records a billed cost that reserved nothing (zero-price model reporting a
 * charge) against the global counter, so repeated billed calls still count
 * toward the cap. Zero/malformed costs record nothing.
 */
export async function recordAiGlobalSpend(
  query: Query,
  costMicroUsd: number,
): Promise<number | null> {
  if (!Number.isInteger(costMicroUsd) || costMicroUsd <= 0) return null;
  const bounded = Math.min(costMicroUsd, 1_000_000);
  const result = await query(
    `INSERT INTO ai_budget_counter (id, spent_micro_usd, settled_attempts)
     VALUES (1, $1, 1)
     ON CONFLICT (id) DO UPDATE SET
       spent_micro_usd = LEAST(1000000, ai_budget_counter.spent_micro_usd + EXCLUDED.spent_micro_usd),
       settled_attempts = ai_budget_counter.settled_attempts + 1,
       updated_at = now()
     RETURNING spent_micro_usd AS "spentMicroUsd"`,
    [bounded],
  );
  const spent = Number(result.rows[0]?.spentMicroUsd ?? Number.NaN);
  return Number.isInteger(spent) && spent >= 0 ? spent : null;
}

/**
 * Settlement reconciliation: the durable ledger (append-only settled
 * attempts) and the global budget counter (reservations settled by delta,
 * seeded from the ledger by migration 0040) must agree once nothing is in
 * flight. Counter ahead of ledger is expected only while a reservation is
 * in flight; counter behind ledger means a settled attempt reached the
 * ledger without the counter, so the cap could be overspent. This module
 * only reports and alerts — it never rewrites either total, because
 * silently "fixing" spend would hide exactly the failure it detects.
 */
export interface AiSettlementAlert {
  code:
    | 'ledger-ahead-of-counter'
    | 'counter-ahead-stale'
    | 'counter-ahead-in-flight'
    | 'counter-missing'
    | 'cap-reached';
  severity: 'critical' | 'warning';
  message: string;
}

export interface AiSettlementReconciliation {
  status: 'reconciled' | 'counter-ahead' | 'ledger-ahead' | 'unknown';
  ledgerEntries: number;
  ledgerTotalMicroUsd: number;
  /** Null when the counter row is missing or malformed. */
  counterSpentMicroUsd: number | null;
  counterSettledAttempts: number | null;
  counterUpdatedAt: string | null;
  /** counter − ledger; null when the counter is unknown. */
  driftMicroUsd: number | null;
  alerts: AiSettlementAlert[];
}

/** A counter-ahead drift older than this is not an in-flight reservation. */
export const AI_SETTLEMENT_STALE_MS = 15 * 60 * 1000;

export function reconcileAiSettlement(
  input: {
    ledgerEntries: number;
    ledgerTotalMicroUsd: number;
    counterSpentMicroUsd: number | null;
    counterSettledAttempts?: number | null;
    counterUpdatedAt?: string | null;
  },
  now: Date = new Date(),
): AiSettlementReconciliation {
  const ledgerEntries =
    Number.isSafeInteger(input.ledgerEntries) && input.ledgerEntries >= 0 ? input.ledgerEntries : 0;
  const ledgerTotalMicroUsd =
    Number.isSafeInteger(input.ledgerTotalMicroUsd) && input.ledgerTotalMicroUsd >= 0
      ? input.ledgerTotalMicroUsd
      : 1_000_000;
  const counterSpentMicroUsd =
    typeof input.counterSpentMicroUsd === 'number' &&
    Number.isInteger(input.counterSpentMicroUsd) &&
    input.counterSpentMicroUsd >= 0
      ? Math.min(input.counterSpentMicroUsd, 1_000_000)
      : null;
  const counterSettledAttempts =
    typeof input.counterSettledAttempts === 'number' &&
    Number.isInteger(input.counterSettledAttempts) &&
    input.counterSettledAttempts >= 0
      ? input.counterSettledAttempts
      : null;
  const counterUpdatedAt = isAiUsageTimestamp(input.counterUpdatedAt)
    ? input.counterUpdatedAt
    : null;
  const alerts: AiSettlementAlert[] = [];
  if (counterSpentMicroUsd === null) {
    alerts.push({
      code: 'counter-missing',
      severity: 'critical',
      message:
        'AI budget counter is missing or malformed; settlement cannot be reconciled and spend must be treated as at the cap.',
    });
    return {
      status: 'unknown',
      ledgerEntries,
      ledgerTotalMicroUsd,
      counterSpentMicroUsd,
      counterSettledAttempts,
      counterUpdatedAt,
      driftMicroUsd: null,
      alerts,
    };
  }
  const driftMicroUsd = counterSpentMicroUsd - ledgerTotalMicroUsd;
  if (driftMicroUsd < 0) {
    alerts.push({
      code: 'ledger-ahead-of-counter',
      severity: 'critical',
      message:
        'Settled AI spend in the durable ledger exceeds the budget counter; a settlement missed the counter and the cap may be overspent. Do not enable further AI calls until reconciled manually.',
    });
  } else if (driftMicroUsd > 0) {
    const updatedMs = counterUpdatedAt ? Date.parse(counterUpdatedAt) : Number.NaN;
    const stale =
      !Number.isFinite(updatedMs) ||
      !Number.isFinite(now.getTime()) ||
      now.getTime() - updatedMs > AI_SETTLEMENT_STALE_MS;
    alerts.push(
      stale
        ? {
            code: 'counter-ahead-stale',
            severity: 'critical',
            message:
              'AI budget counter is ahead of the durable ledger with no recent counter update; a reservation was likely orphaned by a crash or a ledger append failed. The drift stays counted (fail-closed) until reconciled manually.',
          }
        : {
            code: 'counter-ahead-in-flight',
            severity: 'warning',
            message:
              'AI budget counter is ahead of the durable ledger; this is expected only while a reservation is in flight. Recheck after it settles.',
          },
    );
  }
  if (counterSpentMicroUsd >= 1_000_000) {
    alerts.push({
      code: 'cap-reached',
      severity: 'warning',
      message: 'AI spend has reached the US$1 hard cap; further AI calls are blocked.',
    });
  }
  return {
    status:
      driftMicroUsd === 0 ? 'reconciled' : driftMicroUsd > 0 ? 'counter-ahead' : 'ledger-ahead',
    ledgerEntries,
    ledgerTotalMicroUsd,
    counterSpentMicroUsd,
    counterSettledAttempts,
    counterUpdatedAt,
    driftMicroUsd,
    alerts,
  };
}

/** Reads ledger totals and the global counter in one query and reconciles them. */
export async function readAiSettlementReconciliation(
  query: Query,
  now: Date = new Date(),
): Promise<AiSettlementReconciliation> {
  const result = await query(
    `SELECT (SELECT count(*)::text FROM ai_usage_ledger) AS "ledgerEntries",
            (SELECT COALESCE(sum(cost_micro_usd), 0)::text FROM ai_usage_ledger)
              AS "ledgerTotalMicroUsd",
            counter.spent_micro_usd AS "counterSpentMicroUsd",
            counter.settled_attempts AS "counterSettledAttempts",
            counter.updated_at AS "counterUpdatedAt"
     FROM (SELECT 1 AS singleton) seed
     LEFT JOIN ai_budget_counter counter ON counter.id = seed.singleton`,
  );
  const row = result.rows[0] ?? {};
  const updated = row.counterUpdatedAt;
  return reconcileAiSettlement(
    {
      ledgerEntries: Number(row.ledgerEntries ?? Number.NaN),
      ledgerTotalMicroUsd: Number(row.ledgerTotalMicroUsd ?? Number.NaN),
      counterSpentMicroUsd:
        row.counterSpentMicroUsd === null || row.counterSpentMicroUsd === undefined
          ? null
          : Number(row.counterSpentMicroUsd),
      counterSettledAttempts:
        row.counterSettledAttempts === null || row.counterSettledAttempts === undefined
          ? null
          : Number(row.counterSettledAttempts),
      counterUpdatedAt:
        updated instanceof Date && Number.isFinite(updated.getTime())
          ? updated.toISOString()
          : typeof updated === 'string'
            ? updated
            : null,
    },
    now,
  );
}

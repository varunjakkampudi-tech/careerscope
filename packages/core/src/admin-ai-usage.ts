/**
 * Admin AI usage/billing registry (16.17), read-only. It reports the AI
 * gateway posture from configuration facts the caller supplies — enabled or
 * disabled, provider/model identifiers only when a gateway is actually
 * configured, the recorded US$1 hard cap and zero-data-retention routing
 * requirement, and the in-process budget ledger when one exists.
 * Credential values never enter this module (a configured boolean only).
 * Billing is explicitly not configured: no charges are made or shown, and
 * nothing here activates a provider or makes a paid call. Activation
 * remains gated behind permitted-use evidence and the approved OpenRouter
 * $1/ZDR constraints, outside this view.
 */

import { AI_GATEWAY_HARD_CAP_MICRO_USD, type AiGateway } from './ai-gateway.js';
import {
  isAiUsageTimestamp,
  reconcileAiSettlement,
  type AiSettlementReconciliation,
  type AiUsageLedgerSummary,
} from './ai-usage-ledger.js';

/** The secret-free status shape `AiGateway.status()` already returns. */
export type AiGatewayStatus = ReturnType<AiGateway['status']>;

export interface AdminAiUsageInput {
  /** Gateway status from the running process; null when none is wired. */
  status: AiGatewayStatus | null;
  /** Whether the provider credential is configured; boolean only. */
  credentialConfigured: boolean | null;
  /** Durable ledger totals across processes; null when not read. */
  durableLedger?: AiUsageLedgerSummary | null;
  /** Ledger-vs-counter settlement reconciliation; null when not read. */
  settlementReconciliation?: AiSettlementReconciliation | null;
}

export interface AdminAiUsage {
  gateway: {
    enabled: boolean;
    state: 'enabled' | 'disabled' | 'invalid-config' | 'not-wired';
    /** Names of misconfigured settings only, never values. */
    configIssues: string[];
    /** Always false: this view cannot enable or activate anything. */
    mutable: false;
  };
  /** Provider identifier, only when a gateway is actually configured. */
  provider: string | null;
  /** Model identifier, only when a gateway is actually configured. */
  model: string | null;
  credential: {
    /** Credential name only — the value is never exposed. */
    name: 'OPENROUTER_API_KEY';
    configured: boolean | null;
  };
  limits: {
    /** Recorded hard ceiling: US$1 total. Configuration cannot raise it. */
    hardCapMicroUsd: number;
    /** Configured cap when enabled; null while disabled/not wired. */
    configuredCapMicroUsd: number | null;
    /** Routing requirement enforced by the gateway on every request. */
    zeroDataRetentionRequired: true;
    dataCollection: 'deny';
  };
  /** In-process ledger of this API process; null when no gateway runs. */
  ledger: {
    scope: 'in-process';
    spentMicroUsd: number;
    remainingMicroUsd: number;
  } | null;
  /** Append-only durable ledger totals; null when the caller did not read them. */
  durableLedger: AiUsageLedgerSummary | null;
  /**
   * Settlement reconciliation between the durable ledger and the global
   * budget counter, with operator alerts on drift. Report-only: nothing
   * here rewrites spend or activates a provider.
   */
  settlementReconciliation: AiSettlementReconciliation | null;
  billing: {
    configured: false;
    charges: 'none';
    note: string;
  };
  unknowns: string[];
}

/** Builds the read-only admin AI usage registry from caller-supplied facts. */
export function buildAdminAiUsage(input: AdminAiUsageInput): AdminAiUsage {
  const status = input.status;
  const enabled = status?.enabled === true;
  // Caller-supplied facts are re-bounded here: a miswired status must
  // never present a cap above the hard ceiling, negative spend, a
  // secret-shaped config issue or a non-identifier model.
  const boundedMicroUsd = (value: number | undefined): number | null =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0
      ? Math.min(value, AI_GATEWAY_HARD_CAP_MICRO_USD)
      : null;
  const configuredCapMicroUsd = enabled ? boundedMicroUsd(status.budget?.capMicroUsd) : null;
  const spentMicroUsd = enabled ? boundedMicroUsd(status.budget?.spentMicroUsd) : null;
  const rawRemainingMicroUsd = enabled ? boundedMicroUsd(status.budget?.remainingMicroUsd) : null;
  // Remaining can never exceed what the cap leaves after spend; an
  // inconsistent caller figure is clamped down, never presented as room.
  const remainingMicroUsd =
    rawRemainingMicroUsd !== null && configuredCapMicroUsd !== null && spentMicroUsd !== null
      ? Math.min(rawRemainingMicroUsd, Math.max(0, configuredCapMicroUsd - spentMicroUsd))
      : rawRemainingMicroUsd;
  const model =
    enabled &&
    typeof status.model === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._~:/-]{0,127}$/.test(status.model)
      ? status.model
      : null;
  // The durable summary is rebuilt field by field like the in-process
  // ledger: a miswired caller object must not echo extra fields, a
  // negative total, or a non-timestamp into the admin view. A malformed
  // total reads as the hard cap, never as safely low spend.
  const durable = input.durableLedger;
  const durableLedger: AiUsageLedgerSummary | null = durable
    ? {
        scope: 'durable',
        entries:
          Number.isSafeInteger(durable.entries) && durable.entries >= 0 ? durable.entries : 0,
        totalCostMicroUsd:
          Number.isSafeInteger(durable.totalCostMicroUsd) && durable.totalCostMicroUsd >= 0
            ? durable.totalCostMicroUsd
            : AI_GATEWAY_HARD_CAP_MICRO_USD,
        // Real calendar instants only: an ISO-shaped impossibility
        // (30 February, hour 24) is malformed, not a fact to present.
        lastRecordedAt: isAiUsageTimestamp(durable.lastRecordedAt) ? durable.lastRecordedAt : null,
      }
    : null;
  const rawReconciliation = input.settlementReconciliation;
  const settlementReconciliation: AiSettlementReconciliation | null = rawReconciliation
    ? reconcileAiSettlement({
        ledgerEntries: rawReconciliation.ledgerEntries,
        ledgerTotalMicroUsd: rawReconciliation.ledgerTotalMicroUsd,
        counterSpentMicroUsd: rawReconciliation.counterSpentMicroUsd,
        counterSettledAttempts: rawReconciliation.counterSettledAttempts,
        counterUpdatedAt: rawReconciliation.counterUpdatedAt,
      })
    : null;
  return {
    gateway: {
      enabled,
      state: !status
        ? 'not-wired'
        : enabled
          ? 'enabled'
          : status.reason === 'invalid-config'
            ? 'invalid-config'
            : 'disabled',
      configIssues:
        status && Array.isArray(status.issues)
          ? status.issues.filter(
              (issue) => typeof issue === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(issue),
            )
          : [],
      mutable: false,
    },
    provider: enabled ? 'openrouter' : null,
    model,
    credential: {
      name: 'OPENROUTER_API_KEY',
      configured:
        input.credentialConfigured === true
          ? true
          : input.credentialConfigured === false
            ? false
            : null,
    },
    limits: {
      hardCapMicroUsd: AI_GATEWAY_HARD_CAP_MICRO_USD,
      configuredCapMicroUsd,
      zeroDataRetentionRequired: true,
      dataCollection: 'deny',
    },
    ledger:
      spentMicroUsd !== null && remainingMicroUsd !== null
        ? { scope: 'in-process', spentMicroUsd, remainingMicroUsd }
        : null,
    durableLedger,
    settlementReconciliation,
    billing: {
      configured: false,
      charges: 'none',
      note: 'Billing is not configured and no charges are made. This registry cannot activate a provider or start paid usage.',
    },
    unknowns: [
      'Spend settled before the durable ledger existed or outside this deployment (durable totals cover recorded settled attempts only)',
      'Provider-side account balance and invoices (billing is not configured; nothing is fetched)',
      'Credential validity (only configured/not-configured is shown, never values)',
    ],
  };
}

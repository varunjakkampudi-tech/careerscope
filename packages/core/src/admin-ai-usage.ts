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
import type { AiUsageLedgerSummary } from './ai-usage-ledger.js';

/** The secret-free status shape `AiGateway.status()` already returns. */
export type AiGatewayStatus = ReturnType<AiGateway['status']>;

export interface AdminAiUsageInput {
  /** Gateway status from the running process; null when none is wired. */
  status: AiGatewayStatus | null;
  /** Whether the provider credential is configured; boolean only. */
  credentialConfigured: boolean | null;
  /** Durable ledger totals across processes; null when not read. */
  durableLedger?: AiUsageLedgerSummary | null;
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
      configIssues: status ? [...status.issues] : [],
      mutable: false,
    },
    provider: enabled ? 'openrouter' : null,
    model: enabled ? status.model : null,
    credential: { name: 'OPENROUTER_API_KEY', configured: input.credentialConfigured },
    limits: {
      hardCapMicroUsd: AI_GATEWAY_HARD_CAP_MICRO_USD,
      configuredCapMicroUsd: enabled ? (status.budget?.capMicroUsd ?? null) : null,
      zeroDataRetentionRequired: true,
      dataCollection: 'deny',
    },
    ledger:
      enabled && status.budget
        ? {
            scope: 'in-process',
            spentMicroUsd: status.budget.spentMicroUsd,
            remainingMicroUsd: status.budget.remainingMicroUsd,
          }
        : null,
    durableLedger: input.durableLedger ?? null,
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

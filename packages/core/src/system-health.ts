/**
 * Queue/notification health (16.14) and the feature-flag registry (16.15),
 * read-only. Health is built only from aggregate counts the caller measured
 * in the database; anything not measurable from the API process (external
 * queue depth, worker liveness, alerting) is reported as null/unknown, never
 * estimated. The flag registry lists the flags that already exist in code
 * (environment/registration, recruiter, referral and provider-policy flags)
 * with the current values passed in by the caller. It is a registry, not a
 * toggle system: nothing here changes a flag at runtime, and no targeting or
 * change audit is claimed.
 */

export interface SystemHealthCounts {
  /** Unpublished transactional-outbox commands, or null when not measured. */
  outboxUnpublished: number | null;
  /** Age in seconds of the oldest unpublished outbox command; null when none/unknown. */
  oldestUnpublishedOutboxAgeSeconds: number | null;
  /** Command executions grouped by status, or null when not measured. */
  executionsByStatus: Record<string, number> | null;
  /** Search runs grouped by status, or null when not measured. */
  searchRunsByStatus: Record<string, number> | null;
  /** Notification deliveries grouped by status, or null when not measured. */
  notificationDeliveriesByStatus: Record<string, number> | null;
  /** Notification deliveries grouped by channel, or null when not measured. */
  notificationDeliveriesByChannel: Record<string, number> | null;
  /** Rows in the notification dead-letter table, or null when not measured. */
  notificationDeadLetters: number | null;
}

export interface FeatureFlagValues {
  /** REGISTRATION_ENABLED as configured; null when the caller cannot observe it. */
  registrationFlagEnabled: boolean | null;
  /** Whether registration is actually available (flag + legal policy + email codes). */
  registrationEffective: boolean;
  recruiterPortalEnabled: boolean;
  referralsEnabled: boolean;
  emailOtpEnabled: boolean;
  legalAcceptanceConfigured: boolean;
  /** Launch job sources with their current provider-policy permission. */
  providerFlags: readonly { source: string; permitted: boolean }[];
}

export interface FeatureFlagEntry {
  key: string;
  /** Current value, or null when not observable at runtime. */
  enabled: boolean | null;
  source: 'environment' | 'runtime' | 'provider-policy';
  /** Always false: this registry is read-only; flags change via deployment config. */
  mutable: false;
  note: string;
}

export interface SystemHealth {
  state: 'ok' | 'attention' | 'partial-unknown';
  queue: {
    outboxUnpublished: number | null;
    oldestUnpublishedOutboxAgeSeconds: number | null;
    executionsByStatus: Record<string, number> | null;
    searchRunsByStatus: Record<string, number> | null;
    /** External (Redis/BullMQ) queue depth is not measurable from the API database. */
    externalQueueDepth: null;
    /** Worker liveness is not observable from the API process. */
    workerLiveness: null;
  };
  notifications: {
    deliveriesByStatus: Record<string, number> | null;
    deliveriesByChannel: Record<string, number> | null;
    deadLetters: number | null;
    /** Alerting on these counts is not configured in this process. */
    alerting: null;
  };
  featureFlags: FeatureFlagEntry[];
  unknowns: string[];
}

const count = (value: number | null): number | null =>
  value === null || !Number.isFinite(value) ? null : Math.max(0, Math.trunc(value));

const grouped = (value: Record<string, number> | null): Record<string, number> | null =>
  value === null
    ? null
    : Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => key.length > 0)
          .map(([key, entry]) => [key, count(entry) ?? 0]),
      );

/** The read-only registry of flags that already exist, with caller-supplied current values. */
export function buildFeatureFlagRegistry(values: FeatureFlagValues): FeatureFlagEntry[] {
  return [
    {
      key: 'REGISTRATION_ENABLED',
      enabled: values.registrationFlagEnabled,
      source: 'environment',
      mutable: false,
      note: 'Registration flag as configured; registration also needs a legal policy and email codes, and stays closed pending B-03.',
    },
    {
      key: 'registration.effective',
      enabled: values.registrationEffective,
      source: 'runtime',
      mutable: false,
      note: 'Whether sign-up is actually available in the running process right now.',
    },
    {
      key: 'RECRUITER_PORTAL_ENABLED',
      enabled: values.recruiterPortalEnabled,
      source: 'environment',
      mutable: false,
      note: 'Stage 13 recruiter portal; default off and never implied by registration.',
    },
    {
      key: 'REFERRALS_ENABLED',
      enabled: values.referralsEnabled,
      source: 'environment',
      mutable: false,
      note: 'Stage 14 verified referrals; default off and never implied by registration.',
    },
    {
      key: 'EMAIL_OTP_ENABLED',
      enabled: values.emailOtpEnabled,
      source: 'environment',
      mutable: false,
      note: 'Whether email one-time-code sign-in is wired in the running process.',
    },
    {
      key: 'legal.acceptanceConfigured',
      enabled: values.legalAcceptanceConfigured,
      source: 'runtime',
      mutable: false,
      note: 'Whether a legal acceptance policy is configured; legal approval itself is paused by the owner (B-03).',
    },
    ...values.providerFlags.map((flag) => ({
      key: `provider.${flag.source}.permittedForCandidateDiscovery`,
      enabled: flag.permitted,
      source: 'provider-policy' as const,
      mutable: false as const,
      note: 'Job-source permitted-use policy (B-06); a source is usable only when its policy permits candidate discovery.',
    })),
  ];
}

export function buildSystemHealth(
  counts: SystemHealthCounts,
  flags: FeatureFlagValues,
): SystemHealth {
  const deadLetters = count(counts.notificationDeadLetters);
  const deliveriesByStatus = grouped(counts.notificationDeliveriesByStatus);
  const measurable = [
    counts.outboxUnpublished,
    counts.executionsByStatus,
    counts.searchRunsByStatus,
    counts.notificationDeliveriesByStatus,
    counts.notificationDeadLetters,
  ];
  const needsAttention = (deadLetters ?? 0) > 0 || (deliveriesByStatus?.dead_letter ?? 0) > 0;
  return {
    state: needsAttention
      ? 'attention'
      : measurable.some((value) => value === null)
        ? 'partial-unknown'
        : 'ok',
    queue: {
      outboxUnpublished: count(counts.outboxUnpublished),
      oldestUnpublishedOutboxAgeSeconds: count(counts.oldestUnpublishedOutboxAgeSeconds),
      executionsByStatus: grouped(counts.executionsByStatus),
      searchRunsByStatus: grouped(counts.searchRunsByStatus),
      externalQueueDepth: null,
      workerLiveness: null,
    },
    notifications: {
      deliveriesByStatus,
      deliveriesByChannel: grouped(counts.notificationDeliveriesByChannel),
      deadLetters,
      alerting: null,
    },
    featureFlags: buildFeatureFlagRegistry(flags),
    unknowns: [
      'External queue depth (not measurable from the API database)',
      'Worker liveness (not observable from the API process)',
      'Alerting on queue/notification counts (not configured in this process)',
      'Runtime flag toggling, targeting and change audit (registry is read-only)',
    ],
  };
}

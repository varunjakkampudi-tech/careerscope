/**
 * Admin job-provider management view (16.13), read-only. It aggregates the
 * provider registry the caller describes — every known source with its
 * permitted-use status, enabled/activation state and whether a required
 * credential is configured (a boolean only; credential values never enter
 * this module). Provider health is not measured by the API process, so it is
 * reported as explicit `unknown`, never estimated. Nothing here enables or
 * activates a provider: a launch source is usable only with permitted-use
 * evidence (B-06), and activation stays a deployment/policy decision, not
 * an admin-page toggle.
 */

export interface AdminProviderInput {
  source: string;
  label: string;
  kind: 'ats' | 'api' | 'remote' | 'scrape' | 'email';
  /** True only for the launch-candidate sources the policy gate covers. */
  launchCandidate: boolean;
  /** Current permitted-use decision for candidate discovery (B-06 gate). */
  permitted: boolean;
  /** False for vocabulary sources with no provider implementation behind them. */
  implemented: boolean;
  /** Names of the credentials the provider needs; empty when it needs none. */
  credentialNames: readonly string[];
  /**
   * Whether every required credential is configured, as a boolean only.
   * Null when no credential is required or the caller cannot observe it.
   */
  credentialConfigured: boolean | null;
}

export interface AdminProviderEntry {
  source: string;
  label: string;
  kind: AdminProviderInput['kind'];
  launchCandidate: boolean;
  implemented: boolean;
  permittedUse: 'permitted' | 'not-permitted' | 'not-launch-candidate';
  /** System-level enabled state: only a permitted launch source is enabled. */
  enabled: boolean;
  activationState: 'enabled' | 'blocked-permitted-use' | 'not-launch-candidate';
  credential: {
    required: boolean;
    /** Credential names only — values are never exposed. */
    names: string[];
    /** Boolean only, or null when not required / not observable. */
    configured: boolean | null;
  };
  /** Provider health is not measured here; explicit unknown, never guessed. */
  health: 'unknown';
  /** Always false: this view cannot enable or activate a provider. */
  mutable: false;
  note: string;
}

export interface AdminProviders {
  providers: AdminProviderEntry[];
  summary: {
    total: number;
    launchCandidates: number;
    permitted: number;
    enabled: number;
    credentialRequired: number;
    credentialConfigured: number;
    healthUnknown: number;
  };
  /** Activation gate: no provider may be activated without this evidence. */
  gate: 'B-06';
  unknowns: string[];
}

/** Builds the read-only admin provider registry from caller-supplied facts. */
export function buildAdminProviders(inputs: readonly AdminProviderInput[]): AdminProviders {
  const providers = inputs.map((input): AdminProviderEntry => {
    const enabled = input.launchCandidate && input.permitted && input.implemented;
    return {
      source: input.source,
      label: input.label,
      kind: input.kind,
      launchCandidate: input.launchCandidate,
      implemented: input.implemented,
      permittedUse: !input.launchCandidate
        ? 'not-launch-candidate'
        : input.permitted
          ? 'permitted'
          : 'not-permitted',
      enabled,
      activationState: !input.launchCandidate
        ? 'not-launch-candidate'
        : enabled
          ? 'enabled'
          : 'blocked-permitted-use',
      credential: {
        required: input.credentialNames.length > 0,
        names: [...input.credentialNames],
        configured: input.credentialNames.length > 0 ? input.credentialConfigured : null,
      },
      health: 'unknown',
      mutable: false,
      note: !input.implemented
        ? 'In the source vocabulary but no provider implementation backs it; it cannot be activated from here.'
        : !input.launchCandidate
          ? 'Not a launch candidate, so candidate discovery cannot use it; no activation is offered here (B-06).'
          : enabled
            ? 'Permitted for candidate discovery by current policy evidence; health is not measured by this view.'
            : 'Launch candidate without current permitted-use evidence, so it stays disabled (B-06); credentials alone never activate it.',
    };
  });
  return {
    providers,
    summary: {
      total: providers.length,
      launchCandidates: providers.filter((provider) => provider.launchCandidate).length,
      permitted: providers.filter((provider) => provider.permittedUse === 'permitted').length,
      enabled: providers.filter((provider) => provider.enabled).length,
      credentialRequired: providers.filter((provider) => provider.credential.required).length,
      credentialConfigured: providers.filter((provider) => provider.credential.configured === true)
        .length,
      healthUnknown: providers.filter((provider) => provider.health === 'unknown').length,
    },
    gate: 'B-06',
    unknowns: [
      'Provider health (not measured by the API process; no live provider check is made)',
      'Credential validity (only configured/not-configured is shown, never values)',
      'Activation workflow (enabling a provider needs permitted-use evidence under B-06, outside this read-only view)',
    ],
  };
}

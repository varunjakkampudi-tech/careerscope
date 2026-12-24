/**
 * Release status dashboard data (16.18). Built only from facts the running
 * process can actually observe (its version and feature flags, and how many
 * launch job sources are permitted right now) plus owner decisions recorded
 * in the repository docs, each labelled with its source. Anything the
 * runtime cannot know — checklist counts, legal approval state on a host,
 * whether rollback has been proven on that host — is reported as unknown,
 * never estimated or fabricated.
 */

export interface ReleaseStatusInput {
  version: string;
  registrationEnabled: boolean;
  recruiterPortalEnabled: boolean;
  referralsEnabled: boolean;
  /** Launch job-source candidates the current policy permits, counted at runtime. */
  permittedLaunchSourceCount: number;
  launchSourceCandidateCount: number;
}

export interface ReleaseStatus {
  version: string;
  registration: { enabled: boolean; state: 'open' | 'closed'; source: 'runtime' };
  features: {
    recruiterPortalEnabled: boolean;
    referralsEnabled: boolean;
    source: 'runtime';
  };
  providers: {
    /** 'none' only when no launch source is permitted at runtime. */
    activation: 'none' | 'partial';
    permittedLaunchSources: number;
    launchSourceCandidates: number;
    gate: 'B-06';
    source: 'runtime';
    note: string;
  };
  legal: {
    gate: 'B-03';
    state: 'paused-by-owner';
    source: 'repository-docs';
    note: string;
  };
  checklist: {
    counts: null;
    state: 'unknown-at-runtime';
    note: string;
  };
  rollback: {
    documentedProcedure: true;
    procedureDoc: 'docs/operations/ROLLBACK.md';
    provenOnHost: 'unknown';
    note: string;
  };
  unknowns: string[];
}

export function buildReleaseStatus(input: ReleaseStatusInput): ReleaseStatus {
  const permitted = Math.max(
    0,
    Math.min(input.permittedLaunchSourceCount, input.launchSourceCandidateCount),
  );
  return {
    version: input.version,
    registration: {
      enabled: input.registrationEnabled,
      state: input.registrationEnabled ? 'open' : 'closed',
      source: 'runtime',
    },
    features: {
      recruiterPortalEnabled: input.recruiterPortalEnabled,
      referralsEnabled: input.referralsEnabled,
      source: 'runtime',
    },
    providers: {
      activation: permitted === 0 ? 'none' : 'partial',
      permittedLaunchSources: permitted,
      launchSourceCandidates: input.launchSourceCandidateCount,
      gate: 'B-06',
      source: 'runtime',
      note:
        permitted === 0
          ? 'No launch job source is permitted for candidate discovery; provider activation stays gated (B-06).'
          : 'Some launch job sources are permitted; full provider activation stays gated (B-06).',
    },
    legal: {
      gate: 'B-03',
      state: 'paused-by-owner',
      source: 'repository-docs',
      note: 'Legal approval and deployment are paused by the owner until all projects are complete (B-03); the runtime cannot verify legal state on a host.',
    },
    checklist: {
      counts: null,
      state: 'unknown-at-runtime',
      note: 'Roadmap checklist counts live in docs/requirements/OWNER-ROADMAP-TRACEABILITY.json and are not available to the running API, so no count is shown here.',
    },
    rollback: {
      documentedProcedure: true,
      procedureDoc: 'docs/operations/ROLLBACK.md',
      provenOnHost: 'unknown',
      note: 'A rollback procedure is documented and locally verified; it has not been proven on a production host.',
    },
    unknowns: [
      'Roadmap checklist counts (not available at runtime)',
      'Whether rollback has been proven on this host',
      'Legal approval state beyond the recorded owner pause (B-03)',
    ],
  };
}

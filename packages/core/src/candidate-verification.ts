/**
 * Candidate verification (16.05), claims-only by design.
 *
 * A candidate attests that the profile details are their own and accurate,
 * with an optional bounded statement. An administrator reviews that claim
 * and records `verified_claim`, `rejected` or `suspended`. No identity
 * documents are collected, no KYC or document check happens, and
 * `verified_claim` means only that the attestation was reviewed — it is
 * never an identity verification and must never be shown as a badge.
 * Persistence lives in `schema.ts` / `migrations/`; routes in the API.
 */

/** Stored attestation lifecycle. Absence of a row is reported as `none`. */
export const candidateClaimStatuses = [
  'pending',
  'verified_claim',
  'rejected',
  'suspended',
  'withdrawn',
] as const;
export type CandidateClaimStatus = (typeof candidateClaimStatuses)[number];

/** What the candidate sees: a stored status, or `none` before any attestation. */
export type CandidateClaimViewStatus = CandidateClaimStatus | 'none';

/** Administrator decisions. `verified_claim` is a reviewed claim, not identity proof. */
export const candidateClaimDecisions = [
  'verified_claim',
  'rejected',
  'suspended',
  'pending',
] as const;
export type CandidateClaimDecision = (typeof candidateClaimDecisions)[number];

/** Longest optional attestation statement, mirrored by the database check. */
export const candidateClaimStatementMaxLength = 500;

/**
 * Whether the candidate may submit (or re-submit) an attestation from
 * `status`. A pending or reviewed claim cannot be replaced, and a
 * suspended claim stays suspended until an administrator acts — the
 * candidate cannot clear a suspension by re-attesting.
 */
export function canSubmitCandidateClaim(status: CandidateClaimViewStatus): boolean {
  return status === 'none' || status === 'rejected' || status === 'withdrawn';
}

/** Whether the candidate may withdraw: only a live pending or reviewed claim. */
export function canWithdrawCandidateClaim(status: CandidateClaimViewStatus): boolean {
  return status === 'pending' || status === 'verified_claim';
}

const decisionTransitions: Record<CandidateClaimStatus, readonly CandidateClaimDecision[]> = {
  pending: ['verified_claim', 'rejected'],
  verified_claim: ['suspended'],
  rejected: [],
  // Reinstatement: only an administrator may return a suspended claim to
  // pending review; the candidate still cannot clear a suspension by
  // re-attesting, and reinstatement is not a reviewed claim.
  suspended: ['pending'],
  withdrawn: [],
};

/** Whether an administrator may move a claim from `from` to `decision`. */
export function candidateClaimDecisionTransition(
  from: CandidateClaimStatus,
  decision: CandidateClaimDecision,
): boolean {
  return decisionTransitions[from].includes(decision);
}

/**
 * Separation of duties: an administrator can never decide their own claim.
 * Privileged accounts keep `verification:request`, so an admin can attest
 * like any candidate — but a different administrator must review it.
 */
export function canDecideCandidateClaim(input: { actorId: string; ownerId: string }): boolean {
  return input.actorId !== input.ownerId;
}

/**
 * Normalise the optional attestation statement: trimmed, bounded, and
 * empty when absent. Returns null when it exceeds the bound, so callers
 * refuse instead of silently truncating what the candidate attested.
 */
export function normalizeCandidateClaimStatement(value: string | undefined): string | null {
  const statement = (value ?? '').trim();
  return statement.length <= candidateClaimStatementMaxLength ? statement : null;
}

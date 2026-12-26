/**
 * Recruiter/employer portal domain logic (Stage 13), feature-flagged off.
 *
 * Nothing here launches a recruiter surface: the API routes that use this module refuse
 * every request unless the operator explicitly enables the portal, and registration stays
 * disabled pending owner self-approved legal text (B-03). The rules encoded here are the
 * privacy floor for whenever it is enabled:
 *
 * - an employer must be identity-verified before it can publish a posting;
 * - candidate data is visible only with that candidate's recorded consent, profile
 *   photos are never exposed to recruiters, and contact details stay hidden until the
 *   candidate accepts an invitation;
 * - postings move through draft -> pending approval -> published, and can be paused or
 *   expired but never silently edited back into a published state; a posting whose
 *   expiry has passed is treated as expired wherever it is listed, shown to
 *   candidates, or acted on, even before its stored status is rewritten;
 * - every employer action is auditable through the Stage 16 audit log.
 */

/** Employer identity verification lifecycle. Only `verified` employers may publish. */
export const employerVerificationStatuses = [
  'unverified',
  'pending',
  'verified',
  'rejected',
  'suspended',
] as const;
export type EmployerVerificationStatus = (typeof employerVerificationStatuses)[number];

/** Legal verification transitions; suspension can be lifted back to pending review. */
const verificationTransitions: Record<
  EmployerVerificationStatus,
  readonly EmployerVerificationStatus[]
> = {
  unverified: ['pending'],
  pending: ['verified', 'rejected'],
  verified: ['suspended'],
  rejected: ['pending'],
  suspended: ['pending'],
};

export function employerVerificationTransition(
  from: EmployerVerificationStatus,
  to: EmployerVerificationStatus,
): boolean {
  // Unknown stored values (including prototype keys) fail closed.
  if (!employerVerificationStatuses.includes(from)) return false;
  return verificationTransitions[from].includes(to);
}

/** Team roles inside one employer. Hierarchy: owner > admin > recruiter > viewer. */
export const employerTeamRoles = ['viewer', 'recruiter', 'admin', 'owner'] as const;
export type EmployerTeamRole = (typeof employerTeamRoles)[number];

const teamRoleRank: Record<EmployerTeamRole, number> = {
  viewer: 0,
  recruiter: 1,
  admin: 2,
  owner: 3,
};

/** Permissions a team member can exercise, each with its minimum team role. */
export const employerPermissions = [
  'postings:read',
  'postings:write',
  'postings:publish',
  'candidates:search',
  'candidates:invite',
  'team:manage',
  'audit:read',
  'employer:manage',
] as const;
export type EmployerPermission = (typeof employerPermissions)[number];

const permissionMinimumRole: Record<EmployerPermission, EmployerTeamRole> = {
  'postings:read': 'viewer',
  'postings:write': 'recruiter',
  'postings:publish': 'admin',
  'candidates:search': 'recruiter',
  'candidates:invite': 'recruiter',
  'team:manage': 'admin',
  'audit:read': 'admin',
  'employer:manage': 'owner',
};

export function employerCan(role: EmployerTeamRole, permission: EmployerPermission): boolean {
  // Unknown stored roles/permissions fail closed, never compare as ranks
  // (a prototype key such as `constructor` must not resolve as a rank).
  if (!isEmployerTeamRole(role) || !employerPermissions.includes(permission)) return false;
  return teamRoleRank[role] >= teamRoleRank[permissionMinimumRole[permission]];
}

function isEmployerTeamRole(value: unknown): value is EmployerTeamRole {
  return typeof value === 'string' && (employerTeamRoles as readonly string[]).includes(value);
}

/** Employer posting lifecycle. Published postings expire; they never reopen silently. */
export const postingStatuses = [
  'draft',
  'pending_approval',
  'published',
  'paused',
  'expired',
  'rejected',
] as const;
export type PostingStatus = (typeof postingStatuses)[number];

export const postingActions = [
  'submit',
  'approve',
  'reject',
  'pause',
  'resume',
  'expire',
  'edit',
] as const;
export type PostingAction = (typeof postingActions)[number];

const postingTransitions: Record<PostingStatus, Partial<Record<PostingAction, PostingStatus>>> = {
  draft: { submit: 'pending_approval', edit: 'draft' },
  pending_approval: { approve: 'published', reject: 'rejected' },
  published: { pause: 'paused', expire: 'expired' },
  paused: { resume: 'published', expire: 'expired', edit: 'draft' },
  expired: {},
  rejected: { edit: 'draft' },
};

/**
 * A posting's stored expiry, evaluated against a caller-supplied clock. A
 * null expiry means the posting does not expire. The boundary instant itself
 * is already expired, matching the team-invitation rule below.
 */
export interface PostingExpiry {
  expiresAt: Date | null;
  now: Date;
}

export function postingIsExpired(expiresAt: Date | null, now: Date): boolean {
  // No expiry set: never expires, whatever the clock says.
  if (expiresAt === null) return false;
  // An unreadable expiry or clock is expired, never live: comparing against
  // NaN would otherwise read as not yet expired.
  return (
    !(expiresAt instanceof Date) ||
    !(now instanceof Date) ||
    !Number.isFinite(expiresAt.getTime()) ||
    !Number.isFinite(now.getTime()) ||
    expiresAt.getTime() <= now.getTime()
  );
}

/**
 * The status a posting is treated as having right now. A pending, published
 * or paused posting whose expiry has passed is expired, even if the stored
 * status has not been rewritten yet; listings and counts must use this, not
 * the stored value. Draft and rejected postings were never live, so they
 * keep their status (their expiry is enforced when they try to move towards
 * publication). An unknown stored status yields null, never a live state.
 */
export function effectivePostingStatus(
  status: PostingStatus,
  expiresAt: Date | null,
  now: Date,
): PostingStatus | null {
  if (!postingStatuses.includes(status)) return null;
  if (
    (status === 'pending_approval' || status === 'published' || status === 'paused') &&
    postingIsExpired(expiresAt, now)
  )
    return 'expired';
  return status;
}

/** Candidates only ever see a posting that is effectively published now. */
export function postingVisibleToCandidates(
  status: PostingStatus,
  expiresAt: Date | null,
  now: Date,
): boolean {
  return effectivePostingStatus(status, expiresAt, now) === 'published';
}

/**
 * Lifecycle transition, expiry-aware when the caller supplies the posting's
 * stored expiry and the current time; every caller holding an expiry must
 * pass it. Once the expiry has passed, a pending, published or paused
 * posting can only be expired: it cannot be approved, paused, resumed,
 * rejected back into an editable state, or edited. A draft or rejected
 * posting may still be edited (so its expiry can be fixed or cleared), but
 * a draft cannot be submitted until its expiry is in the future or cleared.
 */
export function postingTransition(
  from: PostingStatus,
  action: PostingAction,
  expiry?: PostingExpiry,
): PostingStatus | null {
  if (!postingStatuses.includes(from) || !postingActions.includes(action)) return null;
  if (expiry !== undefined && postingIsExpired(expiry?.expiresAt, expiry?.now)) {
    if (
      action === 'expire' &&
      (from === 'pending_approval' || from === 'published' || from === 'paused')
    )
      return 'expired';
    if (action === 'edit' && (from === 'draft' || from === 'rejected')) return 'draft';
    return null;
  }
  return postingTransitions[from][action] ?? null;
}

/**
 * Publishing requires a verified employer and a team role allowed to publish. Approval
 * of a posting by the same person who submitted it is refused (four-eyes principle).
 * When the caller supplies the posting's stored expiry, a posting whose
 * expiry has passed can never be approved or resumed into a published state.
 */
export function canPublishPosting(input: {
  verification: EmployerVerificationStatus;
  role: EmployerTeamRole;
  submittedBy: string;
  approverId: string;
  expiresAt?: Date | null;
  now?: Date;
}): boolean {
  // Fail closed: a missing submitter (legacy/partial row) is not a second
  // pair of eyes, and neither is an empty approver. An expiry supplied
  // without a readable clock, or an unreadable expiry, also refuses.
  const expirySupplied = input.expiresAt !== undefined || input.now !== undefined;
  return (
    input.verification === 'verified' &&
    employerCan(input.role, 'postings:publish') &&
    typeof input.submittedBy === 'string' &&
    typeof input.approverId === 'string' &&
    input.submittedBy.trim() !== '' &&
    input.approverId.trim() !== '' &&
    input.submittedBy.trim() !== input.approverId.trim() &&
    (!expirySupplied || !postingIsExpired(input.expiresAt as Date | null, input.now as Date))
  );
}

/** Candidate visibility consent recorded by the candidate, never by the recruiter. */
export interface CandidateConsent {
  /** Candidate opted in to being discoverable by verified employers. */
  discoverable: boolean;
  /** Candidate accepted this employer's invitation, unlocking contact details. */
  invitationAccepted: boolean;
  /** Consent was withdrawn; withdrawal wins over every other flag. */
  withdrawn: boolean;
}

/**
 * What a recruiter may see of a candidate. Photos are never included (owner-only rule),
 * contact details require an accepted invitation, and a withdrawn consent hides all.
 */
export function recruiterCandidateView(consent: CandidateConsent): {
  visible: boolean;
  contactDetails: boolean;
  photo: false;
} {
  // Strict booleans only: a truthy non-boolean from a malformed row is
  // not consent, and anything but an explicit `withdrawn: false` hides.
  if (!consent || consent.withdrawn !== false || consent.discoverable !== true)
    return { visible: false, contactDetails: false, photo: false };
  return { visible: true, contactDetails: consent.invitationAccepted === true, photo: false };
}

/** Invitation lifecycle between an employer and a consenting candidate. */
export const invitationStatuses = ['sent', 'accepted', 'declined', 'withdrawn', 'expired'] as const;
export type InvitationStatus = (typeof invitationStatuses)[number];

const invitationTransitions: Record<InvitationStatus, readonly InvitationStatus[]> = {
  sent: ['accepted', 'declined', 'withdrawn', 'expired'],
  accepted: ['withdrawn'],
  declined: [],
  withdrawn: [],
  expired: [],
};

export function invitationTransition(from: InvitationStatus, to: InvitationStatus): boolean {
  if (!invitationStatuses.includes(from)) return false;
  return invitationTransitions[from].includes(to);
}

/** Messaging opens only after the candidate accepted; there is no cold messaging. */
export function canMessageCandidate(status: InvitationStatus): boolean {
  return status === 'accepted';
}

/** Talent-pipeline stages for one employer/candidate pair. */
export const pipelineStages = [
  'sourced',
  'invited',
  'screening',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
] as const;
export type PipelineStage = (typeof pipelineStages)[number];

const pipelineTransitions: Record<PipelineStage, readonly PipelineStage[]> = {
  sourced: ['invited', 'rejected', 'withdrawn'],
  invited: ['screening', 'rejected', 'withdrawn'],
  screening: ['interview', 'rejected', 'withdrawn'],
  interview: ['offer', 'rejected', 'withdrawn'],
  offer: ['hired', 'rejected', 'withdrawn'],
  hired: [],
  rejected: [],
  withdrawn: [],
};

export function pipelineTransition(from: PipelineStage, to: PipelineStage): boolean {
  if (!pipelineStages.includes(from)) return false;
  return pipelineTransitions[from].includes(to);
}

/**
 * Recruiting analytics aggregation over the employer's own pipeline only. Counts are
 * exact; conversion rates are null (unknown) when the denominator is zero, never 0%.
 */
export function recruitingAnalytics(stages: readonly PipelineStage[]): {
  total: number;
  byStage: Record<PipelineStage, number>;
  hireRate: number | null;
} {
  const byStage = Object.fromEntries(pipelineStages.map((stage) => [stage, 0])) as Record<
    PipelineStage,
    number
  >;
  for (const stage of stages) {
    // An unknown stored stage must not become a NaN bucket or inflate the
    // denominator of a rate presented as exact.
    if (!pipelineStages.includes(stage)) throw new TypeError('Invalid pipeline stage');
    byStage[stage] += 1;
  }
  return {
    total: stages.length,
    byStage,
    hireRate: stages.length === 0 ? null : byStage.hired / stages.length,
  };
}

/** Furthest ahead an interview may be proposed: one year. */
export const recruiterScheduleHorizonMs = 366 * 24 * 60 * 60 * 1000;

/** Interview scheduling requires candidate consent and a future, bounded window. */
export function canScheduleRecruiterInterview(input: {
  invitation: InvitationStatus;
  startsAt: Date;
  endsAt: Date;
  now: Date;
}): boolean {
  const durationMs = input.endsAt.getTime() - input.startsAt.getTime();
  return (
    input.invitation === 'accepted' &&
    input.startsAt.getTime() > input.now.getTime() &&
    input.startsAt.getTime() - input.now.getTime() <= recruiterScheduleHorizonMs &&
    durationMs > 0 &&
    durationMs <= 8 * 60 * 60 * 1000
  );
}

/**
 * Recruiter interview schedule lifecycle (13.13). An employer proposes a
 * window only after the candidate accepted the invitation; only the
 * candidate can confirm or decline it, and either side's cancellation is
 * terminal. A confirmed schedule can still be cancelled before it starts;
 * declined/cancelled schedules never reopen (a new proposal is a new row).
 */
export const recruiterScheduleStatuses = [
  'proposed',
  'confirmed',
  'declined',
  'cancelled',
] as const;
export type RecruiterScheduleStatus = (typeof recruiterScheduleStatuses)[number];
export const recruiterScheduleFormats = ['video', 'phone', 'in_person'] as const;
export type RecruiterScheduleFormat = (typeof recruiterScheduleFormats)[number];

const recruiterScheduleTransitions: Record<
  RecruiterScheduleStatus,
  readonly RecruiterScheduleStatus[]
> = {
  proposed: ['confirmed', 'declined', 'cancelled'],
  confirmed: ['cancelled'],
  declined: [],
  cancelled: [],
};

export function recruiterScheduleTransition(
  from: RecruiterScheduleStatus,
  to: RecruiterScheduleStatus,
): boolean {
  if (!recruiterScheduleStatuses.includes(from)) return false;
  return recruiterScheduleTransitions[from].includes(to);
}

/**
 * Recruiter-side candidate matching (13.10), deterministic and consent-gated.
 *
 * The input type deliberately carries no name, photo, contact, age or other
 * identity fields: ranking can only use the skills the candidate chose to put
 * on their profile, so identity cannot influence the order. Only candidates
 * whose recorded consent is discoverable and not withdrawn are ranked at all;
 * everyone else is excluded, not scored zero. The score is required-skill
 * coverage (80%) plus preferred-skill coverage (20%), rounded to a whole
 * percent, with the matched/missing lists as the explanation. Unknown stays
 * unknown: with no required skills stated there is nothing to match against,
 * so the result is empty rather than an invented ranking.
 */
export interface RecruiterMatchCandidate {
  candidateId: string;
  skills: readonly string[];
  consent: CandidateConsent;
}

export interface RecruiterCandidateMatch {
  candidateId: string;
  scorePercent: number;
  matchedRequired: string[];
  missingRequired: string[];
  matchedPreferred: string[];
}

function normalizeSkill(skill: string): string {
  return skill.trim().toLowerCase().replace(/\s+/g, ' ');
}

function uniqueSkills(skills: readonly string[]): string[] {
  const seen = new Map<string, string>();
  if (!Array.isArray(skills)) return [];
  for (const skill of skills) {
    if (typeof skill !== 'string') continue;
    const key = normalizeSkill(skill);
    if (key && !seen.has(key)) seen.set(key, skill.trim());
  }
  return [...seen.values()];
}

export function rankConsentingCandidates(input: {
  requiredSkills: readonly string[];
  preferredSkills?: readonly string[];
  candidates: readonly RecruiterMatchCandidate[];
  limit?: number;
}): RecruiterCandidateMatch[] {
  const required = uniqueSkills(input.requiredSkills).slice(0, 30);
  if (required.length === 0) return [];
  const requiredKeys = new Set(required.map(normalizeSkill));
  const preferred = uniqueSkills(input.preferredSkills ?? [])
    .filter((skill) => !requiredKeys.has(normalizeSkill(skill)))
    .slice(0, 30);
  const limit =
    typeof input.limit === 'number' && Number.isFinite(input.limit)
      ? Math.min(Math.max(Math.floor(input.limit), 1), 50)
      : 20;
  // One row per candidate: a duplicated candidate is ranked once, and a
  // duplicate row recording withdrawn/absent consent excludes the
  // candidate entirely — withdrawal wins over a stale discoverable row.
  const candidates = Array.isArray(input.candidates) ? input.candidates : [];
  // Identifiers compare trimmed, as in the separation-of-duties checks: a
  // whitespace variant of a withdrawn candidate is still that candidate,
  // and the ranked reference is the trimmed identifier.
  const excluded = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.candidateId !== 'string' || !candidate.candidateId.trim())
      continue;
    if (!recruiterCandidateView(candidate.consent).visible)
      excluded.add(candidate.candidateId.trim());
  }
  const seen = new Set<string>();
  const matches: RecruiterCandidateMatch[] = [];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.candidateId !== 'string' || !candidate.candidateId.trim())
      continue;
    const candidateId = candidate.candidateId.trim();
    if (excluded.has(candidateId) || seen.has(candidateId)) continue;
    seen.add(candidateId);
    const owned = new Set(
      (Array.isArray(candidate.skills) ? candidate.skills : [])
        .filter((skill: unknown): skill is string => typeof skill === 'string')
        .map(normalizeSkill),
    );
    const matchedRequired = required.filter((skill) => owned.has(normalizeSkill(skill)));
    const matchedPreferred = preferred.filter((skill) => owned.has(normalizeSkill(skill)));
    const requiredCoverage = matchedRequired.length / required.length;
    const preferredCoverage =
      preferred.length === 0 ? requiredCoverage : matchedPreferred.length / preferred.length;
    matches.push({
      candidateId,
      scorePercent: Math.round(100 * (0.8 * requiredCoverage + 0.2 * preferredCoverage)),
      matchedRequired,
      missingRequired: required.filter((skill) => !owned.has(normalizeSkill(skill))),
      matchedPreferred,
    });
  }
  matches.sort(
    (a, b) => b.scorePercent - a.scorePercent || a.candidateId.localeCompare(b.candidateId),
  );
  return matches.slice(0, limit);
}

/**
 * Team member invitations (13.15): a team manager invites an existing
 * account to join with a stated role; membership exists only after the
 * invited account itself accepts. Invitations are in-app only — no email
 * or message is sent — expire after seven days, and terminal states never
 * reopen (a fresh invite is a new row). Only an owner may invite someone
 * into the owner role, mirroring direct member management.
 */
export const teamInvitationStatuses = [
  'pending',
  'accepted',
  'declined',
  'revoked',
  'expired',
] as const;
export type TeamInvitationStatus = (typeof teamInvitationStatuses)[number];

const teamInvitationTransitions: Record<TeamInvitationStatus, readonly TeamInvitationStatus[]> = {
  pending: ['accepted', 'declined', 'revoked', 'expired'],
  accepted: [],
  declined: [],
  revoked: [],
  expired: [],
};

export function teamInvitationTransition(
  from: TeamInvitationStatus,
  to: TeamInvitationStatus,
): boolean {
  if (!teamInvitationStatuses.includes(from)) return false;
  return teamInvitationTransitions[from].includes(to);
}

export const teamInvitationLifetimeDays = 7;

export function teamInvitationExpiresAt(now: Date): Date {
  return new Date(now.getTime() + teamInvitationLifetimeDays * 24 * 60 * 60 * 1000);
}

export function teamInvitationIsExpired(expiresAt: Date, now: Date): boolean {
  // An unreadable expiry (or clock) is expired, never a live invitation:
  // comparing against NaN would otherwise read as not yet expired.
  return (
    !Number.isFinite(expiresAt.getTime()) ||
    !Number.isFinite(now.getTime()) ||
    expiresAt.getTime() <= now.getTime()
  );
}

export function canInviteTeamMember(
  actorRole: EmployerTeamRole,
  invitedRole: EmployerTeamRole,
): boolean {
  return (
    isEmployerTeamRole(actorRole) &&
    isEmployerTeamRole(invitedRole) &&
    employerCan(actorRole, 'team:manage') &&
    (invitedRole !== 'owner' || actorRole === 'owner')
  );
}

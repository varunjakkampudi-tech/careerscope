/**
 * Role-based access control, moderation cases, privacy (DSAR) requests and the audit log
 * (Stage 16). This module is pure domain logic: the permission matrix, the two state machines
 * and the audit-entry builder. Persistence lives in `schema.ts` / `migrations/` and the HTTP
 * routes in `apps/api/src/app.ts`; every route re-reads the caller's role from the database
 * and checks it here, so a stale session or a client-supplied role can never grant access.
 *
 * Roles are a strict hierarchy: each role holds every permission of the roles below it.
 * `candidate` is the only unprivileged role; every other role is privileged and therefore
 * requires a confirmed authenticator (enforced by the `users_admin_requires_totp` check and
 * by the sign-in second factor), so promoting an account can never weaken its sign-in.
 */

/** Every account role, least to most privileged. Mirrored by the `users_role_valid` check. */
export const accountRoles = ['candidate', 'moderator', 'admin', 'super_admin'] as const;
export type AccountRole = (typeof accountRoles)[number];

/** Every permission a route can require. Routes name a permission, never a role. */
export const permissions = [
  // Candidate surfaces: report content and exercise privacy rights over your own account.
  // Privileged accounts keep these, so promotion never strips a person's own rights.
  'moderation:report',
  'privacy:request',
  // Own candidate attestation (16.05): submit, view and withdraw your claim.
  'verification:request',
  // Moderation queue (moderator and above).
  'moderation:read',
  'moderation:decide',
  // Administration (admin and above): read the audit log and work privacy requests.
  'audit:read',
  'privacy:read',
  'privacy:decide',
  'users:read',
  'users:manage',
  'analytics:read',
  // Employer verification queue (16.06): admin and above, like the other
  // administration permissions. The routes are additionally refused while
  // the recruiter portal flag is off, so these grant nothing on their own.
  'employers:read',
  'employers:decide',
  // Referrer verification queue (14.01/14.02): admin and above; routes are
  // additionally refused while the referrals flag is off.
  'referrers:read',
  'referrers:decide',
  // Candidate claim review queue (16.05): admin and above. Claims-only
  // attestation review; no identity documents exist behind these grants.
  'candidates:read',
  'candidates:decide',
  // Content management (16.11): admin and above. Drafts and review state
  // are administrator-only; only a published snapshot is public.
  'content:read',
  'content:write',
  // Super admin only: changing who holds which role.
  'roles:assign',
] as const;
export type Permission = (typeof permissions)[number];

/**
 * The permission matrix. Each entry lists only the permissions that role adds; `can` walks
 * the hierarchy, so the effective set of a role is its own entry plus every entry below it.
 */
const rolePermissions: Record<AccountRole, readonly Permission[]> = {
  candidate: ['moderation:report', 'privacy:request', 'verification:request'],
  moderator: ['moderation:read', 'moderation:decide'],
  admin: [
    'audit:read',
    'privacy:read',
    'privacy:decide',
    'users:read',
    'users:manage',
    'analytics:read',
    'employers:read',
    'employers:decide',
    'referrers:read',
    'referrers:decide',
    'candidates:read',
    'candidates:decide',
    'content:read',
    'content:write',
  ],
  super_admin: ['roles:assign'],
};

/** Whether `value` is a known role. Unknown database values fail closed everywhere. */
export function isAccountRole(value: unknown): value is AccountRole {
  return typeof value === 'string' && (accountRoles as readonly string[]).includes(value);
}

/** Privileged roles need a confirmed authenticator before the database accepts the role. */
export function isPrivilegedRole(role: AccountRole): boolean {
  return role !== 'candidate';
}

/** The full effective permission set of a role, in hierarchy order. */
export function permissionsFor(role: AccountRole): Permission[] {
  const granted: Permission[] = [];
  for (const level of accountRoles) {
    granted.push(...rolePermissions[level]);
    if (level === role) break;
  }
  return granted;
}

/** Whether `role` may perform an action gated on `permission`. */
export function can(role: AccountRole, permission: Permission): boolean {
  return permissionsFor(role).includes(permission);
}

/** Moderation case lifecycle: open -> in_review -> actioned/dismissed, with one appeal. */
export const moderationStatuses = [
  'open',
  'in_review',
  'actioned',
  'dismissed',
  'appealed',
] as const;
export type ModerationStatus = (typeof moderationStatuses)[number];

/** What a moderator (or, for `appeal`, the reporter) asks to happen to a case. */
export const moderationActions = ['start_review', 'action', 'dismiss', 'appeal', 'reopen'] as const;
export type ModerationAction = (typeof moderationActions)[number];

/** What a report can be about. `subject_id` is the identifier inside that kind. */
export const moderationSubjectTypes = [
  'job',
  'profile',
  'message',
  'account',
  'service',
  'other',
] as const;
export type ModerationSubjectType = (typeof moderationSubjectTypes)[number];

/** Reason codes for a report, so the queue can be triaged without reading free text. */
export const moderationReasons = [
  'spam',
  'scam',
  'harassment',
  'incorrect',
  'duplicate',
  'suspicious',
  'complaint',
  'other',
] as const;
export type ModerationReason = (typeof moderationReasons)[number];

/**
 * Legal moderation transitions. A case must be picked up (`start_review`) before it can be
 * decided, a decided case can be appealed once by its reporter, and an appealed case returns
 * to review (`reopen`) for a fresh decision. There is no terminal state in the machine
 * itself; the one-appeal limit is the `appeal_count` check plus the route's guard.
 */
const moderationTransitions: Record<
  ModerationStatus,
  Partial<Record<ModerationAction, ModerationStatus>>
> = {
  open: { start_review: 'in_review' },
  in_review: { action: 'actioned', dismiss: 'dismissed' },
  actioned: { appeal: 'appealed' },
  dismissed: { appeal: 'appealed' },
  appealed: { reopen: 'in_review' },
};

/** The status after `action`, or null when the transition is not legal from `status`. */
export function moderationTransition(
  status: ModerationStatus,
  action: ModerationAction,
): ModerationStatus | null {
  return moderationTransitions[status][action] ?? null;
}

/** Privacy (data-subject) request kinds: access, erasure and rectification. */
export const privacyRequestTypes = ['access', 'erasure', 'rectification'] as const;
export type PrivacyRequestType = (typeof privacyRequestTypes)[number];

/** Privacy request lifecycle: received -> in_progress -> completed/rejected, or withdrawn. */
export const privacyRequestStatuses = [
  'received',
  'in_progress',
  'completed',
  'rejected',
  'withdrawn',
] as const;
export type PrivacyRequestStatus = (typeof privacyRequestStatuses)[number];

/** What an administrator (or, for `withdraw`, the requester) asks to happen to a request. */
export const privacyRequestActions = ['start', 'complete', 'reject', 'withdraw'] as const;
export type PrivacyRequestAction = (typeof privacyRequestActions)[number];

const privacyTransitions: Record<
  PrivacyRequestStatus,
  Partial<Record<PrivacyRequestAction, PrivacyRequestStatus>>
> = {
  received: { start: 'in_progress', withdraw: 'withdrawn' },
  in_progress: { complete: 'completed', reject: 'rejected', withdraw: 'withdrawn' },
  completed: {},
  rejected: {},
  withdrawn: {},
};

/** The status after `action`, or null when the transition is not legal from `status`. */
export function privacyTransition(
  status: PrivacyRequestStatus,
  action: PrivacyRequestAction,
): PrivacyRequestStatus | null {
  return privacyTransitions[status][action] ?? null;
}

/** Whether a privacy request still needs work (and can therefore become overdue). */
export function isPrivacyRequestOpen(status: PrivacyRequestStatus): boolean {
  return status === 'received' || status === 'in_progress';
}

/** Statutory response window for a privacy request: 30 days from receipt. */
export const privacyRequestDueMs = 30 * 24 * 60 * 60 * 1000;

/** The due date for a request received at `receivedAt` (exactly 30 days later). */
export function privacyRequestDueAt(receivedAt: Date): Date {
  return new Date(receivedAt.getTime() + privacyRequestDueMs);
}

/** Whether an open request is past its due date at `now`. Closed requests are never overdue. */
export function isPrivacyRequestOverdue(
  status: PrivacyRequestStatus,
  dueAt: Date,
  now: Date,
): boolean {
  return isPrivacyRequestOpen(status) && now.getTime() > dueAt.getTime();
}

/** One append-only audit-log row, ready to insert. `metadata` is already secret-redacted. */
export type AuditEntry = {
  actorId: string;
  actorRole: AccountRole;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  requestId: string | null;
};

const auditActionPattern = /^[a-z][a-z0-9_.-]{0,127}$/;
const auditTargetTypePattern = /^[a-z][a-z0-9_-]{0,63}$/;

/** Keys whose values must never reach the audit log, however deeply nested. */
const secretKeyPattern =
  /(password|passwd|secret|token|otp|totp|cookie|authorization|api[-_]?key|credential|session|private[-_]?key|seed|mnemonic)/i;

/** Secret shapes that must not survive inside an otherwise innocent string value. */
const secretValuePatterns: readonly RegExp[] = [
  // Authorization headers and bearer tokens.
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  // JSON Web Tokens.
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  // Provider-style API keys.
  /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}/g,
];

export const auditRedacted = '[redacted]';

// Bounds mirror the `audit_logs_metadata_bounded` check (4096 bytes) with headroom, so a
// built entry always inserts: deep or wide metadata is cut down, never rejected, because
// failing an audit write must not fail (or silently skip) the action being audited.
const maxMetadataDepth = 5;
const maxMetadataKeys = 50;
const maxMetadataItems = 20;
const maxMetadataString = 500;
const maxMetadataBytes = 3500;

function redactString(value: string): string {
  let redacted = value;
  for (const pattern of secretValuePatterns) redacted = redacted.replace(pattern, auditRedacted);
  return redacted.length > maxMetadataString
    ? `${redacted.slice(0, maxMetadataString)}…`
    : redacted;
}

function redactValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (depth >= maxMetadataDepth) return auditRedacted;
  if (Array.isArray(value))
    return value.slice(0, maxMetadataItems).map((item) => redactValue(item, depth + 1));
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).slice(0, maxMetadataKeys);
    const redacted: Record<string, unknown> = {};
    for (const [key, entry] of entries) {
      if (entry === undefined) continue;
      redacted[key] = secretKeyPattern.test(key) ? auditRedacted : redactValue(entry, depth + 1);
    }
    return redacted;
  }
  // Functions, symbols and anything else unserialisable never reach the log.
  return auditRedacted;
}

/**
 * Deep-copies `metadata` with secret-looking keys and secret-shaped string values replaced by
 * `[redacted]`, bounded in depth, width and string length. The input is never mutated.
 */
export function redactAuditMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!metadata) return {};
  const redacted = redactValue(metadata, 0) as Record<string, unknown>;
  if (new TextEncoder().encode(JSON.stringify(redacted)).length > maxMetadataBytes)
    return { truncated: true };
  return redacted;
}

/**
 * Builds one audit entry, validating the action/target shape and redacting metadata.
 * Throws on a malformed action or target type: those are programmer errors in a fixed set of
 * call sites, and a silently dropped or garbled audit row is worse than a loud failure.
 */
export function buildAuditEntry(input: {
  actorId: string;
  actorRole: AccountRole;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
}): AuditEntry {
  if (!auditActionPattern.test(input.action))
    throw new TypeError(`Invalid audit action: ${input.action}`);
  if (!auditTargetTypePattern.test(input.targetType))
    throw new TypeError(`Invalid audit target type: ${input.targetType}`);
  const targetId = input.targetId ?? null;
  if (targetId !== null && (targetId.length === 0 || targetId.length > 256))
    throw new TypeError('Invalid audit target id');
  const requestId = input.requestId ?? null;
  if (requestId !== null && (requestId.length === 0 || requestId.length > 128))
    throw new TypeError('Invalid audit request id');
  return {
    actorId: input.actorId,
    actorRole: input.actorRole,
    action: input.action,
    targetType: input.targetType,
    targetId,
    metadata: redactAuditMetadata(input.metadata),
    requestId,
  };
}

/**
 * False-positive monitoring (6.12): how often moderation turns out to have been
 * wrong, computed only from recorded case outcomes — never estimated. A report
 * that ends `dismissed` was not upheld; a case that was appealed and then
 * dismissed was overturned. Rates are null (unknown) when their denominator is
 * zero, and attention flags only fire on a minimum sample so a handful of
 * early cases cannot trigger a false alarm about false positives.
 */
export type ModerationOutcomeRow = {
  status: ModerationStatus;
  reason: ModerationReason;
  subjectType: ModerationSubjectType;
  appealed: boolean;
  count: number;
};

export type ModerationQualitySummary = {
  total: number;
  byStatus: Record<ModerationStatus, number>;
  byReason: Record<ModerationReason, number>;
  bySubjectType: Record<ModerationSubjectType, number>;
  decided: number;
  /** Share of decided cases dismissed (report not upheld); null when none decided. */
  dismissalRate: number | null;
  appealed: number;
  /** Share of appealed cases that ended dismissed (overturned); null when none appealed-and-decided. */
  overturnRate: number | null;
  /** True only on a meaningful sample: dismissal >40% or overturn >25%. */
  needsAttention: boolean;
  minimumSample: number;
};

export const moderationQualityMinimumSample = 20;

export function moderationQualitySummary(
  rows: readonly ModerationOutcomeRow[],
): ModerationQualitySummary {
  const byStatus = Object.fromEntries(moderationStatuses.map((s) => [s, 0])) as Record<
    ModerationStatus,
    number
  >;
  const byReason = Object.fromEntries(moderationReasons.map((r) => [r, 0])) as Record<
    ModerationReason,
    number
  >;
  const bySubjectType = Object.fromEntries(moderationSubjectTypes.map((t) => [t, 0])) as Record<
    ModerationSubjectType,
    number
  >;
  let total = 0;
  let appealed = 0;
  let appealedDecided = 0;
  let overturned = 0;
  for (const row of rows) {
    if (!Number.isInteger(row.count) || row.count < 0)
      throw new TypeError('Invalid moderation outcome count');
    total += row.count;
    byStatus[row.status] += row.count;
    byReason[row.reason] += row.count;
    bySubjectType[row.subjectType] += row.count;
    if (row.appealed) {
      appealed += row.count;
      if (row.status === 'actioned' || row.status === 'dismissed') {
        appealedDecided += row.count;
        if (row.status === 'dismissed') overturned += row.count;
      }
    }
  }
  const decided = byStatus.actioned + byStatus.dismissed;
  const dismissalRate = decided === 0 ? null : byStatus.dismissed / decided;
  const overturnRate = appealedDecided === 0 ? null : overturned / appealedDecided;
  const needsAttention =
    (decided >= moderationQualityMinimumSample && dismissalRate !== null && dismissalRate > 0.4) ||
    (appealedDecided >= moderationQualityMinimumSample &&
      overturnRate !== null &&
      overturnRate > 0.25);
  return {
    total,
    byStatus,
    byReason,
    bySubjectType,
    decided,
    dismissalRate,
    appealed,
    overturnRate,
    needsAttention,
    minimumSample: moderationQualityMinimumSample,
  };
}

/**
 * Fraud investigation case tooling (16.08), tied to a moderation case: a
 * moderator opens an investigation from the queue, records bounded evidence
 * notes, and records a decision outcome before closing. The investigation
 * never changes the moderation case or hides a subject by itself — that
 * stays the moderation decision (16.07) — and every transition is audited
 * by the API in the same transaction. Evidence notes are internal work
 * product: they are never shown to the reporter or the subject, never
 * copied into audit metadata, and secret-shaped text is refused outright
 * rather than stored.
 */
export const investigationStatuses = ['open', 'in_progress', 'decided', 'closed'] as const;
export type InvestigationStatus = (typeof investigationStatuses)[number];

/** What a moderator asks to happen to an investigation. */
export const investigationActions = ['start', 'decide', 'close', 'reopen'] as const;
export type InvestigationAction = (typeof investigationActions)[number];

/** Recorded decision outcome; `referred` means handed to an external process, not decided here. */
export const investigationOutcomes = [
  'confirmed_fraud',
  'not_fraud',
  'inconclusive',
  'referred',
] as const;
export type InvestigationOutcome = (typeof investigationOutcomes)[number];

const investigationTransitions: Record<
  InvestigationStatus,
  Partial<Record<InvestigationAction, InvestigationStatus>>
> = {
  open: { start: 'in_progress', decide: 'decided' },
  in_progress: { decide: 'decided' },
  decided: { close: 'closed', reopen: 'in_progress' },
  closed: { reopen: 'in_progress' },
};

/** The status after `action`, or null when the transition is not legal from `status`. */
export function investigationTransition(
  status: InvestigationStatus,
  action: InvestigationAction,
): InvestigationStatus | null {
  return investigationTransitions[status][action] ?? null;
}

/** Whether an investigation still needs work (and blocks a second active one on its case). */
export function isInvestigationActive(status: InvestigationStatus): boolean {
  return status === 'open' || status === 'in_progress';
}

/** Bounds mirrored by the `fraud_investigations` / evidence check constraints. */
export const investigationSummaryMaxLength = 1000;
export const investigationEvidenceMaxLength = 2000;
export const investigationDecisionNoteMaxLength = 2000;

// Secret shapes refused in evidence/summary/decision text: an investigator
// records what was observed, never a credential. Reuses the audit redaction
// shapes plus labelled credential assignments the redactor would only mask.
const investigationSecretPatterns: readonly RegExp[] = [
  ...secretValuePatterns,
  /\b(?:password|passwd|secret|token|api[-_ ]?key|otp|totp|private[-_ ]?key)\s*[:=]\s*\S+/i,
];

/**
 * Validates one bounded investigation text field. Returns the trimmed text,
 * or null when it is empty (where required), over the bound, or contains a
 * secret-shaped value. Callers map null to a 400; the text itself is never
 * echoed back in an error or written to the audit log.
 */
export function investigationText(
  value: unknown,
  maxLength: number,
  required: boolean,
): string | null {
  if (value === undefined || value === null) return required ? null : '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return required ? null : '';
  if (trimmed.length > maxLength) return null;
  for (const pattern of investigationSecretPatterns) {
    pattern.lastIndex = 0;
    if (pattern.test(trimmed)) return null;
  }
  return trimmed;
}

/**
 * Audit coverage registry (16.16): every privileged operation and the audit
 * action it must write in the same transaction. A test pins each action to a
 * call site in the API, so adding a privileged route without auditing it —
 * or renaming an action — fails the suite instead of silently losing coverage.
 */
export const privilegedAuditOperations = [
  {
    operation: 'moderation decision (incl. hide/restore)',
    permission: 'moderation:decide',
    auditAction: 'moderation.decision',
  },
  {
    operation: 'moderation appeal',
    permission: 'moderation:report',
    auditAction: 'moderation.appeal',
  },
  {
    operation: 'privacy request decision (incl. export/erasure)',
    permission: 'privacy:decide',
    auditAction: 'privacy.decide',
  },
  { operation: 'role assignment', permission: 'roles:assign', auditAction: 'roles.assign' },
  {
    operation: 'account suspension / reinstatement',
    permission: 'users:manage',
    auditAction: 'users.suspend',
  },
  {
    operation: 'credential reset (password + authenticator)',
    permission: 'users:manage',
    auditAction: 'users.reset_credentials',
  },
  {
    operation: 'candidate claim review decision (claims-only attestation)',
    permission: 'candidates:decide',
    auditAction: 'candidate.verification.decision',
  },
  {
    operation: 'fraud investigation (open, evidence, decision, close, reopen)',
    permission: 'moderation:decide',
    auditAction: 'moderation.investigation',
  },
] as const satisfies readonly {
  operation: string;
  permission: Permission;
  auditAction: string;
}[];

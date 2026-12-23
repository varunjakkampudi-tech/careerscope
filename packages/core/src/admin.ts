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
  // An unknown stored role holds no permissions at all. Walking the
  // hierarchy without this guard would never break and would grant the
  // full set — the exact opposite of failing closed.
  if (!isAccountRole(role)) return [];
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
  // Unknown stored values fail closed instead of throwing on the lookup
  // (or resolving through the object prototype, e.g. `__proto__`).
  if (!moderationStatuses.includes(status) || !moderationActions.includes(action)) return null;
  return moderationTransitions[status][action] ?? null;
}

/**
 * Separation of duties: the reporter of a case can never work it, and neither
 * can the person the case is about. Holding `moderation:decide` does not let
 * a moderator (or admin) decide, reopen or investigate their own report — or
 * dismiss a case whose subject is their own account/profile, which would let
 * a privileged subject bury a complaint about themselves. Another moderator
 * must pick it up. The reporter's own appeal is unaffected; it is not a
 * moderation decision. Other subject kinds (job, message, service, other)
 * name things, not the actor, so they never conflict by identifier alone.
 */
export function canModerateCase(input: {
  actorId: string;
  // Null once the reporter's account is erased (the FK nulls out): a
  // deleted reporter cannot be the live actor, so that alone is no
  // conflict, while the subject check below still applies.
  reporterId: string | null;
  subjectType?: ModerationSubjectType;
  subjectId?: string;
}): boolean {
  // Identifiers compare trimmed: a whitespace variant of the same id is
  // still the same person, and an empty actor id conflicts with everything
  // rather than moderating as nobody.
  const actorId = typeof input.actorId === 'string' ? input.actorId.trim() : '';
  const reporterId = typeof input.reporterId === 'string' ? input.reporterId.trim() : null;
  // Separation of duties cannot be verified against a malformed (empty)
  // reporter, so that conflicts with everyone rather than with nobody.
  if (actorId === '' || reporterId === '' || actorId === reporterId) return false;
  // An unrecognised stored subject type cannot prove the case is about a
  // thing rather than the actor, so it conflicts like an unknown status
  // elsewhere in this module instead of skipping the subject check.
  if (input.subjectType !== undefined && !moderationSubjectTypes.includes(input.subjectType))
    return false;
  const subjectId = typeof input.subjectId === 'string' ? input.subjectId.trim() : '';
  if (input.subjectType === 'account' || input.subjectType === 'profile') {
    // A case about an account/profile whose subject is missing might be
    // about the actor; only a known, different subject clears the check.
    if (subjectId === '' || subjectId === actorId) return false;
  } else if (input.subjectType === undefined && subjectId !== '' && subjectId === actorId) {
    // No subject kind was supplied, so a subject identifier equal to the
    // actor cannot be dismissed as naming a thing, not the actor.
    return false;
  }
  return true;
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
  if (!privacyRequestStatuses.includes(status) || !privacyRequestActions.includes(action))
    return null;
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
  if (!isPrivacyRequestOpen(status)) return false;
  // An unreadable due date (or clock) on an open request cannot prove the
  // statutory window is still running, so it reads as overdue, not safe.
  if (!Number.isFinite(dueAt.getTime()) || !Number.isFinite(now.getTime())) return true;
  return now.getTime() > dueAt.getTime();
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
  /(password|passwd|passphrase|secret|token|otp|totp|cookie|authorization|bearer|api[-_]?key|access[-_]?key|encryption[-_]?key|signing[-_]?key|master[-_]?key|credential|session|private[-_]?key|seed|mnemonic|recovery[-_]?code|backup[-_]?code|(^|[-_])pin($|[-_A-Z])|pin$|(^|[-_])(auth(?!or)|jwt|salt)($|[-_A-Z])|auth(?!or)[A-Z]|(^|[-_])hash(?!tag)($|[-_A-Z])|[a-z]Hash($|[-_A-Z]))/i;

/** Secret shapes that must not survive inside an otherwise innocent string value. */
const secretValuePatterns: readonly RegExp[] = [
  // Authorization headers and bearer tokens.
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  // JSON Web Tokens.
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  // Provider-style API keys, hyphen and underscore forms (`sk-…`, `sk_live_…`).
  /\b(?:sk|rk|pk|xai)[-_][A-Za-z0-9_-]{8,}/g,
  /\b(?:whsec|hf|glpat|npm|sbp)[-_][A-Za-z0-9_-]{8,}/g,
  // Source-control, chat and cloud access tokens.
  /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{8,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}/g,
  /\bAIza[A-Za-z0-9_-]{20,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  // Labelled credential assignments inside free text: "password: hunter2"
  // under an innocent key is still a credential, not a note.
  /\b(?:password|passwd|passphrase|totp|otp|secret|token|api[-_ ]?key|private[-_ ]?key|encryption[-_ ]?key|signing[-_ ]?key|master[-_ ]?key|recovery[-_ ]?code|pin)\s*[:=]\s*\S+/gi,
  // Camel-case labelled assignments (`encryptionKey=…`, `userPin=…`): the
  // word boundary above never fires inside a camel-case identifier.
  /\b[A-Za-z]*(?:[Ee]ncryption|[Ss]igning|[Mm]aster|[Pp]rivate|[Aa]pi|[Aa]ccess)Key\s*[:=]\s*\S+/g,
  /\b[A-Za-z]*Pin\s*[:=]\s*\S+/g,
  // Labelled assignments in prose ("password is hunter2", "otp was
  // 123456"): the copula form is the same credential disclosure as the
  // colon form. Ordinary predicate words ("password is required/expired")
  // are not values and stay readable.
  /\b(?:password|passwd|passphrase|totp|otp|secret|token|api[-_ ]?key|private[-_ ]?key|encryption[-_ ]?key|signing[-_ ]?key|master[-_ ]?key|recovery[-_ ]?code|pin)\s+(?:is|was)\s+(?!(?:required|needed|missing|expired|invalid|incorrect|reset|changed|protected|enabled|disabled|the|a|an|not|never|always)\b)\S+/gi,
  // PEM private-key blocks and credentialed URLs.
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/gi,
];

export const auditRedacted = '[redacted]';

/**
 * Count/flag metadata about a secret-named thing (`sessionsRevoked: 2`,
 * `otpChallengesInvalidated: 1`, `totpConfirmed: true`) is not itself a
 * secret. The exception is typed: only a number/boolean under a
 * count/flag-shaped key survives; a string under the same key redacts.
 */
function isCountOrFlagEntry(key: string, entry: unknown): boolean {
  return (
    (typeof entry === 'number' || typeof entry === 'boolean') &&
    /(count|revoked|invalidated|cleared|confirmed|enabled|configured|present|required|verified|at)$/i.test(
      key,
    )
  );
}

// Bounds mirror the `audit_logs_metadata_bounded` check (4096 bytes) with headroom, so a
// built entry always inserts: deep or wide metadata is cut down, never rejected, because
// failing an audit write must not fail (or silently skip) the action being audited.
const maxMetadataDepth = 5;
const maxMetadataKeys = 50;
const maxMetadataItems = 20;
const maxMetadataString = 500;
const maxMetadataBytes = 3500;

/**
 * Bounds a string without splitting a surrogate pair: a lone high
 * surrogate serialises as an unpaired `\udXXX` escape, which a jsonb
 * audit column (or a JSON reader) rejects, so the truncation itself
 * must never manufacture one from a valid astral character.
 */
function truncateBounded(value: string, maxLength: number): string {
  const bounded = value.slice(0, maxLength);
  const last = bounded.charCodeAt(bounded.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? bounded.slice(0, -1) : bounded;
}

function redactString(value: string): string {
  let redacted = value;
  for (const pattern of secretValuePatterns) redacted = redacted.replace(pattern, auditRedacted);
  return redacted.length > maxMetadataString
    ? `${truncateBounded(redacted, maxMetadataString)}…`
    : redacted;
}

function redactValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return redactString(value);
  // A non-finite number would serialise as null and read as a real value.
  if (typeof value === 'number') return Number.isFinite(value) ? value : auditRedacted;
  if (typeof value === 'boolean' || value === null) return value;
  if (value instanceof Date)
    return Number.isFinite(value.getTime()) ? value.toISOString() : auditRedacted;
  if (typeof value === 'bigint') return value.toString();
  if (depth >= maxMetadataDepth) return auditRedacted;
  if (Array.isArray(value))
    return value.slice(0, maxMetadataItems).map((item) => redactValue(item, depth + 1));
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).slice(0, maxMetadataKeys);
    const redacted: Record<string, unknown> = {};
    for (const [key, entry] of entries) {
      if (entry === undefined) continue;
      // A secret can hide in the key itself, and `__proto__` must be stored
      // as data, never assigned through the prototype setter (which would
      // silently drop the entry and mutate the result's prototype).
      const safeKey = redactString(key) === key ? key : auditRedacted;
      Object.defineProperty(redacted, safeKey, {
        value:
          secretKeyPattern.test(key) && !isCountOrFlagEntry(key, entry)
            ? auditRedacted
            : redactValue(entry, depth + 1),
        enumerable: true,
        writable: true,
        configurable: true,
      });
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
 * DSAR export sanitisation (16.10): the export queries name their columns, but
 * several owner sections are JSON documents or free text (profile data, lead
 * notes/data, search requests, builder documents, parsed resume fields,
 * notification payloads, messages). A secret the owner pasted into a note, or
 * a nested field a future writer adds to one of those documents, must not ride
 * out in the bundle just because its column was allowlisted. This pass runs
 * over the assembled bundle: secret-named keys, secret-shaped values, labelled
 * credential assignments, binary/photo/resume-file payloads and long base64
 * blobs are redacted; strings, depth, width and array length are bounded with
 * an explicit truncation marker, never silently. Ordinary free text is kept
 * verbatim (control characters aside) — it is the owner's own data.
 * Redaction/truncation counts are returned so the bundle can state plainly
 * that sanitisation happened instead of pretending completeness.
 */
export const privacyExportMaxStringLength = 20000;
const privacyExportMaxDepth = 12;
const privacyExportMaxKeys = 200;
const privacyExportMaxItems = 1000;
export const privacyExportTruncated = '[truncated in export]';

const privacyExportSecretKeyPattern =
  /(password|passwd|passphrase|secret|token|otp|totp|cookie|authorization|bearer|api[-_]?key|access[-_]?key|signing[-_]?key|encryption[-_]?key|master[-_]?key|credential|session[-_]?(id|token)|private[-_]?key|seed|mnemonic|recovery[-_]?code|backup[-_]?code|(^|[-_])pin($|[-_A-Z])|pin$|digest|parsed[-_]?text[-_]?encrypted|photo[-_]?(bytes|data)|image[-_]?(bytes|data)|fingerprint|snippet[-_]?hash|raw[-_]?(resume|file|text)|resume[-_]?(file|bytes|content)|file[-_]?(bytes|content)|base64|(^|[-_])(auth(?!or)|jwt|salt)($|[-_A-Z])|auth(?!or)[A-Z]|(^|[-_])hash(?!tag)($|[-_A-Z])|[a-z]Hash($|[-_A-Z]))/i;

const privacyExportSecretValuePatterns: readonly RegExp[] = [
  ...secretValuePatterns,
  // Labelled credential assignments inside free text: "password: hunter2".
  /\b(password|passwd|totp|otp|secret|token|api[-_ ]?key|private[-_ ]?key)\s*[:=]\s*\S+/gi,
  // Embedded binary payloads (photo/resume bytes) as data URIs, with or
  // without parameters before the base64 marker
  // (`data:image/png;charset=utf-8;base64,…`).
  /data:(?:image|application|audio|video)\/[A-Za-z0-9.+-]+(?:;[A-Za-z0-9.+-]+=[^;,]+)*;base64,[A-Za-z0-9+/=_-]+/g,
];

export interface SanitisedPrivacyExport {
  value: unknown;
  redactedCount: number;
  truncatedCount: number;
}

export function sanitisePrivacyExport(input: unknown): SanitisedPrivacyExport {
  let redactedCount = 0;
  let truncatedCount = 0;
  const cleanString = (value: string): string => {
    // A standalone long base64/base64url blob is a binary payload, not
    // free text — including the line-wrapped form PEM-style writers emit
    // (long unbroken lines only, so spaced ordinary text never matches).
    const blobLines = value.trim().split(/\r?\n/);
    if (
      value.length >= 2000 &&
      blobLines.every((line) => /^[A-Za-z0-9+/_-]+={0,2}$/.test(line)) &&
      (blobLines.length === 1 || blobLines.every((line) => line.length >= 40))
    ) {
      redactedCount += 1;
      return auditRedacted;
    }
    let cleaned = [...value]
      .filter((char) => {
        const code = char.codePointAt(0) ?? 0;
        return (code >= 0x20 && code !== 0x7f) || char === '\n' || char === '\r' || char === '\t';
      })
      .join('');
    for (const pattern of privacyExportSecretValuePatterns) {
      pattern.lastIndex = 0;
      cleaned = cleaned.replace(pattern, (match, label?: string) => {
        redactedCount += 1;
        return typeof label === 'string' && match.toLowerCase().startsWith(label.toLowerCase())
          ? `${label}: ${auditRedacted}`
          : auditRedacted;
      });
    }
    if (cleaned.length > privacyExportMaxStringLength) {
      truncatedCount += 1;
      cleaned = `${truncateBounded(cleaned, privacyExportMaxStringLength)}…${privacyExportTruncated}`;
    }
    return cleaned;
  };
  const walk = (value: unknown, depth: number): unknown => {
    if (typeof value === 'string') return cleanString(value);
    // A non-finite number would serialise as null and read as a real value.
    if (typeof value === 'number')
      return Number.isFinite(value) ? value : ((redactedCount += 1), auditRedacted);
    if (typeof value === 'boolean' || value === null) return value;
    if (value instanceof Date) {
      if (!Number.isFinite(value.getTime())) {
        redactedCount += 1;
        return auditRedacted;
      }
      return value.toISOString();
    }
    if (typeof value === 'bigint') return value.toString();
    if (value instanceof Uint8Array) {
      redactedCount += 1;
      return auditRedacted;
    }
    if (depth >= privacyExportMaxDepth) {
      truncatedCount += 1;
      return privacyExportTruncated;
    }
    if (Array.isArray(value)) {
      const items = value.slice(0, privacyExportMaxItems).map((item) => walk(item, depth + 1));
      if (value.length > privacyExportMaxItems) {
        truncatedCount += 1;
        items.push(privacyExportTruncated);
      }
      return items;
    }
    if (typeof value === 'object') {
      // A serialised Buffer (`{type:'Buffer',data:[137,80,…]}`) is binary
      // payload in JSON clothing; the byte array must not ride out just
      // because it is numbers instead of a base64 string.
      const record = value as Record<string, unknown>;
      if (
        record.type === 'Buffer' &&
        Array.isArray(record.data) &&
        record.data.every(
          (byte) => Number.isInteger(byte) && (byte as number) >= 0 && (byte as number) <= 255,
        )
      ) {
        redactedCount += 1;
        return auditRedacted;
      }
      const entries = Object.entries(record);
      const cleaned: Record<string, unknown> = {};
      for (const [key, entry] of entries.slice(0, privacyExportMaxKeys)) {
        if (entry === undefined) continue;
        // A secret-shaped key is redacted as a key too, and `__proto__` is
        // stored as data rather than assigned through the prototype setter.
        const keyCleaned = cleanString(key);
        const safeKey = keyCleaned === key ? key : auditRedacted;
        // totpEnabledAt is a timestamp fact, not authenticator material.
        const cleanedEntry =
          key !== 'totpEnabledAt' &&
          privacyExportSecretKeyPattern.test(key) &&
          !isCountOrFlagEntry(key, entry)
            ? ((redactedCount += 1), auditRedacted)
            : walk(entry, depth + 1);
        Object.defineProperty(cleaned, safeKey, {
          value: cleanedEntry,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      if (entries.length > privacyExportMaxKeys) {
        truncatedCount += 1;
        cleaned[privacyExportTruncated] = true;
      }
      return cleaned;
    }
    redactedCount += 1;
    return auditRedacted;
  };
  return { value: walk(input, 0), redactedCount, truncatedCount };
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
  // Identifiers are stored verbatim, so they must be bounded, free of
  // whitespace/control characters and never secret-shaped themselves.
  const validIdentifier = (value: string, maxLength: number) =>
    value.length > 0 &&
    value.length <= maxLength &&
    ![...value].some((char) => {
      const point = char.codePointAt(0) ?? 0;
      return point <= 0x20 || point === 0x7f;
    }) &&
    redactString(value) === value;
  if (!validIdentifier(input.actorId, 256)) throw new TypeError('Invalid audit actor id');
  if (!isAccountRole(input.actorRole)) throw new TypeError('Invalid audit actor role');
  const targetId = input.targetId ?? null;
  if (targetId !== null && !validIdentifier(targetId, 256))
    throw new TypeError('Invalid audit target id');
  const requestId = input.requestId ?? null;
  if (requestId !== null && !validIdentifier(requestId, 128))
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
    // Unknown stored enum values must not silently become NaN buckets.
    if (
      !moderationStatuses.includes(row.status) ||
      !moderationReasons.includes(row.reason) ||
      !moderationSubjectTypes.includes(row.subjectType) ||
      typeof row.appealed !== 'boolean'
    )
      throw new TypeError('Invalid moderation outcome row');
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
  if (!investigationStatuses.includes(status) || !investigationActions.includes(action))
    return null;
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
  // A malformed bound (NaN, fractional, non-positive) refuses everything:
  // `length > NaN` is false, which would silently unbound the field.
  if (!Number.isInteger(maxLength) || maxLength <= 0) return null;
  if (value === undefined || value === null) return required ? null : '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return required ? null : '';
  if (trimmed.length > maxLength) return null;
  // Control characters (NUL above all) cannot be stored and never belong
  // in evidence text; tab and newline are the only ones allowed through.
  if (
    [...trimmed].some((char) => {
      const point = char.codePointAt(0) ?? 0;
      return (point < 0x20 && char !== '\t' && char !== '\n' && char !== '\r') || point === 0x7f;
    })
  )
    return null;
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

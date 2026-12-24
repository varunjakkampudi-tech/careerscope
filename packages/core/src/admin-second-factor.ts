/**
 * Authenticator enrolment and the privileged-role second factor (V12-4.1-012). A privileged role is refused by the
 * database unless an authenticator is confirmed (`users_admin_requires_totp`). A confirmed code is
 * recorded as the account's last accepted time step, so the same code cannot be used twice.
 * Repeated wrong or replayed codes lock the account's authenticator (see the lockout policy in
 * `totp.ts`): enrolment confirmation and every privileged sign-in path share that lockout, a
 * success clears it, and a locked attempt is refused exactly like a wrong code, so the response
 * never reveals whether an account exists, is privileged, or is locked.
 */

import type { PoolClient } from 'pg';
import { accountRoles, isAccountRole, isPrivilegedRole, type AccountRole } from './admin.js';
import { rollback } from './rollback.js';
import type { Database } from './database.js';
import {
  authenticatorUri,
  decryptTotpSecret,
  encodeBase32,
  encryptTotpSecret,
  generateTotpSecret,
  matchingStep,
  recordTotpFailure,
  totpFailureWindowMs,
  totpLockedUntil,
  type TotpFailureState,
} from './totp.js';

export type { AccountRole } from './admin.js';

/**
 * Per-account failed-code state, keyed by account id and purpose so enrolment guessing cannot
 * lock sign-in (or the reverse) and probing an unknown address records nothing. The registry is
 * process-local on purpose: the sign-in check runs inside the transaction that consumes the
 * email code, and a rejected authenticator code rolls that transaction back so the email code
 * stays usable — a failure counter written in the same transaction would be rolled back with
 * it and would never lock anything. Recording the failure here survives the rollback. The
 * trade-off is that a process restart clears the counts and each API process counts separately;
 * the email-code attempt cap and the API rate limits remain the outer bound in both cases.
 * Entries are pruned once they can no longer lock, and the map is capped so it cannot grow
 * without bound.
 */
const failureStates = new Map<string, TotpFailureState>();
const maxTrackedAccounts = 10_000;

const signInKey = (accountId: string) => `sign-in:${accountId}`;
const enrolmentKey = (ownerId: string) => `enrolment:${ownerId}`;

/** Drops state that can no longer lock: an expired lock, or failures older than the window. */
function pruneFailureStates(nowMs: number): void {
  for (const [key, state] of failureStates) {
    const stale =
      state.lockedUntilMs !== null
        ? state.lockedUntilMs <= nowMs
        : nowMs - state.lastFailureAtMs > totpFailureWindowMs;
    if (stale) failureStates.delete(key);
  }
}

function isLocked(key: string, nowMs: number): boolean {
  const state = failureStates.get(key);
  if (!state) return false;
  if (totpLockedUntil(state, nowMs) !== null) return true;
  // An expired lock or aged-out failures are cleared on sight, so the next failure starts a
  // fresh count instead of resuming the run that locked the account.
  const stale = state.lockedUntilMs !== null || nowMs - state.lastFailureAtMs > totpFailureWindowMs;
  if (stale) failureStates.delete(key);
  return false;
}

function noteFailure(key: string, nowMs: number): void {
  if (failureStates.size >= maxTrackedAccounts) {
    pruneFailureStates(nowMs);
    // Still full of live state: evict the least recently updated entry rather than grow.
    if (failureStates.size >= maxTrackedAccounts) {
      const oldest = failureStates.keys().next().value;
      if (oldest !== undefined) failureStates.delete(oldest);
    }
  }
  const next = recordTotpFailure(failureStates.get(key), nowMs);
  // Re-insert so eviction order tracks the most recent failure, not the first.
  failureStates.delete(key);
  failureStates.set(key, next);
}

function clearFailures(key: string): void {
  failureStates.delete(key);
}

/**
 * The step a code matches against a stored secret, or null. A stored value
 * that no longer decrypts (corrupt row, rotated master secret) is a refused
 * code, exactly like a wrong one: letting the decrypt throw would answer
 * sign-in with a server fault that distinguishes a privileged account, and
 * inside the sign-in transaction it would roll back the email code too.
 */
function matchingStepForStored(
  stored: string,
  code: string,
  masterSecret: Uint8Array,
  nowMs: number,
): number | null {
  try {
    return matchingStep(decryptTotpSecret(stored, masterSecret), code, nowMs);
  } catch {
    return null;
  }
}

/** Starts or restarts enrolment for an account whose authenticator is not yet confirmed. */
export async function beginTotpEnrolment(
  database: Database,
  ownerId: string,
  email: string,
  masterSecret: Uint8Array,
): Promise<{ secret: string; uri: string } | 'already-enrolled'> {
  // Restarting enrolment deliberately does not clear the enrolment failure count, so minting a
  // fresh secret is not a way around the confirm lockout.
  // One conditional write: a confirmed authenticator is never replaced, and the secret returned is always the
  // one stored. A separate read first would let a concurrent confirmation slip in between and leave a
  // returned secret that does not match the database.
  const secret = generateTotpSecret();
  const started = await database.pool.query(
    'UPDATE users SET totp_secret_enc = $2, totp_last_counter = NULL WHERE id = $1 AND totp_enabled_at IS NULL AND suspended_at IS NULL',
    [ownerId, encryptTotpSecret(secret, masterSecret)],
  );
  if ((started.rowCount ?? 0) !== 1) return 'already-enrolled';
  return { secret: encodeBase32(secret), uri: authenticatorUri(secret, email) };
}

/** Confirms enrolment with a code from the pending secret. Returns false for a wrong or reused code. */
export async function confirmTotpEnrolment(
  database: Database,
  ownerId: string,
  code: string,
  masterSecret: Uint8Array,
  nowMs = Date.now(),
): Promise<boolean> {
  const row = await database.pool.query<{ totp_secret_enc: string | null }>(
    'SELECT totp_secret_enc FROM users WHERE id = $1 AND totp_enabled_at IS NULL AND suspended_at IS NULL',
    [ownerId],
  );
  const stored = row.rows[0]?.totp_secret_enc;
  if (!stored) return false;
  // The code is checked even while locked, so a locked attempt does the same work and gets the
  // same answer as a wrong code; it neither counts nor extends the lock.
  const locked = isLocked(enrolmentKey(ownerId), nowMs);
  const step = matchingStepForStored(stored, code, masterSecret, nowMs);
  if (locked) return false;
  if (step === null) {
    noteFailure(enrolmentKey(ownerId), nowMs);
    return false;
  }
  const confirmed = await database.pool.query(
    `UPDATE users SET totp_enabled_at = now(), totp_last_counter = $2
     WHERE id = $1 AND totp_enabled_at IS NULL AND suspended_at IS NULL AND totp_secret_enc = $3`,
    [ownerId, step, stored],
  );
  if ((confirmed.rowCount ?? 0) !== 1) return false;
  clearFailures(enrolmentKey(ownerId));
  clearFailures(signInKey(ownerId));
  return true;
}

/** The role of an account and, for a privileged role, its confirmed authenticator. Null when there is no account. */
export async function accountSecondFactor(
  database: Database,
  email: string,
): Promise<{ role: AccountRole; secretEnc: string | null } | null> {
  const row = await database.pool.query<{
    role: string;
    suspended_at: Date | null;
    totp_secret_enc: string | null;
    totp_enabled_at: Date | null;
  }>('SELECT role, suspended_at, totp_secret_enc, totp_enabled_at FROM users WHERE email = $1', [
    email.trim().toLowerCase(),
  ]);
  const account = row.rows[0];
  // An unrecognised stored role fails closed as no usable account, and a
  // suspended account never yields its authenticator material.
  if (!account || !isAccountRole(account.role)) return null;
  return {
    role: account.role,
    secretEnc: account.totp_enabled_at && !account.suspended_at ? account.totp_secret_enc : null,
  };
}

/**
 * Accepts a privileged account's authenticator code only once: the step is claimed with a conditional update, so two
 * concurrent sign-ins with the same code cannot both succeed.
 */
export async function claimAdminCode(
  database: Database,
  email: string,
  code: string,
  masterSecret: Uint8Array,
  nowMs = Date.now(),
): Promise<boolean> {
  const row = await database.pool.query<{
    id: string;
    role: string;
    suspended_at: Date | null;
    totp_secret_enc: string | null;
  }>(
    'SELECT id, role, suspended_at, totp_secret_enc FROM users WHERE email = $1 AND totp_enabled_at IS NOT NULL',
    [email.trim().toLowerCase()],
  );
  const account = row.rows[0];
  // Suspension stops the second factor too, exactly as in the
  // transactional claim: a suspended account claims no code. Nor does a
  // candidate (or an unrecognised stored role): this claim is the
  // privileged second factor, and a voluntarily enrolled candidate code
  // must never satisfy it.
  if (!account?.totp_secret_enc || account.suspended_at) return false;
  if (!isAccountRole(account.role) || !isPrivilegedRole(account.role)) return false;
  const locked = isLocked(signInKey(account.id), nowMs);
  const step = matchingStepForStored(account.totp_secret_enc, code, masterSecret, nowMs);
  if (locked) return false;
  if (step === null) {
    noteFailure(signInKey(account.id), nowMs);
    return false;
  }
  const claimed = await database.pool.query(
    `UPDATE users SET totp_last_counter = $2
     WHERE id = $1 AND suspended_at IS NULL
       AND (totp_last_counter IS NULL OR totp_last_counter < $2)`,
    [account.id, step],
  );
  if ((claimed.rowCount ?? 0) !== 1) {
    // A replayed code is a failed attempt like a wrong one, so replay probing is bounded too.
    noteFailure(signInKey(account.id), nowMs);
    return false;
  }
  clearFailures(signInKey(account.id));
  return true;
}

/** Outcome of the privileged second-factor check inside a sign-in transaction. */
export type PrivilegedCodeClaim = 'not-privileged' | 'claimed' | 'rejected';

/**
 * Checks (and, on success, claims) the authenticator code a privileged account needs, inside the
 * caller's transaction and under the account row lock. Every route that can establish a session for
 * an existing account — sign-in, sign-up intent for an address that already has an account, and
 * recovery sign-in — must run this in the same transaction that consumes the email code and creates
 * the session. That ordering means neither code is burned by the other failing: a wrong email code
 * never reaches this check, and a missing or wrong authenticator code rolls the transaction back so
 * the email code stays usable until it expires. `not-privileged` covers a candidate account and an
 * address with no account yet (a genuine sign-up); a suspended account is `rejected` whatever its
 * role, so the caller answers exactly as it does for a wrong code. A wrong or replayed code is
 * recorded against the account's lockout before returning `rejected` (the registry above
 * survives the caller's rollback), and while locked even the correct code is `rejected`. A
 * missing code is not recorded: it is not a guess, and counting it would let anyone holding an
 * email code lock the account by simply omitting the authenticator code.
 */
export async function claimPrivilegedCodeInTransaction(
  client: PoolClient,
  email: string,
  code: string | undefined,
  masterSecret: Uint8Array,
  nowMs = Date.now(),
): Promise<PrivilegedCodeClaim> {
  const row = await client.query<{
    id: string;
    role: AccountRole;
    suspended_at: Date | null;
    totp_secret_enc: string | null;
    totp_enabled_at: Date | null;
  }>(
    `SELECT id, role, suspended_at, totp_secret_enc, totp_enabled_at
     FROM users WHERE email = $1 FOR UPDATE`,
    [email.trim().toLowerCase()],
  );
  const account = row.rows[0];
  if (!account) return 'not-privileged';
  if (account.suspended_at) return 'rejected';
  // An unrecognised stored role is neither a candidate nor a privileged
  // account that can step up; it is rejected whatever code is presented.
  if (!isAccountRole(account.role)) return 'rejected';
  if (!isPrivilegedRole(account.role)) return 'not-privileged';
  if (!code || !account.totp_enabled_at || !account.totp_secret_enc) return 'rejected';
  const locked = isLocked(signInKey(account.id), nowMs);
  const step = matchingStepForStored(account.totp_secret_enc, code, masterSecret, nowMs);
  if (locked) return 'rejected';
  if (step === null) {
    noteFailure(signInKey(account.id), nowMs);
    return 'rejected';
  }
  const claimed = await client.query(
    `UPDATE users SET totp_last_counter = $2
     WHERE id = $1 AND suspended_at IS NULL
       AND (totp_last_counter IS NULL OR totp_last_counter < $2)`,
    [account.id, step],
  );
  if ((claimed.rowCount ?? 0) !== 1) {
    noteFailure(signInKey(account.id), nowMs);
    return 'rejected';
  }
  clearFailures(signInKey(account.id));
  return 'claimed';
}

/**
 * Sets an account's role. Making an account privileged fails with a database error unless its authenticator
 * is confirmed. Returns false when no account has that address. A promotion revokes every live
 * session of the account in the same transaction: a session established at the lower role never
 * presented the authenticator code the higher role requires, so it must not silently gain the
 * new permissions — the person signs in again and completes the second-factor step-up.
 */
export async function setAccountRole(
  database: Database,
  email: string,
  role: AccountRole,
): Promise<boolean> {
  if (!isAccountRole(role)) throw new TypeError('Invalid account role');
  const client = await database.pool.connect();
  try {
    await client.query('BEGIN');
    const target = await client.query<{ id: string; role: string }>(
      'SELECT id, role FROM users WHERE email = $1 FOR UPDATE',
      [email.trim().toLowerCase()],
    );
    if (!target.rows[0]) {
      await rollback(client);
      return false;
    }
    await client.query('UPDATE users SET role = $2 WHERE id = $1', [target.rows[0].id, role]);
    const from = target.rows[0].role;
    const promotion = isAccountRole(from)
      ? accountRoles.indexOf(role) > accountRoles.indexOf(from)
      : role !== 'candidate';
    if (promotion)
      await client.query(
        `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now())
         WHERE owner_id = $1 AND revoked_at IS NULL`,
        [target.rows[0].id],
      );
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }
}

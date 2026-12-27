/**
 * The recovery address for an account that has lost access to its sign-in email (item 2.17). The
 * address is confirmed with a code, and recovery sign-in to the account is refused for a cooldown
 * after confirmation, so a stolen session cannot add a recovery address and use it at once.
 *
 * A recovery address must never be a sign-in address: if it were, whoever controls that mailbox
 * could recover (take over) this account. That is checked when the address is stored, again when a
 * recovery code is issued or verified (`recoveryTarget`), and the stored address is cleared when
 * another account claims it as its sign-in address (`invalidateRecoveryEmailClaims`). One address
 * can be the recovery address of only one account (`users_recovery_email_unique`).
 */

import type { PoolClient } from 'pg';
import type { Database } from './database.js';

/** Recovery sign-in is refused this long after a recovery address is confirmed. */
export const recoveryCooldownMs = 72 * 60 * 60 * 1000;

export type RecoveryStatus = {
  configured: boolean;
  verifiedAt: Date | null;
  cooldownEndsAt: Date | null;
};

/**
 * Thrown by a caller that stores a recovery address inside the transaction consuming its
 * confirmation code when the store was refused, so the whole transaction — including the
 * challenge delete — rolls back and the code stays usable. Distinct from a store failure,
 * which the caller answers differently.
 */
export class RecoveryEmailRefusedError extends Error {
  constructor() {
    super('Recovery address refused');
    this.name = 'RecoveryEmailRefusedError';
  }
}

async function updateRecoveryEmail(
  queryable: Pick<PoolClient, 'query'>,
  ownerId: string,
  address: string,
): Promise<boolean> {
  const result = await queryable.query(
    `UPDATE users SET recovery_email = $2, recovery_email_verified_at = now()
     WHERE id = $1
       AND NOT EXISTS (SELECT 1 FROM users WHERE lower(email) = $2)
       AND NOT EXISTS (
         SELECT 1 FROM users WHERE id <> $1 AND lower(recovery_email) = $2
       )`,
    [ownerId, address],
  );
  return (result.rowCount ?? 0) === 1;
}

/**
 * Stores a confirmed recovery address for one owner. It is refused when the address is already the
 * sign-in address of any account (including this one), or already the recovery address of another
 * account, so a recovery address can never point an attacker at another account and one mailbox
 * cannot recover two accounts. Returns false when it was refused.
 */
export async function setRecoveryEmail(
  database: Database,
  ownerId: string,
  email: string,
): Promise<boolean> {
  // Addresses are stored lower-case, so the guards must compare lower-case values too.
  const address = email.trim().toLowerCase();
  try {
    return await updateRecoveryEmail(database.pool, ownerId, address);
  } catch (error) {
    // A concurrent claim of the same recovery address won the unique-index race after the guard
    // above ran; that is a refusal, not a failure.
    if ((error as { code?: string }).code === '23505') return false;
    throw error;
  }
}

/**
 * `setRecoveryEmail` inside the caller's transaction, for confirming an address in the same
 * transaction that consumes its one-time code: when the store is refused or fails, the caller
 * rolls that transaction back, so the challenge survives and the same code can be retried.
 * Returns false when the address was refused. The update runs under a savepoint because losing
 * the unique-index race (23505) aborts the transaction; rolling back to the savepoint clears
 * that state so the refusal can be reported instead of masking it as a failure. Any other
 * error is rethrown after the same rollback to the savepoint, leaving the transaction usable
 * for the caller's own rollback.
 */
export async function setRecoveryEmailInTransaction(
  client: Pick<PoolClient, 'query'>,
  ownerId: string,
  email: string,
): Promise<boolean> {
  const address = email.trim().toLowerCase();
  await client.query('SAVEPOINT recovery_email_store');
  try {
    const stored = await updateRecoveryEmail(client, ownerId, address);
    await client.query('RELEASE SAVEPOINT recovery_email_store');
    return stored;
  } catch (error) {
    let recovered = true;
    try {
      await client.query('ROLLBACK TO SAVEPOINT recovery_email_store');
      await client.query('RELEASE SAVEPOINT recovery_email_store');
    } catch {
      // The connection could not be recovered to the savepoint; surface the
      // original error so the caller rolls the whole transaction back.
      recovered = false;
    }
    if (recovered && (error as { code?: string }).code === '23505') return false;
    throw error;
  }
}

/**
 * Clears every stored recovery address equal to `email`, inside the caller's transaction. Call
 * this whenever an account claims `email` as its sign-in address — registration, email change and
 * support-case email change — so the new owner of the mailbox cannot use recovery codes sent to it
 * to take over the account that had named it as a recovery address. The claiming account's own
 * recovery address is cleared too when it equals its new sign-in address.
 */
export async function invalidateRecoveryEmailClaims(
  client: Pick<PoolClient, 'query'>,
  email: string,
): Promise<void> {
  await client.query(
    `UPDATE users SET recovery_email = NULL, recovery_email_verified_at = NULL
     WHERE lower(recovery_email) = $1`,
    [email.trim().toLowerCase()],
  );
}

/**
 * Removes the owner's recovery address. Recovery sign-in is unavailable until
 * one is confirmed again. Returns true only when an address was actually
 * configured, so a repeated removal is a silent no-op: the caller must not
 * send a "recovery address removed" notice for a removal that changed
 * nothing.
 */
export async function removeRecoveryEmail(database: Database, ownerId: string): Promise<boolean> {
  const result = await database.pool.query(
    `UPDATE users SET recovery_email = NULL, recovery_email_verified_at = NULL
     WHERE id = $1 AND recovery_email IS NOT NULL`,
    [ownerId],
  );
  return (result.rowCount ?? 0) === 1;
}

/** The owner's recovery status. Only the configured flag and the dates are returned, never the address. */
export async function recoveryStatus(database: Database, ownerId: string): Promise<RecoveryStatus> {
  const result = await database.pool.query<{ verified_at: Date | null }>(
    'SELECT recovery_email_verified_at AS verified_at FROM users WHERE id = $1',
    [ownerId],
  );
  const verifiedAt = result.rows[0]?.verified_at ?? null;
  return {
    configured: verifiedAt !== null,
    verifiedAt,
    cooldownEndsAt: verifiedAt ? new Date(verifiedAt.getTime() + recoveryCooldownMs) : null,
  };
}

/**
 * The account and recovery address for a sign-in email, when recovery is allowed now: a recovery
 * address is confirmed and the cooldown has passed. A recovery address that has since become a
 * sign-in address — this account's own, or another account's — is never a target, even if the
 * stored row was not cleared when the address was claimed. Returns null for every other case, so
 * the caller cannot tell an unknown account from one without recovery.
 */
export async function recoveryTarget(
  database: Database,
  email: string,
): Promise<{ ownerId: string; recoveryEmail: string } | null> {
  const result = await database.pool.query<{ id: string; recovery_email: string }>(
    `SELECT id, recovery_email FROM users
     WHERE email = $1
       AND recovery_email IS NOT NULL
       AND lower(recovery_email) <> lower(email)
       AND NOT EXISTS (
         SELECT 1 FROM users other
         WHERE other.id <> users.id AND lower(other.email) = lower(users.recovery_email)
       )
       AND recovery_email_verified_at <= now() - ($2::bigint * interval '1 millisecond')`,
    [email.trim().toLowerCase(), recoveryCooldownMs],
  );
  const row = result.rows[0];
  return row ? { ownerId: row.id, recoveryEmail: row.recovery_email } : null;
}

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Database } from './database.js';
import { Auth } from './auth.js';
import { EmailChangeRequests } from './email-change-requests.js';
import { recoveryTarget, setRecoveryEmail } from './recovery-email.js';

// A recovery address must never point at another account's sign-in address, and case must not
// change that answer (V12 item 2.17). Addresses are stored lower-case.
test(
  'a recovery address is refused when another account uses it in any letter case',
  { timeout: 60_000 },
  async () => {
    const configured = process.env.DATABASE_URL;
    assert.ok(configured, 'integration test requires an isolated DATABASE_URL');
    const url = new URL(configured);
    assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
    const admin = new Database(configured);
    const name = `test_${randomUUID().replaceAll('-', '')}`;
    await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
    url.pathname = `/${name}`;
    const database = new Database(url.href);
    try {
      await migrate(database.db, {
        migrationsFolder: fileURLToPath(new URL('../../../migrations', import.meta.url)),
      });
      const ownerId = randomUUID();
      await database.pool.query('INSERT INTO users (id, email) VALUES ($1, $2), ($3, $4)', [
        ownerId,
        'owner@example.test',
        randomUUID(),
        'other@example.test',
      ]);

      assert.equal(
        await setRecoveryEmail(database, ownerId, 'Other@Example.test'),
        false,
        'a case variant of another account address is refused',
      );
      assert.equal(
        await setRecoveryEmail(database, ownerId, 'OWNER@example.test'),
        false,
        'the account own sign-in address is refused as well',
      );
      assert.equal(await setRecoveryEmail(database, ownerId, 'Backup@Example.test'), true);

      // Recovery is allowed only after the cooldown: move the confirmation back 73 hours.
      await database.pool.query(
        "UPDATE users SET recovery_email_verified_at = now() - interval '73 hours' WHERE id = $1",
        [ownerId],
      );
      assert.deepEqual(await recoveryTarget(database, 'OWNER@Example.test'), {
        ownerId,
        recoveryEmail: 'backup@example.test',
      });

      // One address can recover only one account.
      const secondId = randomUUID();
      await database.pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [
        secondId,
        'second@example.test',
      ]);
      assert.equal(
        await setRecoveryEmail(database, secondId, 'BACKUP@example.test'),
        false,
        'an address already recovering another account is refused',
      );

      // If the recovery address later becomes a sign-in address anyway (here by a direct insert
      // that bypasses every claim path), it stops being a recovery target at once: its mailbox
      // must never receive a code that signs in to the first account.
      await database.pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [
        randomUUID(),
        'backup@example.test',
      ]);
      assert.equal(
        await recoveryTarget(database, 'owner@example.test'),
        null,
        'a recovery address claimed as a sign-in address is never a target',
      );

      // Registration claiming an address clears the recovery claim on it in the same step.
      assert.equal(await setRecoveryEmail(database, secondId, 'future@example.test'), true);
      await new Auth(database).register('Future@Example.test', 'a-long-enough-password');
      const cleared = await database.pool.query<{ recovery_email: string | null }>(
        'SELECT recovery_email FROM users WHERE id = $1',
        [secondId],
      );
      assert.equal(cleared.rows[0]?.recovery_email, null, 'registration clears the claim');

      // An email change claiming an address clears the recovery claim on it, including the
      // changing account's own claim on its new sign-in address.
      const changerId = randomUUID();
      await database.pool.query(
        'INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())',
        [changerId, 'changer@example.test'],
      );
      assert.equal(await setRecoveryEmail(database, changerId, 'claimed@example.test'), true);
      const secret = Buffer.alloc(32, 47);
      const changes = new EmailChangeRequests(database.pool);
      const codes = await changes.begin(changerId, 'claimed@example.test', secret);
      assert.ok(codes);
      assert.equal(
        await changes.verify({
          ownerId: changerId,
          address: 'current',
          code: codes.currentCode,
          secret,
        }),
        'accepted',
      );
      assert.equal(
        await changes.verify({ ownerId: changerId, address: 'new', code: codes.newCode, secret }),
        'completed',
      );
      const changed = await database.pool.query<{
        email: string;
        recovery_email: string | null;
      }>('SELECT email, recovery_email FROM users WHERE id = $1', [changerId]);
      assert.equal(changed.rows[0]?.email, 'claimed@example.test');
      assert.equal(
        changed.rows[0]?.recovery_email,
        null,
        'email change clears the claim on the new sign-in address',
      );
    } finally {
      await database.close();
      await admin.pool.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await admin.close();
    }
  },
);

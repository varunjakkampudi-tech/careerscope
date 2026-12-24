import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { PoolClient } from 'pg';
import {
  accountSecondFactor,
  claimAdminCode,
  claimPrivilegedCodeInTransaction,
  confirmTotpEnrolment,
} from './admin-second-factor.js';
import type { Database } from './database.js';
import {
  authenticatorUri,
  decodeBase32,
  decryptTotpSecret,
  encodeBase32,
  encryptTotpSecret,
  hotp,
  matchingStep,
  recordTotpFailure,
  timeStep,
  totpFailureWindowMs,
  totpLockedUntil,
  totpLockoutMs,
  totpMaxFailedAttempts,
  type TotpFailureState,
} from './totp.js';

// RFC 4226 Appendix D: the HOTP values for the secret "12345678901234567890".
const rfcSecret = Buffer.from('12345678901234567890', 'ascii');
const rfc4226: string[] = [
  '755224',
  '287082',
  '359152',
  '969429',
  '338314',
  '254676',
  '287922',
  '162583',
];

test('HOTP matches the RFC 4226 test vectors', () => {
  rfc4226.forEach((code, counter) => assert.equal(hotp(rfcSecret, counter), code));
});

test('a code matches its time step and the steps either side, and nothing else', () => {
  const nowMs = 59_000;
  // RFC 6238 time 59 is step 1, whose 6-digit code is 287082.
  assert.equal(matchingStep(rfcSecret, '287082', nowMs), 1);
  assert.equal(matchingStep(rfcSecret, rfc4226[0]!, nowMs), 0, 'the previous step is accepted');
  assert.equal(matchingStep(rfcSecret, rfc4226[2]!, nowMs), 2, 'the next step is accepted');
  assert.equal(matchingStep(rfcSecret, rfc4226[4]!, nowMs), null, 'two steps away is refused');
  assert.equal(matchingStep(rfcSecret, '28708', nowMs), null, 'a short code is refused');
  assert.equal(matchingStep(rfcSecret, '00000A', nowMs), null, 'a non-numeric code is refused');
});

test('base32 round-trips and the authenticator URI carries the account label and secret', () => {
  const bytes = Buffer.from('careerscope-secret-bytes', 'utf8');
  assert.deepEqual(decodeBase32(encodeBase32(bytes)), bytes);
  const uri = authenticatorUri(rfcSecret, 'admin@example.test');
  assert.match(uri, /^otpauth:\/\/totp\/CareerScope%3Aadmin%40example\.test\?/);
  assert.ok(uri.includes(`secret=${encodeBase32(rfcSecret)}`));
  assert.ok(uri.includes('algorithm=SHA1&digits=6&period=30'));
});

test('stored secrets are encrypted, decrypt only with the same key, and reject tampering', () => {
  const key = Buffer.alloc(32, 7);
  const stored = encryptTotpSecret(rfcSecret, key);
  assert.notEqual(stored, encodeBase32(rfcSecret));
  assert.deepEqual(decryptTotpSecret(stored, key), rfcSecret);
  assert.throws(() => decryptTotpSecret(stored, Buffer.alloc(32, 8)));
  const bytes = Buffer.from(stored, 'base64');
  bytes[bytes.length - 1]! ^= 1;
  assert.throws(() => decryptTotpSecret(bytes.toString('base64'), key));
});

test('the lockout policy locks on the fifth consecutive failure and then expires', () => {
  const start = 1_700_000_000_000;
  let state: TotpFailureState | undefined;
  for (let attempt = 1; attempt < totpMaxFailedAttempts; attempt += 1) {
    state = recordTotpFailure(state, start + attempt * 1000);
    assert.equal(totpLockedUntil(state, start + attempt * 1000), null, `attempt ${attempt}`);
  }
  state = recordTotpFailure(state, start + 5000);
  const lockedUntil = start + 5000 + totpLockoutMs;
  assert.equal(totpLockedUntil(state, start + 5000), lockedUntil, 'the fifth failure locks');
  assert.equal(
    totpLockedUntil(state, lockedUntil - 1),
    lockedUntil,
    'still locked just before expiry',
  );
  assert.equal(totpLockedUntil(state, lockedUntil), null, 'the lock expires on time');

  // Attempts while locked neither count nor extend the lock, so spamming cannot keep the
  // account locked past the original expiry.
  const during = recordTotpFailure(state, start + 60_000);
  assert.deepEqual(during, state);
  assert.equal(totpLockedUntil(during, lockedUntil), null);

  // The first failure after expiry starts a fresh count instead of re-locking at once.
  const after = recordTotpFailure(state, lockedUntil + 1000);
  assert.equal(after.failures, 1);
  assert.equal(totpLockedUntil(after, lockedUntil + 1000), null);
});

test('failures spaced beyond the window do not add up to a lock', () => {
  const start = 1_700_000_000_000;
  let state: TotpFailureState | undefined;
  for (let attempt = 0; attempt < totpMaxFailedAttempts * 2; attempt += 1) {
    state = recordTotpFailure(state, start + attempt * (totpFailureWindowMs + 1));
    assert.equal(state.failures, 1, 'each spaced failure restarts the count');
    assert.equal(totpLockedUntil(state, start + attempt * (totpFailureWindowMs + 1)), null);
  }
});

// Function-level lockout checks against stubbed database rows. Each test uses a fresh account
// id, so the process-local failure registry cannot leak between tests.
const lockoutMasterSecret = Buffer.alloc(32, 11);
const lockoutSecret = Buffer.alloc(20, 23);
const lockoutStart = 1_700_000_000_000;

const correctCode = (nowMs: number) => hotp(lockoutSecret, timeStep(nowMs));
const wrongCode = (nowMs: number) => {
  const valid = new Set([-1, 0, 1].map((drift) => hotp(lockoutSecret, timeStep(nowMs) + drift)));
  return ['000000', '111111', '222222', '333333'].find((code) => !valid.has(code))!;
};

/** A stub account row plus the conditional last-counter claim the real queries perform. */
function stubAccount(role: string) {
  const account = {
    id: randomUUID(),
    role,
    suspended_at: null,
    totp_secret_enc: encryptTotpSecret(lockoutSecret, lockoutMasterSecret),
    totp_enabled_at: new Date(lockoutStart),
    lastCounter: null as number | null,
  };
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql.startsWith('SELECT')) return { rows: [account], rowCount: 1 };
    const step = params[1] as number;
    if (account.lastCounter !== null && account.lastCounter >= step)
      return { rows: [], rowCount: 0 };
    account.lastCounter = step;
    return { rows: [], rowCount: 1 };
  };
  return { account, query };
}

test('privileged sign-in locks after five wrong codes, refuses the correct code, then recovers', async () => {
  const { account, query } = stubAccount('admin');
  const client = { query } as unknown as PoolClient;
  const email = 'locked-admin@example.test';
  const claim = (code: string | undefined, nowMs: number) =>
    claimPrivilegedCodeInTransaction(client, email, code, lockoutMasterSecret, nowMs);

  // A missing code is not a guess: omitting it any number of times never locks the account.
  for (let attempt = 0; attempt < totpMaxFailedAttempts * 2; attempt += 1)
    assert.equal(await claim(undefined, lockoutStart), 'rejected');

  for (let attempt = 0; attempt < totpMaxFailedAttempts; attempt += 1)
    assert.equal(await claim(wrongCode(lockoutStart), lockoutStart), 'rejected');

  // Locked: even the correct code is refused, with the same outcome as a wrong code.
  assert.equal(await claim(correctCode(lockoutStart), lockoutStart), 'rejected');
  assert.equal(account.lastCounter, null, 'no step was claimed while locked');

  // After the lock expires the correct code claims again.
  const afterLock = lockoutStart + totpLockoutMs + 1000;
  assert.equal(await claim(correctCode(afterLock), afterLock), 'claimed');

  // That success cleared the count: four more failures do not lock, and the next correct
  // code (a later step) still claims.
  for (let attempt = 0; attempt < totpMaxFailedAttempts - 1; attempt += 1)
    assert.equal(await claim(wrongCode(afterLock), afterLock), 'rejected');
  const later = afterLock + 31_000;
  assert.equal(await claim(correctCode(later), later), 'claimed');
});

test('a replayed privileged code counts toward the lockout', async () => {
  const { query } = stubAccount('admin');
  const client = { query } as unknown as PoolClient;
  const email = 'replay-admin@example.test';
  const code = correctCode(lockoutStart);
  assert.equal(
    await claimPrivilegedCodeInTransaction(client, email, code, lockoutMasterSecret, lockoutStart),
    'claimed',
  );
  // Replaying the spent code is refused; enough replays lock the account, so even the next
  // fresh code is refused until the lock expires.
  for (let attempt = 0; attempt < totpMaxFailedAttempts; attempt += 1)
    assert.equal(
      await claimPrivilegedCodeInTransaction(
        client,
        email,
        code,
        lockoutMasterSecret,
        lockoutStart,
      ),
      'rejected',
    );
  const nextStep = lockoutStart + 31_000;
  assert.equal(
    await claimPrivilegedCodeInTransaction(
      client,
      email,
      correctCode(nextStep),
      lockoutMasterSecret,
      nextStep,
    ),
    'rejected',
    'locked by replay attempts',
  );
  const afterLock = lockoutStart + totpLockoutMs + 1000;
  assert.equal(
    await claimPrivilegedCodeInTransaction(
      client,
      email,
      correctCode(afterLock),
      lockoutMasterSecret,
      afterLock,
    ),
    'claimed',
  );
});

test('enrolment confirmation locks after five wrong codes and recovers after expiry', async () => {
  const ownerId = randomUUID();
  const stored = encryptTotpSecret(lockoutSecret, lockoutMasterSecret);
  let confirmed = false;
  const database = {
    pool: {
      query: async (sql: string) => {
        if (sql.startsWith('SELECT'))
          return { rows: confirmed ? [] : [{ totp_secret_enc: stored }], rowCount: 1 };
        confirmed = true;
        return { rows: [], rowCount: 1 };
      },
    },
  } as unknown as Database;
  const confirm = (code: string, nowMs: number) =>
    confirmTotpEnrolment(database, ownerId, code, lockoutMasterSecret, nowMs);

  for (let attempt = 0; attempt < totpMaxFailedAttempts; attempt += 1)
    assert.equal(await confirm(wrongCode(lockoutStart), lockoutStart), false);
  assert.equal(await confirm(correctCode(lockoutStart), lockoutStart), false, 'locked');
  assert.equal(confirmed, false, 'enrolment was not confirmed while locked');

  const afterLock = lockoutStart + totpLockoutMs + 1000;
  assert.equal(await confirm(correctCode(afterLock), afterLock), true, 'recovers after expiry');
  assert.equal(confirmed, true);
});

test('claimAdminCode locks after five wrong codes and a success resets the count', async () => {
  const { query } = stubAccount('admin');
  const database = { pool: { query } } as unknown as Database;
  const email = 'claim-admin@example.test';
  const claim = (code: string, nowMs: number) =>
    claimAdminCode(database, email, code, lockoutMasterSecret, nowMs);

  for (let attempt = 0; attempt < totpMaxFailedAttempts - 1; attempt += 1)
    assert.equal(await claim(wrongCode(lockoutStart), lockoutStart), false);
  assert.equal(await claim(correctCode(lockoutStart), lockoutStart), true, 'not yet locked');

  // The success reset the count, so another four failures still do not lock.
  const nextStep = lockoutStart + 31_000;
  for (let attempt = 0; attempt < totpMaxFailedAttempts - 1; attempt += 1)
    assert.equal(await claim(wrongCode(nextStep), nextStep), false);
  const later = nextStep + 31_000;
  assert.equal(await claim(correctCode(later), later), true);

  for (let attempt = 0; attempt < totpMaxFailedAttempts; attempt += 1)
    assert.equal(await claim(wrongCode(later), later), false);
  const afterFailures = later + 31_000;
  assert.equal(await claim(correctCode(afterFailures), afterFailures), false, 'locked');
  const afterLock = later + totpLockoutMs + 1000;
  assert.equal(await claim(correctCode(afterLock), afterLock), true, 'recovers after expiry');
});

test('base32 decoding refuses non-canonical secrets instead of truncating them', () => {
  for (const bad of [
    '',
    'A',
    'AAA',
    'AAAAAA',
    'MZ======',
    'MY=====',
    'MY=======',
    '====',
    'M Y======',
  ])
    assert.throws(() => decodeBase32(bad), /Invalid base32 secret/, JSON.stringify(bad));
  // Canonical padded and unpadded forms still decode (RFC 4648 vectors).
  assert.equal(decodeBase32('MY======').toString(), 'f');
  assert.equal(decodeBase32('MY').toString(), 'f');
  assert.equal(decodeBase32('MZXW6===').toString(), 'foo');
  assert.equal(decodeBase32('MZXW6YTB').toString(), 'fooba');
  assert.equal(decodeBase32('mzxw6ytb').toString(), 'fooba');
});

test('matchingStep refuses malformed clocks and secrets without throwing', () => {
  assert.equal(matchingStep(rfcSecret, rfc4226[0]!, 0), 0, 'step zero has no previous step');
  assert.equal(matchingStep(rfcSecret, '123456', -60_000), null);
  assert.equal(matchingStep(rfcSecret, '123456', Number.NaN), null);
  assert.equal(matchingStep(Buffer.alloc(0), '123456', 59_000), null);
  assert.throws(() => hotp(rfcSecret, -1), /non-negative integer/);
  assert.throws(() => hotp(Buffer.alloc(0), 0), /must not be empty/);
  assert.throws(() => encryptTotpSecret(rfcSecret, Buffer.alloc(16, 1)), /at least 32 bytes/);
  assert.throws(() => decryptTotpSecret('AAAA', Buffer.alloc(16, 1)), /at least 32 bytes/);
});

test('claimAdminCode refuses a suspended account and normalises the address', async () => {
  const { account, query } = stubAccount('admin');
  (account as { suspended_at: Date | null }).suspended_at = new Date(lockoutStart);
  const seen: unknown[][] = [];
  const database = {
    pool: {
      query: async (sql: string, params: unknown[] = []) => {
        seen.push(params);
        return query(sql, params);
      },
    },
  } as unknown as Database;
  assert.equal(
    await claimAdminCode(
      database,
      '  Suspended-Admin@Example.Test ',
      correctCode(lockoutStart),
      lockoutMasterSecret,
      lockoutStart,
    ),
    false,
  );
  assert.deepEqual(seen[0], ['suspended-admin@example.test']);
  assert.equal(account.lastCounter, null, 'no step claimed for a suspended account');
  // The second-factor lookup likewise yields no secret while suspended,
  // and an unrecognised stored role is no usable account at all.
  const suspended = await accountSecondFactor(database, 'suspended-admin@example.test');
  assert.deepEqual(suspended, { role: 'admin', secretEnc: null });
  (account as { role: string }).role = 'root';
  assert.equal(await accountSecondFactor(database, 'suspended-admin@example.test'), null);
});

test('claimAdminCode refuses candidate and unrecognised roles', async () => {
  for (const role of ['candidate', 'root']) {
    const { account, query } = stubAccount(role);
    const database = { pool: { query } } as unknown as Database;
    assert.equal(
      await claimAdminCode(
        database,
        `claim-${role}@example.test`,
        correctCode(lockoutStart),
        lockoutMasterSecret,
        lockoutStart,
      ),
      false,
      role,
    );
    assert.equal(account.lastCounter, null, `no step claimed for ${role}`);
  }
  // The transactional claim likewise rejects an unrecognised stored role
  // instead of treating it as privileged-with-TOTP.
  const { account, query } = stubAccount('root');
  const client = { query } as unknown as PoolClient;
  assert.equal(
    await claimPrivilegedCodeInTransaction(
      client,
      'claim-root-tx@example.test',
      correctCode(lockoutStart),
      lockoutMasterSecret,
      lockoutStart,
    ),
    'rejected',
  );
  assert.equal(account.lastCounter, null);
});

test('a stored secret that no longer decrypts is a refused code, not a fault', async () => {
  assert.throws(() => encryptTotpSecret(Buffer.alloc(0), lockoutMasterSecret), /at least 10 bytes/);
  assert.throws(() => encryptTotpSecret(Buffer.alloc(9), lockoutMasterSecret), /at least 10 bytes/);
  assert.throws(() => decryptTotpSecret('AAAA', lockoutMasterSecret), /Invalid stored TOTP secret/);
  // Corrupt storage on every claim path: enrolment confirmation, the
  // standalone claim and the transactional privileged claim all refuse
  // exactly like a wrong code instead of throwing.
  const corrupt = Buffer.alloc(64, 3).toString('base64');
  const enrolmentDb = {
    pool: {
      query: async () => ({ rows: [{ totp_secret_enc: corrupt }], rowCount: 1 }),
    },
  } as unknown as Database;
  assert.equal(
    await confirmTotpEnrolment(
      enrolmentDb,
      randomUUID(),
      correctCode(lockoutStart),
      lockoutMasterSecret,
      lockoutStart,
    ),
    false,
  );
  const { account, query } = stubAccount('admin');
  account.totp_secret_enc = corrupt;
  const database = { pool: { query } } as unknown as Database;
  assert.equal(
    await claimAdminCode(
      database,
      'corrupt-admin@example.test',
      correctCode(lockoutStart),
      lockoutMasterSecret,
      lockoutStart,
    ),
    false,
  );
  const client = { query } as unknown as PoolClient;
  assert.equal(
    await claimPrivilegedCodeInTransaction(
      client,
      'corrupt-admin-tx@example.test',
      correctCode(lockoutStart),
      lockoutMasterSecret,
      lockoutStart,
    ),
    'rejected',
  );
  assert.equal(account.lastCounter, null, 'no step claimed against corrupt storage');
});

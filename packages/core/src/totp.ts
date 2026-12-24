/**
 * Time-based one-time passwords (RFC 6238 over RFC 4226) for administrator sign-in (V12-4.1-012).
 * Only Node's built-in crypto is used. The secret is encrypted at rest with a key derived from the
 * application's email OTP secret, so it never appears in the database in plain text.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const stepSeconds = 30;
const digits = 6;
/** Accept the previous and next step to absorb clock drift between the server and the authenticator app. */
const driftSteps = 1;
const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += base32Alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += base32Alphabet[(value << (5 - bits)) & 31];
  return output;
}

/**
 * Strict RFC 4648 base32 decoding. Non-canonical input is refused rather
 * than silently truncated: an empty string, a length that cannot encode
 * whole bytes (1, 3 or 6 characters in the final group), wrong padding, or
 * non-zero trailing pad bits would otherwise decode to a different (often
 * empty or shortened) secret than the one that was presented, and a code
 * check against that secret could never match the authenticator's.
 */
export function decodeBase32(text: string): Buffer {
  if (typeof text !== 'string' || text.length === 0) throw new Error('Invalid base32 secret');
  const upper = text.toUpperCase();
  const padding = /=+$/.exec(upper)?.[0].length ?? 0;
  const body = padding ? upper.slice(0, -padding) : upper;
  if (body.length === 0 || body.includes('=')) throw new Error('Invalid base32 secret');
  // Characters in the final 8-character group that can encode whole bytes,
  // and the padding that group requires when padding is present at all.
  const remainder = body.length % 8;
  const requiredPadding = { 0: 0, 2: 6, 4: 4, 5: 3, 7: 1 }[remainder];
  if (requiredPadding === undefined) throw new Error('Invalid base32 secret');
  if (padding !== 0 && padding !== requiredPadding) throw new Error('Invalid base32 secret');
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const char of body) {
    const index = base32Alphabet.indexOf(char);
    if (index < 0) throw new Error('Invalid base32 secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  // Leftover bits are pad bits and must be zero in a canonical encoding.
  if (bits > 0 && (value & ((1 << bits) - 1)) !== 0) throw new Error('Invalid base32 secret');
  if (output.length === 0) throw new Error('Invalid base32 secret');
  return Buffer.from(output);
}

/** A new 160-bit secret, the size RFC 4226 recommends for HMAC-SHA1. */
export function generateTotpSecret(): Buffer {
  return randomBytes(20);
}

/** The RFC 4226 HOTP value for one counter. */
export function hotp(secret: Uint8Array, counter: number): string {
  if (!(secret instanceof Uint8Array) || secret.byteLength === 0)
    throw new Error('TOTP secret must not be empty');
  if (!Number.isSafeInteger(counter) || counter < 0)
    throw new Error('TOTP counter must be a non-negative integer');
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hash = createHmac('sha1', secret).update(message).digest();
  const offset = hash[hash.length - 1]! & 0x0f;
  const binary =
    ((hash[offset]! & 0x7f) << 24) |
    ((hash[offset + 1]! & 0xff) << 16) |
    ((hash[offset + 2]! & 0xff) << 8) |
    (hash[offset + 3]! & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function timeStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / stepSeconds);
}

/**
 * The time step a code matches, or null. The comparison is constant time for each candidate. Callers
 * must still refuse a step at or below the account's last accepted step, so a code cannot be reused.
 */
export function matchingStep(secret: Uint8Array, code: string, nowMs: number): number | null {
  // A malformed clock or secret is a refusal, not an exception: callers on
  // the sign-in path treat a throw as a server fault, which would both
  // break sign-in and distinguish it from an ordinary wrong code.
  if (
    !(secret instanceof Uint8Array) ||
    secret.byteLength === 0 ||
    typeof code !== 'string' ||
    !Number.isFinite(nowMs) ||
    nowMs < 0
  )
    return null;
  const current = timeStep(nowMs);
  const supplied = Buffer.from(code);
  for (let step = Math.max(0, current - driftSteps); step <= current + driftSteps; step += 1) {
    const candidate = Buffer.from(hotp(secret, step));
    if (candidate.length === supplied.length && timingSafeEqual(candidate, supplied)) return step;
  }
  return null;
}

/**
 * Failed-code lockout policy, shared by enrolment confirmation and the privileged sign-in check.
 * Five wrong or replayed codes in a row lock the account's authenticator for fifteen minutes;
 * a success clears the count, and failures spaced further apart than the window do not add up,
 * so an occasional mistyped code never locks anyone out. Attempts made while locked neither
 * count nor extend the lock, so spamming a locked account cannot keep its owner locked out.
 */
export const totpMaxFailedAttempts = 5;
export const totpLockoutMs = 15 * 60 * 1000;
export const totpFailureWindowMs = 15 * 60 * 1000;

/** Consecutive-failure state for one account. `lockedUntilMs` is null while the account is not locked. */
export type TotpFailureState = {
  failures: number;
  lastFailureAtMs: number;
  lockedUntilMs: number | null;
};

/** When the lock ends, or null when the state is absent, unlocked, or the lock has expired. */
export function totpLockedUntil(state: TotpFailureState | undefined, nowMs: number): number | null {
  if (!state || state.lockedUntilMs === null || state.lockedUntilMs <= nowMs) return null;
  return state.lockedUntilMs;
}

/**
 * The state after one more wrong or replayed code. A failure during a lock, or after a lock has
 * expired, starts from the rules above: during a lock the state is returned unchanged, and the
 * first failure after expiry counts as one, not as a continuation of the locked run.
 */
export function recordTotpFailure(
  state: TotpFailureState | undefined,
  nowMs: number,
): TotpFailureState {
  if (state && totpLockedUntil(state, nowMs) !== null) return state;
  const continuing =
    state !== undefined &&
    state.lockedUntilMs === null &&
    nowMs - state.lastFailureAtMs <= totpFailureWindowMs;
  const failures = continuing ? state.failures + 1 : 1;
  return {
    failures,
    lastFailureAtMs: nowMs,
    lockedUntilMs: failures >= totpMaxFailedAttempts ? nowMs + totpLockoutMs : null,
  };
}

export function authenticatorUri(secret: Uint8Array, accountEmail: string): string {
  const label = encodeURIComponent(`CareerScope:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${encodeBase32(secret)}&issuer=CareerScope&algorithm=SHA1&digits=${digits}&period=${stepSeconds}`;
}

function encryptionKey(masterSecret: Uint8Array): Buffer {
  // The master secret is the application's OTP secret, which is required to
  // be at least 32 bytes everywhere else; refuse a shorter one here too so
  // a misconfigured caller cannot quietly weaken the at-rest encryption.
  if (!(masterSecret instanceof Uint8Array) || masterSecret.byteLength < 32)
    throw new Error('TOTP master secret must be at least 32 bytes');
  return Buffer.from(
    hkdfSync('sha256', masterSecret, Buffer.alloc(0), 'careerscope-totp-secret-v1', 32),
  );
}

/** Encrypts with AES-256-GCM. The stored value is base64 of nonce, tag and ciphertext. */
export function encryptTotpSecret(secret: Uint8Array, masterSecret: Uint8Array): string {
  // An empty or trivially short secret could never produce a matching code
  // (matchingStep refuses an empty secret), so storing one would brick the
  // enrolment silently; refuse it at write time instead.
  if (!(secret instanceof Uint8Array) || secret.byteLength < 10)
    throw new Error('TOTP secret must be at least 10 bytes');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(masterSecret), nonce);
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64');
}

export function decryptTotpSecret(stored: string, masterSecret: Uint8Array): Buffer {
  const key = encryptionKey(masterSecret);
  if (typeof stored !== 'string' || stored.length === 0)
    throw new Error('Invalid stored TOTP secret');
  const bytes = Buffer.from(stored, 'base64');
  // Nonce (12) + GCM tag (16) + at least the minimum secret; anything
  // shorter is corrupt storage, refused here with one clear error instead
  // of a decoder fault from deep inside the cipher setup.
  if (bytes.byteLength < 12 + 16 + 10) throw new Error('Invalid stored TOTP secret');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
}

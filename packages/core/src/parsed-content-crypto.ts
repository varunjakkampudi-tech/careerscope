/**
 * Application-layer encryption for parsed resume text stored in PostgreSQL
 * (Stage 4.02). The extracted text is the most sensitive column in the
 * database: a database dump must not contain readable resume content.
 *
 * Envelope: `CSP1.<key-id>.<nonce>.<auth-tag>.<ciphertext>`, each part after
 * the magic base64url. AES-256-GCM with a key derived by HKDF-SHA-256 from
 * the resume storage master key under its own info string, so this cipher
 * never shares key material with the file-storage envelope (`CSR2`) or the
 * cancellation markers. The GCM additional data binds each ciphertext to its
 * owner and upload, so a row copied to another owner or upload fails to
 * decrypt instead of leaking across accounts.
 *
 * Legacy rows written before this existed hold plaintext in
 * `resume_results.parsed`. Readers accept those (see `resumes.ts`); new
 * writes always encrypt when a cipher is configured, and production wiring
 * configures one wherever resume storage is configured. Re-encrypting legacy
 * rows in place needs a backfill job run with the key present; until then a
 * dump of an old database can still contain those rows' text.
 */

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';

const envelopeMagic = 'CSP1';
const encryptionKeyInfo = 'careerscope:parsed-resume-text:aes-gcm:v1';
const keyIdInfo = 'careerscope:parsed-resume-text:key-id:v1';
const nonceBytes = 12;
const tagBytes = 16;
const keyIdBytes = 4;

const identifier = z.string().uuid();

function aad(ownerId: string, uploadId: string): Buffer {
  return Buffer.from(`careerscope:parsed-resume-text:v1:${ownerId}:${uploadId}`, 'utf8');
}

/** Encrypts and decrypts parsed resume text for one master key. */
export class ParsedContentCipher {
  private readonly encryptionKey: Buffer;
  private readonly keyId: Buffer;
  private closed = false;

  constructor(masterKey: string | Buffer) {
    const key =
      typeof masterKey === 'string'
        ? Buffer.from(
            z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .parse(masterKey),
            'hex',
          )
        : Buffer.from(masterKey);
    if (key.length !== 32) throw new Error('Parsed content master key must be 32 bytes');
    this.encryptionKey = Buffer.from(
      hkdfSync('sha256', key, Buffer.alloc(0), encryptionKeyInfo, 32),
    );
    this.keyId = Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), keyIdInfo, keyIdBytes));
    if (typeof masterKey === 'string') key.fill(0);
  }

  /** Whether a stored value is a `CSP1` envelope rather than legacy plaintext. */
  static isEncrypted(value: string): boolean {
    return value.startsWith(`${envelopeMagic}.`);
  }

  encrypt(ownerId: string, uploadId: string, text: string): string {
    // A closed cipher holds only zeroed key material; encrypting with it
    // would produce ciphertext anyone can decrypt, so refuse outright.
    if (this.closed) throw new Error('Parsed content cipher is closed');
    identifier.parse(ownerId);
    identifier.parse(uploadId);
    const nonce = randomBytes(nonceBytes);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, nonce);
    cipher.setAAD(aad(ownerId, uploadId));
    const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return [
      envelopeMagic,
      this.keyId.toString('base64url'),
      nonce.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  /**
   * Decrypts an envelope for exactly this owner and upload. A wrong key,
   * tampered bytes, or a row moved to another owner/upload throws; callers
   * must fail closed rather than fall back to treating the value as text.
   */
  decrypt(ownerId: string, uploadId: string, envelope: string): string {
    if (this.closed) throw new Error('Parsed content cipher is closed');
    identifier.parse(ownerId);
    identifier.parse(uploadId);
    const parts = envelope.split('.');
    if (parts.length !== 5 || parts[0] !== envelopeMagic)
      throw new Error('Parsed resume text envelope is invalid');
    const [keyId, nonce, tag, ciphertext] = parts
      .slice(1)
      .map((part) => Buffer.from(part, 'base64url'));
    if (
      keyId!.length !== keyIdBytes ||
      !timingSafeEqual(keyId!, this.keyId) ||
      nonce!.length !== nonceBytes ||
      tag!.length !== tagBytes
    )
      throw new Error('Parsed resume text envelope is invalid');
    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, nonce!);
    decipher.setAAD(aad(ownerId, uploadId));
    decipher.setAuthTag(tag!);
    return Buffer.concat([decipher.update(ciphertext!), decipher.final()]).toString('utf8');
  }

  /** Zeroes derived key material. The cipher is unusable afterwards. */
  close(): void {
    this.closed = true;
    this.encryptionKey.fill(0);
    this.keyId.fill(0);
  }
}

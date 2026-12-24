import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ParsedContentCipher } from './parsed-content-crypto.js';

const masterKey = 'a'.repeat(64);
const otherKey = 'b'.repeat(64);
const ownerId = randomUUID();
const uploadId = randomUUID();
const text = 'Synthetic Candidate\nSoftware Engineer with TypeScript experience.';

test('parsed text round-trips and the envelope carries no plaintext', () => {
  const cipher = new ParsedContentCipher(masterKey);
  const envelope = cipher.encrypt(ownerId, uploadId, text);
  assert.ok(ParsedContentCipher.isEncrypted(envelope));
  assert.ok(!envelope.includes('Synthetic'));
  assert.equal(cipher.decrypt(ownerId, uploadId, envelope), text);
  // A fresh nonce per write: the same text never encrypts to the same value.
  assert.notEqual(cipher.encrypt(ownerId, uploadId, text), envelope);
  cipher.close();
});

test('decryption fails closed for another owner, upload, key, or tampered bytes', () => {
  const cipher = new ParsedContentCipher(masterKey);
  const envelope = cipher.encrypt(ownerId, uploadId, text);
  assert.throws(() => cipher.decrypt(randomUUID(), uploadId, envelope));
  assert.throws(() => cipher.decrypt(ownerId, randomUUID(), envelope));
  assert.throws(() => new ParsedContentCipher(otherKey).decrypt(ownerId, uploadId, envelope));
  const parts = envelope.split('.');
  const ciphertext = Buffer.from(parts[4]!, 'base64url');
  ciphertext[0] = ciphertext[0]! ^ 1;
  parts[4] = ciphertext.toString('base64url');
  assert.throws(() => cipher.decrypt(ownerId, uploadId, parts.join('.')));
  assert.throws(() => cipher.decrypt(ownerId, uploadId, 'not-an-envelope'));
  assert.throws(() => cipher.decrypt(ownerId, uploadId, text));
  cipher.close();
});

test('legacy plaintext is not mistaken for an envelope, and bad keys are refused', () => {
  assert.equal(ParsedContentCipher.isEncrypted(text), false);
  assert.throws(() => new ParsedContentCipher('short'));
  assert.throws(() => new ParsedContentCipher(Buffer.alloc(16)));
});

test('a closed cipher refuses to encrypt or decrypt on zeroed key material', () => {
  const cipher = new ParsedContentCipher(masterKey);
  const envelope = cipher.encrypt(ownerId, uploadId, text);
  cipher.close();
  assert.throws(() => cipher.encrypt(ownerId, uploadId, text), /closed/);
  assert.throws(() => cipher.decrypt(ownerId, uploadId, envelope), /closed/);
});

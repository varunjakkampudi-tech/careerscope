import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { ParsedContentCipher } from '../../packages/core/src/parsed-content-crypto.js';
import { backfillParsedTextEncryption } from './backfill-parsed-text-encryption.js';

interface FakeRow {
  uploadId: string;
  ownerId: string;
  text: string;
}

/**
 * Minimal pool stand-in: serves legacy rows in batches and records updates.
 * `changedUploadIds` simulates a row whose plaintext changed after selection,
 * so its guarded update matches nothing.
 */
function fakeDatabase(rows: FakeRow[], changedUploadIds: ReadonlySet<string> = new Set()) {
  const updates: { uploadId: string; ownerId: string; envelope: string }[] = [];
  let cursor = 0;
  const database = {
    pool: {
      async connect() {
        return {
          async query(sql: string, params?: unknown[]) {
            if (sql.startsWith('SELECT')) {
              const limit = Number(params?.[0] ?? rows.length);
              const batch = rows.slice(cursor, cursor + limit);
              cursor += batch.length;
              return { rows: batch, rowCount: batch.length };
            }
            if (sql.startsWith('UPDATE')) {
              const [uploadId, ownerId, envelope] = params as [string, string, string];
              if (changedUploadIds.has(uploadId)) return { rows: [], rowCount: 0 };
              updates.push({ uploadId, ownerId, envelope });
              return { rows: [], rowCount: 1 };
            }
            return { rows: [], rowCount: null };
          },
          release() {},
        };
      },
    },
  };
  return { database: database as never, updates };
}

test('encrypts every legacy row across batches and the envelopes decrypt to the originals', async () => {
  const cipher = new ParsedContentCipher(randomBytes(32));
  const rows = Array.from({ length: 5 }, (_, index) => ({
    uploadId: randomUUID(),
    ownerId: randomUUID(),
    text: `Synthetic resume text ${index} with unicode: résumé`,
  }));
  const { database, updates } = fakeDatabase(rows);
  const summary = await backfillParsedTextEncryption(database, cipher, 2);
  assert.deepEqual(summary, { scanned: 5, encrypted: 5, skippedChanged: 0 });
  assert.equal(updates.length, 5);
  for (const [index, update] of updates.entries()) {
    assert.ok(ParsedContentCipher.isEncrypted(update.envelope));
    assert.equal(
      cipher.decrypt(update.ownerId, update.uploadId, update.envelope),
      rows[index]!.text,
    );
  }
  cipher.close();
});

test('a row changed underfoot is skipped, not overwritten, and counted', async () => {
  const cipher = new ParsedContentCipher(randomBytes(32));
  const changed = { uploadId: randomUUID(), ownerId: randomUUID(), text: 'before' };
  const stable = { uploadId: randomUUID(), ownerId: randomUUID(), text: 'stable' };
  const { database, updates } = fakeDatabase([changed, stable], new Set([changed.uploadId]));
  const summary = await backfillParsedTextEncryption(database, cipher, 100);
  assert.deepEqual(summary, { scanned: 2, encrypted: 1, skippedChanged: 1 });
  assert.deepEqual(
    updates.map((update) => update.uploadId),
    [stable.uploadId],
  );
  cipher.close();
});

test('no legacy rows is a clean no-op (idempotent re-run)', async () => {
  const cipher = new ParsedContentCipher(randomBytes(32));
  const { database, updates } = fakeDatabase([]);
  const summary = await backfillParsedTextEncryption(database, cipher);
  assert.deepEqual(summary, { scanned: 0, encrypted: 0, skippedChanged: 0 });
  assert.equal(updates.length, 0);
  cipher.close();
});

test('rejects an invalid batch size before touching the database', async () => {
  const cipher = new ParsedContentCipher(randomBytes(32));
  const { database } = fakeDatabase([]);
  await assert.rejects(backfillParsedTextEncryption(database, cipher, 0), /batch size/);
  await assert.rejects(backfillParsedTextEncryption(database, cipher, 1001), /batch size/);
  cipher.close();
});

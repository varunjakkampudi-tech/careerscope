import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { reencryptLegacyResumeObjects } from './reencrypt-legacy-resume-objects.js';

function fakeDatabase(ids: string[]) {
  const rows = ids.map((id) => ({
    id,
    ownerId: randomUUID(),
    resumeId: id,
    sha256: 'a'.repeat(64),
    bytes: 10,
    contentType: 'application/pdf' as const,
    objectVersion: randomUUID(),
  }));
  const database = {
    pool: {
      async query(_sql: string, params?: unknown[]) {
        const cursor = params?.[0] as string | null;
        const limit = Number(params?.[1] ?? rows.length);
        const start = cursor === null ? 0 : rows.findIndex((row) => row.id === cursor) + 1;
        return { rows: rows.slice(start, start + limit) };
      },
    },
  };
  return { database, rows };
}

test('walks queued uploads in batches, counts outcomes, and a re-run skips current objects', async () => {
  const ids = [randomUUID(), randomUUID(), randomUUID()].sort();
  const { database } = fakeDatabase(ids);
  const state = new Map<string, string>(
    ids.map((id, index) => [id, index === 2 ? 'current' : 'legacy']),
  );
  const storage = {
    async reencryptLegacyObject(object: { resumeId: string }) {
      if (state.get(object.resumeId) === 'current') return 'already-current' as const;
      state.set(object.resumeId, 'current');
      return 'reencrypted' as const;
    },
  };
  const first = await reencryptLegacyResumeObjects(database as never, storage, 2);
  assert.deepEqual(first, { scanned: 3, reencrypted: 2, alreadyCurrent: 1, failed: 0 });
  // Resumable: an interrupted/repeated pass re-encrypts nothing twice.
  const second = await reencryptLegacyResumeObjects(database as never, storage, 2);
  assert.deepEqual(second, { scanned: 3, reencrypted: 0, alreadyCurrent: 3, failed: 0 });
});

test('one failing object is counted and does not stop the rest', async () => {
  const ids = [randomUUID(), randomUUID()].sort();
  const { database } = fakeDatabase(ids);
  const storage = {
    async reencryptLegacyObject(object: { resumeId: string }) {
      if (object.resumeId === ids[0]) throw new Error('corrupt');
      return 'reencrypted' as const;
    },
  };
  const summary = await reencryptLegacyResumeObjects(database as never, storage, 100);
  assert.deepEqual(summary, { scanned: 2, reencrypted: 1, alreadyCurrent: 0, failed: 1 });
  await assert.rejects(reencryptLegacyResumeObjects(database as never, storage, 0), /batch size/);
});

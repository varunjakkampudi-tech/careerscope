import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Command } from './commands.js';
import type { Database } from './database.js';
import { ResumeUploadRepository, type ResumeUploadRecord } from './resumes.js';

/**
 * Deleting the latest parsed resume must rescore stored matches: the same
 * transaction enqueues a durable `search.recompute`, exactly as a parse
 * settlement or a correction save does. The database is a fake that records
 * every statement, so each branch of that decision is exercised without
 * PostgreSQL; the integration suite covers the real rows end to end.
 */
function fakeDelete(options: {
  uploadStatus?: ResumeUploadRecord['status'] | null;
  resultStatus?: 'parsed' | 'rejected' | null;
  isLatestParsed?: boolean;
  hasRecomputableSearch?: boolean;
}) {
  const ownerId = randomUUID();
  const uploadId = randomUUID();
  const record: ResumeUploadRecord = {
    id: uploadId,
    ownerId,
    bucket: 'synthetic-resumes',
    sha256: 'a'.repeat(64),
    bytes: 100,
    contentType: 'application/pdf',
    targetRole: null,
    versionGroupId: uploadId,
    versionNumber: 1,
    objectVersion: 'synthetic-version',
    commandId: randomUUID(),
    status: options.uploadStatus ?? 'queued',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const statements: string[] = [];
  const outbox: Command[] = [];
  const client = {
    async query(text: string, values?: unknown[]) {
      statements.push(text);
      if (text.includes('FROM resume_uploads') && text.includes('FOR UPDATE'))
        return options.uploadStatus === null
          ? { rows: [], rowCount: 0 }
          : { rows: [record], rowCount: 1 };
      if (text.includes('SELECT status FROM resume_results'))
        return options.resultStatus == null
          ? { rows: [], rowCount: 0 }
          : { rows: [{ status: options.resultStatus }], rowCount: 1 };
      if (text.includes('newest.upload_id'))
        return { rows: [], rowCount: options.isLatestParsed ? 1 : 0 };
      if (text.includes('FROM search_runs'))
        return { rows: [], rowCount: options.hasRecomputableSearch ? 1 : 0 };
      if (text.includes('INSERT INTO outbox_events')) {
        outbox.push(JSON.parse(values![1] as string) as Command);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const database = {
    pool: { connect: async () => client },
  } as unknown as Database;
  return {
    ownerId,
    uploadId,
    record,
    statements,
    outbox,
    uploads: new ResumeUploadRepository(database),
  };
}

test('deleting the latest parsed resume enqueues a match recompute in the same transaction', async () => {
  const fake = fakeDelete({
    resultStatus: 'parsed',
    isLatestParsed: true,
    hasRecomputableSearch: true,
  });
  let removed = 0;
  assert.equal(
    await fake.uploads.deleteSettled(fake.ownerId, fake.uploadId, async (record) => {
      removed += 1;
      assert.equal(record.id, fake.uploadId);
    }),
    true,
  );
  assert.equal(removed, 1);
  assert.equal(fake.outbox.length, 1);
  assert.equal(fake.outbox[0]!.type, 'search.recompute');
  assert.equal(fake.outbox[0]!.ownerId, fake.ownerId);
  assert.equal(fake.outbox[0]!.aggregateId, fake.uploadId);
  assert.equal(fake.outbox[0]!.correlationId, fake.uploadId);
  // The owner advisory lock comes before the row lock, matching search
  // creation, profile/correction saves and recompute completion, and the
  // recompute is written before the object and rows go, inside the
  // transaction that commits the deletion.
  const order = fake.statements.map((statement) =>
    statement.includes('pg_advisory_xact_lock')
      ? 'advisory'
      : statement.includes('INSERT INTO outbox_events')
        ? 'outbox'
        : statement.includes('DELETE FROM resume_results')
          ? 'delete-result'
          : statement.includes('DELETE FROM resume_uploads')
            ? 'delete-upload'
            : statement.trim(),
  );
  assert.ok(order.indexOf('BEGIN') < order.indexOf('advisory'));
  assert.ok(order.indexOf('advisory') < order.indexOf('outbox'));
  assert.ok(order.indexOf('outbox') < order.indexOf('delete-result'));
  assert.ok(order.indexOf('delete-result') < order.indexOf('delete-upload'));
  assert.ok(order.indexOf('delete-upload') < order.indexOf('COMMIT'));
  // The profile import pointer is cleared in the same transaction, so a
  // profile read never presents the deleted resume as its import source.
  const profileClear = fake.statements.find((statement) =>
    statement.includes('UPDATE candidate_profiles'),
  );
  assert.ok(profileClear?.includes("data->>'resumeId'"));
  assert.ok(profileClear?.includes('resumeImportFields'));
  assert.equal(order.includes('ROLLBACK'), false);
});

test('deleting an older parsed resume enqueues nothing; it shaped no stored matches', async () => {
  const fake = fakeDelete({
    resultStatus: 'parsed',
    isLatestParsed: false,
    hasRecomputableSearch: true,
  });
  assert.equal(await fake.uploads.deleteSettled(fake.ownerId, fake.uploadId, async () => {}), true);
  assert.deepEqual(fake.outbox, []);
  assert.ok(fake.statements.some((statement) => statement.includes('DELETE FROM resume_uploads')));
  assert.ok(fake.statements.includes('COMMIT'));
});

test('deleting a rejected resume enqueues nothing; it never shaped matches', async () => {
  const fake = fakeDelete({
    resultStatus: 'rejected',
    isLatestParsed: false,
    hasRecomputableSearch: true,
  });
  assert.equal(await fake.uploads.deleteSettled(fake.ownerId, fake.uploadId, async () => {}), true);
  assert.deepEqual(fake.outbox, []);
  assert.ok(fake.statements.includes('COMMIT'));
});

test('deleting the latest parsed resume with no recomputable searches enqueues nothing', async () => {
  const fake = fakeDelete({
    resultStatus: 'parsed',
    isLatestParsed: true,
    hasRecomputableSearch: false,
  });
  assert.equal(await fake.uploads.deleteSettled(fake.ownerId, fake.uploadId, async () => {}), true);
  assert.deepEqual(fake.outbox, []);
  assert.ok(fake.statements.includes('COMMIT'));
});

test('a failed object removal rolls the deletion and its recompute back together', async () => {
  const fake = fakeDelete({
    resultStatus: 'parsed',
    isLatestParsed: true,
    hasRecomputableSearch: true,
  });
  await assert.rejects(
    fake.uploads.deleteSettled(fake.ownerId, fake.uploadId, async () => {
      throw new Error('synthetic storage failure');
    }),
    /synthetic storage failure/,
  );
  assert.ok(fake.statements.includes('ROLLBACK'));
  assert.equal(fake.statements.includes('COMMIT'), false);
  assert.equal(
    fake.statements.some((statement) => statement.includes('DELETE FROM resume_uploads')),
    false,
  );
});

test('deleting a cancelled upload removes only the row and enqueues nothing', async () => {
  const fake = fakeDelete({ uploadStatus: 'cancelled', resultStatus: null });
  let removed = 0;
  assert.equal(
    await fake.uploads.deleteSettled(fake.ownerId, fake.uploadId, async () => {
      removed += 1;
    }),
    true,
  );
  assert.equal(removed, 0);
  assert.deepEqual(fake.outbox, []);
  assert.ok(fake.statements.some((statement) => statement.includes('DELETE FROM resume_uploads')));
  assert.ok(fake.statements.includes('COMMIT'));
});

test('deleting a missing resume still answers false and enqueues nothing', async () => {
  const fake = fakeDelete({ uploadStatus: null, resultStatus: null });
  let removed = 0;
  assert.equal(
    await fake.uploads.deleteSettled(fake.ownerId, fake.uploadId, async () => {
      removed += 1;
    }),
    false,
  );
  assert.equal(removed, 0);
  assert.deepEqual(fake.outbox, []);
  assert.ok(fake.statements.includes('ROLLBACK'));
});

test('correction saves refuse text Postgres cannot store, before touching the database', async () => {
  // The shared correction schemas accept a NUL or lone surrogate in edited
  // text; the text columns cannot hold either, so the save must fail as a
  // validation error rather than at the database (or mangled).
  let connects = 0;
  const database = {
    pool: {
      connect: async () => {
        connects += 1;
        throw new Error('database must not be reached');
      },
    },
  } as unknown as Database;
  const uploads = new ResumeUploadRepository(database);
  const ownerId = randomUUID();
  const uploadId = randomUUID();
  await assert.rejects(
    uploads.saveCorrections(ownerId, uploadId, [
      { field: 'fullName', decision: 'edited', value: 'A\u0000B' },
    ]),
    (error: unknown) => (error as Error).name === 'ZodError',
  );
  await assert.rejects(
    uploads.saveSkillCorrections(ownerId, uploadId, [
      { skill: 'TypeScript', decision: 'renamed', replacement: 'Type\ud800Script' },
    ]),
    (error: unknown) => (error as Error).name === 'ZodError',
  );
  assert.equal(connects, 0);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * DELETE foreign/nonexistent semantics, proven without a database. The fake
 * pool honours the owner/state predicates present in the SQL text, so a
 * route that drops its owner scope or its live-row predicate fails here
 * instead of being masked by the fake.
 *
 * Convention under test: an id-addressed delete answers the same 404 for a
 * foreign id, an unknown id and an already-deleted id (no existence leak,
 * repeat is not a success), while a singleton delete (recovery address)
 * stays idempotently successful but repeats no side effect.
 */

const origin = 'http://localhost:5280';
const cookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const otherId = '99999999-9999-4999-8999-999999999999';
const currentSessionId = '22222222-2222-4222-8222-222222222222';
const liveSessionId = '33333333-3333-4333-8333-333333333333';
const revokedSessionId = '44444444-4444-4444-8444-444444444444';
const expiredSessionId = '55555555-5555-4555-8555-555555555555';
const foreignSessionId = '66666666-6666-4666-8666-666666666666';
const unknownId = '77777777-7777-4777-8777-777777777777';
const ownSavedSearchId = '88888888-8888-4888-8888-888888888888';
const foreignSavedSearchId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ownResumeId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const foreignResumeId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

interface SessionRow {
  ownerId: string;
  revoked: boolean;
  expired: boolean;
}

function fakeDatabase() {
  const sessions = new Map<string, SessionRow>([
    [currentSessionId, { ownerId, revoked: false, expired: false }],
    [liveSessionId, { ownerId, revoked: false, expired: false }],
    [revokedSessionId, { ownerId, revoked: true, expired: false }],
    [expiredSessionId, { ownerId, revoked: false, expired: true }],
    [foreignSessionId, { ownerId: otherId, revoked: false, expired: false }],
  ]);
  const savedSearches = new Map<string, string>([
    [ownSavedSearchId, ownerId],
    [foreignSavedSearchId, otherId],
  ]);
  const state = { recoveryConfigured: true };
  const resumes = new Map<string, string>([
    [ownResumeId, ownerId],
    [foreignResumeId, otherId],
  ]);
  // The resume delete runs in a transaction on a pooled client. The fake
  // honours the owner predicate only when the SQL carries it, so dropping
  // the owner scope from the lock or the delete fails the resume test.
  const resumeClient = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM resume_uploads') && sql.includes('FOR UPDATE')) {
        const [rowOwnerId, id] = params as [string, string];
        const rowOwner = resumes.get(id);
        const matches =
          rowOwner !== undefined && (!sql.includes('owner_id') || rowOwner === rowOwnerId);
        if (!matches) return { rows: [], rowCount: 0 };
        return {
          rows: [
            {
              id,
              ownerId: rowOwner,
              bucket: 'synthetic-resumes',
              sha256: 'a'.repeat(64),
              bytes: 100,
              contentType: 'application/pdf',
              targetRole: null,
              versionGroupId: id,
              versionNumber: 1,
              objectVersion: 'synthetic-version',
              commandId: null,
              status: 'queued',
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT status FROM resume_results'))
        return { rows: [{ status: 'rejected' }], rowCount: 1 };
      if (sql.includes('DELETE FROM resume_uploads')) {
        const [rowOwnerId, id] = params as [string, string];
        const rowOwner = resumes.get(id);
        if (rowOwner === undefined || (sql.includes('owner_id') && rowOwner !== rowOwnerId))
          return { rows: [], rowCount: 0 };
        resumes.delete(id);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  };
  const database = {
    pool: {
      connect: async () => resumeClient,
      query: async (sql: string, params: unknown[] = []) => {
        // Live-session lookup by token (auth hook).
        if (sql.includes('token_hash') && sql.includes('access_expires_at > now()'))
          return { rows: [{ id: currentSessionId, owner_id: ownerId }], rowCount: 1 };
        if (sql.includes('UPDATE sessions SET revoked_at')) {
          const [rowOwnerId, id] = params as [string, string];
          const row = sessions.get(id);
          const matches =
            row !== undefined &&
            row.ownerId === rowOwnerId &&
            (!sql.includes('revoked_at IS NULL') || !row.revoked) &&
            (!sql.includes('expires_at > now()') || !row.expired);
          if (!matches) return { rows: [], rowCount: 0 };
          row.revoked = true;
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE users SET recovery_email = NULL')) {
          const matches =
            params[0] === ownerId &&
            (!sql.includes('recovery_email IS NOT NULL') || state.recoveryConfigured);
          if (!matches) return { rows: [], rowCount: 0 };
          state.recoveryConfigured = false;
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('DELETE FROM saved_searches')) {
          const [rowOwnerId, id] = params as [string, string];
          if (savedSearches.get(id) !== rowOwnerId) return { rows: [], rowCount: 0 };
          savedSearches.delete(id);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM users'))
          return {
            rows: [{ email: 'owner@example.test', email_verified_at: new Date() }],
            rowCount: 1,
          };
        return { rows: [], rowCount: 0 };
      },
    },
  } as unknown as Database;
  return { database, sessions, savedSearches, resumes, state };
}

async function authedApp() {
  const fake = fakeDatabase();
  const notices: string[] = [];
  const deletedObjects: string[] = [];
  const app = await createApp(fake.database, origin, async () => true, {
    resumeStorage: {
      bucket: 'synthetic-resumes',
      initialize: async () => undefined,
      put: async () => 'synthetic-version',
      get: async () => Buffer.alloc(0),
      recoverVersion: async () => null,
      delete: async (object) => {
        deletedObjects.push(object.resumeId);
      },
    },
    emailOtp: {
      secret: new Uint8Array(32),
      provider: {
        send: async () => undefined,
        sendNotice: async (notice: { subject: string }) => {
          notices.push(notice.subject);
        },
      },
    },
  });
  const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, headers, notices, deletedObjects, ...fake };
}

test('DELETE session: foreign, unknown, revoked and expired ids share one 404', async () => {
  const { app, headers, sessions } = await authedApp();
  try {
    const remove = (id: string) =>
      app.inject({ method: 'DELETE', url: `/api/account/sessions/${id}`, headers });

    assert.equal((await remove(liveSessionId)).statusCode, 204);
    assert.equal(sessions.get(liveSessionId)?.revoked, true);

    // Repeat, already-revoked, expired, foreign and unknown are the same
    // plain 404: the response never reveals which case it was.
    const gone = [];
    for (const id of [
      liveSessionId,
      revokedSessionId,
      expiredSessionId,
      foreignSessionId,
      unknownId,
    ]) {
      const response = await remove(id);
      assert.equal(response.statusCode, 404, id);
      gone.push({ code: response.json().code, message: response.json().message });
    }
    for (const body of gone) assert.deepEqual(body, gone[0]);
    assert.equal(sessions.get(foreignSessionId)?.revoked, false, 'foreign session untouched');
  } finally {
    await app.close();
  }
});

test('DELETE recovery-email: repeat succeeds silently with no second notice', async () => {
  const { app, headers, notices, state } = await authedApp();
  try {
    const remove = () =>
      app.inject({ method: 'DELETE', url: '/api/account/recovery-email', headers });

    const first = await remove();
    assert.equal(first.statusCode, 200);
    assert.deepEqual(first.json(), { configured: false });
    assert.equal(state.recoveryConfigured, false);
    assert.equal(notices.length, 1);
    assert.match(notices[0]!, /Recovery address removed/);

    // Idempotent singleton: same answer, but nothing was removed, so no
    // further "removed" notice is sent.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const repeat = await remove();
      assert.equal(repeat.statusCode, 200);
      assert.deepEqual(repeat.json(), { configured: false });
    }
    assert.equal(notices.length, 1);
  } finally {
    await app.close();
  }
});

test('DELETE saved search: foreign, unknown and repeat ids share one 404', async () => {
  const { app, headers, savedSearches } = await authedApp();
  try {
    const remove = (id: string) =>
      app.inject({ method: 'DELETE', url: `/api/saved-searches/${id}`, headers });

    const foreign = await remove(foreignSavedSearchId);
    const unknown = await remove(unknownId);
    assert.equal(foreign.statusCode, 404);
    assert.equal(unknown.statusCode, 404);
    assert.equal(foreign.json().code, unknown.json().code);
    assert.equal(foreign.json().message, unknown.json().message);
    assert.equal(savedSearches.get(foreignSavedSearchId), otherId, 'foreign row untouched');

    assert.equal((await remove(ownSavedSearchId)).statusCode, 204);
    const repeat = await remove(ownSavedSearchId);
    assert.equal(repeat.statusCode, 404);
    assert.equal(repeat.json().message, foreign.json().message);
  } finally {
    await app.close();
  }
});

test('DELETE resume: foreign, unknown and repeat ids share one 404', async () => {
  const { app, headers, resumes, deletedObjects } = await authedApp();
  try {
    const remove = (id: string) =>
      app.inject({ method: 'DELETE', url: `/api/resumes/${id}`, headers });

    const foreign = await remove(foreignResumeId);
    const unknown = await remove(unknownId);
    assert.equal(foreign.statusCode, 404);
    assert.equal(unknown.statusCode, 404);
    assert.equal(foreign.json().code, unknown.json().code);
    assert.equal(foreign.json().message, unknown.json().message);
    assert.equal(resumes.get(foreignResumeId), otherId, 'foreign resume untouched');
    assert.deepEqual(deletedObjects, [], 'no stored object removed for a 404');

    assert.equal((await remove(ownResumeId)).statusCode, 204);
    assert.equal(resumes.has(ownResumeId), false);
    assert.deepEqual(deletedObjects, [ownResumeId]);

    const repeat = await remove(ownResumeId);
    assert.equal(repeat.statusCode, 404);
    assert.equal(repeat.json().message, foreign.json().message);
  } finally {
    await app.close();
  }
});

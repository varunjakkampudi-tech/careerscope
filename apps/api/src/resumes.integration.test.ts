import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import {
  Auth,
  Database,
  maximumResumeBytes,
  ResumeUploadRepository,
  refreshCookie,
  sessionCookie,
  type ResumeObject,
} from '@careerscope/core';
import { createApp } from './app.js';

const origin = 'https://careerscope.test';
const bucket = 'synthetic-resumes';
const pdf = Buffer.from('%PDF-1.7 synthetic resume route document');
const metadata = { sha256: 'a'.repeat(64), bytes: 100, contentType: 'application/pdf' };

type Storage = NonNullable<Parameters<typeof createApp>[3]>['resumeStorage'];

/** A throwaway database with two signed-in owners, dropped when `run` finishes. */
async function withFixture(
  run: (fixture: {
    database: Database;
    uploads: ResumeUploadRepository;
    owner: { id: string; headers: Record<string, string> };
    other: { id: string; headers: Record<string, string> };
  }) => Promise<void>,
) {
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
    const auth = new Auth(database);
    const signIn = async () => {
      const id = randomUUID();
      const email = `${id}@example.test`;
      await database.pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [id, email]);
      const credentials = await auth.loginWithVerifiedEmail(email);
      assert.ok(credentials);
      const session = await auth.session(credentials.accessToken);
      assert.ok(session);
      return {
        id,
        headers: {
          origin,
          cookie: `${sessionCookie}=${credentials.accessToken}; ${refreshCookie}=${credentials.refreshToken}`,
          'x-csrf-token': session.csrf,
        },
      };
    };
    await run({
      database,
      uploads: new ResumeUploadRepository(database),
      owner: await signIn(),
      other: await signIn(),
    });
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
}

const storageStub = (overrides: Partial<NonNullable<Storage>> = {}): NonNullable<Storage> => ({
  bucket,
  initialize: async () => {},
  put: async () => 'synthetic-version',
  get: async () => pdf,
  recoverVersion: async () => null,
  delete: async () => {},
  ...overrides,
});

test(
  'settled originals are private version-bound PDF and DOCX attachments',
  { timeout: 60_000 },
  async (context) => {
    await withFixture(async ({ database, uploads, owner, other }) => {
      const files = [
        { extension: 'pdf', contentType: 'application/pdf', body: pdf },
        {
          extension: 'docx',
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          body: Buffer.from('synthetic DOCX storage fixture'),
        },
      ] as const;
      const stored = new Map<
        string,
        { id: string; object: ResumeObject; version: string; body: Buffer }
      >();
      const reads: string[] = [];
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          get: async (object, version) => {
            const file = stored.get(object.resumeId);
            assert.ok(file);
            assert.deepEqual(object, file.object);
            assert.equal(version, file.version);
            reads.push(file.id);
            return file.body;
          },
        }),
      });
      try {
        for (const file of files) {
          const sha256 = createHash('sha256').update(file.body).digest('hex');
          const storedMeta = { sha256, bytes: file.body.length, contentType: file.contentType };
          const record = await uploads.reserve(
            owner.id,
            `download-${file.extension}`,
            bucket,
            storedMeta,
          );
          const version = `fixture-${file.extension}`;
          await uploads.queueStoredUpload(owner.id, record.id, version);
          await database.pool.query(
            `INSERT INTO resume_results (upload_id, owner_id, command_id, status, parsed)
           SELECT id, owner_id, command_id, 'parsed', $2::jsonb FROM resume_uploads WHERE id = $1`,
            [
              record.id,
              JSON.stringify({
                format: file.extension,
                text: 'Synthetic resume file fixture with enough text to pass parser validation.',
                derived: { techStack: [], yearsOfExperience: null },
              }),
            ],
          );
          stored.set(record.id, {
            id: record.id,
            object: { ownerId: owner.id, resumeId: record.id, ...storedMeta },
            version,
            body: file.body,
          });

          const url = `/api/resumes/${record.id}/file`;
          const query = context.mock.method(database.pool, 'query');
          const download = await app
            .inject({ url, headers: owner.headers })
            .finally(() => query.mock.restore());
          const settlementReads = query.mock.calls.filter(
            ({ arguments: [sql] }) => typeof sql === 'string' && sql.includes('resume_results'),
          );
          assert.equal(settlementReads.length, 1);
          const [sql, parameters] = settlementReads[0]!.arguments;
          assert.match(
            String(sql).replace(/\s+/g, ' '),
            /^SELECT EXISTS \( SELECT 1 FROM resume_results WHERE owner_id = \$1 AND upload_id = \$2 AND status = 'parsed' \) AS settled$/,
          );
          assert.deepEqual(parameters, [owner.id, record.id]);
          assert.equal(await uploads.hasParsedResult(other.id, record.id), false);
          assert.equal(download.statusCode, 200, download.body);
          assert.deepEqual(download.rawPayload, file.body);
          assert.equal(download.headers['content-type'], file.contentType);
          assert.equal(download.headers['content-length'], String(file.body.length));
          assert.equal(
            download.headers['content-disposition'],
            `attachment; filename="resume.${file.extension}"`,
          );
          assert.equal(download.headers['cache-control'], 'private, no-store');
          assert.equal(download.headers['x-content-type-options'], 'nosniff');
          const signedOut = await app.inject({ url });
          assert.equal(signedOut.statusCode, 401);
          assert.equal(signedOut.headers['content-disposition'], undefined);
        }

        const pending = await uploads.reserve(owner.id, 'download-pending', bucket, metadata);
        const queued = await uploads.reserve(owner.id, 'download-queued', bucket, metadata);
        await uploads.queueStoredUpload(owner.id, queued.id, 'fixture-queued');
        const rejected = await uploads.reserve(owner.id, 'download-rejected', bucket, metadata);
        await uploads.queueStoredUpload(owner.id, rejected.id, 'fixture-rejected');
        await database.pool.query(
          `INSERT INTO resume_results (upload_id, owner_id, command_id, status, error_code)
         SELECT id, owner_id, command_id, 'rejected', 'invalid_document' FROM resume_uploads WHERE id = $1`,
          [rejected.id],
        );
        const firstId = reads[0];
        const unavailable = [
          { id: firstId, headers: other.headers },
          { id: randomUUID(), headers: owner.headers },
          { id: pending.id, headers: owner.headers },
          { id: queued.id, headers: owner.headers },
          { id: rejected.id, headers: owner.headers },
        ];
        for (const { id, headers } of unavailable) {
          const response = await app.inject({ url: `/api/resumes/${id}/file`, headers });
          assert.equal(response.statusCode, 404);
          assert.equal(response.headers['content-disposition'], undefined);
          assert.equal(response.json().message, 'Resume file not found');
        }
        assert.deepEqual(reads, [...stored.keys()]);
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'profile import provenance is owner-scoped, requires a parsed resume, and persists accepted fields',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, uploads, owner, other }) => {
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub(),
      });
      try {
        const upload = await uploads.reserve(owner.id, 'profile-import-source', bucket, metadata);
        await uploads.queueStoredUpload(owner.id, upload.id, 'synthetic-version');
        await database.pool.query(
          `INSERT INTO resume_results (upload_id, owner_id, command_id, status, parsed)
           VALUES ($1, $2, $3, 'parsed', $4::jsonb)`,
          [
            upload.id,
            owner.id,
            (await uploads.get(owner.id, upload.id))!.commandId,
            JSON.stringify({
              format: 'docx',
              text: 'Example Candidate React Engineer with relevant software experience',
              derived: { techStack: ['React'], yearsOfExperience: 3 },
            }),
          ],
        );
        const profile = {
          candidate: {
            fullName: 'Example Candidate',
            email: 'owner@example.test',
            location: 'Hyderabad',
          },
          preferences: { titles: ['React Engineer'], techStack: ['React'] },
          application: {},
          resumeId: upload.id,
          resumeImportFields: ['fullName', 'techStack'],
        };
        const accepted = await app.inject({
          method: 'PUT',
          url: '/api/profile',
          headers: owner.headers,
          payload: { revision: 0, profile },
        });
        assert.equal(accepted.statusCode, 200, accepted.body);
        assert.equal(accepted.json().profile.resumeId, upload.id);
        assert.deepEqual(accepted.json().profile.resumeImportFields, ['fullName', 'techStack']);

        const retainedEdit = await app.inject({
          method: 'PUT',
          url: '/api/profile',
          headers: owner.headers,
          payload: {
            revision: accepted.json().revision,
            profile: {
              ...accepted.json().profile,
              candidate: { ...accepted.json().profile.candidate, location: 'Pune, India' },
            },
          },
        });
        assert.equal(retainedEdit.statusCode, 200, retainedEdit.body);
        assert.equal(retainedEdit.json().profile.resumeId, upload.id);
        assert.deepEqual(retainedEdit.json().profile.resumeImportFields, ['fullName', 'techStack']);

        const newUnavailableSource = await app.inject({
          method: 'PUT',
          url: '/api/profile',
          headers: owner.headers,
          payload: {
            revision: retainedEdit.json().revision,
            profile: { ...retainedEdit.json().profile, resumeId: randomUUID() },
          },
        });
        assert.equal(newUnavailableSource.statusCode, 409);
        const unchangedAfterRejection = await app.inject({
          url: '/api/profile',
          headers: owner.headers,
        });
        assert.equal(unchangedAfterRejection.json().revision, retainedEdit.json().revision);
        assert.equal(unchangedAfterRejection.json().profile.resumeId, upload.id);
        assert.equal(unchangedAfterRejection.json().profile.candidate.location, 'Pune, India');

        const forged = await app.inject({
          method: 'PUT',
          url: '/api/profile',
          headers: other.headers,
          payload: { revision: 0, profile },
        });
        assert.equal(forged.statusCode, 409);
        assert.equal(
          (await app.inject({ url: '/api/profile', headers: other.headers })).json().profile,
          null,
        );

        await database.pool.query('DELETE FROM resume_results WHERE upload_id = $1', [upload.id]);
        const updatedWithoutAvailableSource = await app.inject({
          method: 'PUT',
          url: '/api/profile',
          headers: owner.headers,
          payload: {
            revision: retainedEdit.json().revision,
            profile: {
              ...retainedEdit.json().profile,
              candidate: { ...retainedEdit.json().profile.candidate, location: 'Pune, India' },
            },
          },
        });
        assert.equal(
          updatedWithoutAvailableSource.statusCode,
          200,
          updatedWithoutAvailableSource.body,
        );
        assert.equal(
          updatedWithoutAvailableSource.json().profile.candidate.location,
          'Pune, India',
        );
        assert.equal(updatedWithoutAvailableSource.json().profile.resumeId, null);
        assert.deepEqual(updatedWithoutAvailableSource.json().profile.resumeImportFields, []);
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'F-021: the authenticated upload endpoint queues bounded PDF and DOCX bytes idempotently and keeps them owner-scoped',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, owner, other }) => {
      const stored: ResumeObject[] = [];
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          put: async (object, body) => {
            stored.push(object);
            assert.ok(body.byteLength > 0);
            assert.equal(object.sha256, createHash('sha256').update(body).digest('hex'));
            return 'synthetic-version';
          },
        }),
      });
      try {
        const upload = (headers: Record<string, string>, payload: Buffer) =>
          app.inject({
            method: 'POST',
            url: '/api/resumes',
            headers: { ...headers, 'content-type': 'application/octet-stream' },
            payload,
          });
        const key = 'route-resume-upload';
        const atLimit = Buffer.alloc(maximumResumeBytes);
        Buffer.from('%PDF-1.7').copy(atLimit);

        assert.equal((await upload({ origin }, pdf)).statusCode, 401);

        const invalid = await upload(
          { ...owner.headers, 'idempotency-key': key },
          Buffer.from('<html>not a resume</html>'),
        );
        assert.equal(invalid.statusCode, 400);
        assert.equal(stored.length, 0);

        const oversized = await upload(
          { ...owner.headers, 'idempotency-key': 'oversized-resume' },
          Buffer.concat([atLimit, Buffer.from('x')]),
        );
        assert.equal(oversized.statusCode, 413);
        assert.equal(stored.length, 0);

        const accepted = await upload({ ...owner.headers, 'idempotency-key': key }, atLimit);
        assert.equal(accepted.statusCode, 202, accepted.body);
        assert.equal(accepted.json().status, 'queued');
        assert.equal(stored.length, 1);
        assert.equal(stored[0]?.ownerId, owner.id);
        assert.equal(stored[0]?.bytes, maximumResumeBytes);
        assert.equal(stored[0]?.contentType, 'application/pdf');

        const docx = Buffer.concat([
          Buffer.from([0x50, 0x4b, 0x03, 0x04]),
          Buffer.from('synthetic DOCX route signature'),
        ]);
        const docxAccepted = await upload(
          { ...owner.headers, 'idempotency-key': 'route-resume-docx' },
          docx,
        );
        assert.equal(docxAccepted.statusCode, 202, docxAccepted.body);
        assert.equal(docxAccepted.json().status, 'queued');
        assert.equal(
          stored[1]?.contentType,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        );
        assert.equal(stored[1]?.sha256, createHash('sha256').update(docx).digest('hex'));

        const retry = await upload({ ...owner.headers, 'idempotency-key': key }, atLimit);
        assert.equal(retry.statusCode, 202);
        assert.equal(retry.json().id, accepted.json().id);
        assert.equal(stored.length, 2, 'an idempotent retry must not write a second object');

        const otherOwnerKeyReuse = await upload(
          { ...other.headers, 'idempotency-key': key },
          atLimit,
        );
        assert.equal(otherOwnerKeyReuse.statusCode, 202, otherOwnerKeyReuse.body);
        assert.notEqual(otherOwnerKeyReuse.json().id, accepted.json().id);
        assert.equal(stored.length, 3, 'idempotency keys are scoped to their owner');

        const ownList = await app.inject({ url: '/api/resumes', headers: owner.headers });
        assert.deepEqual(
          ownList
            .json()
            .items.map((item: { id: string }) => item.id)
            .sort(),
          [accepted.json().id, docxAccepted.json().id].sort(),
        );
        const otherList = await app.inject({ url: '/api/resumes', headers: other.headers });
        assert.deepEqual(
          otherList
            .json()
            .items.map((item: { id: string }) => item.id)
            .sort(),
          [otherOwnerKeyReuse.json().id].sort(),
        );
        const foreignDetail = await app.inject({
          url: `/api/resumes/${accepted.json().id}`,
          headers: other.headers,
        });
        assert.equal(foreignDetail.statusCode, 404);
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'F-025: resume versions stay in an owner-scoped target-role series and list stable version numbers',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, uploads, owner, other }) => {
      let writes = 0;
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          put: async () => {
            writes += 1;
            return 'synthetic-version';
          },
        }),
      });
      try {
        const upload = (headers: Record<string, string>) =>
          app.inject({
            method: 'POST',
            url: '/api/resumes',
            headers: {
              ...headers,
              'content-type': 'application/octet-stream',
            },
            payload: pdf,
          });
        const markParsed = async (id: string) =>
          database.pool.query(
            `INSERT INTO resume_results (upload_id, owner_id, command_id, status, parsed)
             SELECT id, owner_id, command_id, 'parsed', $2::jsonb FROM resume_uploads WHERE id = $1
             ON CONFLICT (upload_id) DO UPDATE SET status = 'parsed', parsed = EXCLUDED.parsed, error_code = NULL`,
            [
              id,
              JSON.stringify({
                format: 'pdf',
                text: 'A synthetic parsed resume used to validate version selection.',
                derived: {},
              }),
            ],
          );
        const firstResponse = await upload({
          ...owner.headers,
          'idempotency-key': 'role-resume-first',
          'x-resume-target-role': 'Software Engineer',
        });
        assert.equal(firstResponse.statusCode, 202, firstResponse.body);
        const firstId = firstResponse.json().id as string;
        await markParsed(firstId);
        const firstList = await app.inject({ url: '/api/resumes', headers: owner.headers });
        const first = firstList.json().items[0] as {
          id: string;
          targetRole: string | null;
          versionGroupId: string;
          versionNumber: number;
        };
        assert.equal(first.id, firstId);
        assert.equal(first.targetRole, 'Software Engineer');
        assert.equal(first.versionGroupId, firstId);
        assert.equal(first.versionNumber, 1);

        const secondHeaders = {
          ...owner.headers,
          'idempotency-key': 'role-resume-second',
          'x-resume-target-role': 'Software Engineer',
          'x-resume-version-group': first.versionGroupId,
        };
        const secondResponse = await upload(secondHeaders);
        assert.equal(secondResponse.statusCode, 202, secondResponse.body);
        const secondId = secondResponse.json().id as string;
        assert.notEqual(secondId, firstId);
        const listed = await app.inject({ url: '/api/resumes', headers: owner.headers });
        const versions = listed.json().items as Array<{
          id: string;
          targetRole: string | null;
          versionGroupId: string;
          versionNumber: number;
        }>;
        assert.deepEqual(
          versions
            .filter((item) => item.versionGroupId === first.versionGroupId)
            .map((item) => [item.id, item.targetRole, item.versionNumber])
            .sort((left, right) => Number(left[2]) - Number(right[2])),
          [
            [firstId, 'Software Engineer', 1],
            [secondId, 'Software Engineer', 2],
          ],
        );
        assert.equal(
          (
            await upload({
              ...other.headers,
              'idempotency-key': 'foreign-version-attempt',
              'x-resume-target-role': 'Software Engineer',
              'x-resume-version-group': first.versionGroupId,
            })
          ).statusCode,
          409,
        );
        assert.equal(
          (
            await upload({
              ...owner.headers,
              'idempotency-key': 'role-mismatch-version',
              'x-resume-target-role': 'Product Designer',
              'x-resume-version-group': first.versionGroupId,
            })
          ).statusCode,
          409,
        );
        assert.equal(writes, 2, 'rejected series changes must not write another resume object');
        const retry = await upload(secondHeaders);
        assert.equal(retry.statusCode, 202);
        assert.equal(retry.json().id, secondId);
        assert.equal(writes, 2, 'idempotent version retries must not duplicate stored objects');

        await database.pool.query(
          `INSERT INTO resume_results (upload_id, owner_id, command_id, status, error_code)
           SELECT id, owner_id, command_id, 'rejected', 'processing_failed'
           FROM resume_uploads WHERE id = $1`,
          [secondId],
        );
        const thirdResponse = await upload({
          ...owner.headers,
          'idempotency-key': 'role-resume-after-rejection',
          'x-resume-target-role': 'Software Engineer',
          'x-resume-version-group': first.versionGroupId,
        });
        assert.equal(thirdResponse.statusCode, 202, thirdResponse.body);
        const thirdId = thirdResponse.json().id as string;
        assert.equal((await uploads.get(owner.id, thirdId))?.versionNumber, 3);
        await markParsed(thirdId);

        const cancelled = await uploads.reserve(
          owner.id,
          'role-resume-cancelled',
          bucket,
          { ...metadata, sha256: 'c'.repeat(64) },
          { targetRole: 'Software Engineer', versionGroupId: first.versionGroupId },
        );
        assert.equal(cancelled.versionNumber, 4);
        await uploads.cancelUpload(owner.id, cancelled.id, bucket, async () => {});
        assert.equal((await uploads.get(owner.id, cancelled.id))?.status, 'cancelled');
        const fifthResponse = await upload({
          ...owner.headers,
          'idempotency-key': 'role-resume-after-cancellation',
          'x-resume-target-role': 'Software Engineer',
          'x-resume-version-group': first.versionGroupId,
        });
        assert.equal(fifthResponse.statusCode, 202, fifthResponse.body);
        const fifthId = fifthResponse.json().id as string;
        assert.equal((await uploads.get(owner.id, fifthId))?.versionNumber, 5);
        await markParsed(fifthId);

        const parallel = await Promise.all([
          upload({
            ...owner.headers,
            'idempotency-key': 'role-resume-parallel-a',
            'x-resume-target-role': 'Software Engineer',
            'x-resume-version-group': first.versionGroupId,
          }),
          upload({
            ...owner.headers,
            'idempotency-key': 'role-resume-parallel-b',
            'x-resume-target-role': 'Software Engineer',
            'x-resume-version-group': first.versionGroupId,
          }),
        ]);
        assert.deepEqual(parallel.map((response) => response.statusCode).sort(), [202, 409]);
        assert.equal(writes, 5, 'a concurrent loser must not reserve another stored object');
        const sixthId = parallel.find((response) => response.statusCode === 202)!.json()
          .id as string;
        assert.equal((await uploads.get(owner.id, sixthId))?.versionNumber, 6);
        await markParsed(sixthId);
        const deletion = await app.inject({
          method: 'DELETE',
          url: `/api/resumes/${sixthId}`,
          headers: owner.headers,
        });
        assert.equal(deletion.statusCode, 204, deletion.body);

        const seventhResponse = await upload({
          ...owner.headers,
          'idempotency-key': 'role-resume-after-deletion',
          'x-resume-target-role': 'Software Engineer',
          'x-resume-version-group': first.versionGroupId,
        });
        assert.equal(seventhResponse.statusCode, 202, seventhResponse.body);
        const seventhId = seventhResponse.json().id as string;
        assert.equal((await uploads.get(owner.id, seventhId))?.versionNumber, 7);
        assert.equal(writes, 6);
        const otherList = await app.inject({ url: '/api/resumes', headers: other.headers });
        assert.equal(otherList.json().items.length, 0);
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'F-023: a candidate cancels only their own unfinished upload; queued and completed uploads return 409',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, uploads, owner, other }) => {
      const cancelled: ResumeObject[] = [];
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          cancelUpload: async (object) => {
            cancelled.push(object);
          },
        }),
      });
      try {
        const own = await uploads.reserve(owner.id, 'cancel-own-upload', bucket, metadata);
        const cancel = (id: string, headers: Record<string, string>) =>
          app.inject({ method: 'POST', url: `/api/resumes/${id}/cancel`, headers });

        const before = (await app.inject({ url: '/api/resumes', headers: owner.headers })).json();
        assert.equal(before.cancellationEnabled, true);
        assert.deepEqual(
          before.items.map((item: { id: string; cancellable: boolean }) => [
            item.id,
            item.cancellable,
          ]),
          [[own.id, true]],
        );

        // Another owner cannot see or cancel it, and the storage is never touched.
        assert.equal((await cancel(own.id, other.headers)).statusCode, 404);
        assert.equal(cancelled.length, 0);
        assert.equal((await uploads.get(owner.id, own.id))?.status, 'uploading');

        // A crashed cancel left the row in `cancelling`; the same call finishes it.
        await database.pool.query("UPDATE resume_uploads SET status = 'cancelling' WHERE id = $1", [
          own.id,
        ]);
        const listed = (await app.inject({ url: '/api/resumes', headers: owner.headers })).json();
        assert.equal(listed.items[0].cancellable, true);

        const response = await cancel(own.id, owner.headers);
        assert.equal(response.statusCode, 200);
        assert.deepEqual(response.json(), { id: own.id, status: 'cancelled' });
        assert.equal(cancelled.length, 1);
        assert.equal(cancelled[0]?.resumeId, own.id);
        assert.equal(cancelled[0]?.ownerId, owner.id);
        // Repeating is safe and does not touch storage again.
        assert.equal((await cancel(own.id, owner.headers)).json().status, 'cancelled');
        assert.equal(cancelled.length, 1);
        const after = (await app.inject({ url: '/api/resumes', headers: owner.headers })).json();
        assert.equal(after.items[0].status, 'cancelled');
        assert.equal(after.items[0].cancellable, false);

        // A stored, queued upload has a durable parse command and is not cancellable.
        const queued = await uploads.reserve(owner.id, 'cancel-queued-upload', bucket, metadata);
        await uploads.queueStoredUpload(owner.id, queued.id, 'synthetic-version');
        const queuedResponse = await cancel(queued.id, owner.headers);
        assert.equal(queuedResponse.statusCode, 409);
        assert.equal(queuedResponse.json().code, 'UPLOAD_NOT_CANCELLABLE');
        assert.equal((await uploads.get(owner.id, queued.id))?.status, 'queued');

        // A completed upload (parse result recorded) is not cancellable either.
        await database.pool.query(
          `INSERT INTO resume_results (upload_id, owner_id, command_id, status, parsed)
           SELECT id, owner_id, command_id, 'parsed', '{"text":"x"}'::jsonb FROM resume_uploads WHERE id = $1`,
          [queued.id],
        );
        const completed = await cancel(queued.id, owner.headers);
        assert.equal(completed.statusCode, 409);
        assert.equal(completed.json().code, 'UPLOAD_NOT_CANCELLABLE');
        const final = (await app.inject({ url: '/api/resumes', headers: owner.headers })).json();
        const parsed = final.items.find((item: { id: string }) => item.id === queued.id);
        assert.equal(parsed.status, 'parsed');
        assert.equal(parsed.cancellable, false);
        assert.equal(cancelled.length, 1);

        // Unknown id for the owner is a 404, not a conflict.
        assert.equal((await cancel(randomUUID(), owner.headers)).statusCode, 404);
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'F-024: resume deletion is owner-scoped and keeps database data when object removal fails',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, uploads, owner, other }) => {
      let shouldFailRemoval = true;
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          delete: async () => {
            if (shouldFailRemoval) throw new Error('synthetic storage failure');
          },
        }),
      });
      try {
        const upload = await uploads.reserve(
          owner.id,
          'delete-failure-keeps-data',
          bucket,
          metadata,
        );
        await uploads.queueStoredUpload(owner.id, upload.id, 'synthetic-version');
        const parsedText = 'Synthetic Candidate private fixture with TypeScript experience.';
        await database.pool.query(
          `INSERT INTO resume_results (upload_id, owner_id, command_id, status, parsed)
           SELECT id, owner_id, command_id, 'parsed', $2::jsonb
           FROM resume_uploads WHERE id = $1`,
          [
            upload.id,
            JSON.stringify({
              format: 'pdf',
              text: parsedText,
              derived: { techStack: ['TypeScript'], yearsOfExperience: null },
            }),
          ],
        );

        const detailUrl = `/api/resumes/${upload.id}`;
        const ownerDetail = await app.inject({ url: detailUrl, headers: owner.headers });
        assert.equal(ownerDetail.statusCode, 200);
        assert.match(String(ownerDetail.headers['cache-control']), /(?:^|,\s*)no-store(?:,|$)/i);
        assert.equal(ownerDetail.json().result.parsed.text, parsedText);
        const foreignDetail = await app.inject({ url: detailUrl, headers: other.headers });
        const unknownDetail = await app.inject({
          url: `/api/resumes/${randomUUID()}`,
          headers: other.headers,
        });
        for (const hidden of [foreignDetail, unknownDetail]) {
          assert.equal(hidden.statusCode, 404);
          assert.match(String(hidden.headers['cache-control']), /(?:^|,\s*)no-store(?:,|$)/i);
          assert.doesNotMatch(hidden.body, /Synthetic Candidate private fixture|synthetic-version/);
        }

        const foreignDelete = await app.inject({
          method: 'DELETE',
          url: `/api/resumes/${upload.id}`,
          headers: other.headers,
        });
        assert.equal(foreignDelete.statusCode, 404);
        // Foreign and unknown identifiers share one non-enumerating 404:
        // the owner-scoped delete matched no row in either case.
        const unknownDelete = await app.inject({
          method: 'DELETE',
          url: `/api/resumes/${randomUUID()}`,
          headers: other.headers,
        });
        assert.equal(unknownDelete.statusCode, 404);
        assert.deepEqual(
          { ...(unknownDelete.json() as Record<string, unknown>), requestId: 'x' },
          { ...(foreignDelete.json() as Record<string, unknown>), requestId: 'x' },
        );
        assert.ok(await uploads.get(owner.id, upload.id));

        const failedDelete = await app.inject({
          method: 'DELETE',
          url: `/api/resumes/${upload.id}`,
          headers: owner.headers,
        });
        assert.equal(failedDelete.statusCode, 500);
        assert.ok(await uploads.get(owner.id, upload.id));
        const retainedResult = await database.pool.query(
          'SELECT upload_id FROM resume_results WHERE owner_id = $1 AND upload_id = $2',
          [owner.id, upload.id],
        );
        assert.equal(retainedResult.rowCount, 1);

        shouldFailRemoval = false;
        const successfulDelete = await app.inject({
          method: 'DELETE',
          url: `/api/resumes/${upload.id}`,
          headers: owner.headers,
        });
        assert.equal(successfulDelete.statusCode, 204);
        assert.equal(await uploads.get(owner.id, upload.id), null);
        const deletedResult = await database.pool.query(
          'SELECT upload_id FROM resume_results WHERE owner_id = $1 AND upload_id = $2',
          [owner.id, upload.id],
        );
        assert.equal(deletedResult.rowCount, 0);
        const deletedDetail = await app.inject({ url: detailUrl, headers: owner.headers });
        assert.equal(deletedDetail.statusCode, 404);
        assert.match(String(deletedDetail.headers['cache-control']), /(?:^|,\s*)no-store(?:,|$)/i);
        assert.doesNotMatch(
          deletedDetail.body,
          /Synthetic Candidate private fixture|synthetic-version/,
        );
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'F-024: concurrent deletes serialize storage removal and preserve metadata until it completes',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, uploads, owner, other }) => {
      const storageEntered = Promise.withResolvers<void>();
      const finishStorage = Promise.withResolvers<void>();
      const pending: Promise<unknown>[] = [];
      const removed: { object: ResumeObject; version: string }[] = [];
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          delete: async (object, version) => {
            removed.push({ object, version });
            storageEntered.resolve();
            await finishStorage.promise;
          },
        }),
      });
      try {
        const upload = await uploads.reserve(owner.id, 'concurrent-delete-owner', bucket, metadata);
        const unrelated = await uploads.reserve(
          other.id,
          'concurrent-delete-other',
          bucket,
          metadata,
        );
        await uploads.queueStoredUpload(owner.id, upload.id, 'concurrent-delete-storage-version');
        await database.pool.query(
          'INSERT INTO resume_results (upload_id, owner_id, command_id, status, parsed) SELECT id, owner_id, command_id, $2, $3::jsonb FROM resume_uploads WHERE id = $1',
          [upload.id, 'parsed', JSON.stringify({ name: 'Synthetic Candidate' })],
        );
        const requestDelete = () =>
          Promise.resolve(
            app.inject({
              method: 'DELETE',
              url: '/api/resumes/' + upload.id,
              headers: owner.headers,
            }),
          );
        const first = requestDelete();
        pending.push(first);
        await Promise.race([
          storageEntered.promise,
          first.then(() => {
            throw new Error('First delete completed without entering storage');
          }),
        ]);
        const second = requestDelete();
        pending.push(second);
        // Wait for evidence that PostgreSQL is holding the second request.
        // Deletion takes the owner advisory lock before the row lock (so a
        // concurrent snapshot/recompute cannot interleave), so the second
        // delete waits on that advisory lock, not on the row lock. The
        // polling only observes that state; it does not choose which
        // delete wins.
        let observedWait = false;
        const deadline = Date.now() + 5_000;
        while (!observedWait && Date.now() < deadline && removed.length === 1) {
          const activity = await database.pool.query<{ waiting: boolean }>(
            "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND (query LIKE '%pg_advisory_xact_lock%' OR query LIKE '%FROM resume_uploads WHERE owner_id = $1 AND id = $2 FOR UPDATE%')) AS waiting",
          );
          observedWait = activity.rows[0]?.waiting ?? false;
          if (!observedWait) await delay(20);
        }
        assert.equal(observedWait, true, 'second delete must wait on the first transaction');
        assert.equal(removed.length, 1);
        assert.ok(await uploads.get(owner.id, upload.id));
        const retained = await database.pool.query<{ status: string }>(
          'SELECT status FROM resume_results WHERE owner_id = $1 AND upload_id = $2',
          [owner.id, upload.id],
        );
        assert.deepEqual(retained.rows, [{ status: 'parsed' }]);
        finishStorage.resolve();
        const responses = await Promise.all([first, second]);
        assert.deepEqual(responses.map(({ statusCode }) => statusCode).sort(), [204, 404]);
        assert.deepEqual(removed, [
          {
            object: {
              ownerId: owner.id,
              resumeId: upload.id,
              sha256: metadata.sha256,
              bytes: metadata.bytes,
              contentType: metadata.contentType,
            },
            version: 'concurrent-delete-storage-version',
          },
        ]);
        assert.equal(await uploads.get(owner.id, upload.id), null);
        assert.equal(await uploads.result(owner.id, upload.id), null);
        assert.ok(await uploads.get(other.id, unrelated.id));
      } finally {
        finishStorage.resolve();
        await Promise.allSettled(pending);
        await app.close();
      }
    });
  },
);

test(
  'F-023: without the storage cancel capability cancellation is refused and not advertised',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, uploads, owner }) => {
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub(),
      });
      try {
        const own = await uploads.reserve(owner.id, 'cancel-unavailable', bucket, metadata);
        const list = (await app.inject({ url: '/api/resumes', headers: owner.headers })).json();
        assert.equal(list.cancellationEnabled, false);
        assert.equal(list.items[0].cancellable, false);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: `/api/resumes/${own.id}/cancel`,
              headers: owner.headers,
            })
          ).statusCode,
          503,
        );
        assert.equal((await uploads.get(owner.id, own.id))?.status, 'uploading');
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'F-021: a full per-owner budget returns 507 before storage IO and recovers when space is freed',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, owner }) => {
      let storageCalls = 0;
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          put: async () => {
            storageCalls += 1;
            return 'synthetic-version';
          },
        }),
      });
      try {
        // The per-owner upload count limit is 50.
        await database.pool.query(
          `WITH rows AS (
             SELECT gen_random_uuid() AS id, series FROM generate_series(1, 50) AS series
           )
           INSERT INTO resume_uploads
             (id, owner_id, idempotency_key, bucket, sha256, bytes, content_type, version_group_id)
           SELECT id, $1, 'synthetic-fill-' || series, $2, $3, 100, 'application/pdf', id FROM rows`,
          [owner.id, bucket, 'b'.repeat(64)],
        );
        const upload = (key: string) =>
          app.inject({
            method: 'POST',
            url: '/api/resumes',
            headers: {
              ...owner.headers,
              'content-type': 'application/octet-stream',
              'idempotency-key': key,
            },
            payload: pdf,
          });
        const full = await upload('over-the-limit');
        assert.equal(full.statusCode, 507);
        assert.equal(full.json().message, 'Resume storage capacity reached');
        assert.equal(storageCalls, 0);
        assert.equal(
          (await database.pool.query('SELECT count(*) FROM resume_uploads')).rows[0].count,
          '50',
        );

        await database.pool.query(
          "DELETE FROM resume_uploads WHERE idempotency_key = 'synthetic-fill-1'",
        );
        const accepted = await upload('over-the-limit');
        assert.equal(accepted.statusCode, 202);
        assert.equal(accepted.json().status, 'queued');
        assert.equal(storageCalls, 1);
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'F-021: an upload that changed underneath the request returns 409',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, owner }) => {
      let removeRowDuringPut = false;
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          put: async (object) => {
            if (removeRowDuringPut)
              await database.pool.query('DELETE FROM resume_uploads WHERE id = $1', [
                object.resumeId,
              ]);
            return 'synthetic-version';
          },
        }),
      });
      try {
        const upload = (key: string, payload: Buffer) =>
          app.inject({
            method: 'POST',
            url: '/api/resumes',
            headers: {
              ...owner.headers,
              'content-type': 'application/octet-stream',
              'idempotency-key': key,
            },
            payload,
          });

        // The row vanishes between storing the object and queueing it.
        removeRowDuringPut = true;
        const changed = await upload('changed-upload', pdf);
        assert.equal(changed.statusCode, 409);
        assert.equal(changed.json().message, 'Upload changed; retry');
        removeRowDuringPut = false;

        // The retry with the same key succeeds.
        const retried = await upload('changed-upload', pdf);
        assert.equal(retried.statusCode, 202);

        // The same key with different content is a conflict, not an overwrite.
        const reused = await upload('changed-upload', Buffer.from('%PDF-1.7 a different document'));
        assert.equal(reused.statusCode, 409);
        assert.equal(reused.json().code, 'IDEMPOTENCY_KEY_REUSED');
        assert.equal(
          (await database.pool.query('SELECT count(*) FROM resume_uploads')).rows[0].count,
          '1',
        );
      } finally {
        await app.close();
      }
    });
  },
);

test(
  'F-021: a client disconnect aborts the in-flight upload and leaves it recoverable',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, uploads, owner }) => {
      const entered = Promise.withResolvers<void>();
      const aborted = Promise.withResolvers<void>();
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({
          put: async (_object, _body, signal) => {
            entered.resolve();
            await new Promise<void>((_resolve, reject) => {
              const abort = () => {
                aborted.resolve();
                reject(signal!.reason);
              };
              if (signal!.aborted) abort();
              else signal!.addEventListener('abort', abort, { once: true });
            });
            return 'unreachable';
          },
        }),
      });
      const client = new AbortController();
      try {
        const address = await app.listen({ host: '127.0.0.1', port: 0 });
        const request = fetch(`${address}/api/resumes`, {
          method: 'POST',
          headers: {
            ...owner.headers,
            'content-type': 'application/octet-stream',
            'idempotency-key': 'disconnect-upload',
          },
          body: pdf,
          signal: client.signal,
        });
        const failed = assert.rejects(request);
        await entered.promise;
        client.abort();
        await failed;
        await Promise.race([
          aborted.promise,
          new Promise((_resolve, reject) =>
            setTimeout(() => reject(new Error('storage write was not aborted')), 10_000),
          ),
        ]);
        const ids = await listIds(database, owner.id);
        assert.equal(ids.length, 1);
        assert.equal((await uploads.get(owner.id, ids[0]!))?.status, 'uploading');
        assert.equal(
          (await database.pool.query('SELECT count(*) FROM outbox_events')).rows[0].count,
          '0',
        );
      } finally {
        await app.close();
      }
    });
  },
);

async function listIds(database: Database, ownerId: string) {
  const result = await database.pool.query<{ id: string }>(
    'SELECT id FROM resume_uploads WHERE owner_id = $1',
    [ownerId],
  );
  return result.rows.map((row) => row.id);
}

test(
  'F-022: a cancelled upload can be deleted and stops counting toward the owner quota',
  { timeout: 60_000 },
  async () => {
    await withFixture(async ({ database, uploads, owner }) => {
      const app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
        resumeStorage: storageStub({ cancelUpload: async () => undefined }),
      });
      try {
        const upload = await uploads.reserve(owner.id, 'cancel-then-delete', bucket, metadata);
        const cancel = await app.inject({
          method: 'POST',
          url: `/api/resumes/${upload.id}/cancel`,
          headers: owner.headers,
        });
        assert.equal(cancel.statusCode, 200);

        const removed = await app.inject({
          method: 'DELETE',
          url: `/api/resumes/${upload.id}`,
          headers: owner.headers,
        });
        assert.equal(removed.statusCode, 204);
        assert.equal(await uploads.get(owner.id, upload.id), null);

        const remaining = await database.pool.query<{ count: string }>(
          'SELECT count(*) AS count FROM resume_uploads WHERE owner_id = $1',
          [owner.id],
        );
        assert.equal(remaining.rows[0]?.count, '0');
      } finally {
        await app.close();
      }
    });
  },
);

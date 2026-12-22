import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { DerivedResume } from '@careerscope/shared';
import type { Command } from './commands.js';
import { Database } from './database.js';
import type { MatchingProfile } from './profile.js';

/**
 * A recompute scored against pre-correction resume data must not settle
 * after the owner corrects that resume: the correction enqueues its own
 * recompute, but completion order is not guaranteed, so settlement itself
 * compares the derived resume it was scored against with the owner's
 * current corrected view. The database is a fake recording statements;
 * PostgreSQL behaviour is covered by the integration suite.
 */
const derived: DerivedResume = {
  techStack: ['React'],
  recentSkills: [],
  titles: [],
  yearsOfExperience: 3,
  education: [],
  experience: [],
  educationClaims: [],
  experienceClaims: [],
  extractionEvidence: [],
};

function fakeDatabase(skillCorrections: unknown[]) {
  const ownerId = randomUUID();
  const uploadId = randomUUID();
  const statements: string[] = [];
  const client = {
    async query(text: string) {
      statements.push(text);
      if (text.includes('ORDER BY created_at DESC, upload_id DESC LIMIT 1'))
        return { rows: [{ uploadId }], rowCount: 1 };
      if (text.includes("parsed->'derived' AS derived"))
        return { rows: [{ derived }], rowCount: 1 };
      if (text.includes('FROM resume_field_corrections')) return { rows: [], rowCount: 0 };
      if (text.includes('FROM resume_skill_corrections'))
        return { rows: skillCorrections, rowCount: skillCorrections.length };
      if (text.includes('FROM candidate_profiles')) return { rows: [], rowCount: 0 };
      if (text.includes('UPDATE command_executions')) return { rows: [{ id: 'x' }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const database = Object.create(Database.prototype) as Database;
  Object.assign(database, { pool: { connect: async () => client } });
  const command: Command = {
    id: randomUUID(),
    type: 'search.recompute',
    version: 1,
    aggregateId: uploadId,
    ownerId,
    occurredAt: new Date().toISOString(),
    correlationId: uploadId,
  };
  const result = {
    sourceUploadId: uploadId,
    searches: [
      {
        id: randomUUID(),
        profileRevision: null,
        matchingProfile: { derived } as MatchingProfile,
        jobs: [],
      },
    ],
  };
  return { database, command, result, statements };
}

test('a recompute scored before a skill correction does not settle over it', async () => {
  const fake = fakeDatabase([{ skill: 'React', decision: 'excluded', replacement: null }]);
  assert.equal(await fake.database.completeResumeRecompute(fake.command, 1, fake.result), false);
  assert.ok(fake.statements.includes('ROLLBACK'));
  assert.equal(
    fake.statements.some((statement) => statement.includes('UPDATE command_executions')),
    false,
    'the stale attempt must not consume the command or write matches',
  );
  assert.equal(fake.statements.includes('COMMIT'), false);
});

test('a recompute scored against the current corrected view settles', async () => {
  const fake = fakeDatabase([]);
  assert.equal(await fake.database.completeResumeRecompute(fake.command, 1, fake.result), true);
  assert.ok(fake.statements.includes('COMMIT'));
  assert.equal(fake.statements.includes('ROLLBACK'), false);
});

/**
 * Collection settlement must owe a compensating recompute when the profile
 * moved while the worker collected, not only when the resume moved: the
 * profile save's own recompute may already have settled against the
 * still-empty run, so settlement is the last point that can notice the
 * jobs it inserts were scored against a superseded revision.
 */
function fakeCollectionDatabase(currentRevision: number | null) {
  const ownerId = randomUUID();
  const runId = randomUUID();
  const statements: string[] = [];
  const client = {
    async query(text: string) {
      statements.push(text);
      if (text.includes('FROM resume_results')) return { rows: [], rowCount: 0 };
      if (text.includes('FROM candidate_profiles'))
        return {
          rows: currentRevision === null ? [] : [{ revision: currentRevision }],
          rowCount: currentRevision === null ? 0 : 1,
        };
      return { rows: [{ id: runId }], rowCount: 1 };
    },
    release() {},
  };
  const database = Object.create(Database.prototype) as Database;
  Object.assign(database, { pool: { connect: async () => client } });
  const command: Command = {
    id: randomUUID(),
    type: 'search.collect',
    version: 1,
    aggregateId: runId,
    ownerId,
    occurredAt: new Date().toISOString(),
    correlationId: runId,
  };
  const outcomes = [
    {
      source: 'remoteok' as const,
      status: 'empty' as const,
      accepted: 0,
      limited: false,
      errorCode: null,
    },
  ];
  return { database, command, outcomes, statements };
}

test('collection settling after a profile edit enqueues a compensating recompute', async () => {
  const fake = fakeCollectionDatabase(5);
  assert.equal(
    await fake.database.completeCollection(fake.command, 1, [], fake.outcomes, null, 4),
    true,
  );
  assert.equal(
    fake.statements.filter((statement) => statement.includes('INSERT INTO outbox_events')).length,
    1,
  );
  assert.ok(fake.statements.includes('COMMIT'));
});

test('collection settling against the current profile revision enqueues nothing', async () => {
  const fake = fakeCollectionDatabase(4);
  assert.equal(
    await fake.database.completeCollection(fake.command, 1, [], fake.outcomes, null, 4),
    true,
  );
  assert.equal(
    fake.statements.some((statement) => statement.includes('INSERT INTO outbox_events')),
    false,
  );
});

test('a first profile created during collection enqueues a compensating recompute', async () => {
  const fake = fakeCollectionDatabase(1);
  assert.equal(
    await fake.database.completeCollection(fake.command, 1, [], fake.outcomes, null, null),
    true,
  );
  assert.equal(
    fake.statements.filter((statement) => statement.includes('INSERT INTO outbox_events')).length,
    1,
  );
});

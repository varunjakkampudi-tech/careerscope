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

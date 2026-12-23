import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { DerivedResume } from '@careerscope/shared';
import type { Command } from './commands.js';
import { Database } from './database.js';
import { matchingProfile, writableProfileSchema, type MatchingProfile } from './profile.js';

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

function fakeDatabase(
  skillCorrections: unknown[],
  options: {
    profileRow?: { revision: number; profile: unknown };
    runRevisionNewer?: boolean;
  } = {},
) {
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
      if (text.includes('FROM candidate_profiles'))
        return options.profileRow
          ? { rows: [options.profileRow], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      if (text.includes('x.profile_revision < r.profile_revision'))
        return options.runRevisionNewer
          ? { rows: [{ '?column?': 1 }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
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
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const client = {
    async query(text: string, params?: unknown[]) {
      statements.push(text);
      calls.push({ text, params });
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
  return { database, command, outcomes, statements, calls };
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

/**
 * The revision label is not the whole fence: a result stamped with the
 * current revision but scored against different matching inputs (torn
 * snapshot, or matching data that moved without the label the result
 * carries) must not settle over the newer inputs.
 */
const syntheticProfile = {
  candidate: {
    fullName: 'Example Candidate',
    email: 'candidate@example.test',
    location: 'Hyderabad',
  },
  preferences: { titles: ['React Engineer'], techStack: ['React', 'TypeScript'] },
  application: { yearsOfExperience: 4 },
};

function profileResult(matching: MatchingProfile) {
  return {
    sourceUploadId: null as string | null,
    searches: [{ id: randomUUID(), profileRevision: 5, matchingProfile: matching, jobs: [] }],
  };
}

test('a recompute carrying the current revision but stale matching inputs does not settle', async () => {
  const current = matchingProfile(writableProfileSchema.parse(syntheticProfile), derived);
  const stale: MatchingProfile = {
    ...current,
    preferences: { ...current.preferences, titles: ['Superseded Title'] },
  };
  const fake = fakeDatabase([], {
    profileRow: { revision: 5, profile: syntheticProfile },
  });
  // The fake's latest parsed resume is its own upload; align the result with
  // it so only the matching-inputs fence can refuse this attempt.
  const result = { ...profileResult(stale), sourceUploadId: fake.result.sourceUploadId };
  assert.equal(await fake.database.completeResumeRecompute(fake.command, 1, result), false);
  assert.ok(fake.statements.includes('ROLLBACK'));
  assert.equal(
    fake.statements.some((statement) => statement.includes('UPDATE command_executions')),
    false,
    'the stale attempt must not consume the command or write matches',
  );
});

test('a recompute scored against the exact current matching inputs settles', async () => {
  const current = matchingProfile(writableProfileSchema.parse(syntheticProfile), derived);
  const fake = fakeDatabase([], {
    profileRow: { revision: 5, profile: syntheticProfile },
  });
  const result = { ...profileResult(current), sourceUploadId: fake.result.sourceUploadId };
  assert.equal(await fake.database.completeResumeRecompute(fake.command, 1, result), true);
  assert.ok(fake.statements.includes('COMMIT'));
});

test('a recompute that would downgrade a run revision does not settle', async () => {
  // No saved profile row, so the owner-level revision check cannot see this:
  // the run itself was already refreshed at a newer revision than the
  // null-revision result carries.
  const fake = fakeDatabase([], { runRevisionNewer: true });
  assert.equal(await fake.database.completeResumeRecompute(fake.command, 1, fake.result), false);
  assert.ok(fake.statements.includes('ROLLBACK'));
  assert.equal(
    fake.statements.some((statement) => statement.includes('UPDATE command_executions')),
    false,
  );
});

/**
 * Settlement is authoritative for the settled job set: partial per-source
 * rows (stored before cross-source dedupe and the final cut, and unioned
 * across retried attempts) that are not in the final set are removed in the
 * settlement transaction, so a settled run never presents duplicate or
 * beyond-the-cut results. A failed settlement keeps its partial rows.
 */
const settledJob = {
  fingerprint: 'settled-job',
  sourceJobId: 'settled-job',
  title: 'React Engineer',
  company: 'Synthetic',
  location: 'Remote',
  description: 'Validated settled result',
  source: 'remoteok' as const,
  sourceUrl: 'https://remoteok.com/remote-jobs/synthetic',
  applyUrl: 'https://example.test/apply',
  postedAt: null,
};

test('completed settlement removes partial rows outside the final job set', async () => {
  const fake = fakeCollectionDatabase(4);
  const outcomes = [
    {
      source: 'remoteok' as const,
      status: 'completed' as const,
      accepted: 1,
      limited: false,
      errorCode: null,
    },
  ];
  assert.equal(
    await fake.database.completeCollection(fake.command, 1, [settledJob], outcomes, null, 4),
    true,
  );
  const deletion = fake.calls.find((call) => call.text.includes('DELETE FROM search_jobs'));
  assert.ok(deletion, 'settlement must reconcile stored jobs to the final set');
  assert.deepEqual(deletion.params?.[2], ['settled-job']);
  assert.ok(fake.statements.includes('COMMIT'));
});

test('failed settlement keeps partial rows instead of reconciling them away', async () => {
  const fake = fakeCollectionDatabase(4);
  const outcomes = [
    {
      source: 'remoteok' as const,
      status: 'failed' as const,
      accepted: 0,
      limited: false,
      errorCode: 'source_failed' as const,
    },
  ];
  assert.equal(
    await fake.database.completeCollection(fake.command, 1, [], outcomes, null, 4),
    true,
  );
  assert.equal(
    fake.statements.some((statement) => statement.includes('DELETE FROM search_jobs')),
    false,
  );
});

/**
 * Retried attempts re-append per-source progress: the event insert itself
 * must refuse an identical event already recorded for the run, the same way
 * job rows upsert and the stored outcome is replaced.
 */
function fakeProgressDatabase() {
  const ownerId = randomUUID();
  const runId = randomUUID();
  const statements: string[] = [];
  const client = {
    async query(text: string) {
      statements.push(text);
      if (text.includes('source_outcomes AS'))
        return { rows: [{ sourceOutcomes: [] }], rowCount: 1 };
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
  return { database, command, statements };
}

test('source-started progress is recorded idempotently per run', async () => {
  const fake = fakeProgressDatabase();
  assert.equal(await fake.database.recordSourceStarted(fake.command, 1, 'remoteok'), true);
  const insert = fake.statements.find((statement) => statement.includes("'SearchSourceStarted'"));
  assert.ok(insert);
  assert.match(insert, /WHERE NOT EXISTS/);
  assert.match(insert, /detail = \$4::jsonb/);
});

test('source-completed progress is recorded idempotently per run', async () => {
  const fake = fakeProgressDatabase();
  const outcome = {
    source: 'remoteok' as const,
    status: 'empty' as const,
    accepted: 0,
    limited: false,
    errorCode: null,
  };
  assert.equal(await fake.database.appendPartialCollection(fake.command, 1, [], outcome), true);
  const insert = fake.statements.find((statement) => statement.includes("'SearchSourceCompleted'"));
  assert.ok(insert);
  assert.match(insert, /WHERE NOT EXISTS/);
  assert.match(insert, /detail = \$4::jsonb/);
});

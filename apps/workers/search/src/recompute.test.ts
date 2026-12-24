import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildCandidateContext, scoreJob } from '@careerscope/matching';
import {
  matchingProfile,
  writableProfileSchema,
  type Database,
  type Command,
} from '@careerscope/core';
import { normalizeJob } from '@careerscope/providers';
import { resumeRecomputeHandler } from './recompute.js';

const command: Command = {
  id: randomUUID(),
  type: 'search.recompute',
  version: 1,
  aggregateId: randomUUID(),
  ownerId: randomUUID(),
  occurredAt: new Date().toISOString(),
  correlationId: randomUUID(),
};

const profile = matchingProfile(
  writableProfileSchema.parse({
    candidate: {
      fullName: 'Synthetic Candidate',
      email: 'synthetic@example.test',
      location: 'Hyderabad',
    },
    preferences: { titles: ['Platform Engineer'], techStack: ['React'] },
    application: {},
  }),
  {
    techStack: ['Kubernetes'],
    recentSkills: [],
    titles: [],
    yearsOfExperience: null,
    education: [],
    educationClaims: [],
    experience: [],
    experienceClaims: [],
    extractionEvidence: [],
  },
);
const priorProfile = matchingProfile(
  writableProfileSchema.parse({
    candidate: {
      fullName: 'Synthetic Candidate',
      email: 'synthetic@example.test',
      location: 'Hyderabad',
    },
    preferences: { titles: ['Platform Engineer'], techStack: ['React'] },
    application: {},
  }),
);

function fakeJob() {
  return normalizeJob(
    {
      source: 'remoteok',
      sourceJobId: 'synthetic-job',
      title: 'Platform Engineer',
      companyName: 'Example',
      location: 'Remote',
      isRemote: true,
      hasFullDescription: true,
      description: 'On-site in Hyderabad. Build and operate Kubernetes infrastructure. '.repeat(15),
      sourceUrl: 'https://example.test/jobs/platform',
      applyUrl: 'https://example.test/apply/platform',
    },
    { now: Date.parse('2026-11-01T12:00:00Z') },
  );
}

test('resume recompute re-scores completed matches and preserves each search profile snapshot', async () => {
  const job = fakeJob();
  const searchId = randomUUID();
  let completion: unknown;
  const database = {
    async resumeRecomputeSnapshot(ownerId: string) {
      assert.equal(ownerId, command.ownerId);
      return {
        searches: [
          {
            id: searchId,
            createdAt: new Date('2026-11-01T12:00:00Z'),
            status: 'completed' as const,
            profileRevision: 4,
            matchingProfile: { ...priorProfile, derived: profile.derived },
            jobs: [
              {
                runId: searchId,
                fingerprint: job.fingerprint,
                data: {
                  matchingInput: job,
                },
              },
            ],
          },
        ],
      };
    },
    async completeResumeRecompute(_command: Command, _fence: number, result: unknown) {
      completion = result;
      return true;
    },
  } as unknown as Database;

  assert.equal(
    await resumeRecomputeHandler(database)(command, 1, new AbortController().signal),
    true,
  );
  const saved = completion as {
    searches: Array<{
      id: string;
      profileRevision: number;
      matchingProfile: typeof profile;
      jobs: Array<{ match: { matchedSkills: string[] } }>;
    }>;
  };
  assert.equal(saved.searches[0]!.id, searchId);
  assert.equal(saved.searches[0]!.profileRevision, 4);
  assert.deepEqual(saved.searches[0]!.matchingProfile.derived, profile.derived);
  assert.ok(saved.searches[0]!.jobs[0]!.match.matchedSkills.includes('Kubernetes'));
});

test('legacy result rows are rescored from display fields while preserving non-resume dimensions', async () => {
  let completion: unknown;
  const job = fakeJob();
  const previousMatch = scoreJob(job, buildCandidateContext(priorProfile), {
    now: Date.parse('2026-11-01T12:00:00Z'),
  });
  const database = {
    async resumeRecomputeSnapshot() {
      return {
        searches: [
          {
            id: randomUUID(),
            createdAt: new Date(),
            status: 'partial' as const,
            profileRevision: 1,
            matchingProfile: profile,
            jobs: [
              {
                runId: randomUUID(),
                fingerprint: job.fingerprint,
                data: {
                  fingerprint: job.fingerprint,
                  sourceJobId: job.sourceJobId,
                  title: job.title,
                  company: job.company.name,
                  location: job.location,
                  description: job.descriptionText,
                  source: job.source,
                  sourceUrl: job.sourceUrl,
                  applyUrl: job.applyUrl,
                  postedAt: job.postedAt,
                  match: previousMatch,
                },
              },
            ],
          },
        ],
      };
    },
    async completeResumeRecompute(_command: Command, _fence: number, result: unknown) {
      completion = result;
      return true;
    },
  } as unknown as Database;
  const handler = resumeRecomputeHandler(database);
  const result = await handler(command, 1, new AbortController().signal);
  assert.equal(result, true);
  const saved = completion as {
    searches: Array<{ jobs: Array<{ match: typeof previousMatch }> }>;
  };
  assert.ok(saved.searches[0]!.jobs[0]!.match.resumeSkills.includes('Kubernetes'));
  assert.deepEqual(
    saved.searches[0]!.jobs[0]!.match.dimensions.compensation,
    previousMatch.dimensions.compensation,
  );
});

test('exact stored inputs re-evaluate exclusions against the refreshed candidate context', async () => {
  const job = normalizeJob(
    {
      source: 'remoteok',
      sourceJobId: 'onsite-job',
      title: 'Platform Engineer',
      companyName: 'Example',
      location: 'Hyderabad',
      isRemote: false,
      hasFullDescription: true,
      description: 'On-site in Hyderabad. Build and operate Kubernetes infrastructure. '.repeat(15),
      sourceUrl: 'https://example.test/jobs/onsite',
      applyUrl: 'https://example.test/apply/onsite',
    },
    { now: Date.parse('2026-11-01T12:00:00Z') },
  );
  const remoteOnlyProfile = matchingProfile(
    writableProfileSchema.parse({
      candidate: {
        fullName: 'Synthetic Candidate',
        email: 'synthetic@example.test',
        location: 'Hyderabad',
      },
      preferences: { titles: ['Platform Engineer'], techStack: ['React'], remoteOnly: true },
      application: {},
    }),
  );
  const previouslyExcluded = scoreJob(job, buildCandidateContext(remoteOnlyProfile), {
    now: Date.parse('2026-11-01T12:00:00Z'),
  });
  assert.ok(previouslyExcluded.excludedReason);

  let completion: unknown;
  const database = {
    async resumeRecomputeSnapshot() {
      return {
        sourceUploadId: command.aggregateId,
        searches: [
          {
            id: randomUUID(),
            createdAt: new Date('2026-11-01T12:00:00Z'),
            status: 'completed' as const,
            profileRevision: 1,
            matchingProfile: profile,
            jobs: [
              {
                runId: randomUUID(),
                fingerprint: job.fingerprint,
                data: {
                  fingerprint: job.fingerprint,
                  sourceJobId: job.sourceJobId,
                  title: job.title,
                  company: job.company.name,
                  location: job.location,
                  description: job.descriptionText,
                  source: job.source,
                  sourceUrl: job.sourceUrl,
                  applyUrl: job.applyUrl,
                  postedAt: job.postedAt,
                  match: previouslyExcluded,
                  matchingInput: job,
                },
              },
            ],
          },
        ],
      };
    },
    async completeResumeRecompute(_command: Command, _fence: number, result: unknown) {
      completion = result;
      return true;
    },
  } as unknown as Database;
  assert.equal(
    await resumeRecomputeHandler(database)(command, 1, new AbortController().signal),
    true,
  );
  const saved = completion as {
    searches: Array<{
      jobs: Array<{
        match: {
          excludedReason: string | null;
          score: number;
          dimensions: Record<string, { reasonCode: string }>;
        };
      }>;
    }>;
  };
  assert.equal(saved.searches[0]!.jobs[0]!.match.excludedReason, null);
  // The excluded breakdown's zero placeholder dimensions must not be
  // preserved into the newly eligible score.
  assert.ok(saved.searches[0]!.jobs[0]!.match.score > 0);
  assert.notEqual(
    saved.searches[0]!.jobs[0]!.match.dimensions.location!.reasonCode,
    'notScoredExcluded',
  );
});

test('cancelled recompute does not read or commit a snapshot', async () => {
  let read = false;
  const database = {
    async resumeRecomputeSnapshot() {
      read = true;
      return { searches: [] };
    },
    async completeResumeRecompute() {
      throw new Error('must not commit after cancellation');
    },
  } as unknown as Database;
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(resumeRecomputeHandler(database)(command, 1, controller.signal));
  assert.equal(read, false);
});

test('large owner history re-scores every stored search and job for that owner only', async () => {
  const job = fakeJob();
  const searchIds = Array.from({ length: 25 }, () => randomUUID());
  let completion: unknown;
  let snapshotOwner: string | undefined;
  const database = {
    async resumeRecomputeSnapshot(ownerId: string) {
      snapshotOwner = ownerId;
      return {
        sourceUploadId: command.aggregateId,
        searches: searchIds.map((id, index) => ({
          id,
          createdAt: new Date(Date.UTC(2026, 10, 1) + index * 86_400_000),
          status: 'completed' as const,
          profileRevision: index + 1,
          matchingProfile: { ...priorProfile, derived: profile.derived },
          jobs: Array.from({ length: 20 }, (_, jobIndex) => ({
            runId: id,
            fingerprint: `${job.fingerprint}-${jobIndex}`,
            data: { matchingInput: job },
          })),
        })),
      };
    },
    async completeResumeRecompute(_command: Command, _fence: number, result: unknown) {
      completion = result;
      return true;
    },
  } as unknown as Database;

  assert.equal(
    await resumeRecomputeHandler(database)(command, 1, new AbortController().signal),
    true,
  );
  assert.equal(snapshotOwner, command.ownerId);
  const saved = completion as {
    sourceUploadId: string;
    searches: Array<{ id: string; jobs: Array<{ fingerprint: string; match: unknown }> }>;
  };
  assert.equal(saved.sourceUploadId, command.aggregateId);
  assert.deepEqual(
    saved.searches.map(({ id }) => id),
    searchIds,
  );
  assert.equal(
    saved.searches.reduce((total, search) => total + search.jobs.length, 0),
    500,
  );
  assert.ok(saved.searches.every((search) => search.jobs.every(({ match }) => match !== null)));
});

test('stale snapshot under the owner lock commits nothing and reports retry', async () => {
  // completeResumeRecompute returns false when a newer parsed resume landed
  // while re-scoring (the owner advisory lock check in database.ts). The
  // handler re-snapshots a bounded number of times inside the delivery,
  // then surfaces the still-stale outcome as uncommitted and retryable.
  let snapshots = 0;
  const database = {
    async resumeRecomputeSnapshot() {
      snapshots += 1;
      return { sourceUploadId: command.aggregateId, searches: [] };
    },
    async completeResumeRecompute() {
      return false;
    },
  } as unknown as Database;
  assert.equal(
    await resumeRecomputeHandler(database)(command, 1, new AbortController().signal),
    false,
  );
  assert.equal(snapshots, 3);
});

test('a stale snapshot is re-snapshotted inside the same delivery instead of burning a queue attempt', async () => {
  let snapshots = 0;
  let completions = 0;
  const database = {
    async resumeRecomputeSnapshot() {
      snapshots += 1;
      return { sourceUploadId: command.aggregateId, searches: [] };
    },
    async completeResumeRecompute() {
      completions += 1;
      // First completion is fenced as stale (an edit landed mid-score);
      // the re-snapshot that follows is current and settles.
      return completions > 1;
    },
  } as unknown as Database;
  assert.equal(
    await resumeRecomputeHandler(database)(command, 1, new AbortController().signal),
    true,
  );
  assert.equal(snapshots, 2);
  assert.equal(completions, 2);
});

test('legacy rows re-evaluate hard gates from their stored remote and employment fields', async () => {
  // No matchingInput: these rows predate it but still carry isRemote /
  // employmentType. The description and location never say "remote" or
  // "contract", so prose-only reconstruction would keep the first job
  // excluded and miss the second job's new exclusion.
  const description = 'Build and operate Kubernetes infrastructure. '.repeat(15);
  const remoteOnlyProfile = matchingProfile(
    writableProfileSchema.parse({
      candidate: {
        fullName: 'Synthetic Candidate',
        email: 'synthetic@example.test',
        location: 'Hyderabad',
      },
      preferences: { titles: ['Platform Engineer'], techStack: ['React'], remoteOnly: true },
      application: {},
    }),
  );
  const onsiteJob = normalizeJob(
    {
      source: 'remoteok',
      sourceJobId: 'legacy-onsite',
      title: 'Platform Engineer',
      companyName: 'Example',
      location: 'Hyderabad',
      isRemote: false,
      employmentType: 'fulltime',
      hasFullDescription: true,
      description,
      sourceUrl: 'https://example.test/jobs/legacy-onsite',
      applyUrl: 'https://example.test/apply/legacy-onsite',
    },
    { now: Date.parse('2026-11-01T12:00:00Z') },
  );
  const previouslyExcluded = scoreJob(
    { ...onsiteJob, descriptionText: `On-site in Hyderabad. ${description}` },
    buildCandidateContext(remoteOnlyProfile),
    { now: Date.parse('2026-11-01T12:00:00Z') },
  );
  assert.ok(previouslyExcluded.excludedReason);
  const previouslyScored = scoreJob(onsiteJob, buildCandidateContext(priorProfile), {
    now: Date.parse('2026-11-01T12:00:00Z'),
  });
  assert.equal(previouslyScored.excludedReason, null);

  const legacyData = (overrides: Record<string, unknown>) => ({
    fingerprint: onsiteJob.fingerprint,
    sourceJobId: onsiteJob.sourceJobId,
    title: onsiteJob.title,
    company: onsiteJob.company.name,
    location: onsiteJob.location,
    description,
    source: onsiteJob.source,
    sourceUrl: onsiteJob.sourceUrl,
    applyUrl: onsiteJob.applyUrl,
    postedAt: onsiteJob.postedAt,
    ...overrides,
  });
  let completion: unknown;
  const database = {
    async resumeRecomputeSnapshot() {
      return {
        sourceUploadId: command.aggregateId,
        searches: [
          {
            id: randomUUID(),
            createdAt: new Date('2026-11-01T12:00:00Z'),
            status: 'completed' as const,
            profileRevision: 2,
            matchingProfile: remoteOnlyProfile,
            jobs: [
              {
                runId: randomUUID(),
                fingerprint: 'legacy-remote',
                // Stored as remote at collection even though the display
                // location is a city: the exclusion must lift, with real
                // dimension scores rather than the excluded placeholders.
                data: legacyData({
                  isRemote: true,
                  employmentType: 'fulltime',
                  match: previouslyExcluded,
                }),
              },
              {
                runId: randomUUID(),
                fingerprint: 'legacy-contract',
                // Stored as contract; the profile now accepts fulltime
                // only (the schema default), so this must newly exclude.
                data: legacyData({
                  isRemote: true,
                  employmentType: 'contract',
                  match: previouslyScored,
                }),
              },
            ],
          },
        ],
      };
    },
    async completeResumeRecompute(_command: Command, _fence: number, result: unknown) {
      completion = result;
      return true;
    },
  } as unknown as Database;
  assert.equal(
    await resumeRecomputeHandler(database)(command, 1, new AbortController().signal),
    true,
  );
  const saved = completion as {
    searches: Array<{
      jobs: Array<{
        fingerprint: string;
        match: {
          excludedReason: string | null;
          score: number;
          dimensions: Record<string, { reasonCode: string }>;
          ranking: { hybridScore: number } | null;
        };
      }>;
    }>;
  };
  const jobs = saved.searches[0]!.jobs;
  // Hybrid ordering keeps the hard-excluded job last.
  assert.deepEqual(
    jobs.map((job) => job.fingerprint),
    ['legacy-remote', 'legacy-contract'],
  );
  assert.equal(jobs[0]!.match.excludedReason, null);
  assert.ok(jobs[0]!.match.score > 0);
  assert.notEqual(jobs[0]!.match.dimensions.location!.reasonCode, 'notScoredExcluded');
  assert.notEqual(jobs[0]!.match.dimensions.recency!.reasonCode, 'notScoredExcluded');
  assert.match(jobs[1]!.match.excludedReason ?? '', /employment type/i);
  assert.equal(jobs[1]!.match.ranking?.hybridScore, 0);
});

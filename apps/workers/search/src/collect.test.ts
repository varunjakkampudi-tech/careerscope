import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { collect, searchHandler } from './collect.js';
import {
  collectedJobSchema,
  matchingProfile,
  writableProfileSchema,
  type Database,
  type Command,
} from '@careerscope/core';
import { LOW_CONFIDENCE_SCORE_CEILING } from '@careerscope/shared';
import {
  createRemoteOkProvider,
  createHimalayasProvider,
  createGreenhouseProvider,
  createLeverProvider,
  createWorkableProvider,
  HttpClient,
  type JobProvider,
} from '@careerscope/providers';

const request = { query: 'React', sources: ['remoteok'] as ['remoteok'] };
const signal = new AbortController().signal;

test('profile discovery uses bounded saved roles without sending candidate identity', async () => {
  const profile = matchingProfile(
    writableProfileSchema.parse({
      candidate: {
        fullName: 'Private Synthetic Name',
        email: 'private@example.test',
        location: 'Hyderabad',
      },
      preferences: {
        titles: [
          'React Engineer',
          'react   engineer',
          'Frontend Developer',
          'UI Developer',
          'Web Engineer',
          'Software Engineer',
          'Platform Engineer',
        ],
        techStack: ['React'],
      },
      application: {},
    }),
  );
  const queries: unknown[] = [];
  const provider = {
    ...createRemoteOkProvider(),
    async *search(query: unknown) {
      queries.push(query);
      yield* [];
    },
  };
  await collect({ ...request, useProfileTitles: true }, signal, provider, undefined, { profile });
  const query = queries[0] as { titles: string[]; maxResults: number };
  assert.equal(query.titles.length, 5);
  assert.equal(new Set(query.titles.map((title) => title.toLowerCase())).size, 5);
  assert.equal(query.titles.includes('Platform Engineer'), false);
  assert.equal(query.maxResults, 100);
  assert.equal(JSON.stringify(query).includes('Private Synthetic Name'), false);
  assert.equal(JSON.stringify(query).includes('private@example.test'), false);
  await collect(request, signal, provider, undefined, { profile });
  assert.deepEqual((queries[1] as { titles: string[] }).titles, ['React']);
  await assert.rejects(
    collect({ ...request, useProfileTitles: true }, signal, provider),
    /Saved target roles/,
  );
  await assert.rejects(
    collect({ ...request, useProfileTitles: true }, signal, provider, undefined, {
      profile: { ...profile, preferences: { ...profile.preferences, titles: [' ', '\t', 'a'] } },
    }),
    /Saved target roles/,
  );
  assert.equal(queries.length, 2);
});

test('saved roles broaden real feed filtering without multiplying acquisition requests', async () => {
  const profile = matchingProfile(
    writableProfileSchema.parse({
      candidate: {
        fullName: 'Synthetic Candidate',
        email: 'synthetic@example.test',
        location: 'Remote',
      },
      preferences: {
        titles: ['React Engineer', 'Platform Engineer'],
        techStack: ['React', 'TypeScript'],
      },
      application: {},
    }),
  );
  let calls = 0;
  const now = Date.parse('2026-09-18T12:00:00Z');
  const http = new HttpClient({
    retries: 0,
    fetch: async () => {
      calls += 1;
      return new Response(
        JSON.stringify([
          { legal: 'Synthetic fixture' },
          ...['React Engineer', 'Platform Engineer', 'Nurse'].map((title, index) => ({
            id: `roles-${index}`,
            position: title,
            company: 'Synthetic Company',
            location: 'Remote',
            description: '<p>Build React and TypeScript services.</p>',
            date: new Date(now).toISOString(),
            url: `https://remoteok.com/remote-jobs/roles-${index}`,
            apply_url: `https://example.test/roles-${index}`,
          })),
        ]),
        { headers: { 'content-type': 'application/json' } },
      );
    },
  });
  const result = await collect(
    { ...request, useProfileTitles: true },
    signal,
    createRemoteOkProvider({ now: () => now }),
    http,
    { profile, now },
  );
  assert.equal(calls, 1);
  assert.deepEqual(result.jobs.map((job) => job.title).sort(), [
    'Platform Engineer',
    'React Engineer',
  ]);
  assert.ok(result.jobs.every((job) => job.match && job.sourceLinks?.length === 1));
  const repeated = await collect(
    { ...request, useProfileTitles: true },
    signal,
    createRemoteOkProvider({ now: () => now }),
    http,
    { profile, now },
  );
  assert.deepEqual(repeated.jobs, result.jobs);
});

test('multi-source collection retains validated partial results and preserves cancellation', async () => {
  const raw = {
    source: 'remoteok' as const,
    sourceJobId: 'multi',
    title: 'React Engineer',
    companyName: 'Example',
    location: 'Remote',
    isRemote: true,
    description: 'React role',
    hasFullDescription: false,
    sourceUrl: 'https://remoteok.com/remote-jobs/multi',
    applyUrl: 'https://example.test/apply',
  };
  const remote = {
    ...createRemoteOkProvider(),
    async *search() {
      yield raw;
    },
  };
  const himalayas = {
    ...createHimalayasProvider(),
    async *search() {
      yield {
        ...raw,
        source: 'himalayas' as const,
        sourceJobId: 'other',
        description: 'Build accessible React and TypeScript interfaces. '.repeat(10),
        hasFullDescription: true,
        sourceUrl: 'https://himalayas.app/jobs/multi',
      };
      yield {
        ...raw,
        source: 'himalayas' as const,
        sourceJobId: 'unique',
        companyName: 'Another Example',
        sourceUrl: 'https://himalayas.app/jobs/unique',
      };
    },
  };
  const multiRequest = {
    ...request,
    sources: ['remoteok', 'himalayas'] as ['remoteok', 'himalayas'],
  };
  const incremental: Array<{ source: string; jobs: number }> = [];
  const progressOrder: string[] = [];
  const { jobs: result, status } = await collect(
    multiRequest,
    signal,
    [remote, himalayas],
    undefined,
    {
      onSourceStart: async (source) => {
        progressOrder.push(`started:${source}`);
      },
      onSourceComplete: async (jobs, outcome) => {
        progressOrder.push(`finished:${outcome.source}`);
        incremental.push({ source: outcome.source, jobs: jobs.length });
        assert.ok(jobs.every((job) => job.source === outcome.source));
      },
    },
  );
  // Incremental results (8.07): each source reports as it finishes, before settlement.
  assert.deepEqual(incremental, [
    { source: 'remoteok', jobs: 1 },
    { source: 'himalayas', jobs: 2 },
  ]);
  // Per-source progress (8.06): each source starts before it finishes, in order.
  assert.deepEqual(progressOrder, [
    'started:remoteok',
    'finished:remoteok',
    'started:himalayas',
    'finished:himalayas',
  ]);
  assert.equal(status, 'completed');
  assert.equal(result.length, 2);
  assert.equal(result.find((job) => job.company === 'Example')?.source, 'himalayas');
  assert.deepEqual(result.find((job) => job.company === 'Example')?.sourceLinks, [
    { source: 'remoteok', url: raw.sourceUrl },
    { source: 'himalayas', url: 'https://himalayas.app/jobs/multi' },
  ]);
  const failing = {
    ...himalayas,
    async *search() {
      yield { ...raw, source: 'himalayas' as const };
      throw new Error('Synthetic source failure');
    },
  };
  const partial = await collect(multiRequest, signal, [remote, failing]);
  assert.equal(partial.status, 'partial');
  assert.equal(partial.jobs.length, 1);
  assert.deepEqual(
    partial.outcomes.map((outcome) => outcome.status),
    ['completed', 'failed'],
  );
  assert.equal(partial.outcomes[1]!.errorCode, 'source_failed');
  assert.equal(partial.outcomes[1]!.accepted, 1);
  const control = new AbortController();
  const cancelling = {
    ...remote,
    async *search() {
      yield raw;
      control.abort();
    },
  };
  let secondCalled = false;
  const uncalled = {
    ...himalayas,
    async *search() {
      secondCalled = true;
      yield raw;
    },
  };
  await assert.rejects(collect(multiRequest, control.signal, [cancelling, uncalled]), {
    name: 'AbortError',
  });
  assert.equal(secondCalled, false);
});

test('a provider yielding invalid postings forever is cut off, not looped on', async () => {
  let yielded = 0;
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      for (;;) {
        yielded += 1;
        // No valid source URL: every row is skipped, so none counts toward
        // the collected cap that normally ends the walk.
        yield {
          source: 'remoteok' as const,
          sourceJobId: `invalid-${yielded}`,
          title: 'React Engineer',
          companyName: 'Example',
          location: 'Remote',
          hasFullDescription: false,
          sourceUrl: 'not a url',
          applyUrl: 'https://example.test/apply',
        };
      }
    },
  };
  const result = await collect(request, signal, provider);
  assert.equal(yielded, 1_000);
  assert.equal(result.jobs.length, 0);
  assert.equal(result.outcomes[0]!.status, 'failed');
  assert.equal(result.outcomes[0]!.errorCode, 'invalid_response');
  assert.equal(result.outcomes[0]!.limited, true);
});

test('two distinct reqs from one source with the same title, company and city stay two leads', async () => {
  const base = {
    source: 'remoteok' as const,
    title: 'Senior Backend Engineer',
    companyName: 'Acme',
    location: 'Bangalore',
    isRemote: false,
    hasFullDescription: true,
    applyUrl: 'https://example.test/apply',
  };
  const remote = {
    ...createRemoteOkProvider(),
    async *search() {
      yield {
        ...base,
        sourceJobId: 'req-1',
        description: 'Owns the payments platform.',
        sourceUrl: 'https://remoteok.com/remote-jobs/req-1',
      };
      yield {
        ...base,
        sourceJobId: 'req-2',
        description: 'Owns the fraud-detection platform.',
        sourceUrl: 'https://remoteok.com/remote-jobs/req-2',
      };
    },
  };
  const { jobs, status } = await collect({ ...request, sources: ['remoteok'] }, signal, remote);
  assert.equal(status, 'completed');
  assert.equal(jobs.length, 2);
  const fingerprints = new Set(jobs.map((job) => job.fingerprint));
  assert.equal(fingerprints.size, 2, 'each req must keep its own identity');
  // Each req's own sourceLinks must not pick up the sibling's link — that
  // would be exactly the false-merge evidence corruption this fixes.
  for (const job of jobs) {
    assert.deepEqual(
      job.sourceLinks,
      [{ source: 'remoteok', url: job.sourceUrl }],
      `sourceLinks for ${job.description} must contain only its own posting`,
    );
  }
});

// Independent Reviewer finding CS28-5: the two-cluster case above was tested
// end-to-end through collect(), but the three-cluster ambiguous case (the
// one resolveFingerprintGroup itself calls out as "never guess which pair
// goes together") was only unit-tested at the normalize.ts layer, without
// sourceLinks in scope - the part of this fix collect.ts actually owns.
test('a three-way ambiguous split keeps every posting apart with only its own sourceLinks', async () => {
  const base = {
    title: 'Senior Backend Engineer',
    companyName: 'Acme',
    location: 'Bangalore',
    isRemote: false,
    hasFullDescription: true,
    applyUrl: 'https://example.test/apply',
  };
  const remote = {
    ...createRemoteOkProvider(),
    async *search() {
      yield {
        ...base,
        source: 'remoteok' as const,
        sourceJobId: 'req-1',
        description: 'Owns the payments platform.',
        sourceUrl: 'https://remoteok.com/remote-jobs/req-1',
      };
      yield {
        ...base,
        source: 'remoteok' as const,
        sourceJobId: 'req-2',
        description: 'Owns the fraud-detection platform.',
        sourceUrl: 'https://remoteok.com/remote-jobs/req-2',
      };
    },
  };
  const himalayas = {
    ...createHimalayasProvider(),
    async *search() {
      // Same title/company/city as both remoteok reqs, but nothing says
      // which of the two this actually is - a genuinely ambiguous third.
      yield {
        ...base,
        source: 'himalayas' as const,
        sourceJobId: 'h-1',
        description: 'Backend role, ambiguous which req this scrape is.',
        sourceUrl: 'https://himalayas.app/jobs/req-either',
      };
    },
  };
  const threeWayRequest = {
    ...request,
    sources: ['remoteok', 'himalayas'] as ['remoteok', 'himalayas'],
  };
  const { jobs, status } = await collect(threeWayRequest, signal, [remote, himalayas]);
  assert.equal(status, 'completed');
  assert.equal(jobs.length, 3, 'no pair is guessed at - all three stay separate');
  assert.equal(new Set(jobs.map((job) => job.fingerprint)).size, 3);
  for (const job of jobs) {
    assert.deepEqual(
      job.sourceLinks,
      [{ source: job.source, url: job.sourceUrl }],
      `sourceLinks for ${job.description} must contain only its own posting, never a sibling's`,
    );
  }
});

for (const firstGroupHasCompatibleCopies of [true, false]) {
  test(`source links follow compatible groups (first group has copies: ${firstGroupHasCompatibleCopies})`, async () => {
    const base = {
      title: 'Senior Backend Engineer',
      companyName: 'Acme',
      location: 'Bangalore',
      isRemote: false,
      hasFullDescription: true,
      description: 'Works on backend services.',
    };
    const remote = {
      ...createRemoteOkProvider(),
      async *search() {
        yield {
          ...base,
          source: 'remoteok' as const,
          sourceJobId: 'r-1',
          employmentType: 'fulltime' as const,
          sourceUrl: 'https://remoteok.com/remote-jobs/full-time',
        };
      },
    } satisfies JobProvider;
    const himalayas = {
      ...createHimalayasProvider(),
      async *search() {
        yield {
          ...base,
          source: 'himalayas' as const,
          sourceJobId: 'h-1',
          employmentType: firstGroupHasCompatibleCopies
            ? ('contract' as const)
            : ('fulltime' as const),
          sourceUrl: 'https://himalayas.app/jobs/contract',
        };
      },
    } satisfies JobProvider;
    const greenhouse = {
      ...createGreenhouseProvider(),
      async *search() {
        yield {
          ...base,
          source: 'greenhouse' as const,
          sourceJobId: 'g-1',
          employmentType: firstGroupHasCompatibleCopies
            ? ('fulltime' as const)
            : ('contract' as const),
          sourceUrl: 'https://boards.greenhouse.io/acme/jobs/1',
        };
      },
    } satisfies JobProvider;
    const { jobs } = await collect(
      { ...request, sources: ['remoteok', 'himalayas', 'greenhouse'] },
      signal,
      [remote, himalayas, greenhouse],
    );
    assert.equal(jobs.length, 2);
    const greenhouseJob = jobs.find((job) => job.source === 'greenhouse');
    const himalayasJob = jobs.find((job) => job.source === 'himalayas');
    assert.ok(greenhouseJob && himalayasJob);
    const single = firstGroupHasCompatibleCopies ? himalayasJob : greenhouseJob;
    const merged = firstGroupHasCompatibleCopies ? greenhouseJob : himalayasJob;
    assert.deepEqual(single.sourceLinks, [{ source: single.source, url: single.sourceUrl }]);
    assert.deepEqual(merged.sourceLinks, [
      { source: 'remoteok', url: 'https://remoteok.com/remote-jobs/full-time' },
      { source: merged.source, url: merged.sourceUrl },
    ]);
    assert.equal(single.applyUrl, single.sourceUrl);
    assert.equal(merged.applyUrl, merged.sourceUrl);
  });
}

test('search uses the established provider normalization and attribution', async () => {
  const http = new HttpClient({
    retries: 0,
    fetch: async () =>
      new Response(
        JSON.stringify([
          { legal: 'fixture notice' },
          {
            id: 'fixture-1',
            position: 'React Engineer',
            company: 'Example',
            location: 'Remote',
            description: '<p>Build accessible React interfaces.</p>',
            date: new Date().toISOString(),
            url: 'https://remoteok.com/remote-jobs/fixture-1',
            apply_url: 'https://example.test/apply',
          },
        ]),
        { headers: { 'content-type': 'application/json' } },
      ),
  });
  const { jobs: results } = await collect(request, signal, createRemoteOkProvider(), http);
  assert.equal(results.length, 1);
  assert.equal(results[0]!.match, null);
  assert.equal(results[0]!.description, 'Build accessible React interfaces.');
  assert.equal(results[0]!.sourceUrl, 'https://remoteok.com/remote-jobs/fixture-1');
});

test('selected Himalayas adapter follows bounded pages and preserves source links', async () => {
  const urls: string[] = [];
  const http = new HttpClient({
    retries: 0,
    minIntervalMs: 0,
    fetch: async (url) => {
      urls.push(url);
      const second = url.includes('cursor=');
      return Response.json({
        jobs: [
          {
            guid: `https://himalayas.app/jobs/fixture-${second ? 'second' : 'first'}`,
            title: 'React Engineer',
            companyName: second ? 'Second Example' : 'First Example',
            locationRestrictions: ['India'],
            description: '<p>Build React interfaces.</p>',
            employmentType: 'Full Time',
            pubDate: Math.floor(Date.now() / 1000),
            applicationLink: 'https://example.test/apply',
          },
        ],
        nextCursor: second ? null : 'next-page',
      });
    },
  });
  const { jobs: result } = await collect(
    { query: 'Saved target roles', useProfileTitles: true, sources: ['himalayas'] },
    signal,
    undefined,
    http,
    {
      profile: matchingProfile(
        writableProfileSchema.parse({
          candidate: {
            fullName: 'Synthetic Candidate',
            email: 'synthetic@example.test',
            location: 'India',
          },
          preferences: {
            titles: [
              'React Engineer',
              'Platform Engineer',
              'UI Developer',
              'Web Engineer',
              'Frontend Developer',
            ],
            techStack: ['React'],
          },
          application: {},
        }),
      ),
    },
  );
  assert.equal(urls.length, 2);
  assert.ok(urls.every((url) => url.startsWith('https://himalayas.app/jobs/api?limit=100')));
  assert.ok(urls[1]!.includes('cursor=next-page'));
  assert.equal(result.length, 2);
  assert.ok(result.every((job) => job.source === 'himalayas' && job.location === 'India'));
  assert.equal(result[0]!.description, 'Build React interfaces.');
});

test('public ATS factories collect validated jobs and fetch bounded descriptions', async () => {
  for (const source of ['greenhouse', 'lever', 'workable'] as const) {
    const calls: string[] = [];
    const description = '<p>Build accessible React and TypeScript interfaces.</p>';
    const http = new HttpClient({
      retries: 0,
      minIntervalMs: 0,
      fetch: async (url) => {
        calls.push(url);
        if (source === 'greenhouse') {
          assert.equal(new URL(url).hostname, 'boards-api.greenhouse.io');
          return Response.json(
            url.endsWith('/jobs/123')
              ? { content: description }
              : {
                  jobs: [
                    {
                      id: 123,
                      title: 'React Engineer',
                      company_name: 'Synthetic ATS',
                      location: { name: 'Remote' },
                      absolute_url: 'https://example.test/greenhouse/123',
                    },
                  ],
                },
          );
        }
        if (source === 'lever') {
          assert.equal(new URL(url).hostname, 'api.lever.co');
          return Response.json([
            {
              id: 'synthetic-123',
              text: 'React Engineer',
              categories: { location: 'Remote' },
              description,
              hostedUrl: 'https://example.test/lever/123',
            },
          ]);
        }
        assert.equal(new URL(url).hostname, 'apply.workable.com');
        return Response.json(
          url.endsWith('/jobs/ABC123')
            ? { description }
            : {
                results: [{ shortcode: 'ABC123', title: 'React Engineer', location: 'Remote' }],
                nextPage: null,
              },
        );
      },
    });
    const result = await collect({ query: 'React', sources: [source] }, signal, undefined, http);
    assert.equal(result.status, 'completed');
    assert.ok(result.jobs.length > 0);
    assert.ok(
      result.jobs.every(
        (job) => job.source === source && job.sourceLinks?.every((link) => link.source === source),
      ),
    );
    assert.ok(result.jobs.some((job) => job.description.includes('accessible React')));
    assert.ok(calls.length > 0);
    const details = calls.filter((url) => /\/jobs\/(123|ABC123)$/.test(url));
    assert.ok(details.length <= 20);
    if (source !== 'lever') assert.ok(details.length > 0);
    const manualCalls = [...calls];
    calls.length = 0;
    http.clearCache();
    const expanded = await collect(
      { query: 'Saved target roles', useProfileTitles: true, sources: [source] },
      signal,
      undefined,
      http,
      {
        profile: matchingProfile(
          writableProfileSchema.parse({
            candidate: {
              fullName: 'Synthetic Candidate',
              email: 'synthetic@example.test',
              location: 'Remote',
            },
            preferences: {
              titles: [
                'React Engineer',
                'Platform Engineer',
                'UI Developer',
                'Web Engineer',
                'Frontend Developer',
              ],
              techStack: ['React'],
            },
            application: {},
          }),
        ),
      },
    );
    assert.equal(expanded.status, 'completed');
    assert.ok(expanded.jobs.length > 0);
    assert.deepEqual(calls, manualCalls, `${source} must not rescan boards per title`);
  }
});

test('five-source discovery isolates ATS failure and caps detail requests', async () => {
  let details = 0;
  const providers = [
    createRemoteOkProvider(),
    createHimalayasProvider(),
    createGreenhouseProvider(),
    createLeverProvider(),
    createWorkableProvider(),
  ].map((provider) => ({
    ...provider,
    async *search() {
      if (provider.id === 'lever') throw new Error('Synthetic unavailable ATS');
      for (let index = 0; index < 25; index += 1)
        yield {
          source: provider.id,
          sourceJobId: `${provider.id}-${index}`,
          title: `React Engineer ${index}`,
          companyName: 'Synthetic',
          location: 'Remote',
          description: 'React',
          hasFullDescription: false,
          sourceUrl: `https://example.test/${provider.id}/${index}`,
          applyUrl: `https://example.test/apply/${index}`,
        };
    },
    ...(provider.id === 'greenhouse'
      ? {
          async fetchDetail(job: Parameters<NonNullable<typeof provider.fetchDetail>>[0]) {
            details += 1;
            if (details === 1) throw new Error('Synthetic detail failure');
            return {
              ...job,
              description: 'Build React interfaces. '.repeat(20),
              hasFullDescription: true,
            };
          },
        }
      : { fetchDetail: undefined }),
  }));
  const result = await collect(
    { query: 'React', sources: ['remoteok', 'himalayas', 'greenhouse', 'lever', 'workable'] },
    signal,
    providers,
  );
  assert.equal(details, 20);
  assert.equal(result.status, 'partial');
  assert.equal(result.outcomes.length, 5);
  assert.equal(
    result.outcomes.find((outcome) => outcome.source === 'lever')?.errorCode,
    'source_failed',
  );
  assert.equal(
    result.outcomes.find((outcome) => outcome.source === 'greenhouse')?.errorCode,
    'source_failed',
  );
  assert.equal(result.outcomes.find((outcome) => outcome.source === 'workable')?.accepted, 25);
  assert.equal(result.jobs.length, 25);
  assert.ok(result.jobs.every((job) => job.sourceLinks?.length === 4));
  assert.ok(result.jobs.some((job) => job.description.length > 100));
});

test('ATS detail timeout retains its listing while whole-search cancellation still rejects', async (context) => {
  const deadline = new AbortController();
  const timeout = AbortSignal.timeout;
  context.mock.method(AbortSignal, 'timeout', (milliseconds: number) =>
    milliseconds === 25_000 ? deadline.signal : timeout(milliseconds),
  );
  const control = new AbortController();
  const provider = {
    ...createGreenhouseProvider(),
    async *search() {
      yield {
        source: 'greenhouse' as const,
        sourceJobId: 'synthetic:123',
        title: 'React Engineer',
        companyName: 'Synthetic',
        location: 'Remote',
        sourceUrl: 'https://example.test/123',
        applyUrl: 'https://example.test/123',
        hasFullDescription: false,
      };
    },
    async fetchDetail(): Promise<never> {
      deadline.abort(new DOMException('Synthetic deadline', 'TimeoutError'));
      throw deadline.signal.reason;
    },
  };
  const result = await collect({ query: 'React', sources: ['greenhouse'] }, signal, provider);
  assert.equal(result.status, 'partial');
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0]!.description, '');
  assert.equal(result.outcomes[0]!.accepted, 1);
  assert.equal(result.outcomes[0]!.errorCode, 'source_timeout');
  context.mock.restoreAll();
  await assert.rejects(
    collect({ query: 'React', sources: ['greenhouse'] }, control.signal, {
      ...provider,
      async fetchDetail(): Promise<never> {
        control.abort();
        throw control.signal.reason;
      },
    }),
    { name: 'AbortError' },
  );
});

test(
  'five source deadlines complete within the real overall acquisition bound',
  { timeout: 65_000 },
  async () => {
    const started: string[] = [];
    const elapsed: number[] = [];
    const providers = [
      createRemoteOkProvider(),
      createHimalayasProvider(),
      createGreenhouseProvider(),
      createLeverProvider(),
      createWorkableProvider(),
    ].map((provider) => ({
      ...provider,
      async *search(
        _query: Parameters<typeof provider.search>[0],
        context: Parameters<typeof provider.search>[1],
      ): AsyncGenerator<never> {
        assert.equal(_query.titles.length, 5);
        yield* [];
        started.push(provider.id);
        const beginning = performance.now();
        try {
          await delay(60_000, undefined, { signal: context.signal });
          assert.fail('Provider exceeded its acquisition budget');
        } finally {
          elapsed.push(performance.now() - beginning);
        }
      },
    }));
    const beginning = performance.now();
    const result = await collect(
      {
        query: 'Saved target roles',
        useProfileTitles: true,
        sources: ['remoteok', 'himalayas', 'greenhouse', 'lever', 'workable'],
      },
      signal,
      providers,
      undefined,
      {
        profile: matchingProfile(
          writableProfileSchema.parse({
            candidate: {
              fullName: 'Synthetic Candidate',
              email: 'synthetic@example.test',
              location: 'Remote',
            },
            preferences: {
              titles: [
                'React Engineer',
                'Frontend Developer',
                'UI Developer',
                'Web Engineer',
                'Platform Engineer',
              ],
              techStack: ['React'],
            },
            application: {},
          }),
        ),
      },
    );
    const total = performance.now() - beginning;
    assert.deepEqual(started, ['remoteok', 'himalayas', 'greenhouse', 'lever', 'workable']);
    assert.equal(elapsed.length, 5);
    assert.ok(
      elapsed.every((milliseconds) => milliseconds >= 10_900 && milliseconds < 12_500),
      JSON.stringify(elapsed),
    );
    assert.ok(total >= 54_500 && total < 60_000, `Acquisition took ${total}ms`);
    assert.equal(result.status, 'failed');
    assert.equal(result.jobs.length, 0);
    // Pinned for the same reason `started` and `elapsed` are pinned two lines
    // up, and this one had missed the file's own convention: `every()` over an
    // empty array is true, so a regression returning `outcomes: []` alongside
    // 'failed' and zero jobs satisfied all three assertions and the per-source
    // timeout classification would have stopped being checked, silently.
    assert.equal(result.outcomes.length, 5);
    assert.ok(result.outcomes.every((outcome) => outcome.errorCode === 'source_timeout'));
  },
);

test('a provider deadline remains distinguishable after an invalid listing', async (context) => {
  const deadline = new AbortController();
  const timeout = AbortSignal.timeout;
  context.mock.method(AbortSignal, 'timeout', (milliseconds: number) =>
    milliseconds === 25_000 ? deadline.signal : timeout(milliseconds),
  );
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      const valid = {
        source: 'remoteok' as const,
        sourceJobId: 'retained',
        title: 'React Engineer',
        companyName: 'Synthetic',
        location: 'Remote',
        description: 'Validated fixture',
        hasFullDescription: true,
        sourceUrl: 'https://remoteok.com/remote-jobs/retained',
        applyUrl: 'https://example.test/apply',
      };
      yield valid;
      yield { ...valid, sourceJobId: 'invalid', sourceUrl: 'missing-listing-url' };
      deadline.abort(new DOMException('Synthetic provider deadline', 'TimeoutError'));
      throw deadline.signal.reason;
    },
  };

  const result = await collect(request, signal, provider);
  assert.equal(result.status, 'partial');
  assert.deepEqual(
    result.jobs.map((job) => job.sourceJobId),
    ['retained'],
  );
  assert.equal(result.outcomes.length, 1);
  assert.deepEqual(
    { ...result.outcomes[0], durationMs: 0 },
    {
      source: 'remoteok',
      status: 'failed',
      accepted: 1,
      limited: false,
      durationMs: 0,
      errorCode: 'source_timeout',
    },
  );
  assert.ok(Number.isInteger(result.outcomes[0]!.durationMs));
  assert.ok(result.outcomes[0]!.durationMs! >= 0);
});

test('provider scan ceilings remain visible even when no jobs match', async () => {
  let requests = 0;
  const http = new HttpClient({
    retries: 0,
    minIntervalMs: 0,
    fetch: async () => {
      requests += 1;
      return Response.json({
        jobs: [
          {
            guid: `https://himalayas.app/jobs/unmatched-${requests}`,
            title: 'Nurse',
            companyName: 'Synthetic Clinic',
            pubDate: Math.floor(Date.now() / 1000),
          },
        ],
        nextCursor: `page-${requests}`,
        totalCount: 5000,
      });
    },
  });
  const result = await collect(
    { query: 'React', sources: ['himalayas'] },
    signal,
    createHimalayasProvider(),
    http,
  );
  assert.equal(requests, 20);
  assert.equal(result.jobs.length, 0);
  assert.equal(result.outcomes[0]?.limited, true);
  assert.equal(result.outcomes[0]?.errorCode, null);
});

test('combined collection bounds each provider and returns at most 100 unique results', async () => {
  let read = 0;
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      for (let index = 0; index < 200; index += 1) {
        read += 1;
        yield {
          source: 'remoteok' as const,
          sourceJobId: String(index),
          title: `React Engineer ${index}`,
          companyName: 'Example',
          location: 'Remote',
          description: 'React',
          hasFullDescription: true,
          sourceUrl: `https://remoteok.com/remote-jobs/${index}`,
          applyUrl: 'https://example.test/apply',
        };
      }
    },
  };
  const { jobs: result, outcomes } = await collect(request, signal, provider);
  assert.equal(read, 100);
  assert.equal(outcomes[0]!.limited, true);
  assert.equal(result.length, 100);
  assert.equal(new Set(result.map((job) => job.fingerprint)).size, 100);
});

test('profile matching preserves hard-eligibility advice, confidence ceilings and company flags', async () => {
  const now = Date.parse('2026-09-13T12:00:00Z');
  const profile = matchingProfile(
    writableProfileSchema.parse({
      candidate: { fullName: 'Example', email: 'example@example.test', location: 'Hyderabad' },
      preferences: {
        titles: ['React Engineer'],
        techStack: ['React', 'TypeScript'],
        excludeKeywords: ['PHP'],
        excludeCompanies: ['Flagged Inc'],
        employmentTypes: ['fulltime'],
      },
      application: { yearsOfExperience: 4 },
    }),
  );
  const base = {
    source: 'remoteok' as const,
    sourceJobId: 'full',
    title: 'React Engineer',
    companyName: 'Example',
    location: 'Remote',
    isRemote: true,
    employmentType: 'fulltime' as const,
    hasFullDescription: true,
    postedAt: new Date(now).toISOString(),
    description: 'Build React and TypeScript interfaces with four years of experience. '.repeat(10),
    sourceUrl: 'https://remoteok.com/remote-jobs/fixture',
    applyUrl: 'https://example.test/apply',
  };
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      yield base;
      yield {
        ...base,
        sourceJobId: 'snippet',
        companyName: 'Flagged Inc',
        description: 'React role',
        hasFullDescription: false,
      };
      yield {
        ...base,
        sourceJobId: 'contract',
        companyName: 'Contract Co',
        employmentType: 'contract' as const,
      };
      yield {
        ...base,
        sourceJobId: 'excluded',
        companyName: 'Excluded Co',
        description: 'Develop PHP systems',
      };
    },
  };
  const { jobs: results } = await collect(request, signal, provider, undefined, { profile, now });
  assert.equal(results.length, 4);
  const full = results.find((job) => job.company === 'Example')!;
  const snippet = results.find((job) => job.company === 'Flagged Inc')!;
  assert.equal(full.match?.confidence, 'high');
  assert.equal(snippet.match?.confidence, 'low');
  assert.ok(snippet.match!.score <= LOW_CONFIDENCE_SCORE_CEILING);
  assert.equal(snippet.match?.flaggedCompany, true);
  assert.ok(full.match!.matchedSkills.includes('React'));
  const contract = results.find((job) => job.sourceJobId === 'contract')!;
  assert.equal(contract.match?.score, 0);
  assert.match(contract.match?.excludedReason ?? '', /employment type/i);
  const excludedKeyword = results.find((job) => job.sourceJobId === 'excluded')!;
  assert.equal(excludedKeyword.match?.score, 0);
  assert.match(excludedKeyword.match?.excludedReason ?? '', /excluded keyword/i);
  assert.deepEqual(
    (await collect(request, signal, provider, undefined, { profile, now })).jobs,
    results,
  );
});

// CS-22: collect.ts hardcoded derived: null when building the candidate
// context, so no score was ever influenced by a parsed resume regardless of
// what searchHandler passed in. This proves the fix end-to-end through the
// real collect() entry point, not just the database/matching layers in
// isolation - with a skill that exists ONLY in the resume, never in the
// profile's typed tech stack, so a match here cannot be explained any other
// way.
test('a skill known only from the parsed resume still reaches scoring through collect()', async () => {
  const now = Date.parse('2026-09-13T12:00:00Z');
  const profile = matchingProfile(
    writableProfileSchema.parse({
      candidate: { fullName: 'Example', email: 'example@example.test', location: 'Hyderabad' },
      preferences: { titles: ['Platform Engineer'], techStack: ['React'] },
      application: { yearsOfExperience: 4 },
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
  const job = {
    source: 'remoteok' as const,
    sourceJobId: 'k8s-role',
    title: 'Platform Engineer',
    companyName: 'Example',
    location: 'Remote',
    isRemote: true,
    employmentType: 'fulltime' as const,
    hasFullDescription: true,
    postedAt: new Date(now).toISOString(),
    description: 'Own our Kubernetes platform end to end. '.repeat(20),
    sourceUrl: 'https://remoteok.com/remote-jobs/k8s-fixture',
    applyUrl: 'https://example.test/apply',
  };
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      yield job;
    },
  };
  const { jobs: results } = await collect(request, signal, provider, undefined, { profile, now });
  const scored = results[0]!;
  assert.ok(
    scored.matchingInput,
    `stored search results retain the normalized score input: ${JSON.stringify(scored)}`,
  );
  const { matchingInput: _privateInput, ...apiJob } = scored;
  const publicJob = collectedJobSchema.omit({ matchingInput: true }).parse(apiJob);
  assert.equal('matchingInput' in publicJob, false, 'private scoring input is not API output');
  assert.equal(scored.match?.resumeConsidered, true);
  assert.ok(scored.match!.matchedSkills.includes('Kubernetes'));
  assert.deepEqual(scored.match!.resumeSkills, ['Kubernetes']);

  // Same request, profile with no resume at all: resumeConsidered must say so
  // plainly, never be indistinguishable from "resume present but irrelevant".
  const profileWithoutResume = matchingProfile(
    writableProfileSchema.parse({
      candidate: { fullName: 'Example', email: 'example@example.test', location: 'Hyderabad' },
      preferences: { titles: ['Platform Engineer'], techStack: ['React'] },
      application: { yearsOfExperience: 4 },
    }),
  );
  const withoutResume = (
    await collect(request, signal, provider, undefined, { profile: profileWithoutResume, now })
  ).jobs[0]!;
  assert.equal(withoutResume.match?.resumeConsidered, false);
  assert.deepEqual(withoutResume.match!.resumeSkills, []);
  assert.ok(!withoutResume.match!.matchedSkills.includes('Kubernetes'));

  // The literal acceptance criterion: identical profiles differing only in
  // resume-derived skills must produce different scores, not merely different
  // evidence fields alongside an unchanged number.
  assert.ok(
    scored.match!.score > withoutResume.match!.score,
    `resume-derived Kubernetes must raise the score: with=${scored.match!.score} without=${withoutResume.match!.score}`,
  );
});

test('source failure and cancellation cannot masquerade as successful empty searches', async () => {
  const http = new HttpClient({
    retries: 0,
    fetch: async () => new Response('unavailable', { status: 503 }),
  });
  const result = await collect(request, signal, createRemoteOkProvider(), http);
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.jobs, []);
  assert.equal(result.outcomes[0]!.errorCode, 'source_failed');
  await assert.rejects(collect(request, AbortSignal.abort(), createRemoteOkProvider(), http), {
    name: 'AbortError',
  });
});

test('malformed source rows are excluded while successful empty sources are marked empty, not completed', async () => {
  const valid = {
    source: 'remoteok' as const,
    sourceJobId: 'safe',
    title: 'React Engineer',
    companyName: 'Synthetic',
    location: 'Remote',
    description: 'Validated fixture',
    hasFullDescription: true,
    sourceUrl: 'https://remoteok.com/remote-jobs/safe',
    applyUrl: 'https://example.test/apply',
  };
  const invalid = {
    ...createRemoteOkProvider(),
    async *search() {
      yield valid;
      yield {
        ...valid,
        source: 'himalayas' as const,
        sourceJobId: 'unsafe',
        applyUrl: 'javascript:alert(1)',
      };
      throw new Error('Invalid response must close the iterator');
    },
  };
  const empty = {
    ...createHimalayasProvider(),
    async *search() {
      yield* [];
    },
  };
  const result = await collect({ ...request, sources: ['remoteok', 'himalayas'] }, signal, [
    invalid,
    empty,
  ]);
  assert.equal(result.status, 'partial');
  assert.equal(result.jobs.length, 1);
  assert.equal(result.outcomes[0]!.errorCode, 'invalid_response');
  assert.equal(result.outcomes[0]!.accepted, 1);
  // CS-23: a provider that ran without error but yielded nothing is 'empty',
  // never 'completed' - that silence is exactly what a job board's markup
  // breaking looks like, and must not be reported as an ordinary success.
  assert.deepEqual(
    { ...result.outcomes[1], durationMs: 0 },
    {
      source: 'himalayas',
      status: 'empty',
      accepted: 0,
      limited: false,
      durationMs: 0,
      errorCode: null,
    },
  );
  assert.ok(result.outcomes[1]!.durationMs! >= 0);
  const successfulEmpty = await collect({ ...request, sources: ['himalayas'] }, signal, empty);
  // Every source in this run was empty, not completed - the run as a whole
  // must not read as an unqualified success either.
  assert.equal(successfulEmpty.status, 'partial');
  assert.equal(successfulEmpty.outcomes[0]!.status, 'empty');
  assert.deepEqual(successfulEmpty.jobs, []);
  await assert.rejects(collect(request, signal, [invalid, invalid]), /Providers must match/);
});

test('search worker does not start or call a provider without a current source permission profile', async () => {
  let providerCalls = 0;
  let startCalls = 0;
  let settled: { jobs: unknown[]; outcomes: unknown[] } | undefined;
  const database = {
    async getSearch() {
      return {
        status: 'queued',
        request: { query: 'React', origin: 'manual', sources: ['remoteok'] },
      };
    },
    async startSearch() {
      startCalls += 1;
      return true;
    },
    async completeCollection(
      _command: unknown,
      _fence: number,
      jobs: unknown[],
      outcomes: unknown[],
    ) {
      settled = { jobs, outcomes };
      return true;
    },
  } as unknown as Database;
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      providerCalls += 1;
      yield* [];
    },
  };
  const command = {
    id: '00000000-0000-4000-8000-000000000001',
    type: 'search.collect',
    version: 1,
    aggregateId: '00000000-0000-4000-8000-000000000002',
    ownerId: '00000000-0000-4000-8000-000000000003',
    occurredAt: '2026-10-20T00:00:00.000Z',
    correlationId: '00000000-0000-4000-8000-000000000004',
  } as const satisfies Command;

  assert.equal(
    await searchHandler(database, [provider])(command, 1, new AbortController().signal),
    true,
  );
  assert.equal(providerCalls, 0);
  assert.equal(startCalls, 0);
  assert.deepEqual(settled, {
    jobs: [],
    outcomes: [
      {
        source: 'remoteok',
        status: 'failed',
        accepted: 0,
        limited: false,
        errorCode: 'source_permission_pending',
      },
    ],
  });
});

test('search worker collects currently permitted sources and records only denied sources as pending', async () => {
  const providerCalls = { greenhouse: 0, lever: 0 };
  let startCalls = 0;
  let settled: { jobs: unknown[]; outcomes: unknown[] } | undefined;
  const partials: Array<{ source: string; jobs: number }> = [];
  const startedSources: string[] = [];
  const database = {
    async getSearch() {
      return {
        status: 'queued',
        request: { query: 'React', origin: 'manual', sources: ['greenhouse', 'lever'] },
        createdAt: new Date('2026-10-20T00:00:00.000Z'),
        matchingProfile: null,
      };
    },
    async startSearch() {
      startCalls += 1;
      return true;
    },
    async completeCollection(
      _command: unknown,
      _fence: number,
      jobs: unknown[],
      outcomes: unknown[],
    ) {
      settled = { jobs, outcomes };
      return true;
    },
    async appendPartialCollection(
      _command: unknown,
      _fence: number,
      jobs: unknown[],
      outcome: { source: string },
    ) {
      partials.push({ source: outcome.source, jobs: jobs.length });
      return true;
    },
    async recordSourceStarted(_command: unknown, _fence: number, source: string) {
      startedSources.push(source);
      return true;
    },
    async recentSourceStatuses() {
      return [];
    },
    async recentSourceOutcomes() {
      return [];
    },
  } as unknown as Database;
  const greenhouse = {
    ...createGreenhouseProvider(),
    async *search() {
      providerCalls.greenhouse += 1;
      yield* [];
    },
  };
  const lever = {
    ...createLeverProvider(),
    async *search() {
      providerCalls.lever += 1;
      yield* [];
    },
  };
  const command = {
    id: '00000000-0000-4000-8000-000000000011',
    type: 'search.collect',
    version: 1,
    aggregateId: '00000000-0000-4000-8000-000000000012',
    ownerId: '00000000-0000-4000-8000-000000000013',
    occurredAt: '2026-10-20T00:00:00.000Z',
    correlationId: '00000000-0000-4000-8000-000000000014',
  } as const satisfies Command;

  assert.equal(
    await searchHandler(database, [greenhouse, lever], (source) => source === 'greenhouse')(
      command,
      1,
      new AbortController().signal,
    ),
    true,
  );
  assert.equal(startCalls, 1);
  assert.deepEqual(providerCalls, { greenhouse: 1, lever: 0 });
  assert.deepEqual(partials, [{ source: 'greenhouse', jobs: 0 }]);
  // Only the permitted source is recorded as started; the denied source
  // never runs, so it never claims progress.
  assert.deepEqual(startedSources, ['greenhouse']);
  assert.deepEqual(
    {
      ...settled,
      outcomes: (settled!.outcomes as Record<string, unknown>[]).map((outcome) =>
        'durationMs' in outcome ? { ...outcome, durationMs: 0 } : outcome,
      ),
    },
    {
      jobs: [],
      outcomes: [
        {
          source: 'greenhouse',
          status: 'empty',
          accepted: 0,
          limited: false,
          durationMs: 0,
          errorCode: null,
        },
        {
          source: 'lever',
          status: 'failed',
          accepted: 0,
          limited: false,
          errorCode: 'source_permission_pending',
        },
      ],
    },
  );
});

test('search worker skips a source suspended after repeated failures and runs the rest', async () => {
  const providerCalls = { greenhouse: 0, lever: 0 };
  let settled: { jobs: unknown[]; outcomes: unknown[] } | undefined;
  const now = Date.now();
  const database = {
    async getSearch() {
      return {
        status: 'queued',
        request: { query: 'React', origin: 'manual', sources: ['greenhouse', 'lever'] },
        createdAt: new Date(now),
        matchingProfile: null,
      };
    },
    async startSearch() {
      return true;
    },
    async completeCollection(
      _command: unknown,
      _fence: number,
      jobs: unknown[],
      outcomes: unknown[],
    ) {
      settled = { jobs, outcomes };
      return true;
    },
    async appendPartialCollection() {
      return true;
    },
    async recordSourceStarted() {
      return true;
    },
    async recentSourceStatuses() {
      return [];
    },
    async recentSourceOutcomes(source: string) {
      // Greenhouse has a fresh five-failure streak; lever has no history.
      if (source !== 'greenhouse') return [];
      return Array.from({ length: 5 }, (_, index) => ({
        status: 'failed',
        errorCode: 'source_failed',
        createdAt: new Date(now - (index + 1) * 60_000),
      }));
    },
  } as unknown as Database;
  const greenhouse = {
    ...createGreenhouseProvider(),
    async *search() {
      providerCalls.greenhouse += 1;
      yield* [];
    },
  };
  const lever = {
    ...createLeverProvider(),
    async *search() {
      providerCalls.lever += 1;
      yield* [];
    },
  };
  const command = {
    id: '00000000-0000-4000-8000-000000000021',
    type: 'search.collect',
    version: 1,
    aggregateId: '00000000-0000-4000-8000-000000000022',
    ownerId: '00000000-0000-4000-8000-000000000023',
    occurredAt: '2026-10-20T00:00:00.000Z',
    correlationId: '00000000-0000-4000-8000-000000000024',
  } as const satisfies Command;

  assert.equal(
    await searchHandler(database, [greenhouse, lever], () => true)(
      command,
      1,
      new AbortController().signal,
    ),
    true,
  );
  assert.deepEqual(providerCalls, { greenhouse: 0, lever: 1 });
  assert.deepEqual(
    {
      ...settled,
      outcomes: (settled!.outcomes as Record<string, unknown>[]).map((outcome) =>
        'durationMs' in outcome ? { ...outcome, durationMs: 0 } : outcome,
      ),
    },
    {
      jobs: [],
      outcomes: [
        {
          source: 'lever',
          status: 'empty',
          accepted: 0,
          limited: false,
          durationMs: 0,
          errorCode: null,
        },
        {
          source: 'greenhouse',
          status: 'failed',
          accepted: 0,
          limited: false,
          errorCode: 'source_suspended',
        },
      ],
    },
  );
});

test('an http apply link is upgraded and one invalid posting does not end the provider loop', async () => {
  const base = {
    source: 'remoteok' as const,
    title: 'React Engineer',
    companyName: 'Synthetic',
    location: 'Remote',
    description: 'Validated fixture',
    hasFullDescription: true,
  };
  const row = (id: string, extra: Record<string, unknown> = {}) => ({
    ...base,
    sourceJobId: id,
    title: `React Engineer ${id}`,
    sourceUrl: `https://remoteok.com/remote-jobs/${id}`,
    applyUrl: `https://example.test/apply/${id}`,
    ...extra,
  });
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      yield row('first');
      yield row('plain-http', { applyUrl: 'http://example.test/apply/plain-http' });
      // Over the 100,000 character storage limit: bounded at
      // normalisation and kept, not skipped.
      yield row('oversized', { description: 'x'.repeat(100_001) });
      // No valid source URL: genuinely invalid, skipped.
      yield row('invalid', { sourceUrl: 'not-a-url' });
      yield row('last');
    },
  };
  const result = await collect(request, signal, provider);
  const ids = result.jobs.map((job) => job.sourceJobId).sort();
  assert.deepEqual(ids, ['first', 'last', 'oversized', 'plain-http']);
  const plain = result.jobs.find((job) => job.sourceJobId === 'plain-http');
  assert.equal(plain?.applyUrl, 'https://example.test/apply/plain-http');
  const oversized = result.jobs.find((job) => job.sourceJobId === 'oversized');
  assert.ok((oversized?.description.length ?? Infinity) <= 100_000);
  assert.equal(result.outcomes[0]!.accepted, 4);
  // The skipped posting is still reported, but it no longer discards the postings after it.
  assert.equal(result.outcomes[0]!.errorCode, 'invalid_response');
});

test('an invalid detail response retains the valid original listing', async () => {
  const provider = {
    ...createGreenhouseProvider(),
    async *search() {
      yield {
        source: 'greenhouse' as const,
        sourceJobId: 'listing-123',
        title: 'React Engineer',
        companyName: 'Example',
        location: 'Remote',
        sourceUrl: 'https://example.test/123',
        hasFullDescription: false,
      };
    },
    async fetchDetail(
      job: Parameters<NonNullable<ReturnType<typeof createGreenhouseProvider>['fetchDetail']>>[0],
    ) {
      return { ...job, sourceUrl: 'not-a-listing-url' };
    },
  };
  const result = await collect({ query: 'React', sources: ['greenhouse'] }, signal, provider);
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0]!.sourceUrl, 'https://example.test/123');
  assert.equal(result.outcomes[0]!.accepted, 1);
  assert.equal(result.outcomes[0]!.errorCode, 'source_failed');
  assert.equal(result.status, 'partial');
});

test('a malformed listing source does not discard a following valid row from the same provider', async () => {
  const fixture = {
    source: 'remoteok' as const,
    title: 'React Engineer',
    companyName: 'Synthetic',
    location: 'Remote',
    description: 'Validated fixture',
    hasFullDescription: true,
  };
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      yield {
        ...fixture,
        sourceJobId: 'bad-listing',
        sourceUrl: 'not-a-listing-url',
        applyUrl: 'https://example.test/apply/bad-listing',
      };
      yield {
        ...fixture,
        sourceJobId: 'valid-listing',
        sourceUrl: 'https://remoteok.com/remote-jobs/valid-listing',
        applyUrl: 'https://example.test/apply/valid-listing',
      };
    },
  };

  const result = await collect(request, signal, provider);
  assert.deepEqual(
    result.jobs.map(({ sourceJobId }) => sourceJobId),
    ['valid-listing'],
  );
  assert.equal(result.outcomes[0]?.accepted, 1);
  assert.equal(result.outcomes[0]?.errorCode, 'invalid_response');
});

test('collection stores hybrid ranking evidence and orders by it (7.15)', async () => {
  const profile = matchingProfile(
    writableProfileSchema.parse({
      candidate: {
        fullName: 'Synthetic Candidate',
        email: 'synthetic@example.test',
        location: 'Remote',
      },
      preferences: {
        titles: ['React Engineer'],
        techStack: ['React', 'TypeScript', 'GraphQL'],
      },
      application: {},
    }),
  );
  const base = {
    source: 'remoteok' as const,
    title: 'React Engineer',
    companyName: 'Example',
    location: 'Remote',
    isRemote: true,
    hasFullDescription: true,
    applyUrl: 'https://example.test/apply',
  };
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      yield {
        ...base,
        sourceJobId: 'backend-leaning',
        companyName: 'Backend Example',
        description:
          'Node PostgreSQL Kafka Redis Docker services, database migrations and queues. '.repeat(8),
        sourceUrl: 'https://remoteok.com/remote-jobs/backend-leaning',
      };
      yield {
        ...base,
        sourceJobId: 'frontend-leaning',
        companyName: 'Frontend Example',
        description:
          'React TypeScript GraphQL interfaces with accessible CSS and Jest tests. '.repeat(8),
        sourceUrl: 'https://remoteok.com/remote-jobs/frontend-leaning',
      };
    },
  };
  const { jobs } = await collect(request, signal, provider, undefined, {
    profile,
    now: Date.parse('2026-12-21T00:00:00Z'),
  });
  assert.equal(jobs.length, 2);
  assert.ok(jobs.every((job) => job.match?.ranking?.version === 'hybrid-v1'));
  const hybridScores = jobs.map((job) => job.match!.ranking!.hybridScore);
  assert.ok(hybridScores[0]! >= hybridScores[1]!);
  const frontend = jobs.find((job) => job.company === 'Frontend Example');
  assert.ok(frontend?.match?.ranking?.sharedTerms.includes('react'));
  // Ranking evidence never carries candidate identity.
  assert.equal(JSON.stringify(jobs).includes('Synthetic Candidate'), false);
  assert.equal(JSON.stringify(jobs).includes('synthetic@example.test'), false);
});

test('candidate cancellation aborts in-flight provider work and settles nothing (8.09)', async () => {
  let cancelled = false;
  let providerAborted = false;
  let settleCalls = 0;
  const database = {
    async getSearch() {
      return {
        status: 'queued',
        request: { query: 'React', origin: 'manual', sources: ['remoteok'] },
        matchingProfile: null,
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
      };
    },
    async recentSourceOutcomes() {
      return [];
    },
    async startSearch() {
      return true;
    },
    async isSearchCancelled() {
      return cancelled;
    },
    async recordSourceStarted() {
      return true;
    },
    async appendPartialCollection() {
      return true;
    },
    async completeCollection() {
      settleCalls += 1;
      return true;
    },
  } as unknown as Database;
  const provider = {
    ...createRemoteOkProvider(),
    async *search(_query: unknown, ctx: { signal?: AbortSignal }) {
      // Simulate an in-flight provider request that only ends on abort.
      await new Promise<void>((resolve) => {
        if (ctx.signal?.aborted) {
          providerAborted = true;
          resolve();
          return;
        }
        ctx.signal?.addEventListener(
          'abort',
          () => {
            providerAborted = true;
            resolve();
          },
          { once: true },
        );
        setTimeout(() => (cancelled = true), 30);
      });
      yield* [];
    },
  };
  const command = {
    id: '00000000-0000-4000-8000-000000000011',
    type: 'search.collect',
    version: 1,
    aggregateId: '00000000-0000-4000-8000-000000000012',
    ownerId: '00000000-0000-4000-8000-000000000013',
    occurredAt: '2026-12-21T00:00:00.000Z',
    correlationId: '00000000-0000-4000-8000-000000000014',
  } as const satisfies Command;
  const started = Date.now();
  const handled = await searchHandler(database, [provider], () => true, {
    cancellationPollMs: 10,
  })(command, 1, new AbortController().signal);
  assert.equal(handled, true);
  assert.equal(providerAborted, true);
  assert.equal(settleCalls, 0);
  assert.ok(Date.now() - started < 5_000, 'cancellation must not wait out source timeouts');
});

test('an over-long company website or invalid salary detail skips no valid listing and never fails the run', async () => {
  const base = {
    source: 'remoteok' as const,
    title: 'React Engineer',
    companyName: 'Synthetic',
    location: 'Remote',
    description: 'Validated fixture',
    hasFullDescription: true,
    applyUrl: 'https://example.test/apply',
  };
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      yield {
        ...base,
        sourceJobId: 'long-website',
        sourceUrl: 'https://remoteok.com/remote-jobs/long-website',
        companyWebsite: `https://example.test/${'a'.repeat(5000)}`,
      };
      yield {
        ...base,
        sourceJobId: 'bad-salary',
        title: 'Vue Engineer',
        sourceUrl: 'https://remoteok.com/remote-jobs/bad-salary',
        compensationComponents: [
          { kind: 'lottery', min: 1, max: 2, currency: 'INR', period: 'year' },
        ],
      };
      yield {
        ...base,
        sourceJobId: 'after',
        title: 'Angular Engineer',
        sourceUrl: 'https://remoteok.com/remote-jobs/after',
      };
    },
  };
  const result = await collect(request, signal, provider as never);
  assert.deepEqual(result.jobs.map((job) => job.sourceJobId).sort(), ['after', 'long-website']);
  assert.equal(result.jobs.find((job) => job.sourceJobId === 'long-website')?.companyWebsite, null);
  assert.equal(result.outcomes[0]!.accepted, 2);
  assert.equal(result.outcomes[0]!.errorCode, 'invalid_response');
  assert.ok(Number.isInteger(result.outcomes[0]!.durationMs));
});

test('without a profile, results order by freshness, not fingerprint hash', async () => {
  const now = Date.parse('2026-09-18T12:00:00Z');
  const base = {
    source: 'remoteok',
    location: 'Remote',
    description: 'Build React services with TypeScript and Node.js.',
    hasFullDescription: true,
  };
  const provider = {
    ...createRemoteOkProvider(),
    async *search() {
      yield {
        ...base,
        sourceJobId: 'old',
        title: 'React Engineer',
        companyName: 'Old Co',
        sourceUrl: 'https://remoteok.com/remote-jobs/old',
        postedAt: new Date(now - 20 * 86_400_000).toISOString(),
      };
      yield {
        ...base,
        sourceJobId: 'undated',
        title: 'Vue Engineer',
        companyName: 'Undated Co',
        sourceUrl: 'https://remoteok.com/remote-jobs/undated',
      };
      yield {
        ...base,
        sourceJobId: 'new',
        title: 'Angular Engineer',
        companyName: 'New Co',
        sourceUrl: 'https://remoteok.com/remote-jobs/new',
        postedAt: new Date(now - 86_400_000).toISOString(),
      };
    },
  };
  const result = await collect(request, signal, provider as never, undefined, { now });
  assert.deepEqual(
    result.jobs.map((job) => job.sourceJobId),
    ['new', 'old', 'undated'],
  );
});

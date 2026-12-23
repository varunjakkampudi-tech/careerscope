import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSavedSearchSchedule,
  savedSearchCreateSchema,
  savedSearchPatchSchema,
  processSavedSearchAlertPages,
  savedSearchAlertDedupeKey,
  savedSearchAlertDue,
  savedSearchAlertsPerPass,
  savedSearchMatches,
  savedSearchTerms,
  scanSavedSearchAlertCandidates,
} from './saved-searches.js';

const created = new Date('2026-12-01T00:00:00Z');

test('saved search schedules are a closed set', () => {
  assert.equal(isSavedSearchSchedule('daily'), true);
  assert.equal(isSavedSearchSchedule('weekly'), true);
  assert.equal(isSavedSearchSchedule('off'), true);
  assert.equal(isSavedSearchSchedule('hourly'), false);
  assert.equal(isSavedSearchSchedule(undefined), false);
});

test('alert due respects schedule, enable flag and creation clock', () => {
  const base = { schedule: 'daily', alertEnabled: true, createdAt: created, lastAlertedAt: null };
  assert.equal(savedSearchAlertDue(base, new Date('2026-12-01T12:00:00Z')), false);
  assert.equal(savedSearchAlertDue(base, new Date('2026-12-02T00:00:00Z')), true);
  assert.equal(
    savedSearchAlertDue(
      { ...base, lastAlertedAt: new Date('2026-12-02T00:00:00Z') },
      new Date('2026-12-02T12:00:00Z'),
    ),
    false,
  );
  assert.equal(
    savedSearchAlertDue({ ...base, schedule: 'weekly' }, new Date('2026-12-07T00:00:00Z')),
    false,
  );
  assert.equal(
    savedSearchAlertDue({ ...base, schedule: 'weekly' }, new Date('2026-12-08T00:00:00Z')),
    true,
  );
  assert.equal(savedSearchAlertDue({ ...base, schedule: 'off' }, new Date('2027-01-01')), false);
  assert.equal(
    savedSearchAlertDue({ ...base, alertEnabled: false }, new Date('2027-01-01')),
    false,
  );
  assert.equal(savedSearchAlertDue({ ...base, schedule: 'hourly' }, new Date('2027-01-01')), false);
});

test('terms are de-duplicated, never truncated, and matching requires every term', () => {
  assert.deepEqual(savedSearchTerms('React react TypeScript!'), ['react', 'typescript']);
  assert.deepEqual(savedSearchTerms('a b c'), []);
  // Past the old 8-term cap every term still counts: the ninth term narrows
  // the search instead of being silently dropped and broadening the match.
  const query = 'one two three four five six seven eight nine';
  assert.deepEqual(savedSearchTerms(query), query.split(' '));
  assert.equal(savedSearchMatches(query, 'one two three four five six seven eight'), false);
  assert.equal(savedSearchMatches(query, `${query} developer`), true);
  assert.equal(savedSearchMatches('react remote', 'Senior React Engineer, Remote'), true);
  assert.equal(savedSearchMatches('react remote', 'Senior React Engineer, Hyderabad'), false);
  assert.equal(savedSearchMatches('', 'anything'), false);
  assert.equal(savedSearchMatches('node.js', 'Node.js developer'), true);
});

test('dedupe key keeps short fingerprints raw and hashes long ones instead of skipping', () => {
  const searchId = '44444444-4444-4444-8444-444444444444';
  assert.equal(
    savedSearchAlertDedupeKey(searchId, 'fingerprint-1'),
    `saved_search:${searchId}:fingerprint-1`,
  );
  const boundary = 'x'.repeat(150);
  assert.equal(
    savedSearchAlertDedupeKey(searchId, boundary),
    `saved_search:${searchId}:${boundary}`,
  );
  const long = 'y'.repeat(151);
  const key = savedSearchAlertDedupeKey(searchId, long);
  assert.match(key, new RegExp(`^saved_search:${searchId}:md5:[0-9a-f]{32}$`));
  assert.ok(key.length <= 200);
  // Stable for the same posting, distinct for a different long fingerprint.
  assert.equal(savedSearchAlertDedupeKey(searchId, long), key);
  assert.notEqual(savedSearchAlertDedupeKey(searchId, `${long}z`), key);
});

async function* pagesOf<T>(items: readonly T[], pageSize: number): AsyncGenerator<readonly T[]> {
  for (let start = 0; start < items.length; start += pageSize)
    yield items.slice(start, start + pageSize);
}

test('scan reaches matches behind more than a page of non-matching candidates', async () => {
  const candidates = [
    ...Array.from({ length: 450 }, (_, index) => `other-${index}`),
    'react-remote',
  ];
  const alerted: string[] = [];
  const scan = await scanSavedSearchAlertCandidates(
    pagesOf(candidates, 200),
    (candidate) => candidate === 'react-remote',
    async (candidate) => {
      alerted.push(candidate);
      return true;
    },
  );
  assert.deepEqual(alerted, ['react-remote']);
  assert.deepEqual(scan, { created: 1, deferred: false, scanned: 451 });
});

test('scan past the per-pass cap reports deferred matches instead of dropping them', async () => {
  const matches = Array.from({ length: savedSearchAlertsPerPass + 5 }, (_, i) => `match-${i}`);
  const alerted: string[] = [];
  const scan = await scanSavedSearchAlertCandidates(
    pagesOf(matches, 200),
    () => true,
    async (candidate) => {
      alerted.push(candidate);
      return true;
    },
  );
  assert.equal(alerted.length, savedSearchAlertsPerPass);
  assert.deepEqual(scan, {
    created: savedSearchAlertsPerPass,
    deferred: true,
    scanned: savedSearchAlertsPerPass + 1,
  });
  // The next pass (alerted postings now dedupe-excluded) alerts the rest and
  // only then reports the scan complete, so the clock may advance.
  const remaining = matches.filter((match) => !alerted.includes(match));
  const second = await scanSavedSearchAlertCandidates(
    pagesOf(remaining, 200),
    () => true,
    async () => true,
  );
  assert.deepEqual(second, { created: 5, deferred: false, scanned: 5 });
});

test('exactly the cap with nothing behind it is complete, not deferred', async () => {
  const candidates = [
    ...Array.from({ length: savedSearchAlertsPerPass }, (_, i) => `match-${i}`),
    ...Array.from({ length: 300 }, (_, i) => `other-${i}`),
  ];
  const scan = await scanSavedSearchAlertCandidates(
    pagesOf(candidates, 200),
    (candidate) => candidate.startsWith('match-'),
    async () => true,
  );
  assert.deepEqual(scan, {
    created: savedSearchAlertsPerPass,
    deferred: false,
    scanned: candidates.length,
  });
});

test('alerts that create nothing do not consume the per-pass cap', async () => {
  const candidates = Array.from({ length: savedSearchAlertsPerPass + 3 }, (_, i) => i);
  const scan = await scanSavedSearchAlertCandidates(
    pagesOf(candidates, 200),
    () => true,
    // First three are dedupe hits / no-channel outcomes; the rest create.
    async (candidate) => candidate >= 3,
  );
  assert.deepEqual(scan, {
    created: savedSearchAlertsPerPass,
    deferred: false,
    scanned: candidates.length,
  });
});

test('page walk processes every item past the first page', async () => {
  const items = Array.from({ length: 450 }, (_, index) => index);
  const processed: number[] = [];
  const total = await processSavedSearchAlertPages(
    async (after: number | null) =>
      items.slice(after === null ? 0 : after + 1, (after === null ? 0 : after + 1) + 200),
    async (item: number) => {
      processed.push(item);
      return 1;
    },
    200,
  );
  assert.equal(total, 450);
  assert.deepEqual(processed, items);
});

test('page walk isolates item failures and still reaches later pages', async () => {
  const items = Array.from({ length: 450 }, (_, index) => index);
  const processed: number[] = [];
  await assert.rejects(
    processSavedSearchAlertPages(
      async (after: number | null) =>
        items.slice(after === null ? 0 : after + 1, (after === null ? 0 : after + 1) + 200),
      async (item: number) => {
        processed.push(item);
        if (item === 0) throw new Error('broken search');
        return 1;
      },
      200,
    ),
    /broken search/,
  );
  assert.deepEqual(processed, items);
});

test('page walk rethrows a falsy failure instead of reporting a clean walk', async () => {
  const processed: number[] = [];
  await assert.rejects(
    processSavedSearchAlertPages(
      async () => [1, 2],
      async (item: number) => {
        processed.push(item);
        if (item === 1) throw 0;
        return 1;
      },
      200,
    ),
    (error: unknown) => error === 0,
  );
  assert.deepEqual(processed, [1, 2]);
});

test('scan and page walk reject non-positive bounds', async () => {
  await assert.rejects(
    scanSavedSearchAlertCandidates(
      pagesOf([1], 1),
      () => true,
      async () => true,
      0,
    ),
    RangeError,
  );
  await assert.rejects(
    processSavedSearchAlertPages(
      async () => [],
      async () => 0,
      0,
    ),
    RangeError,
  );
});

test('saved-search matching is whole-token and unicode-aware', () => {
  assert.equal(savedSearchMatches('ai', 'available now'), false);
  assert.equal(savedSearchMatches('java', 'javascript role'), false);
  assert.equal(savedSearchMatches('ai', 'AI engineer'), true);
  assert.equal(savedSearchMatches('హైదరాబాద్', 'హైదరాబాద్ లో ఉద్యోగం'), true);
});

test('saved-search terms keep .NET distinct and fold diacritics', () => {
  assert.deepEqual(savedSearchTerms('.NET Zurich'), ['.net', 'zurich']);
  assert.equal(savedSearchMatches('.net', '.NET developer'), true);
  assert.equal(savedSearchMatches('.net', 'net revenue analyst'), false);
  assert.equal(savedSearchMatches('zurich', 'Zürich engineer'), true);
  assert.equal(savedSearchMatches('Zürich', 'Zurich engineer'), true);
});

test('standalone uppercase C/R are languages, not filler', () => {
  assert.deepEqual(savedSearchTerms('C developer'), ['c', 'developer']);
  assert.deepEqual(savedSearchTerms('a react developer'), ['react', 'developer']);
  assert.equal(savedSearchMatches('C developer', 'C developer'), true);
  assert.equal(savedSearchMatches('C developer', 'C++ developer'), false);
  assert.equal(savedSearchMatches('R analyst', 'R analyst'), true);
});

test('single-letter compounds are not broadened away', () => {
  assert.deepEqual(savedSearchTerms('e-commerce manager'), ['e-commerce', 'commerce', 'manager']);
  assert.equal(savedSearchMatches('e-commerce', 'E-commerce manager'), true);
  assert.equal(savedSearchMatches('e-commerce', 'Commerce manager'), false);
  assert.equal(savedSearchMatches('R&D analyst', 'R&D analyst'), true);
  assert.equal(savedSearchMatches('R&D analyst', 'R analyst'), false);
  assert.equal(savedSearchMatches('x-ray technician', 'X-ray technician'), true);
  assert.equal(savedSearchMatches('x-ray technician', 'Ray technician'), false);
});

test('.NET also matches inside ASP.NET', () => {
  assert.equal(savedSearchMatches('.net developer', 'ASP.NET developer'), true);
  assert.equal(savedSearchMatches('.net developer', 'net developer'), false);
});

test('saved-search write schemas refuse unstorable text and dead queries', () => {
  assert.equal(
    savedSearchCreateSchema.safeParse({ name: 'React', query: 'react developer' }).success,
    true,
  );
  // A NUL cannot be stored in Postgres text: a validation refusal, not a 500.
  assert.equal(
    savedSearchCreateSchema.safeParse({ name: 'Re\u0000act', query: 'react' }).success,
    false,
  );
  assert.equal(
    savedSearchCreateSchema.safeParse({ name: 'React', query: 'react\u0000developer' }).success,
    false,
  );
  // An invisible character would render as a duplicate name.
  assert.equal(
    savedSearchCreateSchema.safeParse({ name: 'React\u200b', query: 'react' }).success,
    false,
  );
  // A query with no matchable term can never alert: refuse it instead
  // of storing a dead alert.
  for (const query of ['a', '!!!', 'e']) {
    assert.equal(savedSearchCreateSchema.safeParse({ name: 'Dead', query }).success, false, query);
    assert.equal(savedSearchPatchSchema.safeParse({ query }).success, false, query);
  }
  assert.equal(savedSearchPatchSchema.safeParse({ query: 'C developer' }).success, true);
});

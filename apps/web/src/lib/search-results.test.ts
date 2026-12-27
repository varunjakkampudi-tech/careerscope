import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptySearchResultFilters,
  filterSearchResults,
  retryableFailedSources,
  similarListingGroups,
  type SearchResultJob,
} from './search-results.js';

const NOW = Date.parse('2026-12-19T00:00:00Z');
function entry(overrides: Partial<SearchResultJob> = {}) {
  const data: SearchResultJob = {
    title: 'Frontend Engineer',
    company: 'Acme',
    location: 'Hyderabad',
    source: 'greenhouse',
    postedAt: '2026-12-18T00:00:00Z',
    isRemote: true,
    employmentType: 'fulltime',
    matchScore: 0.9,
    applyUrl: 'https://boards.greenhouse.io/acme/jobs/1',
    sourceUrl: 'https://boards.greenhouse.io/acme/jobs/1',
    description: 'Build accessible interfaces.',
    companyWebsite: null,
    ...overrides,
  };
  return { id: data.title + data.company, data };
}
const salary = (currency: string, annualMax: number) => ({
  raw: null,
  min: null,
  max: annualMax,
  currency,
  period: 'year' as const,
  annualMin: null,
  annualMax,
});

test('structured filters combine and unknown fields are disclosed', () => {
  const jobs = [
    entry(),
    entry({ title: 'Backend Engineer', company: 'Globex', isRemote: false }),
    entry({
      title: 'Legacy Engineer',
      company: 'Legacy',
      isRemote: undefined,
      employmentType: null,
    }),
  ];
  const result = filterSearchResults(
    jobs,
    { ...emptySearchResultFilters, remote: 'remote', employmentType: 'fulltime' },
    'match',
    NOW,
  );
  assert.equal(result.items.length, 1);
  assert.equal(result.unknownExcluded, 1);
  assert.equal(result.total, 3);
  assert.deepEqual(result.facets.sources, [{ value: 'greenhouse', count: 3 }]);
});

test('salary filter is currency-scoped and stated-only', () => {
  const jobs = [
    entry({ title: 'INR role', salary: salary('INR', 2_000_000) }),
    entry({ title: 'USD role', salary: salary('USD', 200_000) }),
    entry({ title: 'Unstated role' }),
  ];
  const result = filterSearchResults(
    jobs,
    { ...emptySearchResultFilters, salaryCurrency: 'INR', minSalary: 1_500_000 },
    'match',
    NOW,
  );
  assert.deepEqual(
    result.items.map((job) => job.data.title),
    ['INR role'],
  );
  assert.equal(result.unknownExcluded, 1);
});

test('sorts: newest, company, salary grouped by currency, trust evidence first', () => {
  const jobs = [
    entry({
      title: 'Old',
      company: 'Zeta',
      postedAt: '2026-12-01T00:00:00Z',
      salary: salary('USD', 300_000),
    }),
    entry({
      title: 'New',
      company: 'Alpha',
      postedAt: '2026-12-18T00:00:00Z',
      salary: salary('INR', 1_000_000),
    }),
    entry({
      title: 'Caution',
      company: 'Mid',
      postedAt: null,
      description: 'Pay a registration fee by UPI to join. No interview, guaranteed job.',
    }),
  ];
  assert.equal(
    filterSearchResults(jobs, emptySearchResultFilters, 'newest', NOW).items[0]?.data.title,
    'New',
  );
  assert.equal(
    filterSearchResults(jobs, emptySearchResultFilters, 'company', NOW).items[0]?.data.company,
    'Alpha',
  );
  // INR group before USD group regardless of amount: no FX comparison.
  assert.deepEqual(
    filterSearchResults(jobs, emptySearchResultFilters, 'salary', NOW).items.map(
      (j) => j.data.title,
    ),
    ['New', 'Old', 'Caution'],
  );
  const trust = filterSearchResults(jobs, emptySearchResultFilters, 'trust', NOW);
  assert.equal(trust.items.at(-1)?.data.title, 'Caution');
  assert.equal(trust.facets.trustCaution, 1);
  const noCaution = filterSearchResults(
    jobs,
    { ...emptySearchResultFilters, trust: 'no-caution' },
    'match',
    NOW,
  );
  assert.equal(noCaution.items.length, 2);
});

test('posted-within and min-match exclude unknown with disclosure', () => {
  const jobs = [entry(), entry({ title: 'Undated', postedAt: null, matchScore: null })];
  const result = filterSearchResults(
    jobs,
    { ...emptySearchResultFilters, postedWithinDays: 7, minMatchPercent: 50 },
    'match',
    NOW,
  );
  assert.equal(result.items.length, 1);
  assert.ok(result.unknownExcluded >= 1);
});

test('similar listings group across and within sources, singles omitted (6.05)', () => {
  const a = { ...entry(), id: 'a' };
  const b = {
    ...entry({ company: 'Acme Pvt Ltd', source: 'lever', title: 'Frontend Engineer (Remote)' }),
    id: 'b',
  };
  const c = { ...entry({ source: 'greenhouse' }), id: 'c' };
  const single = { ...entry({ title: 'Designer', company: 'Beta' }), id: 'd' };
  const groups = similarListingGroups([a, b, c, single]);
  assert.equal(groups.get('a')?.count, 3);
  assert.deepEqual(groups.get('b')?.sources, ['greenhouse', 'lever']);
  assert.equal(groups.get('c')?.count, 3);
  assert.equal(groups.has('d'), false);
  assert.equal(similarListingGroups([]).size, 0);
});

test('default order uses stored hybrid ranking when present (7.15)', () => {
  const jobs = [
    entry({ title: 'Headline higher', matchScore: 0.62, rankingScore: 0.47 }),
    entry({ title: 'Hybrid higher', matchScore: 0.6, rankingScore: 0.69 }),
    entry({ title: 'Legacy run', matchScore: 0.5, rankingScore: null }),
  ];
  const result = filterSearchResults(jobs, emptySearchResultFilters, 'match', NOW);
  assert.deepEqual(
    result.items.map((item) => item.data.title),
    ['Hybrid higher', 'Legacy run', 'Headline higher'],
  );
  // The minimum-match filter still reads the headline score, not ordering.
  const filtered = filterSearchResults(
    jobs,
    { ...emptySearchResultFilters, minMatchPercent: 61 },
    'match',
    NOW,
  );
  assert.deepEqual(
    filtered.items.map((item) => item.data.title),
    ['Headline higher'],
  );
});

test('retryable failed sources exclude suspended, permission-pending and unavailable sources (8.10)', () => {
  const available = new Set(['greenhouse', 'lever', 'ashby', 'workable']);
  const outcomes = [
    { source: 'greenhouse', status: 'failed', errorCode: 'source_timeout' },
    { source: 'lever', status: 'failed', errorCode: 'source_suspended' },
    { source: 'ashby', status: 'failed', errorCode: 'source_permission_pending' },
    { source: 'workable', status: 'completed', errorCode: null },
    { source: 'himalayas', status: 'failed', errorCode: 'source_timeout' },
  ];
  // A suspended source must not ride along in a retry another failure triggers.
  assert.deepEqual(retryableFailedSources(outcomes, available), ['greenhouse']);
  assert.deepEqual(retryableFailedSources(null, available), []);
  assert.deepEqual(retryableFailedSources(undefined, available), []);
  assert.deepEqual(retryableFailedSources([], available), []);
});

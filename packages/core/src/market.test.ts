import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MarketRepository,
  summarizeApplicationAnalytics,
  summarizeMarketTrends,
  summarizeSalaryBenchmarks,
} from './market.js';

const NOW = Date.parse('2026-12-19T00:00:00Z');
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000);

test('analytics funnel, response fraction, median, coverage and stalled (9.13)', () => {
  const summary = summarizeApplicationAnalytics(
    [
      { status: 'saved', statusChangedAt: daysAgo(10), acknowledged: false },
      { status: 'applied', statusChangedAt: daysAgo(20), acknowledged: true },
      { status: 'interviewing', statusChangedAt: daysAgo(2), acknowledged: false },
      { status: 'rejected', statusChangedAt: daysAgo(30), acknowledged: false },
    ],
    NOW,
  );
  assert.equal(summary.total, 4);
  assert.equal(summary.funnel.find((stage) => stage.status === 'applied')?.count, 1);
  assert.deepEqual(summary.response, { acknowledged: 1, denominator: 3, fraction: 1 / 3 });
  assert.equal(summary.medianDaysInCurrentStatus, 10);
  assert.equal(summary.coverage.fraction, 1);
  assert.equal(summary.stalled, 2);
});

test('empty analytics keeps fractions null, never zero-as-fact', () => {
  const summary = summarizeApplicationAnalytics([], NOW);
  assert.equal(summary.response.fraction, null);
  assert.equal(summary.medianDaysInCurrentStatus, null);
  assert.equal(summary.coverage.fraction, null);
});

test('workspace trends bucket own sightings by week, zeros explicit (15.13)', () => {
  // NOW is Saturday 2026-12-19; current week starts Monday 2026-12-14 UTC.
  const summary = summarizeMarketTrends(
    [
      {
        company: 'Acme',
        firstSeenAt: daysAgo(40),
        lastSeenAt: daysAgo(1),
        sightings: 5,
        repostCount: 2,
      },
      {
        company: 'Acme',
        firstSeenAt: daysAgo(3),
        lastSeenAt: daysAgo(3),
        sightings: 1,
        repostCount: 0,
      },
      {
        company: 'Beta',
        firstSeenAt: daysAgo(2),
        lastSeenAt: daysAgo(0),
        sightings: 2,
        repostCount: 1,
      },
      {
        company: 'Gamma',
        firstSeenAt: 'not-a-date',
        lastSeenAt: daysAgo(0),
        sightings: 1,
        repostCount: 0,
      },
    ],
    4,
    NOW,
  );
  assert.equal(summary.scope, 'workspace-only');
  assert.equal(summary.windowWeeks, 4);
  assert.equal(summary.weeks.length, 4);
  assert.equal(summary.weeks.at(-1)?.weekStart, '2026-12-14T00:00:00.000Z');
  assert.equal(summary.weeks.at(-1)?.newPostings, 2);
  assert.equal(summary.weeks.at(-1)?.newCompanies, 2);
  assert.equal(summary.weeks.at(-1)?.lastSeenPostings, 3);
  // The 40-day-old posting counts in cumulative from the first window week.
  assert.equal(summary.weeks[0]?.cumulativePostings, 1);
  assert.equal(summary.weeks.at(-1)?.cumulativePostings, 3);
  assert.equal(summary.weeks[0]?.newPostings, 0);
  assert.deepEqual(
    { ...summary.totals, firstSeenAt: null, lastSeenAt: null },
    {
      postings: 3,
      companies: 2,
      sightings: 8,
      reposts: 3,
      firstSeenAt: null,
      lastSeenAt: null,
      excludedInvalid: 1,
    },
  );
});

test('trends window clamps and empty workspace stays honest (15.13)', () => {
  assert.equal(summarizeMarketTrends([], 999, NOW).windowWeeks, 26);
  assert.equal(summarizeMarketTrends([], 1, NOW).windowWeeks, 4);
  assert.equal(summarizeMarketTrends([], 'junk', NOW).windowWeeks, 12);
  const empty = summarizeMarketTrends([], 12, NOW);
  assert.equal(empty.totals.postings, 0);
  assert.equal(empty.totals.firstSeenAt, null);
  assert.ok(empty.weeks.every((week) => week.newPostings === 0 && week.cumulativePostings === 0));
});

const disclosed = (currency: string, annualMin: number, annualMax = annualMin) => ({
  currency,
  annualMin,
  annualMax,
});

test('salary summary groups by currency, never converts, undisclosed excluded (15.09)', () => {
  const summary = summarizeSalaryBenchmarks([
    // INR midpoints: 100, 200, 300, 400, 500 (thousands) -> median 300k.
    ...[100, 200, 300, 400, 500].map((value, index) => ({
      fingerprint: `inr-${index}`,
      salary: disclosed('inr', (value - 20) * 1000, (value + 20) * 1000),
    })),
    // USD stays its own group; it is never merged into or converted to INR.
    ...[80, 90, 100, 110, 120].map((value, index) => ({
      fingerprint: `usd-${index}`,
      salary: disclosed('USD', value * 1000),
    })),
    // Undisclosed, raw-only, currency-less and inverted rows never count.
    { fingerprint: 'none-1', salary: null },
    { fingerprint: 'none-2', salary: { raw: 'Competitive', currency: 'INR' } },
    { fingerprint: 'none-3', salary: { annualMin: 900_000, annualMax: null, currency: null } },
    { fingerprint: 'none-4', salary: disclosed('INR', 900_000, 100_000) },
    // A repeated fingerprint (saved lead + search sighting) counts once.
    { fingerprint: 'inr-0', salary: disclosed('INR', 9_999_000) },
  ]);
  assert.equal(summary.scope, 'workspace-only');
  assert.match(summary.note, /not a market benchmark/);
  assert.deepEqual(summary.coverage, {
    totalPostings: 14,
    disclosedPostings: 10,
    undisclosedPostings: 4,
    fraction: 10 / 14,
  });
  const inr = summary.groups.find((group) => group.currency === 'INR');
  assert.deepEqual(inr, {
    currency: 'INR',
    count: 5,
    suppressed: false,
    medianAnnual: 300_000,
    p25Annual: 200_000,
    p75Annual: 400_000,
  });
  const usd = summary.groups.find((group) => group.currency === 'USD');
  assert.equal(usd?.medianAnnual, 100_000);
});

test('salary groups under the minimum sample are suppressed to counts (15.09)', () => {
  const summary = summarizeSalaryBenchmarks(
    [100, 200, 300, 400].map((value, index) => ({
      fingerprint: `small-${index}`,
      salary: disclosed('INR', value * 1000),
    })),
  );
  assert.equal(summary.minimumSample, 5);
  assert.deepEqual(summary.groups, [
    {
      currency: 'INR',
      count: 4,
      suppressed: true,
      medianAnnual: null,
      p25Annual: null,
      p75Annual: null,
    },
  ]);
  const empty = summarizeSalaryBenchmarks([]);
  assert.deepEqual(empty.groups, []);
  assert.equal(empty.coverage.fraction, null);
});

test('salary benchmarks query is owner-scoped on both own sources (15.09)', async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return {
        rows: [{ fingerprint: 'own-1', salary: disclosed('INR', 600_000) }],
      };
    },
  };
  const repository = new MarketRepository(pool as never);
  const summary = await repository.salaryBenchmarks('owner-123');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]?.params, ['owner-123']);
  assert.match(calls[0]!.sql, /saved_leads lead WHERE lead\.owner_id = \$1/);
  assert.match(calls[0]!.sql, /search_jobs job/);
  assert.match(calls[0]!.sql, /WHERE job\.owner_id = \$1/);
  assert.equal(summary.coverage.disclosedPostings, 1);
  assert.equal(summary.groups[0]?.suppressed, true);
});

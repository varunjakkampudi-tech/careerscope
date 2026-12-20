import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeApplicationAnalytics, summarizeMarketTrends } from './market.js';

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

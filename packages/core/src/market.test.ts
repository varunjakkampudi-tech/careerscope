import assert from 'node:assert/strict';
import test from 'node:test';
import { planApplicationFollowUps } from './application-follow-up.js';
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
    sampledRows: 15,
    totalRows: 15,
    truncated: false,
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
        rows: [{ fingerprint: 'own-1', salary: disclosed('INR', 600_000), totalRows: '6001' }],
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
  // The bounded read discloses its sample instead of presenting partial
  // coverage as the whole workspace.
  assert.equal(summary.coverage.sampledRows, 1);
  assert.equal(summary.coverage.totalRows, 6001);
  assert.equal(summary.coverage.truncated, true);
  assert.match(calls[0]!.sql, /count\(\*\) OVER \(\)/);
});

test('follow-up queue dates and prioritises next actions by status (9.10)', () => {
  const plan = planApplicationFollowUps(
    [
      {
        id: 'offer-1',
        title: 'Engineer',
        company: 'Acme',
        status: 'offer',
        statusChangedAt: daysAgo(4),
        acknowledged: true,
      },
      { id: 'saved-1', status: 'saved', statusChangedAt: daysAgo(30), acknowledged: false },
      { id: 'applied-ack', status: 'applied', statusChangedAt: daysAgo(20), acknowledged: true },
      {
        id: 'applied-unknown',
        status: 'applied',
        statusChangedAt: daysAgo(15),
        acknowledged: false,
      },
      {
        id: 'interview-1',
        status: 'interviewing',
        statusChangedAt: daysAgo(14),
        acknowledged: false,
      },
      // Not yet due, and finished leads are never nagged about.
      { id: 'saved-fresh', status: 'saved', statusChangedAt: daysAgo(6), acknowledged: false },
      { id: 'rejected-1', status: 'rejected', statusChangedAt: daysAgo(90), acknowledged: false },
      { id: 'archived-1', status: 'archived', statusChangedAt: daysAgo(90), acknowledged: false },
    ],
    NOW,
  );
  assert.equal(plan.totalDue, 5);
  assert.equal(plan.truncated, 0);
  assert.deepEqual(
    plan.items.map((item) => [item.leadId, item.action, item.priority, item.daysOverdue]),
    [
      // Offer first (high), then longest-overdue high, then medium, then low.
      ['offer-1', 'review_offer', 'high', 1],
      ['saved-1', 'decide_or_apply', 'high', 23],
      ['applied-ack', 'follow_up_with_employer', 'medium', 6],
      ['applied-unknown', 'check_application_status', 'low', 1],
      ['interview-1', 'follow_up_after_interview', 'low', 0],
    ],
  );
  assert.equal(plan.items[0]?.dueAt, new Date(NOW - 1 * 86_400_000).toISOString());
  assert.equal(plan.items[0]?.daysInStatus, 4);
  assert.deepEqual(plan.byAction, {
    review_offer: 1,
    decide_or_apply: 1,
    follow_up_with_employer: 1,
    check_application_status: 1,
    follow_up_after_interview: 1,
  });
});

test('follow-up queue excludes undated rows honestly and never hides the cap (9.10)', () => {
  const undated = planApplicationFollowUps(
    [
      { id: 'no-date', status: 'applied', statusChangedAt: null, acknowledged: false },
      { id: 'bad-date', status: 'applied', statusChangedAt: 'not-a-date', acknowledged: false },
      { id: 'future', status: 'applied', statusChangedAt: daysAgo(-2), acknowledged: false },
    ],
    NOW,
  );
  assert.equal(undated.totalDue, 0);
  assert.equal(undated.excludedUndated, 3);

  const many = planApplicationFollowUps(
    Array.from({ length: 25 }, (_, index) => ({
      id: `saved-${index}`,
      status: 'saved',
      statusChangedAt: daysAgo(10 + index),
      acknowledged: false,
    })),
    NOW,
  );
  assert.equal(many.items.length, 20);
  assert.equal(many.totalDue, 25);
  assert.equal(many.truncated, 5);
  // Longest overdue first within the same priority.
  assert.equal(many.items[0]?.leadId, 'saved-24');
});

test('analytics carries the follow-up queue from owner-scoped rows (9.10/9.13)', async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return {
        rows: [
          {
            id: 'lead-1',
            title: 'Engineer',
            company: 'Acme',
            status: 'applied',
            statusChangedAt: new Date(Date.now() - 20 * 86_400_000),
            acknowledged: true,
          },
        ],
      };
    },
  };
  const summary = await new MarketRepository(pool as never).analytics('owner-123');
  assert.deepEqual(calls[0]?.params, ['owner-123']);
  assert.match(calls[0]!.sql, /FROM saved_leads lead WHERE lead\.owner_id = \$1/);
  assert.equal(summary.followUps.totalDue, 1);
  assert.equal(summary.followUps.items[0]?.action, 'follow_up_with_employer');
  assert.equal(summary.followUps.items[0]?.company, 'Acme');
});

test('follow-up planner respects a future interview and the feedback follow-up date', () => {
  const plan = planApplicationFollowUps(
    [
      // Interview still ahead: not chased, even past the threshold and
      // even with a feedback date already passed.
      {
        id: 'interview-ahead',
        status: 'interviewing',
        statusChangedAt: daysAgo(30),
        acknowledged: true,
        nextInterviewAt: daysAgo(-3),
        feedbackFollowUpAt: daysAgo(2),
      },
      {
        id: 'applied-interview-ahead',
        status: 'applied',
        statusChangedAt: daysAgo(30),
        acknowledged: true,
        nextInterviewAt: daysAgo(-1),
      },
      // A past interview does not suppress the follow-up.
      {
        id: 'interview-past',
        status: 'interviewing',
        statusChangedAt: daysAgo(30),
        acknowledged: true,
        nextInterviewAt: daysAgo(10),
      },
      // Feedback date in the future defers past the generic threshold.
      {
        id: 'feedback-later',
        status: 'interviewing',
        statusChangedAt: daysAgo(30),
        acknowledged: true,
        feedbackFollowUpAt: daysAgo(-5),
      },
      // Feedback date already passed makes it due before the threshold,
      // dated from the candidate's chosen day.
      {
        id: 'feedback-earlier',
        status: 'interviewing',
        statusChangedAt: daysAgo(5),
        acknowledged: true,
        feedbackFollowUpAt: daysAgo(2),
      },
      // A feedback date from before the current status began is stale.
      {
        id: 'feedback-stale',
        status: 'interviewing',
        statusChangedAt: daysAgo(5),
        acknowledged: true,
        feedbackFollowUpAt: daysAgo(20),
      },
      // Invalid optional dates are ignored, never guessed at.
      {
        id: 'feedback-invalid',
        status: 'interviewing',
        statusChangedAt: daysAgo(20),
        acknowledged: true,
        nextInterviewAt: 'not-a-date',
        feedbackFollowUpAt: 'not-a-date',
      },
      // An offer's decision deadline is not deferred by either input.
      {
        id: 'offer-ahead',
        status: 'offer',
        statusChangedAt: daysAgo(4),
        acknowledged: true,
        nextInterviewAt: daysAgo(-2),
        feedbackFollowUpAt: daysAgo(-9),
      },
    ],
    NOW,
  );
  const byId = new Map(plan.items.map((item) => [item.leadId, item]));
  assert.equal(byId.has('interview-ahead'), false);
  assert.equal(byId.has('applied-interview-ahead'), false);
  assert.equal(byId.has('feedback-later'), false);
  assert.equal(byId.has('feedback-stale'), false);
  assert.equal(byId.get('interview-past')?.action, 'follow_up_after_interview');
  assert.equal(byId.get('feedback-earlier')?.dueAt, daysAgo(2).toISOString());
  assert.equal(byId.get('feedback-earlier')?.daysOverdue, 2);
  assert.equal(byId.get('feedback-invalid')?.dueAt, daysAgo(6).toISOString());
  assert.equal(byId.get('offer-ahead')?.action, 'review_offer');
  assert.equal(plan.totalDue, 4);
});

test('analytics feeds interview and feedback dates into the follow-up planner', async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return {
        rows: [
          {
            id: 'lead-1',
            title: 'Engineer',
            company: 'Acme',
            status: 'interviewing',
            statusChangedAt: new Date(Date.now() - 30 * 86_400_000),
            acknowledged: true,
            nextInterviewAt: new Date(Date.now() + 3 * 86_400_000),
            feedbackFollowUpAt: null,
          },
        ],
      };
    },
  };
  const summary = await new MarketRepository(pool as never).analytics('owner-123');
  assert.match(calls[0]!.sql, /FROM interview_rounds round/);
  assert.match(calls[0]!.sql, /round\.status = 'scheduled' AND round\.starts_at > now\(\)/);
  assert.match(calls[0]!.sql, /AS "nextInterviewAt"/);
  assert.match(calls[0]!.sql, /round\.feedback_follow_up_at/);
  assert.match(calls[0]!.sql, /AS "feedbackFollowUpAt"/);
  // Only dates in the current status period govern: a stale earlier date
  // must not mask a later governing one.
  assert.match(calls[0]!.sql, /round\.feedback_follow_up_at >= lead\.status_changed_at/);
  // Owner-scoped like every other analytics input.
  assert.match(calls[0]!.sql, /round\.owner_id = lead\.owner_id AND round\.lead_id = lead\.id/);
  // Past the interviewing threshold, but the interview is still ahead.
  assert.equal(summary.followUps.totalDue, 0);
});

test('a future posted date is never classified as recently posted', async () => {
  const pool = {
    query: async () => ({
      rows: [
        {
          fingerprint: 'fp-future',
          title: 'Engineer',
          company: 'Acme',
          sightings: 1,
          repostCount: 0,
          firstSeenAt: daysAgo(0).toISOString(),
          lastSeenAt: daysAgo(0).toISOString(),
          firstPostedAt: daysAgo(-30).toISOString(),
          daysOpen: -30,
          daysTracked: 0,
        },
      ],
    }),
  };
  const evidence = await new MarketRepository(pool as never).posting('owner-123', 'fp-future');
  assert.deepEqual(evidence?.signals, ['first_sighting']);
});

test('follow-up queue is due exactly at each threshold, not before (9.10)', () => {
  const atThreshold = planApplicationFollowUps(
    [
      { id: 'saved-7', status: 'saved', statusChangedAt: daysAgo(7), acknowledged: false },
      { id: 'offer-3', status: 'offer', statusChangedAt: daysAgo(3), acknowledged: false },
    ],
    NOW,
  );
  assert.deepEqual(
    atThreshold.items.map((item) => [item.leadId, item.daysOverdue]),
    [
      ['offer-3', 0],
      ['saved-7', 0],
    ],
  );
  const justBefore = planApplicationFollowUps(
    [
      {
        id: 'saved-7',
        status: 'saved',
        statusChangedAt: new Date(NOW - 7 * 86_400_000 + 1),
        acknowledged: false,
      },
      {
        id: 'offer-3',
        status: 'offer',
        statusChangedAt: new Date(NOW - 3 * 86_400_000 + 1),
        acknowledged: false,
      },
    ],
    NOW,
  );
  assert.equal(justBefore.totalDue, 0);
});

test('follow-up planner refuses a non-finite clock instead of dating items NaN', () => {
  assert.throws(
    () =>
      planApplicationFollowUps(
        [{ id: 'saved-1', status: 'saved', statusChangedAt: daysAgo(30), acknowledged: false }],
        Number.NaN,
      ),
    /valid time/,
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeApplicationAnalytics } from './market.js';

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

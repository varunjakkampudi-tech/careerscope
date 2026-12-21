import assert from 'node:assert/strict';
import test from 'node:test';
import { postingPossiblyClosed } from './posting-freshness.js';

const NOW = Date.parse('2026-12-21T00:00:00.000Z');
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

test('flags only postings not observed for over 45 days', () => {
  assert.equal(postingPossiblyClosed(daysAgo(1), NOW), false);
  assert.equal(postingPossiblyClosed(daysAgo(45), NOW), false);
  assert.equal(postingPossiblyClosed(daysAgo(46), NOW), true);
  assert.equal(postingPossiblyClosed(daysAgo(365), NOW), true);
});

test('missing or unreadable last-seen never implies closure', () => {
  assert.equal(postingPossiblyClosed(null, NOW), false);
  assert.equal(postingPossiblyClosed(undefined, NOW), false);
  assert.equal(postingPossiblyClosed('not-a-date', NOW), false);
  assert.equal(postingPossiblyClosed(daysAgo(-3), NOW), false);
});

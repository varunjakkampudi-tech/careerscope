import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCareerMap } from './career-map.js';

/**
 * Career map (Batch 131): deterministic Now/Next/Later/Done ordering from
 * the candidate's own gaps and plan only; each skill in exactly one stage.
 */

const gaps = [
  { skill: 'GraphQL', postings: 6, share: 0.6 },
  { skill: 'Kubernetes', postings: 4, share: 0.4 },
  { skill: 'Testing', postings: 2, share: 0.2 },
];

test('learning is Now, planned is Next, done stays visible, rest is Later', () => {
  const map = buildCareerMap(gaps, [
    { skill: 'kubernetes', status: 'learning', targetDate: '2027-01-15' },
    { skill: 'Testing', status: 'planned', targetDate: null },
    { skill: 'React', status: 'done', targetDate: null },
  ]);
  assert.deepEqual(
    map.now.map((item) => item.skill),
    ['Kubernetes'],
  );
  assert.equal(map.now[0]?.targetDate, '2027-01-15');
  assert.deepEqual(
    map.next.map((item) => item.skill),
    ['Testing'],
  );
  assert.deepEqual(
    map.later.map((item) => item.skill),
    ['GraphQL'],
  );
  assert.deepEqual(
    map.done.map((item) => item.skill),
    ['React'],
  );
  assert.equal(map.done[0]?.share, null);
  assert.equal(map.empty, false);
});

test('with nothing being learned, the top gap becomes Now', () => {
  const map = buildCareerMap(gaps, []);
  assert.deepEqual(
    map.now.map((item) => item.skill),
    ['GraphQL'],
  );
  assert.deepEqual(
    map.later.map((item) => item.skill),
    ['Kubernetes', 'Testing'],
  );
  assert.deepEqual(map.next, []);
});

test('empty inputs produce an empty map, never invented skills', () => {
  const map = buildCareerMap([], []);
  assert.equal(map.empty, true);
  assert.deepEqual(map.now, []);
});

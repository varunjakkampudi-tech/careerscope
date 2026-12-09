import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { ApiError } from './api.js';
import {
  canWatchSearchRun,
  clearAuthQueryCache,
  refreshResumeCache,
  refreshSearchCache,
  resyncSearchRun,
} from './query-cache.js';
import { NO_OWNER, ownerKey } from './session.js';

test('owner query keys remain distinct across candidate identities', () => {
  const ownerA = ownerKey('a'.repeat(64), 'profile', 'details');
  const ownerB = ownerKey('b'.repeat(64), 'profile', 'details');

  assert.deepEqual(ownerA, ['profile', 'a'.repeat(64), 'details']);
  assert.deepEqual(ownerB, ['profile', 'b'.repeat(64), 'details']);
  assert.notDeepEqual(ownerA, ownerB);
  assert.deepEqual(ownerKey(undefined, 'profile'), ['profile', NO_OWNER]);
});

test('authentication boundary reset always removes private cached data', () => {
  const cache = new QueryClient();
  cache.setQueryData(['profile', 'owner-a'], { fullName: 'Private Candidate A' });
  cache.setQueryData(['profile', 'owner-b'], { fullName: 'Private Candidate B' });

  clearAuthQueryCache(cache);

  assert.equal(cache.getQueryCache().getAll().length, 0);
  assert.equal(cache.getQueryData(['profile', 'owner-a']), undefined);
  assert.equal(cache.getQueryData(['profile', 'owner-b']), undefined);
  cache.clear();
});
test('resume cleanup refreshes only the matching candidate list and detail', async () => {
  const cache = new QueryClient();
  const key = ownerKey('candidate-a', 'resume', 'id-a');
  const sibling = ownerKey('candidate-a', 'resume', 'id-b');
  const otherOwner = ownerKey('candidate-b', 'resume', 'id-a');
  const list = ownerKey('candidate-a', 'resumes');
  const otherList = ownerKey('candidate-b', 'resumes');
  try {
    for (const queryKey of [key, sibling, otherOwner, list, otherList])
      cache.setQueryData(queryKey, 'present');

    await refreshResumeCache(cache, 'candidate-a', { id: 'id-a' });
    assert.equal(cache.getQueryState(key)?.isInvalidated, true);
    assert.equal(cache.getQueryState(list)?.isInvalidated, true);
    for (const queryKey of [sibling, otherOwner, otherList])
      assert.equal(cache.getQueryState(queryKey)?.isInvalidated, false);

    await refreshResumeCache(cache, 'candidate-a', { id: 'id-a', remove: true });
    assert.equal(cache.getQueryData(key), undefined);
    assert.equal(cache.getQueryData(otherOwner), 'present');
    assert.equal(cache.getQueryData(sibling), 'present');
  } finally {
    cache.clear();
  }
});

test('expired search replay resets and reloads only the affected active run', async () => {
  const cache = new QueryClient();
  const run = ownerKey('candidate-a', 'searches', 'run-a');
  const list = ownerKey('candidate-a', 'searches');
  const sibling = ownerKey('candidate-a', 'searches', 'run-b');
  const otherOwner = ownerKey('candidate-b', 'searches', 'run-a');
  for (const key of [run, list, sibling, otherOwner]) cache.setQueryData(key, 'stale');
  let fetches = 0;
  const active = new QueryObserver(cache, {
    queryKey: run,
    staleTime: Infinity,
    queryFn: async () => {
      fetches += 1;
      return 'fresh';
    },
  });
  const unsubscribe = active.subscribe(() => {});
  try {
    await resyncSearchRun(cache, 'candidate-a', 'run-a');
    assert.equal(fetches, 1);
    assert.equal(cache.getQueryData(run), 'fresh');
    assert.equal(cache.getQueryState(list)?.isInvalidated, true);
    for (const unaffected of [sibling, otherOwner]) {
      assert.equal(cache.getQueryData(unaffected), 'stale');
      assert.equal(cache.getQueryState(unaffected)?.isInvalidated, false);
    }
  } finally {
    unsubscribe();
    cache.clear();
  }
});

test('only confirmed active searches keep polling and listening to events', () => {
  for (const status of [undefined, 'completed', 'partial', 'failed', 'cancelled'])
    assert.equal(canWatchSearchRun(status, null), false, status);
  for (const status of ['queued', 'running']) {
    assert.equal(canWatchSearchRun(status, null), true, status);
    for (const code of [400, 401, 403, 404, 410, 422])
      assert.equal(canWatchSearchRun(status, new ApiError(code, 'Unavailable')), false);
    for (const code of [408, 429, 503])
      assert.equal(canWatchSearchRun(status, new ApiError(code, 'Temporary failure')), true);
    assert.equal(canWatchSearchRun(status, new Error('connection dropped')), true);
  }
  assert.equal(canWatchSearchRun(undefined, new ApiError(404, 'Missing run')), false);
});

test('search refresh marks only the affected owner and run stale', async () => {
  const cache = new QueryClient();
  const list = ownerKey('candidate-a', 'searches');
  const run = ownerKey('candidate-a', 'searches', 'run-a');
  const sibling = ownerKey('candidate-a', 'searches', 'run-b');
  const otherList = ownerKey('candidate-b', 'searches');
  const otherRun = ownerKey('candidate-b', 'searches', 'run-a');
  try {
    for (const key of [list, run, sibling, otherList, otherRun]) cache.setQueryData(key, 'present');
    await refreshSearchCache(cache, undefined, 'run-a');
    assert.equal(cache.getQueryState(run)?.isInvalidated, false);
    await refreshSearchCache(cache, 'candidate-a');
    assert.equal(cache.getQueryState(list)?.isInvalidated, true);
    assert.equal(cache.getQueryState(run)?.isInvalidated, false);
    await refreshSearchCache(cache, 'candidate-a', 'run-a');
    assert.equal(cache.getQueryState(run)?.isInvalidated, true);
    for (const key of [sibling, otherList, otherRun])
      assert.equal(cache.getQueryState(key)?.isInvalidated, false);
  } finally {
    cache.clear();
  }
});

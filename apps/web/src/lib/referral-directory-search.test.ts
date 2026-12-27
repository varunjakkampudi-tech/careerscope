import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createReferralDirectorySearch,
  normalizeReferralDirectoryQuery,
  referralDirectoryPath,
  REFERRAL_DIRECTORY_DEBOUNCE_MS,
  type ReferralDirectorySearchTimers,
} from './referral-directory-search.js';

/** Manual timers: callbacks run only when the test fires them. */
function fakeTimers({ clearWorks = true } = {}) {
  let nextId = 1;
  const pending = new Map<number, { callback: () => void; delayMs: number }>();
  const timers: ReferralDirectorySearchTimers = {
    setTimer: (callback, delayMs) => {
      const id = nextId++;
      pending.set(id, { callback, delayMs });
      return id;
    },
    clearTimer: (handle) => {
      if (clearWorks) pending.delete(handle as number);
    },
  };
  const fireAll = () => {
    for (const [id, entry] of [...pending]) {
      pending.delete(id);
      entry.callback();
    }
  };
  return { pending, timers, fireAll };
}

describe('referral directory search debounce (14.04)', () => {
  it('coalesces rapid typing into one commit of the latest term', () => {
    const { pending, timers, fireAll } = fakeTimers();
    const commits: string[] = [];
    const search = createReferralDirectorySearch((query) => commits.push(query), timers);

    for (const raw of ['a', 'ac', 'acm', 'acme']) search.update(raw);

    assert.equal(pending.size, 1);
    assert.equal([...pending.values()][0]?.delayMs, REFERRAL_DIRECTORY_DEBOUNCE_MS);
    assert.equal(REFERRAL_DIRECTORY_DEBOUNCE_MS, 300);
    assert.deepEqual(commits, []);

    fireAll();
    assert.deepEqual(commits, ['acme']);
  });

  it('never lets a superseded timer commit, even if clearing it failed', () => {
    const { timers, fireAll } = fakeTimers({ clearWorks: false });
    const commits: string[] = [];
    const search = createReferralDirectorySearch((query) => commits.push(query), timers);

    search.update('a');
    search.update('acme');
    // Both callbacks were already queued and run in scheduling order;
    // the stale 'a' commit must not land before (or after) 'acme'.
    fireAll();
    assert.deepEqual(commits, ['acme']);
  });

  it('cancel drops the pending commit and later typing still works', () => {
    const { pending, timers, fireAll } = fakeTimers();
    const commits: string[] = [];
    const search = createReferralDirectorySearch((query) => commits.push(query), timers);

    search.update('acme');
    search.cancel();
    assert.equal(pending.size, 0);
    fireAll();
    assert.deepEqual(commits, []);

    search.update('globex');
    fireAll();
    assert.deepEqual(commits, ['globex']);
  });

  it('does not spend a request on the term already showing', () => {
    const { pending, timers, fireAll } = fakeTimers();
    const commits: string[] = [];
    const search = createReferralDirectorySearch((query) => commits.push(query), timers);

    // Whitespace alone is the unfiltered directory already on screen.
    search.update('   ');
    assert.equal(pending.size, 0);

    search.update('acme');
    fireAll();
    assert.deepEqual(commits, ['acme']);

    // A trailing space, and typing away then back before the pause
    // ends, both land on the committed term: nothing to fetch.
    search.update('acme ');
    assert.equal(pending.size, 0);
    search.update('acmex');
    assert.equal(pending.size, 1);
    search.update('acme');
    assert.equal(pending.size, 0);
    fireAll();
    assert.deepEqual(commits, ['acme']);
  });

  it('forget lets the failed term commit again instead of suppressing it', () => {
    const { pending, timers, fireAll } = fakeTimers();
    const commits: string[] = [];
    const search = createReferralDirectorySearch((query) => commits.push(query), timers);

    search.update('acme');
    fireAll();
    assert.deepEqual(commits, ['acme']);

    // The fetch for 'acme' failed, so its results are not on screen:
    // retyping the same term (even with a trailing space) must commit
    // again so the caller can refetch, not be suppressed as showing.
    search.forget();
    search.update('acme ');
    assert.equal(pending.size, 1);
    fireAll();
    assert.deepEqual(commits, ['acme', 'acme']);

    // Once it commits again the suppression is back until the next
    // forget, so a second failure needs a second forget to recover.
    search.update('acme');
    assert.equal(pending.size, 0);
    search.forget();
    search.update('acme');
    assert.equal(pending.size, 1);
    fireAll();
    assert.deepEqual(commits, ['acme', 'acme', 'acme']);
  });

  it('forget also recovers the unfiltered directory and keeps pending commits', () => {
    const { pending, timers, fireAll } = fakeTimers();
    const commits: string[] = [];
    const search = createReferralDirectorySearch((query) => commits.push(query), timers);

    // The initial '' fetch failed: clearing/retyping to '' must commit.
    search.forget();
    search.update('   ');
    assert.equal(pending.size, 1);
    fireAll();
    assert.deepEqual(commits, ['']);

    // Forgetting while a newer term is already pending (the failure
    // landed after the user typed on) must not drop that commit.
    search.update('acme');
    fireAll();
    search.update('globex');
    search.forget();
    assert.equal(pending.size, 1);
    fireAll();
    assert.deepEqual(commits, ['', 'acme', 'globex']);
  });

  it('commits an emptied search back to the unfiltered directory', () => {
    const { timers, fireAll } = fakeTimers();
    const commits: string[] = [];
    const search = createReferralDirectorySearch((query) => commits.push(query), timers);

    search.update('acme');
    fireAll();
    search.update('');
    fireAll();
    assert.deepEqual(commits, ['acme', '']);
  });

  it('normalizes the term and encodes it into the directory path', () => {
    assert.equal(normalizeReferralDirectoryQuery('  acme  '), 'acme');
    assert.equal(referralDirectoryPath(''), '/referrals/directory');
    assert.equal(referralDirectoryPath('   '), '/referrals/directory');
    assert.equal(referralDirectoryPath(' acme '), '/referrals/directory?q=acme');
    assert.equal(referralDirectoryPath('a&b c#d'), '/referrals/directory?q=a%26b%20c%23d');
  });
});

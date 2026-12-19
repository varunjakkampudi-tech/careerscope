import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSavedSearchSchedule,
  savedSearchAlertDue,
  savedSearchMatches,
  savedSearchTerms,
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

test('terms are bounded, de-duplicated and matching requires every term', () => {
  assert.deepEqual(savedSearchTerms('React react TypeScript!'), ['react', 'typescript']);
  assert.deepEqual(savedSearchTerms('a b c'), []);
  assert.equal(savedSearchTerms('one two three four five six seven eight nine').length, 8);
  assert.equal(savedSearchMatches('react remote', 'Senior React Engineer, Remote'), true);
  assert.equal(savedSearchMatches('react remote', 'Senior React Engineer, Hyderabad'), false);
  assert.equal(savedSearchMatches('', 'anything'), false);
  assert.equal(savedSearchMatches('node.js', 'Node.js developer'), true);
});

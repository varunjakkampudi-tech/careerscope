import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateSourceSuspension,
  SOURCE_FAILURE_SUSPENSION_THRESHOLD,
  SOURCE_SUSPENSION_COOLDOWN_MS,
  type RecentSourceOutcome,
} from './source-health.js';

const now = new Date('2026-12-20T12:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const failed = (at: Date, errorCode = 'source_failed'): RecentSourceOutcome => ({
  status: 'failed',
  errorCode,
  createdAt: at,
});
const streak = (count: number, latestMinutesAgo = 10): RecentSourceOutcome[] =>
  Array.from({ length: count }, (_, index) => failed(minutesAgo(latestMinutesAgo + index * 10)));

test('a source below the failure threshold is not suspended', () => {
  const decision = evaluateSourceSuspension(streak(SOURCE_FAILURE_SUSPENSION_THRESHOLD - 1), now);
  assert.equal(decision.suspended, false);
  assert.equal(decision.consecutiveFailures, SOURCE_FAILURE_SUSPENSION_THRESHOLD - 1);
  assert.equal(decision.retryAt, null);
});

test('a full streak inside the cooldown suspends the source until retryAt', () => {
  const decision = evaluateSourceSuspension(streak(SOURCE_FAILURE_SUSPENSION_THRESHOLD), now);
  assert.equal(decision.suspended, true);
  assert.equal(decision.consecutiveFailures, SOURCE_FAILURE_SUSPENSION_THRESHOLD);
  assert.deepEqual(decision.latestFailureAt, minutesAgo(10));
  assert.deepEqual(
    decision.retryAt,
    new Date(minutesAgo(10).getTime() + SOURCE_SUSPENSION_COOLDOWN_MS),
  );
});

test('after the cooldown a probe run is allowed, and a fresh failure re-suspends', () => {
  const cooldownMinutes = SOURCE_SUSPENSION_COOLDOWN_MS / 60_000;
  const elapsed = evaluateSourceSuspension(
    streak(SOURCE_FAILURE_SUSPENSION_THRESHOLD, cooldownMinutes + 1),
    now,
  );
  assert.equal(elapsed.suspended, false);
  assert.ok(elapsed.retryAt !== null && elapsed.retryAt.getTime() <= now.getTime());

  // The probe failed just now: newest failure is fresh, so suspension resumes.
  const reprobed = evaluateSourceSuspension(
    [
      failed(minutesAgo(0), 'source_timeout'),
      ...streak(SOURCE_FAILURE_SUSPENSION_THRESHOLD, cooldownMinutes + 30),
    ],
    now,
  );
  assert.equal(reprobed.suspended, true);
  assert.equal(reprobed.consecutiveFailures, SOURCE_FAILURE_SUSPENSION_THRESHOLD + 1);
});

test('completed and empty outcomes break the streak', () => {
  for (const status of ['completed', 'empty']) {
    const decision = evaluateSourceSuspension(
      [
        failed(minutesAgo(5)),
        { status, errorCode: null, createdAt: minutesAgo(15) },
        ...streak(SOURCE_FAILURE_SUSPENSION_THRESHOLD, 25),
      ],
      now,
    );
    assert.equal(decision.suspended, false, status);
    assert.equal(decision.consecutiveFailures, 1, status);
  }
});

test('permission-pending and suspended outcomes neither extend nor break the streak', () => {
  const decision = evaluateSourceSuspension(
    [
      { status: 'failed', errorCode: 'source_suspended', createdAt: minutesAgo(1) },
      { status: 'failed', errorCode: 'source_permission_pending', createdAt: minutesAgo(2) },
      ...streak(SOURCE_FAILURE_SUSPENSION_THRESHOLD),
    ],
    now,
  );
  assert.equal(decision.suspended, true);
  assert.equal(decision.consecutiveFailures, SOURCE_FAILURE_SUSPENSION_THRESHOLD);
  // Cooldown runs from the newest real failure, not from a suspended record,
  // so recording suspended outcomes cannot postpone recovery forever.
  assert.deepEqual(decision.latestFailureAt, minutesAgo(10));
});

test('every real failure code counts and an unreadable timestamp stays suspended', () => {
  const codes = ['source_failed', 'source_timeout', 'invalid_response'];
  const mixed = Array.from({ length: SOURCE_FAILURE_SUSPENSION_THRESHOLD }, (_, index) =>
    failed(minutesAgo(10 + index * 10), codes[index % codes.length]),
  );
  assert.equal(evaluateSourceSuspension(mixed, now).suspended, true);

  const unreadable = evaluateSourceSuspension(
    [
      { status: 'failed', errorCode: 'source_failed', createdAt: 'not-a-date' },
      ...streak(SOURCE_FAILURE_SUSPENSION_THRESHOLD - 1, 20),
    ],
    now,
  );
  assert.equal(unreadable.suspended, true);
  assert.equal(unreadable.latestFailureAt, null);
  assert.equal(unreadable.retryAt, null);
});

test('no history means no suspension', () => {
  assert.deepEqual(evaluateSourceSuspension([], now), {
    suspended: false,
    consecutiveFailures: 0,
    latestFailureAt: null,
    retryAt: null,
  });
});

test('an unreadable clock does not prove the cooldown elapsed', () => {
  const decision = evaluateSourceSuspension(
    streak(SOURCE_FAILURE_SUSPENSION_THRESHOLD),
    new Date('not-a-date'),
  );
  assert.equal(decision.suspended, true);
});

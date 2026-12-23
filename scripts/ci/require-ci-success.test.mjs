import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, parseGateTiming, PASS, REFUSE, WAIT } from './require-ci-success.mjs';

const run = (overrides = {}) => ({
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  created_at: '2026-12-23T00:00:00Z',
  run_number: 10,
  run_attempt: 1,
  id: 100,
  ...overrides,
});
const payload = (runs) => ({ total_count: runs.length, workflow_runs: runs });

test('decide passes only a completed successful full-trigger run', () => {
  assert.equal(decide(payload([run()])).verdict, PASS);
  assert.equal(decide(payload([run({ conclusion: 'failure' })])).verdict, REFUSE);
  assert.equal(decide(payload([run({ status: 'in_progress', conclusion: null })])).verdict, WAIT);
  assert.equal(decide(payload([])).verdict, WAIT);
  assert.equal(decide(payload([run({ event: 'workflow_dispatch' })])).verdict, WAIT);
  // Latest full run wins over an older success.
  assert.equal(
    decide(
      payload([
        run(),
        run({ conclusion: 'failure', created_at: '2026-12-23T01:00:00Z', run_number: 11, id: 101 }),
      ]),
    ).verdict,
    REFUSE,
  );
});

test('decide refuses unreadable payloads instead of passing', () => {
  for (const bad of [null, [], {}, { total_count: 1, workflow_runs: [] }, payload([null])])
    assert.equal(decide(bad).verdict, REFUSE);
});

test('parseGateTiming refuses NaN, non-positive and absurd timing', () => {
  assert.deepEqual(parseGateTiming({}), { deadlineSeconds: 1800, intervalSeconds: 20 });
  for (const env of [
    { CI_GATE_DEADLINE_SECONDS: 'soon' },
    { CI_GATE_DEADLINE_SECONDS: '0' },
    { CI_GATE_DEADLINE_SECONDS: '-5' },
    { CI_GATE_DEADLINE_SECONDS: '999999' },
    { CI_GATE_INTERVAL_SECONDS: 'often' },
    { CI_GATE_INTERVAL_SECONDS: '0' },
    { CI_GATE_DEADLINE_SECONDS: '60', CI_GATE_INTERVAL_SECONDS: '61' },
  ])
    assert.throws(() => parseGateTiming(env), /CI_GATE_/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLocalization, hardCodedCount } from './check-localization-coverage.mjs';

test('hard-coded user-facing strings are counted, catalogue calls are not', () => {
  assert.equal(hardCodedCount('<p>Hello there</p>'), 1);
  assert.equal(hardCodedCount('<button aria-label="Close dialog" />'), 1);
  assert.equal(hardCodedCount('<input placeholder="Search jobs" />'), 1);
  assert.equal(hardCodedCount("<p>{t('jobs')}</p>"), 0);
  assert.equal(hardCodedCount('const run = (): Promise<void> => undefined;'), 0);
});

test('localization coverage holds at the recorded baseline', () => {
  const { problems, total, baselineTotal } = checkLocalization();
  assert.deepEqual(problems, []);
  assert.equal(total, baselineTotal);
  // Batch 82 cleared the last recorded debt (job search, resume field
  // corrections, matching, dashboard shell, brand logo): the baseline is
  // zero and any new hard-coded string must fail, not re-open the debt.
  assert.equal(total, 0, 'hard-coded-string debt stays at zero');
});

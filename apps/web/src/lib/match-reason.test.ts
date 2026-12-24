import assert from 'node:assert/strict';
import test from 'node:test';
import { localizedMatchReason } from './match-reason.js';

test('renders a coded reason in each interface language', () => {
  const dimension = {
    reasonCode: 'locationDailyCommute',
    reasonParams: { place: 'Warangal', km: 42, from: 'Hyderabad' },
  };
  assert.equal(
    localizedMatchReason('en', dimension),
    'Warangal is about 42 km from Hyderabad — a daily commute',
  );
  assert.match(localizedMatchReason('te', dimension) ?? '', /Warangal.*42/);
  assert.match(localizedMatchReason('hi', dimension) ?? '', /Warangal.*42/);
  assert.notEqual(localizedMatchReason('te', dimension), localizedMatchReason('en', dimension));
});

test('appends compensation suffixes from localised templates', () => {
  const dimension = {
    reasonCode: 'compensationTopsOut',
    reasonParams: { percent: 80, includesTotal: 1, benefits: 'health insurance' },
  };
  assert.equal(
    localizedMatchReason('en', dimension),
    'Tops out around 80% of your expectation including stated bonus/equity components; ' +
      'benefits stated: health insurance (not valued)',
  );
  const telugu = localizedMatchReason('te', dimension) ?? '';
  assert.match(telugu, /80%/);
  assert.doesNotMatch(telugu, /benefits stated|including stated/);
});

test('unknown or missing codes fall back to the audit text', () => {
  assert.equal(localizedMatchReason('en', {}), null);
  assert.equal(localizedMatchReason('te', { reasonCode: 'fromANewerEngine' }), null);
});

test('a missing substitution value keeps its slot instead of inventing one', () => {
  assert.equal(
    localizedMatchReason('en', { reasonCode: 'recencyDaysAgo', reasonParams: {} }),
    'Posted {days} days ago',
  );
});

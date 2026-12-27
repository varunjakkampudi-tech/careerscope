import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationLeadHref } from './notification-link.js';

test('application reminders deep-link by status (9.10)', () => {
  assert.equal(notificationLeadHref('a b', 'saved'), '/saved?lead=a%20b');
  assert.equal(notificationLeadHref('x', 'archived'), '/saved?lead=x');
  for (const status of ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'])
    assert.equal(notificationLeadHref('x', status), '/applications?lead=x', status);
  assert.equal(notificationLeadHref('x', undefined), '/saved?lead=x');
  assert.equal(notificationLeadHref('x', 'something_new'), '/saved?lead=x');
});

test('interview reminders without a status open in Applications (9.10)', () => {
  // Interview payloads carry no lead status; the application workflow is
  // where the round is managed, not the Saved shortlist.
  assert.equal(notificationLeadHref('x', undefined, 'interview'), '/applications?lead=x');
  // An explicit status still wins over the kind.
  assert.equal(notificationLeadHref('x', 'saved', 'interview'), '/saved?lead=x');
  assert.equal(notificationLeadHref('x', 'interviewing', 'interview'), '/applications?lead=x');
  // Other kinds keep the Saved fallback.
  assert.equal(notificationLeadHref('x', undefined, 'application'), '/saved?lead=x');
});

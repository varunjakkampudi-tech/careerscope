import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationLeadHref } from './notification-link.js';

test('application reminders deep-link by status (9.10)', () => {
  assert.equal(notificationLeadHref('a b', 'saved'), '/saved?lead=a%20b');
  assert.equal(notificationLeadHref('x', 'applied'), '/applications?lead=x');
  assert.equal(notificationLeadHref('x', 'interviewing'), '/applications?lead=x');
  assert.equal(notificationLeadHref('x', undefined), '/saved?lead=x');
});

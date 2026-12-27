import assert from 'node:assert/strict';
import test from 'node:test';
import { trapFocusIndex } from './focus-trap.js';

test('Tab cycles within the dialog and pulls escaped focus back', () => {
  // Forward from the last element wraps to the first; backward from the
  // first wraps to the last.
  assert.equal(trapFocusIndex(3, 2, false), 0);
  assert.equal(trapFocusIndex(3, 0, true), 2);
  // Movement inside the dialog is left to the browser.
  assert.equal(trapFocusIndex(3, 0, false), null);
  assert.equal(trapFocusIndex(3, 1, false), null);
  assert.equal(trapFocusIndex(3, 1, true), null);
  assert.equal(trapFocusIndex(3, 2, true), null);
  // Focus outside the dialog (or on its non-focusable shell) is pulled
  // to the first element in either direction.
  assert.equal(trapFocusIndex(3, -1, false), 0);
  assert.equal(trapFocusIndex(3, -1, true), 0);
  // A single focusable element keeps focus.
  assert.equal(trapFocusIndex(1, 0, false), 0);
  assert.equal(trapFocusIndex(1, 0, true), 0);
  // Nothing focusable: the keystroke is swallowed, focus stays put.
  assert.equal(trapFocusIndex(0, -1, false), -1);
  assert.equal(trapFocusIndex(0, -1, true), -1);
});

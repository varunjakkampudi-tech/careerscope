import assert from 'node:assert/strict';
import test from 'node:test';
import { previewPageScrollTop } from './resume-text-preview.js';

test('preview paging moves by most of a page and clamps at both ends', () => {
  assert.equal(previewPageScrollTop('PageDown', 0, 200, 1000), 180);
  assert.equal(previewPageScrollTop('PageDown', 700, 200, 1000), 800);
  assert.equal(previewPageScrollTop('PageUp', 100, 200, 1000), 0);
  assert.equal(previewPageScrollTop('PageUp', 500, 200, 1000), 320);
});

test('preview paging ignores other keys and non-scrollable text', () => {
  assert.equal(previewPageScrollTop('ArrowDown', 0, 200, 1000), null);
  assert.equal(previewPageScrollTop('PageDown', 0, 200, 200), null);
  assert.equal(previewPageScrollTop('PageDown', 0, 200, 150), null);
});

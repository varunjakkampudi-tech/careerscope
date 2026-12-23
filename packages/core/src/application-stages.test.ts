import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeCustomStageName } from './application-stages.js';

describe('custom application stages (9.05)', () => {
  it('normalises bounded owner stage names', () => {
    assert.equal(normalizeCustomStageName('  Final   round '), 'Final round');
    assert.equal(normalizeCustomStageName('Referral pending'), 'Referral pending');
  });

  it('refuses empty, overlong and built-in status names', () => {
    assert.equal(normalizeCustomStageName('   '), null);
    assert.equal(normalizeCustomStageName('x'.repeat(41)), null);
    for (const reserved of ['saved', 'Applied', 'INTERVIEWING', 'offer', 'archived'])
      assert.equal(normalizeCustomStageName(reserved), null);
  });
});

describe('custom application stage name bounds', () => {
  it('counts characters, not UTF-16 units, and refuses control characters', () => {
    assert.equal(normalizeCustomStageName('🙂'.repeat(21)), '🙂'.repeat(21));
    assert.equal(normalizeCustomStageName('🙂'.repeat(41)), null);
    assert.equal(normalizeCustomStageName('Final\u0000round'), null);
  });

  it('refuses invisible format characters that shadow a built-in or duplicate name', () => {
    // A zero-width space makes "Saved" look exactly like the built-in
    // status while comparing unequal to it, and a bidi override can
    // visually reorder a stage name into a different one.
    assert.equal(normalizeCustomStageName('Saved\u200b'), null);
    assert.equal(normalizeCustomStageName('Phone\u200bscreen'), null);
    assert.equal(normalizeCustomStageName('Phone\u202escreen'), null);
    assert.equal(normalizeCustomStageName('Final\u00adround'), null);
  });
});

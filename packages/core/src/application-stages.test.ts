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

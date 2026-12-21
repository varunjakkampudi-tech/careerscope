import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canSubmitCandidateClaim,
  canWithdrawCandidateClaim,
  candidateClaimDecisionTransition,
  candidateClaimStatementMaxLength,
  normalizeCandidateClaimStatement,
} from './candidate-verification.js';

test('candidate attestation can be submitted only from none, rejected or withdrawn', () => {
  assert.equal(canSubmitCandidateClaim('none'), true);
  assert.equal(canSubmitCandidateClaim('rejected'), true);
  assert.equal(canSubmitCandidateClaim('withdrawn'), true);
  assert.equal(canSubmitCandidateClaim('pending'), false);
  assert.equal(canSubmitCandidateClaim('verified_claim'), false);
  // A suspension cannot be cleared by re-attesting.
  assert.equal(canSubmitCandidateClaim('suspended'), false);
});

test('candidate can withdraw only a pending or reviewed claim', () => {
  assert.equal(canWithdrawCandidateClaim('pending'), true);
  assert.equal(canWithdrawCandidateClaim('verified_claim'), true);
  assert.equal(canWithdrawCandidateClaim('none'), false);
  assert.equal(canWithdrawCandidateClaim('rejected'), false);
  assert.equal(canWithdrawCandidateClaim('suspended'), false);
  assert.equal(canWithdrawCandidateClaim('withdrawn'), false);
});

test('admin decisions: pending to verified_claim/rejected, verified_claim to suspended only', () => {
  assert.equal(candidateClaimDecisionTransition('pending', 'verified_claim'), true);
  assert.equal(candidateClaimDecisionTransition('pending', 'rejected'), true);
  assert.equal(candidateClaimDecisionTransition('pending', 'suspended'), false);
  assert.equal(candidateClaimDecisionTransition('verified_claim', 'suspended'), true);
  assert.equal(candidateClaimDecisionTransition('verified_claim', 'verified_claim'), false);
  assert.equal(candidateClaimDecisionTransition('verified_claim', 'rejected'), false);
  for (const status of ['rejected', 'suspended', 'withdrawn'] as const)
    for (const decision of ['verified_claim', 'rejected', 'suspended'] as const)
      assert.equal(candidateClaimDecisionTransition(status, decision), false);
});

test('attestation statement is trimmed and bounded, never silently truncated', () => {
  assert.equal(normalizeCandidateClaimStatement(undefined), '');
  assert.equal(normalizeCandidateClaimStatement('  My own profile.  '), 'My own profile.');
  assert.equal(
    normalizeCandidateClaimStatement('a'.repeat(candidateClaimStatementMaxLength))?.length,
    candidateClaimStatementMaxLength,
  );
  assert.equal(
    normalizeCandidateClaimStatement('a'.repeat(candidateClaimStatementMaxLength + 1)),
    null,
  );
});

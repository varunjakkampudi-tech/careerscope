import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canDecideCandidateClaim,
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

test('admin decisions: review, suspend, and administrator-only reinstatement to pending', () => {
  assert.equal(candidateClaimDecisionTransition('pending', 'verified_claim'), true);
  assert.equal(candidateClaimDecisionTransition('pending', 'rejected'), true);
  assert.equal(candidateClaimDecisionTransition('pending', 'suspended'), false);
  assert.equal(candidateClaimDecisionTransition('verified_claim', 'suspended'), true);
  assert.equal(candidateClaimDecisionTransition('verified_claim', 'verified_claim'), false);
  assert.equal(candidateClaimDecisionTransition('verified_claim', 'rejected'), false);
  assert.equal(candidateClaimDecisionTransition('suspended', 'pending'), true);
  assert.equal(candidateClaimDecisionTransition('pending', 'pending'), false);
  assert.equal(candidateClaimDecisionTransition('verified_claim', 'pending'), false);
  for (const status of ['rejected', 'withdrawn'] as const)
    for (const decision of ['verified_claim', 'rejected', 'suspended', 'pending'] as const)
      assert.equal(candidateClaimDecisionTransition(status, decision), false);
  for (const decision of ['verified_claim', 'rejected', 'suspended'] as const)
    assert.equal(candidateClaimDecisionTransition('suspended', decision), false);
});

test('separation of duties: an administrator can never decide their own claim', () => {
  assert.equal(canDecideCandidateClaim({ actorId: 'user-1', ownerId: 'user-1' }), false);
  assert.equal(canDecideCandidateClaim({ actorId: 'user-2', ownerId: 'user-1' }), true);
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

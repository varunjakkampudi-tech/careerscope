import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RECOVERY_RESEND_COOLDOWN_SECONDS,
  recoveryResendAt,
  recoveryResendSecondsRemaining,
} from './recovery-resend.js';

test('recovery resend waits out the same 60-second cooldown the API applies (2.12)', () => {
  assert.equal(RECOVERY_RESEND_COOLDOWN_SECONDS, 60);
  const requestedAt = 1_700_000_000_000;
  const resendAt = recoveryResendAt(requestedAt);
  assert.equal(resendAt - requestedAt, 60_000);
  assert.equal(recoveryResendSecondsRemaining(resendAt, requestedAt), 60);
  assert.equal(recoveryResendSecondsRemaining(resendAt, requestedAt + 59_500), 1);
  assert.equal(recoveryResendSecondsRemaining(resendAt, requestedAt + 60_000), 0);
  // Past the window the countdown stays at zero, never negative.
  assert.equal(recoveryResendSecondsRemaining(resendAt, requestedAt + 600_000), 0);
});

test('recovery resend countdown is fail-open on unusable clock values', () => {
  assert.equal(recoveryResendSecondsRemaining(Number.NaN, 1_700_000_000_000), 0);
  assert.equal(recoveryResendSecondsRemaining(1_700_000_060_000, Number.NaN), 0);
  assert.equal(recoveryResendSecondsRemaining(Number.POSITIVE_INFINITY, 0), 0);
});

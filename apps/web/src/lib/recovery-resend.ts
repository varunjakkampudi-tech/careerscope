/**
 * In-place recovery-code resend timing (owner item 2.12).
 *
 * The recovery request route replaces the active challenge with a
 * 60-second cooldown, so a resend inside that window cannot produce a
 * new code. The recovery form therefore counts down the same window
 * before offering resend, instead of letting the candidate request a
 * code that silently never arrives. The response stays generic either
 * way: the countdown reveals nothing about whether an account or a
 * recovery address exists.
 */
export const RECOVERY_RESEND_COOLDOWN_SECONDS = 60;

/** Whole seconds left before resend is offered; never negative. */
export function recoveryResendSecondsRemaining(resendAt: number, now: number): number {
  if (!Number.isFinite(resendAt) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((resendAt - now) / 1000));
}

/** The moment resend becomes available after a request at `requestedAt`. */
export function recoveryResendAt(requestedAt: number): number {
  return requestedAt + RECOVERY_RESEND_COOLDOWN_SECONDS * 1000;
}

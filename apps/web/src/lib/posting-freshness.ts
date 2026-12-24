/** Expired-posting signal (18.13): last-observed age, never inferred closure. */

/**
 * A posting not observed in the owner's searches for over 45 days may have
 * closed — stale-listing signals are not closure, so the UI says "may have
 * closed" and points at the original posting instead of hiding the result
 * or claiming it expired. Provider-declared expiry is filtered in
 * discovery; this covers postings already in front of the candidate.
 */
export const POSSIBLY_CLOSED_AFTER_DAYS = 45;

export function postingPossiblyClosed(
  lastSeenAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!lastSeenAt) return false;
  const seen = Date.parse(lastSeenAt);
  if (!Number.isFinite(seen)) return false;
  return now - seen > POSSIBLY_CLOSED_AFTER_DAYS * 86_400_000;
}

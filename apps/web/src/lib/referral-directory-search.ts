/**
 * Consenting-referrer directory search timing (14.04).
 *
 * The directory endpoint is rate-limited per account, so typing must not
 * spend one request per keystroke: the raw input only reaches the query
 * after a short pause, the same 300 ms the saved-leads search uses. Only
 * the latest typed value may commit — a superseded timer callback that
 * still runs (already queued when it was cleared) is ignored by
 * generation, so a stale term can never overwrite a newer one, and
 * cancelling on unmount prevents a commit (and therefore a request)
 * after the screen is gone. The component keys its query by the
 * committed term and builds the path from that same term, so displayed
 * results always belong to the term they were fetched for. When a
 * fetch fails, the component forgets the committed term: the results
 * for it are not on screen, so retyping that same term must commit
 * (and therefore refetch) again instead of being suppressed as
 * already showing.
 */

export const REFERRAL_DIRECTORY_DEBOUNCE_MS = 300;

/** The term as the directory endpoint sees it: surrounding space is not a search. */
export function normalizeReferralDirectoryQuery(rawQuery: string): string {
  return rawQuery.trim();
}

/** Directory path for a committed term; an empty term lists the whole directory. */
export function referralDirectoryPath(committedQuery: string): string {
  const query = normalizeReferralDirectoryQuery(committedQuery);
  return query ? `/referrals/directory?q=${encodeURIComponent(query)}` : '/referrals/directory';
}

export interface ReferralDirectorySearchTimers {
  setTimer: (callback: () => void, delayMs: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

export interface ReferralDirectorySearch {
  /** Record a keystroke's raw value; commits after a pause, latest value only. */
  update: (rawQuery: string) => void;
  /** Drop any pending commit, e.g. on unmount. Later updates still work. */
  cancel: () => void;
  /**
   * Forget which term is showing, e.g. after its fetch failed, so
   * retyping that same term commits again instead of being suppressed.
   * A pending commit for a newer term is left alone.
   */
  forget: () => void;
}

const defaultTimers: ReferralDirectorySearchTimers = {
  setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createReferralDirectorySearch(
  onCommit: (committedQuery: string) => void,
  timers: ReferralDirectorySearchTimers = defaultTimers,
): ReferralDirectorySearch {
  // The term the directory is already showing; the screen starts on the
  // unfiltered directory, so '' is committed before any typing. Null
  // after forget(): no term is known to be showing, so the next update
  // commits whatever it lands on, even the term that just failed.
  let committed: string | null = '';
  let generation = 0;
  let timer: unknown;
  let scheduled = false;

  const clearPending = () => {
    generation += 1;
    if (scheduled) {
      timers.clearTimer(timer);
      scheduled = false;
    }
  };

  return {
    update(rawQuery) {
      const query = normalizeReferralDirectoryQuery(rawQuery);
      clearPending();
      // Typing that lands back on the committed term (a trailing space,
      // or deleting back to it) needs no request: those results are
      // already on screen.
      if (query === committed) return;
      const scheduledGeneration = generation;
      scheduled = true;
      timer = timers.setTimer(() => {
        if (scheduledGeneration !== generation) return;
        scheduled = false;
        committed = query;
        onCommit(query);
      }, REFERRAL_DIRECTORY_DEBOUNCE_MS);
    },
    cancel() {
      clearPending();
    },
    forget() {
      committed = null;
    },
  };
}

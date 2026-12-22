/** Pure decisions for dashboard and saved-leads display state, kept out of components so tests need no DOM. */

// `data` matters: a background refetch that fails keeps the last good data, and
// that data should stay on screen rather than being replaced by an error.
type StatQuery = { isPending: boolean; isError: boolean; data?: unknown };

const STAT_ERROR_HINT = 'Could not load';

// A failed stat shows the same "—" as an empty one, so it also carries a
// visible hint; a bare "?" told the reader nothing.
export function statDisplay(
  query: StatQuery,
  label: string | null,
): { value: string; hint: string | null } {
  if (query.isError && query.data === undefined) return { value: '—', hint: STAT_ERROR_HINT };
  if (query.isPending && query.data === undefined) return { value: '—', hint: null };
  return { value: label ?? '—', hint: null };
}

type PanelQuery = { isSuccess: boolean; isError: boolean; data?: unknown };

const hasUsableData = (query: PanelQuery) => query.isSuccess || query.data !== undefined;

// One failed query with nothing to show is enough to make a panel unusable, and
// it must win over "still loading" so the panel never waits forever.
export function panelState(queries: readonly PanelQuery[]): 'error' | 'loading' | 'ready' {
  if (queries.some((query) => query.isError && query.data === undefined)) return 'error';
  if (queries.every(hasUsableData)) return 'ready';
  return 'loading';
}

// A practice review or answer draft belongs to the exact input that was
// submitted. Changing the exercise, saved job or answer afterwards makes the
// old result stale, and presenting it as the result for the current input
// would mislead — the same rule the resume builder already applies to a
// tailored variant (`forDocument`). Callers key the submission with
// `practiceInputKey` and render the result only while it is still current;
// the error for a failed submission stays visible either way, because the
// input that failed is still on screen to retry.
export function practiceInputKey(parts: readonly string[]): string {
  return JSON.stringify(parts);
}

export function submittedResultIsCurrent(
  submittedKey: string | null | undefined,
  currentKey: string,
): boolean {
  return submittedKey !== null && submittedKey !== undefined && submittedKey === currentKey;
}

// The icon-only save button has no room for the labelled variant's error
// block, but its failures must not be silent either: a failed saved-state
// check reads as "not saved", and a failed save/undo reads as a click that
// did nothing. This decides which single error the compact control shows
// (and retries). A known lead makes the state-check error moot, and a save
// error outranks an older undo error because it is the latest action.
export function saveJobIconError(state: {
  existingError: boolean;
  hasLead: boolean;
  saveError: boolean;
  undoError: boolean;
}): 'state' | 'save' | 'undo' | null {
  if (state.saveError) return 'save';
  if (state.undoError) return 'undo';
  if (state.existingError && !state.hasLead) return 'state';
  return null;
}

// The selected lead is local state seeded from the `?lead=` param. When the
// param itself changes (a link followed while already on the screen) the
// selection has to follow it; an unchanged param must never overwrite a
// selection the user made in the list.
export function shouldSyncSelection(
  previousInitialId: string | null,
  initialId: string | null,
  selected: string | null,
): boolean {
  return previousInitialId !== initialId && selected !== initialId;
}

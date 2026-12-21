/**
 * Per-source search progress (8.06): merges the run's requested sources
 * with the progress detail carried on run events (SSE `progress` payloads
 * and the run detail timeline) and the stored per-source outcomes. A
 * requested source with no event and no outcome is `waiting` — its real
 * state is unknown and is never presented as started or finished.
 */

import type { SearchSourceOutcome, SearchSourceProgress } from './api-schemas';

export type SourceProgressState = 'waiting' | 'started' | 'completed' | 'empty' | 'failed';

export interface SourceProgressRow {
  source: SearchSourceProgress['source'];
  state: SourceProgressState;
  /** Accepted count once the source finished; null while unknown. */
  accepted: number | null;
  limited: boolean;
}

const terminalStates: ReadonlySet<SourceProgressState> = new Set(['completed', 'empty', 'failed']);

/**
 * One row per requested source, in request order. Later events win over
 * earlier ones for the same source, a terminal state is never downgraded
 * by a replayed `started`, and a stored outcome (the settled truth) wins
 * over event detail. Progress for a source that was not requested is
 * ignored rather than shown.
 */
export function sourceProgressRows(
  requested: readonly SearchSourceProgress['source'][],
  events: readonly { sourceProgress?: SearchSourceProgress | null }[],
  outcomes: readonly SearchSourceOutcome[] | null | undefined,
): SourceProgressRow[] {
  const rows = new Map<SearchSourceProgress['source'], SourceProgressRow>(
    requested.map((source) => [
      source,
      { source, state: 'waiting', accepted: null, limited: false },
    ]),
  );
  for (const event of events) {
    const progress = event.sourceProgress;
    if (!progress) continue;
    const row = rows.get(progress.source);
    if (!row) continue;
    if (terminalStates.has(row.state) && progress.state === 'started') continue;
    row.state = progress.state;
    if (progress.accepted !== undefined) row.accepted = progress.accepted;
    if (progress.limited !== undefined) row.limited = progress.limited;
  }
  for (const outcome of outcomes ?? []) {
    const row = rows.get(outcome.source);
    if (!row) continue;
    row.state = outcome.status;
    row.accepted = outcome.accepted;
    row.limited = outcome.limited;
  }
  return [...rows.values()];
}

/**
 * Parses one SSE `progress` payload into its source progress detail.
 * Anything malformed reads as null (unknown); the caller still refreshes
 * the run detail, so a bad payload never blocks progress display.
 */
export function parseProgressEventData(data: string): SearchSourceProgress | null {
  try {
    const parsed: unknown = JSON.parse(data);
    if (!parsed || typeof parsed !== 'object') return null;
    const progress = (parsed as { sourceProgress?: unknown }).sourceProgress;
    if (!progress || typeof progress !== 'object') return null;
    const { source, state, accepted, limited, errorCode } = progress as Record<string, unknown>;
    if (typeof source !== 'string' || typeof state !== 'string') return null;
    if (!['started', 'completed', 'empty', 'failed'].includes(state)) return null;
    return {
      source: source as SearchSourceProgress['source'],
      state: state as SearchSourceProgress['state'],
      ...(typeof accepted === 'number' ? { accepted } : {}),
      ...(typeof limited === 'boolean' ? { limited } : {}),
      ...(errorCode === null || typeof errorCode === 'string'
        ? { errorCode: errorCode as SearchSourceProgress['errorCode'] }
        : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Parses one SSE `snapshot` payload sent when a reconnect cursor predates
 * the retained event window (8.08). Malformed payloads read as null; the
 * caller still resynchronises from the run detail either way.
 */
export interface SearchSnapshotEvent {
  reason: 'cursor-expired';
  status: string;
  retainedFrom: string | null;
  latestCursor: string | null;
}

export function parseSnapshotEventData(data: string): SearchSnapshotEvent | null {
  try {
    const parsed: unknown = JSON.parse(data);
    if (!parsed || typeof parsed !== 'object') return null;
    const { reason, status, retainedFrom, latestCursor } = parsed as Record<string, unknown>;
    if (reason !== 'cursor-expired' || typeof status !== 'string') return null;
    const cursorOrNull = (value: unknown): string | null | undefined =>
      value === null ? null : typeof value === 'string' && /^\d+$/.test(value) ? value : undefined;
    const retained = cursorOrNull(retainedFrom);
    const latest = cursorOrNull(latestCursor);
    if (retained === undefined || latest === undefined) return null;
    return { reason, status, retainedFrom: retained, latestCursor: latest };
  } catch {
    return null;
  }
}

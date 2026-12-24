/** Query-cache helpers for authentication and owner-scoped mutations; use keys built in `session.ts`. */

import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';
import { ownerKey } from './session';

/**
 * Clear private query state on every authentication boundary transition.
 * User-scoped query keys provide a second isolation boundary, but must never
 * be treated as a reason to retain another session's private cache.
 */
export function clearAuthQueryCache(cache: QueryClient): void {
  cache.clear();
}

/** Resume mutations reconcile only the authenticated candidate's exact cache entries. */
export async function refreshResumeCache(
  cache: QueryClient,
  owner: string | undefined,
  detail?: { id: string; remove?: boolean },
): Promise<void> {
  if (!owner) return;
  const list = cache.invalidateQueries({ queryKey: ownerKey(owner, 'resumes'), exact: true });
  if (!detail) return list;

  const key = { queryKey: ownerKey(owner, 'resume', detail.id), exact: true };
  if (detail.remove) {
    cache.removeQueries(key);
    return list;
  }
  await Promise.all([list, cache.invalidateQueries(key)]);
}

/** Refresh search records after mutations and ordinary stream notifications. */
export async function refreshSearchCache(
  cache: QueryClient,
  owner: string | undefined,
  runId?: string,
): Promise<void> {
  if (!owner) return;
  const list = cache.invalidateQueries({ queryKey: ownerKey(owner, 'searches'), exact: true });
  if (runId === undefined) return list;
  await Promise.all([
    list,
    cache.invalidateQueries({ queryKey: ownerKey(owner, 'searches', runId), exact: true }),
  ]);
}

/** Resynchronize the affected search after its replay cursor expires. */
export async function resyncSearchRun(
  cache: QueryClient,
  owner: string | undefined,
  runId: string,
): Promise<void> {
  if (!owner) return;
  await Promise.all([
    cache.invalidateQueries({ queryKey: ownerKey(owner, 'searches'), exact: true }),
    cache.resetQueries({ queryKey: ownerKey(owner, 'searches', runId), exact: true }),
  ]);
}

/** Automatic watching is only for a confirmed, still-accessible active run. */
export function canWatchSearchRun(status: string | undefined, error: unknown): boolean {
  if (status !== 'queued' && status !== 'running') return false;
  return !(error instanceof ApiError && [400, 401, 403, 404, 410, 422].includes(error.status));
}

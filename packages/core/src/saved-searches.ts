/**
 * Saved searches and their alert schedule (Stage 12). Pure domain logic only:
 * persistence is `saved_searches` in `schema.ts`, the HTTP routes are in
 * `apps/api/src/app.ts`, and alert generation is
 * `generateSavedSearchAlerts` in `notifications.ts`, which matches a saved
 * search against the candidate's own recent search results and enqueues
 * job-match alerts on the unified notification spine. A saved search never
 * runs a provider search by itself and never applies to anything.
 */

/** How often a saved search may alert. `off` keeps the search but silences alerts. */
export const savedSearchSchedules = ['daily', 'weekly', 'off'] as const;
export type SavedSearchSchedule = (typeof savedSearchSchedules)[number];

/** Whether `value` is a known schedule. Unknown values fail closed (no alerts). */
export function isSavedSearchSchedule(value: unknown): value is SavedSearchSchedule {
  return typeof value === 'string' && (savedSearchSchedules as readonly string[]).includes(value);
}

const scheduleMs: Record<Exclude<SavedSearchSchedule, 'off'>, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

/**
 * Whether a saved search is due an alert pass at `now`. The clock starts at
 * creation, so a brand-new search does not alert on results the candidate has
 * just seen; after that, one pass per schedule interval at most.
 */
export function savedSearchAlertDue(
  search: {
    schedule: string;
    alertEnabled: boolean;
    createdAt: Date;
    lastAlertedAt: Date | null;
  },
  now: Date,
): boolean {
  if (!search.alertEnabled || !isSavedSearchSchedule(search.schedule)) return false;
  if (search.schedule === 'off') return false;
  const since = search.lastAlertedAt ?? search.createdAt;
  return now.getTime() - since.getTime() >= scheduleMs[search.schedule];
}

/**
 * Query terms for matching: lower-cased alphanumeric words of at least two
 * characters, de-duplicated and capped so a pasted paragraph cannot turn into
 * an unbounded match. Matching requires every term, so adding words narrows.
 */
export function savedSearchTerms(query: string): string[] {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .map((term) => term.replace(/^\.+|\.+$/g, ''))
    .filter((term) => term.length >= 2);
  return [...new Set(terms)].slice(0, 8);
}

/** Whether a posting's searchable text contains every saved-search term. */
export function savedSearchMatches(query: string, searchableText: string): boolean {
  const terms = savedSearchTerms(query);
  if (terms.length === 0) return false;
  const haystack = searchableText.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

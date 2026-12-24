/**
 * Saved searches and their alert schedule (Stage 12). Pure domain logic only:
 * persistence is `saved_searches` in `schema.ts`, the HTTP routes are in
 * `apps/api/src/app.ts`, and alert generation is
 * `generateSavedSearchAlerts` in `notifications.ts`, which matches a saved
 * search against the candidate's own recent search results and enqueues
 * job-match alerts on the unified notification spine. A saved search never
 * runs a provider search by itself and never applies to anything.
 *
 * Nothing in the alert path truncates silently: every query term must match,
 * the generator pages through every enabled search and every candidate
 * posting, and when the per-pass alert cap leaves matches behind the scan
 * reports them as deferred so the caller keeps the search due for the next
 * pass instead of advancing its schedule clock past unalerted matches.
 */

import { createHash } from 'node:crypto';
import { z } from 'zod';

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
 * just seen; after that, one pass per schedule interval at most. A pass that
 * deferred matches past the per-pass cap does not advance the clock, so the
 * search stays due and the next pass continues where the cap stopped.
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
 * characters, de-duplicated. Every term is kept: dropping terms past a cap
 * would silently broaden the search and alert on postings the candidate
 * narrowed away. The stored query is bounded to 200 characters by the API
 * schema and the database check, so the term count stays small.
 * Matching requires every term, so adding words narrows.
 */
function foldSearchText(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function savedSearchTerms(query: string): string[] {
  // A standalone uppercase C or R is a language, not a filler word:
  // dropping it broadened "C developer" to every developer posting.
  // Lowercase single letters stay dropped ("a react developer").
  const languages = [...query.matchAll(/(?<![\p{L}\p{N}])([CR])(?![\p{L}\p{N}+#])/gu)].map(
    (match) => match[1]!.toLowerCase(),
  );
  const folded = foldSearchText(query);
  // A single-letter compound prefix is part of the term, not filler:
  // dropping it broadened "e-commerce" to every commerce posting and
  // "R&D" to every standalone R. The compound is kept beside its parts,
  // so the posting must carry the compound itself.
  const compounds = [
    ...folded.matchAll(/(?<![\p{L}\p{N}])([\p{L}][-&][\p{L}\p{N}]+)(?![\p{L}\p{N}])/gu),
  ].map((match) => match[1]!);
  const terms = folded
    .split(/[^\p{L}\p{N}+#.]+/u)
    // Keep a leading dot only for ".net"-style names: stripping it
    // broadened the term to the generic word "net".
    .map((term) => term.replace(/\.+$/g, '').replace(/^\.(?![\p{L}])/u, ''))
    .filter((term) => term.replace(/^\./, '').length >= 2);
  return [...new Set([...languages, ...compounds, ...terms])];
}

/** Whether a posting's searchable text contains every saved-search term. */
export function savedSearchMatches(query: string, searchableText: string): boolean {
  const terms = savedSearchTerms(query);
  if (terms.length === 0) return false;
  const haystack = foldSearchText(searchableText);
  // Whole-token matching: "ai" must not match "available", "java" must not
  // match "javascript". Terms may end in +/#/. (c++, node.js).
  return terms.every((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // A single-letter language must not match the C of C++/C#.
    const tail = term.length === 1 ? '(?![\\p{L}\\p{N}+#])' : '(?![\\p{L}\\p{N}])';
    // A leading-dot term (".net") is its own boundary: it must also match
    // inside "ASP.NET", where the letter before the dot is part of the
    // same technology name, not a different word.
    const head = term.startsWith('.') ? '' : '(?<![\\p{L}\\p{N}])';
    return new RegExp(`${head}${escaped}${tail}`, 'u').test(haystack);
  });
}

/**
 * Write-path bodies for saved searches. Name and query refuse control
 * characters (Postgres text cannot store a NUL, so one reached the
 * database as a 500 instead of a validation 400, as in `leads.ts`), the
 * name also refuses invisible format/bidi characters that would render
 * as a duplicate of another saved search while comparing unequal to it,
 * and the query must yield at least one matchable term: a query like
 * "a" or "!!!" can never alert, so storing it would leave a dead alert
 * the candidate believes is watching for postings.
 */
const savedSearchName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine(
    (value) => !/[\p{Cc}\u00ad\u200b\u2060\ufeff\u202a-\u202e\u2066-\u2069]/u.test(value),
    'Text must not contain control or invisible characters',
  );
const savedSearchQuery = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !/\p{Cc}/u.test(value), 'Text must not contain control characters')
  .refine(
    (value) => savedSearchTerms(value).length > 0,
    'Query must contain a word alerts can match',
  );

/** Body for creating a saved search. */
export const savedSearchCreateSchema = z
  .object({
    name: savedSearchName,
    query: savedSearchQuery,
    schedule: z.enum(savedSearchSchedules).default('daily'),
    alertEnabled: z.boolean().default(true),
  })
  .strict();

/** Body for patching a saved search; at least one field is required. */
export const savedSearchPatchSchema = z
  .object({
    name: savedSearchName.optional(),
    query: savedSearchQuery.optional(),
    schedule: z.enum(savedSearchSchedules).optional(),
    alertEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

/**
 * Dedupe key for one saved-search alert. Fingerprints up to 150 characters
 * keep the historical raw form so already-alerted postings stay deduped;
 * longer fingerprints are hashed instead of skipped, because the raw form
 * would exceed the 200-character dedupe-key bound beside the search id.
 * The SQL exclusion in `notifications.ts` builds the identical key with
 * Postgres `md5()`, which hashes the same UTF-8 bytes.
 */
export function savedSearchAlertDedupeKey(savedSearchId: string, fingerprint: string): string {
  const identity =
    fingerprint.length <= 150
      ? fingerprint
      : `md5:${createHash('md5').update(fingerprint, 'utf8').digest('hex')}`;
  return `saved_search:${savedSearchId}:${identity}`;
}

/** Alerts one saved search may create in a single generation pass. */
export const savedSearchAlertsPerPass = 20;

/** Outcome of scanning candidate postings for one saved search. */
export type SavedSearchAlertScan = {
  /** Alerts actually created (dedupe hits and no-channel outcomes excluded). */
  created: number;
  /**
   * True when a matching candidate remained after the per-pass cap was
   * reached. The caller must not advance the schedule clock in that case:
   * the search stays due, already-alerted postings are excluded by their
   * dedupe keys, and the next pass alerts the deferred matches.
   */
  deferred: boolean;
  /** Candidates examined, including the deferred match that stopped the scan. */
  scanned: number;
};

/**
 * Scans candidate pages in order, alerting on matches until the per-pass cap
 * of created alerts is reached. Pages are pulled lazily and every page is
 * examined until either a match beyond the cap proves work is deferred or
 * the candidates are exhausted, so matches behind any number of non-matching
 * candidates are never cut off by a page bound. `alert` resolves true only
 * when it created an alert; a false outcome (already deduped, or the
 * owner's preferences select no channel) does not consume the cap.
 */
export async function scanSavedSearchAlertCandidates<T>(
  pages: AsyncIterable<readonly T[]>,
  matches: (candidate: T) => boolean,
  alert: (candidate: T) => Promise<boolean>,
  limit: number = savedSearchAlertsPerPass,
): Promise<SavedSearchAlertScan> {
  if (!Number.isInteger(limit) || limit < 1)
    throw new RangeError('Saved-search alert limit must be a positive integer');
  let created = 0;
  let scanned = 0;
  for await (const page of pages) {
    for (const candidate of page) {
      scanned += 1;
      if (!matches(candidate)) continue;
      if (created >= limit) return { created, deferred: true, scanned };
      if (await alert(candidate)) created += 1;
    }
  }
  return { created, deferred: false, scanned };
}

/**
 * Processes every item across keyset pages instead of only the first page:
 * `fetchPage` receives the last item of the previous page (null first) and
 * returns the next page in a stable order. A short page ends the walk, so
 * items past the first page are reached no matter how many there are. One
 * item's failure does not stop later items or pages; the first failure is
 * rethrown after the walk so the caller still logs it, and dedupe keys make
 * the retry idempotent.
 */
export async function processSavedSearchAlertPages<T>(
  fetchPage: (after: T | null) => Promise<readonly T[]>,
  process: (item: T) => Promise<number>,
  pageSize: number,
): Promise<number> {
  if (!Number.isInteger(pageSize) || pageSize < 1)
    throw new RangeError('Saved-search page size must be a positive integer');
  let total = 0;
  let failure: unknown;
  let failed = false;
  let after: T | null = null;
  for (;;) {
    const page = await fetchPage(after);
    for (const item of page) {
      try {
        total += await process(item);
      } catch (error) {
        // A thrown falsy value is still a failure: tracking it by
        // truthiness would swallow it and report a clean walk.
        if (!failed) failure = error;
        failed = true;
      }
    }
    if (page.length < pageSize) break;
    after = page[page.length - 1]!;
  }
  if (failed) throw failure;
  return total;
}

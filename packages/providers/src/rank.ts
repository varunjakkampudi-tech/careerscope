/**
 * Ordering and failure-reporting shared by every provider family.
 *
 * Both provider shapes — the company-scoped ATS walk and the global remote
 * feeds — end up in the same position: more postings in hand than the result
 * budget allows, and a decision about which to keep. That decision belongs in
 * one place, because "which jobs the user never sees" is not something two
 * copies of a comparator should be allowed to disagree about.
 */

import type { RawJob } from '@careerscope/shared';
import { titleRelevance } from './filter.js';
import { HttpError } from './http.js';

/**
 * Order postings so the ones kept under a cap are the ones worth keeping:
 * closest to a target title first, then most recently posted. With no target
 * titles configured, freshness is the only signal available.
 *
 * Sorts in place, and never returns NaN from the comparator — an inconsistent
 * comparator produces a different order on every engine, which would make a
 * capped result set irreproducible.
 */
export function rankByRelevance(
  jobs: RawJob[],
  titles: readonly string[],
  now: number = Date.now(),
): void {
  if (jobs.length < 2) return;
  const at = Number.isFinite(now) ? now : Date.now();

  if (titles.length === 0) {
    jobs.sort((a, b) => postedTime(b, at) - postedTime(a, at));
    return;
  }

  const relevance = new Map<RawJob, number>();
  for (const job of jobs) relevance.set(job, titleRelevance(job.title, titles));
  jobs.sort(
    (a, b) =>
      (relevance.get(b) ?? 0) - (relevance.get(a) ?? 0) || postedTime(b, at) - postedTime(a, at),
  );
}

/**
 * Epoch ms, or 0 — never NaN, which would make the comparator inconsistent.
 * A future board date is capped at `now`: it may sort as fresh, but a
 * year-2099 typo must not outrank every real posting under the cap.
 */
export function postedTime(job: RawJob, now: number = Date.now()): number {
  const at = Date.parse(job.postedAt ?? '');
  if (!Number.isFinite(at)) return 0;
  return Number.isFinite(now) ? Math.min(at, now) : at;
}

/**
 * A one-line cause, written for the run log the user reads.
 *
 * The run log is a user-facing surface, so a failed request reads as "HTTP 503"
 * rather than dumping a stack or a URL — some of those carry API keys.
 */
export function describeFailure(error: unknown): string {
  if (error instanceof HttpError) {
    return error.status === null ? `${error.kind}: ${error.message}` : `HTTP ${error.status}`;
  }
  const message = error instanceof Error ? error.message : String(error);
  // Generic errors can embed the request URL (keyed aggregators put the
  // credential in the query string) or a response body. The run log is
  // user-facing, so URLs and credential-shaped pairs never reach it.
  return (
    message
      .replace(/https?:\/\/\S+/gi, '[url]')
      // An auth scheme carries the credential as the NEXT word: redacting
      // only "Authorization: Bearer" left the token itself in the log.
      .replace(/\b(?:bearer|basic)\s+\S+/gi, '[redacted]')
      // Quoted keys/values are how headers and JSON bodies actually appear
      // in error text: {"api_key": "..."} and {'x-api-key': '...'} must
      // redact exactly like api_key=... does.
      .replace(
        /["']?\b(x-api-key|api[_-]?key|app[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|token|secret|password|passwd|authorization|cookie)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|\S+)/gi,
        '$1=[redacted]',
      )
      .split('')
      .map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch))
      .join('')
      .trim()
      .slice(0, 200)
  );
}

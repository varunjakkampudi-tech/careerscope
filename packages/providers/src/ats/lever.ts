/**
 * Lever adapter: paged board listing with inline descriptions.
 * Plugs into `createBoardProvider` in `base.ts`; `normalize.ts` supplies shared value mapping.
 *
 * Descriptions come inline, so there is no detail fetch — but the whole board in
 * one request is not viable either: Palantir's board measured 5.66 MB and took
 * **17 seconds**, within a second or two of the client's request timeout. So the
 * board is paged at 100 postings a time.
 *
 * The pagination parameter is `skip`, not `offset`. This is worth stating
 * plainly because `offset` is silently accepted and ignored — passing it returns
 * page one forever, which reads as "this board only has 100 jobs" rather than as
 * an error. Verified against the live API: `skip=5` advances, `offset=5` does
 * not.
 */

import type { RawJob } from '@careerscope/shared';
import type { JobProvider } from '../types.js';
import { employmentTypeFrom, periodFrom } from '../normalize.js';
import {
  boardJson,
  createBoardProvider,
  type BoardAdapter,
  type BoardProviderOptions,
} from './base.js';

const API = 'https://api.lever.co/v0/postings';
const PAGE_SIZE = 100;
/** 1,000 postings is far past any board we have seen; beyond it, stop asking. */
const MAX_PAGES = 10;

interface LeverPosting {
  id?: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  /** Epoch milliseconds. */
  createdAt?: number;
  workplaceType?: string;
  country?: string;
  categories?: {
    commitment?: string;
    location?: string;
    team?: string;
    department?: string;
    allLocations?: string[];
  };
  salaryRange?: {
    interval?: string;
    currency?: string;
    min?: number;
    max?: number;
  };
  description?: string;
  additional?: string;
  lists?: Array<{ text?: string; content?: string }>;
}

const adapter: BoardAdapter<LeverPosting> = {
  id: 'lever',
  label: 'Lever',

  async listBoard(board, ctx) {
    const all: LeverPosting[] = [];
    const seen = new Set<string>();

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url =
        `${API}/${encodeURIComponent(board.slug)}` +
        `?mode=json&limit=${PAGE_SIZE}&skip=${page * PAGE_SIZE}`;
      const rows = await boardJson<LeverPosting[]>(ctx, url);

      // A missing board on the first page is a dead slug; on a later page it is
      // simply the end of the list.
      if (!Array.isArray(rows) || rows.length === 0) break;
      // A board that changes while paging shifts postings across page
      // boundaries; the same id arriving twice is one posting, and yielding
      // it twice would spend the board's result budget on a duplicate.
      for (const row of rows) {
        const id = typeof row?.id === 'string' ? row.id.trim() : '';
        if (id) {
          if (seen.has(id)) continue;
          seen.add(id);
        }
        all.push(row);
      }
      if (rows.length < PAGE_SIZE) break;

      if (page === MAX_PAGES - 1) {
        ctx.log?.({
          level: 'info',
          source: 'lever',
          message: `${board.company}: stopped after ${all.length} postings — the board is larger than we page through`,
        });
      }
    }

    return all;
  },

  toRawJob(item, board) {
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const title = typeof item.text === 'string' ? item.text.trim() : '';
    if (!id || !title) return null;

    // A hosted/apply link that is not a plain web URL (a `javascript:` or
    // credential-bearing value in a malformed payload) must not discard the
    // posting downstream or reach the candidate: fall back to the canonical
    // Lever address for this board and posting.
    const url = safeWebUrl(
      item.hostedUrl,
      `https://jobs.lever.co/${encodeURIComponent(board.slug)}/${encodeURIComponent(id)}`,
    );
    const workplace = (item.workplaceType ?? '').trim().toLowerCase();

    // Lever splits a posting across several fields: an intro, then one block per
    // requirements section, then a closing note. Only the concatenation is the
    // job description — the intro alone reads like a company blurb and would
    // score as a thin listing.
    const sections = [
      item.description ?? '',
      ...(item.lists ?? []).map((list) =>
        list.content?.trim() ? `<h3>${escapeHtml(list.text ?? '')}</h3>${list.content}` : '',
      ),
      item.additional ?? '',
    ].filter((section) => section.trim().length > 0);

    const salary = item.salaryRange;
    // A negative or non-finite bound is not pay (an explicit zero is, and is
    // preserved); drop the unreadable bound rather than storing it beside a
    // compensation component that already refuses it.
    const salaryMin = payBound(salary?.min);
    const salaryMax = payBound(salary?.max);

    return {
      source: 'lever',
      sourceJobId: id,
      title,
      companyName: board.company,
      location: leverLocation(item),
      ...(workplace === 'remote' ? { isRemote: true } : {}),
      employmentType: employmentTypeFrom(item.categories?.commitment),
      description: sections.join('\n'),
      descriptionIsHtml: true,
      hasFullDescription: sections.length > 0,
      // An explicit zero bound is a stated bound, as on Ashby; only a
      // missing range is undisclosed. The stated salary range is also the
      // base compensation component, so the breakdown can show it beside
      // bonus/equity components from other boards. Nothing else is inferred:
      // Lever states no bonus or equity component here.
      ...(salary && (salaryMin !== undefined || salaryMax !== undefined)
        ? {
            salaryMin,
            salaryMax,
            salaryCurrency: salary.currency,
            salaryPeriod: periodFrom(salary.interval),
            compensationComponents: [
              {
                kind: 'base' as const,
                min: salaryMin ?? null,
                max: salaryMax ?? null,
                currency: salary.currency ?? null,
                period: periodFrom(salary.interval) ?? null,
              },
            ],
          }
        : {}),
      // An unreadable date is no date. `toISOString` throws on an invalid date, which would discard the whole posting.
      postedAt: leverPostedAt(item.createdAt),
      applyUrl: safeWebUrl(item.applyUrl, url),
      sourceUrl: url,
      atsType: 'lever',
      companyCareersUrl: `https://jobs.lever.co/${encodeURIComponent(board.slug)}`,
    } satisfies RawJob;
  },
};

/** Lever's creation time as ISO, or undefined when it does not parse (S1-F028). */
function leverPostedAt(value: number | string | undefined): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const at = new Date(value).getTime();
  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
}

/** Provider for the Lever boards in the curated list, or in `options.boards`. */
export function createLeverProvider(options: BoardProviderOptions = {}): JobProvider {
  return createBoardProvider(adapter, options);
}

/** Exported so tests can exercise the mapping without the network. */
export const leverAdapter: BoardAdapter<LeverPosting> = adapter;

/** A plain http(s) URL without embedded credentials, or the fallback. */
function safeWebUrl(value: string | undefined, fallback: string): string {
  const candidate = value?.trim();
  if (!candidate) return fallback;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return fallback;
    if (url.username || url.password) return fallback;
    return candidate;
  } catch {
    return fallback;
  }
}

/**
 * Every stated workplace, not just the first: a blank primary location must
 * not shadow `allLocations`, and a posting open in two cities should match
 * candidates in either. Country is the last resort, as before.
 */
function leverLocation(item: LeverPosting): string | undefined {
  const places: string[] = [];
  const seen = new Set<string>();
  for (const value of [item.categories?.location, ...(item.categories?.allLocations ?? [])]) {
    const place = value?.trim();
    if (!place || seen.has(place.toLowerCase())) continue;
    seen.add(place.toLowerCase());
    places.push(place);
  }
  if (places.length > 0) return places.join(' / ');
  return item.country?.trim() || undefined;
}

/** A stated pay bound: finite and non-negative (zero counts), else unreadable. */
function payBound(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** Section headings are plain text; only the section body is board HTML. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

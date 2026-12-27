/**
 * Workable adapter: POST-based paged list, then a detail request per surviving posting.
 * Plugs into `createBoardProvider` in `base.ts`; `normalize.ts` supplies shared value mapping.
 *
 * The awkward one, for two reasons.
 *
 * **The list endpoint is a POST**, not a GET — it takes a filter object and
 * returns `{ total, results, nextPage }`. And it returns only **ten postings a
 * page**, which is not a detail: Apna's board has 127 postings, so a
 * single-page implementation would show the user 8% of an employer and look
 * like it had shown them all of it.
 *
 * **How the `nextPage` token is passed is not verified** (query string or
 * request body). A token the API does not recognise is *ignored*, not rejected,
 * so a wrong guess would silently re-fetch page one forever. That reads as
 * "this company only has ten jobs" while quietly duplicating them.
 *
 * So the mode is settled at runtime. The first
 * board that needs a second page tries the query-string form, checks whether
 * the response actually contains postings it has not already seen, and falls
 * back to the body form if it does not. Whichever advances is remembered for
 * the rest of the run, so the discovery costs at most one extra request. If
 * neither advances, paging stops rather than looping — the guard is the
 * unseen-shortcode check, so a token mechanism we never anticipated degrades to
 * "first page only" instead of to duplicates.
 *
 * List items carry no description; `fetchDetail` supplies it from the posting
 * endpoint, which returns it split across `description`, `requirements` and
 * `benefits`.
 */

import type { RawJob } from '@careerscope/shared';
import type { JobProvider, ProviderContext } from '../types.js';
import { employmentTypeFrom } from '../normalize.js';
import {
  boardJson,
  boardPostJson,
  boardScopedId,
  cleanText,
  createBoardProvider,
  firstValidDate,
  splitBoardScopedId,
  type BoardAdapter,
  type BoardProviderOptions,
} from './base.js';

const API = 'https://apply.workable.com/api/v1/accounts';

/** The board returns ten at a time regardless of what we ask for. */
const MAX_PAGES = 20;

/** The empty filter: every posting on the board. */
const ALL_JOBS = {
  query: '',
  location: [] as string[],
  department: [] as string[],
  worktype: [] as string[],
  remote: [] as string[],
} as const;

/** How the `nextPage` token is passed. Discovered on first use. */
type PageMode = 'query' | 'body' | 'unpaged';

interface WorkableLocation {
  city?: string;
  region?: string;
  country?: string;
  countryCode?: string;
  workplace?: string;
  telecommuting?: boolean;
}

interface WorkableJob {
  id?: string | number;
  shortcode?: string;
  title?: string;
  /** An object on the list endpoint; some deployments answer with a string. */
  location?: WorkableLocation | string;
  department?: string | string[];
  employmentType?: string;
  type?: string;
  telecommuting?: boolean;
  remote?: boolean;
  published?: string;
  publishedOn?: string;
  created_at?: string;
  /** Detail endpoint only. */
  description?: string;
  requirements?: string;
  benefits?: string;
}

interface WorkablePage {
  total?: number;
  results?: WorkableJob[];
  nextPage?: string | null;
}

/**
 * Read a location out of either shape the endpoint answers with.
 *
 * The field names below are the ones the detail endpoint was verified to use.
 * Anything unrecognised yields `undefined`, which the pre-filter treats as
 * "unknown location" and passes through — the failure mode is a job that gets
 * scored without a location, not a job that is wrongly discarded.
 */
function locationOf(location: WorkableJob['location']): string | undefined {
  if (typeof location === 'string') return cleanText(location);
  if (!location || typeof location !== 'object') return undefined;
  // A blank country must not shadow the country code behind it.
  const parts = [
    cleanText(location.city),
    cleanText(location.region),
    cleanText(location.country) ?? cleanText(location.countryCode),
  ].filter((part): part is string => Boolean(part));
  const unique = [...new Map(parts.map((part) => [part.toLowerCase(), part])).values()];
  return unique.length > 0 ? unique.join(', ') : undefined;
}

/** True when any of the several remote signals Workable uses is set. */
function isRemote(item: WorkableJob): boolean {
  if (item.telecommuting === true || item.remote === true) return true;
  const workplace =
    item.location !== null && typeof item.location === 'object'
      ? item.location.workplace
      : undefined;
  return cleanText(workplace)?.toLowerCase() === 'remote';
}

/**
 * The posting's own code: the shortcode when stated, else the numeric id. A
 * blank shortcode must not shadow a readable id — the posting would be
 * dropped from later pages and addressed by whitespace on the first.
 */
function codeOf(job: WorkableJob): string {
  const shortcode = cleanText(job.shortcode);
  if (shortcode) return shortcode;
  if (typeof job.id === 'number' && Number.isFinite(job.id)) return String(job.id);
  return cleanText(job.id) ?? '';
}

/** The readable description sections, in board order; non-text sections are not prose. */
function sectionsOf(item: WorkableJob | null): string[] {
  return [item?.description, item?.requirements, item?.benefits].filter(
    (section): section is string => Boolean(cleanText(section)),
  );
}

/**
 * Built per provider so the discovered page mode is scoped to one run rather
 * than to the module — a process-wide cache would leak one test's answer into
 * the next.
 */
export function createWorkableAdapter(): BoardAdapter<WorkableJob> {
  let mode: PageMode | null = null;

  async function fetchPage(
    ctx: ProviderContext,
    slug: string,
    token: string | null,
    via: PageMode,
  ): Promise<WorkablePage | null> {
    const query = token && via === 'query' ? `?token=${encodeURIComponent(token)}` : '';
    const body = token && via === 'body' ? { ...ALL_JOBS, token } : ALL_JOBS;
    return boardPostJson<WorkablePage>(
      ctx,
      `${API}/${encodeURIComponent(slug)}/jobs${query}`,
      body,
    );
  }

  /** Postings on `page` that we have not already collected, once each. */
  function freshOf(page: WorkablePage | null, seen: Set<string>): WorkableJob[] {
    const onPage = new Set<string>();
    return resultsOf(page).filter((job) => {
      const key = codeOf(job);
      if (key === '' || seen.has(key) || onPage.has(key)) return false;
      onPage.add(key);
      return true;
    });
  }

  /** The page's postings, when the payload actually carries a list of them. */
  function resultsOf(page: WorkablePage | null): WorkableJob[] {
    return Array.isArray(page?.results)
      ? page.results.filter((job) => job !== null && typeof job === 'object')
      : [];
  }

  return {
    id: 'workable',
    label: 'Workable',

    async listBoard(board, ctx) {
      const first = await fetchPage(ctx, board.slug, null, 'query');
      if (resultsOf(first).length === 0) return [];

      const all: WorkableJob[] = [];
      const seen = new Set<string>();
      const absorb = (jobs: WorkableJob[]): void => {
        for (const job of jobs) {
          // One copy of each posting: a board that repeats itself within a
          // page, or shifts a posting across a page boundary, is describing
          // one opening. Codeless postings are kept for `toRawJob` to drop.
          const key = codeOf(job);
          if (key) {
            if (seen.has(key)) continue;
            seen.add(key);
          }
          all.push(job);
        }
      };
      absorb(resultsOf(first));

      let token = first?.nextPage ?? null;
      for (let page = 1; token; page += 1) {
        if (ctx.signal?.aborted) break;
        // A cap the user cannot see reads as "there were no more", so say when it is the reason we stopped (S1-F030).
        if (page >= MAX_PAGES) {
          ctx.log?.({
            level: 'info',
            source: 'workable',
            message: `${board.company}: stopped after ${all.length} postings — the board is larger than we page through`,
          });
          break;
        }

        let next: WorkablePage | null = null;
        let fresh: WorkableJob[] = [];

        if (mode === null) {
          // One-time discovery: try each form and keep whichever returns
          // postings we have not seen. An ignored token returns page one, which
          // this check reads as "no new postings".
          for (const candidate of ['query', 'body'] as const) {
            next = await fetchPage(ctx, board.slug, token, candidate);
            fresh = freshOf(next, seen);
            if (fresh.length > 0) {
              mode = candidate;
              break;
            }
          }
          if (mode === null) mode = 'unpaged';
          ctx.log?.({
            level: 'info',
            source: 'workable',
            message:
              mode === 'unpaged'
                ? 'pagination token was not accepted in either form — reading first pages only'
                : `pagination confirmed: nextPage travels in the ${mode}`,
          });
        } else if (mode !== 'unpaged') {
          next = await fetchPage(ctx, board.slug, token, mode);
          fresh = freshOf(next, seen);
        }

        if (fresh.length === 0) break;
        absorb(fresh);
        token = next?.nextPage ?? null;
      }

      return all;
    },

    toRawJob(item, board) {
      const code = codeOf(item);
      const title = cleanText(item.title);
      if (!code || !title) return null;

      // The code is board-supplied text in a URL path; encode it so a stray
      // `/`, `?` or `#` cannot address a different posting.
      const url = `https://apply.workable.com/${encodeURIComponent(board.slug)}/j/${encodeURIComponent(code)}/`;
      const sections = sectionsOf(item);

      return {
        source: 'workable',
        sourceJobId: boardScopedId(board.slug, code),
        title,
        companyName: board.company,
        location: locationOf(item.location),
        ...(isRemote(item) ? { isRemote: true } : {}),
        employmentType: employmentTypeFrom(cleanText(item.employmentType) ?? cleanText(item.type)),
        description: sections.join('\n'),
        descriptionIsHtml: true,
        hasFullDescription: sections.length > 0,
        postedAt: firstValidDate(item.published, item.publishedOn, item.created_at),
        applyUrl: url,
        sourceUrl: url,
        atsType: 'workable',
        companyCareersUrl: `https://apply.workable.com/${encodeURIComponent(board.slug)}/`,
      } satisfies RawJob;
    },

    async fetchDetail(job, ctx) {
      const parts = splitBoardScopedId(job.sourceJobId);
      if (!parts) return job;

      // The detail endpoint is a GET even though the list endpoint is a POST.
      const detail = await boardJson<WorkableJob>(
        ctx,
        `${API}/${encodeURIComponent(parts.slug)}/jobs/${encodeURIComponent(parts.id)}`,
      );
      // Workable splits one description across three fields. Requirements is
      // where the skills live, so dropping it would gut the match score.
      const sections = sectionsOf(detail);
      if (sections.length === 0) return job;

      return {
        ...job,
        description: sections.join('\n'),
        descriptionIsHtml: true,
        hasFullDescription: true,
      };
    },
  };
}

/** Provider for the Workable boards in the curated list, or in `options.boards`. */
export function createWorkableProvider(options: BoardProviderOptions = {}): JobProvider {
  return createBoardProvider(createWorkableAdapter(), options);
}

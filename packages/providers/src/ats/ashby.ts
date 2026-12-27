/**
 * Ashby adapter: one request returns a whole board with descriptions.
 * Plugs into `createBoardProvider` in `base.ts`; `normalize.ts` supplies shared value mapping.
 *
 * One request returns the entire board, descriptions included — which makes this
 * the cheapest of the six ATSs when the board is small, and the only one that
 * needs the body ceiling raised when it is not. OpenAI's board measured
 * **12.21 MB**, past the client's 8 MB default; without the raise, the largest
 * and most interesting boards would be the ones that silently failed.
 *
 * The raise is per-request rather than global on purpose: a board that is large
 * *by malfunction* should still get cut off everywhere else.
 */

import type { RawJob } from '@careerscope/shared';
import type { JobProvider } from '../types.js';
import { employmentTypeFrom, periodFrom } from '../normalize.js';
import {
  boardJson,
  cleanText,
  createBoardProvider,
  dedupePostings,
  firstValidDate,
  payBound,
  safeWebUrl,
  type BoardAdapter,
  type BoardProviderOptions,
} from './base.js';

const API = 'https://api.ashbyhq.com/posting-api/job-board';

/** Enough for the largest board measured, with room to grow. */
const MAX_BOARD_BYTES = 24 * 1024 * 1024;

/** Ashby's boards are the slowest to transfer; give them room past the default. */
const BOARD_TIMEOUT_MS = 45_000;

interface AshbyCompensationComponent {
  compensationType?: string;
  interval?: string;
  currencyCode?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
}

interface AshbyJob {
  id?: string;
  title?: string;
  location?: string;
  secondaryLocations?: Array<{ location?: string }>;
  isRemote?: boolean;
  workplaceType?: string;
  isListed?: boolean;
  employmentType?: string;
  publishedAt?: string;
  jobUrl?: string;
  applyUrl?: string;
  descriptionHtml?: string;
  descriptionPlain?: string;
  compensation?: {
    compensationTierSummary?: string | null;
    scrapeableCompensationSalarySummary?: string | null;
    summaryComponents?: AshbyCompensationComponent[];
  } | null;
}

const adapter: BoardAdapter<AshbyJob> = {
  id: 'ashby',
  label: 'Ashby',

  async listBoard(board, ctx) {
    const payload = await boardJson<{ jobs?: AshbyJob[] }>(
      ctx,
      `${API}/${encodeURIComponent(board.slug)}?includeCompensation=true`,
      { maxBytes: MAX_BOARD_BYTES, timeoutMs: BOARD_TIMEOUT_MS },
    );
    // `isListed: false` is a posting the company has taken down but not deleted.
    // Filter before deduping, so an unlisted copy cannot shadow a listed one.
    const jobs = Array.isArray(payload?.jobs)
      ? payload.jobs.filter(
          (job) => job !== null && typeof job === 'object' && job.isListed !== false,
        )
      : [];
    return dedupePostings(jobs, (job) => cleanText(job.id) ?? '');
  },

  toRawJob(item, board) {
    const id = cleanText(item.id);
    const title = cleanText(item.title);
    if (!id || !title) return null;

    const url = safeWebUrl(
      item.jobUrl,
      `https://jobs.ashbyhq.com/${encodeURIComponent(board.slug)}/${encodeURIComponent(id)}`,
    );
    const html = cleanText(item.descriptionHtml) ?? '';
    const plain = cleanText(item.descriptionPlain) ?? '';
    const description = html || plain;

    // Compensation arrives as a list of components — base salary, equity,
    // bonus. Only the salary component is a number the user can compare against
    // an expected CTC; the human-readable summary keeps the rest ("Offers
    // Equity"), which is information the two numbers lose.
    const components = (
      Array.isArray(item.compensation?.summaryComponents) ? item.compensation.summaryComponents : []
    ).filter((component) => component !== null && typeof component === 'object');
    const salary = components.find((component) => component.compensationType === 'Salary');
    // A negative or non-finite bound is not pay (an explicit zero is, and is
    // preserved); drop the unreadable bound rather than storing it.
    const salaryMin = payBound(salary?.minValue);
    const salaryMax = payBound(salary?.maxValue);
    // Ashby defines isRemote as true for both Remote and Hybrid. Prefer the
    // more precise workplaceType so hybrid postings are not presented or
    // matched as fully remote. Keep the boolean as a fallback for older
    // payloads that do not include workplaceType — or state it blank.
    const workplace = cleanText(item.workplaceType)?.toLowerCase();
    const isRemote = workplace ? workplace === 'remote' : item.isRemote === true;

    return {
      source: 'ashby',
      sourceJobId: id,
      title,
      companyName: board.company,
      location: ashbyLocation(item),
      ...(isRemote ? { isRemote: true } : {}),
      employmentType: employmentTypeFrom(cleanText(item.employmentType)),
      description,
      descriptionIsHtml: html.length > 0,
      hasFullDescription: description.length > 0,
      ...(salary && (salaryMin !== undefined || salaryMax !== undefined)
        ? {
            salaryMin,
            salaryMax,
            salaryCurrency: cleanText(salary.currencyCode),
            salaryPeriod: periodFrom(cleanText(salary.interval)),
          }
        : {}),
      // Ashby states equity (and sometimes bonus) as a percentage component
      // (for example EquityPercentage with interval NONE). That is a stated
      // percentage, not a currency amount and not an unquantified extra, so
      // the unit is preserved and no currency or period is attached to it.
      compensationComponents: components.map((c) => {
        const type = cleanText(c.compensationType) ?? '';
        const percent = type.endsWith('Percentage');
        return {
          kind:
            type === 'Salary'
              ? ('base' as const)
              : type.startsWith('Bonus')
                ? ('bonus' as const)
                : type.startsWith('Equity')
                  ? ('equity' as const)
                  : ('other' as const),
          min: payBound(c.minValue) ?? null,
          max: payBound(c.maxValue) ?? null,
          currency: percent ? null : (cleanText(c.currencyCode) ?? null),
          period: percent ? null : (periodFrom(cleanText(c.interval)) ?? null),
          ...(percent ? { unit: 'percent' as const } : {}),
        };
      }),
      salaryRaw:
        cleanText(item.compensation?.compensationTierSummary) ??
        cleanText(item.compensation?.scrapeableCompensationSalarySummary),
      postedAt: firstValidDate(item.publishedAt),
      applyUrl: safeWebUrl(item.applyUrl, url),
      sourceUrl: url,
      atsType: 'ashby',
      companyCareersUrl: `https://jobs.ashbyhq.com/${encodeURIComponent(board.slug)}`,
    } satisfies RawJob;
  },
};

/**
 * Every stated workplace, not just the first: a blank primary location must
 * not shadow `secondaryLocations`, and a posting open in two cities should
 * match candidates in either.
 */
function ashbyLocation(item: AshbyJob): string | undefined {
  const places: string[] = [];
  const seen = new Set<string>();
  const secondary = Array.isArray(item.secondaryLocations) ? item.secondaryLocations : [];
  for (const value of [item.location, ...secondary.map((entry) => entry?.location)]) {
    const place = cleanText(value);
    if (!place || seen.has(place.toLowerCase())) continue;
    seen.add(place.toLowerCase());
    places.push(place);
  }
  return places.length > 0 ? places.join(' / ') : undefined;
}

/** Provider for the Ashby boards in the curated list, or in `options.boards`. */
export function createAshbyProvider(options: BoardProviderOptions = {}): JobProvider {
  return createBoardProvider(adapter, options);
}

/** Exported so tests can exercise the mapping without the network. */
export const ashbyAdapter: BoardAdapter<AshbyJob> = adapter;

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
  createBoardProvider,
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
    return (payload?.jobs ?? []).filter((job) => job.isListed !== false);
  },

  toRawJob(item, board) {
    if (!item.id || !item.title) return null;

    const url = item.jobUrl ?? `https://jobs.ashbyhq.com/${board.slug}/${item.id}`;
    const html = item.descriptionHtml?.trim() ?? '';
    const plain = item.descriptionPlain?.trim() ?? '';
    const description = html || plain;

    // Compensation arrives as a list of components — base salary, equity,
    // bonus. Only the salary component is a number the user can compare against
    // an expected CTC; the human-readable summary keeps the rest ("Offers
    // Equity"), which is information the two numbers lose.
    const salary = (item.compensation?.summaryComponents ?? []).find(
      (component) => component.compensationType === 'Salary',
    );
    // Ashby defines isRemote as true for both Remote and Hybrid. Prefer the
    // more precise workplaceType so hybrid postings are not presented or
    // matched as fully remote. Keep the boolean as a fallback for older
    // payloads that do not include workplaceType.
    const isRemote = item.workplaceType
      ? item.workplaceType.toLowerCase() === 'remote'
      : item.isRemote === true;

    return {
      source: 'ashby',
      sourceJobId: item.id,
      title: item.title,
      companyName: board.company,
      location: item.location ?? item.secondaryLocations?.[0]?.location,
      ...(isRemote ? { isRemote: true } : {}),
      employmentType: employmentTypeFrom(item.employmentType),
      description,
      descriptionIsHtml: html.length > 0,
      hasFullDescription: description.length > 0,
      ...(salary && (salary.minValue != null || salary.maxValue != null)
        ? {
            salaryMin: salary.minValue ?? undefined,
            salaryMax: salary.maxValue ?? undefined,
            salaryCurrency: salary.currencyCode ?? undefined,
            salaryPeriod: periodFrom(salary.interval),
          }
        : {}),
      // Ashby states equity (and sometimes bonus) as a percentage component
      // (for example EquityPercentage with interval NONE). That is a stated
      // percentage, not a currency amount and not an unquantified extra, so
      // the unit is preserved and no currency or period is attached to it.
      compensationComponents: (item.compensation?.summaryComponents ?? []).map((c) => {
        const type = c.compensationType ?? '';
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
          min: c.minValue ?? null,
          max: c.maxValue ?? null,
          currency: percent ? null : (c.currencyCode ?? null),
          period: percent ? null : (periodFrom(c.interval) ?? null),
          ...(percent ? { unit: 'percent' as const } : {}),
        };
      }),
      salaryRaw:
        item.compensation?.compensationTierSummary ??
        item.compensation?.scrapeableCompensationSalarySummary ??
        undefined,
      postedAt: item.publishedAt,
      applyUrl: item.applyUrl ?? url,
      sourceUrl: url,
      atsType: 'ashby',
      companyCareersUrl: `https://jobs.ashbyhq.com/${board.slug}`,
    } satisfies RawJob;
  },
};

/** Provider for the Ashby boards in the curated list, or in `options.boards`. */
export function createAshbyProvider(options: BoardProviderOptions = {}): JobProvider {
  return createBoardProvider(adapter, options);
}

/** Exported so tests can exercise the mapping without the network. */
export const ashbyAdapter: BoardAdapter<AshbyJob> = adapter;

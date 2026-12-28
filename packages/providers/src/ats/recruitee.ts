/**
 * Recruitee adapter: one GET per board, with descriptions and an optional careers mailbox.
 * Plugs into `createBoardProvider` in `base.ts`; `normalize.ts` supplies shared value mapping.
 *
 * The simplest of the six and the most generous: one unauthenticated GET
 * returns every posting on a board with the description, the requirements, a
 * structured salary, an employment-type code, and — uniquely among the six ATS
 * APIs — a real careers mailbox the employer configured themselves.
 *
 * That last field is worth calling out. The app's rule is that a contact
 * address is only ever shown when it was *observed*, never constructed from a
 * company name, because a fabricated `careers@` that bounces is worse than an
 * honest "apply via portal". `mailbox_email` comes from the employer's own
 * board configuration, which makes it the strongest provenance of any source
 * here — stronger even than a `mailto:` scraped off a careers page.
 *
 * The board is per-subdomain (`{slug}.recruitee.com`), not per-path, so the
 * slug is interpolated into the host. It is restricted to the characters a
 * hostname label may contain before it goes anywhere near a URL.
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
  safeWebUrl,
  type BoardAdapter,
  type BoardProviderOptions,
} from './base.js';

/**
 * A board token becomes part of the hostname, where percent-encoding does not
 * apply. Anything outside this set could redirect the request to another host
 * entirely, so it is rejected rather than escaped.
 */
const SAFE_SUBDOMAIN = /^[a-z0-9][a-z0-9-]{0,62}$/i;

/** Local parts that indicate a recruiting mailbox rather than a personal one. */
const CAREERS_MAILBOX = /^(careers?|jobs?|hr|recruit(ing|ment)?|talent|hiring|apply|work)\b/i;

interface RecruiteeOffer {
  id?: number | string;
  slug?: string;
  title?: string;
  description?: string;
  requirements?: string;
  careers_url?: string;
  careers_apply_url?: string;
  location?: string;
  city?: string;
  country_code?: string;
  remote?: boolean;
  on_site?: boolean;
  hybrid?: boolean;
  employment_type_code?: string;
  salary?: {
    min?: number | string | null;
    max?: number | string | null;
    period?: string | null;
    currency?: string | null;
  } | null;
  created_at?: string;
  published_at?: string;
  company_name?: string;
  department?: string;
  tags?: string[];
  mailbox_email?: string;
}

/** Recruitee returns salary bounds as strings on some boards and numbers on others. */
function amount(value: number | string | null | undefined): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const parsed = Number(value.replace(/[,\s]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Keep the mailbox only when it reads as a recruiting address.
 *
 * A board can be configured with a named recruiter's personal inbox. Surfacing
 * that in a leads table invites the user to cold-mail an individual, which is
 * both worse outreach and not what they asked for.
 */
function careersEmail(value: unknown): string | undefined {
  const email = cleanText(value)?.toLowerCase();
  if (!email || !email.includes('@')) return undefined;
  return CAREERS_MAILBOX.test(email) ? email : undefined;
}

/** A readable posting id: a finite number or non-blank text, never `[object Object]`. */
function recruiteeId(item: RecruiteeOffer | null | undefined): string | undefined {
  if (!item || typeof item !== 'object') return undefined;
  if (typeof item.id === 'number' && Number.isFinite(item.id)) return String(item.id);
  return cleanText(item.id) ?? cleanText(item.slug);
}

const adapter: BoardAdapter<RecruiteeOffer> = {
  id: 'recruitee',
  label: 'Recruitee',

  async listBoard(board, ctx) {
    if (!SAFE_SUBDOMAIN.test(board.slug)) {
      ctx.log?.({
        level: 'warn',
        source: 'recruitee',
        message: `${board.company}: "${board.slug}" is not a usable board subdomain — skipped`,
      });
      return [];
    }

    const payload = await boardJson<{ offers?: RecruiteeOffer[] }>(
      ctx,
      `https://${board.slug}.recruitee.com/api/offers/`,
    );
    const offers = Array.isArray(payload?.offers) ? payload.offers : [];
    return dedupePostings(offers, (offer) => recruiteeId(offer) ?? '');
  },

  toRawJob(item, board) {
    if (!item || typeof item !== 'object') return null;
    const id = recruiteeId(item);
    const title = cleanText(item.title);
    if (!id || !title) return null;

    const slug = cleanText(item.slug) ?? id;
    const url = safeWebUrl(
      item.careers_url,
      `https://${board.slug}.recruitee.com/o/${encodeURIComponent(slug)}`,
    );
    const sections = [cleanText(item.description), cleanText(item.requirements)].filter(
      (section): section is string => Boolean(section),
    );
    const min = amount(item.salary?.min);
    const max = amount(item.salary?.max);
    const email = careersEmail(item.mailbox_email);

    return {
      source: 'recruitee',
      sourceJobId: id,
      title,
      companyName: cleanText(item.company_name) ?? board.company,
      location:
        cleanText(item.location) ??
        ([cleanText(item.city), cleanText(item.country_code)].filter(Boolean).join(', ') ||
          undefined),
      ...(item.remote === true ? { isRemote: true } : {}),
      employmentType: employmentTypeFrom(cleanText(item.employment_type_code)),
      description: sections.join('\n'),
      descriptionIsHtml: true,
      hasFullDescription: sections.length > 0,
      // The stated salary range is also the base compensation component, so
      // the breakdown can show it beside bonus/equity components from other
      // boards. Recruitee states no bonus or equity component here, and none
      // is inferred.
      ...(min || max
        ? {
            salaryMin: min,
            salaryMax: max,
            salaryCurrency: cleanText(item.salary?.currency),
            salaryPeriod: periodFrom(cleanText(item.salary?.period)),
            compensationComponents: [
              {
                kind: 'base' as const,
                min: min ?? null,
                max: max ?? null,
                currency: cleanText(item.salary?.currency) ?? null,
                period: periodFrom(cleanText(item.salary?.period)) ?? null,
              },
            ],
          }
        : {}),
      postedAt: firstValidDate(item.published_at, item.created_at),
      applyUrl: safeWebUrl(item.careers_apply_url, url),
      sourceUrl: url,
      atsType: 'recruitee',
      companyCareersUrl: `https://${board.slug}.recruitee.com/`,
      ...(email ? { companyCareersEmail: email } : {}),
    } satisfies RawJob;
  },
};

/** Provider for the Recruitee boards in the curated list, or in `options.boards`. */
export function createRecruiteeProvider(options: BoardProviderOptions = {}): JobProvider {
  return createBoardProvider(adapter, options);
}

/** Exported so tests can exercise the mapping without the network. */
export const recruiteeAdapter: BoardAdapter<RecruiteeOffer> = adapter;

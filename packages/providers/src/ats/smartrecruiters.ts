/**
 * SmartRecruiters adapter: paged list, then a detail request per surviving posting.
 * Plugs into `createBoardProvider` in `base.ts`; `normalize.ts` supplies shared value mapping.
 *
 * The most India-relevant of the six — Swiggy, Freshworks, Unacademy, Upstox
 * and Whatfix all run their boards here — and the only one with a genuinely
 * paginated list endpoint that reports its own total, so paging is exact rather
 * than "keep going until a short page".
 *
 * The list omits descriptions, so this is a list → filter → `fetchDetail` flow
 * like Greenhouse's. The detail payload is the richest of any ATS: it carries a
 * structured location (including remote/hybrid flags), an employment type, a
 * seniority label, and a description already split into the sections the
 * matching engine wants to weight differently — `jobDescription` and
 * `qualifications` are the two that carry skills, and `companyDescription` is
 * marketing that would dilute them, so it is placed last rather than first.
 */

import type { RawJob } from '@careerscope/shared';
import type { JobProvider } from '../types.js';
import { employmentTypeFrom } from '../normalize.js';
import {
  boardJson,
  boardScopedId,
  cleanText,
  createBoardProvider,
  dedupePostings,
  firstValidDate,
  safeWebUrl,
  splitBoardScopedId,
  type BoardAdapter,
  type BoardProviderOptions,
} from './base.js';

const API = 'https://api.smartrecruiters.com/v1/companies';

/** The documented maximum; asking for more is silently capped. */
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

interface SmartRecruitersLocation {
  city?: string;
  region?: string;
  country?: string;
  remote?: boolean;
  hybrid?: boolean;
  fullLocation?: string;
}

interface SmartRecruitersPosting {
  id?: string;
  name?: string;
  company?: { identifier?: string; name?: string };
  location?: SmartRecruitersLocation;
  releasedDate?: string;
  typeOfEmployment?: { id?: string; label?: string };
  experienceLevel?: { id?: string; label?: string };
  /** Detail endpoint only. */
  postingUrl?: string;
  applyUrl?: string;
  jobAd?: {
    sections?: {
      companyDescription?: { title?: string; text?: string };
      jobDescription?: { title?: string; text?: string };
      qualifications?: { title?: string; text?: string };
      additionalInformation?: { title?: string; text?: string };
    };
  };
}

interface SmartRecruitersPage {
  offset?: number;
  limit?: number;
  totalFound?: number;
  content?: SmartRecruitersPosting[];
}

/** Prefer the API's full location string; otherwise join city, region and country without repeats. */
function locationOf(location: SmartRecruitersLocation | undefined): string | undefined {
  if (!location || typeof location !== 'object') return undefined;
  const full = cleanText(location.fullLocation);
  if (full) return full;
  const parts = [location.city, location.region, location.country]
    .map((part) => cleanText(part))
    .filter((part): part is string => Boolean(part));
  return parts.length > 0 ? [...new Set(parts)].join(', ') : undefined;
}

/** Section headings are plain text; only the section body is board HTML. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Assemble the description, skills-bearing sections first.
 *
 * Each section keeps its own heading so the extractor can still tell
 * requirements from perks — that distinction is what drives the required-vs-
 * preferred skill weighting, and flattening the sections into one blob would
 * throw it away.
 */
function descriptionOf(posting: SmartRecruitersPosting | null): string {
  const sections = posting?.jobAd?.sections;
  if (!sections) return '';
  return [
    sections.jobDescription,
    sections.qualifications,
    sections.additionalInformation,
    sections.companyDescription,
  ]
    .filter((section) => Boolean(cleanText(section?.text)))
    .map(
      (section) =>
        `<h3>${escapeHtml(cleanText(section?.title) ?? '')}</h3>${cleanText(section?.text) ?? ''}`,
    )
    .join('\n');
}

const adapter: BoardAdapter<SmartRecruitersPosting> = {
  id: 'smartrecruiters',
  label: 'SmartRecruiters',

  async listBoard(board, ctx) {
    const all: SmartRecruitersPosting[] = [];

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url =
        `${API}/${encodeURIComponent(board.slug)}/postings` +
        `?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`;
      const payload = await boardJson<SmartRecruitersPage>(ctx, url);

      const content = Array.isArray(payload?.content) ? payload.content : [];
      if (content.length === 0) break;
      all.push(...content);

      // The endpoint reports its own total, so we know when we are done rather
      // than inferring it from a short page.
      const total = payload?.totalFound ?? all.length;
      if (all.length >= total || content.length < PAGE_SIZE) break;

      // Reached only when the cap, not the total, ended the walk (S1-F031).
      if (page === MAX_PAGES - 1) {
        ctx.log?.({
          level: 'info',
          source: 'smartrecruiters',
          message: `${board.company}: stopped after ${all.length} postings — the board is larger than we page through`,
        });
      }
    }

    // A board shifting between pages repeats a posting; it is one opening.
    return dedupePostings(all, (posting) => cleanText(posting?.id) ?? '');
  },

  toRawJob(item, board) {
    if (!item || typeof item !== 'object') return null;
    const id = cleanText(item.id);
    const title = cleanText(item.name);
    if (!id || !title) return null;

    const url = safeWebUrl(
      item.postingUrl,
      `https://jobs.smartrecruiters.com/${encodeURIComponent(board.slug)}/${encodeURIComponent(id)}`,
    );
    const description = descriptionOf(item);
    const remote = item.location?.remote === true;

    return {
      source: 'smartrecruiters',
      sourceJobId: boardScopedId(board.slug, id),
      title,
      companyName: cleanText(item.company?.name) ?? board.company,
      location: locationOf(item.location),
      ...(remote ? { isRemote: true } : {}),
      employmentType: employmentTypeFrom(
        cleanText(item.typeOfEmployment?.label) ?? cleanText(item.typeOfEmployment?.id),
      ),
      description,
      descriptionIsHtml: true,
      // The list endpoint has no `jobAd` at all, so this is false until
      // `fetchDetail` runs — which is what keeps the low-confidence clamp honest.
      hasFullDescription: description.length > 0,
      postedAt: firstValidDate(item.releasedDate),
      applyUrl: safeWebUrl(item.applyUrl, url),
      sourceUrl: url,
      atsType: 'smartrecruiters',
      companyCareersUrl: `https://jobs.smartrecruiters.com/${board.slug}`,
    } satisfies RawJob;
  },

  async fetchDetail(job, ctx) {
    const parts = splitBoardScopedId(job.sourceJobId);
    if (!parts) return job;

    const detail = await boardJson<SmartRecruitersPosting>(
      ctx,
      `${API}/${encodeURIComponent(parts.slug)}/postings/${encodeURIComponent(parts.id)}`,
    );
    const description = descriptionOf(detail);
    if (!description) return job;

    return {
      ...job,
      description,
      descriptionIsHtml: true,
      hasFullDescription: true,
      // The detail payload knows things the list did not: whether the role is
      // remote, and what it is actually called on the employer's own site.
      ...(detail?.location?.remote === true ? { isRemote: true } : {}),
      location: locationOf(detail?.location) ?? job.location,
      employmentType:
        employmentTypeFrom(cleanText(detail?.typeOfEmployment?.label)) ??
        job.employmentType ??
        null,
      applyUrl: safeWebUrl(detail?.applyUrl, job.applyUrl ?? job.sourceUrl ?? ''),
    };
  },
};

/** Provider for the SmartRecruiters boards in the curated list, or in `options.boards`. */
export function createSmartRecruitersProvider(options: BoardProviderOptions = {}): JobProvider {
  return createBoardProvider(adapter, options);
}

/** Exported so tests can exercise the mapping without the network. */
export const smartRecruitersAdapter: BoardAdapter<SmartRecruitersPosting> = adapter;

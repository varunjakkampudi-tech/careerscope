/**
 * Pure result filtering/sorting for job search (8.02, 8.03). No I/O, no
 * clock beyond the injected `now`. Unknown fields are never guessed: a
 * filter on a field the posting did not state excludes it and counts it in
 * `unknownExcluded` so the UI can disclose that honestly. Salary filtering
 * is currency-scoped and stated-only; salary sorting groups by currency
 * (no FX conversion is ever implied).
 */
import './zod-config';
import {
  assessJobTrust,
  jobIdentityKey,
  type EmploymentType,
  type Salary,
} from '@careerscope/shared';
import { normalizeSearchResultFilter } from './search-pagination';

export interface SearchResultJob {
  title: string;
  company: string;
  location: string;
  source: string;
  postedAt: string | null;
  isRemote?: boolean | undefined;
  employmentType?: EmploymentType | null | undefined;
  salary?: Salary | undefined;
  matchScore: number | null;
  /** Hybrid ordering score (7.15) when stored; null/absent for older runs. */
  rankingScore?: number | null;
  applyUrl: string;
  sourceUrl: string;
  description: string;
  companyWebsite?: string | null | undefined;
}

export type SearchResultSort = 'match' | 'newest' | 'company' | 'salary' | 'trust';
export type TrustFilter = 'all' | 'no-caution' | 'caution-only';

export interface SearchResultFilters {
  text: string;
  company: string;
  location: string;
  source: string;
  remote: 'all' | 'remote' | 'not-remote';
  employmentType: EmploymentType | '';
  postedWithinDays: number | null;
  minMatchPercent: number | null;
  salaryCurrency: string;
  minSalary: number | null;
  trust: TrustFilter;
}

export const emptySearchResultFilters: SearchResultFilters = {
  text: '',
  company: '',
  location: '',
  source: '',
  remote: 'all',
  employmentType: '',
  postedWithinDays: null,
  minMatchPercent: null,
  salaryCurrency: '',
  minSalary: null,
  trust: 'all',
};

export interface SearchResultFacets {
  sources: { value: string; count: number }[];
  companies: { value: string; count: number }[];
  locations: { value: string; count: number }[];
  employmentTypes: { value: string; count: number }[];
  salaryCurrencies: { value: string; count: number }[];
  remote: number;
  trustCaution: number;
}

export interface FilteredSearchResults<T> {
  items: T[];
  total: number;
  facets: SearchResultFacets;
  /** Results excluded only because a filtered field was not stated. */
  unknownExcluded: number;
}

export function trustLevelOf(job: SearchResultJob): 'review' | 'evidence' | 'unknown' {
  return assessJobTrust({
    applyUrl: job.applyUrl,
    sourceUrl: job.sourceUrl,
    source: job.source,
    companyWebsite: job.companyWebsite ?? null,
    title: job.title,
    description: job.description,
  }).level;
}

function facetCounts(values: string[]): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

function statedAnnual(job: SearchResultJob): number | null {
  const salary = job.salary;
  if (!salary) return null;
  return salary.annualMax ?? salary.annualMin ?? null;
}

/** Filter then sort one run's results. Stable for equal keys. */
export function filterSearchResults<T extends { data: SearchResultJob }>(
  entries: readonly T[],
  filters: SearchResultFilters,
  sort: SearchResultSort,
  now: number = Date.now(),
): FilteredSearchResults<T> {
  const text = normalizeSearchResultFilter(filters.text);
  const company = normalizeSearchResultFilter(filters.company);
  const location = normalizeSearchResultFilter(filters.location);
  const currency = filters.salaryCurrency.trim().toUpperCase();
  let unknownExcluded = 0;

  const items = entries.filter(({ data }) => {
    if (
      text &&
      !normalizeSearchResultFilter(`${data.title} ${data.company} ${data.location}`).includes(text)
    )
      return false;
    if (company && !normalizeSearchResultFilter(data.company).includes(company)) return false;
    if (location && !normalizeSearchResultFilter(data.location).includes(location)) return false;
    if (filters.source && data.source !== filters.source) return false;
    if (filters.remote !== 'all') {
      if (data.isRemote === undefined) {
        unknownExcluded += 1;
        return false;
      }
      if (filters.remote === 'remote' && !data.isRemote) return false;
      if (filters.remote === 'not-remote' && data.isRemote) return false;
    }
    if (filters.employmentType) {
      if (!data.employmentType) {
        unknownExcluded += 1;
        return false;
      }
      if (data.employmentType !== filters.employmentType) return false;
    }
    if (filters.postedWithinDays !== null) {
      const posted = data.postedAt ? new Date(data.postedAt).getTime() : Number.NaN;
      if (!Number.isFinite(posted)) {
        unknownExcluded += 1;
        return false;
      }
      if (now - posted > filters.postedWithinDays * 86_400_000) return false;
    }
    if (filters.minMatchPercent !== null) {
      if (data.matchScore === null) {
        unknownExcluded += 1;
        return false;
      }
      if (data.matchScore * 100 < filters.minMatchPercent) return false;
    }
    if (currency || filters.minSalary !== null) {
      const annual = statedAnnual(data);
      const jobCurrency = data.salary?.currency?.toUpperCase() ?? null;
      if (annual === null || !jobCurrency) {
        unknownExcluded += 1;
        return false;
      }
      if (currency && jobCurrency !== currency) return false;
      if (filters.minSalary !== null && annual < filters.minSalary) return false;
    }
    if (filters.trust !== 'all') {
      const level = trustLevelOf(data);
      if (filters.trust === 'no-caution' && level === 'review') return false;
      if (filters.trust === 'caution-only' && level !== 'review') return false;
    }
    return true;
  });

  // Default order is the stored hybrid ordering (7.15) when present; the
  // headline match score remains the filter/display value. Older runs
  // without ranking evidence fall back to the headline score.
  const orderScore = (data: SearchResultJob) => data.rankingScore ?? data.matchScore ?? -1;
  const byMatch = (a: T, b: T) => orderScore(b.data) - orderScore(a.data);
  const sorted = [...items].sort((a, b) => {
    switch (sort) {
      case 'newest': {
        const at = a.data.postedAt ? new Date(a.data.postedAt).getTime() : Number.NaN;
        const bt = b.data.postedAt ? new Date(b.data.postedAt).getTime() : Number.NaN;
        if (!Number.isFinite(at) && !Number.isFinite(bt)) return byMatch(a, b);
        if (!Number.isFinite(at)) return 1;
        if (!Number.isFinite(bt)) return -1;
        return bt - at || byMatch(a, b);
      }
      case 'company':
        return a.data.company.localeCompare(b.data.company) || byMatch(a, b);
      case 'salary': {
        // Grouped by currency, amount descending inside a group, unstated
        // last. Amounts in different currencies are never compared (no FX).
        const ac = a.data.salary?.currency?.toUpperCase() ?? null;
        const bc = b.data.salary?.currency?.toUpperCase() ?? null;
        const aa = statedAnnual(a.data);
        const ba = statedAnnual(b.data);
        if (aa === null || !ac) return ba === null || !bc ? byMatch(a, b) : 1;
        if (ba === null || !bc) return -1;
        return ac.localeCompare(bc) || ba - aa || byMatch(a, b);
      }
      case 'trust': {
        const rank = { evidence: 0, unknown: 1, review: 2 } as const;
        return rank[trustLevelOf(a.data)] - rank[trustLevelOf(b.data)] || byMatch(a, b);
      }
      default:
        return byMatch(a, b);
    }
  });

  const all = entries.map((entry) => entry.data);
  return {
    items: sorted,
    total: entries.length,
    unknownExcluded,
    facets: {
      sources: facetCounts(all.map((job) => job.source)),
      companies: facetCounts(all.map((job) => job.company)),
      locations: facetCounts(all.map((job) => job.location)),
      employmentTypes: facetCounts(all.map((job) => job.employmentType ?? '')),
      salaryCurrencies: facetCounts(
        all.map((job) => (statedAnnual(job) !== null ? (job.salary?.currency ?? '') : '')),
      ),
      remote: all.filter((job) => job.isRemote === true).length,
      trustCaution: all.filter((job) => trustLevelOf(job) === 'review').length,
    },
  };
}

export interface SimilarListingGroup {
  /** Listings in the group, including this one. */
  count: number;
  /** Distinct sources the group was seen on, in first-seen order. */
  sources: string[];
}

/**
 * Candidate-facing duplicate grouping (6.05): listings in the current
 * results that share a canonical title/company/place identity, whether
 * they came from the same source or different ones. A shared identity is
 * a resemblance signal, never proof of the same opening, so nothing is
 * removed or merged — the UI labels the group and the candidate decides.
 * Groups of one are omitted. Empty canonical titles never group.
 */
export function similarListingGroups<T extends { id: string; data: SearchResultJob }>(
  items: readonly T[],
): Map<string, SimilarListingGroup> {
  const byKey = new Map<string, T[]>();
  for (const item of items) {
    const key = jobIdentityKey(
      item.data.title,
      item.data.company,
      item.data.location,
      item.data.isRemote === true,
    );
    if (!key.split('|')[0]) continue;
    const group = byKey.get(key);
    if (group) group.push(item);
    else byKey.set(key, [item]);
  }
  const groups = new Map<string, SimilarListingGroup>();
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    const sources = [...new Set(group.map((item) => item.data.source))];
    for (const item of group) groups.set(item.id, { count: group.length, sources });
  }
  return groups;
}

export interface RetryableSourceOutcome {
  source: string;
  status: string;
  errorCode?: string | null;
}

/**
 * Sources a partial/failed run may retry (8.10): only sources that failed
 * for a transient reason and are still available. A suspended source is
 * never retried — suspension is a deliberate stop, not a failure to retry
 * past — and neither is a source whose permission is still pending or that
 * is no longer offered. The button visibility and the retry request must
 * use this same list, or a suspended source could ride along in a retry
 * triggered by another source's failure.
 */
export function retryableFailedSources<T extends string>(
  outcomes: readonly RetryableSourceOutcome[] | null | undefined,
  availableSources: ReadonlySet<T>,
): T[] {
  if (!outcomes) return [];
  return outcomes
    .filter(
      (outcome) =>
        outcome.status === 'failed' &&
        outcome.errorCode !== 'source_suspended' &&
        outcome.errorCode !== 'source_permission_pending' &&
        availableSources.has(outcome.source as T),
    )
    .map((outcome) => outcome.source as T);
}

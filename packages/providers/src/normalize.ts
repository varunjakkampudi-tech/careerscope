/**
 * The boundary between "what a board said" and "what the app knows".
 *
 * Every provider yields `RawJob`, in whatever shape its board happens to use.
 * Everything downstream — scoring, storage, the leads table, the export — reads
 * `Job`. This module is the only place that translation happens, so a field is
 * derived once and identically no matter which source supplied it. Collaborators: `html.ts`
 * for text cleanup, and `@careerscope/matching` and `@careerscope/shared` for detection and types.
 *
 * Two rules run through all of it:
 *
 *  - **Never invent.** An absent salary stays null rather than becoming zero; an
 *    unparseable date stays null rather than becoming "now". A null renders as
 *    "Not disclosed", which is true. A fabricated value is a lie the user would
 *    act on.
 *  - **Never inflate confidence.** `hasFullDescription` reflects what was
 *    actually fetched, because the matching engine caps thin listings below the
 *    user's threshold on the strength of it.
 */

import { createHash } from 'node:crypto';
import { detectEmploymentType, detectRemote, extractYears } from '@careerscope/matching';
import {
  canonicalCompany,
  canonicalLocation,
  canonicalTitle,
  extractSkills,
  jobIdentityKey,
  parseCompensation,
  toAnnual,
  type EmploymentType,
  type Job,
  type RawJob,
  type Salary,
} from '@careerscope/shared';
import { descriptionToText, snippet } from './html.js';

export { canonicalCompany, canonicalLocation, canonicalTitle };

export interface NormalizeOptions {
  /** Injected for deterministic tests. */
  now?: number;
}

/** Turn one provider result into the record the rest of the app uses. */
export function normalizeJob(raw: RawJob, options: NormalizeOptions = {}): Job {
  const nowIso = new Date(options.now ?? Date.now()).toISOString();
  const sourceUrl = normalizeUrl(raw.sourceUrl);
  if (!sourceUrl) throw new Error('Provider listing has no valid source URL');

  // Storage caps (collectedJobSchema) are enforced here, at the boundary,
  // by bounding the field — the same rule over-long links and component
  // lists already follow. An over-long board field used to fail storage
  // validation in the worker and skip the whole posting.
  const title = boundedText(collapse(raw.title), 500) || 'Untitled role';
  const companyName = boundedText(collapse(raw.companyName), 500) || 'Unknown company';
  const descriptionText = boundedText(
    descriptionToText(raw.description, raw.descriptionIsHtml),
    100_000,
  );
  const describedYears = extractYears(descriptionText);
  const titledYears = extractYears(title);
  const requiredYears =
    describedYears.min !== null || describedYears.max !== null ? describedYears : titledYears;

  // Skills are read from the title too: "Senior React Native Engineer" names a
  // stack that the body of a thin listing may never repeat.
  const techStack = extractSkills(`${title}\n${descriptionText}`);

  const searchable = `${title}\n${descriptionText}`;
  const isRemote = detectRemote(
    `${searchable}\n${raw.location ?? ''}`,
    raw.isRemote === true,
    `${title}\n${raw.location ?? ''}`,
  );
  const location = boundedText(normalizeLocation(raw.location, isRemote), 500);

  const employmentType: EmploymentType | null =
    raw.employmentType ?? detectEmploymentType(searchable);

  const fingerprint = jobFingerprint(title, companyName, location, isRemote);

  return {
    id: fingerprint,
    fingerprint,
    source: raw.source,
    sourceJobId: boundedSourceJobId(raw.sourceJobId, fingerprint),
    title,
    company: {
      id: companySlug(companyName),
      name: companyName,
      website: normalizeUrl(raw.companyWebsite),
      careersUrl: normalizeUrl(raw.companyCareersUrl),
      atsPortalUrl: null,
      careersEmail: null,
      emailConfidence: 'unverified',
    },
    location,
    isRemote,
    employmentType,
    salary: normalizeSalary(raw),
    postedAt: normalizeDate(raw.postedAt, options.now),
    descriptionText,
    // A board claiming a full description while sending nothing is claiming
    // wrong; the flag follows the text, not the claim.
    hasFullDescription: raw.hasFullDescription && descriptionText.length > 0,
    techStack,
    requiredYears,
    applyUrl: normalizeUrl(raw.applyUrl) ?? sourceUrl,
    sourceUrl,
    sourcePublisher: boundedText(collapse(raw.sourcePublisher ?? ''), 200) || null,
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
  };
}

/* -------------------------------------------------------------------------- */
/* Identity                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Candidate id for "the same opening", used to collapse the copies that appear
 * when one role is posted to Greenhouse, syndicated to LinkedIn, and scraped
 * from Naukri.
 *
 * Location is part of the key on purpose: "Software Engineer" in Bangalore and
 * the same title in Hyderabad are two jobs a candidate would answer
 * differently, and merging them would hide one of them. Remote roles key on
 * "remote" instead, since the same remote posting is listed under a dozen
 * different office cities.
 *
 * Title, company and city are a resemblance, not a guarantee: a company can
 * have two genuinely different reqs with the same title in the same city, and
 * this function has no way to know that on its own. `resolveFingerprintGroup`
 * is what tells the two cases apart, using the one signal this function
 * cannot see — the board's own id for the posting.
 */
export function jobFingerprint(
  title: string,
  company: string,
  location: string,
  isRemote = false,
): string {
  // SHA-1 here is an identifier, not a security control; 16 hex characters keep ids short.
  const key = jobIdentityKey(title, company, location, isRemote);
  return createHash('sha1').update(key).digest('hex').slice(0, 16);
}

/** URL-safe, stable company key. Same input, same id, across runs and sources. */
const GENERIC_COMPANY_WORDS = new Set([
  'pvt',
  'private',
  'pte',
  'ltd',
  'limited',
  'llp',
  'llc',
  'inc',
  'incorporated',
  'corp',
  'corporation',
  'co',
  'company',
  'gmbh',
  'plc',
  'technologies',
  'technology',
  'solutions',
  'labs',
  'systems',
  'india',
]);

export function companySlug(name: string): string {
  const canonical = canonicalCompany(name);
  const slug = canonical.replace(/\s+/g, '-');
  // Hash rather than slug when the ASCII slug would not identify the
  // company: a name made entirely of generic words ("Pvt Ltd" — the
  // canonical form now keeps those words so identity keys do not collide
  // on ''), or a non-ASCII name whose slug would drop/keep characters
  // outside the URL-safe set and could collide with a different employer
  // sharing its ASCII part ("Acme <Telugu>" vs "Acme").
  const genericOnly =
    canonical.length > 0 && canonical.split(' ').every((word) => GENERIC_COMPANY_WORDS.has(word));
  if (!slug || genericOnly || /[^a-z0-9+&-]/u.test(slug)) {
    return `c-${createHash('sha1').update(name.normalize('NFC').toLowerCase()).digest('hex').slice(0, 10)}`;
  }
  return slug;
}

/* -------------------------------------------------------------------------- */
/* Field normalisation                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Salary, preferring structured numbers over prose.
 *
 * Boards that send `salaryMin`/`salaryMax` have already done the parsing; text
 * is only parsed when there are no numbers to trust. The original wording is
 * always kept, because "12–18 LPA + ESOPs" tells the user something the two
 * numbers do not.
 */
export function normalizeSalary(raw: RawJob): Salary {
  const components = normalizeComponents(raw.compensationComponents);
  // The board's wording is display text; bound it like every other
  // stored field so a pathological payload cannot bloat the row or UI.
  const rawText = boundedText(raw.salaryRaw?.trim() ?? '', 1_000) || null;
  const parsed = parseCompensation(rawText);
  const hasNumbers = isFiniteNumber(raw.salaryMin) || isFiniteNumber(raw.salaryMax);

  if (hasNumbers) {
    const min = isFiniteNumber(raw.salaryMin) ? raw.salaryMin : null;
    const max = isFiniteNumber(raw.salaryMax) ? raw.salaryMax : null;
    // Structured bounds remain authoritative, while the source wording can
    // supply missing currency/period metadata (for example `80,000/month`).
    const period = raw.salaryPeriod ?? parsed.period;
    const currency = normalizeCurrency(raw.salaryCurrency) ?? parsed.currency;
    // Some boards send min and max the wrong way round.
    const lo = min !== null && max !== null ? Math.min(min, max) : min;
    const hi = min !== null && max !== null ? Math.max(min, max) : max;
    return {
      raw: rawText,
      min: lo,
      max: hi,
      currency,
      period,
      annualMin: plausibleAnnual(lo, period),
      annualMax: plausibleAnnual(hi, period),
      ...(components.length ? { components } : {}),
    };
  }

  return {
    raw: rawText,
    min: parsed.min,
    max: parsed.max,
    currency: normalizeCurrency(raw.salaryCurrency) ?? parsed.currency,
    period: parsed.period,
    annualMin: parsed.period === null ? null : parsed.annualMin,
    annualMax: parsed.period === null ? null : parsed.annualMax,
    ...(components.length ? { components } : {}),
  };
}

/** Normalize source currency codes before strict matching compares them. */
function normalizeCurrency(value: string | undefined): string | null {
  const code = value?.trim().toUpperCase();
  return code && /^[A-Z]{3}$/.test(code) ? code : null;
}

type SalaryComponent = NonNullable<Salary['components']>[number];

/**
 * Compensation components at the same boundary as the salary itself: a board
 * value that cannot be read as stated is dropped rather than repaired into a
 * different figure. Non-finite or negative bounds are not pay, a percentage
 * component carries no currency or period, currency codes are normalised like
 * the salary currency, reversed bounds are ordered like the salary bounds,
 * and the list is capped at the schema maximum so a board cannot push an
 * unbounded component list into storage or the interface.
 */
function normalizeComponents(components: RawJob['compensationComponents']): SalaryComponent[] {
  const bound = (value: number | null): number | null =>
    value !== null && Number.isFinite(value) && value >= 0 ? value : null;
  return (components ?? []).slice(0, 20).map((component) => {
    const percent = component.unit === 'percent';
    const min = bound(component.min);
    const max = bound(component.max);
    return {
      kind: component.kind,
      min: min !== null && max !== null ? Math.min(min, max) : min,
      max: min !== null && max !== null ? Math.max(min, max) : max,
      currency: percent ? null : normalizeCurrency(component.currency ?? undefined),
      period: percent ? null : component.period,
      ...(percent ? { unit: 'percent' as const } : {}),
      ...(component.raw !== undefined
        ? { raw: component.raw === null ? null : boundedText(component.raw, 500) }
        : {}),
    };
  });
}

/** Above this a yearly figure is a board error (a figure in the wrong unit or a corrupted number), not pay. */
const MAX_PLAUSIBLE_ANNUAL = 1e10;

/**
 * The annualised figure, or null when it is not plausible. A board that sends 1e300 an hour must not produce a
 * finite but absurd annual figure, so it is left unknown (S1-F026), in keeping with "never invent".
 */
function plausibleAnnual(amount: number | null, period: Salary['period']): number | null {
  if (amount === null || period === null) return null;
  const annual = toAnnual(amount, period);
  return Number.isFinite(annual) && annual > 0 && annual <= MAX_PLAUSIBLE_ANNUAL ? annual : null;
}

/** Tidy a location string, or say "Remote" when that is all we know. */
export function normalizeLocation(location: string | undefined, isRemote: boolean): string {
  // Runs of whitespace are collapsed before the separators are rewritten, so the pattern cannot backtrack over
  // them (S1-F025). The result is the same: `collapse` removes any spacing that is left over.
  const cleaned = collapse(
    (location ?? '').replace(/\s+/g, ' ').replace(/ ?[,|/] ?/g, ', '),
  ).replace(/^,\s*|,\s*$/g, '');
  if (cleaned) return titleCaseLocation(cleaned);
  return isRemote ? 'Remote' : 'Location not stated';
}

/** Re-case a location only when it is all upper or all lower case. */
function titleCaseLocation(value: string): string {
  // Only fix strings that are shouting or whispering; "Bengaluru, KA" is
  // already correct and re-casing it would turn "KA" into "Ka".
  if (value !== value.toUpperCase() && value !== value.toLowerCase()) return value;
  return value.replace(/\b[a-z]+/gi, (word) =>
    word.length <= 2 ? word.toUpperCase() : word[0]!.toUpperCase() + word.slice(1).toLowerCase(),
  );
}

/**
 * An ISO timestamp, or null.
 *
 * Boards send epoch seconds, epoch milliseconds, ISO strings and their own
 * formats. A date in the future is a board bug (or a timezone artefact); it is
 * clamped to now rather than dropped, so the listing still sorts as fresh
 * instead of vanishing from a recency filter.
 */
export function normalizeDate(
  input: string | number | undefined | null,
  now = Date.now(),
): string | null {
  if (input === undefined || input === null || input === '') return null;

  let ms: number;
  if (typeof input === 'number') {
    // Below 1e12 a number is epoch seconds (1e12 ms is September 2001); at or above it, epoch milliseconds.
    ms = input < 1e12 ? input * 1000 : input;
  } else if (/^\d{9,13}$/.test(input.trim())) {
    const digits = Number(input.trim());
    ms = digits < 1e12 ? digits * 1000 : digits;
  } else {
    // Date.parse can roll an impossible ISO calendar day into the next
    // month. Validate the source day before applying any UTC offset.
    const calendar = /^(\d{4})-(\d{2})-(\d{2})(?=$|[Tt\s])/.exec(input.trim());
    if (calendar) {
      const dateOnly = new Date(calendar[0]);
      if (!Number.isFinite(dateOnly.getTime()) || !dateOnly.toISOString().startsWith(calendar[0])) {
        return null;
      }
    }
    ms = Date.parse(input);
  }

  if (!Number.isFinite(ms)) return null;
  // Before 1990 is a parse artefact, not a job posting.
  if (ms < 631_152_000_000) return null;
  const at = Number.isFinite(now) ? now : Date.now();
  return new Date(Math.min(ms, at)).toISOString();
}

/**
 * An absolute https URL, or null. Relative and `javascript:` links are dropped, and
 * `http:` is upgraded to `https:` because downstream link schemas refuse a downgrade.
 */
export function normalizeUrl(input: string | undefined | null): string | null {
  const value = input?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    url.protocol = 'https:';
    const normalized = url.toString();
    // Downstream link schemas cap links at 4096 chars. An over-long
    // optional link (company website, apply URL) drops to null/fallback
    // here instead of failing validation for the whole collection run.
    return normalized.length <= 4096 ? normalized : null;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Deduplication                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Collapse the same opening seen through several sources into one lead, keeping
 * the most informative copy.
 *
 * "Most informative" is ordered deliberately: a full description outranks
 * everything, because it is what lets the job score above the low-confidence
 * ceiling at all. After that, a disclosed salary, then a longer description,
 * then an ATS source — an ATS link applies directly, while an aggregator link
 * usually bounces through a redirect that may already be dead.
 *
 * A shared fingerprint only says two postings *might* be the same opening —
 * title, company and city are not an identity, they are a resemblance. See
 * `resolveFingerprintGroup` for how a genuine collision is told apart from a
 * coincidence. The optional observer sees only members of each resolved group.
 */
export function dedupeJobs(
  jobs: readonly Job[],
  onGroup?: (job: Job, members: readonly Job[]) => void,
): Job[] {
  const groups = new Map<string, Job[]>();
  for (const job of collapseExactSourceRevisions(jobs)) {
    const list = groups.get(job.fingerprint);
    if (list) list.push(job);
    else groups.set(job.fingerprint, [job]);
  }
  const result: Job[] = [];
  for (const group of groups.values()) result.push(...resolveFingerprintGroup(group, onGroup));
  return result;
}

// Repeated observations of the very same source record may have different titles or
// locations. Require its full source URL as well as its provider-local ID so an ID
// reused by another tenant does not collapse distinct postings.
function collapseExactSourceRevisions(jobs: readonly Job[]): Job[] {
  const revisions = new Map<string, Job[]>();
  const remaining: Job[] = [];
  for (const job of jobs) {
    if (!job.sourceJobId.trim()) {
      remaining.push(job);
      continue;
    }
    const key = JSON.stringify([job.source, job.sourceJobId, job.sourceUrl]);
    const matches = revisions.get(key);
    if (matches) matches.push(job);
    else revisions.set(key, [job]);
  }
  for (const matches of revisions.values()) {
    if (
      new Set(matches.map((job) => job.fingerprint)).size === 1 ||
      new Set(matches.map((job) => job.company.id)).size > 1 ||
      hasConflictingRoleDetails(matches)
    ) {
      remaining.push(...matches);
      continue;
    }
    // Same-time records do not establish which title is current. Prefer the richer
    // observation, then use a stable content tie-break, never arrival order.
    const [latest, ...other] = [...matches].sort(
      (a, b) =>
        b.lastSeenAt.localeCompare(a.lastSeenAt) ||
        richness(b) - richness(a) ||
        a.fingerprint.localeCompare(b.fingerprint) ||
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
    );
    if (!latest) continue;
    remaining.push({
      ...latest,
      firstSeenAt: other.reduce(
        (first, job) => earlier(first, job.firstSeenAt),
        latest.firstSeenAt,
      ),
    });
  }
  return remaining;
}

/**
 * A board's own id is authoritative for what *that board* considers one
 * posting. So the fingerprint collision is resolved by first collapsing exact
 * re-fetches of the same (source, sourceJobId) — always the same posting —
 * and only then asking whether the result is safe to merge further:
 *
 *  - If every contributing source appears at most once, this is the ordinary
 *    "same role, several boards" case the fingerprint exists to catch, and the
 *    group collapses to one lead as before.
 *  - If one source reports *more than one* distinct id under this fingerprint,
 *    that source has just told us, directly, that these are different reqs —
 *    two openings sharing a title, company and city, which is exactly what a
 *    fingerprint built only from those three fields cannot tell apart on its
 *    own. Merging any of them would silently drop a real opening, so none of
 *    them are merged: every distinct posting in the group keeps its own
 *    identity, one that does not depend on what else happened to be collected
 *    alongside it in this particular run.
 *
 * A three-way case — two postings from one source plus an unrelated one from
 * another — is deliberately never guessed at: there is no signal saying which
 * of the two the third belongs with, so all three stay apart rather than risk
 * merging the wrong pair (see docs/KNOWN-LIMITATIONS.md).
 *
 * Boundary this does not close: disambiguation only fires when *one* source
 * demonstrates multiplicity. If two genuinely different reqs at the same
 * company and city are each visible through a *different* single-appearing
 * source — role A only ever seen via one board, role B only ever seen via
 * another — no source ever proves there are two, and they still merge into
 * one lead. See docs/KNOWN-LIMITATIONS.md ("Job identity disambiguation only
 * fires when one source proves multiplicity").
 */
function resolveFingerprintGroup(
  jobs: readonly Job[],
  onGroup?: (job: Job, members: readonly Job[]) => void,
): Job[] {
  const clusters = new Map<string, Job[]>();
  for (const job of jobs) {
    const key = `${job.source}:${job.sourceJobId}`;
    const list = clusters.get(key);
    if (list) list.push(job);
    else clusters.set(key, [job]);
  }
  const membersByRepresentative = new Map<Job, Job[]>();
  const merged = [...clusters.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, list]) => {
      const representative = list.reduce(mergeDuplicates);
      membersByRepresentative.set(representative, list);
      return representative;
    });
  const emit = (job: Job, group: readonly Job[]): Job => {
    if (onGroup) {
      onGroup(
        job,
        group.flatMap((member) => membersByRepresentative.get(member) ?? [member]),
      );
    }
    return job;
  };
  if (merged.length === 1) return merged.map((job) => emit(job, [job]));

  const sourcesSeen = new Set<string>();
  let split = false;
  for (const job of merged) {
    if (sourcesSeen.has(job.source)) split = true;
    sourcesSeen.add(job.source);
  }
  if (split) return merged.map((job) => emit(disambiguateFingerprint(job), [job]));

  // A title/company/location resemblance is not enough to merge postings when
  // their explicit role details contradict each other. This check is
  // intentionally one-way: missing or compatible details do not block a
  // cross-source merge. Partitioning prevents one conflicting pair from
  // forcing compatible listings in the same fingerprint group apart.
  if (hasConflictingRoleDetails(merged)) {
    const compatibleGroups = partitionCompatibleJobs(merged);
    return compatibleGroups.map((group, index) => {
      const combined = group.reduce(mergeDuplicates);
      // The first compatible group is chosen deterministically from sorted
      // source ids; other groups need distinct stable fingerprints.
      return emit(index === 0 ? combined : disambiguateFingerprint(combined), group);
    });
  }

  return [emit(merged.reduce(mergeDuplicates), merged)];
}

/**
 * Two annual salary ranges in one currency conflict only when they are
 * strongly disjoint: the lower range tops out below 70% of where the
 * higher starts. Boards report the same opening's pay with real variance
 * (base versus total, rounded bands), so merely disjoint ranges still
 * merge; a range that ends far below where another begins is two
 * different requisitions wearing one title.
 */
function salaryRangesConflict(
  a: { min: number; max: number },
  b: { min: number; max: number },
): boolean {
  const [lower, higher] = a.max <= b.max ? [a, b] : [b, a];
  return lower.max < higher.min * 0.7;
}

function annualSalaryRange(job: Job): { currency: string; min: number; max: number } | null {
  // Currency codes compare case-insensitively everywhere else; a legacy
  // lowercase 'inr' must still conflict with an 'INR' range, or two
  // different requisitions merge on a casing difference. Invalid bounds
  // are unknown, never a range that conflicts (or fails to).
  const currency = job.salary.currency?.trim().toUpperCase() || null;
  const bound = (value: number | null) =>
    value !== null && Number.isFinite(value) && value > 0 ? value : null;
  const annualMin = bound(job.salary.annualMin);
  const annualMax = bound(job.salary.annualMax);
  if (!currency || (annualMin === null && annualMax === null)) return null;
  return {
    currency,
    min: Math.min(annualMin ?? annualMax!, annualMax ?? annualMin!),
    max: Math.max(annualMin ?? annualMax!, annualMax ?? annualMin!),
  };
}

function hasConflictingRoleDetails(jobs: readonly Job[]): boolean {
  const employmentTypes = new Set(
    jobs.flatMap((job) => (job.employmentType ? [job.employmentType] : [])),
  );
  if (employmentTypes.size > 1) return true;

  const salaryRanges = jobs.flatMap((job) => {
    const range = annualSalaryRange(job);
    return range ? [range] : [];
  });
  for (let i = 0; i < salaryRanges.length; i += 1) {
    for (let j = i + 1; j < salaryRanges.length; j += 1) {
      const a = salaryRanges[i]!;
      const b = salaryRanges[j]!;
      if (a.currency === b.currency && salaryRangesConflict(a, b)) return true;
    }
  }

  // Intervals on a line have a shared intersection unless the greatest lower
  // bound exceeds the least upper bound. Unknown bounds stay unbounded.
  let greatestMinimum = Number.NEGATIVE_INFINITY;
  let leastMaximum = Number.POSITIVE_INFINITY;
  for (const job of jobs) {
    if (job.requiredYears.min !== null) {
      greatestMinimum = Math.max(greatestMinimum, job.requiredYears.min);
    }
    if (job.requiredYears.max !== null) {
      leastMaximum = Math.min(leastMaximum, job.requiredYears.max);
    }
    if (greatestMinimum > leastMaximum) return true;
  }
  return false;
}

function partitionCompatibleJobs(jobs: readonly Job[]): Job[][] {
  const ordered = [...jobs].sort((left, right) =>
    `${left.source}:${left.sourceJobId}`.localeCompare(`${right.source}:${right.sourceJobId}`),
  );
  const groups: Array<{
    jobs: Job[];
    employmentType: Job['employmentType'];
    greatestMinimum: number;
    leastMaximum: number;
    salaryRanges: { currency: string; min: number; max: number }[];
  }> = [];

  for (const job of ordered) {
    const minimum = job.requiredYears.min ?? Number.NEGATIVE_INFINITY;
    const maximum = job.requiredYears.max ?? Number.POSITIVE_INFINITY;
    const salary = annualSalaryRange(job);
    const group = groups.find((candidate) => {
      const typeCompatible =
        !candidate.employmentType ||
        !job.employmentType ||
        candidate.employmentType === job.employmentType;
      const salaryCompatible =
        !salary ||
        candidate.salaryRanges.every(
          (range) => range.currency !== salary.currency || !salaryRangesConflict(range, salary),
        );
      return (
        typeCompatible &&
        salaryCompatible &&
        Math.max(candidate.greatestMinimum, minimum) <= Math.min(candidate.leastMaximum, maximum)
      );
    });

    if (group) {
      group.jobs.push(job);
      group.employmentType ??= job.employmentType;
      group.greatestMinimum = Math.max(group.greatestMinimum, minimum);
      group.leastMaximum = Math.min(group.leastMaximum, maximum);
      if (salary) group.salaryRanges.push(salary);
    } else {
      groups.push({
        jobs: [job],
        employmentType: job.employmentType,
        greatestMinimum: minimum,
        leastMaximum: maximum,
        salaryRanges: salary ? [salary] : [],
      });
    }
  }
  return groups.map((group) => group.jobs);
}

/**
 * A stable identity for a posting once a source has shown its fingerprint is
 * not unique. Derived only from the posting's own fields — never from what
 * else is present in a given run — so the same real opening keeps the same
 * identity in every future run, split or not.
 */
function disambiguateFingerprint(job: Job): Job {
  const id = createHash('sha1')
    .update(`${job.fingerprint}|${job.source}|${job.sourceJobId}`)
    .digest('hex')
    .slice(0, 16);
  return { ...job, id, fingerprint: id };
}

/** Tie-break weight per source in `richness`: ATS boards above feeds, feeds above aggregators and scrapers. */
const SOURCE_RANK: Record<string, number> = {
  greenhouse: 5,
  lever: 5,
  ashby: 5,
  workable: 5,
  smartrecruiters: 5,
  recruitee: 5,
  remotive: 3,
  himalayas: 3,
  remoteok: 3,
  adzuna: 2,
  jooble: 2,
  jsearch: 2,
  linkedin: 1,
  naukri: 1,
  indeed: 1,
  foundit: 1,
  cutshort: 1,
};

/**
 * Pick the better of two copies, then backfill the winner from the loser — a
 * scraped duplicate often carries the salary the ATS payload omitted, and there
 * is no reason to throw that away just because its description was thinner.
 */
export function mergeDuplicates(a: Job, b: Job): Job {
  const winner = richness(b) > richness(a) ? b : a;
  const other = winner === a ? b : a;

  return {
    ...winner,
    company: {
      ...winner.company,
      website: winner.company.website ?? other.company.website,
      careersUrl: winner.company.careersUrl ?? other.company.careersUrl,
      atsPortalUrl: winner.company.atsPortalUrl ?? other.company.atsPortalUrl,
      careersEmail: winner.company.careersEmail ?? other.company.careersEmail,
    },
    salary: mergeSalary(winner.salary, other.salary),
    // Freshest stated date wins: the richer copy is not necessarily the
    // newest sighting, and recency must not be understated by merge order.
    postedAt:
      winner.postedAt && other.postedAt
        ? later(winner.postedAt, other.postedAt)
        : (winner.postedAt ?? other.postedAt),
    sourcePublisher: winner.sourcePublisher ?? other.sourcePublisher,
    employmentType: winner.employmentType ?? other.employmentType,
    isRemote: winner.isRemote || other.isRemote,
    techStack: [...new Set([...winner.techStack, ...other.techStack])],
    // Never combine bounds across copies into a band neither stated
    // (winner 5+ plus other up-to-3 would fabricate an inverted 5-3 ask),
    // the same rule mergeSalary applies to pay ranges.
    requiredYears:
      winner.requiredYears.min !== null || winner.requiredYears.max !== null
        ? winner.requiredYears
        : other.requiredYears,
    firstSeenAt: earlier(winner.firstSeenAt, other.firstSeenAt),
    lastSeenAt: later(winner.lastSeenAt, other.lastSeenAt),
  };
}

/** Ranking used to pick the winner of two duplicates; each term has a fixed weight, with full description dominating. */
function richness(job: Job): number {
  let score = 0;
  if (job.hasFullDescription) score += 1000;
  if (hasSalary(job.salary)) score += 200;
  else if (hasStatedSalary(job.salary)) score += 50;
  score += Math.min(job.descriptionText.length / 100, 100);
  score += SOURCE_RANK[job.source] ?? 0;
  return score;
}

/** True when the salary has at least one annual figure. */
function hasSalary(salary: Salary): boolean {
  return salary.annualMin !== null || salary.annualMax !== null;
}

/** True when the source stated any pay at all: figures, components or wording. */
function hasStatedSalary(salary: Salary): boolean {
  return (
    hasSalary(salary) ||
    salary.min !== null ||
    salary.max !== null ||
    (salary.components?.length ?? 0) > 0 ||
    salary.raw !== null
  );
}

/**
 * Merge two copies' pay without throwing stated facts away. The copy with
 * an annual figure supplies the headline range (the winner's when both
 * have one, since the winner already won on richness/source rank); a copy
 * with only components (bonus/equity) or only stated wording still
 * contributes those when the headline copy omitted them. Components are
 * unioned with exact duplicates removed — each carries its own currency
 * or percent unit, so nothing is converted or summed — and capped at the
 * schema maximum. Bounds are never combined across copies into a range
 * neither source stated.
 */
function mergeSalary(winner: Salary, other: Salary): Salary {
  const base = hasSalary(winner)
    ? winner
    : hasSalary(other)
      ? other
      : hasStatedSalary(winner)
        ? winner
        : other;
  const rest = base === winner ? other : winner;
  const seen = new Set<string>();
  const components = [...(base.components ?? []), ...(rest.components ?? [])]
    .filter((component) => {
      const key = JSON.stringify(component);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 20);
  return {
    ...base,
    // Wording that only described components must not become the headline
    // salary text of a range it never stated.
    raw:
      base.raw ??
      (hasSalary(base) && !hasSalary(rest) && rest.min === null && rest.max === null
        ? null
        : rest.raw),
    ...(components.length ? { components } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

/** Collapse whitespace runs to single spaces and trim. */
function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** At most `max` code points, never splitting a surrogate pair. */
function boundedText(value: string, max: number): string {
  if (value.length <= max) return value;
  return [...value].slice(0, max).join('').trimEnd();
}

/**
 * The board's own id within the storage cap. An empty id falls back to
 * the fingerprint (storage requires a non-empty id; the fingerprint is
 * this posting's stable identity). An over-long id keeps a hash suffix
 * so two ids sharing a long prefix stay distinct postings instead of
 * collapsing into one dedupe cluster on the truncated prefix.
 */
function boundedSourceJobId(value: string, fingerprint: string): string {
  const id = value.trim();
  if (!id) return fingerprint;
  if (id.length <= 256) return id;
  const suffix = createHash('sha1').update(id).digest('hex').slice(0, 16);
  return `${boundedText(id, 239)}-${suffix}`;
}

/** True for a positive finite number; zero is treated as "not provided". */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** The earlier of two ISO timestamps. */
function earlier(a: string, b: string): string {
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

/** The later of two ISO timestamps. */
function later(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/** One-line description of a job, for run logs. */
export function describeJob(job: Job): string {
  return snippet(`${job.title} · ${job.company.name} · ${job.location}`, 120);
}

/* -------------------------------------------------------------------------- */
/* Board vocabulary                                                           */
/* -------------------------------------------------------------------------- */

/**
 * The next two functions translate a board's spelling of a value into the app's.
 * They live here rather than beside the ATS adapters because the remote feeds
 * need them just as much — Himalayas writes "Full Time" and "annual" — and a
 * second copy is how the two families would drift apart.
 */

/**
 * Read an employment type out of whatever the board called it.
 *
 * The six ATSs write the same five types in five different casings —
 * `FullTime`, `full_time`, `Full-time`, `fulltime` — and the shared detector
 * only recognises prose. Normalising first means one detector serves all of
 * them instead of each adapter carrying its own lookup table.
 */
export function employmentTypeFrom(raw: string | null | undefined): EmploymentType | null {
  if (!raw) return null;
  const spaced = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b(full|part)\s*time\b/gi, '$1-time')
    .trim();
  // Board vocabulary only: a bare "Contract"/"contractor"/"freelance" label
  // is an employment type, even though the prose detector deliberately
  // requires "contract role/basis" so "smart contract" never gates a role.
  if (/^(?:contract|contractor|freelance)$/i.test(spaced.trim())) return 'contract';
  return detectEmploymentType(spaced);
}

/**
 * Read a pay period out of whatever the board called it.
 *
 * Each ATS spells the same five periods differently — Lever writes
 * `per-year-salary`, Ashby writes `1 YEAR`, Recruitee writes `yearly` — and the
 * cost of getting it wrong is a 2080× error in the annualised figure the user
 * compares against their expected CTC. An unrecognised interval returns null,
 * so the amount stays stated-but-not-annualised rather than being scaled by
 * guesswork. That includes intervals the salary shape cannot annualise
 * honestly — biweekly, semi-monthly, fortnightly, quarterly: reading
 * "biweekly" as weekly (or "semi-monthly" as monthly) on a substring match
 * doubles the annual figure, the same rule `parseCompensation` applies to
 * free text. An interval naming two different periods is likewise unknown.
 */
export function periodFrom(interval: string | null | undefined): Salary['period'] {
  const value = (interval ?? '').toLowerCase().replace(/[_-]+/g, ' ');
  if (!value.trim()) return null;
  if (
    /\bbi\s?weekly\b|\bsemi\s?monthly\b|\bhalf\s?monthly\b|\bfortnight(?:ly)?\b|\bquarter(?:ly)?\b|\bevery\s+(?:two|\d+)\s+weeks\b|\b\d+\s+weeks?\b|\btwice\s+(?:(?:a|per)\s+month|monthly)\b/.test(
      value,
    )
  ) {
    return null;
  }
  const found = new Set<NonNullable<Salary['period']>>();
  if (/\bhour(?:ly|s)?\b|\bhrs?\b/.test(value)) found.add('hour');
  if (/\bdaily\b|\bdays?\b|\bper\s+diem\b/.test(value)) found.add('day');
  if (/\bweek(?:ly|s)?\b|\bwks?\b/.test(value)) found.add('week');
  if (/\bmonth(?:ly|s)?\b|\bmos?\b|\bper\s+mensem\b/.test(value)) found.add('month');
  if (/\byear(?:ly|s)?\b|\byrs?\b|\bannual(?:ly)?\b|\bannum\b|\bp\.?\s?a\.?\b/.test(value)) {
    found.add('year');
  }
  return found.size === 1 ? [...found][0]! : null;
}

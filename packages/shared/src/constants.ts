/**
 * Enumerations and tunable constants shared by the API, the matching engine and
 * the web client. Keeping them here means a new job source or lead status is
 * added in exactly one place.
 */

/** Loopback port the API listens on; the web rewrite, the API entry point and the browser checks all use it. */
export const API_PORT = 5390;

/** Job sources, grouped by how they are reached. */
export const ATS_SOURCES = [
  'greenhouse',
  'lever',
  'ashby',
  'workable',
  'smartrecruiters',
  'recruitee',
] as const;

/** Aggregators that require a (free) API key. */
export const API_SOURCES = ['adzuna', 'jooble', 'jsearch'] as const;

/** Remote-first boards, no key required. */
export const REMOTE_SOURCES = ['remotive', 'remoteok', 'himalayas'] as const;

/** Browser-driven scrapers of public pages. Opt-in only — see ENABLE_SCRAPERS. */
export const SCRAPE_SOURCES = ['linkedin', 'naukri', 'indeed', 'foundit', 'cutshort'] as const;

/** Every known source id, including Gmail and Outlook alerts; the single list that source validation uses. */
export const ALL_SOURCES = [
  ...ATS_SOURCES,
  ...API_SOURCES,
  ...REMOTE_SOURCES,
  ...SCRAPE_SOURCES,
  'gmail',
  'outlook',
] as const;

export type AtsSource = (typeof ATS_SOURCES)[number];
export type ApiSource = (typeof API_SOURCES)[number];
export type RemoteSource = (typeof REMOTE_SOURCES)[number];
export type ScrapeSource = (typeof SCRAPE_SOURCES)[number];
export type SourceId = (typeof ALL_SOURCES)[number];

/** Human-readable labels for the UI. */
export const SOURCE_LABELS: Record<SourceId, string> = {
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workable: 'Workable',
  smartrecruiters: 'SmartRecruiters',
  recruitee: 'Recruitee',
  adzuna: 'Adzuna',
  jooble: 'Jooble',
  jsearch: 'JSearch',
  remotive: 'Remotive',
  remoteok: 'RemoteOK',
  himalayas: 'Himalayas',
  linkedin: 'LinkedIn',
  naukri: 'Naukri',
  indeed: 'Indeed',
  foundit: 'Foundit',
  cutshort: 'Cutshort',
  gmail: 'Gmail job alerts',
  outlook: 'Outlook job alerts',
};

/** Pipeline states a saved lead moves through; `dismissed` hides it without deleting it. */
export const LEAD_STATUSES = [
  'new',
  'saved',
  'applied',
  'interviewing',
  'rejected',
  'dismissed',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Lifecycle of a search run; `completed`, `failed` and `cancelled` are terminal. */
export const RUN_STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** Employment types a job or a candidate preference can name. */
export const EMPLOYMENT_TYPES = [
  'fulltime',
  'parttime',
  'contract',
  'internship',
  'temporary',
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

/**
 * Seniority ladder. Used both to read a level out of a job title and to compare
 * it against the candidate's target level.
 */
export const SENIORITY_LEVELS = {
  intern: 0,
  junior: 1,
  mid: 2,
  senior: 3,
  staff: 4,
  principal: 5,
} as const;
export type SeniorityLabel = keyof typeof SENIORITY_LEVELS;

/**
 * Weights for the match dimensions. They sum to 1.0, so the final score stays a
 * genuine 0..1 percentage. Exported so the UI can render the same breakdown the
 * engine used rather than duplicating the numbers.
 */
export const MATCH_WEIGHTS = {
  skills: 0.36,
  title: 0.13,
  seniority: 0.12,
  experience: 0.09,
  education: 0.05,
  location: 0.09,
  industry: 0.05,
  compensation: 0.07,
  recency: 0.04,
} as const;

export type MatchDimension = keyof typeof MATCH_WEIGHTS;

/**
 * Independent version for the weight set (7.11). Bump this and append a
 * history entry whenever any weight changes; stored matches already record
 * the scoring version, and this registry pins which weights that version
 * used so an old breakdown can always be explained. Changing weights does
 * not silently rescore stored results: recompute happens on profile change
 * (7.12) or the next search.
 */
export const MATCH_WEIGHTS_VERSION = 'weights-v8';

export const MATCH_WEIGHT_HISTORY = [
  {
    weightsVersion: 'weights-v3',
    scoringVersion: 'deterministic-v3',
    weights: MATCH_WEIGHTS,
    note: 'Nine dimensions including education and industry at 0.05 each; skills remain the dominant signal.',
  },
  {
    weightsVersion: 'weights-v4',
    scoringVersion: 'deterministic-v4',
    weights: MATCH_WEIGHTS,
    note: 'Same weights; work mode is remote/hybrid/onsite/unknown and an unstated work mode no longer hard-excludes remote-only candidates.',
  },
  {
    weightsVersion: 'weights-v5',
    scoringVersion: 'deterministic-v5',
    weights: MATCH_WEIGHTS,
    note: 'Same weights; location dimension now caps for stated work-authorisation, exclusion, timezone-overlap and city-level eligibility rules in the posting.',
  },
  {
    weightsVersion: 'weights-v6',
    scoringVersion: 'deterministic-v6',
    weights: MATCH_WEIGHTS,
    note: 'Same weights; a known home city narrows timezone eligibility to that city offset range instead of the whole multi-zone country range.',
  },
  {
    weightsVersion: 'weights-v7',
    scoringVersion: 'deterministic-v7',
    weights: MATCH_WEIGHTS,
    note: 'Same weights; a known home state/province narrows timezone eligibility to that subdivision offset range (city still takes precedence), and a bare state/province name resolves its country.',
  },
  {
    weightsVersion: 'weights-v8',
    scoringVersion: 'deterministic-v8',
    weights: MATCH_WEIGHTS,
    note: 'Same weights; subdivision timezone narrowing extends to Mexico, Brazil and Indonesia state/province names.',
  },
] as const;

/** Weights in force for a scoring version, or null when unknown (never guessed). */
export function matchWeightsForScoringVersion(scoringVersion: string | null) {
  if (!scoringVersion) return null;
  return (
    MATCH_WEIGHT_HISTORY.find((entry) => entry.scoringVersion === scoringVersion)?.weights ?? null
  );
}

/** Display names for each match dimension, keyed the same way as {@link MATCH_WEIGHTS}. */
export const MATCH_DIMENSION_LABELS: Record<MatchDimension, string> = {
  skills: 'Skills',
  title: 'Role title',
  seniority: 'Seniority',
  experience: 'Experience',
  education: 'Education',
  location: 'Location',
  industry: 'Industry fit',
  compensation: 'Compensation',
  recency: 'Freshness',
};

/**
 * A listing we only have a title and a short snippet for cannot honestly claim a
 * high match, so its score is capped here. Crossing the default 85% threshold
 * therefore always implies the full job description was actually read.
 */
export const LOW_CONFIDENCE_SCORE_CEILING = 0.8;

/**
 * Sources whose API returns a truncated snippet instead of the job description.
 *
 * Not a scoring input — the engine decides confidence per job, from the text it
 * actually received, because a source that usually sends a full description will
 * occasionally send an empty one. This list is the *advance* warning: it lets
 * the search screen say that a source's leads are capped at
 * {@link LOW_CONFIDENCE_SCORE_CEILING} before the run starts, rather than
 * leaving the user to work it out from results that never cross their
 * threshold.
 *
 * Jooble, Gmail alerts and Outlook alerts qualify. Adzuna and JSearch are excluded deliberately:
 * both return a real description most of the time and a snippet occasionally,
 * which is a per-job fact, not a per-source one.
 */
export const SNIPPET_ONLY_SOURCES: readonly SourceId[] = ['jooble', 'gmail', 'outlook'];

/** Default match threshold, as a fraction. The UI exposes this as a slider. */
export const DEFAULT_MATCH_THRESHOLD = 0.85;

/** Only consider listings posted within this many days by default. */
export const DEFAULT_SEARCH_DAYS = 30;

/** Default cap on jobs kept per run. */
export const DEFAULT_MAX_RESULTS = 200;

// Resume size and accepted formats are defined once, in packages/core/src/storage.ts (maximumResumeBytes,
// 5 MiB) and the resume schema. The 10 MiB constant that used to live here contradicted the server and had no
// consumer, so it was removed (S1-F019).

/**
 * Education levels used by matching (7.04). Level only: institution, field and
 * raw profile text never enter a matching snapshot or score reason.
 */
export const EDUCATION_LEVELS = [
  'secondary',
  'diploma',
  'bachelor',
  'master',
  'doctorate',
] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

/** Industries a candidate may prefer (7.06); at most 12 may be selected. */
export const INDUSTRIES = [
  'technology',
  'finance',
  'healthcare',
  'education',
  'retail-ecommerce',
  'manufacturing',
  'logistics',
  'media-entertainment',
  'government-public',
  'energy-utilities',
  'real-estate-construction',
  'hospitality-travel',
  'agriculture-food',
  'legal-professional',
  'nonprofit-social',
  'telecommunications',
] as const;
export type Industry = (typeof INDUSTRIES)[number];

export const INDUSTRY_LABELS: Record<Industry, string> = {
  technology: 'Technology',
  finance: 'Finance & banking',
  healthcare: 'Healthcare',
  education: 'Education',
  'retail-ecommerce': 'Retail & e-commerce',
  manufacturing: 'Manufacturing',
  logistics: 'Logistics & supply chain',
  'media-entertainment': 'Media & entertainment',
  'government-public': 'Government & public sector',
  'energy-utilities': 'Energy & utilities',
  'real-estate-construction': 'Real estate & construction',
  'hospitality-travel': 'Hospitality & travel',
  'agriculture-food': 'Agriculture & food',
  'legal-professional': 'Legal & professional services',
  'nonprofit-social': 'Nonprofit & social impact',
  telecommunications: 'Telecommunications',
};

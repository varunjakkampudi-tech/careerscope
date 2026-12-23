/**
 * Turning nine dimension scores into one number, with the gates and clamps that
 * make that number mean something. Uses `demands.ts` and `dimensions.ts`.
 *
 * Three rules keep the headline honest:
 *   1. Hard eligibility gives a listing zero and says why, rather than letting
 *      a disqualifying detail get averaged away by eight good dimensions. The
 *      listing remains visible; eligibility is advice, not a discovery filter.
 *   2. A listing whose description was never fetched is capped, so crossing the
 *      user's threshold always implies the JD was actually read.
 *   3. The full breakdown ships with every lead, so any score can be audited.
 */

import {
  LOW_CONFIDENCE_SCORE_CEILING,
  MATCH_WEIGHTS,
  type CandidateContext,
  type Job,
  type JobDemands,
  type MatchBreakdown,
  type MatchDimension,
  type MatchDimensions,
  type MatchDimensionScore,
  matchesExcludedKeyword,
} from '@careerscope/shared';
import { detectWorkMode, extractDemands } from './demands.js';
import {
  clamp01,
  scoreCompensation,
  scoreEducation,
  scoreExperience,
  scoreIndustry,
  scoreLocation,
  scoreRecency,
  scoreSeniority,
  scoreSkills,
  scoreTitle,
} from './dimensions.js';

/** Increment when the deterministic scoring rules or weights materially change. */
export const MATCH_SCORING_VERSION = 'deterministic-v4';

/**
 * Below this many characters a "description" is a teaser — a search-results
 * snippet, or a title echoed back at us — and any skill coverage read from it is
 * an accident of what happened to fit in the excerpt.
 */
export const MIN_FULL_DESCRIPTION_CHARS = 400;

/** Optional inputs to `scoreJob`; `now` and `demands` exist so callers and tests stay deterministic. */
export interface ScoreOptions {
  /** Search window in days; recency decays across it. Defaults to 30. */
  windowDays?: number;
  now?: number;
  /** Demands, when the caller has already extracted them for this job. */
  demands?: JobDemands;
}

/** Score one job against one candidate. Pure — no I/O, no clock beyond `now`. */
export function scoreJob(
  job: Job,
  candidate: CandidateContext,
  options: ScoreOptions = {},
): MatchBreakdown {
  const { windowDays = 30, now = Date.now() } = options;

  const flaggedCompany = isFlaggedCompany(job, candidate);
  const gate = hardGate(job, candidate);
  if (gate) return excludedBreakdown(gate, flaggedCompany, candidate.resumeConsidered);

  // Recomputed rather than read off `job.techStack`, because scoring needs the
  // required/preferred weighting that the stored list has already flattened away.
  const demands = options.demands ?? extractDemands(job);

  const skills = scoreSkills(demands, candidate);
  const dimensions: MatchDimensions = {
    skills: skills.dimension,
    title: scoreTitle(job.title, candidate),
    seniority: scoreSeniority(job.title, demands, candidate),
    experience: scoreExperience(demands, candidate),
    education: scoreEducation(job, candidate),
    location: scoreLocation(job, candidate, demands.workMode),
    industry: scoreIndustry(job, candidate),
    compensation: scoreCompensation(job, candidate),
    recency: scoreRecency(job, windowDays, now),
  };

  const heuristicScore = combine(dimensions);
  const confidence = hasReadableDescription(job) ? 'high' : 'low';
  const score = applyConfidenceCeiling(heuristicScore, confidence);
  const resumeSkillSet = new Set(candidate.resumeSkills.map((skill) => skill.toLowerCase()));

  return {
    scoringVersion: MATCH_SCORING_VERSION,
    score,
    heuristicScore,
    dimensions,
    matchedSkills: skills.matched,
    // 7.09 prioritisation: required gaps first, then preferred.
    missingSkills: [...skills.missingRequired, ...skills.missingPreferred],
    matchedRequiredSkills: skills.matchedRequired,
    matchedPreferredSkills: skills.matchedPreferred,
    missingRequiredSkills: skills.missingRequired,
    missingPreferredSkills: skills.missingPreferred,
    confidence,
    excludedReason: null,
    flaggedCompany,
    resumeConsidered: candidate.resumeConsidered,
    // Only the matched skills that actually came from the resume - not every
    // resume skill regardless of whether this job needed it - so the evidence
    // reads as "the resume moved this score", not "here is the whole resume".
    resumeSkills: skills.matched.filter((skill) => resumeSkillSet.has(skill.toLowerCase())),
    ranking: null,
  };
}

/** Weighted mean of the dimensions, rounded to kill float noise in stored JSON. */
export function combine(dimensions: MatchDimensions): number {
  let total = 0;
  let weight = 0;
  for (const key of Object.keys(MATCH_WEIGHTS) as MatchDimension[]) {
    const d = dimensions[key];
    // Legacy/preserved dimensions cross a storage boundary: an invalid
    // score or weight must not poison the headline into NaN (which then
    // fails breakdown validation for the whole run).
    const w = Number.isFinite(d.weight) && d.weight > 0 ? d.weight : 0;
    total += clamp01(d.score) * w;
    weight += w;
  }
  return weight === 0 ? 0 : round4(total / weight);
}

/** Caps a low-confidence score at `LOW_CONFIDENCE_SCORE_CEILING`; high-confidence scores pass through. */
export function applyConfidenceCeiling(score: number, confidence: 'high' | 'low'): number {
  const bounded = clamp01(score);
  return confidence === 'low' ? Math.min(bounded, LOW_CONFIDENCE_SCORE_CEILING) : bounded;
}

/**
 * Whether there is enough description to have scored against. The stored flag is
 * authoritative when a provider set it; the length check catches providers that
 * claim a full description and return two sentences.
 */
export function hasReadableDescription(job: Job): boolean {
  return job.hasFullDescription && job.descriptionText.trim().length >= MIN_FULL_DESCRIPTION_CHARS;
}

/* -------------------------------------------------------------------------- */
/* Gates and flags                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Reasons a listing receives no match score, or null when no hard constraint
 * applies. This does not remove listings from discovery. Kept ahead of scoring
 * so an ineligible job never pays for skill extraction over a full JD.
 */
export function hardGate(job: Job, candidate: CandidateContext): string | null {
  const haystack = `${job.title}\n${job.company.name}\n${job.descriptionText}`.toLowerCase();

  for (const keyword of candidate.excludeKeywords) {
    if (matchesExcludedKeyword(haystack, keyword)) {
      return `Mentions an excluded keyword: "${keyword}"`;
    }
  }

  // Only a stated hybrid/on-site mode gates a remote-only candidate. A
  // posting that never states its work mode is unknown, not ineligible —
  // the same rule the employment-type gate below already follows — and a
  // genuinely remote posting whose board flag was never set is eligible.
  if (candidate.remoteOnly) {
    const workMode = detectWorkMode(
      `${job.title}\n${job.descriptionText}`,
      job.isRemote,
      `${job.title}\n${job.location}`,
    );
    if (workMode === 'hybrid') return 'You asked for remote roles only and this role is hybrid';
    if (workMode === 'onsite') return 'You asked for remote roles only and this role is not remote';
  }

  // A null employment type means the posting never said, which is not a mismatch.
  if (
    job.employmentType !== null &&
    candidate.employmentTypes.length > 0 &&
    !candidate.employmentTypes.includes(job.employmentType)
  ) {
    return `Employment type "${job.employmentType}" is not one you selected`;
  }

  return null;
}

/**
 * The do-not-apply list is a flag, never a gate. The user still wants to see the
 * role — to know the market, or to reconsider — they just don't want it applied
 * to on their behalf.
 */
export function isFlaggedCompany(job: Job, candidate: CandidateContext): boolean {
  const name = companyTokens(job.company.name);
  if (!name) return false;
  return candidate.excludeCompanies.some((excluded) => {
    const value = companyTokens(excluded);
    // Token-boundary containment either way: "Meta" flags "Meta Platforms"
    // (and the reverse) but never "Metabase".
    return value !== '' && (name.includes(value) || value.includes(name));
  });
}

/** Lowercased alphanumeric tokens padded with spaces, so substring tests respect word boundaries. */
function companyTokens(value: string): string {
  const tokens = value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return tokens.length === 0 ? '' : ` ${tokens.join(' ')} `;
}

/* -------------------------------------------------------------------------- */

/** Zero-score result for a gated listing, carrying the reason so the UI can explain it. */
function excludedBreakdown(
  reason: string,
  flaggedCompany: boolean,
  resumeConsidered: boolean,
): MatchBreakdown {
  return {
    scoringVersion: MATCH_SCORING_VERSION,
    score: 0,
    heuristicScore: 0,
    dimensions: notScoredDimensions(),
    matchedSkills: [],
    missingSkills: [],
    matchedRequiredSkills: [],
    matchedPreferredSkills: [],
    missingRequiredSkills: [],
    missingPreferredSkills: [],
    confidence: 'high',
    excludedReason: reason,
    flaggedCompany,
    resumeConsidered,
    resumeSkills: [],
    ranking: null,
  };
}

/** Placeholder dimensions for an excluded lead, so the drawer renders sensibly. */
function notScoredDimensions(): MatchDimensions {
  const blank: MatchDimensionScore = {
    score: 0,
    weight: 0,
    reason: 'Not scored — excluded',
    reasonCode: 'notScoredExcluded',
  };
  return Object.fromEntries(
    (Object.keys(MATCH_WEIGHTS) as MatchDimension[]).map((key) => [
      key,
      { ...blank, weight: MATCH_WEIGHTS[key] },
    ]),
  ) as MatchDimensions;
}

/** Clamp to 0..1 and round to four decimals, which keeps stored JSON stable. */
function round4(value: number): number {
  return Math.round(clamp01(value) * 10_000) / 10_000;
}

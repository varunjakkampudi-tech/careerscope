/**
 * The nine per-dimension scorers (skills, title, seniority, experience,
 * education, location, industry, compensation, recency). Called by
 * `score.ts`; uses `demands.ts`, `seniority.ts`, `education-industry.ts`
 * and `@careerscope/shared`. Education and industry are never hard gates.
 */

import {
  EDUCATION_LEVEL_LABELS,
  EDUCATION_LEVEL_RANK,
  FAMILY_CREDIT,
  INDUSTRY_LABELS,
  MATCH_WEIGHTS,
  METROS,
  citiesOf,
  compensationBreakdown,
  countryOfPlace,
  isCountryOnlyPlace,
  hasStatedComponent,
  constrainEvidenceText,
  distanceKm,
  daysSince,
  normalizeSkill,
  skillFamily,
  skillRarity,
  statedBenefits,
  type CandidateContext,
  type Job,
  type JobDemands,
  type MatchDimensionScore,
  type WorkMode,
} from '@careerscope/shared';
import { detectWorkMode } from './demands.js';
import { candidateSeniority, levelOf, seniorityOf } from './seniority.js';
import { extractEducationRequirement, extractIndustries } from './education-industry.js';

/*
 * Each scorer returns 0..1 plus a one-line reason, which the UI shows on hover.
 */

/**
 * Builds a dimension score. Every dimension scored from candidate data is
 * constructed here, so this is the one boundary where user-typed and
 * resume-derived text converge before becoming stored, renderable evidence.
 */
const dim = (
  key: keyof typeof MATCH_WEIGHTS,
  score: number,
  reason: string,
  // Stable template code plus substitution values, so the UI renders the
  // same explanation in the interface language. `reason` stays the English
  // audit text and the fallback for breakdowns stored before codes existed.
  reasonCode: string,
  reasonParams?: Record<string, string | number>,
): MatchDimensionScore => ({
  score: clamp01(score),
  weight: MATCH_WEIGHTS[key],
  // Constrain at this convergence point rather than at each input:
  // `candidate.titles` unions preferences.titles (trim and non-empty only, no
  // character constraint in the schema) with derived.titles (constrained at
  // extraction), and any future input would be covered too.
  //
  // The only other construction site is `notScoredDimensions` in score.ts,
  // whose `reason` is a fixed literal that takes no input, so it needs no
  // constraint. A new site must come through this function or justify itself
  // the same way.
  //
  // Neutralise, never reject: a reason explains a score, and discarding it
  // would leave a number nobody can audit.
  reason: constrainEvidenceText(reason),
  reasonCode,
  ...(reasonParams
    ? {
        reasonParams: Object.fromEntries(
          Object.entries(reasonParams).map(([name, value]) => [
            name,
            typeof value === 'string' ? constrainEvidenceText(value).slice(0, 160) : value,
          ]),
        ),
      }
    : {}),
});

/** Coerce to 0..1; non-finite input becomes 0. */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/* -------------------------------------------------------------------------- */
/* Skills                                                                     */
/* -------------------------------------------------------------------------- */

/** Skills result: the dimension score plus which demanded skills were matched or missing. */
export interface SkillOutcome {
  dimension: MatchDimensionScore;
  matched: string[];
  missing: string[];
  /** 7.08/7.09: the same lists split by ask weight (required >= 1). */
  matchedRequired: string[];
  matchedPreferred: string[];
  missingRequired: string[];
  missingPreferred: string[];
}

/** Full credit for a skill used in the latest role, near-full for an older one. */
const RECENT_CREDIT = 1;
const HELD_CREDIT = 0.9;
const RELATED_RECENT_CREDIT = 0.5;

/**
 * Coverage of the skills the *job* demands — not of the candidate's whole stack.
 *
 * Each demanded skill contributes `askWeight × rarity`, so a FastAPI requirement
 * moves the needle more than a JavaScript one: everyone lists JavaScript, which
 * makes it weak evidence either way. Credit is graded rather than binary, since
 * Vue experience is real evidence for a React role even though it isn't React.
 */
export function scoreSkills(demands: JobDemands, candidate: CandidateContext): SkillOutcome {
  // Alias spellings are the same skill: a candidate holding "cpp" /
  // "ASP.NET" / "machine_learning" holds C++ / .NET / Machine Learning.
  // Comparing raw lowercased strings scored those demands as missing.
  const skillKey = (skill: string) => lower(normalizeSkill(skill) ?? skill);
  const held = new Set(candidate.skills.map(skillKey));
  const recent = new Set(candidate.recentSkills.map(skillKey));
  // With no dated experience there is no "recent" to speak of, and discounting
  // every skill uniformly would just depress the whole run.
  const recencyKnown = recent.size > 0;

  const heldFamilies = new Map<string, string>();
  for (const skill of candidate.skills) {
    const family = skillFamily(skill);
    if (!family) continue;
    // The best relative decides the credit, not the first listed: with Vue
    // (older) and Angular (recent) both held, a React demand earns the
    // recent-relative credit either way the profile happens to order them.
    const existing = heldFamilies.get(family);
    if (!existing || (recent.has(skillKey(skill)) && !recent.has(skillKey(existing)))) {
      heldFamilies.set(family, skill);
    }
  }

  const matched: string[] = [];
  const missing: string[] = [];
  const matchedRequired: string[] = [];
  const matchedPreferred: string[] = [];
  const missingRequired: string[] = [];
  const missingPreferred: string[] = [];
  const bucket = (
    list: string[],
    required: string[],
    preferred: string[],
    skill: string,
    weight: number,
  ) => {
    list.push(skill);
    (weight >= 1 ? required : preferred).push(skill);
  };
  let earned = 0;
  let possible = 0;

  // One demand per skill at its strongest ask: duplicates (or an invalid
  // weight crossing a storage boundary) must not double-count coverage
  // or poison possible/earned into NaN.
  const demanded = new Map<string, { skill: string; weight: number }>();
  for (const entry of demands.skills) {
    const trimmed = entry.skill.trim();
    if (!trimmed || !Number.isFinite(entry.weight) || entry.weight <= 0) continue;
    // Display spelling stays as demanded; only the comparison key is canonical.
    const skill = trimmed;
    const key = skillKey(skill);
    const prior = demanded.get(key);
    if (!prior || entry.weight > prior.weight) demanded.set(key, { skill, weight: entry.weight });
  }
  for (const { skill, weight } of demanded.values()) {
    const ask = weight * skillRarity(skill);
    possible += ask;

    if (held.has(skillKey(skill))) {
      const credit = !recencyKnown || recent.has(skillKey(skill)) ? RECENT_CREDIT : HELD_CREDIT;
      earned += ask * credit;
      bucket(matched, matchedRequired, matchedPreferred, skill, weight);
      continue;
    }

    const family = skillFamily(skill);
    const relative = family ? heldFamilies.get(family) : undefined;
    if (relative) {
      const credit = recent.has(skillKey(relative)) ? RELATED_RECENT_CREDIT : FAMILY_CREDIT;
      earned += ask * credit;
      // Adjacent, not equivalent — the UI still shows this as a gap to close.
      bucket(missing, missingRequired, missingPreferred, skill, weight);
      continue;
    }

    bucket(missing, missingRequired, missingPreferred, skill, weight);
  }

  if (possible === 0) {
    // A posting with no detectable technology — a recruiter teaser, usually.
    // Neutral rather than zero, and the confidence clamp handles the rest.
    return {
      dimension: dim('skills', 0.5, 'No technologies named in the posting', 'skillsNoneNamed'),
      matched: [],
      missing: [],
      matchedRequired: [],
      matchedPreferred: [],
      missingRequired: [],
      missingPreferred: [],
    };
  }

  const score = earned / possible;
  return {
    dimension: dim(
      'skills',
      score,
      `${matched.length} of ${demanded.size} requested skills, weighted by how rare and how firmly asked`,
      'skillsCoverage',
      { matched: matched.length, total: demanded.size },
    ),
    matched,
    missing,
    matchedRequired,
    matchedPreferred,
    missingRequired,
    missingPreferred,
  };
}

/* -------------------------------------------------------------------------- */
/* Title                                                                      */
/* -------------------------------------------------------------------------- */

/** Words that appear in nearly every title and so carry no signal. */
const TITLE_STOPWORDS = new Set([
  'senior',
  'sr',
  'junior',
  'jr',
  'lead',
  'staff',
  'principal',
  'associate',
  'i',
  'ii',
  'iii',
  'iv',
  'the',
  'a',
  'an',
  'of',
  'and',
  'for',
  'to',
  'in',
  'at',
  'with',
  'remote',
  'hybrid',
  'onsite',
  'contract',
  'fulltime',
  'permanent',
  'urgent',
  'hiring',
  'immediate',
  'joiner',
  'joiners',
]);

/** Role families, so "SDE" and "Software Engineer" are not strangers. */
const ROLE_FAMILIES: { family: string; re: RegExp }[] = [
  {
    family: 'frontend',
    re: /\b(front[- ]?end|ui|web)\s*(?:engineer|developer|dev)\b|\bfrontend\b/i,
  },
  {
    family: 'backend',
    re: /\b(back[- ]?end|server[- ]side)\s*(?:engineer|developer|dev)\b|\bbackend\b/i,
  },
  { family: 'fullstack', re: /\bfull[- ]?stack\b/i },
  {
    family: 'mobile',
    re: /\b(android|ios|mobile|react native|flutter)\s*(?:engineer|developer|dev)?\b/i,
  },
  {
    family: 'data',
    re: /\b(data\s*(?:engineer|scientist|analyst)|analytics|machine learning|ml|ai)\b/i,
  },
  {
    family: 'devops',
    re: /\b(devops|sre|site reliability|platform|infrastructure|cloud)\s*(?:engineer)?\b/i,
  },
  { family: 'qa', re: /\b(qa|quality|test|sdet|automation)\s*(?:engineer|analyst)?\b/i },
  { family: 'generic', re: /\b(software|application|sde|swe)\s*(?:engineer|developer|dev)?\b/i },
];

/** Every role family a title belongs to; a title can match several. */
function roleFamilies(title: string): Set<string> {
  const out = new Set<string>();
  for (const { family, re } of ROLE_FAMILIES) {
    if (re.test(title)) out.add(family);
  }
  return out;
}

/**
 * How close the posting's title is to the roles the candidate targets. Scored as
 * the best match across their titles, because a candidate is not penalised for
 * also being open to something else.
 */
export function scoreTitle(jobTitle: string, candidate: CandidateContext): MatchDimensionScore {
  if (candidate.titles.length === 0) {
    return dim('title', 0.5, 'No target roles set', 'titleNoTarget');
  }

  const jobTokens = tokenizeTitle(jobTitle);
  const jobFamilies = roleFamilies(jobTitle);

  let best = 0;
  let bestTitle = candidate.titles[0] ?? '';
  for (const target of candidate.titles) {
    const targetTokens = tokenizeTitle(target);
    const overlap = jaccard(jobTokens, targetTokens);
    const familyOverlap = intersects(jobFamilies, roleFamilies(target));
    // Family agreement carries most of the weight: "SDE II" and "Software
    // Engineer" share no tokens at all but are the same job.
    const score = familyOverlap ? 0.6 + 0.4 * overlap : overlap;
    if (score > best) {
      best = score;
      bestTitle = target;
    }
  }

  // Typographic quotes, not ASCII `"`, on purpose. The delimiter shows where the
  // user's typed role ends and our sentence resumes, but `"` is refused syntax,
  // so `dim()` would turn ASCII quotes into spaces. U+201C/U+201D mean nothing
  // to a markup or template renderer, so they survive the constraint. Do not
  // change them to ASCII quotes: they would silently disappear.
  const reason =
    best >= 0.6
      ? `Close to your target “${bestTitle}”`
      : best > 0.25
        ? `Partly overlaps “${bestTitle}”`
        : `Different role family to “${bestTitle}”`;
  const reasonCode = best >= 0.6 ? 'titleClose' : best > 0.25 ? 'titlePartial' : 'titleDifferent';
  return dim('title', best, reason, reasonCode, { title: bestTitle });
}

function tokenizeTitle(title: string): Set<string> {
  const tokens = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\bc[ -]plus[ -]plus\b/g, 'c++')
    .replace(/\bc[ -]sharp\b/g, 'c#')
    .replace(/[^\p{L}\p{N}+#. ]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => (t.length > 1 || t === 'r' || t === 'c') && !TITLE_STOPWORDS.has(t))
    .map((t) =>
      t === 'cpp'
        ? 'c++'
        : t === 'csharp'
          ? 'c#'
          : t === 'dotnet' || t === '.net' || t === 'net'
            ? 'dotnet'
            : t,
    );
  const set = new Set(tokens);
  // ASP.NET is a .NET stack: it overlaps a ".NET Developer" target.
  if (set.has('asp.net')) set.add('dotnet');
  return set;
}

/** Token-set overlap, 0 when either set is empty. */
function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const value of a) if (b.has(value)) shared += 1;
  return shared / (a.size + b.size - shared);
}

function intersects(a: Set<string>, b: Set<string>): boolean {
  for (const value of a) if (b.has(value)) return true;
  return false;
}

/* -------------------------------------------------------------------------- */
/* Seniority                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Distance on the seniority ladder. A gap of two rungs or more caps the
 * dimension at 0.5 — a principal role and a junior candidate is not a near miss
 * however well the skills line up.
 */
export function scoreSeniority(
  jobTitle: string,
  demands: JobDemands,
  candidate: CandidateContext,
): MatchDimensionScore {
  const jobLabel = seniorityOf(jobTitle) ?? demands.seniority;
  if (!jobLabel) {
    return dim('seniority', 0.7, 'Posting does not state a level', 'seniorityUnstated');
  }

  const mine = candidateSeniority(candidate.titles, candidate.yearsOfExperience);
  if (mine === null) {
    // Match the engine's established neutral baseline for unavailable evidence;
    // 0.5 is reserved for a real, observed seniority gap.
    return dim(
      'seniority',
      0.7,
      'Your seniority evidence is unavailable; no mismatch is applied',
      'seniorityUnknown',
    );
  }
  const gap = Math.abs(levelOf(jobLabel) - levelOf(mine));
  const raw = 1 - Math.min(1, gap / 3);
  const score = gap >= 2 ? Math.min(0.5, raw) : raw;

  const reason =
    gap === 0
      ? `Both ${jobLabel} level`
      : `${jobLabel} role, you read as ${mine} (${gap} rung${gap === 1 ? '' : 's'} apart)`;
  return dim(
    'seniority',
    score,
    reason,
    gap === 0 ? 'senioritySame' : 'seniorityGap',
    gap === 0 ? { level: jobLabel } : { level: jobLabel, mine, gap },
  );
}

/* -------------------------------------------------------------------------- */
/* Experience                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Years asked for versus years held. Being over the band costs less than being
 * under it — an extra two years is rarely disqualifying, two years short often
 * is — and a posting that says nothing is neutral, not a miss.
 */
export function scoreExperience(
  demands: JobDemands,
  candidate: CandidateContext,
): MatchDimensionScore {
  const bound = (value: number | null) =>
    value !== null && Number.isFinite(value) && value >= 0 ? value : null;
  let minYears = bound(demands.minYears);
  let maxYears = bound(demands.maxYears);
  // A transposed band is read in order, as extractYears already does.
  if (minYears !== null && maxYears !== null && minYears > maxYears)
    [minYears, maxYears] = [maxYears, minYears];
  if (minYears === null && maxYears === null) {
    return dim(
      'experience',
      0.7,
      'Posting does not state an experience range',
      'experienceUnstated',
    );
  }

  const years =
    candidate.yearsOfExperience !== null &&
    Number.isFinite(candidate.yearsOfExperience) &&
    candidate.yearsOfExperience >= 0
      ? candidate.yearsOfExperience
      : null;
  if (years === null) {
    return dim(
      'experience',
      0.7,
      'Your experience is unknown; no mismatch is applied',
      'experienceUnknown',
    );
  }
  const low = minYears ?? 0;
  const high = maxYears ?? Infinity;

  if (years >= low && years <= high) {
    return dim(
      'experience',
      1,
      `Your ${round(years)} years sit inside the ${describeBand({ minYears, maxYears })} ask`,
      'experienceInside',
      { years: round(years), band: describeBand({ minYears, maxYears }) },
    );
  }

  if (years < low) {
    const short = low - years;
    return dim(
      'experience',
      1 - Math.min(1, short / 4),
      `${round(short)} year${short === 1 ? '' : 's'} short of the ${low}-year minimum`,
      'experienceShort',
      { short: round(short), minimum: low },
    );
  }

  const over = years - high;
  return dim(
    'experience',
    1 - Math.min(0.5, over / 8),
    `${round(over)} year${over === 1 ? '' : 's'} above the ${high}-year ceiling`,
    'experienceAbove',
    { over: round(over), ceiling: high },
  );
}

/** Wording for the experience reason; the caller appends " ask". */
function describeBand(demands: { minYears: number | null; maxYears: number | null }): string {
  if (demands.minYears !== null && demands.maxYears !== null) {
    return `${demands.minYears}–${demands.maxYears} year`;
  }
  if (demands.minYears !== null) return `${demands.minYears}+ year`;
  return `up to ${demands.maxYears} year`;
}

/* -------------------------------------------------------------------------- */
/* Education (7.04) — level only, never a hard gate                           */
/* -------------------------------------------------------------------------- */

/**
 * Posting education requirement against the candidate's highest level.
 * Unknown on either side is neutral (0.5), never a mismatch; a shortfall
 * lowers this 5% dimension only and can never exclude the listing.
 */
export function scoreEducation(job: Job, candidate: CandidateContext): MatchDimensionScore {
  const requirement = extractEducationRequirement(`${job.title}\n${job.descriptionText}`);
  if (!requirement)
    return dim(
      'education',
      0.5,
      'Posting does not state an education requirement',
      'educationUnstated',
    );
  if (requirement.kind === 'not-required')
    return dim('education', 0.75, 'Posting states no degree is required', 'educationNotRequired');
  const mine = candidate.educationLevel;
  if (mine === null)
    return dim(
      'education',
      0.5,
      'Your education level is not recorded; no mismatch is applied',
      'educationUnknown',
    );
  const wanted = requirement.level;
  if (wanted === null || EDUCATION_LEVEL_RANK[mine] >= EDUCATION_LEVEL_RANK[wanted]) {
    return dim(
      'education',
      1,
      wanted
        ? `Your ${EDUCATION_LEVEL_LABELS[mine]} meets the ${EDUCATION_LEVEL_LABELS[wanted]} ${requirement.kind === 'preferred' ? 'preference' : 'requirement'}`
        : 'Posting accepts equivalent experience',
      wanted
        ? requirement.kind === 'preferred'
          ? 'educationMeetsPreference'
          : 'educationMeetsRequirement'
        : 'educationEquivalentAccepted',
      wanted
        ? { mine: EDUCATION_LEVEL_LABELS[mine], wanted: EDUCATION_LEVEL_LABELS[wanted] }
        : undefined,
    );
  }
  const gap = EDUCATION_LEVEL_RANK[wanted] - EDUCATION_LEVEL_RANK[mine];
  if (requirement.kind === 'equivalent')
    return dim(
      'education',
      0.75,
      `Posting asks for a ${EDUCATION_LEVEL_LABELS[wanted]} or equivalent experience`,
      'educationEquivalent',
      { wanted: EDUCATION_LEVEL_LABELS[wanted] },
    );
  if (requirement.kind === 'preferred')
    return dim(
      'education',
      0.55,
      `A ${EDUCATION_LEVEL_LABELS[wanted]} is preferred; your level is ${EDUCATION_LEVEL_LABELS[mine]}`,
      'educationPreferred',
      { wanted: EDUCATION_LEVEL_LABELS[wanted], mine: EDUCATION_LEVEL_LABELS[mine] },
    );
  return dim(
    'education',
    gap === 1 ? 0.35 : 0.15,
    `Posting requires a ${EDUCATION_LEVEL_LABELS[wanted]}; your level is ${EDUCATION_LEVEL_LABELS[mine]} (scored, never excluded)`,
    'educationRequired',
    { wanted: EDUCATION_LEVEL_LABELS[wanted], mine: EDUCATION_LEVEL_LABELS[mine] },
  );
}

/* -------------------------------------------------------------------------- */
/* Industry fit (7.06) — preference only, never a hard gate                   */
/* -------------------------------------------------------------------------- */

/**
 * Preferred industries against the industries the posting strongly
 * identifies with. No preference or an unclassified posting is neutral.
 */
export function scoreIndustry(job: Job, candidate: CandidateContext): MatchDimensionScore {
  if (candidate.preferredIndustries.length === 0)
    return dim('industry', 0.5, 'No preferred industries set', 'industryNoPreference');
  const posting = extractIndustries(`${job.title}\n${job.descriptionText}`);
  if (posting.length === 0)
    return dim(
      'industry',
      0.5,
      'Posting industry is not stated; treated as unknown',
      'industryUnstated',
    );
  const matched = posting.filter((industry) => candidate.preferredIndustries.includes(industry));
  if (matched.length > 0)
    return dim(
      'industry',
      1,
      `Posting is in ${matched.map((industry) => INDUSTRY_LABELS[industry]).join(', ')}, which you prefer`,
      'industryPreferred',
      { industries: matched.map((industry) => INDUSTRY_LABELS[industry]).join(', ') },
    );
  return dim(
    'industry',
    0.25,
    `Posting is in ${posting.map((industry) => INDUSTRY_LABELS[industry]).join(', ')}, outside your preferred industries`,
    'industryOutside',
    { industries: posting.map((industry) => INDUSTRY_LABELS[industry]).join(', ') },
  );
}

/* -------------------------------------------------------------------------- */
/* Location                                                                   */
/* -------------------------------------------------------------------------- */

/** The metro group containing `place`, or null, using complete normalized place-name tokens. */
function metroOf(place: string): readonly string[] | null {
  // Match complete place-name tokens: substring matching makes unrelated
  // locations such as "Puneet Nagar" inherit Pune's metro score.
  const value = lower(place)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return (
    METROS.find((metro) =>
      metro.some((city) => {
        const name = city.replace(/[^a-z0-9]+/g, ' ').trim();
        return ` ${value} `.includes(` ${name} `);
      }),
    ) ?? null
  );
}

/**
 * The country a remote role is restricted to, or null. Only explicit
 * restriction wording counts ("Remote - US only", "must be based in
 * India"); a bare country in the location is where the employer sits,
 * not proof of an eligibility rule.
 */
function remoteCountryRestriction(job: Job): 'india' | 'us' | 'uk' | null {
  const countries: Array<['india' | 'us' | 'uk', string]> = [
    ['india', 'india'],
    ['us', '(?:us|usa|united states)'],
    ['uk', '(?:uk|united kingdom)'],
  ];
  const headline = `${job.location} ${job.title}`.toLowerCase();
  const body = job.descriptionText.toLowerCase();
  for (const [country, phrase] of countries) {
    if (
      new RegExp(`\\b${phrase}\\s+(?:only|residents? only|candidates? only)\\b`).test(headline) ||
      new RegExp(`\\bonly\\s+(?:in|from)\\s+(?:the\\s+)?${phrase}\\b`).test(headline) ||
      new RegExp(
        `\\b(?:must|required to|need to)\\s+be\\s+(?:based|located|resident|residing)\\s+in\\s+(?:the\\s+)?${phrase}\\b`,
      ).test(body)
    ) {
      return country;
    }
  }
  return null;
}

/**
 * Where the job is against where the candidate can work. Unrestricted
 * remote satisfies everyone; a willingness to relocate earns partial credit rather than full,
 * because relocating is a real cost even when someone is open to it.
 *
 * The work mode is read from the posting's own words, not only the stored
 * flag: a flag can be missing on a genuinely remote role, or set on a
 * hybrid one. For a remote-only candidate an unstated work mode scores a
 * neutral 0.5 and says so — unknown is neither eligible nor ineligible,
 * and a matching city must not silently turn it into a full-credit match.
 */
export function scoreLocation(
  job: Job,
  candidate: CandidateContext,
  workMode: WorkMode = detectWorkMode(
    `${job.title}\n${job.descriptionText}`,
    job.isRemote,
    `${job.title}\n${job.location}`,
  ),
): MatchDimensionScore {
  if (workMode === 'remote') {
    // "Remote - US only" is remote, but not from everywhere: a candidate
    // whose known places are all in another country cannot take it, and
    // full credit hid that. An unstated candidate country stays unknown.
    const restricted = remoteCountryRestriction(job);
    if (restricted) {
      const candidateCountries = [candidate.homeLocation, ...candidate.locations]
        .map((place) => countryOfPlace(place))
        .filter((country) => country !== null);
      if (candidateCountries.length > 0 && !candidateCountries.includes(restricted)) {
        return dim(
          'location',
          0.2,
          `${job.location} is outside your preferred locations`,
          'locationOutside',
          { place: job.location },
        );
      }
      if (candidateCountries.length === 0) {
        return dim('location', 0.5, 'Posting does not state a location', 'locationUnstated');
      }
    }
    return dim('location', 1, 'Remote role', 'locationRemote');
  }
  if (candidate.remoteOnly) {
    if (workMode === 'unknown') {
      return dim(
        'location',
        0.5,
        'Posting does not state whether this role is remote',
        'locationWorkModeUnknown',
      );
    }
    return dim(
      'location',
      0,
      workMode === 'hybrid'
        ? 'You asked for remote only and this role is hybrid'
        : 'You asked for remote only and this role is not remote',
      'locationRemoteOnly',
    );
  }

  // A whitespace-only place is no place: an empty needle would match every posting.
  const wanted = [candidate.homeLocation, ...candidate.locations].filter(
    (place) => lower(place) !== '',
  );
  if (wanted.length === 0) {
    return dim('location', 0.6, 'No preferred locations set', 'locationNoPreference');
  }

  const jobPlace = lower(job.location);
  if (!jobPlace) {
    return dim('location', 0.5, 'Posting does not state a location', 'locationUnstated');
  }

  // Segment equality, not substring containment: a wanted city matches a
  // whole comma/dash segment of the job location ("Hyderabad" in
  // "Hyderabad, India", "Bengaluru" in "Whitefield, Bengaluru"), and a
  // bare job city matches the leading segment of a fuller wanted place
  // ("Bangalore" for "Bangalore, Karnataka"). Containment either way
  // promoted partial names to full credit: "York" read as "New York"
  // (and the reverse), and a state-only "Karnataka" posting read as
  // being in Bangalore.
  const segments = (place: string) =>
    place
      .split(/[,/|;]|\s+[-–—]\s+/)
      .map((segment) => segment.trim())
      .filter(Boolean);
  const jobSegments = segments(jobPlace);
  for (const place of wanted) {
    const wantedPlace = lower(place);
    if (wantedPlace.length < 3 || jobPlace.length < 3) continue;
    if (jobSegments.includes(wantedPlace) || segments(wantedPlace)[0] === jobPlace) {
      return dim('location', 1, `In ${job.location}`, 'locationIn', { place: job.location });
    }
  }

  // Country-level places: a candidate who asked for "India" is matched by
  // a Hyderabad posting (segment equality never sees it, and the distance
  // grading below cannot resolve a country to a city), while a posting
  // that states only a country has an unknown city — neutral, like an
  // unstated location, not "outside your preferred locations".
  const jobCountry = countryOfPlace(job.location);
  if (jobCountry) {
    if (wanted.some((place) => isCountryOnlyPlace(place) && countryOfPlace(place) === jobCountry)) {
      return dim('location', 1, `In ${job.location}`, 'locationIn', { place: job.location });
    }
    if (
      isCountryOnlyPlace(job.location) &&
      wanted.some((place) => countryOfPlace(place) === jobCountry)
    ) {
      return dim('location', 0.5, 'Posting states a country but not a city', 'locationUnstated');
    }
  }

  // Distance/commute grading (7.05): when both places resolve to known
  // cities, grade by straight-line distance from the nearest wanted place
  // instead of treating every outside city alike. Unknown places keep the
  // metro and relocation fallbacks; no geocoding call is ever made. A metro
  // match still wins inside commute range, but a state-level metro alias
  // (for example Telangana) must not make a city 140 km away read as local.
  // Every city the posting names is a possible workplace, and every
  // wanted place may name several: grade by the nearest pair, not by
  // the longest city name in the string.
  const jobCities = citiesOf(job.location);
  let nearest: { name: string; km: number } | null = null;
  for (const jobCity of jobCities) {
    for (const place of wanted) {
      for (const city of citiesOf(place)) {
        const km = distanceKm(city, jobCity);
        if (!nearest || km < nearest.km) nearest = { name: city.name, km };
      }
    }
  }
  const jobMetro = metroOf(job.location);
  if (
    jobMetro &&
    wanted.some((place) => metroOf(place) === jobMetro) &&
    (!nearest || nearest.km <= 120)
  ) {
    return dim('location', 0.85, `${job.location} is in a metro you selected`, 'locationMetro', {
      place: job.location,
    });
  }
  if (nearest) {
    const about = `about ${Math.round(nearest.km)} km from ${nearest.name}`;
    if (nearest.km <= 30)
      return dim(
        'location',
        0.95,
        `${job.location} is ${about} — a short commute`,
        'locationShortCommute',
        {
          place: job.location,
          km: Math.round(nearest.km),
          from: nearest.name,
        },
      );
    if (nearest.km <= 60)
      return dim(
        'location',
        0.88,
        `${job.location} is ${about} — a daily commute`,
        'locationDailyCommute',
        {
          place: job.location,
          km: Math.round(nearest.km),
          from: nearest.name,
        },
      );
    if (nearest.km <= 120)
      return dim(
        'location',
        0.78,
        `${job.location} is ${about} — a long commute`,
        'locationLongCommute',
        {
          place: job.location,
          km: Math.round(nearest.km),
          from: nearest.name,
        },
      );
    if (nearest.km <= 250)
      return candidate.willingToRelocate
        ? dim(
            'location',
            0.65,
            `${job.location} is ${about}, and you can relocate`,
            'locationRelocateNear',
            {
              place: job.location,
              km: Math.round(nearest.km),
              from: nearest.name,
            },
          )
        : dim(
            'location',
            0.4,
            `${job.location} is ${about} — beyond a daily commute`,
            'locationBeyondCommute',
            {
              place: job.location,
              km: Math.round(nearest.km),
              from: nearest.name,
            },
          );
    if (candidate.willingToRelocate)
      return dim(
        'location',
        0.6,
        `${job.location} is ${about}, but you can relocate`,
        'locationRelocateFar',
        {
          place: job.location,
          km: Math.round(nearest.km),
          from: nearest.name,
        },
      );
    return dim(
      'location',
      0.2,
      `${job.location} is ${about}, outside your preferred locations`,
      'locationOutsideFar',
      {
        place: job.location,
        km: Math.round(nearest.km),
        from: nearest.name,
      },
    );
  }

  if (candidate.willingToRelocate) {
    return dim(
      'location',
      0.6,
      `${job.location} — outside your list, but you can relocate`,
      'locationRelocateOutside',
      { place: job.location },
    );
  }
  return dim(
    'location',
    0.2,
    `${job.location} is outside your preferred locations`,
    'locationOutside',
    { place: job.location },
  );
}

/* -------------------------------------------------------------------------- */
/* Compensation                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Pay against expectation.
 *
 * Undisclosed salary scores a neutral 0.6 rather than 0. Most Indian postings
 * hide the range, and zeroing 8% of the total for every one of them would push
 * otherwise-excellent matches under the threshold for a reason that says nothing
 * about fit.
 */
export function scoreCompensation(job: Job, candidate: CandidateContext): MatchDimensionScore {
  const positive = (value: number | null) =>
    value !== null && Number.isFinite(value) && value > 0 ? value : null;
  const expected = positive(candidate.expectedSalary);
  const target = expected ?? positive(candidate.minSalary);
  const targetCurrency =
    expected !== null ? candidate.expectedCurrency : candidate.minSalaryCurrency;
  const annualMin = positive(job.salary.annualMin);
  const annualMax = positive(job.salary.annualMax);
  // Benefits are named, never valued (7.07): a stated benefit changes the
  // evidence a candidate reads, not the score, because the posting does not
  // state what it is worth to them.
  const benefits = statedBenefits(job.descriptionText);
  const benefitNote = benefits.length
    ? `; benefits stated: ${benefits.join(', ')} (not valued)`
    : '';

  const componentBreakdown = compensationBreakdown(job.salary.components ?? []);
  const componentOnly = annualMin === null && annualMax === null;
  // A one-sided component total is still a comparable bound, and a zero
  // total is unknown pay, not a range that tops out at nothing.
  const componentTotalMin = positive(componentBreakdown.totalAnnualMin);
  const componentTotalMax = positive(componentBreakdown.totalAnnualMax);
  if (annualMin === null && annualMax === null) {
    // Component-only disclosure is still disclosure (Batch 133): never
    // read as undisclosed. The same holds for a stated figure or wording
    // with no pay period ("Salary: 50000"): it cannot be annualised or
    // compared, but calling it undisclosed contradicts the posting.
    // Without a comparable total it stays neutral either way.
    const statedFigure =
      (job.salary.min !== null && Number.isFinite(job.salary.min) && job.salary.min > 0) ||
      (job.salary.max !== null && Number.isFinite(job.salary.max) && job.salary.max > 0) ||
      Boolean(job.salary.raw?.trim());
    if (!hasStatedComponent(job.salary) && !statedFigure) {
      return dim(
        'compensation',
        0.6,
        `Salary not disclosed${benefitNote}`,
        'compensationUndisclosed',
        { benefits: benefits.join(', ') },
      );
    }
    if (componentTotalMin === null && componentTotalMax === null) {
      return dim(
        'compensation',
        0.6,
        `Pay stated without a comparable annual total${benefitNote}`,
        'compensationComponentsOnly',
        { benefits: benefits.join(', ') },
      );
    }
    // Fall through: the summable component total is the comparable range,
    // substituted below where annual bounds are read.
  }
  if (target === null) {
    return dim(
      'compensation',
      0.7,
      `No expected package set${benefitNote}`,
      'compensationNoExpectation',
      {
        benefits: benefits.join(', '),
      },
    );
  }

  // Currency policy (7.07): different currencies are never converted without
  // a dated exchange-rate source, so the comparison stays neutral and says
  // why. Legacy salary floors without a currency retain their historical
  // unqualified comparison.
  const jobCurrency = job.salary.currency?.trim().toUpperCase() || null;
  const wantedCurrency = targetCurrency?.trim().toUpperCase() || null;
  if (wantedCurrency && jobCurrency && wantedCurrency !== jobCurrency) {
    return dim(
      'compensation',
      0.6,
      `Salary is in ${jobCurrency} and your expectation is in ${wantedCurrency}; not converted without a dated exchange rate${benefitNote}`,
      'compensationCurrency',
      { currency: jobCurrency, expectedCurrency: wantedCurrency, benefits: benefits.join(', ') },
    );
  }

  if (
    wantedCurrency &&
    componentBreakdown.currency &&
    wantedCurrency !== componentBreakdown.currency &&
    (componentOnly || !jobCurrency)
  ) {
    return dim(
      'compensation',
      0.6,
      `Salary components are in ${componentBreakdown.currency} and your expectation is in ${wantedCurrency}; not converted without a dated exchange rate${benefitNote}`,
      'compensationCurrency',
      {
        currency: componentBreakdown.currency,
        expectedCurrency: wantedCurrency,
        benefits: benefits.join(', '),
      },
    );
  }

  // Total compensation (7.07): when every stated component annualises in one
  // currency, the summed total is the comparable figure — but only when it
  // exceeds the stated range, so a range that already is total CTC is never
  // double-counted. Incomplete components change nothing and invent no total.
  // One-sided ranges stay one-sided: "up to 18 LPA" states no floor, so it
  // can never earn "whole range meets", and "18 LPA onwards" states no
  // ceiling, so it can never be said to top out below the expectation.
  let top = annualMax ?? annualMin ?? componentTotalMax ?? componentTotalMin ?? 0;
  let bottom = annualMin ?? annualMax ?? componentTotalMin ?? componentTotalMax ?? 0;
  let topKnown = annualMax !== null || (componentOnly && componentTotalMax !== null);
  let bottomKnown = annualMin !== null || (componentOnly && componentTotalMin !== null);
  if (bottomKnown && topKnown && bottom > top) [bottom, top] = [top, bottom];
  let totalNote = '';
  const components = job.salary.components ?? [];
  if (components.length > 1 && !componentOnly) {
    const breakdown = compensationBreakdown(components);
    const totalTop = positive(breakdown.totalAnnualMax);
    const totalBottom = positive(breakdown.totalAnnualMin);
    const currencyOk = !breakdown.currency || !jobCurrency || breakdown.currency === jobCurrency;
    // One-sided totals count for the side they state: a known floor
    // total above the stated range proves the whole range, and a known
    // ceiling total raises the top, without inventing the other bound.
    if (currencyOk && totalBottom !== null && totalBottom > top) {
      bottom = totalBottom;
      top = Math.max(top, totalBottom);
      bottomKnown = true;
      topKnown = totalTop !== null;
      if (totalTop !== null) top = totalTop;
      totalNote = ' including stated bonus/equity components';
    } else if (currencyOk && totalTop !== null && totalTop > top) {
      top = totalTop;
      topKnown = true;
      if (totalBottom !== null) {
        bottom = totalBottom;
        bottomKnown = true;
      }
      totalNote = ' including stated bonus/equity components';
    }
  }

  if (!topKnown && bottom < target) {
    const ratio = bottom / target;
    return dim(
      'compensation',
      Math.min(0.85, Math.max(0.6, (ratio - 0.6) / 0.4)),
      `Range starts around ${Math.round(ratio * 100)}% of your expectation; the top is not stated${totalNote}${benefitNote}`,
      'compensationFloorOnly',
      {
        percent: Math.round(ratio * 100),
        includesTotal: totalNote ? 1 : 0,
        benefits: benefits.join(', '),
      },
    );
  }

  if (top >= target) {
    const comfortable = bottomKnown && bottom >= target;
    return dim(
      'compensation',
      comfortable ? 1 : 0.85,
      `${
        comfortable
          ? 'Whole range meets your expectation'
          : 'Top of the range meets your expectation'
      }${totalNote}${benefitNote}`,
      comfortable ? 'compensationMeetsWhole' : 'compensationMeetsTop',
      { includesTotal: totalNote ? 1 : 0, benefits: benefits.join(', ') },
    );
  }

  const ratio = top / target;
  return dim(
    'compensation',
    Math.max(0, (ratio - 0.6) / 0.4),
    `Tops out around ${Math.round(ratio * 100)}% of your expectation${totalNote}${benefitNote}`,
    'compensationTopsOut',
    {
      percent: Math.round(ratio * 100),
      includesTotal: totalNote ? 1 : 0,
      benefits: benefits.join(', '),
    },
  );
}

/* -------------------------------------------------------------------------- */
/* Recency                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * How fresh the posting is. Old listings are often filled but never taken down,
 * so freshness is a weak positive signal — hence the smallest weight of the
 * seven.
 */
export function scoreRecency(job: Job, windowDays: number, now = Date.now()): MatchDimensionScore {
  if (!job.postedAt) {
    return dim('recency', 0.6, 'Posting date unknown', 'recencyUnknown');
  }
  const days = daysSince(job.postedAt, Number.isFinite(now) ? now : Date.now());
  if (days === null) {
    return dim('recency', 0.6, 'Posting date unreadable', 'recencyUnreadable');
  }
  if (days <= 7) {
    return dim(
      'recency',
      1,
      days <= 1 ? 'Posted today' : `Posted ${Math.round(days)} days ago`,
      days <= 1 ? 'recencyToday' : 'recencyDaysAgo',
      days <= 1 ? undefined : { days: Math.round(days) },
    );
  }
  const window = Number.isFinite(windowDays) && windowDays > 0 ? windowDays : 30;
  const span = Math.max(1, window - 7);
  const decayed = 1 - 0.7 * Math.min(1, (days - 7) / span);
  return dim('recency', decayed, `Posted ${Math.round(days)} days ago`, 'recencyDaysAgo', {
    days: Math.round(days),
  });
}

/* -------------------------------------------------------------------------- */

function lower(value: string): string {
  return value.trim().toLowerCase();
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

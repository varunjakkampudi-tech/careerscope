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
 * Regions a remote role can be restricted to (7.05). `phrases` are the
 * names restriction wording uses ("Canada only", "EU residents only");
 * `places` are candidate-side cities that imply the region when a profile
 * names no country ("Toronto", "Berlin"). `within` is containment, so a
 * German candidate satisfies an EU restriction while a UK candidate does
 * not, and a candidate who only says "Europe" is unknown — not a
 * mismatch — against a Germany-only restriction.
 */
interface RemoteRegion {
  id: string;
  phrases: readonly string[];
  places?: readonly string[];
  within?: readonly string[];
}

const REMOTE_REGIONS: readonly RemoteRegion[] = [
  {
    id: 'india',
    phrases: ['india'],
    // State names imply India when no country is stated ("Kakinada,
    // Andhra Pradesh"); an explicit different country still wins over
    // them in `candidateRegions` ("Punjab, Pakistan").
    places: [
      'andhra pradesh',
      'telangana',
      'karnataka',
      'tamil nadu',
      'kerala',
      'maharashtra',
      'gujarat',
      'rajasthan',
      'punjab',
      'haryana',
      'uttar pradesh',
      'madhya pradesh',
      'west bengal',
      'bihar',
      'odisha',
      'orissa',
      'assam',
      'jharkhand',
      'chhattisgarh',
      'uttarakhand',
      'himachal pradesh',
      'arunachal pradesh',
      'jammu and kashmir',
      'ladakh',
      'goa',
      'manipur',
      'meghalaya',
      'mizoram',
      'nagaland',
      'tripura',
      'sikkim',
      'puducherry',
      'pondicherry',
    ],
    within: ['asia', 'apac'],
  },
  {
    id: 'us',
    phrases: ['united states of america', 'united states', 'u.s.a.', 'usa', 'u.s.', 'us'],
    places: [
      'austin',
      'seattle',
      'chicago',
      'boston',
      'denver',
      'atlanta',
      'dallas',
      'houston',
      'los angeles',
      'san diego',
      'portland',
      'phoenix',
      'miami',
      'washington dc',
      // State names imply the US when no country is stated, as Indian
      // state names imply India. Georgia (the country) and Washington
      // (state vs DC) are excluded; abbreviations are excluded too
      // (CA is also Canada, ON/IN/OR are English words).
      'alabama',
      'alaska',
      'arizona',
      'arkansas',
      'california',
      'colorado',
      'connecticut',
      'delaware',
      'district of columbia',
      'florida',
      'hawaii',
      'idaho',
      'illinois',
      'indiana',
      'iowa',
      'kansas',
      'kentucky',
      'louisiana',
      'maine',
      'maryland',
      'massachusetts',
      'michigan',
      'minnesota',
      'mississippi',
      'missouri',
      'montana',
      'nebraska',
      'nevada',
      'new hampshire',
      'new jersey',
      'new mexico',
      'new york',
      'north carolina',
      'north dakota',
      'ohio',
      'oklahoma',
      'oregon',
      'pennsylvania',
      'rhode island',
      'south carolina',
      'south dakota',
      'tennessee',
      'texas',
      'utah',
      'vermont',
      'virginia',
      'washington state',
      'west virginia',
      'wisconsin',
      'wyoming',
    ],
    within: ['north-america', 'americas'],
  },
  {
    id: 'uk',
    phrases: [
      'united kingdom',
      'great britain',
      'northern ireland',
      'britain',
      'england',
      'scotland',
      'wales',
      'u.k.',
      'uk',
    ],
    places: ['london', 'manchester', 'edinburgh', 'glasgow', 'birmingham', 'leeds', 'bristol'],
    within: ['europe', 'emea'],
  },
  {
    id: 'canada',
    phrases: ['canada'],
    places: [
      'toronto',
      'vancouver',
      'montreal',
      'calgary',
      'ottawa',
      'edmonton',
      'winnipeg',
      'waterloo',
      'kitchener',
      'halifax',
      // Province/territory names imply Canada when no country stated.
      'british columbia',
      'alberta',
      'saskatchewan',
      'manitoba',
      'ontario',
      'quebec',
      'new brunswick',
      'nova scotia',
      'prince edward island',
      'newfoundland and labrador',
      'yukon',
      'northwest territories',
      'nunavut',
    ],
    within: ['north-america', 'americas'],
  },
  {
    id: 'mexico',
    phrases: ['mexico'],
    // State names imply Mexico; Baja California (contains the US place
    // name), Hidalgo, Durango and Distrito Federal are excluded from
    // places and narrow only when Mexico is stated.
    places: [
      'mexico city',
      'guadalajara',
      'monterrey',
      'aguascalientes',
      'campeche',
      'chiapas',
      'chihuahua',
      'ciudad de mexico',
      'coahuila',
      'colima',
      'estado de mexico',
      'guanajuato',
      'guerrero',
      'jalisco',
      'michoacan',
      'morelos',
      'nayarit',
      'nuevo leon',
      'oaxaca',
      'puebla',
      'queretaro',
      'quintana roo',
      'san luis potosi',
      'sinaloa',
      'sonora',
      'tabasco',
      'tamaulipas',
      'tlaxcala',
      'veracruz',
      'yucatan',
      'zacatecas',
    ],
    within: ['north-america', 'latam', 'americas'],
  },
  {
    id: 'brazil',
    phrases: ['brazil'],
    // State names imply Brazil; Acre, Amazonas, Bahia, Para, Parana and
    // Distrito Federal are excluded from places (collisions) and narrow
    // only when Brazil is stated.
    places: [
      'sao paulo',
      'rio de janeiro',
      'belo horizonte',
      'alagoas',
      'amapa',
      'ceara',
      'espirito',
      'goias',
      'maranhao',
      'mato grosso',
      'mato grosso do sul',
      'minas gerais',
      'paraiba',
      'pernambuco',
      'piaui',
      'rio grande do norte',
      'rio grande do sul',
      'rondonia',
      'roraima',
      'santa catarina',
      'santo',
      'sergipe',
      'tocantins',
    ],
    within: ['latam', 'americas'],
  },
  {
    id: 'argentina',
    phrases: ['argentina'],
    places: ['buenos aires', 'cordoba'],
    within: ['latam', 'americas'],
  },
  {
    id: 'colombia',
    phrases: ['colombia'],
    places: ['bogota', 'medellin'],
    within: ['latam', 'americas'],
  },
  { id: 'chile', phrases: ['chile'], places: ['santiago'], within: ['latam', 'americas'] },
  // No `places`: its capital shares a name with a US city in the coordinate
  // table, so a bare city name must never imply this country.
  { id: 'costa-rica', phrases: ['costa rica'], within: ['latam', 'americas'] },
  { id: 'peru', phrases: ['peru'], places: ['lima'], within: ['latam', 'americas'] },
  {
    id: 'australia',
    phrases: ['australia'],
    // Victoria is excluded from places (also a Canadian city); it still
    // narrows offsets when Australia is stated, via the table below.
    places: [
      'sydney',
      'melbourne',
      'brisbane',
      'perth',
      'adelaide',
      'canberra',
      'new south wales',
      'queensland',
      'south australia',
      'western australia',
      'tasmania',
      'northern territory',
      'australian capital territory',
    ],
    within: ['apac', 'oceania'],
  },
  {
    id: 'new-zealand',
    phrases: ['new zealand'],
    places: ['auckland', 'wellington', 'christchurch'],
    within: ['apac', 'oceania'],
  },
  { id: 'singapore', phrases: ['singapore'], within: ['asia', 'apac'] },
  {
    id: 'japan',
    phrases: ['japan'],
    places: ['tokyo', 'osaka', 'kyoto'],
    within: ['asia', 'apac'],
  },
  {
    id: 'south-korea',
    phrases: ['south korea', 'korea'],
    places: ['seoul'],
    within: ['asia', 'apac'],
  },
  {
    id: 'china',
    phrases: ['china'],
    places: ['beijing', 'shanghai', 'shenzhen'],
    within: ['asia', 'apac'],
  },
  { id: 'taiwan', phrases: ['taiwan'], places: ['taipei'], within: ['asia', 'apac'] },
  { id: 'hong-kong', phrases: ['hong kong'], within: ['asia', 'apac'] },
  {
    id: 'indonesia',
    phrases: ['indonesia'],
    // Province names imply Indonesia; bare Papua is excluded from
    // places (Papua New Guinea) and narrows only when stated.
    places: [
      'jakarta',
      'bandung',
      'surabaya',
      'aceh',
      'bali',
      'bangka belitung',
      'banten',
      'bengkulu',
      'central java',
      'central kalimantan',
      'central papua',
      'central sulawesi',
      'di yogyakarta',
      'dki jakarta',
      'east java',
      'east kalimantan',
      'east nusa tenggara',
      'gorontalo',
      'highland papua',
      'jambi',
      'jawa barat',
      'jawa tengah',
      'jawa timur',
      'kalimantan barat',
      'kalimantan selatan',
      'kalimantan tengah',
      'kalimantan timur',
      'kalimantan utara',
      'kepulauan riau',
      'lampung',
      'maluku',
      'maluku utara',
      'north kalimantan',
      'north maluku',
      'north sulawesi',
      'north sumatra',
      'nusa tenggara',
      'nusa tenggara barat',
      'nusa tenggara timur',
      'papua barat',
      'papua barat daya',
      'papua pegunungan',
      'papua selatan',
      'papua tengah',
      'riau',
      'riau islands',
      'south kalimantan',
      'south papua',
      'south sulawesi',
      'south sumatra',
      'southeast sulawesi',
      'southwest papua',
      'sulawesi',
      'sulawesi barat',
      'sulawesi selatan',
      'sulawesi tengah',
      'sulawesi tenggara',
      'sulawesi utara',
      'sumatera barat',
      'sumatera selatan',
      'sumatera utara',
      'sumatra',
      'west java',
      'west kalimantan',
      'west nusa tenggara',
      'west papua',
      'west sulawesi',
      'west sumatra',
      'yogyakarta',
    ],
    within: ['asia', 'apac'],
  },
  {
    id: 'vietnam',
    phrases: ['vietnam'],
    places: ['ho chi minh', 'hanoi', 'da nang'],
    within: ['asia', 'apac'],
  },
  { id: 'thailand', phrases: ['thailand'], places: ['bangkok'], within: ['asia', 'apac'] },
  {
    id: 'malaysia',
    phrases: ['malaysia'],
    places: ['kuala lumpur', 'penang'],
    within: ['asia', 'apac'],
  },
  {
    id: 'philippines',
    phrases: ['philippines'],
    places: ['manila', 'cebu'],
    within: ['asia', 'apac'],
  },
  {
    id: 'pakistan',
    phrases: ['pakistan'],
    places: ['karachi', 'lahore', 'islamabad'],
    within: ['asia', 'apac'],
  },
  {
    id: 'bangladesh',
    phrases: ['bangladesh'],
    places: ['dhaka'],
    within: ['asia', 'apac'],
  },
  { id: 'sri-lanka', phrases: ['sri lanka'], places: ['colombo'], within: ['asia', 'apac'] },
  { id: 'nepal', phrases: ['nepal'], places: ['kathmandu'], within: ['asia', 'apac'] },
  {
    id: 'uae',
    phrases: ['united arab emirates', 'u.a.e.', 'uae', 'dubai', 'abu dhabi'],
    within: ['asia', 'middle-east', 'emea'],
  },
  {
    id: 'saudi-arabia',
    phrases: ['saudi arabia'],
    places: ['riyadh', 'jeddah'],
    within: ['asia', 'middle-east', 'emea'],
  },
  { id: 'qatar', phrases: ['qatar'], places: ['doha'], within: ['asia', 'middle-east', 'emea'] },
  {
    id: 'israel',
    phrases: ['israel'],
    places: ['tel aviv', 'jerusalem', 'haifa'],
    within: ['asia', 'middle-east', 'emea'],
  },
  {
    id: 'turkey',
    phrases: ['turkiye', 'turkey'],
    places: ['istanbul', 'ankara', 'izmir'],
    within: ['europe', 'middle-east', 'emea'],
  },
  { id: 'egypt', phrases: ['egypt'], places: ['cairo'], within: ['africa', 'emea'] },
  {
    id: 'south-africa',
    phrases: ['south africa'],
    places: ['cape town', 'johannesburg', 'durban', 'pretoria'],
    within: ['africa', 'emea'],
  },
  { id: 'nigeria', phrases: ['nigeria'], places: ['lagos', 'abuja'], within: ['africa', 'emea'] },
  { id: 'kenya', phrases: ['kenya'], places: ['nairobi'], within: ['africa', 'emea'] },
  { id: 'ghana', phrases: ['ghana'], places: ['accra'], within: ['africa', 'emea'] },
  {
    id: 'germany',
    phrases: ['germany'],
    places: ['berlin', 'munich', 'hamburg', 'cologne', 'frankfurt', 'stuttgart'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'france',
    phrases: ['france'],
    places: ['paris', 'lyon', 'toulouse', 'nantes', 'bordeaux'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'netherlands',
    phrases: ['netherlands', 'holland'],
    places: ['amsterdam', 'rotterdam', 'utrecht', 'eindhoven'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'ireland',
    phrases: ['ireland'],
    places: ['dublin', 'cork', 'galway'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'spain',
    phrases: ['spain'],
    places: ['madrid', 'barcelona', 'valencia', 'seville'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'portugal',
    phrases: ['portugal'],
    places: ['lisbon', 'porto'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'italy',
    phrases: ['italy'],
    places: ['rome', 'milan', 'turin', 'bologna'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'poland',
    phrases: ['poland'],
    places: ['warsaw', 'krakow', 'wroclaw', 'gdansk', 'poznan'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'sweden',
    phrases: ['sweden'],
    places: ['stockholm', 'gothenburg', 'malmo'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'denmark',
    phrases: ['denmark'],
    places: ['copenhagen', 'aarhus'],
    within: ['eu', 'europe', 'emea'],
  },
  { id: 'finland', phrases: ['finland'], places: ['helsinki'], within: ['eu', 'europe', 'emea'] },
  {
    id: 'austria',
    phrases: ['austria'],
    places: ['vienna', 'graz', 'linz'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'belgium',
    phrases: ['belgium'],
    places: ['brussels', 'antwerp', 'ghent'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'czechia',
    phrases: ['czech republic', 'czechia'],
    places: ['prague', 'brno'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'romania',
    phrases: ['romania'],
    places: ['bucharest', 'cluj'],
    within: ['eu', 'europe', 'emea'],
  },
  { id: 'hungary', phrases: ['hungary'], places: ['budapest'], within: ['eu', 'europe', 'emea'] },
  {
    id: 'greece',
    phrases: ['greece'],
    places: ['athens', 'thessaloniki'],
    within: ['eu', 'europe', 'emea'],
  },
  { id: 'croatia', phrases: ['croatia'], places: ['zagreb'], within: ['eu', 'europe', 'emea'] },
  { id: 'bulgaria', phrases: ['bulgaria'], places: ['sofia'], within: ['eu', 'europe', 'emea'] },
  {
    id: 'lithuania',
    phrases: ['lithuania'],
    places: ['vilnius', 'kaunas'],
    within: ['eu', 'europe', 'emea'],
  },
  { id: 'latvia', phrases: ['latvia'], places: ['riga'], within: ['eu', 'europe', 'emea'] },
  { id: 'estonia', phrases: ['estonia'], places: ['tallinn'], within: ['eu', 'europe', 'emea'] },
  {
    id: 'slovakia',
    phrases: ['slovakia'],
    places: ['bratislava'],
    within: ['eu', 'europe', 'emea'],
  },
  {
    id: 'slovenia',
    phrases: ['slovenia'],
    places: ['ljubljana'],
    within: ['eu', 'europe', 'emea'],
  },
  { id: 'luxembourg', phrases: ['luxembourg'], within: ['eu', 'europe', 'emea'] },
  { id: 'malta', phrases: ['malta'], within: ['eu', 'europe', 'emea'] },
  { id: 'cyprus', phrases: ['cyprus'], places: ['nicosia'], within: ['eu', 'europe', 'emea'] },
  {
    id: 'norway',
    phrases: ['norway'],
    places: ['oslo', 'bergen'],
    within: ['eea', 'europe', 'emea'],
  },
  { id: 'iceland', phrases: ['iceland'], places: ['reykjavik'], within: ['eea', 'europe', 'emea'] },
  {
    id: 'switzerland',
    phrases: ['switzerland'],
    places: ['zurich', 'geneva', 'bern', 'lausanne', 'basel'],
    within: ['europe', 'emea'],
  },
  {
    id: 'ukraine',
    phrases: ['ukraine'],
    places: ['kyiv', 'kiev', 'lviv'],
    within: ['europe', 'emea'],
  },
  { id: 'serbia', phrases: ['serbia'], places: ['belgrade'], within: ['europe', 'emea'] },
  { id: 'eu', phrases: ['european union', 'eu'], within: ['europe', 'emea'] },
  { id: 'eea', phrases: ['european economic area', 'eea'], within: ['europe', 'emea'] },
  { id: 'europe', phrases: ['europe'], within: ['emea'] },
  { id: 'emea', phrases: ['emea'] },
  { id: 'apac', phrases: ['asia pacific', 'apac'] },
  { id: 'asia', phrases: ['asia'], within: ['apac'] },
  { id: 'oceania', phrases: ['oceania'], within: ['apac'] },
  { id: 'north-america', phrases: ['north america'], within: ['americas'] },
  { id: 'latam', phrases: ['latin america', 'latam'], within: ['americas'] },
  { id: 'americas', phrases: ['americas'] },
  { id: 'middle-east', phrases: ['middle east'], within: ['emea'] },
  { id: 'africa', phrases: ['africa'], within: ['emea'] },
];

const REGION_BY_ID = new Map(REMOTE_REGIONS.map((region) => [region.id, region]));

/** Lowercase, accent-free text, so "Türkiye"/"Malmö" match their phrases. */
function regionText(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

function phrasePattern(phrase: string): string {
  return phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ -]');
}

/**
 * One alternation of every region phrase, longest first so "asia pacific"
 * and "united states" win over the shorter phrases inside them. A
 * restriction may name several regions ("US or Canada only"); any one of
 * them satisfies it, so the capture is the whole list.
 */
const REGION_PHRASE = REMOTE_REGIONS.flatMap((region) => region.phrases)
  .sort((a, b) => b.length - a.length)
  .map(phrasePattern)
  .join('|');
const REGION_LIST = `((?:the\\s+)?(?:${REGION_PHRASE})(?:\\s*(?:,|\\/|&|\\bor\\b|\\band\\b)\\s*(?:the\\s+)?(?:${REGION_PHRASE}))*)`;
const L = REGION_LIST;

/**
 * Explicit restriction wording only ("Remote (Canada only)", "EU residents
 * only", "must be based in …", "anywhere in Canada"). A bare country in
 * the location is where the employer sits, not proof of an eligibility
 * rule, and stays unrestricted.
 */
const HARD_RESTRICTION_RES: readonly RegExp[] = [
  new RegExp(
    `\\b${L}\\s+(?:remote\\s+)?(?:only|residents?\\s+only|candidates?\\s+only|applicants?\\s+only)\\b`,
    'g',
  ),
  new RegExp(`\\bonly\\s+(?:in|from|within)\\s+${L}\\b`, 'g'),
  new RegExp(`\\bonly\\s+to\\s+(?:residents?\\s+of\\s+${L}|${L}\\s+residents?)\\b`, 'g'),
  new RegExp(`\\bonly\\s+${L}\\s+residents?\\b`, 'g'),
  new RegExp(`\\bresidents?\\s+of\\s+${L}\\s+only\\b`, 'g'),
  new RegExp(
    `\\b(?:must|are required to|is required to|required to|need to|needs to|have to|has to)\\s+(?:currently\\s+)?(?:be\\s+)?(?:based|located|resident|residing|reside|living|live|situated|domiciled)\\s+(?:in|within)\\s+${L}\\b`,
    'g',
  ),
  new RegExp(
    `\\b(?:candidates?|applicants?)\\s+(?:residing|resident|based|located|living)\\s+(?:in|within)\\s+${L}\\b`,
    'g',
  ),
  new RegExp(`\\bremote(?:ly)?\\s+(?:within|in|from)\\s+${L}\\b`, 'g'),
  new RegExp(`\\banywhere\\s+(?:in|within)\\s+${L}\\b`, 'g'),
  new RegExp(`\\bopen\\s+to\\s+(?:residents?\\s+of\\s+${L}|${L}\\s+residents?)\\b`, 'g'),
  new RegExp(`\\b${L}[- ]based\\s+(?:candidates?|applicants?|remote)\\b`, 'g'),
  new RegExp(`\\b(?:based|located|residing|living)\\s+(?:in|within)\\s+${L}\\s+only\\b`, 'g'),
];

/**
 * Preferred-location wording ("Preferred location: Canada", "preference
 * given to candidates based in …", "should be based in …") is a soft
 * restriction: outside it scores partial credit, never unrestricted and
 * never the hard-restriction floor.
 */
const SOFT_RESTRICTION_RES: readonly RegExp[] = [
  new RegExp(`\\bpreferred\\s+location\\s*[:\\-]?\\s*(?:is\\s+)?${L}\\b`, 'g'),
  new RegExp(`\\blocation\\s+preference\\s*[:\\-]?\\s*(?:is\\s+)?${L}\\b`, 'g'),
  new RegExp(
    `\\bpreference\\s+(?:will\\s+be\\s+)?given\\s+to\\s+(?:candidates?\\s+|applicants?\\s+)?(?:based|located|residing|living)\\s+(?:in|within)\\s+${L}\\b`,
    'g',
  ),
  new RegExp(
    `\\b(?:candidates?|applicants?)\\s+(?:based|located|residing|living)\\s+(?:in|within)\\s+${L}\\s+(?:are\\s+)?preferred\\b`,
    'g',
  ),
  new RegExp(`\\b${L}[- ]based\\s+(?:candidates?\\s+|applicants?\\s+)?preferred\\b`, 'g'),
  new RegExp(
    `\\bideally\\s+(?:you\\s+(?:are|will\\s+be)\\s+)?(?:based|located|residing|living)\\s+(?:in|within)\\s+${L}\\b`,
    'g',
  ),
  new RegExp(
    `\\bshould\\s+(?:be\\s+)?(?:based|located|resident|residing|reside|living|live)\\s+(?:in|within)\\s+${L}\\b`,
    'g',
  ),
  new RegExp(
    `\\bprefer(?:red)?\\s+(?:candidates?\\s+|applicants?\\s+)?(?:based|located|residing|living)\\s+(?:in|within)\\s+${L}\\b`,
    'g',
  ),
];

const REGION_PHRASE_RES = new Map(
  REMOTE_REGIONS.map((region) => [
    region.id,
    new RegExp(`\\b(?:${region.phrases.map(phrasePattern).join('|')})\\b`),
  ]),
);
const REGION_PLACE_RES = new Map(
  REMOTE_REGIONS.map((region) => [
    region.id,
    new RegExp(
      `\\b(?:${[...region.phrases, ...(region.places ?? [])].map(phrasePattern).join('|')})\\b`,
    ),
  ]),
);
/** City/state names only, without the region's own phrases. */
const REGION_CITY_RES = new Map(
  REMOTE_REGIONS.filter((region) => (region.places ?? []).length > 0).map((region) => [
    region.id,
    new RegExp(`\\b(?:${(region.places ?? []).map(phrasePattern).join('|')})\\b`),
  ]),
);

/** Supranational regions; every other region id is a country. */
const SUPRANATIONAL = new Set([
  'eu',
  'eea',
  'europe',
  'emea',
  'apac',
  'asia',
  'oceania',
  'north-america',
  'latam',
  'americas',
  'middle-east',
  'africa',
]);

/**
 * Regions a place states outright, as a standalone segment: the
 * "Pakistan" in "Hyderabad, Pakistan", the "Canada" in "Remote - Canada,
 * US", a parenthetical "(Canada only)". A country word buried in a
 * qualifier is not a stated country — "Chennai (US shift)" and "Chennai
 * (England client)" are Chennai postings, and reading the qualifier as
 * the country turned a same-metro match into a different-country miss.
 */
function statedRegions(place: string, countriesOnly = false): Set<string> {
  const segments = regionText(place)
    .split(/[,/|;]|\s+[-–—]\s+/)
    .flatMap((segment) => {
      const trimmed = segment.trim();
      // Parenthetical contents are segments of their own, so "(Canada
      // only)" states Canada while "(US shift)" states nothing; the
      // text outside the parentheses is judged without them.
      const parenthetical = [...trimmed.matchAll(/\(([^)]*)\)/g)].map((match) => match[1] ?? '');
      return [trimmed.replace(/\([^)]*\)/g, ' ').trim(), ...parenthetical];
    })
    .map((segment) => segment.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const found = new Set<string>();
  for (const region of REMOTE_REGIONS) {
    if (countriesOnly && SUPRANATIONAL.has(region.id)) continue;
    const exact = new RegExp(
      `^(?:the\\s+)?(?:${region.phrases.map(phrasePattern).join('|')})(?:\\s+only)?$`,
    );
    if (segments.some((segment) => exact.test(segment))) found.add(region.id);
  }
  return found;
}

/** Countries a place states outright ("Hyderabad, Pakistan" → Pakistan). */
function statedCountries(place: string): Set<string> {
  return statedRegions(place, true);
}

/**
 * Countries a place implies through a known city or state ("Toronto" →
 * Canada, "Chennai (US shift)" → India). The shared `countryOfPlace`
 * trusts any country word anywhere in the string, so it is only a
 * fallback when no city or state implies anything ("based in India"):
 * a qualifier like a US shift must not move Chennai to the US.
 */
function impliedCountries(place: string): Set<string> {
  const found = new Set<string>();
  for (const city of citiesOf(place)) {
    const country = countryOfPlace(city.name);
    if (country) found.add(country);
  }
  const text = regionText(place);
  for (const region of REMOTE_REGIONS) {
    if (SUPRANATIONAL.has(region.id)) continue;
    if (REGION_CITY_RES.get(region.id)?.test(text)) found.add(region.id);
  }
  if (found.size === 0) {
    const fallback = countryOfPlace(place);
    if (fallback) found.add(fallback);
  }
  return found;
}

/** Every region a captured restriction list names. */
function regionsNamedIn(list: string): string[] {
  return REMOTE_REGIONS.filter((region) => REGION_PHRASE_RES.get(region.id)?.test(list)).map(
    (region) => region.id,
  );
}

function collectRestrictions(text: string, patterns: readonly RegExp[]): Set<string> {
  const found = new Set<string>();
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      for (const capture of match.slice(1)) {
        if (capture) for (const id of regionsNamedIn(capture)) found.add(id);
      }
    }
  }
  return found;
}

const PREFERENCE_MARKER_RE = /\bprefer\w*\b|\bideally\b|\bnice to have\b|\ba plus\b/;

/**
 * Sentences that can carry a hard rule. Interrogative chunks are
 * screening questions, not stated requirements ("Are you legally
 * authorized to work in the United States?" must not cap anyone), so
 * they are dropped. A preference clause is removed clause-by-clause
 * rather than dropping its whole sentence: "must be authorized to work
 * in Canada and French speakers are preferred" keeps the hard rule,
 * while a sentence whose only content is the preference ("candidates
 * based in Canada are preferred") is soft and drops out entirely.
 */
function hardSentences(text: string): string[] {
  // Dotted abbreviations would otherwise split mid-phrase ("U.S. work
  // authorization required" at the second dot).
  const protectedText = text
    .replace(/\bu\.s\.a\./g, 'usa')
    .replace(/\bu\.s\./g, 'us')
    .replace(/\bu\.k\./g, 'uk')
    .replace(/\bu\.a\.e\./g, 'uae')
    .replace(/\be\.g\./g, 'eg')
    .replace(/\bi\.e\./g, 'ie');
  const sentences: string[] = [];
  for (const raw of protectedText.split(/(?<=[.!?])\s+|\n+|\|/)) {
    let sentence = raw.trim();
    if (!sentence || sentence.endsWith('?')) continue;
    if (PREFERENCE_MARKER_RE.test(sentence)) {
      // Parenthetical, trailing/middle, then leading preference clauses.
      sentence = sentence.replace(/\([^)]*\)/g, (parenthetical) =>
        PREFERENCE_MARKER_RE.test(parenthetical) ? ' ' : parenthetical,
      );
      sentence = sentence.replace(
        /\s*(?:,|;|\band\b|\bbut\b)\s*[^,;]*(?:\bprefer\w*\b|\bideally\b|\bnice to have\b|\ba plus\b)[^,;]*(?=\s*(?:,|;|$|[.!]$))/g,
        '',
      );
      sentence = sentence.replace(
        /^[^,;]*(?:\bprefer\w*\b|\bideally\b|\bnice to have\b|\ba plus\b)[^,;]*\s*(?:,|;|\band\b|\bbut\b)\s*/,
        '',
      );
      sentence = sentence.replace(/\s+/g, ' ').trim();
      // A preference marker governing the whole remaining sentence is a
      // soft rule, unless a hard modal in the same sentence says the
      // requirement itself is not optional.
      if (
        PREFERENCE_MARKER_RE.test(sentence) &&
        !/\b(?:must|required|requirement|cannot|can't|not eligible|not open)\b/.test(sentence)
      ) {
        continue;
      }
      if (!sentence) continue;
    }
    sentences.push(sentence);
  }
  return sentences;
}

/** Comma/semicolon/conjunction clauses of one sentence. */
function clausesOf(sentence: string): string[] {
  return sentence
    .split(/\s*(?:,|;)\s*|\s+\band\b\s+|\s+\bbut\b\s+/)
    .map((clause) => clause.trim())
    .filter(Boolean);
}

/**
 * The regions a remote role is restricted to, split hard/soft. Preference
 * clauses are removed before the hard scan so "candidates based in Canada
 * are preferred" is not also read as a hard eligibility rule; an explicit
 * worldwide statement cancels a soft preference but never a hard rule.
 */
function remoteRestriction(job: Job): { hard: Set<string>; soft: Set<string> } {
  const text = regionText(`${job.location}\n${job.title}\n${job.descriptionText}`);
  // Cheap superset of every pattern trigger above, so an unrestricted
  // posting never pays for twenty large-alternation scans of its body.
  // Keep in step with the pattern lists.
  if (
    !/\bonly\b|\bmust\b|\brequired\b|\bneeds? to\b|\bhave to\b|\bbased\b|\bresid\w*\b|\blocated\b|\bliving\b|\banywhere\b|\bopen to\b|\bprefer\w*\b|\bideally\b|\bshould\b|\bremote(?:ly)?\s+(?:within|in|from)\b/.test(
      text,
    )
  ) {
    return { hard: new Set(), soft: new Set() };
  }
  const soft = collectRestrictions(text, SOFT_RESTRICTION_RES);
  if (
    /\banywhere in the world\b|\bworldwide\b|\bfrom any country\b|\bremote globally\b|\bglobally remote\b/.test(
      text,
    )
  ) {
    soft.clear();
  }
  const hardText = hardSentences(text).join('\n');
  return { hard: collectRestrictions(hardText, HARD_RESTRICTION_RES), soft };
}

/** Containing regions of `id`, transitively (Germany → EU → Europe → EMEA). */
function regionAncestors(id: string): Set<string> {
  const out = new Set<string>();
  const queue = [...(REGION_BY_ID.get(id)?.within ?? [])];
  while (queue.length > 0) {
    const next = queue.pop() as string;
    if (out.has(next)) continue;
    out.add(next);
    queue.push(...(REGION_BY_ID.get(next)?.within ?? []));
  }
  return out;
}

/**
 * Regions the candidate's known places put them in: `direct` as named,
 * `expanded` with every containing region. Preferred locations count, as
 * they did for the India/US/UK check this replaces. Eligibility checks
 * (work authorisation, exclusion, timezone) pass `homeOnly`: wanting to
 * move somewhere is intent that can satisfy a residence restriction, but
 * it is not legal authorisation, a current base, or a current timezone.
 */
function candidateRegions(
  candidate: CandidateContext,
  homeOnly = false,
): {
  direct: Set<string>;
  expanded: Set<string>;
} {
  const direct = new Set<string>();
  const places = homeOnly
    ? [candidate.homeLocation]
    : [candidate.homeLocation, ...candidate.locations];
  for (const place of places) {
    // A stated country suppresses same-name-city implications that
    // conflict with it: "Hyderabad, Pakistan" is not in India, "London,
    // Canada" is not in the UK, "Paris, Texas, US" is not in France,
    // and "San Jose, Costa Rica" is not in the US. Compatible
    // implications survive ("Berlin, Europe" is still Germany).
    const stated = statedRegions(place);
    // Without a stated region, the city/state implication anchors the
    // place instead, so a qualifier country word ("Chennai (US
    // shift)") cannot add a second, conflicting home region.
    const anchor = stated.size > 0 ? stated : impliedCountries(place);
    const compatible = (id: string) =>
      anchor.size === 0 ||
      [...anchor].some(
        (explicit) =>
          explicit === id || regionAncestors(id).has(explicit) || regionAncestors(explicit).has(id),
      );
    for (const id of stated) direct.add(id);
    for (const id of impliedCountries(place)) if (compatible(id)) direct.add(id);
    const text = regionText(place);
    for (const region of REMOTE_REGIONS) {
      if (compatible(region.id) && REGION_PLACE_RES.get(region.id)?.test(text)) {
        direct.add(region.id);
      }
    }
  }
  const expanded = new Set(direct);
  for (const id of direct) for (const ancestor of regionAncestors(id)) expanded.add(ancestor);
  return { direct, expanded };
}

/* -------------------------------------------------------------------------- */
/* Eligibility caps (7.05 siblings): work authorisation, excluded regions,   */
/* timezone overlap. Each is a cap on the location score, never a raise: a   */
/* stated requirement the candidate's home region cannot meet must not be    */
/* averaged away by a matching city or an unrestricted-remote headline, and  */
/* an unknown home region stays unknown (0.5), never a fabricated mismatch.  */
/* Reason codes reuse the existing location templates; no new copy.          */
/* -------------------------------------------------------------------------- */

interface LocationCap {
  score: number;
  reason: string;
  reasonCode: 'locationOutside' | 'locationUnstated';
}

/**
 * Work-authorisation wording naming a region ("must be authorized to work
 * in Canada", "right to work in the UK", "US work authorization required").
 * A bare mention of sponsorship is not enough on its own; see the
 * no-sponsorship rule in `eligibilityCap`.
 */
const WORK_AUTH_RES: readonly RegExp[] = [
  new RegExp(
    `\\b(?:legally\\s+)?(?:authorized|authorised|eligible|entitled|permitted|able|allowed)\\s+to\\s+work\\s+(?:in|within)\\s+${L}\\b`,
    'g',
  ),
  new RegExp(
    `\\b(?:right|permission|authorization|authorisation|eligibility)[-\\s]+to[-\\s]+work\\s+(?:in|within)\\s+${L}\\b`,
    'g',
  ),
  new RegExp(
    `\\bwork\\s+(?:authorization|authorisation|permit|visa)\\s+(?:for|in)\\s+${L}\\b`,
    'g',
  ),
  // "Canada work visa required" is a requirement; "US work visa
  // sponsorship" is an offer, so sponsorship after the visa cancels it.
  new RegExp(
    `\\b${L}\\s+work\\s+(?:authorization|authorisation|permit|visa)\\b(?!\\s+sponsorship\\b)`,
    'g',
  ),
  new RegExp(`\\b(?:authorization|authorisation)\\s+(?:to\\s+work\\s+)?(?:in|for)\\s+${L}\\b`, 'g'),
];

/**
 * Excluded-region wording ("worldwide except India", "we cannot hire
 * candidates based in India", "India residents are not eligible"). The
 * named regions are where the candidate must NOT be based — reading them
 * as an allowed list would invert the posting.
 */
const EXCLUDED_REGION_RES: readonly RegExp[] = [
  new RegExp(
    `\\bnot\\s+(?:open|available)\\s+to\\s+(?:candidates?\\s+|applicants?\\s+|residents?\\s+)?(?:based\\s+|located\\s+|residing\\s+|living\\s+)?(?:in\\s+|from\\s+|of\\s+)?${L}\\b`,
    'g',
  ),
  new RegExp(
    `\\b(?:cannot|can not|can't|unable to|do not|don't|will not|won't|not able to)\\s+(?:currently\\s+)?(?:hire|employ|engage|onboard|contract with)\\s+(?:candidates?\\s+|applicants?\\s+|anyone\\s+|people\\s+)?(?:based\\s+|located\\s+|residing\\s+|living\\s+)?(?:in|from)\\s+${L}\\b`,
    'g',
  ),
  new RegExp(`\\bnot\\s+(?:hiring|employing)\\s+(?:candidates?\\s+)?(?:in|from)\\s+${L}\\b`, 'g'),
  new RegExp(
    `\\b${L}\\s+(?:residents?|candidates?|applicants?)\\s+(?:are\\s+)?not\\s+(?:eligible|considered|accepted)\\b`,
    'g',
  ),
  new RegExp(
    `\\b${L}[- ]based\\s+(?:candidates?|applicants?)\\s+(?:are\\s+)?not\\s+(?:eligible|considered|accepted)\\b`,
    'g',
  ),
  new RegExp(
    `\\b(?:candidates?|applicants?|residents?)\\s+(?:based\\s+|located\\s+|residing\\s+|living\\s+)?(?:in|from)\\s+${L}\\s+(?:are\\s+)?not\\s+(?:eligible|considered|accepted)\\b`,
    'g',
  ),
  new RegExp(
    `\\bno\\s+(?:candidates?|applicants?)\\s+(?:based\\s+|located\\s+|residing\\s+)?(?:in|from)\\s+${L}\\b`,
    'g',
  ),
];

/**
 * Bare "except/excluding <region>" is only an eligibility exclusion
 * with eligibility context in its sentence: "worldwide except India"
 * excludes, "benefits vary by country, excluding India where a separate
 * plan applies" and "remote except in India, where it is hybrid" do
 * not. Kept apart from the strong patterns above, which carry their
 * context in the wording itself.
 */
const BARE_EXCEPT_RE = new RegExp(
  `\\b(?:except|excluding|excludes?)\\s+(?:for\\s+)?(?:candidates?\\s+|applicants?\\s+)?(?:based\\s+|located\\s+|residing\\s+|living\\s+)?(?:in\\s+|from\\s+)?${L}\\b`,
  'g',
);
const EXCLUSION_CONTEXT_RE =
  /\b(?:worldwide|globally|global|anywhere|any country|all countries|every country|countries|regions|candidates?|applicants?|residents?|hiring|hire|eligible|eligibility|open to|apply|applications?|remote|work from|based|located|residing|living)\b/;
const EXCLUSION_VETO_RE =
  /\b(?:benefits?|compensation|insurance|perks?|leave|salary|payroll|pension|401\(?k\)?|separate plan)\b/;

/** "No visa sponsorship" style wording; sponsorship on offer never matches. */
const NO_SPONSORSHIP_RE =
  /\bno\s+(?:visa\s+|work\s+)?sponsorship\b|\bsponsorship\s+(?:is\s+)?not\s+(?:available|offered|provided)\b|\bsponsorship\s+(?:is\s+)?unavailable\b|\bnot\s+sponsoring\b|\b(?:unable to|cannot|can not|can't|do not|don't|will not|won't)\s+(?:offer\s+|provide\s+)?(?:visa\s+)?sponsor(?:ship)?\b|\bwithout\s+(?:visa\s+)?sponsorship\b/;

/**
 * Sponsorship on offer cancels an authorisation requirement in the
 * same sentence: the employer will arrange the permission, so lacking
 * it today is not ineligibility. "No sponsorship available" is the
 * opposite statement and never counts (checked against
 * `NO_SPONSORSHIP_RE` at the call site).
 */
const SPONSORSHIP_AVAILABLE_RE =
  /\b(?:visa\s+|work\s+)?sponsorship\s+(?:is\s+|will\s+be\s+)?(?:available|provided|offered|arranged)\b|\bsponsorship\s+for\s+(?:candidates?|applicants?)\b|\bwe\s+sponsor\b|\b(?:can|could|will|able to|happy to|willing to)\s+sponsor\b|\boffers?\s+(?:\w+\s+){0,3}?(?:visa\s+)?sponsorship\b|\bprovides?\s+(?:visa\s+)?sponsorship\b/;

/**
 * Negated requirement wording in a clause cancels the authorisation
 * or timezone rule in that clause ("work authorization in Canada is
 * not required", "no need to overlap 4 hours with EST"). Deliberately
 * scoped to need/require verbs: a bare "do not" would also cancel
 * "do not apply unless authorized…", which is a real requirement.
 */
const REQUIREMENT_NEGATION_RE =
  /\b(?:do not|does not|don't|doesn't|did not|will not|won't|would not)\s+(?:need|have to|require)\b|\bneed not\b|\bno need\b|\bnot\s+(?:required|necessary|needed)\b|\b(?:isn't|aren't|is not|are not)\s+(?:required|necessary|needed)\b|\bno\s+(?:requirement|work authorization|work authorisation|authorization|authorisation)\b|\bno\b[^,;]{0,30}\brequired\b|\bwithout\s+(?:needing|requiring)\b/;

/**
 * Authorisation required without naming a region ("must have valid
 * work authorization"). The region then comes from the posting's own
 * place, exactly as with no-sponsorship wording.
 */
const GENERIC_AUTH_RE =
  /\b(?:must|required to|need to|needs to|have to|has to)\s+(?:have|hold|possess)\s+(?:a\s+|an\s+|valid\s+|legal\s+|current\s+)*(?:work\s+)?(?:authorization|authorisation|permit|visa|right[- ]to[- ]work)\b|\bvalid\s+work\s+(?:authorization|authorisation|permit)\b|\bwork\s+(?:authorization|authorisation|permit)\s+(?:is\s+)?required\b|\bright[- ]to[- ]work\s+(?:is\s+)?required\b|\blegally\s+(?:authorized|authorised|eligible)\s+to\s+work\b(?!\s+(?:in|within)\b)/;

/**
 * Sentence-level trigger gate for `eligibilityCap`. Every branch of
 * every pattern above contains at least one of these words (work /
 * authori… / permit / visa / right for authorisation, sponsor for
 * sponsorship, except / exclud / hire / employ / engage / onboard /
 * contract / open / available / eligible / considered / accepted /
 * candidates / applicants / residents for exclusion, overlap / within
 * for timezone), so skipping a sentence without them cannot skip a
 * match. Keep in step with the pattern lists: a new branch whose
 * wording contains none of these words would be dead code, which is
 * exactly the defect this gate replaces.
 */
const ELIGIBILITY_TRIGGER_RE =
  /work|visa|sponsor|except|exclud|hire|hiring|employ|engage|onboard|contract|eligible|considered|accepted|candidates|applicants|residents|overlap|within|authori[sz]|permit|right|permission|open|available/;

/**
 * Named timezones a posting can anchor an overlap requirement to, as UTC
 * offsets in hours. Abbreviations with two common meanings (CST, BST) are
 * left out rather than guessed; IST is India Standard Time here, matching
 * the product's primary market, and is also spelled out in full.
 */
const ZONE_OFFSETS: readonly (readonly [string, number])[] = [
  ['india standard time', 5.5],
  ['central european time', 1],
  ['greenwich mean time', 0],
  ['coordinated universal time', 0],
  ['us eastern time', -5],
  ['us pacific time', -8],
  ['us central time', -6],
  ['us mountain time', -7],
  ['eastern standard time', -5],
  ['eastern daylight time', -4],
  ['pacific standard time', -8],
  ['pacific daylight time', -7],
  ['central standard time', -6],
  ['mountain standard time', -7],
  ['eastern time', -5],
  ['pacific time', -8],
  ['central time', -6],
  ['mountain time', -7],
  ['ist', 5.5],
  ['cest', 2],
  ['cet', 1],
  ['eest', 3],
  ['eet', 2],
  ['gmt', 0],
  ['utc', 0],
  ['edt', -4],
  ['est', -5],
  ['cdt', -5],
  ['mdt', -6],
  ['mst', -7],
  ['pdt', -7],
  ['pst', -8],
  ['akst', -9],
  ['hst', -10],
  ['sast', 2],
  ['gst', 4],
  ['pkt', 5],
  ['sgt', 8],
  ['hkt', 8],
  ['jst', 9],
  ['kst', 9],
  ['aedt', 11],
  ['aest', 10],
  ['nzst', 12],
];
// Numeric offsets first: with bare `utc`/`gmt` earlier in the
// alternation, "UTC+5:30" matched as plain UTC and the offset was lost.
const ZONE_PATTERN = `(?:(?:utc|gmt)\\s*[+-]\\s*\\d{1,2}(?::\\d{2})?|${ZONE_OFFSETS.map(([name]) => phrasePattern(name)).join('|')})`;
/** A zone as overlap wording names it: "the EST timezone", "Eastern-Time". */
const ZONE_CAPTURE = `(?:the\\s+)?(${ZONE_PATTERN})(?:\\s+time ?zone)?`;

function zoneOffsetHours(zone: string): number | null {
  // Numeric first on the raw capture: hyphen normalisation for named
  // zones ("Eastern-Time") would eat the sign in "UTC-5".
  const numeric = /^(?:utc|gmt)\s*([+-])\s*(\d{1,2})(?::(\d{2}))?$/.exec(zone.trim());
  const normalized = zone.trim().replace(/-/g, ' ');
  if (numeric) {
    const magnitude = Number(numeric[2]) + Number(numeric[3] ?? 0) / 60;
    return numeric[1] === '-' ? -magnitude : magnitude;
  }
  const found = ZONE_OFFSETS.find(([name]) => name === normalized);
  return found ? found[1] : null;
}

// Timezone wording: "4 hours of overlap", "minimum 4-hour overlap",
// "overlap 4h with UTC+5:30", "overlap with the EST timezone".
const OVERLAP_RES = [
  new RegExp(
    `\\b(\\d+(?:\\.\\d+)?)\\s*(?:\\+|or more)?\\s*-?\\s*(?:hours?|hrs?|h)\\b\\s*(?:of\\s+)?(?:overlap|overlapping)\\s+with\\s+${ZONE_CAPTURE}\\b`,
    'g',
  ),
  new RegExp(
    `\\boverlap(?:ping)?\\s+(?:of\\s+)?(?:at least\\s+|minimum\\s+(?:of\\s+)?)?(\\d+(?:\\.\\d+)?)\\s*-?\\s*(?:hours?|hrs?|h)\\b\\s+with\\s+${ZONE_CAPTURE}\\b`,
    'g',
  ),
];
const OVERLAP_ZONE_FIRST_RE = new RegExp(
  `\\boverlap\\s+with\\s+${ZONE_CAPTURE}\\b\\s*(?:of\\s+|for\\s+)?(?:at least\\s+)?(\\d+(?:\\.\\d+)?)\\s*-?\\s*(?:hours?|hrs?|h)\\b`,
  'g',
);
const WITHIN_ZONE_RE = new RegExp(
  `\\bwithin\\s+(?:\\+\\/-|\u00b1)?\\s*(\\d+(?:\\.\\d+)?)\\s*-?\\s*(?:hours?|hrs?|h)\\b\\s+of\\s+${ZONE_CAPTURE}\\b`,
  'g',
);
// A stated requirement carries a modal/minimum marker or stands as a
// bare requirement fragment; a descriptive sentence about the
// current team ("team currently has 4 hours of overlap with CET")
// states no requirement and must not cap anyone.
const TIMEZONE_REQUIREMENT_MARKER_RE =
  /\b(?:must|required|requires|requirement|need|needs|at least|minimum|min\.|expected|ability|able to|should)\b/;
const TIMEZONE_DESCRIPTIVE_RE = /\b(?:currently|team|we|our|existing|already)\b/;

/**
 * A bare region-list clause ("…in the US and Canada") continues a
 * negated authorisation clause's list; a clause with its own rule
 * does not.
 */
const BARE_REGION_LIST_RE = new RegExp(
  `^(?:the\\s+)?(?:${REGION_PHRASE})(?:\\s*(?:,|\\bor\\b|\\band\\b)\\s*(?:the\\s+)?(?:${REGION_PHRASE}))*$`,
);

/**
 * UTC-offset range per known home city in a multi-zone country,
 * daylight saving included, keyed by region first: the same city name
 * in another country ("London, Canada", "San Jose, Costa Rica") must
 * not inherit this city's offsets, so a city only narrows the range
 * when its region is one the home place already resolves to. Only
 * cities the region table or the coordinate table already names are
 * listed; an unlisted city keeps the whole-country range and its
 * benefit of the doubt. Explicit offsets, never longitude-derived:
 * political zones, half-hours and daylight-saving rules do not follow
 * longitude.
 */
const CITY_OFFSET_RANGES: Readonly<
  Record<string, Readonly<Record<string, readonly [number, number]>>>
> = {
  us: {
    austin: [-6, -5],
    chicago: [-6, -5],
    dallas: [-6, -5],
    houston: [-6, -5],
    seattle: [-8, -7],
    'los angeles': [-8, -7],
    'san diego': [-8, -7],
    portland: [-8, -7],
    'san francisco': [-8, -7],
    'bay area': [-8, -7],
    'palo alto': [-8, -7],
    'mountain view': [-8, -7],
    'san jose': [-8, -7],
    sunnyvale: [-8, -7],
    boston: [-5, -4],
    atlanta: [-5, -4],
    miami: [-5, -4],
    'washington dc': [-5, -4],
    'new york': [-5, -4],
    nyc: [-5, -4],
    brooklyn: [-5, -4],
    'jersey city': [-5, -4],
    denver: [-7, -6],
    // Arizona does not observe daylight saving.
    phoenix: [-7, -7],
  },
  canada: {
    toronto: [-5, -4],
    montreal: [-5, -4],
    ottawa: [-5, -4],
    waterloo: [-5, -4],
    kitchener: [-5, -4],
    vancouver: [-8, -7],
    calgary: [-7, -6],
    edmonton: [-7, -6],
    winnipeg: [-6, -5],
    halifax: [-4, -3],
  },
  mexico: {
    'mexico city': [-6, -6],
    guadalajara: [-6, -6],
    monterrey: [-6, -6],
  },
  brazil: {
    'sao paulo': [-3, -3],
    'rio de janeiro': [-3, -3],
    'belo horizonte': [-3, -3],
  },
  australia: {
    sydney: [10, 11],
    melbourne: [10, 11],
    canberra: [10, 11],
    brisbane: [10, 10],
    perth: [8, 8],
    adelaide: [9.5, 10.5],
  },
  indonesia: {
    jakarta: [7, 7],
    bandung: [7, 7],
    surabaya: [7, 7],
  },
};

/**
 * UTC-offset range per known home state/province in a multi-zone
 * country, daylight saving included, region-keyed like the city table:
 * "Ontario, US" and "Tbilisi, Georgia" inherit nothing from another
 * country's subdivision. A subdivision spanning zones takes the union
 * of its zones (Texas includes El Paso mountain time), keeping the
 * benefit of the doubt inside the subdivision; a named city still
 * narrows further and takes precedence over its subdivision.
 */
const SUBDIVISION_OFFSET_RANGES: Readonly<
  Record<string, Readonly<Record<string, readonly [number, number]>>>
> = {
  us: {
    alabama: [-6, -5],
    alaska: [-9, -8],
    arizona: [-7, -6],
    arkansas: [-6, -5],
    california: [-8, -7],
    colorado: [-7, -6],
    connecticut: [-5, -4],
    delaware: [-5, -4],
    'district of columbia': [-5, -4],
    florida: [-6, -4],
    georgia: [-5, -4],
    hawaii: [-10, -10],
    idaho: [-8, -6],
    illinois: [-6, -5],
    indiana: [-6, -4],
    iowa: [-6, -5],
    kansas: [-7, -5],
    kentucky: [-6, -4],
    louisiana: [-6, -5],
    maine: [-5, -4],
    maryland: [-5, -4],
    massachusetts: [-5, -4],
    michigan: [-6, -4],
    minnesota: [-6, -5],
    mississippi: [-6, -5],
    missouri: [-6, -5],
    montana: [-7, -6],
    nebraska: [-7, -5],
    nevada: [-8, -7],
    'new hampshire': [-5, -4],
    'new jersey': [-5, -4],
    'new mexico': [-7, -6],
    'new york': [-5, -4],
    'north carolina': [-5, -4],
    'north dakota': [-7, -5],
    ohio: [-5, -4],
    oklahoma: [-6, -5],
    oregon: [-8, -6],
    pennsylvania: [-5, -4],
    'rhode island': [-5, -4],
    'south carolina': [-5, -4],
    'south dakota': [-7, -5],
    tennessee: [-6, -4],
    texas: [-7, -5],
    utah: [-7, -6],
    vermont: [-5, -4],
    virginia: [-5, -4],
    'washington state': [-8, -7],
    'west virginia': [-5, -4],
    wisconsin: [-6, -5],
    wyoming: [-7, -6],
  },
  canada: {
    'british columbia': [-8, -6],
    alberta: [-7, -6],
    saskatchewan: [-6, -6],
    manitoba: [-6, -5],
    ontario: [-6, -4],
    quebec: [-5, -4],
    'new brunswick': [-4, -3],
    'nova scotia': [-4, -3],
    'prince edward island': [-4, -3],
    'newfoundland and labrador': [-4, -2.5],
    yukon: [-7, -7],
    'northwest territories': [-7, -6],
    nunavut: [-7, -4],
  },
  australia: {
    'new south wales': [9.5, 11],
    victoria: [10, 11],
    queensland: [10, 10],
    'south australia': [9.5, 10.5],
    'western australia': [8, 8],
    tasmania: [10, 11],
    'northern territory': [9.5, 9.5],
    'australian capital territory': [10, 11],
  },
  mexico: {
    aguascalientes: [-6, -6],
    'baja california': [-8, -7],
    'baja california sur': [-7, -7],
    campeche: [-6, -6],
    chiapas: [-6, -6],
    chihuahua: [-7, -5],
    'ciudad de mexico': [-6, -6],
    coahuila: [-6, -5],
    colima: [-6, -6],
    'distrito federal': [-6, -6],
    durango: [-6, -6],
    'estado de mexico': [-6, -6],
    guanajuato: [-6, -6],
    guerrero: [-6, -6],
    hidalgo: [-6, -6],
    jalisco: [-6, -6],
    michoacan: [-6, -6],
    morelos: [-6, -6],
    nayarit: [-7, -6],
    'nuevo leon': [-6, -5],
    oaxaca: [-6, -6],
    puebla: [-6, -6],
    queretaro: [-6, -6],
    'quintana roo': [-5, -5],
    'san luis potosi': [-6, -6],
    sinaloa: [-7, -7],
    sonora: [-7, -7],
    tabasco: [-6, -6],
    tamaulipas: [-6, -5],
    tlaxcala: [-6, -6],
    veracruz: [-6, -6],
    yucatan: [-6, -6],
    zacatecas: [-6, -6],
  },
  brazil: {
    acre: [-5, -5],
    alagoas: [-3, -3],
    amapa: [-3, -3],
    amazonas: [-5, -4],
    bahia: [-3, -3],
    ceara: [-3, -3],
    'distrito federal': [-3, -3],
    espirito: [-3, -3],
    goias: [-3, -3],
    maranhao: [-3, -3],
    'mato grosso': [-4, -4],
    'mato grosso do sul': [-4, -4],
    'minas gerais': [-3, -3],
    para: [-3, -3],
    paraiba: [-3, -3],
    parana: [-3, -3],
    pernambuco: [-3, -2],
    piaui: [-3, -3],
    'rio de janeiro': [-3, -3],
    'rio grande do norte': [-3, -3],
    'rio grande do sul': [-3, -3],
    rondonia: [-4, -4],
    roraima: [-4, -4],
    'santa catarina': [-3, -3],
    santo: [-3, -3],
    'sao paulo': [-3, -3],
    sergipe: [-3, -3],
    tocantins: [-3, -3],
  },
  indonesia: {
    aceh: [7, 7],
    bali: [8, 8],
    'bangka belitung': [7, 7],
    banten: [7, 7],
    bengkulu: [7, 7],
    'central java': [7, 7],
    'central kalimantan': [7, 7],
    'central papua': [9, 9],
    'central sulawesi': [8, 8],
    'di yogyakarta': [7, 7],
    'dki jakarta': [7, 7],
    'east java': [7, 7],
    'east kalimantan': [8, 8],
    'east nusa tenggara': [8, 8],
    gorontalo: [8, 8],
    'highland papua': [9, 9],
    jakarta: [7, 7],
    jambi: [7, 7],
    'jawa barat': [7, 7],
    'jawa tengah': [7, 7],
    'jawa timur': [7, 7],
    'kalimantan barat': [7, 7],
    'kalimantan selatan': [8, 8],
    'kalimantan tengah': [7, 7],
    'kalimantan timur': [8, 8],
    'kalimantan utara': [8, 8],
    'kepulauan riau': [7, 7],
    lampung: [7, 7],
    maluku: [9, 9],
    'maluku utara': [9, 9],
    'north kalimantan': [8, 8],
    'north maluku': [9, 9],
    'north sulawesi': [8, 8],
    'north sumatra': [7, 7],
    'nusa tenggara': [8, 8],
    'nusa tenggara barat': [8, 8],
    'nusa tenggara timur': [8, 8],
    papua: [9, 9],
    'papua barat': [9, 9],
    'papua barat daya': [9, 9],
    'papua pegunungan': [9, 9],
    'papua selatan': [9, 9],
    'papua tengah': [9, 9],
    riau: [7, 7],
    'riau islands': [7, 7],
    'south kalimantan': [8, 8],
    'south papua': [9, 9],
    'south sulawesi': [8, 8],
    'south sumatra': [7, 7],
    'southeast sulawesi': [8, 8],
    'southwest papua': [9, 9],
    sulawesi: [8, 8],
    'sulawesi barat': [8, 8],
    'sulawesi selatan': [8, 8],
    'sulawesi tengah': [8, 8],
    'sulawesi tenggara': [8, 8],
    'sulawesi utara': [8, 8],
    'sumatera barat': [7, 7],
    'sumatera selatan': [7, 7],
    'sumatera utara': [7, 7],
    sumatra: [7, 7],
    'west java': [7, 7],
    'west kalimantan': [7, 7],
    'west nusa tenggara': [8, 8],
    'west papua': [9, 9],
    'west sulawesi': [8, 8],
    'west sumatra': [7, 7],
    yogyakarta: [7, 7],
  },
};

/**
 * Plausible UTC-offset range per home region, daylight saving included.
 * Multi-zone countries keep their full range and the candidate gets the
 * benefit of the doubt: only a requirement no offset in the range can
 * meet is a mismatch. The narrowest matching region wins, so a Berlin
 * home is graded as Germany, not as all of EMEA.
 */
const REGION_OFFSET_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  india: [5.5, 5.5],
  pakistan: [5, 5],
  bangladesh: [6, 6],
  'sri-lanka': [5.5, 5.5],
  nepal: [5.75, 5.75],
  singapore: [8, 8],
  china: [8, 8],
  taiwan: [8, 8],
  'hong-kong': [8, 8],
  malaysia: [8, 8],
  philippines: [8, 8],
  japan: [9, 9],
  'south-korea': [9, 9],
  vietnam: [7, 7],
  thailand: [7, 7],
  indonesia: [7, 9],
  australia: [8, 11],
  'new-zealand': [12, 13],
  uae: [4, 4],
  'saudi-arabia': [3, 3],
  qatar: [3, 3],
  israel: [2, 3],
  turkey: [3, 3],
  egypt: [2, 3],
  'south-africa': [2, 2],
  nigeria: [1, 1],
  kenya: [3, 3],
  ghana: [0, 0],
  uk: [0, 1],
  ireland: [0, 1],
  portugal: [0, 1],
  germany: [1, 2],
  france: [1, 2],
  netherlands: [1, 2],
  spain: [1, 2],
  italy: [1, 2],
  poland: [1, 2],
  sweden: [1, 2],
  denmark: [1, 2],
  norway: [1, 2],
  austria: [1, 2],
  belgium: [1, 2],
  czechia: [1, 2],
  hungary: [1, 2],
  croatia: [1, 2],
  slovakia: [1, 2],
  slovenia: [1, 2],
  luxembourg: [1, 2],
  malta: [1, 2],
  finland: [2, 3],
  greece: [2, 3],
  romania: [2, 3],
  bulgaria: [2, 3],
  lithuania: [2, 3],
  latvia: [2, 3],
  estonia: [2, 3],
  cyprus: [2, 3],
  ukraine: [2, 3],
  serbia: [1, 2],
  switzerland: [1, 2],
  iceland: [0, 0],
  us: [-10, -4],
  canada: [-8, -2.5],
  mexico: [-8, -5],
  brazil: [-5, -2],
  argentina: [-3, -3],
  colombia: [-5, -5],
  chile: [-4, -3],
  peru: [-5, -5],
  'costa-rica': [-6, -6],
  eu: [0, 3],
  eea: [0, 3],
  europe: [-1, 3],
  emea: [-1, 4],
  asia: [3, 9],
  apac: [5, 13],
  oceania: [8, 13],
  'north-america': [-10, -2.5],
  latam: [-8, -3],
  americas: [-10, -2.5],
  'middle-east': [2, 4],
  africa: [-1, 4],
};

/** Smallest circular distance between two UTC offsets, in hours. */
function offsetDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 24;
  return Math.min(diff, 24 - diff);
}

/**
 * The strongest cap from the posting's stated eligibility requirements, or
 * null when none apply or the candidate clearly meets them all.
 *
 * Extraction is per sentence, because cancellation is: sponsorship on
 * offer cancels the authorisation rule in its sentence, a negated
 * clause cancels its own rule, and a question states no rule at all.
 * The previous whole-posting trigger gate was not a superset of the
 * patterns, so whole branches ("able to work in Canada", "we do not
 * hire candidates in India", "within 3 hours of CET") were dead and
 * scored as unrestricted; the sentence gate below is a superset by
 * construction (see `ELIGIBILITY_TRIGGER_RE`).
 */
function eligibilityCap(job: Job, candidate: CandidateContext): LocationCap | null {
  const text = regionText(`${job.location}\n${job.title}\n${job.descriptionText}`);
  const sentences = hardSentences(text);

  const caps: LocationCap[] = [];
  const outside = (reason: string): LocationCap => ({
    score: 0.2,
    reason,
    reasonCode: 'locationOutside',
  });
  const unknown = (reason: string): LocationCap => ({
    score: 0.5,
    reason,
    reasonCode: 'locationUnstated',
  });
  const home = candidateRegions(candidate, true);

  const authRegions = new Set<string>();
  const excludedRegions = new Set<string>();
  const requirements: { kind: 'overlap' | 'within'; hours: number; zone: number }[] = [];
  let genericAuth = false;
  let noSponsorship = false;

  for (const sentence of sentences) {
    if (!ELIGIBILITY_TRIGGER_RE.test(sentence)) continue;
    const clauses = clausesOf(sentence);
    const sponsorshipAvailable =
      SPONSORSHIP_AVAILABLE_RE.test(sentence) && !NO_SPONSORSHIP_RE.test(sentence);
    if (NO_SPONSORSHIP_RE.test(sentence)) noSponsorship = true;

    // Work authorisation naming a region. Sponsorship on offer in the
    // sentence cancels it; a negated clause cancels the regions its
    // own clause names (plus a bare region-list continuation clause).
    if (!sponsorshipAvailable) {
      const sentenceAuth = collectRestrictions(sentence, WORK_AUTH_RES);
      const cancelled = new Set<string>();
      clauses.forEach((clause, index) => {
        if (!REQUIREMENT_NEGATION_RE.test(clause)) return;
        for (const id of collectRestrictions(clause, WORK_AUTH_RES)) cancelled.add(id);
        for (let next = index + 1; next < clauses.length; next += 1) {
          const continuation = (clauses[next] ?? '').replace(/[.!]+$/, '');
          if (!BARE_REGION_LIST_RE.test(continuation)) break;
          for (const id of regionsNamedIn(continuation)) {
            if (sentenceAuth.has(id)) cancelled.add(id);
          }
        }
      });
      for (const id of sentenceAuth) if (!cancelled.has(id)) authRegions.add(id);
      if (
        GENERIC_AUTH_RE.test(sentence) &&
        !clauses.some(
          (clause) => REQUIREMENT_NEGATION_RE.test(clause) && GENERIC_AUTH_RE.test(clause),
        )
      ) {
        genericAuth = true;
      }
    }

    // Excluded regions. A negated exclusion ("we do not exclude
    // candidates in India") and a benefits/compensation sentence state
    // no eligibility rule; bare "except <region>" additionally needs
    // eligibility context and is not a work-mode exception ("remote
    // except in India, where it is hybrid").
    const negatedExclusion =
      /\b(?:do not|does not|don't|doesn't|never)\s+(?:exclude|excluding)\b|\bnot excluded\b|\bno exclusion\b/.test(
        sentence,
      );
    const benefitsContext =
      EXCLUSION_VETO_RE.test(sentence) &&
      !/\b(?:eligible|hire|hiring|apply|applications?)\b/.test(sentence);
    if (!negatedExclusion && !benefitsContext) {
      for (const id of collectRestrictions(sentence, EXCLUDED_REGION_RES)) {
        excludedRegions.add(id);
      }
      const modeException =
        /\bexcept\b[^.;]*,\s*where\b[^.;]*\b(?:hybrid|on-?site|in[- ]office|office)\b/.test(
          sentence,
        );
      if (!modeException && EXCLUSION_CONTEXT_RE.test(sentence)) {
        BARE_EXCEPT_RE.lastIndex = 0;
        for (const match of sentence.matchAll(BARE_EXCEPT_RE)) {
          for (const capture of match.slice(1)) {
            if (capture) for (const id of regionsNamedIn(capture)) excludedRegions.add(id);
          }
        }
      }
    }

    // Timezone overlap / proximity requirements in this sentence.
    const isRequirement =
      TIMEZONE_REQUIREMENT_MARKER_RE.test(sentence) || !TIMEZONE_DESCRIPTIVE_RE.test(sentence);
    if (isRequirement) {
      const negatedClause = (matchIndex: number) => {
        // The clause the match starts in decides negation, so "must
        // overlap 4 hours with EST, no need to relocate" still counts
        // while "no need to overlap 4 hours with EST" does not.
        let offset = 0;
        for (const clause of clauses) {
          const at = sentence.indexOf(clause, offset);
          if (at === -1) continue;
          if (matchIndex >= at && matchIndex < at + clause.length) {
            return REQUIREMENT_NEGATION_RE.test(clause);
          }
          offset = at + clause.length;
        }
        return REQUIREMENT_NEGATION_RE.test(sentence);
      };
      for (const pattern of OVERLAP_RES) {
        pattern.lastIndex = 0;
        for (const match of sentence.matchAll(pattern)) {
          if (negatedClause(match.index)) continue;
          const zone = zoneOffsetHours(match[2] ?? '');
          if (zone !== null) {
            requirements.push({ kind: 'overlap', hours: Number(match[1]), zone });
          }
        }
      }
      OVERLAP_ZONE_FIRST_RE.lastIndex = 0;
      for (const match of sentence.matchAll(OVERLAP_ZONE_FIRST_RE)) {
        if (negatedClause(match.index)) continue;
        const zone = zoneOffsetHours(match[1] ?? '');
        if (zone !== null) {
          requirements.push({ kind: 'overlap', hours: Number(match[2]), zone });
        }
      }
      WITHIN_ZONE_RE.lastIndex = 0;
      for (const match of sentence.matchAll(WITHIN_ZONE_RE)) {
        if (negatedClause(match.index)) continue;
        const zone = zoneOffsetHours(match[2] ?? '');
        if (zone !== null) requirements.push({ kind: 'within', hours: Number(match[1]), zone });
      }
    }
  }

  // No sponsorship, or authorisation required without a named region,
  // anchors to the posting's own place: a stated country, several
  // stated countries ("Remote - Canada, US"), or the country a bare
  // city implies ("Toronto", "Berlin"). With no known place there is
  // nothing deterministic to judge, so no cap is applied.
  if (authRegions.size === 0 && (noSponsorship || genericAuth)) {
    for (const id of knownCountries(job.location)) authRegions.add(id);
  }
  // Work authorisation: any one named region the home base satisfies is
  // enough; a broader home region ("Europe" vs Germany) stays unknown.
  if (authRegions.size > 0 && ![...authRegions].some((region) => home.expanded.has(region))) {
    const possiblyInside = [...authRegions].some((region) =>
      [...regionAncestors(region)].some((ancestor) => home.direct.has(ancestor)),
    );
    caps.push(
      home.direct.size === 0 || possiblyInside
        ? unknown('Posting requires work authorisation the profile does not confirm')
        : outside('Posting requires work authorisation outside your home region'),
    );
  }

  // Excluded regions: the inverse of a restriction. A home base inside an
  // excluded region (or inside a region containing it, via `expanded`)
  // cannot take the role; a broader home region may or may not be inside.
  if (excludedRegions.size > 0) {
    if ([...excludedRegions].some((region) => home.expanded.has(region))) {
      caps.push(outside('Posting excludes candidates based in your home region'));
    } else if (
      home.direct.size === 0 ||
      [...excludedRegions].some((region) =>
        [...regionAncestors(region)].some((ancestor) => home.direct.has(ancestor)),
      )
    ) {
      caps.push(unknown('Posting excludes some regions the profile does not rule out'));
    }
  }

  // Timezone overlap / proximity, graded rather than binary: shifted hours
  // can bridge a small shortfall, so a near miss is partial credit and
  // only a requirement standard hours cannot approach reaches the floor.
  if (requirements.length > 0) {
    // A known home city or state/province narrows its country's range
    // to that place's offsets: grading a Los Angeles or California
    // home against the whole US range let it claim Eastern overlap it
    // cannot keep. Several named places union, keeping the benefit of
    // the doubt between them; a region with no named place keeps its
    // full range.
    const homeText = regionText(candidate.homeLocation);
    const ranges = [...home.direct]
      .map((id) => {
        // City first, then state/province, then the whole region: a
        // named city narrows further than its subdivision, and
        // unioning the two would widen the city back out.
        for (const table of [CITY_OFFSET_RANGES[id], SUBDIVISION_OFFSET_RANGES[id]]) {
          if (!table) continue;
          const matched = Object.entries(table)
            .filter(([place]) => new RegExp(`\\b${phrasePattern(place)}\\b`).test(homeText))
            .map(([, range]) => range);
          if (matched.length > 0) {
            return [
              Math.min(...matched.map((range) => range[0])),
              Math.max(...matched.map((range) => range[1])),
            ] as const;
          }
        }
        return REGION_OFFSET_RANGES[id];
      })
      .filter((range): range is readonly [number, number] => range !== undefined)
      .sort((a, b) => a[1] - a[0] - (b[1] - b[0]));
    const range = ranges[0];
    if (!range) {
      caps.push(unknown('Posting states a timezone requirement the profile does not confirm'));
    } else {
      for (const requirement of requirements) {
        // Closest offset in the home range to the anchor zone, either way
        // around the clock.
        const closest = Math.min(
          ...[requirement.zone, requirement.zone - 24, requirement.zone + 24].map((anchor) =>
            offsetDistance(Math.min(range[1], Math.max(range[0], anchor)), requirement.zone),
          ),
        );
        if (requirement.kind === 'overlap') {
          if (!(requirement.hours > 0)) continue;
          // Standard eight-hour days on both sides; asking for more
          // overlap than a working day holds caps the requirement at
          // the day itself, so a same-zone candidate is never
          // penalised for a 9-hour ask.
          const required = Math.min(requirement.hours, 8);
          const overlap = Math.max(0, 8 - closest);
          if (overlap < required) {
            caps.push({
              score: Math.max(0.2, Math.min(0.6, (0.6 * overlap) / required)),
              reason: 'Posting timezone overlap is outside your home timezone',
              reasonCode: 'locationOutside',
            });
          }
        } else if (closest > requirement.hours) {
          caps.push({
            score: Math.max(0.2, 0.6 - 0.1 * (closest - requirement.hours)),
            reason: 'Posting timezone proximity is outside your home timezone',
            reasonCode: 'locationOutside',
          });
        }
      }
    }
  }

  if (caps.length === 0) return null;
  const strongest = caps.reduce((best, cap) => (cap.score < best.score ? cap : best));
  // Round graded timezone caps so stored JSON carries no float noise.
  return { ...strongest, score: Math.round(strongest.score * 1000) / 1000 };
}

/**
 * Countries a place is known to be in: stated countries win, otherwise
 * the country a known city or state implies ("Toronto" → Canada,
 * "Berlin" → Germany, "Kakinada, Andhra Pradesh" → India), so a bare
 * city still anchors a no-sponsorship or generic-authorisation rule.
 * Empty when the place is ambiguous ("Cambridge"), which must never be
 * treated as a conflict.
 */
function knownCountries(place: string): Set<string> {
  const stated = statedCountries(place);
  return stated.size > 0 ? stated : impliedCountries(place);
}

/**
 * Same city name, different country: "Hyderabad, Pakistan" is not the
 * Hyderabad in the coordinate table, and "San Jose, Costa Rica" is not
 * the one in California. A place whose stated country conflicts with a
 * known city's country must not inherit that city's distance or metro.
 */
function countriesConflict(a: string, b: string): boolean {
  const left = knownCountries(a);
  const right = knownCountries(b);
  if (left.size === 0 || right.size === 0) return false;
  return ![...left].some((country) => right.has(country));
}

/** Known cities a place names, dropping any its stated country rules out. */
function consistentCities(place: string) {
  const stated = statedCountries(place);
  const cities = citiesOf(place);
  if (stated.size === 0) return cities;
  return cities.filter((city) => {
    const implied = countryOfPlace(city.name);
    return implied !== null && stated.has(implied);
  });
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
 *
 * Stated eligibility requirements (work authorisation, excluded regions,
 * timezone overlap) cap the result: they can only lower it, so a matching
 * city never turns an ineligible posting into a fit.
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
  const base = scoreLocationBase(job, candidate, workMode);
  const cap = eligibilityCap(job, candidate);
  if (!cap || cap.score >= base.score) return base;
  return dim(
    'location',
    cap.score,
    cap.reason,
    cap.reasonCode,
    cap.reasonCode === 'locationOutside' ? { place: job.location } : undefined,
  );
}

function scoreLocationBase(
  job: Job,
  candidate: CandidateContext,
  workMode: WorkMode = detectWorkMode(
    `${job.title}\n${job.descriptionText}`,
    job.isRemote,
    `${job.title}\n${job.location}`,
  ),
): MatchDimensionScore {
  if (workMode === 'remote') {
    // "Remote (Canada only)" is remote, but not from everywhere: a
    // candidate whose known places are all outside the allowed region
    // cannot take it, and full credit hid that. A preferred location is
    // the same signal softened (partial credit, not the hard floor). An
    // unstated candidate region — or one broader than the restriction,
    // like "Europe" against "Germany only" — stays unknown, never a
    // fabricated mismatch. Reason codes reuse the existing location
    // templates; no new user-visible copy.
    const { hard, soft } = remoteRestriction(job);
    const restriction =
      hard.size > 0
        ? { regions: hard, mismatch: 0.2, unknown: 0.5 }
        : soft.size > 0
          ? { regions: soft, mismatch: 0.6, unknown: 0.75 }
          : null;
    if (restriction) {
      const { direct, expanded } = candidateRegions(candidate);
      const allowed = [...restriction.regions];
      if (!allowed.some((region) => expanded.has(region))) {
        const possiblyInside = allowed.some((region) =>
          [...regionAncestors(region)].some((ancestor) => direct.has(ancestor)),
        );
        if (direct.size === 0 || possiblyInside) {
          return dim(
            'location',
            restriction.unknown,
            'Posting does not state a location',
            'locationUnstated',
          );
        }
        return dim(
          'location',
          restriction.mismatch,
          `${job.location} is outside your preferred locations`,
          'locationOutside',
          { place: job.location },
        );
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
    // Same city name in a stated different country is a different place:
    // "Hyderabad, Pakistan" never matches a wanted Hyderabad in India.
    if (countriesConflict(job.location, place)) continue;
    // A fuller wanted place also matches when the posting names every one
    // of its segments ("Hyderabad, India" in "Gachibowli, Hyderabad,
    // India"); identical full forms previously fell through to the metro
    // grade instead of full credit.
    const wantedSegments = segments(wantedPlace);
    if (
      jobSegments.includes(wantedPlace) ||
      wantedSegments[0] === jobPlace ||
      wantedSegments.every((segment) => jobSegments.includes(segment))
    ) {
      return dim('location', 1, `In ${job.location}`, 'locationIn', { place: job.location });
    }
  }

  // Country-level places: a candidate who asked for "India" is matched by
  // a Hyderabad posting (segment equality never sees it, and the distance
  // grading below cannot resolve a country to a city), while a posting
  // that states only a country has an unknown city — neutral, like an
  // unstated location, not "outside your preferred locations". Explicit
  // countries win over a same-name city's implied country, so a
  // "Hyderabad, Pakistan" posting is in Pakistan, not India.
  const jobCountries = knownCountries(job.location);
  if (jobCountries.size > 0) {
    if (
      wanted.some(
        (place) =>
          isCountryOnlyPlace(place) &&
          [...knownCountries(place)].some((country) => jobCountries.has(country)),
      )
    ) {
      return dim('location', 1, `In ${job.location}`, 'locationIn', { place: job.location });
    }
    if (
      isCountryOnlyPlace(job.location) &&
      wanted.some((place) =>
        [...knownCountries(place)].some((country) => jobCountries.has(country)),
      )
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
  const jobCities = consistentCities(job.location);
  let nearest: { name: string; km: number } | null = null;
  for (const jobCity of jobCities) {
    for (const place of wanted) {
      for (const city of consistentCities(place)) {
        const km = distanceKm(city, jobCity);
        if (!nearest || km < nearest.km) nearest = { name: city.name, km };
      }
    }
  }
  const jobMetro = metroOf(job.location);
  if (
    jobMetro &&
    wanted.some(
      (place) => metroOf(place) === jobMetro && !countriesConflict(job.location, place),
    ) &&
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

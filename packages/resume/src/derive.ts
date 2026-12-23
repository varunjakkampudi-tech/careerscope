/**
 * Derives profile fields (contact, name, location, years, titles, skills) from resume text using
 * heuristics. Builds on `sections.ts` and the skill taxonomy and refusal sets in `@careerscope/shared`.
 */

import {
  extractSkills,
  isRefusedCodePointAt,
  normalizeSkillList,
  REFUSED_SYNTAX,
} from '@careerscope/shared';
import { headerBlock, splitSections, type Sections } from './sections.js';

/* -------------------------------------------------------------------------- */
/* Contact details                                                            */
/* -------------------------------------------------------------------------- */

/** Contact details found in the text; each field is present only when it was observed. */
export interface Contact {
  email?: string;
  phone?: string;
  linkedin?: string;
  github?: string;
  portfolio?: string;
}

/**
 * Extracts email, phone and profile links from the candidate's own contact
 * areas only: the header block, an explicit contact/personal/links section
 * and the summary. Experience, education, project and certification sections
 * are never mined for contact details, and neither is a references block —
 * the first email or phone there belongs to an employer, an institution or a
 * referee, and adopting it as the candidate's contact is worse than finding
 * none. A line that labels its contact as a third party's (manager,
 * supervisor, referee, HR, employer, …) is dropped wherever it appears, and
 * an explicitly first-person line ("contact me at …", "my email: …") is
 * honoured even inside an otherwise excluded section. Never invents a value.
 */
export function deriveContact(text: string): Contact {
  const scoped = candidateContactLines(text);
  const flat = scoped.all.join(' ').replace(/\s+/g, ' ');
  // A bare domain in the summary is as likely an employer's site as the
  // candidate's portfolio, so the portfolio search stays in the header /
  // contact / links areas where a personal site is actually listed.
  const portfolioFlat = scoped.portfolio.join(' ').replace(/\s+/g, ' ');
  // Bounded quantifiers keep this linear. The unbounded form backtracks quadratically on a long run of
  // address characters with no '@' or top-level domain, which a hostile resume can supply (S1-F022).
  const email = first(flat, /[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}/);
  return {
    email,
    phone: derivePhone(flat),
    linkedin: toUrl(first(flat, /linkedin\.com\/in\/[A-Za-z0-9\-_%]+/i)),
    github: toUrl(first(flat, /github\.com\/[A-Za-z0-9\-_]+/i)),
    portfolio: derivePortfolio(portfolioFlat, email),
  };
}

type ContactScope = 'candidate' | 'summary' | 'excluded' | 'references';

/** Headings whose block lists the candidate's own contact details. */
const CANDIDATE_HEADINGS = new Set([
  'contact',
  'contact details',
  'contact information',
  'contact info',
  'personal details',
  'personal information',
  'personal info',
  'get in touch',
  'reach me',
  'connect with me',
  'links',
  'online profiles',
  'social links',
  'profiles',
  'portfolio',
  'declaration',
]);

/** Headings whose block is the candidate's own prose; contact details may appear in it. */
const SUMMARY_HEADINGS = new Set([
  'summary',
  'professional summary',
  'career summary',
  'executive summary',
  'career objective',
  'objective',
  'profile',
  'professional profile',
  'personal profile',
  'about me',
  'about',
]);

/**
 * Headings whose block describes employers, institutions, projects or other
 * third parties. Contact-shaped strings there are theirs, not the
 * candidate's, so the block is never mined.
 */
const EXCLUDED_HEADINGS = new Set([
  'experience',
  'professional experience',
  'work experience',
  'employment history',
  'work history',
  'career history',
  'relevant experience',
  'employment',
  'internships',
  'internship experience',
  'skills',
  'technical skills',
  'core competencies',
  'technical proficiencies',
  'technologies',
  'tech stack',
  'skills & abilities',
  'key skills',
  'expertise',
  'education',
  'academic background',
  'academics',
  'qualifications',
  'projects',
  'personal projects',
  'key projects',
  'certifications',
  'certificates',
  'licenses',
  'licences',
  'courses',
  'training',
  'languages',
  'interests',
  'hobbies',
  'achievements',
  'awards',
  'publications',
  'volunteering',
  'volunteer experience',
  'conferences',
  'workshops',
  // References commonly hide under these; the candidate's own contact
  // details have their own headings above.
  'additional information',
  'additional details',
  'other details',
  'miscellaneous',
]);

const REFERENCE_HEADINGS = new Set([
  'references',
  'reference',
  'referees',
  'referee',
  'professional references',
  'character references',
  'work references',
]);

/**
 * A line that labels the contact details on it as someone else's:
 * "Manager: …", "Referee - …", "HR contact: …", "Employer's email: …".
 * The label must lead the line, so a candidate headline that merely contains
 * a title such as "Engineering Manager" is not dropped by this pattern.
 */
const THIRD_PARTY_LABEL =
  /^\s*(?:[-*•·]\s*)?(?:(?:professional|character|work)\s+)?(?:references?|referees?|manager|supervisor|reporting\s+(?:manager|to)|employer|company|hr|human\s+resources|recruiter|hiring\s+manager|team\s+lead|mentor|guide)\b\s*(?:['’]s)?\s*(?:contact|email|phone|mobile|website|details|info)?\s*[:\-–—]/i;

/**
 * A third-party person label ("Manager: Jane Doe") also opens a block: the
 * unlabelled email and phone on the following lines are that person's, so
 * they stay excluded until the next heading. Organisation labels
 * ("Company: …" in personal details) only drop their own line.
 */
const THIRD_PARTY_PERSON_LABEL =
  /^\s*(?:[-*•·]\s*)?(?:manager|supervisor|reporting\s+(?:manager|to)|hr|human\s+resources|recruiter|hiring\s+manager|team\s+lead|mentor|guide)\b\s*(?:['’]s)?\s*(?:contact|email|phone|mobile|website|details|info)?\s*[:\-–—]/i;

/** "References available on request" starts no block; it is just dropped. */
const REFERENCES_ON_REQUEST =
  /\breferences?\b[^.\n]{0,40}\b(?:available|provided|furnished)\b[^.\n]{0,40}\b(?:request|demand)\b/i;

/** Explicitly first-person contact lines, honoured in any section. */
const SELF_CONTACT =
  /\b(?:reach|contact|email|call|message)\s+me\b|\bi\s+can\s+be\s+reached\b|^\s*(?:[-*•·]\s*)?my\s+(?:email|phone|mobile|linkedin|github|portfolio|website)\s*[:\-–—]/i;

/**
 * A segment that names a third party next to a contact-shaped string, e.g.
 * "my manager Jane (jane@acme.example)". Segments are split on the usual
 * header separators first, so "Engineering Manager | candidate@…" keeps the
 * candidate's segment; a bare job title containing "manager" is exempt.
 */
function isThirdPartySegment(segment: string): boolean {
  if (
    !/\b(?:manager|supervisor|referees?|references?|employer|recruiter)\b/i.test(segment) ||
    !/(?:@|linkedin\.com|github\.com|https?:\/\/|\+\d|\b[a-z0-9-]+\.(?:com|io|dev|in|co|net|org)\b)/i.test(
      segment,
    )
  )
    return false;
  const isOwnTitle =
    /\b(?:engineering|product|project|program|programme|technical|senior|lead|general|operations|sales|marketing|account|delivery|quality|test|data|design|hr|human\s+resources)\s+manager\b/i.test(
      segment,
    ) && !/\bmy\b|manager\s*(?:['’]s)?\s*[:\-–—]/i.test(segment);
  return !isOwnTitle;
}

/** The scope a heading line switches to, or null when the line is no heading. */
function contactHeadingScope(line: string): ContactScope | null {
  const cleaned = line
    .replace(/^[^A-Za-z]+/, '')
    .replace(/[:•\-–—_|]+$/, '')
    .trim()
    .toLowerCase();
  // Headings are short; a long line is prose even when it starts with a
  // heading word ("Experience with React and …").
  if (!cleaned || cleaned.length > 48) return null;
  if (REFERENCE_HEADINGS.has(cleaned)) return 'references';
  if (CANDIDATE_HEADINGS.has(cleaned)) return 'candidate';
  if (SUMMARY_HEADINGS.has(cleaned)) return 'summary';
  if (EXCLUDED_HEADINGS.has(cleaned)) return 'excluded';
  // "Experience (2019 - Present)" style: a known heading plus a short suffix
  // that is not a job title ("Education Consultant" stays content).
  for (const [headings, scope] of [
    [REFERENCE_HEADINGS, 'references'],
    [CANDIDATE_HEADINGS, 'candidate'],
    [SUMMARY_HEADINGS, 'summary'],
    [EXCLUDED_HEADINGS, 'excluded'],
  ] as const) {
    for (const heading of headings) {
      if (!cleaned.startsWith(`${heading} `) && !cleaned.startsWith(`${heading}(`)) continue;
      const suffix = cleaned.slice(heading.length);
      if (suffix.length > 20) continue;
      if (
        /\b(?:at|consultant|designer|engineer|manager|lead|analyst|developer|specialist|architect|coordinator|officer|intern|associate|administrator|executive)\b/.test(
          suffix,
        )
      )
        continue;
      return scope;
    }
  }
  return null;
}

/**
 * Lines that may carry the candidate's own contact details, split into the
 * full set (email/phone/profile links) and the narrower set a bare portfolio
 * domain may be read from. The header block before the first heading is
 * candidate scope, matching where resumes put contact details.
 */
function candidateContactLines(text: string): { all: string[]; portfolio: string[] } {
  const all: string[] = [];
  const portfolio: string[] = [];
  let scope: ContactScope = 'candidate';
  for (const line of text.split(/\r?\n/)) {
    const heading = contactHeadingScope(line);
    if (heading) {
      scope = heading;
      continue;
    }
    if (REFERENCES_ON_REQUEST.test(line)) continue;
    // A references label carrying its first entry on the same line
    // ("References: Jane Doe, Manager") still opens a references block, so
    // the referee's email and phone on the following lines stay excluded.
    if (
      /^\s*(?:[-*•·]\s*)?(?:(?:professional|character|work)\s+)?(?:references?|referees?)\b\s*[:\-–—]/i.test(
        line,
      )
    ) {
      scope = 'references';
      continue;
    }
    if (THIRD_PARTY_PERSON_LABEL.test(line)) {
      scope = 'excluded';
      continue;
    }
    if (THIRD_PARTY_LABEL.test(line)) continue;
    const self = SELF_CONTACT.test(line);
    if (!self && scope !== 'candidate' && scope !== 'summary') continue;
    const kept = line
      .split(/\s*[|•·]\s*/)
      .filter((segment) => segment && !isThirdPartySegment(segment))
      .join(' | ');
    if (!kept) continue;
    all.push(kept);
    if (self || scope === 'candidate') portfolio.push(kept);
  }
  return { all, portfolio };
}

function derivePhone(flat: string): string | undefined {
  // Prefer a number carrying a country code or separators; a bare 10-digit run
  // is too easily a date range or an ID.
  const candidates = [
    /\+\d{1,3}[\s-]?\d{3,5}[\s-]?\d{3,5}[\s-]?\d{0,5}/,
    /\(\d{3}\)\s?\d{3}[\s-]?\d{4}/,
    /\b\d{3}[\s-]\d{3}[\s-]\d{4}\b/,
    /\b[6-9]\d{9}\b/, // Indian mobile
  ];
  for (const re of candidates) {
    const hit = first(flat, re);
    if (hit) return hit.replace(/\s{2,}/g, ' ').trim();
  }
  return undefined;
}

function derivePortfolio(flat: string, email?: string): string | undefined {
  const emailDomain = email?.split('@')[1]?.toLowerCase() ?? '';
  const skip = new Set([
    'gmail.com',
    'outlook.com',
    'yahoo.com',
    'hotmail.com',
    'linkedin.com',
    'github.com',
    'gitlab.com',
    'bitbucket.org',
    'hackerrank.com',
    'leetcode.com',
    'stackoverflow.com',
    'medium.com',
    'npmjs.com',
    emailDomain,
  ]);
  // The label before the dot must be at least two characters: "B.Tech" and
  // "M.Tech" on an education line otherwise read as websites, and a degree is a
  // much more common string in a resume than a personal site.
  const matches = flat.matchAll(
    /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]{1,61}\.(?:in|io|dev|me|app|tech|xyz|co|com|net|site|page)(?:\/[^\s,;]*)?)\b/gi,
  );
  for (const m of matches) {
    const url = (m[1] ?? '').replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    const domain = (url.split('/')[0] ?? '').toLowerCase();
    if (!domain || skip.has(domain)) continue;
    // A bare TLD-looking token inside an email or a file name is not a site.
    if (domain.split('.').length < 2) continue;
    if (ACADEMIC_PREFIX.test(domain)) continue;
    return `https://${url}`;
  }
  return undefined;
}

/** Degree abbreviations that look like domains once the dot is taken literally. */
const ACADEMIC_PREFIX = /^(?:b|m|bs|ms|ba|ma|bsc|msc|be|me|btech|mtech|mba|bca|mca|phd)\./i;

function first(text: string, re: RegExp): string | undefined {
  const m = text.match(re);
  return m ? m[0].trim() : undefined;
}

function toUrl(value?: string): string | undefined {
  if (!value) return undefined;
  return value.startsWith('http') ? value : `https://www.${value}`;
}

/* -------------------------------------------------------------------------- */
/* Name                                                                       */
/* -------------------------------------------------------------------------- */

/** Words and characters that disqualify a header line from being a person's name. */
const NOT_A_NAME =
  /resume|curriculum|vitae|\bcv\b|profile|summary|engineer|developer|@|http|\d|street|road|phone|email/i;

/**
 * The name is the first short, alphabetic header line. When an email is present
 * its local part disambiguates the ordering, which matters for the many resumes
 * that lead with the surname.
 */
export function deriveName(text: string, email?: string): string | undefined {
  const lines = headerBlock(text)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const header = lines.find(
    (l) =>
      /^[A-Za-z][A-Za-z.'\- ]{2,48}$/.test(l) &&
      l.split(/\s+/).length <= 4 &&
      !NOT_A_NAME.test(l) &&
      !looksLikePlace(l),
  );
  if (!header) return undefined;

  const tokens = header
    .split(/\s+/)
    .map((t) => t.replace(/[^A-Za-z'-]/g, ''))
    .filter(Boolean)
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
  if (tokens.length === 0) return undefined;
  if (tokens.length === 1) return tokens[0];

  const local = email?.split('@')[0]?.toLowerCase().replace(/\d+/g, '') ?? '';
  const segments = local.split(/[^a-z]+/).filter(Boolean);
  if (segments.length >= 2) {
    const firstFromEmail = tokens.find((t) => t.toLowerCase() === segments[0]);
    if (firstFromEmail) {
      const rest = tokens.filter((t) => t !== firstFromEmail);
      return [firstFromEmail, ...rest].join(' ');
    }
  }
  return tokens.join(' ');
}

/**
 * A header line that is nothing but a city or a country. Plenty of resumes put
 * the location on its own line directly under the headline, where it is exactly
 * as name-shaped as a real name.
 */
function looksLikePlace(line: string): boolean {
  const cleaned = line.replace(/[^A-Za-z ]/g, '').trim();
  if (!cleaned) return false;
  if (INDIAN_CITIES.some((city) => city.toLowerCase() === cleaned.toLowerCase())) return true;
  return new RegExp(`^(?:${COUNTRIES})$`, 'i').test(cleaned);
}

/* -------------------------------------------------------------------------- */
/* Location                                                                   */
/* -------------------------------------------------------------------------- */

/** Cities recognised as a bare location when the header gives no region or country. */
const INDIAN_CITIES = [
  'Hyderabad',
  'Bangalore',
  'Bengaluru',
  'Chennai',
  'Mumbai',
  'Pune',
  'Delhi',
  'New Delhi',
  'Gurgaon',
  'Gurugram',
  'Noida',
  'Kolkata',
  'Ahmedabad',
  'Kochi',
  'Cochin',
  'Coimbatore',
  'Jaipur',
  'Indore',
  'Chandigarh',
  'Bhubaneswar',
  'Visakhapatnam',
  'Vijayawada',
  'Nagpur',
  'Lucknow',
  'Trivandrum',
  'Thiruvananthapuram',
  'Mysore',
  'Mysuru',
  'Vadodara',
  'Surat',
];

/** Regex alternation of countries accepted after a city, e.g. "Pune, India". */
const COUNTRIES =
  'India|United States|USA|U\\.S\\.A\\.|US|UK|United Kingdom|Canada|Australia|Germany|Netherlands|Singapore|Ireland|UAE|Dubai|Qatar|Poland|Spain|France';

/** City from the header block. Falls back to a bare known city name. */
export function deriveLocation(text: string): string | undefined {
  const header = headerBlock(text);

  const withCountry = header.match(
    new RegExp(
      `\\b([A-Z][a-zA-Z]+(?:[ -][A-Z][a-zA-Z]+)?),\\s*(?:[A-Z][a-zA-Z]+,\\s*)?(${COUNTRIES})\\b`,
    ),
  );
  if (withCountry) {
    const city = cleanCity(withCountry[1] ?? '');
    if (city) return `${city}, ${withCountry[2]}`;
  }

  // "Hyderabad, Telangana" / "Austin, TX" — a region rather than a country.
  const withRegion = header.match(
    /\b([A-Z][a-zA-Z]+(?:[ -][A-Z][a-zA-Z]+)?),\s*([A-Z]{2}|[A-Z][a-zA-Z]{3,})\b/,
  );
  if (
    withRegion &&
    INDIAN_CITIES.some((c) => c.toLowerCase() === (withRegion[1] ?? '').toLowerCase())
  ) {
    return `${withRegion[1]}, ${withRegion[2]}`;
  }

  for (const city of INDIAN_CITIES) {
    if (new RegExp(`\\b${city}\\b`, 'i').test(header)) return `${city}, India`;
  }
  if (withRegion) {
    const city = cleanCity(withRegion[1] ?? '');
    if (city) return `${city}, ${withRegion[2]}`;
  }
  return undefined;
}

function cleanCity(raw: string): string {
  // Strip acronym tokens that bleed in from an adjacent skills line ("AWS Pune").
  return raw
    .split(/\s+/)
    .filter((t) => !/^[A-Z0-9]{2,}$/.test(t))
    .join(' ')
    .trim();
}

/* -------------------------------------------------------------------------- */
/* Dates and years of experience                                              */
/* -------------------------------------------------------------------------- */

/** Month-name prefixes to zero-based month index, as used by `Date.UTC`. */
const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const MONTH_ALT = Object.keys(MONTHS).join('|');
const DATE_TOKEN = `(?:(?:${MONTH_ALT})[a-z]{0,6}\\.?[ ]?[',]?[ ]?\\d{4}|\\d{1,2}[/-]\\d{4}|\\d{4})`;
const PRESENT = `present|current|now|till date|to date|ongoing`;
const RANGE_RE = new RegExp(
  `(${DATE_TOKEN})\\s*(?:-|–|—|to|until|through)\\s*(${PRESENT}|${DATE_TOKEN})`,
  'gi',
);

export interface DateRange {
  start: number;
  end: number;
  /** Offset of the match in the source text, used to slice role blocks. */
  index: number;
}

/** Converts a date token to a UTC timestamp; "present" style words resolve to `now`. Null if unparseable. */
function parseDateToken(token: string, now: number): number | null {
  const value = token.trim().toLowerCase();
  if (new RegExp(`^(?:${PRESENT})$`, 'i').test(value)) return now;

  const monthYear = value.match(new RegExp(`^(${MONTH_ALT})[a-z]{0,6}\\.?[ ]?[',]?[ ]?(\\d{4})$`));
  if (monthYear) {
    const month = MONTHS[monthYear[1] ?? ''] ?? 0;
    return Date.UTC(Number(monthYear[2]), month, 1);
  }

  const numeric = value.match(/^(\d{1,2})[/-](\d{4})$/);
  if (numeric) {
    // An out-of-range month (00, 13+) is not a date; clamping it would
    // fabricate a start/end month the resume never stated.
    const monthNumber = Number(numeric[1]);
    if (monthNumber < 1 || monthNumber > 12) return null;
    return Date.UTC(Number(numeric[2]), monthNumber - 1, 1);
  }

  const yearOnly = value.match(/^(\d{4})$/);
  if (yearOnly) return Date.UTC(Number(yearOnly[1]), 0, 1);

  return null;
}

/** Finds "start - end" ranges in the text. Ranges reversed, before 1970, or more than a year in the future are dropped. */
export function findDateRanges(text: string, now = Date.now()): DateRange[] {
  const ranges: DateRange[] = [];
  // A little over a year ahead tolerates an upcoming end date but rejects
  // implausible future years such as "2099", which would inflate total experience.
  const upperBound = now + 366 * 86_400_000;

  RANGE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RANGE_RE.exec(text)) !== null) {
    const start = parseDateToken(m[1] ?? '', now);
    const end = parseDateToken(m[2] ?? '', now);
    if (start === null || end === null) continue;
    if (end < start) continue;
    if (start < Date.UTC(1970, 0, 1) || end > upperBound) continue;
    ranges.push({ start, end, index: m.index });
  }
  return ranges;
}

/**
 * Total professional experience in years.
 *
 * Prefers an explicit claim ("6+ years of experience"). Otherwise it measures
 * the employment date ranges, merging overlaps first — concurrent roles, or the
 * same role repeated in a summary, must not each add to the total. Most resumes
 * never state a number, so this fallback is what makes the experience dimension
 * usable at all.
 */
export function deriveYears(text: string, experience: string, now = Date.now()): number | null {
  const explicit = text.match(
    /(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)(?:\s+(\d{1,2})\s*(?:months?|mos?))?\s+(?:of\s+)?(?:professional\s+|industry\s+|relevant\s+|hands[- ]on\s+)?(?:work\s+)?experience/i,
  );
  if (explicit) {
    // "5 years 6 months of experience" states 5.5 years; consuming the
    // months in the pattern but dropping them understates the claim.
    const value = Number(explicit[1]) + Number(explicit[2] ?? 0) / 12;
    if (Number.isFinite(value) && value > 0 && value < 60) return Math.round(value * 10) / 10;
  }

  // Only date ranges from the explicitly identified experience section can
  // support an inferred employment duration. Education dates are not work history.
  const ranges = findDateRanges(experience, now);
  if (ranges.length === 0) return null;

  // Merge first so overlapping jobs are not double counted. 365.25 days per year averages out leap years.
  const merged = mergeRanges(ranges);
  const totalMs = merged.reduce((sum, r) => sum + (r.end - r.start), 0);
  const years = totalMs / (365.25 * 86_400_000);
  if (years <= 0 || years > 60) return null;
  return Math.round(years * 10) / 10;
}

/** Unions overlapping ranges so concurrent or repeated roles are not counted twice. */
function mergeRanges(ranges: DateRange[]): { start: number; end: number }[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      out.push({ start: range.start, end: range.end });
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Titles                                                                     */
/* -------------------------------------------------------------------------- */

// ROLE_WORDS is a hard gate: a line containing none of these words is never
// considered a title, in the experience block or the headline, with no
// fallback. It is therefore ENGLISH-ONLY BY CONSTRUCTION — "Ingénieur logiciel
// senior", "Softwareentwickler" and "Desarrollador de software" each derive
// zero titles, verified directly rather than assumed.
//
// The character allowlist below is NOT the cause and must not be blamed for it:
// it permits \p{M} so accents survive, and "Ingénieur Software Engineer"
// derives intact. This list is the sole gate.
//
// The failure is silent at this level: a non-English resume parses fine and
// simply contributes no titles. `deriveTitles` reports that case as
// `undeterminable` so callers can tell it from a resume with no roles. See
// docs/KNOWN-LIMITATIONS.md. Supporting other languages is a product decision,
// so do not extend this list piecemeal.
const ROLE_WORDS =
  /\b(engineer|developer|architect|programmer|analyst|consultant|designer|scientist|administrator|specialist|manager|associate|principal|director|founder|president|lead|head|intern|sde|swe|cto|vp)\b/i;

/** Matches a full date range or a bare month-year, so titles can be de-dated. */
const DATE_STRIP_RE = new RegExp(
  `(?:${DATE_TOKEN})\\s*(?:-|–|—|to|until|through)\\s*(?:${PRESENT}|${DATE_TOKEN})` +
    `|(?:${MONTH_ALT})[a-z]{0,6}\\.?[ ]?[',]?[ ]?\\d{4}`,
  'gi',
);

/** Acronyms that must survive the shouting-headline fix below. */
const TITLE_ACRONYMS = new Set([
  'ii',
  'iii',
  'iv',
  'sde',
  'swe',
  'qa',
  'ui',
  'ux',
  'ai',
  'ml',
  'it',
  'cto',
  'vp',
  'sre',
]);

/**
 * Headlines are often set in all caps, which the profile form would then echo
 * back as shouting. Title-case them, but leave mixed-case titles exactly as the
 * candidate wrote them.
 */
function presentTitle(segment: string): string {
  if (segment !== segment.toUpperCase()) return segment;
  return segment
    .toLowerCase()
    .split(' ')
    .map((word) =>
      TITLE_ACRONYMS.has(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ');
}

/**
 * Characters outside the set real job titles use. A title is the one derived
 * fact that is not bound to the skill taxonomy (`techStack` and `recentSkills`
 * are always known names; a title is whatever the resume says), so its
 * character set is constrained here at extraction rather than trusting every
 * consumer of `derived.titles` to escape it.
 *
 * Two tiers, because the two problems differ:
 *
 * Refused: markup, template and shell-like syntax (`REFUSED_SYNTAX`) and
 * control, bidirectional and zero-width code points (`isRefusedCodePointAt`),
 * both from `@careerscope/shared`. None appear in a real title, so a segment
 * containing one is rejected whole by `constrainTitleCharacters`. `matching`
 * uses the same sets but neutralises instead of rejecting.
 *
 * Allowed: Unicode letters and accent marks, digits, and the punctuation real
 * titles carry ("Full-Stack", "Sr.", "R&D", "C++", "C#", "Engineer, Platform").
 * Anything else, such as a bullet glyph, is replaced with a space so a real
 * title is not dropped.
 *
 * `$` is deliberately not refused: "Engineer, $1B Platform segment" is a real
 * title. Template interpolation needs `${` and `{` is refused, so it is still
 * defused. `$` is neutralised to a space here.
 */
const TITLE_STRAY_RE = /[^\p{L}\p{M}\p{N} .,&/'’+#()\-–—\u200c\u200d]/gu;

/**
 * Empty when the segment must not become a title at all (it contains refused
 * syntax or an invisible code point); otherwise the segment with stray
 * characters replaced by spaces and edge punctuation trimmed.
 */
function constrainTitleCharacters(segment: string): string {
  for (let index = 0; index < segment.length;) {
    const character = String.fromCodePoint(segment.codePointAt(index) ?? 0);
    if (REFUSED_SYNTAX.has(character)) return '';
    if (isRefusedCodePointAt(segment, index)) return '';
    index += character.length;
  }
  return segment
    .replace(TITLE_STRAY_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[,;:\s]+|[,;:.\s]+$/g, '')
    .trim();
}

/**
 * Why a title set is what it is. An empty array alone cannot distinguish a
 * resume that names no role from one the extractor could not read, and the
 * role vocabulary (ROLE_WORDS) is English-only, so "no match" is often an
 * inability rather than a result.
 *
 * This is not a language detector. The states describe what the extractor saw:
 *
 * - `derived`         - at least one title was recognised.
 * - `no-content`      - nothing to read: no experience text and no header block.
 * - `undeterminable`  - there was text and none of it was recognisable as a
 *                       role. This covers a resume in a language the extractor
 *                       does not read, and an English resume whose roles it
 *                       failed to match.
 */
export type TitleDerivationStatus = 'derived' | 'no-content' | 'undeterminable';

/** Titles plus the status that explains an empty result. */
export interface TitleDerivation {
  status: TitleDerivationStatus;
  titles: string[];
}

/**
 * Job titles held, most recent first, followed by the header headline (the line
 * under the name) when it names a role.
 *
 * The headline is kept even when real titles were found, because internal
 * ladder titles are often useless for matching — "Senior Associate" at a
 * consultancy says nothing about the craft, while the headline right above it
 * says "Full Stack Software Engineer".
 *
 * Returns a status alongside the titles, never a bare array: see
 * TitleDerivationStatus for why an empty array is not a complete answer.
 */
export function deriveTitles(text: string, experience: string): TitleDerivation {
  const found: string[] = [];
  const push = (raw: string) => {
    const cleaned = raw
      .replace(DATE_STRIP_RE, ' ')
      .replace(/\s*\(.*?\)\s*/g, ' ')
      .replace(/\s+(?:at|@)\s+.*$/i, '') // "Software Engineer at Acme"
      // A dash with spaces around it separates title from employer; a dash
      // without them is part of the title itself ("Full-Stack Developer").
      .replace(/\s+[-–—]\s+/g, ' | ')
      .replace(/\s+/g, ' ')
      .trim();

    // "Senior Engineer | Acme Corp, Hyderabad" — the role is one segment and the
    // employer and city are others. Keep only the segment naming a role.
    // Constraining per segment, not per line, keeps a real title that merely
    // shares a line with something unusable.
    const segment = cleaned
      .split(/\s*[|•·]\s*/)
      .map((part) => part.replace(/^[,;:\s]+|[,;:.\s]+$/g, ''))
      .map(constrainTitleCharacters)
      .find((part) => part !== '' && ROLE_WORDS.test(part));
    if (!segment) return;

    if (segment.length < 3 || segment.length > 60) return;
    if (/\d{4}/.test(segment)) return;
    const title = presentTitle(segment);
    if (found.some((t) => t.toLowerCase() === title.toLowerCase())) return;
    found.push(title);
  };

  for (const line of experience.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 90) continue;
    if (/^[-•*·]/.test(trimmed)) continue; // bullet: a responsibility, not a title
    if (ROLE_WORDS.test(trimmed)) push(trimmed);
    if (found.length >= 8) break;
  }

  for (const line of headerBlock(text).split('\n')) {
    if (ROLE_WORDS.test(line)) {
      push(line);
      break;
    }
  }
  if (found.length) return { status: 'derived', titles: found };
  // Everything this function was able to look at. If it holds no letters there
  // was nothing to read ("no-content"). If it holds text and nothing matched,
  // the extractor could not determine the answer ("undeterminable").
  const readable = `${experience}\n${headerBlock(text)}`;
  return { status: /\p{L}/u.test(readable) ? 'undeterminable' : 'no-content', titles: [] };
}

/* -------------------------------------------------------------------------- */
/* Skills                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Skills across the whole resume, plus the subset used in the most recent role.
 *
 * Recency matters: someone who used Angular four jobs ago and React today is a
 * stronger React candidate than the flat skill list suggests, so the matcher
 * weights recent skills higher.
 */
export function deriveSkills(
  text: string,
  sections: Sections,
  now = Date.now(),
): { techStack: string[]; recentSkills: string[] } {
  const techStack = normalizeSkillList(extractSkills(text));
  const recentBlock = mostRecentRoleBlock(sections.experience, now);
  const recentSkills = recentBlock ? normalizeSkillList(extractSkills(recentBlock)) : [];
  return { techStack, recentSkills };
}

/**
 * The slice of the experience section describing the latest role. Resumes are
 * usually reverse-chronological but not always, so the block is chosen by the
 * latest end date rather than by position.
 */
function mostRecentRoleBlock(experience: string, now: number): string | null {
  if (!experience) return null;
  const boundaries = roleBoundaries(findDateRanges(experience, now));
  if (boundaries.length === 0) return null;

  let bestPos = 0;
  for (let i = 1; i < boundaries.length; i += 1) {
    if ((boundaries[i]?.end ?? -Infinity) > (boundaries[bestPos]?.end ?? -Infinity)) bestPos = i;
  }

  const current = boundaries[bestPos];
  if (!current) return null;
  // Start a little before the date so the title line above it is included.
  const start = Math.max(0, current.index - 160);

  // A dated sub-item inside the role — a project, a promotion — would otherwise
  // cut the block off above the bullets where the skills actually are, so skip
  // past any boundary too close to be a separate job.
  let end = experience.length;
  for (let i = bestPos + 1; i < boundaries.length; i += 1) {
    const candidate = boundaries[i]?.index ?? experience.length;
    if (candidate - start >= MIN_ROLE_BLOCK) {
      end = candidate;
      break;
    }
  }
  return experience.slice(start, end);
}

/** Shortest slice that could plausibly hold a role's bullet points. */
const MIN_ROLE_BLOCK = 240;

/**
 * One boundary per role. A single role commonly dates itself twice — once on the
 * company line and once on the title line — and treating the repeat as the start
 * of the next role truncates the block to a sliver containing no skills at all.
 */
function roleBoundaries(ranges: DateRange[]): DateRange[] {
  const byIndex = [...ranges].sort((a, b) => a.index - b.index);
  const out: DateRange[] = [];
  for (const range of byIndex) {
    const last = out[out.length - 1];
    if (last && last.start === range.start && last.end === range.end) continue;
    out.push(range);
  }
  return out;
}

/** Derives dated work-history claims only from the explicitly labeled experience section. */
export function deriveExperienceClaims(experience: string, now = Date.now()): ExperienceClaim[] {
  if (!experience) return [];
  const records: ExperienceClaim[] = [];
  const seen = new Set<string>();
  const lines = experience.split(/\r?\n/);
  const offsets: number[] = [];
  let cursor = 0;
  for (const line of lines) {
    offsets.push(cursor);
    cursor += line.length + 1;
  }

  const isRoleHeader = (candidate: string): boolean => {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed.length > 100 || /^[-•*·]/.test(trimmed)) return false;
    const hasRole = ROLE_WORDS.test(trimmed.replace(RANGE_RE, ' '));
    if (!hasRole) return false;
    return (
      findDateRanges(trimmed, now).length > 0 ||
      /\s+(?:at|\||[–—])\s+/i.test(trimmed) ||
      trimmed.length <= 80
    );
  };

  for (const [lineIndex, line] of lines.entries()) {
    const ranges = findDateRanges(line, now);
    const cleanLine = line.trim();
    if (
      ranges.length &&
      !/^[-•*·]/.test(cleanLine) &&
      ROLE_WORDS.test(cleanLine.replace(RANGE_RE, ' '))
    ) {
      const titleLine = cleanLine
        .replace(RANGE_RE, ' ')
        .replace(/[|–—-]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const title = titleLine
        .split(/\s+at\s+|\s+\|\s+|\s+[–—]\s+/i)[0]
        ?.replace(/[|–—-]+$/g, '')
        .trim();
      const employer = titleLine
        .split(/\s+at\s+|\s+\|\s+|\s+[–—]\s+/i)
        .slice(1)
        .join(' ')
        .replace(/[|–—-]+$/g, '')
        .trim();
      const previousLine = lineIndex > 0 ? lines[lineIndex - 1]?.trim() : undefined;
      const previousRanges = previousLine ? findDateRanges(previousLine, now) : [];
      const adjacentSameDates = Boolean(
        previousLine &&
        previousRanges.some(
          (range) => range.start === ranges[0]!.start && range.end === ranges[0]!.end,
        ),
      );
      const labeledEmployer = previousLine?.match(
        /^(?:employer|company|organization)\s*:\s*(.+)$/i,
      );
      const matchingEmployerHeader = adjacentSameDates
        ? labeledEmployer?.[1]
            ?.replace(RANGE_RE, ' ')
            .trim()
            .replace(/[|–—-]+$/g, '')
            .trim()
        : undefined;
      const key = `${titleLine.toLocaleLowerCase()}|${ranges[0]!.start}|${ranges[0]!.end}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const nextBoundary = lines.findIndex(
        (candidate, index) => index > lineIndex && isRoleHeader(candidate),
      );
      const blockEnd =
        nextBoundary < 0 ? experience.length : (offsets[nextBoundary] ?? experience.length);
      const sourceStartLine = adjacentSameDates ? Math.max(0, lineIndex - 1) : lineIndex;
      const roleBlock = experience.slice(offsets[sourceStartLine] ?? 0, blockEnd).trim();
      const sourceText = boundedText(roleBlock, 200);
      const description = lines
        .slice(lineIndex + 1, nextBoundary < 0 ? lines.length : nextBoundary)
        .map((candidate) => candidate.trim().replace(/^[-•*·]\s*/, ''))
        .find((candidate) => candidate && !isRoleHeader(candidate));
      records.push({
        normalizedText: boundedText([titleLine, sourceText].filter(Boolean).join(' — '), 200),
        sourceText,
        sourceSection: 'experience',
        extractionConfidence: title ? 'probable' : 'unverified',
        claimStatus: 'unverified',
        ...(title ? { title: boundedText(title, 80) } : {}),
        ...(employer && employer.length <= 120
          ? { employer }
          : matchingEmployerHeader && matchingEmployerHeader.length <= 120
            ? { employer: matchingEmployerHeader }
            : {}),
        startDate: ranges[0]!.start,
        endDate: ranges[0]!.end,
        ...(description ? { description: boundedText(description, 200) } : {}),
      });
    }
  }
  return records.slice(0, 30);
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

/** Everything `deriveFields` extracts; maps onto `DerivedResume` in `@careerscope/shared`. */
export interface DerivedFields {
  fullName?: string;
  email?: string;
  phone?: string;
  location?: string;
  linkedin?: string;
  github?: string;
  portfolio?: string;
  techStack: string[];
  recentSkills: string[];
  titles: string[];
  /** Why `titles` is what it is; cannot be inferred from the array alone. */
  titlesStatus: TitleDerivationStatus;
  yearsOfExperience: number | null;
  /** Education claims copied from the explicitly labeled education section. */
  education: string[];
  educationClaims: EducationClaim[];
  /** Structured work-history claims with bounded source text and unverified provenance. */
  experienceClaims: ExperienceClaim[];
  extractionEvidence: ExtractionEvidence[];
}

export interface ExperienceClaim {
  normalizedText: string;
  sourceText: string;
  sourceSection: 'experience';
  extractionConfidence: 'probable' | 'unverified';
  claimStatus: 'unverified';
  title?: string;
  employer?: string;
  startDate: number;
  endDate: number;
  description?: string;
}

export interface EducationClaim {
  normalizedText: string;
  sourceText: string;
  sourceSection: 'education';
  /** Confidence in parsing the text, never evidence that the credential is authentic. */
  extractionConfidence: 'probable' | 'unverified';
  credentialStatus: 'unverified';
  degree?: string;
  fieldOfStudy?: string;
  institution?: string;
  startYear?: number;
  endYear?: number;
}

export interface ExtractionEvidence {
  field: 'techStack' | 'recentSkills' | 'titles' | 'yearsOfExperience' | 'education' | 'experience';
  value: string;
  sourceSection:
    | 'document'
    | 'other'
    | 'summary'
    | 'experience'
    | 'skills'
    | 'education'
    | 'projects'
    | 'certifications';
  sourceText: string;
  /** Direct claims quote the asserted value; supporting sources explain a derived value. */
  evidenceKind: 'direct-claim' | 'supporting-source';
  /** Confidence describes extraction only; it does not verify candidate-supplied claims. */
  extractionConfidence: 'probable' | 'unverified';
}

/**
 * First `max` characters without splitting a surrogate pair: a plain
 * `slice` at the bound can leave a lone surrogate, which the stored
 * parsed-result JSONB cannot hold.
 */
function boundedText(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

function boundedSourceExcerpt(line: string, matchIndex: number): string {
  let start = Math.max(0, Math.min(matchIndex - 70, line.length - 200));
  // Never start inside a surrogate pair either.
  if (/[\uDC00-\uDFFF]/.test(line[start] ?? '')) start += 1;
  return boundedText(line.slice(start), 200);
}

function findFieldEvidence(
  field: ExtractionEvidence['field'],
  values: string[],
  candidates: Array<{ section: ExtractionEvidence['sourceSection']; text: string }>,
): ExtractionEvidence[] {
  const result: ExtractionEvidence[] = [];
  for (const value of values) {
    const normalizedValue = value.toLocaleLowerCase();
    const variants = [normalizedValue];
    // The skill extractor canonicalizes a few JavaScript packages with `.js`;
    // resumes commonly use their exact package token without that suffix.
    if (field === 'techStack' && /\.js$/.test(normalizedValue)) {
      variants.push(normalizedValue.replace(/\.js$/, ''));
    }
    const tokenMatches = variants.map((variant) => {
      const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^\\p{L}\\p{N}])(${escaped})(?=$|[^\\p{L}\\p{N}])`, 'u');
    });
    for (const candidate of candidates) {
      const matched = candidate.text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .map((line) => ({
          line,
          match: tokenMatches.map((regex) => regex.exec(line.toLocaleLowerCase())).find(Boolean),
        }))
        .find((match) => match.match !== undefined);
      if (matched?.match) {
        result.push({
          field,
          value,
          sourceSection: candidate.section,
          sourceText: boundedSourceExcerpt(
            matched.line,
            matched.match.index + matched.match[1]!.length,
          ),
          // A document-wide match proves presence only; it does not show which
          // section established the derived field. Keep that provenance weaker.
          evidenceKind: candidate.section === 'document' ? 'supporting-source' : 'direct-claim',
          extractionConfidence: candidate.section === 'document' ? 'unverified' : 'probable',
        });
        break;
      }
    }
  }
  return result;
}

/**
 * Copy candidate education lines only from the dedicated education section.
 * Keep wording and dates intact: these are unverified claims, not normalized
 * credentials. Drop blanks and obvious contact-only lines, and cap the output.
 */
export function deriveEducation(educationSection: string): string[] {
  return educationSection
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^[\s•*\-–—]+/, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((line) => line.length >= 3 && line.length <= 200)
    .filter((line) => !/^(?:email|phone|mobile|linkedin|github|portfolio)\s*:/i.test(line))
    .slice(0, 20);
}

const DEGREE =
  /\b(Doctor of Philosophy|Ph\.?D\.?|Doctorate|Master of Business Administration|M\.?B\.?A\.?|Master of Science|M\.?Sc\.?|M\.?S\.?|Bachelor of Science|B\.?Sc\.?|B\.?S\.?|Master of Technology|M\.?Tech\.?|Bachelor of Technology|B\.?Tech\.?|Master of Engineering|M\.?Eng\.?|M\.?E\.?|Bachelor of Engineering|B\.?Eng\.?|B\.?E\.?|Master of Arts|M\.?A\.?|Bachelor of Arts|B\.?A\.?|Master of Computer Applications|M\.?C\.?A\.?|Bachelor of Computer Applications|B\.?C\.?A\.?)(?=\s|,|\(|$)/i;
const YEAR = /\b(?:19|20|21)\d{2}\b/g;

/** Extract conservative structure while retaining exact candidate-provided evidence. */
export function deriveEducationClaims(educationSection: string): EducationClaim[] {
  return deriveEducation(educationSection).map((sourceText) => {
    // Normalising inserts spaces around commas and parentheses, so a
    // 200-character source line can grow past the stored claim bound;
    // cap it (the exact source text is kept beside it) or the whole
    // parse is rejected for one long education line.
    const normalizedText = boundedText(
      sourceText
        .replace(/[\u2010-\u2015]/g, '-')
        .replace(/\s*,\s*/g, ', ')
        .replace(/\s*\(\s*/g, ' (')
        .replace(/\s*\)\s*/g, ') ')
        .replace(/\s+/g, ' ')
        .trim(),
      200,
    );
    const parts = normalizedText
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    const degreeMatch = normalizedText.match(DEGREE)?.[0];
    const years = [...normalizedText.matchAll(YEAR)].map((match) => Number(match[0]));
    const degreePartIndex = parts.findIndex((part) => DEGREE.test(part));
    const degreePart = degreePartIndex >= 0 ? parts[degreePartIndex]! : undefined;
    const fieldOfStudy = degreePart
      ?.match(/\bin\s+(.+?)(?=\s+(?:at|from)\b|\s*\(|$)/i)?.[1]
      ?.trim();
    const institutionMarkers =
      /\b(?:university|college|institute|school|polytechnic|academy|campus)\b|\b(?:iit|iiit|nit|iim|bits)\b/i;
    const institutionFromPhrase = normalizedText.match(/\b(?:at|from)\s+([^,;()]+)/i)?.[1]?.trim();
    const institution = [
      institutionFromPhrase,
      ...parts.filter((part, index) => index !== degreePartIndex),
    ].find(
      (candidate) =>
        candidate &&
        // The stored claim bounds institution at 120; skip a longer
        // candidate so a shorter one can still be recorded.
        candidate.length <= 120 &&
        !/\b(?:19|20|21)\d{2}\b/.test(candidate) &&
        institutionMarkers.test(candidate),
    );
    const yearRangeValid = years.length < 2 || years[0]! <= years[years.length - 1]!;
    const claim: EducationClaim = {
      normalizedText,
      sourceText,
      sourceSection: 'education',
      extractionConfidence:
        degreeMatch && institution && years.length > 0 && yearRangeValid
          ? 'probable'
          : 'unverified',
      credentialStatus: 'unverified',
    };
    if (degreeMatch) claim.degree = normalizeDegree(degreeMatch);
    // The stored claim bounds both at 120; a longer value is omitted
    // rather than rejecting the whole parse (as employer already is).
    if (fieldOfStudy && fieldOfStudy.length <= 120) claim.fieldOfStudy = fieldOfStudy;
    if (institution) claim.institution = institution;
    if (years.length === 1 && yearRangeValid) claim.endYear = years[0];
    if (years.length >= 2 && yearRangeValid) {
      claim.startYear = years[0];
      claim.endYear = years[years.length - 1];
    }
    return claim;
  });
}

function normalizeDegree(degree: string): string {
  const compact = degree.replace(/[^a-z]/gi, '').toLowerCase();
  const known: Record<string, string> = {
    doctorofphilosophy: 'Doctor of Philosophy',
    phd: 'Doctor of Philosophy',
    doctorate: 'Doctorate',
    masterofbusinessadministration: 'Master of Business Administration',
    mba: 'Master of Business Administration',
    masterofscience: 'Master of Science',
    msc: 'Master of Science',
    ms: 'Master of Science',
    bachelorofscience: 'Bachelor of Science',
    bsc: 'Bachelor of Science',
    bs: 'Bachelor of Science',
    masteroftechnology: 'Master of Technology',
    mtech: 'Master of Technology',
    bacheloroftechnology: 'Bachelor of Technology',
    btech: 'Bachelor of Technology',
    masterofengineering: 'Master of Engineering',
    meng: 'Master of Engineering',
    me: 'Master of Engineering',
    bachelorofengineering: 'Bachelor of Engineering',
    beng: 'Bachelor of Engineering',
    be: 'Bachelor of Engineering',
    masterofarts: 'Master of Arts',
    ma: 'Master of Arts',
    bachelorofarts: 'Bachelor of Arts',
    ba: 'Bachelor of Arts',
    masterofcomputerapplications: 'Master of Computer Applications',
    mca: 'Master of Computer Applications',
    bachelorofcomputerapplications: 'Bachelor of Computer Applications',
    bca: 'Bachelor of Computer Applications',
  };
  return known[compact] ?? degree.replace(/\./g, '').replace(/\s+/g, ' ').trim();
}

/** Runs every extractor over the resume text. `now` is injectable so years of experience are testable. */
export function deriveFields(text: string, now = Date.now()): DerivedFields {
  const sections = splitSections(text);
  const contact = deriveContact(text);
  const { techStack, recentSkills } = deriveSkills(text, sections, now);
  const titles = deriveTitles(text, sections.experience);
  const educationClaims = deriveEducationClaims(sections.education);
  const experienceClaims = deriveExperienceClaims(sections.experience, now);
  const evidenceSections = [
    { section: 'skills' as const, text: sections.skills },
    { section: 'experience' as const, text: sections.experience },
    { section: 'summary' as const, text: sections.summary },
    { section: 'other' as const, text: sections.other },
    { section: 'education' as const, text: sections.education },
    { section: 'projects' as const, text: sections.projects },
    { section: 'certifications' as const, text: sections.certifications },
    { section: 'document' as const, text },
  ];
  const explicitYears = text.match(
    /\d{1,2}(?:\.\d)?\s*\+?\s*(?:years?|yrs?)(?:\s+\d+\s*(?:months?|mos?))?\s+(?:of\s+)?(?:professional\s+|industry\s+|relevant\s+|hands[- ]on\s+)?(?:work\s+)?experience/i,
  )?.[0];
  const yearEvidenceSources = sections.experience
    ? [{ section: 'experience' as const, text: sections.experience }]
    : [];
  const inferredYearLines = yearEvidenceSources
    .flatMap(({ section, text: source }) =>
      source
        .split(/\r?\n/)
        .filter((line) => findDateRanges(line, now).length > 0)
        .map((line) => ({ section, line })),
    )
    .slice(0, 40);
  const yearsEvidenceSource = explicitYears
    ? evidenceSections
        .map((section) => ({
          ...section,
          line: section.text
            .split(/\r?\n/)
            .find((line) => line.toLocaleLowerCase().includes(explicitYears.toLocaleLowerCase())),
        }))
        .find((section) => section.line)
    : undefined;
  const yearsOfExperience = deriveYears(text, sections.experience, now);
  const extractionEvidence = [
    ...findFieldEvidence('techStack', techStack, [
      { section: 'skills', text: sections.skills },
      { section: 'experience', text: sections.experience },
      { section: 'summary', text: sections.summary },
      { section: 'projects', text: sections.projects },
      { section: 'certifications', text: sections.certifications },
      { section: 'document', text },
    ]),
    ...findFieldEvidence('recentSkills', recentSkills, [
      { section: 'experience', text: sections.experience },
    ]),
    ...findFieldEvidence('titles', titles.titles, [
      { section: 'experience', text: sections.experience },
      { section: 'other', text: sections.other },
    ]),
    ...(yearsEvidenceSource?.line && yearsOfExperience !== null
      ? [
          {
            field: 'yearsOfExperience' as const,
            value: String(yearsOfExperience),
            sourceSection: yearsEvidenceSource.section,
            sourceText: boundedSourceExcerpt(
              yearsEvidenceSource.line,
              yearsEvidenceSource.line
                .toLocaleLowerCase()
                .indexOf(explicitYears?.toLocaleLowerCase() ?? ''),
            ),
            evidenceKind: 'direct-claim' as const,
            extractionConfidence: 'probable' as const,
          },
        ]
      : !explicitYears && inferredYearLines.length > 0 && yearsOfExperience !== null
        ? inferredYearLines.map(({ section, line }) => {
            const normalizedLine = line.trim();
            const matchIndex = /\b(?:19|20|21)\d{2}\b/.exec(normalizedLine)?.index ?? 0;
            return {
              field: 'yearsOfExperience' as const,
              value: String(yearsOfExperience),
              sourceSection: section,
              sourceText: boundedSourceExcerpt(normalizedLine, matchIndex),
              evidenceKind: 'supporting-source' as const,
              extractionConfidence: 'probable' as const,
            };
          })
        : []),
    ...educationClaims.map((claim) => ({
      field: 'education' as const,
      value: claim.normalizedText,
      sourceSection: claim.sourceSection,
      sourceText: claim.sourceText,
      evidenceKind: 'direct-claim' as const,
      extractionConfidence: claim.extractionConfidence,
    })),
    ...experienceClaims.map((claim) => ({
      field: 'experience' as const,
      value: claim.normalizedText,
      sourceSection: claim.sourceSection,
      sourceText: claim.sourceText,
      evidenceKind: 'direct-claim' as const,
      extractionConfidence: claim.extractionConfidence,
    })),
    // The stored derived resume bounds evidence at 350 entries. A
    // keyword-stuffed resume can evidence every taxonomy skill twice
    // (techStack and recentSkills); cap the supplementary evidence
    // instead of rejecting the whole parse.
  ].slice(0, 350);

  return {
    fullName: deriveName(text, contact.email),
    email: contact.email,
    phone: contact.phone,
    location: deriveLocation(text),
    linkedin: contact.linkedin,
    github: contact.github,
    portfolio: contact.portfolio,
    techStack,
    recentSkills,
    titles: titles.titles,
    titlesStatus: titles.status,
    yearsOfExperience,
    education: deriveEducation(sections.education),
    educationClaims,
    experienceClaims,
    extractionEvidence,
  };
}

/**
 * Reads what a job description asks for: weighted skills, years, remote status, employment type.
 * Feeds `dimensions.ts` and `score.ts`; skill vocabulary comes from `@careerscope/shared`.
 */

import {
  extractSkills,
  normalizeSkillList,
  type DemandedSkill,
  type EmploymentType,
  type JobDemands,
  type WorkMode,
} from '@careerscope/shared';
import { seniorityOf } from './seniority.js';

/*
 * Scoring runs over the job's demands, not the candidate's whole tech stack:
 * scoring against everything a candidate knows would cap the score at the
 * fraction of their skills a job names. Those demands are pulled out of the
 * description first, here.
 */

/** Headings that introduce a hard requirement. */
const REQUIRED_HEADING =
  /^\s*(?:what\s+)?(?:you(?:'?ll|\s+will)\s+need|requirements?|required\s+(?:skills?|qualifications?|experience)|must[- ]haves?|minimum\s+qualifications?|basic\s+qualifications?|key\s+skills?|essential(?:\s+skills?)?|who\s+you\s+are|qualifications?)\b/i;

/** Headings that introduce a soft preference. */
const PREFERRED_HEADING =
  /^\s*(?:nice[- ]to[- ]haves?|preferred\s+(?:skills?|qualifications?|experience)?|bonus(?:\s+points?)?|good\s+to\s+have|desirable|plus(?:es)?|would\s+be\s+a\s+plus|additionally)\b/i;

/** Headings that end a requirements block without starting a new one. */
const NEUTRAL_HEADING =
  /^\s*(?:responsibilities|what\s+you(?:'?ll|\s+will)\s+(?:do|be\s+doing)|the\s+role|day\s+to\s+day)\b/i;

/**
 * Headings whose block describes the employer, not the candidate: a skill
 * named only under About/Benefits (training budgets, the existing stack)
 * is not a demand on the applicant and must not be scored as one (7.08).
 */
const IGNORED_HEADING =
  /^\s*(?:about\s+(?:us|the\s+(?:company|team|role))|benefits?|perks?|what\s+we\s+offer|compensation|equal\s+opportunity|our\s+(?:mission|values)|why\s+join|how\s+to\s+apply)\b/i;

/** Weights stored on each demanded skill; preferred asks count half as much. */
const REQUIRED_WEIGHT = 1;
const PREFERRED_WEIGHT = 0.5;

/** How firmly the surrounding section heading asks for the skills beneath it. */
type Emphasis = 'required' | 'preferred' | 'neutral' | 'ignored';

/**
 * Split a description into blocks by their heading emphasis. Everything before
 * the first heading is neutral — most short board postings are entirely neutral,
 * which is fine: their skills still count, just at the required weight, because
 * an unqualified mention in a short JD is a genuine ask.
 */
function blocksByEmphasis(text: string): { emphasis: Emphasis; body: string }[] {
  const lines = text.split('\n');
  const blocks: { emphasis: Emphasis; body: string[] }[] = [{ emphasis: 'neutral', body: [] }];

  for (const line of lines) {
    // Markdown decoration ("## Requirements", "**Benefits**") is not part of
    // the heading words. Strip it for detection; the remainder below is read
    // from the stripped line too, so no marker reaches the skill extractor.
    const undecorated = line
      .replace(/^\s*(?:#{1,6}\s+|>\s+)?\*{0,2}/, '')
      .replace(/\*{0,2}\s*$/, '');
    const heading = (
      [
        ['preferred', PREFERRED_HEADING],
        ['required', REQUIRED_HEADING],
        ['ignored', IGNORED_HEADING],
        ['neutral', NEUTRAL_HEADING],
      ] as const
    )
      .map(([emphasis, pattern]) => ({ emphasis, match: pattern.exec(undecorated) }))
      .find((entry) => entry.match !== null);
    if (heading?.match) {
      const rest = undecorated.slice(heading.match[0].length);
      // Inline heading: "Requirements: React, Node.js", "Requirements -
      // React", "Required skills | React" — skills after the separator
      // belong to the new block, they are not consumed by the heading.
      // Only the colon form used to survive; the dash/pipe forms ate the
      // first skill on the line.
      const separated = /^\s*[:\-–—|]\s*(.*)$/.exec(rest);
      const remainder = (separated ? separated[1]! : rest).trim();
      // A heading is short, or it is set off by a separator: a long inline
      // list ("Requirements: React, TypeScript, …" past 70 characters) is
      // still a heading, while a long prose sentence that merely starts
      // with a heading word is not — and must not flip the emphasis of
      // everything after it.
      const isHeadingShaped =
        undecorated.trim().length > 0 && (undecorated.trim().length <= 70 || separated !== null);
      if (isHeadingShaped) {
        blocks.push({ emphasis: heading.emphasis, body: remainder ? [remainder] : [] });
        continue;
      }
    }
    blocks[blocks.length - 1]?.body.push(line);
  }

  return blocks.map((b) => ({ emphasis: b.emphasis, body: b.body.join('\n') }));
}

/** Inline softeners that demote a skill even inside a "required" block. */
const INLINE_PREFERRED =
  /\b(?:nice to have|preferred|a plus|bonus|desirable|familiarity with|exposure to|awareness of|would be (?:a )?(?:plus|great)|optional|not essential|not a must(?:[- ]have)?)\b/i;

/**
 * Words that make a comma-separated part a clause of its own rather than a
 * list item: a predicate or a demand cue. "React is essential, GraphQL is
 * a plus" is two clauses; "React, Node, TypeScript are a plus" is one
 * list whose softener belongs to every item, so it must not split.
 */
const CLAUSE_CUE =
  /\b(?:is|are|was|were|required|essential|preferred|optional|needed|necessary|mandatory|must|should|use|uses|using|a plus|nice to have|experience|knowledge|skills?)\b/i;

/** Split a sentence into clauses at commas that separate complete clauses. */
function commaClauses(sentence: string): string[] {
  const parts = sentence.split(',');
  const clauses: string[] = [];
  let current = parts[0] ?? '';
  for (const part of parts.slice(1)) {
    if (CLAUSE_CUE.test(current) && CLAUSE_CUE.test(part)) {
      clauses.push(current);
      current = part;
    } else {
      current = `${current},${part}`;
    }
  }
  clauses.push(current);
  return clauses;
}

/**
 * Skills the job asks for, each weighted by how firmly it was asked.
 *
 * A skill named in both a required and a preferred block keeps the higher
 * weight — asking twice never weakens the ask.
 */
export function extractDemandedSkills(descriptionText: string, title: string): DemandedSkill[] {
  const weights = new Map<string, number>();

  const add = (skill: string, weight: number) => {
    const current = weights.get(skill) ?? 0;
    if (weight > current) weights.set(skill, weight);
  };

  // The title is the firmest statement of intent a posting makes.
  for (const skill of extractSkills(title)) add(skill, REQUIRED_WEIGHT);

  for (const { emphasis, body } of blocksByEmphasis(descriptionText)) {
    if (emphasis === 'ignored') continue;
    for (const line of body.split('\n')) {
      if (!line.trim()) continue;
      // A softener demotes only its own sentence/clause: "Strong React.
      // GraphQL is a plus." must not demote React with GraphQL (7.08).
      // A contrast clause is its own clause too: "No React experience
      // required, but strong Node.js is essential" negates React only —
      // judging the whole sentence dropped the Node.js demand with it,
      // and "React is required, but GraphQL is a plus" demoted React.
      for (const segment of line
        .split(/(?<=[.;])\s+/)
        .flatMap((sentence) =>
          sentence.split(
            /\s*,\s*(?:but|however|whereas)\b\s*|\s+\b(?:but|however|whereas)\b\s+|\s*,\s*(?=(?:we|you)\s+(?:use|work\s+with)\b)/i,
          ),
        )
        .flatMap(commaClauses)) {
        // Negated asks are not demands: "No React experience required",
        // "We do not use Java", "Python is not required", "No Angular
        // needed", "Angular is not a requirement", "React isn't
        // required", "You don't need React", "No need to know React".
        // The negation binds to its own comma clause only: "React is not
        // required, Node.js and TypeScript are essential" keeps the
        // essential skills, and a softener in one clause ("GraphQL is a
        // plus") does not demote the clause before it.
        if (
          /\b(?:not (?:required|needed|necessary|mandatory|a requirement)|(?:isn'?t|aren'?t|wasn'?t|weren'?t) (?:required|needed|necessary|mandatory)|no\b[^.]{0,40}\b(?:required|needed|necessary)|do(?:es)? not (?:use|need|require)|don'?t (?:use|need|require)|doesn'?t (?:use|need|require)|not using|no need (?:for|to))\b/i.test(
            segment,
          )
        )
          continue;
        const softened = INLINE_PREFERRED.test(segment);
        const weight = emphasis === 'preferred' || softened ? PREFERRED_WEIGHT : REQUIRED_WEIGHT;
        for (const skill of extractSkills(segment)) add(skill, weight);
      }
    }
  }

  return normalizeSkillList([...weights.keys()]).map((skill) => ({
    skill,
    weight: weights.get(skill) ?? REQUIRED_WEIGHT,
  }));
}

/* -------------------------------------------------------------------------- */
/* Years of experience                                                        */
/* -------------------------------------------------------------------------- */

/** Experience patterns, tried in order: a range, a ceiling, "N+ years", then a plain "N years of experience". */
const YEAR_RANGE =
  /(\d{1,2}(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b/gi;
const YEAR_CEILING =
  /(?:up\s*to|at\s+most|no\s+more\s+than|maximum\s+(?:of\s+)?|max\.?\s+(?:of\s+)?)\s*(\d{1,2}(?:\.\d+)?)\s*(?:years?|yrs?)\b/gi;
const YEAR_MIN =
  /(?:minimum\s+(?:of\s+)?|at\s+least\s+|>=?\s*)?(\d{1,2}(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)\b/gi;
/** An explicit floor without "+": "at least 5 years and up to 8 years of experience" — the plain pattern only sees the ceiling figure next to "experience". */
const YEAR_MINIMUM =
  /(?:minimum\s+(?:of\s+)?|at\s+least\s+)(\d{1,2}(?:\.\d+)?)\s*(?:years?|yrs?)\b/gi;
const YEAR_PLAIN =
  /(?:minimum\s+(?:of\s+)?|at\s+least\s+)?(\d{1,2}(?:\.\d+)?)\s*(?:years?|yrs?)['’]?\s+(?:of\s+)?(?:minimum\s+|relevant\s+|professional\s+|hands[- ]on\s+|proven\s+|industry\s+|solid\s+|overall\s+|total\s+)?(?:work\s+)?(?:experience|exp)\b/i;
/**
 * The labelled form Indian postings use constantly: "Experience: 5 years",
 * "Experience required - 3 years", "Minimum experience 5 years" (the
 * separator is optional; the figure must still sit right after the label).
 * The plain
 * pattern above only reads the figure before the word "experience", so a
 * label-first ask read as no ask at all and scored neutral. A range,
 * ceiling or "N+" under the same label is already claimed by the patterns
 * above; "ago" is guarded so company history is not an ask.
 */
const YEAR_LABELLED =
  /\b(?:experience|exp)\s*(?:required|needed)?\s*[:\-–]?\s*(?:of\s+)?(\d{1,2}(?:\.\d+)?)\s*(?:years?|yrs?)\b(?!\s*ago)/i;
/** "3 years or more of experience" / "5 or more years of experience": an open floor the plain pattern cannot see past "or more". */
const YEAR_OR_MORE =
  /(\d{1,2}(?:\.\d+)?)\s*(?:(?:years?|yrs?)\s+or\s+(?:more|above|higher)|or\s+(?:more|above|higher)\s+(?:years?|yrs?))\b/gi;

/*
 * Entry-level asks are stated in months as often as in years ("6 months of
 * experience", "Experience: 0-6 months", "6 months to 2 years"), and every
 * one of them used to read as no ask at all — except the mixed range, which
 * the plain pattern misread as a 2-year floor. Months are also how contracts,
 * notice periods and probation are stated, so a months figure is believed
 * only when "experience" is attached to it (right after the unit, or as the
 * label right before it), never on the loose 40-character window years use.
 */
const MIXED_MONTH_YEAR_RANGE =
  /(\d{1,2})\s*(?:months?|mos\.?)\s*(?:-|–|—|to)\s*(\d{1,2}(?:\.\d+)?)\s*(?:years?|yrs?)\b/gi;
const MONTH_RANGE = /(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})\s*(?:months?|mos\.?)\b/gi;
/** "1 year 6 months of experience" is one 1.5-year floor, not a 6-month one. */
const YEARS_AND_MONTHS =
  /(\d{1,2}(?:\.\d+)?)\s*(?:years?|yrs?)\s+(?:and\s+)?(\d{1,2})\s*(?:months?|mos\.?)\b/gi;
const MONTH_MENTION =
  /(up\s+to|at\s+most|no\s+more\s+than|maximum(?:\s+of)?|max\.?|minimum(?:\s+of)?|at\s+least)?\s*(\d{1,2})(\+)?\s*(?:months?|mos\.?)\b(\s+or\s+(?:more|above|higher))?/gi;

/*
 * Prose postings spell the figure out: "at least two years of experience",
 * "two to four years of experience". Word figures are a fallback only — a
 * numeric ask anywhere in the posting outranks them, as it already outranks
 * a second numeric mention.
 */
const WORD_NUMBERS: Readonly<Record<string, number>> = Object.freeze({
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
});
const WORD_FIGURE = Object.keys(WORD_NUMBERS).join('|');
const WORD_RANGE = new RegExp(
  `\\b(${WORD_FIGURE})\\s*(?:-|–|—|to)\\s*(${WORD_FIGURE})\\s*(?:years?|yrs?)\\b(?!\\s*ago)`,
  'gi',
);
const WORD_CEILING = new RegExp(
  `(?:up\\s+to|at\\s+most|maximum(?:\\s+of)?)\\s+(${WORD_FIGURE})\\s*(?:years?|yrs?)\\b`,
  'gi',
);
const WORD_MINIMUM = new RegExp(
  `(?:minimum\\s+(?:of\\s+)?|at\\s+least\\s+)(${WORD_FIGURE})\\s*(?:years?|yrs?)\\b`,
  'gi',
);
const WORD_OR_MORE = new RegExp(
  `\\b(${WORD_FIGURE})\\s+(?:years?|yrs?)\\s+or\\s+(?:more|above|higher)\\b`,
  'gi',
);
const WORD_PLAIN = new RegExp(
  `\\b(${WORD_FIGURE})\\s*(?:years?|yrs?)['’]?\\s+(?:of\\s+)?(?:relevant\\s+|professional\\s+|hands[- ]on\\s+|proven\\s+|industry\\s+|solid\\s+|overall\\s+|total\\s+)?(?:work\\s+)?(?:experience|exp)\\b`,
  'gi',
);

/** How far, in characters, the word "experience" may sit from a years figure. */
const EXPERIENCE_WINDOW = 40;
const EXPERIENCE_WORD = /\b(?:experience|experienced|exp)\b/i;

/**
 * True when "experience" appears within ~40 characters of the match, in the same
 * sentence. "25+ years of history" and "10 years ago" are not experience asks.
 */
function nearExperience(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - EXPERIENCE_WINDOW), start);
  const after = text.slice(end, end + EXPERIENCE_WINDOW);
  const beforeSentence = before.slice(
    Math.max(before.lastIndexOf('.'), before.lastIndexOf('\n')) + 1,
  );
  const afterSentence = after.split(/[.\n]/)[0] ?? '';
  return EXPERIENCE_WORD.test(beforeSentence) || EXPERIENCE_WORD.test(afterSentence);
}

/** The first match of `pattern` (a global regex) that sits next to the word "experience". */
function firstExperienceMatch(text: string, pattern: RegExp): RegExpMatchArray | null {
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (nearExperience(text, start, start + match[0].length)) return match;
  }
  return null;
}

/**
 * True when "experience" is attached to the match: immediately after it
 * ("6 months of relevant experience") or as the label immediately before it
 * ("Experience required: 6 months"). This is the tighter test months figures
 * must pass, so "6 months contract, React experience needed" and "Notice
 * period: 3 months" are not read as experience asks.
 */
function experienceAttached(text: string, start: number, end: number): boolean {
  const after = text.slice(end, end + 60);
  if (
    /^['’]?\s+(?:of\s+)?(?:minimum\s+|relevant\s+|professional\s+|hands[- ]on\s+|proven\s+|industry\s+|solid\s+|overall\s+|total\s+)?(?:work\s+)?(?:experience|exp)\b/i.test(
      after,
    )
  )
    return true;
  const before = text.slice(Math.max(0, start - 60), start);
  const clause = before.slice(Math.max(before.lastIndexOf('.'), before.lastIndexOf('\n')) + 1);
  return /(?:experience|exp)\s*(?:required|needed)?\s*(?:is\s+|of\s+)?[:\-–]?\s*$/i.test(clause);
}

/** The first match of `pattern` (a global regex) with "experience" attached to it. */
function firstAttachedMatch(text: string, pattern: RegExp): RegExpMatchArray | null {
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (experienceAttached(text, start, start + match[0].length)) return match;
  }
  return null;
}

/** Months as years, to two decimals: 6 months is 0.5, 8 months is 0.67. */
function monthsToYears(months: number): number {
  return Math.round((months / 12) * 100) / 100;
}

/**
 * Floor and ceiling stated as single months figures ("minimum 6 months of
 * experience", "up to 12 months of experience", "Experience: 6 months").
 * The first attached mention of each kind wins; unattached mentions
 * (contracts, notice, probation) are skipped entirely.
 */
function monthBounds(text: string): { min: number | null; max: number | null } {
  let min: number | null = null;
  let max: number | null = null;
  for (const match of text.matchAll(MONTH_MENTION)) {
    const start = match.index ?? 0;
    if (!experienceAttached(text, start, start + match[0].length)) continue;
    const value = monthsToYears(Number(match[2]));
    if (!isSaneYear(value)) continue;
    const qualifier = match[1]?.toLowerCase() ?? '';
    if (/up\s+to|at\s+most|no\s+more|maximum|max/.test(qualifier)) max ??= value;
    else min ??= value;
    if (min !== null && max !== null) break;
  }
  return { min, max };
}

/**
 * The experience band the posting asks for. Returns nulls when the posting is
 * silent, which the experience dimension treats as neutral rather than as a
 * mismatch — most postings simply don't say.
 */
export function extractYears(text: string): { min: number | null; max: number | null } {
  // A mixed band first: "6 months to 2 years of experience" is 0.5–2, and the
  // plain years pattern below would otherwise claim its upper figure as a
  // 2-year floor and score a 1-year candidate as short.
  const mixed = firstAttachedMatch(text, MIXED_MONTH_YEAR_RANGE);
  if (mixed) {
    const a = monthsToYears(Number(mixed[1]));
    const b = Number(mixed[2]);
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    if (isSaneYear(min) && isSaneYear(max)) return { min, max };
  }

  const range = firstExperienceMatch(text, YEAR_RANGE);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    // "8-3 years" is a transposition, not a demand for negative experience.
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    if (isSaneYear(min) && isSaneYear(max)) return { min, max };
  }

  const monthRange = firstAttachedMatch(text, MONTH_RANGE);
  if (monthRange) {
    const a = monthsToYears(Number(monthRange[1]));
    const b = monthsToYears(Number(monthRange[2]));
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    if (isSaneYear(min) && isSaneYear(max)) return { min, max };
  }

  const wordRange = firstExperienceMatch(text, WORD_RANGE);
  if (wordRange) {
    const a = WORD_NUMBERS[wordRange[1]!.toLowerCase()]!;
    const b = WORD_NUMBERS[wordRange[2]!.toLowerCase()]!;
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }

  // "Up to 5 years of experience" is a ceiling: the plain pattern below would
  // otherwise read its figure as a minimum and invert the ask. A ceiling and
  // a minimum stated in separate clauses ("Minimum 5 years of experience,
  // maximum 8 years") are one band, so both are read before either returns;
  // returning the ceiling alone silently dropped the stated floor and let
  // under-experienced candidates score as inside the ask.
  const ceiling = firstExperienceMatch(text, YEAR_CEILING);
  const ceilingMax = ceiling && isSaneYear(Number(ceiling[1])) ? Number(ceiling[1]) : null;
  // A minimum candidate whose figure is the ceiling's own figure ("maximum
  // 8 years of experience" also matches the plain pattern) is not a floor.
  const ceilingSpan = ceiling
    ? { start: ceiling.index ?? 0, end: (ceiling.index ?? 0) + ceiling[0].length }
    : null;
  const outsideCeiling = (match: RegExpMatchArray | null): RegExpMatchArray | null => {
    if (!match || !ceilingSpan) return match;
    const start = match.index ?? 0;
    return start < ceilingSpan.end && start + match[0].length > ceilingSpan.start ? null : match;
  };
  const firstOutsideCeiling = (pattern: RegExp): RegExpMatchArray | null => {
    for (const match of text.matchAll(new RegExp(pattern.source, 'gi'))) {
      if (outsideCeiling(match) && isSaneYear(Number(match[1]))) return match;
    }
    return null;
  };

  const plus = outsideCeiling(firstExperienceMatch(text, YEAR_MIN));
  const explicitMinimum = outsideCeiling(firstExperienceMatch(text, YEAR_MINIMUM));
  const orMore = outsideCeiling(firstExperienceMatch(text, YEAR_OR_MORE));
  const labelled = firstOutsideCeiling(YEAR_LABELLED);
  const plain = firstOutsideCeiling(YEAR_PLAIN);
  const firm = [plus, explicitMinimum, orMore].find(
    (match) => match && isSaneYear(Number(match[1])),
  );
  const soft = [labelled, plain].find((match) => match && isSaneYear(Number(match[1])));

  // "1 year 6 months of experience" outranks the labelled/plain reading of
  // its own first figure ("Experience: 1 year 6 months" is not a 1-year ask).
  const yearsAndMonths = firstAttachedMatch(text, YEARS_AND_MONTHS);
  const yearsAndMonthsMin =
    yearsAndMonths && Number(yearsAndMonths[2]) < 12
      ? Math.round((Number(yearsAndMonths[1]) + Number(yearsAndMonths[2]) / 12) * 100) / 100
      : null;

  // Months and word figures fill in only where no numeric years ask exists:
  // "3 years of experience, 6 months of React experience" keeps its 3-year
  // floor, and a months ceiling still completes a numeric floor into a band.
  const months = monthBounds(text);
  const wordCeiling = firstExperienceMatch(text, WORD_CEILING);
  // WORD_PLAIN carries its own "experience" inside the pattern, so it needs
  // no attachment test; the others sit next to the word like numeric years.
  // A word minimum that is the word ceiling's own figure ("up to five years
  // of experience" also matches the plain pattern) is not a floor.
  const wordCeilingSpan = wordCeiling
    ? {
        start: wordCeiling.index ?? 0,
        end: (wordCeiling.index ?? 0) + wordCeiling[0].length,
      }
    : null;
  const outsideWordCeiling = (match: RegExpMatchArray | null): RegExpMatchArray | null => {
    if (!match || !wordCeilingSpan) return match;
    const start = match.index ?? 0;
    return start < wordCeilingSpan.end && start + match[0].length > wordCeilingSpan.start
      ? null
      : match;
  };
  const wordMinimum =
    outsideWordCeiling(firstExperienceMatch(text, WORD_MINIMUM)) ??
    outsideWordCeiling(firstExperienceMatch(text, WORD_OR_MORE)) ??
    [...text.matchAll(WORD_PLAIN)].find((match) => outsideWordCeiling(match)) ??
    null;
  const wordMin = wordMinimum ? WORD_NUMBERS[wordMinimum[1]!.toLowerCase()]! : null;

  const min = firm
    ? Number(firm[1])
    : yearsAndMonthsMin !== null && isSaneYear(yearsAndMonthsMin)
      ? yearsAndMonthsMin
      : soft
        ? Number(soft[1])
        : (months.min ?? wordMin);
  const max =
    ceilingMax ?? months.max ?? (wordCeiling ? WORD_NUMBERS[wordCeiling[1]!.toLowerCase()]! : null);

  if (min !== null && max !== null) {
    // Transposed bounds read in order, as the range pattern already does.
    return { min: Math.min(min, max), max: Math.max(min, max) };
  }
  if (max !== null) return { min: null, max };
  return { min, max: null };
}

/** Bounds a parsed year count to 0..40 so an unrelated number is not read as a requirement. */
function isSaneYear(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 40;
}

/* -------------------------------------------------------------------------- */
/* Remote and employment type                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Remote wording trusted as an explicit statement about the role. A bare
 * "remote" is deliberately absent: "collaborate with remote teams" says nothing
 * about where this job sits, and "remote-friendly" describes a culture, not
 * where this role is worked.
 */
const REMOTE_RE =
  /\b(?:fully[- ]remote|100%\s*remote|remote[- ]first|remote[- ]only|work\s+from\s+home|wfh|work\s+remotely|remote\s+(?:within|from|anywhere)|(?:this|the)\s+(?:role|position|job|opportunity)\s+is\s+(?:fully\s+|completely\s+)?remote|remote\s+(?:position|role|job|opportunity)|remote\s+work\s+(?:is\s+)?(?:available|offered|an\s+option)|(?:work\s*mode|workplace(?:\s*type)?|location(?:\s*type)?|job\s*type|work\s*location)\s*[:\-–]\s*remote(?!\s+sensing))\b/i;
/** A bare "remote" counts only in the title or location, where it describes the job itself. */
const HEADLINE_REMOTE_RE = /\bremote\b(?![- ]friendly)/i;
/**
 * On-site wording. The amenity lookahead keeps "on-site parking/gym/cafeteria"
 * — a perk of an office, not a statement about where the role is worked —
 * from deciding the work mode.
 */
const ONSITE_RE =
  /\b(?:on[- ]?site(?!\s+(?:parking|gym|cafeteria|cafe|amenit\w*|facilit\w*|childcare|meals?|food))|in[- ]office|work\s+from\s+office|wfo)\b/i;
const HYBRID_RE =
  /\bhybrid\b(?!\s+(?:cloud|infrastructure|app|application|mobile|architecture|system|platform|network|storage|database|model\s+(?:of|for)\s+(?:cloud|computing)))\b/i;
/**
 * An explicit denial of remote work, in the forms postings actually use:
 * "not a fully remote role", "non-remote", "isn't remote", "remote work is
 * not available", "WFH not allowed", "work from home is not offered".
 */
const REMOTE_DENIED_RE =
  /\b(?:not|never|no|isn'?t|is\s+not|are\s+not)\s+(?:a\s+|an\s+)?(?:fully\s+|completely\s+|100%\s*)?remote\b|\bnon[- ]remote\b|\bremote(?:\s+(?:work|option|working))?\s+(?:is\s+)?not\s+(?:available|offered|allowed|permitted|possible|an\s+option)\b|\b(?:wfh|work\s+from\s+home)\s+(?:is\s+)?not\s+(?:available|offered|allowed|permitted|possible|an\s+option)\b|\bno\s+(?:wfh|work\s+from\s+home)\b/i;
/** A denial of hybrid/on-site, so "not hybrid: fully remote" is not read as hybrid. */
const HYBRID_DENIED_RE =
  /\b(?:not|no|non[- ]?|never)\s*-?\s*hybrid\b|\bhybrid\b[^.\n]{0,30}?\bnot\s+(?:an\s+option|available|offered|required)\b/i;
const ONSITE_DENIED_RE =
  /\b(?:not|no|non[- ]?|never)\s*-?\s*(?:on[- ]?site|in[- ]office)\b|\bon[- ]?site\b[^.\n]{0,30}?\bnot\s+(?:required|an\s+option|available|offered)\b/i;
/**
 * Partial work-from-home is hybrid, however it is phrased: "WFH 2 days a
 * week", "work from home two days per week", "remote 3 days a week".
 */
const PARTIAL_REMOTE_RE =
  /\b(?:wfh|work\s+from\s+home|remote)\b[^.\n]{0,30}?\b(?:[1-4]|one|two|three|four)\s+days?\s+(?:a|per)\s+week\b|\b(?:[1-4]|one|two|three|four)\s+days?\s+(?:a|per)\s+week\b[^.\n]{0,30}?\b(?:wfh|work\s+from\s+home|remote)\b/i;

/**
 * Where the posting says the work happens, or `unknown` when it never says.
 * Unknown is never guessed into remote or on-site: a city in the location
 * field is where the employer is, not proof of where the role is worked.
 *
 * Precedence: an explicit denial of remote work, then hybrid (including
 * partial WFH), then on-site wording, then explicit remote wording, then
 * the board's flag, then a bare "remote" in the headline. Contrary words in
 * the text beat the board flag in both directions, because boards mislabel
 * constantly. A denial of hybrid/on-site ("not hybrid: fully remote")
 * removes that reading instead of triggering it.
 *
 * `headline` is the title and location. Only there does a bare "remote"
 * count; in the description it needs an explicit phrase such as "fully
 * remote" or "this role is remote".
 */
export function detectWorkMode(text: string, flagged = false, headline = ''): WorkMode {
  // "not remote-friendly" denies a culture label, not remote work itself.
  // A work-from-home/remote *allowance* is a benefit, not a work mode:
  // "WFH allowance provided" in a benefits list read as a remote role and
  // let an on-site posting past a remote-only candidate's hard gate.
  const cleaned = text
    .replace(/\bnot\s+remote[- ]friendly\b/gi, ' ')
    .replace(
      /\b(?:wfh|work\s+from\s+home|remote(?:\s+work)?|home\s+office)\s+(?:allowance|stipend|budget|reimbursement)\b/gi,
      ' ',
    );
  const all = `${cleaned}\n${headline}`;
  if (REMOTE_DENIED_RE.test(all)) {
    // "Not fully remote" may still be hybrid; only claim hybrid when the
    // posting says so, otherwise the denial itself is the on-site evidence.
    return HYBRID_RE.test(all) && !HYBRID_DENIED_RE.test(all) ? 'hybrid' : 'onsite';
  }
  if (PARTIAL_REMOTE_RE.test(all)) return 'hybrid';
  if (HYBRID_RE.test(all) && !HYBRID_DENIED_RE.test(all)) return 'hybrid';
  if (ONSITE_RE.test(all) && !ONSITE_DENIED_RE.test(all)) return 'onsite';
  if (REMOTE_RE.test(cleaned)) return 'remote';
  if (flagged) return 'remote';
  // "Remote Sensing Engineer" is a discipline, not a work mode.
  if (HEADLINE_REMOTE_RE.test(headline.replace(/\bremote\s+sensing\b/gi, ' '))) return 'remote';
  return 'unknown';
}

/**
 * Whether the job is genuinely remote. Kept for callers that only need the
 * boolean; `unknown` and `hybrid` are both not remote, which is exactly why
 * eligibility decisions should use `detectWorkMode` instead.
 */
export function detectRemote(text: string, flagged = false, headline = ''): boolean {
  return detectWorkMode(text, flagged, headline) === 'remote';
}

/** Employment type patterns in priority order; the first match wins. */
const EMPLOYMENT_RE: { type: EmploymentType; re: RegExp }[] = [
  { type: 'internship', re: /\b(?:internship|intern)\b/i },
  {
    type: 'contract',
    // Bare "contract" is not enough: "smart contract systems" is a technology.
    re: /\b(?:contract(?:ual)?[- ](?:role|position|basis|employment|job|opportunity|engagement|to[- ](?:hire|perm\w*))|(?:\d+|one|two|three|six|nine|twelve)[- ]months?\s+contract|(?:employment|job)\s+type\s*[:-]\s*contract|on\s+contract|contractor|freelance|c2h|c2c|corp[- ]to[- ]corp|consultancy engagement)\b|\(\s*contract\s*\)/i,
  },
  { type: 'temporary', re: /\b(?:temporary|temp\b|seasonal|fixed[- ]term)\b/i },
  { type: 'parttime', re: /\b(?:part[- ]time)\b/i },
  { type: 'fulltime', re: /\b(?:full[- ]time|permanent)\b/i },
];

/**
 * A type the posting explicitly rules out: "no internship", "not a contract
 * role", "non-permanent", "part-time is not available". The negated phrase is
 * removed before detection, so a denial can never become the detected type
 * and hard-gate the role the posting actually describes — the same denial
 * handling `detectWorkMode` already applies to remote/hybrid/on-site.
 */
const EMPLOYMENT_DENIED_RE =
  /\b(?:no|not|never|isn'?t|is\s+not|are\s+not)\s+(?:a\s+|an\s+)?(?:internship|intern|contract(?:ual)?(?:[- ](?:role|position|basis|employment|job|opportunity|engagement))?|contractor|freelance|c2c|temporary|temp|seasonal|fixed[- ]term|part[- ]time|full[- ]time|permanent)(?:\s*(?:,|or|and)\s+(?:a\s+|an\s+)?(?:internship|intern|contract(?:ual)?(?:[- ](?:role|position|basis|employment|job|opportunity|engagement))?|contractor|freelance|c2c|temporary|temp|seasonal|fixed[- ]term|part[- ]time|full[- ]time|permanent))*\b|\bnon[- ](?:permanent|contract|temporary)\b|\b(?:internship|contract|temporary|part[- ]time|full[- ]time)\s+(?:is\s+)?not\s+(?:available|offered|an\s+option)\b/gi;

/** First employment type named in the text, or null when it names none. */
export function detectEmploymentType(text: string): EmploymentType | null {
  // "Permanent/temporary address" is where the candidate lives, not how
  // they are employed; reading it as a type hard-gated the role.
  const stated = text
    .replace(EMPLOYMENT_DENIED_RE, ' ')
    .replace(/\b(?:permanent|temporary|current|residential)\s+(?:address|residence)\b/gi, ' ');
  // An explicit full-time statement wins over incidental mentions of other
  // people ("mentor an intern", "work with a contractor"), unless the
  // full-time wording itself modifies an internship/contract. A stated
  // permanent role is the same explicit statement — "permanent role, work
  // with a contractor" used to read as contract — except on a
  // contract/temp-to-permanent path, which is a contract engagement.
  const explicitPermanent =
    /\bpermanent\b/i.test(stated) &&
    !/\b(?:contract(?:ual)?|temp(?:orary)?|c2h|c2c)[- ]to[- ](?:hire|perm\w*)\b|\bto\s+(?:a\s+)?permanent\b/i.test(
      stated,
    ) &&
    // An explicitly stated contract/internship/fixed-term role is the
    // engagement; "permanent conversion" later in the text does not
    // rewrite it. Incidental people ("a contractor", "interns") are not
    // role statements and do not block the permanent reading.
    !/\b(?:contract(?:ual)?[- ](?:role|position|basis|employment|job|opportunity|engagement)|internship|fixed[- ]term)\b/i.test(
      stated,
    );
  if (
    (/\bfull[- ]time\b/i.test(stated) || explicitPermanent) &&
    !/\bfull[- ]time\s+(?:internship|intern|contract)\b/i.test(stated) &&
    !/\b(?:internship|contract)\b[^.\n]{0,20}\bfull[- ]time\b/i.test(stated)
  ) {
    return 'fulltime';
  }
  for (const { type, re } of EMPLOYMENT_RE) {
    if (re.test(stated)) return type;
  }
  return null;
}

/**
 * Seniority stated for THIS role in the description, or null. A bare
 * seniority word in prose usually describes someone else — "report to a
 * Principal Engineer", "mentor junior engineers", "work with senior
 * stakeholders" — and reading it as the role's level hard-mismatches
 * exactly the candidates the posting wants. Only a sentence that frames
 * the level as the role's own ("we are hiring a senior engineer",
 * "seniority: staff", "you are a senior engineer") counts, and a
 * sentence about another person never does.
 */
const ROLE_LEVEL_CUE =
  /\b(?:hiring|seeking|looking for|join as|this (?:role|position|job|opportunity)|the (?:role|position) is|you (?:are|will be)|ideal candidate|we need an?)\b|\b(?:seniority|level)\s*:/i;
const OTHER_PERSON_CUE =
  /\b(?:reports? to|reporting to|mentor\w*|work(?:ing)? with|collaborat\w+ with|managed by|led by|guidance of|team of|stakeholders?)\b/i;

function seniorityInDescription(descriptionText: string): ReturnType<typeof seniorityOf> {
  for (const sentence of descriptionText.slice(0, 1200).split(/(?<=[.!?])\s+|\n+/)) {
    if (!ROLE_LEVEL_CUE.test(sentence) || OTHER_PERSON_CUE.test(sentence)) continue;
    const label = seniorityOf(sentence);
    if (label) return label;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

/** The posting fields `extractDemands` needs; a stored `Job` satisfies it. */
export interface DemandSource {
  title: string;
  descriptionText: string;
  isRemote?: boolean;
  employmentType?: EmploymentType | null;
  /** Where the job is; with the title, the only place a bare "remote" is believed. */
  location?: string;
}

/** Everything the engine needs to read out of a posting, in one pass. */
export function extractDemands(job: DemandSource): JobDemands {
  const text = `${job.title}\n${job.descriptionText}`;
  const years = extractYears(text);
  const workMode = detectWorkMode(text, job.isRemote, `${job.title}\n${job.location ?? ''}`);
  return {
    skills: extractDemandedSkills(job.descriptionText, job.title),
    minYears: years.min,
    maxYears: years.max,
    seniority: seniorityOf(job.title) ?? seniorityInDescription(job.descriptionText),
    isRemote: workMode === 'remote',
    workMode,
    employmentType: job.employmentType ?? detectEmploymentType(text),
  };
}

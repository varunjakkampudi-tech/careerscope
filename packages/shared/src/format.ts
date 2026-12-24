/**
 * Parsing and display helpers shared by the API (exporter, matching engine) and
 * the web client. Keeping them here guarantees a salary rendered in the table
 * and the same salary written to the spreadsheet agree.
 */

import { salaryDisclosed } from './compensation.js';
import type { Salary } from './schemas.js';

/* -------------------------------------------------------------------------- */
/* Compensation                                                               */
/* -------------------------------------------------------------------------- */

/** Periods per year used to annualise a quoted salary (260 working days, 2080 working hours). */
const PERIOD_MULTIPLIER: Record<NonNullable<Salary['period']>, number> = {
  year: 1,
  month: 12,
  week: 52,
  day: 260,
  hour: 2080,
};

/** Annualise a figure quoted over some other period. */
export function toAnnual(amount: number, period: Salary['period']): number {
  return Math.round(amount * PERIOD_MULTIPLIER[period ?? 'year']);
}

/**
 * Parse free-text compensation while preserving unknown currency, period and
 * one-sided bounds.
 *
 * Handles the formats these boards actually emit, including the Indian units
 * that plain number parsing gets wrong by two orders of magnitude:
 *   "14 LPA" · "7.1 lakh" · "₹12,00,000" · "12-18 LPA" · "$120k - $150k"
 *   "1.2 Cr" · "₹80,000/month" · "50 per hour"
 *
 * The first stated amount is the salary; only a second amount joined to it
 * by a range separator ("-", "to", "and") forms the other bound. Every other
 * number in the string — a bonus or variable component, an equity or bonus
 * percentage, years of experience, a band/level label — is a different fact
 * and must never become a range bound or be summed into the salary. Currency
 * and period are read from the segment around the chosen amount, so a
 * monthly base with an annual bonus (or the reverse) is never annualised
 * with the other component's period. "Up to 18 LPA" states no floor and
 * "18 LPA onwards" states no ceiling; both stay one-sided.
 *
 * Returns nulls when there is no amount at all, so callers can distinguish
 * "undisclosed" from "zero". Undisclosed is never estimated.
 */
export function parseCompensation(input: string | null | undefined): {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: Salary['period'];
  annualMin: number | null;
  annualMax: number | null;
} {
  const empty = {
    min: null,
    max: null,
    currency: null,
    period: null,
    annualMin: null,
    annualMax: null,
  } as const;
  if (!input) return { ...empty };

  const text = input.toLowerCase().replace(/,/g, '').trim();
  // An explicit "not disclosed" wins over any other number in the string
  // (a band or level label is not a salary). "Competitive"/"negotiable"
  // do not erase a figure the posting actually stated.
  if (!text || /\bnot\s+(?:disclosed|specified|shared|revealed)\b|\bundisclosed\b/.test(text)) {
    return { ...empty };
  }

  // An amount its own clause labels as a component ("Bonus: 2 LPA, Base:
  // 12 LPA", "Variable pay 3 LPA; fixed 12 LPA") is not the headline
  // salary, however early it is stated. When every amount is a component,
  // no base figure was stated and the bounds stay unknown; the caller's
  // raw wording still records the disclosure.
  const tokens = amountTokens(text).filter(
    (token) => token.raw > 0 && !isComponentAmount(text, token),
  );
  if (tokens.length === 0) return { ...empty };

  // The salary is the first amount carrying a unit or a currency marker; a
  // bare leading number is only the salary when nothing better exists, or
  // when it is the bare lower bound of "12-18 LPA".
  const primaryIndex = Math.max(
    0,
    tokens.findIndex((token) => token.unit !== undefined || token.currency !== null),
  );
  const primary = tokens[primaryIndex]!;

  let lower: AmountToken | null = null;
  let upper: AmountToken | null = null;
  const previous = tokens[primaryIndex - 1];
  const next = tokens[primaryIndex + 1];
  if (previous && isRangeGap(text.slice(previous.end, primary.start))) {
    // "12-18 LPA": the bare lower bound inherits the unit and currency.
    lower = inheritUnit(previous, primary);
    upper = primary;
  } else if (
    next &&
    isRangeGap(text.slice(primary.end, next.start)) &&
    currenciesCompatible(primary.currency, next.currency)
  ) {
    lower = inheritUnit(primary, next);
    upper = inheritUnit(next, primary);
  }

  const chosen = lower && upper ? [lower, upper] : [primary];
  const segment = segmentAround(text, chosen[0]!.start, chosen[chosen.length - 1]!.end);
  const period = detectPeriod(segment.text, chosen[0]!.start - segment.start);
  const currency =
    primary.currency ??
    chosen.find((token) => token.currency !== null)?.currency ??
    detectCurrency(segment.text, chosen[0]!.start - segment.start);

  if (lower && upper) {
    const bounds = [lower, upper].map((token) => ({
      amount: applyUnit(token.raw, token.unit),
      // LPA is per-annum by definition, whatever period phrase sits nearby.
      period: token.unit === 'lpa' ? ('year' as const) : period,
    }));
    const annual = bounds.map((bound) =>
      bound.period === null ? null : toAnnual(bound.amount, bound.period),
    );
    const ordered = bounds[0]!.amount <= bounds[1]!.amount ? [0, 1] : [1, 0];
    const [lo, hi] = ordered as [number, number];
    // Bounds stated over different periods ("80k/month - 12 LPA") can only
    // be expressed together as annual figures; never apply one bound's
    // period to the other.
    const [annualFirst, annualSecond] = annual as [number | null, number | null];
    if (bounds[0]!.period !== bounds[1]!.period && annualFirst !== null && annualSecond !== null) {
      const annualLo = Math.min(annualFirst, annualSecond);
      const annualHi = Math.max(annualFirst, annualSecond);
      return {
        min: annualLo,
        max: annualHi,
        currency,
        period: 'year',
        annualMin: annualLo,
        annualMax: annualHi,
      };
    }
    return {
      min: bounds[lo]!.amount,
      max: bounds[hi]!.amount,
      currency,
      // Bounds that agree on a period state it, even when a neighbouring
      // phrase ("12-18 LPA, quarterly bonus") made the segment reader
      // return null: LPA is per-annum by definition.
      period: bounds[0]!.period === bounds[1]!.period ? bounds[0]!.period : period,
      annualMin: annual[lo] ?? null,
      annualMax: annual[hi] ?? null,
    };
  }

  const amount = applyUnit(primary.raw, primary.unit);
  // Same rule for a single amount, as the range branch already applied:
  // "12 LPA, quarterly bonus" annualises, because the quarterly phrase
  // describes the bonus and LPA itself states the period.
  const effectivePeriod = primary.unit === 'lpa' ? ('year' as const) : period;
  const annual = effectivePeriod === null ? null : toAnnual(amount, effectivePeriod);
  const before = segment.text.slice(0, primary.start - segment.start);
  const after = text.slice(primary.end, primary.end + 24);
  // One-sided wording in every position postings use it: before the amount
  // ("maximum of 18 LPA", "under 18 LPA", ">=12 LPA") and after it
  // ("18 LPA maximum", "12 LPA or more"). Reading any of these as an exact
  // figure invents the bound the posting never stated.
  if (
    /\b(?:up\s+to|maximum(?:\s+of)?|max(?:\s+of)?|at\s+most|no\s+more\s+than|not\s+more\s+than|under|below|(?<!no\s)(?<!not\s)less\s+than)\s*[₹$€£]?\s*$/.test(
      before,
    ) ||
    /(?:<=?|≤)\s*[₹$€£]?\s*$/.test(before) ||
    /^\s*(?:maximum|max|or\s+(?:less|below|lower))\b/.test(after)
  ) {
    return {
      min: null,
      max: amount,
      currency,
      period: effectivePeriod,
      annualMin: null,
      annualMax: annual,
    };
  }
  if (
    primary.plus ||
    after.startsWith('+') ||
    /^\s*(?:onwards?|upwards?|and\s+above|or\s+(?:more|above|higher)|minimum|min)\b/.test(after) ||
    /\b(?:from|starting(?:\s+(?:at|from))?|at\s+least|minimum(?:\s+of)?|min(?:\s+of)?|more\s+than|over|no\s+less\s+than|not\s+less\s+than|upwards\s+of|in\s+excess\s+of)\s*[₹$€£]?\s*$/.test(
      before,
    ) ||
    /(?:>=?|≥)\s*[₹$€£]?\s*$/.test(before)
  ) {
    return {
      min: amount,
      max: null,
      currency,
      period: effectivePeriod,
      annualMin: annual,
      annualMax: null,
    };
  }
  return {
    min: amount,
    max: amount,
    currency,
    period: effectivePeriod,
    annualMin: annual,
    annualMax: annual,
  };
}

interface AmountToken {
  raw: number;
  unit: string | undefined;
  /** Currency marker immediately before the amount, or implied by its unit. */
  currency: string | null;
  /** A "+" attached to the amount ("12+ LPA"), stating a floor. */
  plus: boolean;
  start: number;
  end: number;
}

/**
 * Every number that could be an amount, with its unit. Percentages (equity,
 * bonus, hike), durations ("3-5 years", "40 hours/week") and band/level
 * labels are not amounts and are dropped here, so they can never become a
 * salary bound. A unit must end at a letter boundary and `m` is only a
 * standalone "m" or "million(s)", so "6 months" never reads as 6,000,000.
 */
function amountTokens(text: string): AmountToken[] {
  const tokens: AmountToken[] = [];
  for (const m of text.matchAll(
    /(\d+(?:\.\d+)?)(\s*\+)?(?:\s*(crores?|cr|lpa|lakhs?|lacs?|thousands?|millions?|l|k|m)(?![a-z]))?/g,
  )) {
    const raw = Number.parseFloat(m[1] ?? '');
    if (!Number.isFinite(raw)) continue;
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const unit = m[3];
    const after = text.slice(end);
    if (/^\s*%/.test(after)) continue;
    if (!unit && DURATION_AFTER.test(after)) continue;
    // The lower bound of a percentage or duration range ("1-2% equity",
    // "3-5 years") is the same non-amount as its upper bound.
    if (
      !unit &&
      /^\s*[-–—]\s*\d+(?:\.\d+)?\s*(?:%|hours?|hrs?|years?|yrs?|months?|mos?|weeks?|wks?|days?)(?![a-z])/.test(
        after,
      )
    ) {
      continue;
    }
    if (/\b(?:band|level|grade|tier|step)\s*$/.test(text.slice(Math.max(0, start - 12), start))) {
      continue;
    }
    tokens.push({
      raw,
      unit,
      currency: currencyBefore(text, start) ?? unitCurrency(unit),
      plus: m[2] !== undefined,
      start,
      end,
    });
  }
  return tokens;
}

/** Component labels: an amount introduced by one of these is not the base salary. */
const COMPONENT_LABEL =
  /\b(?:bonus|variable|equity|esops?|stock|rsus?|sign[- ]on|joining|retention|incentives?|commission)\b/;
/** Headline labels that keep an amount the salary even beside a component word. */
const HEADLINE_LABEL = /\b(?:base|fixed|ctc|salary|total|compensation|package)\b/;

/**
 * True when the amount's own clause labels it a pay component rather than
 * the headline salary: a component word before it in its clause with no
 * headline word ("Bonus: 2 LPA", "including variable pay of 3 LPA"), or a
 * component word immediately after it ("2 LPA bonus"). A headline word
 * anywhere in the clause wins ("salary including bonus: 18 LPA",
 * "12 LPA base"), and a component mentioned later in the clause does not
 * demote the amount ("12 LPA including bonus" stays the salary).
 */
function isComponentAmount(text: string, token: AmountToken): boolean {
  const clauseStart =
    Math.max(
      text.lastIndexOf(',', token.start - 1),
      text.lastIndexOf(';', token.start - 1),
      text.lastIndexOf('+', token.start - 1),
      text.lastIndexOf('(', token.start - 1),
      text.lastIndexOf('|', token.start - 1),
      text.lastIndexOf('\n', token.start - 1),
    ) + 1;
  // An immediately following label decides first ("2 LPA bonus" demotes,
  // "12 LPA base" keeps) — commas are stripped before tokenising, so the
  // prefix of the second amount in "2 LPA bonus, 12 LPA base" still
  // contains the first amount's component word.
  const after = text.slice(token.end, token.end + 32);
  // A headline label followed by an amount labels that next amount, not
  // this one ("Bonus: 2 LPA, Base: 12 LPA", "Equity worth 5 LPA, salary
  // 12 LPA" — the component is not rescued by the next label).
  if (
    /^\s*(?:base|fixed|ctc|salary|total|compensation|package)\b(?!\s*:?\s*[₹$€£]?\s*\d)/.test(after)
  )
    return false;
  if (
    /^\s*(?:bonus|variable|equity|esops?|stock|rsus?|commission)\b(?!\s*:\s*[₹$€£]?\s*\d)/.test(
      after,
    )
  )
    return true;
  const prefix = text.slice(clauseStart, token.start);
  if (HEADLINE_LABEL.test(prefix)) return false;
  return COMPONENT_LABEL.test(prefix);
}

/** A duration word straight after a bare number: that number is a length of time, not an amount. */
const DURATION_AFTER = /^\s*(?:hours?|hrs?|years?|yrs?|months?|mos?|weeks?|wks?|days?)(?![a-z])/;

/** Text between two amounts that joins them into one range, and nothing else. */
function isRangeGap(gap: string): boolean {
  // A period repeated on the first bound ("₹50,000/month - ₹70,000/month",
  // "$50/hr - $70/hr", "80,000 per month to 1,00,000 per month") is part of
  // the range, not a separator that ends it: dropping the upper bound would
  // invent an exact salary the posting never stated.
  return /^\s*(?:(?:\/|per\s+)(?:hr|hour|day|wk|week|mo|month|yr|year|annum)\s*)?(?:[-–—]|to|and)\s*[₹$€£]?\s*$/.test(
    gap,
  );
}

/**
 * A bare range bound inherits the other bound's unit only when its raw
 * figure is written in that unit's scale: "12-18 LPA" and "$120k-150"
 * inherit, but "₹50,000-70k" and "$120k-$150,000" are already full amounts
 * and must not be multiplied again.
 */
function inheritUnit(bare: AmountToken, other: AmountToken): AmountToken {
  const withCurrency = { ...bare, currency: bare.currency ?? other.currency };
  if (bare.unit !== undefined || other.unit === undefined) return withCurrency;
  // Same written scale as the other bound (a reversed "18-12 LPA" still
  // counts), and not already a full amount at or above the other bound.
  const ratio = bare.raw / other.raw;
  const plausible = ratio >= 0.05 && ratio <= 20 && bare.raw < applyUnit(other.raw, other.unit);
  return plausible ? { ...withCurrency, unit: other.unit } : withCurrency;
}

function currenciesCompatible(a: string | null, b: string | null): boolean {
  return a === null || b === null || a === b;
}

/**
 * The clause containing the chosen amount: bounded by component separators
 * ("+", ";", parentheses, "|", newline), so period and currency phrases
 * belonging to another component stay out of this amount's reading.
 */
function segmentAround(text: string, start: number, end: number): { text: string; start: number } {
  const boundary = /[+;()|•\n]/g;
  let segmentStart = 0;
  let segmentEnd = text.length;
  for (const m of text.matchAll(boundary)) {
    const index = m.index ?? 0;
    if (index < start) segmentStart = index + 1;
    if (index >= end) {
      segmentEnd = index;
      break;
    }
  }
  return { text: text.slice(segmentStart, segmentEnd), start: segmentStart };
}

function applyUnit(value: number, unit: string | undefined): number {
  switch (unit) {
    case 'cr':
    case 'crore':
    case 'crores':
      return value * 10_000_000;
    case 'lpa':
    case 'lakh':
    case 'lakhs':
    case 'lac':
    case 'lacs':
    case 'l':
      return value * 100_000;
    case 'k':
    case 'thousand':
    case 'thousands':
      return value * 1_000;
    case 'm':
    case 'million':
    case 'millions':
      return value * 1_000_000;
    default:
      return value;
  }
}

/** Indian units are rupee amounts even when no currency marker is written. */
function unitCurrency(unit: string | undefined): string | null {
  return unit !== undefined && /^(?:cr|crores?|lpa|lakhs?|lacs?)$/.test(unit) ? 'INR' : null;
}

/**
 * Currency codes trusted as whole words. Codes that are also ordinary
 * English words (TRY, PEN, MAD) are deliberately absent: guessing a
 * currency is worse than leaving it unknown.
 */
const CURRENCY_CODES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<![a-z])(?:inr|rs|rupees?)(?![a-z])/g, 'INR'],
  [/(?<![a-z])usd(?![a-z])/g, 'USD'],
  [/(?<![a-z])eur(?:os?)?(?![a-z])/g, 'EUR'],
  [/(?<![a-z])gbp(?![a-z])/g, 'GBP'],
  [
    /(?<![a-z])(aed|sgd|aud|cad|chf|jpy|cny|hkd|nzd|zar|sar|qar|kwd|omr|bhd|php|idr|myr|thb|vnd|pkr|bdt|lkr|npr|sek|nok|dkk|pln|czk|huf|ils|brl|mxn|clp|kes|ngn|egp|rub|uah|krw|twd|isk|ron|bgn)(?![a-z])/g,
    '',
  ],
];

const CURRENCY_SYMBOLS: ReadonlyArray<readonly [string, string]> = [
  ['₹', 'INR'],
  ['$', 'USD'],
  ['€', 'EUR'],
  ['£', 'GBP'],
];

/** Every currency marker in `text`, with its position, for nearest-marker reading. */
function currencyMarkers(text: string): { index: number; currency: string }[] {
  const markers: { index: number; currency: string }[] = [];
  for (const [symbol, currency] of CURRENCY_SYMBOLS) {
    for (let i = text.indexOf(symbol); i !== -1; i = text.indexOf(symbol, i + 1)) {
      markers.push({ index: i, currency });
    }
  }
  for (const [pattern, currency] of CURRENCY_CODES) {
    for (const m of text.matchAll(pattern)) {
      markers.push({ index: m.index ?? 0, currency: currency || (m[1] ?? '').toUpperCase() });
    }
  }
  return markers;
}

/** A currency marker immediately before an amount ("₹80,000", "USD 120k", "Rs. 50k"). */
function currencyBefore(text: string, start: number): string | null {
  const before = text.slice(Math.max(0, start - 12), start);
  const symbol = /(₹|\$|€|£)\s*$/.exec(before);
  if (symbol) return CURRENCY_SYMBOLS.find(([s]) => s === symbol[1])?.[1] ?? null;
  const code =
    /(?<![a-z])(inr|rs|rupees?|usd|eur(?:os?)?|gbp|aed|sgd|aud|cad|chf|jpy|cny|hkd|nzd|zar|sar|qar|kwd|omr|bhd|php|idr|myr|thb|vnd|pkr|bdt|lkr|npr|sek|nok|dkk|pln|czk|huf|ils|brl|mxn|clp|kes|ngn|egp|rub|uah|krw|twd|isk|ron|bgn)\.?\s*$/.exec(
      before,
    );
  if (!code) return null;
  const word = code[1]!;
  if (/^(?:inr|rs|rupees?)$/.test(word)) return 'INR';
  if (word === 'usd') return 'USD';
  if (/^eur/.test(word)) return 'EUR';
  if (word === 'gbp') return 'GBP';
  return word.toUpperCase();
}

/** The currency marker nearest the amount within its segment, or null. */
function detectCurrency(segment: string, amountIndex: number): string | null {
  const markers = currencyMarkers(segment);
  if (markers.length === 0) {
    return /(?<![a-z])(?:lpa|lakhs?|lacs?|crores?|cr)(?![a-z])/.test(segment) ? 'INR' : null;
  }
  markers.sort((a, b) => Math.abs(a.index - amountIndex) - Math.abs(b.index - amountIndex));
  return markers[0]!.currency;
}

const PERIOD_PHRASES: ReadonlyArray<readonly [RegExp, NonNullable<Salary['period']>]> = [
  [/\bper\s+hour\b|\/\s*hr\b|\/\s*hour\b|\bhourly\b|\ban\s+hour\b/g, 'hour'],
  [/\bper\s+day\b|\/\s*day\b|\bdaily\b|\ba\s+day\b|\bper\s+diem\b/g, 'day'],
  [/\bper\s+week\b|\/\s*wk\b|\/\s*week\b|\bweekly\b|\ba\s+week\b/g, 'week'],
  [
    /\bper\s+month\b|\/\s*mo\b|\/\s*month\b|\bmonthly\b|\ba\s+month\b|\bper\s+mensem\b|(?<![a-z])p\.?m\.?(?![a-z])/g,
    'month',
  ],
  [
    /\bper\s+year\b|\/\s*yr\b|\/\s*year\b|\bannual(?:ly)?\b|\byearly\b|\ba\s+year\b|\bper\s+annum\b|\bannum\b|\blpa\b|(?<![a-z])p\.?\s?a\.?(?![a-z])/g,
    'year',
  ],
];

/**
 * The pay period stated nearest the amount in its segment, or null when the
 * segment states none. Periods with no honest annualisation in the salary
 * shape (biweekly, semi-monthly, quarterly) stay unknown rather than being
 * read as weekly or monthly at twice or half the stated rate.
 */
function detectPeriod(segment: string, amountIndex: number): Salary['period'] {
  if (
    /\bbi[- ]?weekly\b|\bfortnight(?:ly)?\b|\bevery\s+(?:two|\d+)\s+weeks\b|\b\d+\s*[- ]weeks?\b|\bsemi[- ]?monthly\b|\bhalf[- ]?monthly\b|\btwice\s+(?:(?:a|per)\s+month|monthly)\b|\bquarterly\b|\bper\s+quarter\b/.test(
      segment,
    )
  ) {
    return null;
  }
  let best: { distance: number; period: NonNullable<Salary['period']> } | null = null;
  for (const [pattern, period] of PERIOD_PHRASES) {
    for (const m of segment.matchAll(pattern)) {
      const distance = Math.abs((m.index ?? 0) - amountIndex);
      if (!best || distance < best.distance) best = { distance, period };
    }
  }
  return best?.period ?? null;
}

/** Format an annual amount compactly: ₹14.0 LPA, $150k, €90k. */
export function formatAnnual(amount: number | null, currency: string | null): string {
  if (amount === null || !Number.isFinite(amount)) return '';
  if (currency === 'INR') {
    if (amount >= 10_000_000) return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
    return `₹${(amount / 100_000).toFixed(1)} LPA`;
  }
  const symbol =
    currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '';
  if (amount >= 1_000_000) return `${symbol}${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `${symbol}${Math.round(amount / 1_000)}k`;
  return `${symbol}${Math.round(amount)}`;
}

/**
 * The single string shown in the Package column. Falls back to the board's own
 * wording before giving up, so we never blank out a salary we were told.
 */
export function formatSalary(salary: Salary): string {
  const { annualMin, annualMax, currency, raw } = salary;
  if (annualMin === null && annualMax === null) {
    const wording = raw?.trim();
    if (wording)
      return salary.period === null && (salary.min !== null || salary.max !== null)
        ? `${wording} (pay period not stated)`
        : wording;
    if (salary.period === null && (salary.min !== null || salary.max !== null)) {
      const amount = [salary.min, salary.max].filter((value): value is number => value !== null);
      const bounds =
        amount.length === 2 && amount[0] !== amount[1]
          ? `${amount[0]}–${amount[1]}`
          : String(amount[0]);
      return `${currency ? `${currency} ` : ''}${bounds} (pay period not stated)`;
    }
    const components = statedComponentSummary(salary);
    if (components) return components;
    return 'Not disclosed';
  }
  if (annualMin !== null && annualMax !== null && annualMin !== annualMax) {
    const [lo, hi] = annualMin < annualMax ? [annualMin, annualMax] : [annualMax, annualMin];
    return `${formatAnnual(lo, currency)} – ${formatAnnual(hi, currency)}`;
  }
  // One-sided ranges keep their missing bound missing in display too:
  // "up to ₹18.0 LPA" states no floor, "₹18.0 LPA+" states no ceiling.
  if (annualMin === null && annualMax !== null) {
    return `Up to ${formatAnnual(annualMax, currency)}`;
  }
  if (annualMax === null && annualMin !== null) {
    return `${formatAnnual(annualMin, currency)}+`;
  }
  return formatAnnual(annualMax ?? annualMin, currency) || raw?.trim() || 'Not disclosed';
}

/**
 * Batch 133 — summary for a posting that stated only bonus/equity/other
 * components and no base figure. Percentages stay percentages, amounts
 * keep their stated currency/period, unquantified components say so, and
 * the missing base is named instead of implying a total package.
 */
export function statedComponentSummary(salary: Salary): string | null {
  const stated = (salary.components ?? []).filter(
    (c) => c.min !== null || c.max !== null || Boolean(c.raw?.trim()),
  );
  if (!stated.length) return null;
  const names = { base: 'Base', bonus: 'Bonus', equity: 'Equity', other: 'Other compensation' };
  const parts = stated.map((c) => {
    if (c.min === null && c.max === null) {
      return `${names[c.kind]} stated${c.raw?.trim() ? ` (${c.raw.trim()})` : ''}, amount not stated`;
    }
    const range =
      c.min !== null && c.max !== null && c.min !== c.max
        ? `${Math.min(c.min, c.max)}–${Math.max(c.min, c.max)}`
        : String(c.max ?? c.min);
    if (c.unit === 'percent') return `${names[c.kind]}: ${range}%`;
    return `${names[c.kind]}: ${range}${c.currency ? ` ${c.currency}` : ''}${
      c.period ? ` per ${c.period}` : ' (pay period not stated)'
    }`;
  });
  const hasBase = stated.some((c) => c.kind === 'base');
  return hasBase ? parts.join(' · ') : `${parts.join(' · ')} · base salary not disclosed`;
}

/**
 * Salary label with source attribution (items 15.01/15.04). Employer-disclosed
 * figures always name their source; undisclosed salary is labelled as such
 * and never estimated or attributed to an employer. A blank source label is
 * treated as unknown rather than invented.
 */
export function formatSalaryLabel(salary: Salary, sourceLabel?: string | null): string {
  if (!salaryDisclosed(salary)) return 'Salary not disclosed';
  const source = sourceLabel?.trim();
  return source
    ? `${formatSalary(salary)} · Source: ${source} (employer-disclosed)`
    : `${formatSalary(salary)} · Source not recorded`;
}

/* -------------------------------------------------------------------------- */
/* Display                                                                    */
/* -------------------------------------------------------------------------- */

/** Render a 0..1 score as a whole-number percentage. */
export function formatScore(score: number): string {
  return `${Math.round(score * 100)}%`;
}

/** "3d ago" / "2h ago" / "Just now". Empty string when the date is unknown. */
export function formatRelativeDate(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffMs = now - ts;
  if (diffMs < 0) return 'Just now';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

/** Whole days since `iso`, or null when unparseable. */
export function daysSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  return Math.max(0, Math.floor((now - ts) / 86_400_000));
}

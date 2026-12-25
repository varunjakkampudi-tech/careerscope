/**
 * Compensation evidence helpers (Stage 15: 15.03, 15.05, 15.11, 15.12).
 * Honest-data rules: undisclosed stays undisclosed, no FX conversion without a
 * dated rate source, no benchmark is fabricated from postings.
 */
import type { Salary } from './schemas.js';

export interface CompensationComponent {
  kind: 'base' | 'bonus' | 'equity' | 'other';
  min: number | null;
  max: number | null;
  currency: string | null;
  period: 'year' | 'month' | 'week' | 'day' | 'hour' | null;
  /** 'percent' for a stated percentage (for example equity); absent means a currency amount. */
  unit?: 'currency' | 'percent';
  /** Verbatim source wording, preserved for display. */
  raw?: string | null;
}
/**
 * Batch 133 — a posting that states only bonus/equity components (no base
 * figure, no raw salary wording) has still disclosed compensation. It must
 * never read as "not disclosed", and its components are never converted
 * into a base salary or summed with one.
 */
/** A bound that can be believed: finite and not negative. Anything else is unknown, not pay. */
function statedBound(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value) && value >= 0;
}

export function hasStatedComponent(salary: Salary): boolean {
  return (salary.components ?? []).some(
    (c) => statedBound(c.min) || statedBound(c.max) || Boolean(c.raw?.trim()),
  );
}

/** True when the source stated any compensation: base figure, wording, or components. */
export function salaryDisclosed(salary: Salary): boolean {
  return (
    statedBound(salary.annualMin) ||
    statedBound(salary.annualMax) ||
    statedBound(salary.min) ||
    statedBound(salary.max) ||
    Boolean(salary.raw?.trim()) ||
    hasStatedComponent(salary)
  );
}

const ANNUAL_FACTOR = { year: 1, month: 12, week: 52, day: 260, hour: 2080 } as const;

/** 15.03 — annualised breakdown; components without a period stay un-annualised (unknown). */
export function compensationBreakdown(components: CompensationComponent[]) {
  const rows = components.map((c) => {
    // A stated percentage is quantified as a percentage only: it is never
    // annualised, never treated as currency and never summed into a total.
    const percent = c.unit === 'percent';
    const factor = !percent && c.period ? ANNUAL_FACTOR[c.period] : null;
    // Invalid bounds (negative, non-finite) are unknown, never summed or
    // displayed as pay; reversed bounds are ordered, as at ingestion.
    let min = statedBound(c.min) ? c.min : null;
    let max = statedBound(c.max) ? c.max : null;
    if (min !== null && max !== null && min > max) [min, max] = [max, min];
    // An annualised bound that overflows is unknown, never Infinity: a
    // finite-but-absurd hourly figure used to produce a "known" infinite
    // total that then met every expectation in scoring.
    const annualised = (value: number | null): number | null => {
      if (factor === null || value === null) return null;
      const annual = value * factor;
      return Number.isFinite(annual) ? annual : null;
    };
    return {
      ...c,
      min,
      max,
      percent,
      quantified: min !== null || max !== null,
      annualMin: annualised(min),
      annualMax: annualised(max),
    };
  });
  // Total only when every component is a currency amount in one known, shared
  // currency; an unknown-currency component is never summed into a known one.
  // Each total bound is summed only when every component states that bound:
  // a one-sided component leaves the other total bound null, never copied
  // from the stated side.
  const currencyOf = (r: (typeof rows)[number]) => r.currency?.trim().toUpperCase() || null;
  const currencies = new Set(rows.map(currencyOf).filter(Boolean));
  // Duplicate kinds (two base figures from merged copies / multi-tier
  // listings) are alternatives, never additive: summing them invents pay.
  const kinds = rows.filter((r) => !r.percent).map((r) => r.kind);
  const summable =
    rows.length > 0 &&
    currencies.size === 1 &&
    new Set(kinds).size === kinds.length &&
    rows.every((r) => !r.percent && currencyOf(r) !== null);
  const sum = (key: 'annualMin' | 'annualMax'): number | null => {
    if (!summable || !rows.every((r) => r[key] !== null)) return null;
    const total = rows.reduce((acc, r) => acc + r[key]!, 0);
    return Number.isFinite(total) ? total : null;
  };
  const totalAnnualMin = sum('annualMin');
  const totalAnnualMax = sum('annualMax');
  return {
    rows,
    currency:
      currencies.size === 1 && rows.every((r) => r.percent || currencyOf(r) !== null)
        ? [...currencies][0]!
        : null,
    totalAnnualMin,
    totalAnnualMax,
    // The total range is known only when both bounds are determined.
    totalKnown: totalAnnualMin !== null && totalAnnualMax !== null,
  };
}

export interface CompensationBreakdownLabels {
  base: string;
  bonus: string;
  equity: string;
  other: string;
  notQuantified: string;
  perYear: string;
  total: string;
}

/**
 * 15.03 — one display line for the stated components, in the caller's
 * language. Ranges stay ranges, a stated percentage stays a percentage, an
 * unquantified component says so instead of borrowing another figure, and a
 * total appears only when compensationBreakdown could sum every component
 * in one currency without inventing precision.
 */
export function compensationBreakdownLabel(
  components: CompensationComponent[],
  labels: CompensationBreakdownLabels,
): string {
  const breakdown = compensationBreakdown(components);
  const range = (min: number | null, max: number | null): string | null => {
    if (min === null && max === null) return null;
    if (min !== null && max !== null && min !== max) return `${min}–${max}`;
    return String(max ?? min);
  };
  const parts = breakdown.rows.map((row) => {
    const label = labels[row.kind];
    if (!row.quantified) {
      return `${label}: ${labels.notQuantified}${row.raw?.trim() ? ` (${row.raw.trim()})` : ''}`;
    }
    if (row.percent) return `${label}: ${range(row.min, row.max)}%`;
    const annual = range(row.annualMin, row.annualMax);
    if (annual !== null) {
      return `${label}: ${annual}${row.currency ? ` ${row.currency}` : ''} ${labels.perYear}`;
    }
    return `${label}: ${range(row.min, row.max)}${row.currency ? ` ${row.currency}` : ''}`;
  });
  if (breakdown.totalKnown && breakdown.rows.length > 1) {
    parts.push(
      `${labels.total}: ${range(breakdown.totalAnnualMin, breakdown.totalAnnualMax)}${
        breakdown.currency ? ` ${breakdown.currency}` : ''
      } ${labels.perYear}`,
    );
  }
  return parts.join(' · ');
}

/** 15.05 — salary freshness/confidence from when the figure was last observed. */
export function salaryFreshness(
  salary: Salary,
  observedAt: string | null | undefined,
  now = Date.now(),
): {
  disclosed: boolean;
  ageDays: number | null;
  confidence: 'current' | 'ageing' | 'stale' | 'unknown';
  label: string;
} {
  const disclosed = salaryDisclosed(salary);
  if (!disclosed)
    return { disclosed, ageDays: null, confidence: 'unknown', label: 'Salary not disclosed' };
  const ts = observedAt ? Date.parse(observedAt) : NaN;
  // A future observation date is a recording error, never "seen today".
  if (Number.isNaN(ts) || ts > now) {
    return {
      disclosed,
      ageDays: null,
      confidence: 'unknown',
      label: Number.isNaN(ts)
        ? 'Employer-disclosed; observation date not recorded'
        : 'Employer-disclosed; observation date is in the future',
    };
  }
  const ageDays = Math.max(0, Math.floor((now - ts) / 86_400_000));
  const confidence = ageDays <= 30 ? 'current' : ageDays <= 90 ? 'ageing' : 'stale';
  const label =
    confidence === 'current'
      ? `Employer-disclosed, seen ${ageDays === 0 ? 'today' : `${ageDays}d ago`}`
      : confidence === 'ageing'
        ? `Employer-disclosed, last seen ${ageDays}d ago — may have changed`
        : `Employer-disclosed, last seen ${ageDays}d ago — treat as stale`;
  return { disclosed, ageDays, confidence, label };
}

/** 15.11 — aggregate missing skills across postings; counts only, no invented learning path. */
export function skillGapSummary(
  postings: { missingSkills?: string[] }[],
  limit = 10,
): { skill: string; postings: number; share: number }[] {
  const counts = new Map<string, { skill: string; postings: number }>();
  for (const posting of postings) {
    // De-duplicate case-insensitively within a posting ("React"/"react" is one
    // posting missing React), so a skill's share can never exceed 1. The
    // first-seen casing is the display name.
    const seen = new Set<string>();
    for (const raw of (posting.missingSkills ?? []).map((s) => s.trim()).filter(Boolean)) {
      const key = raw.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key) ?? { skill: raw, postings: 0 };
      entry.postings += 1;
      counts.set(key, entry);
    }
  }
  const total = postings.length;
  return [...counts.values()]
    .sort((a, b) => b.postings - a.postings || a.skill.localeCompare(b.skill))
    .slice(0, Math.max(0, limit))
    .map((e) => ({ ...e, share: total ? e.postings / total : 0 }));
}

/** 15.12 — candidate's own funnel + disclosed-salary coverage; no market claims. */
export function careerInsights(input: {
  applications: { status: string }[];
  postings: { salary: Salary }[];
}) {
  const byStatus: Record<string, number> = {};
  for (const a of input.applications) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
  // Component-only disclosure (for example equity with no base figure)
  // counts as disclosed coverage, but never enters the annual median.
  const disclosed = input.postings.filter((p) => salaryDisclosed(p.salary));
  // A usable annual figure needs a positive bound and, when both bounds are
  // stated, a non-reversed range — the same rule as the salary benchmark
  // summary. A zero, negative or reversed figure is disclosed coverage, but
  // it must never enter (or drag) the median.
  const annualValue = (p: { salary: Salary }): number | null => {
    const min =
      statedBound(p.salary.annualMin) && p.salary.annualMin > 0 ? p.salary.annualMin : null;
    const max =
      statedBound(p.salary.annualMax) && p.salary.annualMax > 0 ? p.salary.annualMax : null;
    if (min !== null && max !== null) return min <= max ? min + (max - min) / 2 : null;
    return min ?? max;
  };
  const annualPostings = disclosed.filter((p) => annualValue(p) !== null);
  const currencies = [
    ...new Set(
      annualPostings
        .map((p) => p.salary.currency?.trim().toUpperCase() || null)
        .filter((c): c is string => c !== null),
    ),
  ];
  // Median only within a single named currency; cross-currency figures are
  // never merged, and a posting whose currency is unknown is never counted
  // as if it were in the named currency.
  const annual =
    currencies.length === 1
      ? annualPostings
          .filter((p) => p.salary.currency?.trim().toUpperCase() === currencies[0])
          .map(annualValue)
          .filter((v): v is number => v !== null)
          .sort((a, b) => a - b)
      : [];
  const medianAnnualDisclosed = annual.length
    ? annual.length % 2
      ? annual[(annual.length - 1) / 2]!
      : annual[annual.length / 2 - 1]! +
        (annual[annual.length / 2]! - annual[annual.length / 2 - 1]!) / 2
    : null;
  return {
    applicationsByStatus: byStatus,
    totalApplications: input.applications.length,
    postingsSeen: input.postings.length,
    salaryDisclosedPostings: disclosed.length,
    salaryDisclosureShare: input.postings.length ? disclosed.length / input.postings.length : 0,
    medianAnnualDisclosed,
    medianCurrency: medianAnnualDisclosed !== null ? currencies[0]! : null,
    note: 'Based only on postings and applications in your workspace — not a market benchmark.',
  };
}

/**
 * Benefits a posting explicitly states (Stage 7.07). Detection only: benefits
 * are named in match evidence and never assigned a money value, because a
 * posting that says "health insurance" does not state what it is worth to
 * this candidate. Whole-phrase matching keeps prose mentions honest.
 */
const BENEFIT_PHRASES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['health insurance', ['health insurance', 'medical insurance', 'mediclaim']],
  ['provident fund', ['provident fund', 'epf', 'pf contribution']],
  ['gratuity', ['gratuity']],
  ['paid leave', ['paid leave', 'paid time off', 'pto', 'annual leave']],
  ['parental leave', ['parental leave', 'maternity leave', 'paternity leave']],
  ['retirement plan', ['retirement plan', '401(k)', 'pension']],
  ['learning budget', ['learning budget', 'training budget', 'education allowance', 'l&d budget']],
  ['remote allowance', ['remote allowance', 'work from home allowance', 'home office allowance']],
  ['wellness support', ['wellness', 'mental health support', 'gym membership']],
  ['meal benefit', ['meal allowance', 'food allowance', 'free meals', 'meal card']],
  ['transport benefit', ['transport allowance', 'cab facility', 'shuttle']],
  ['insurance cover', ['life insurance', 'term insurance', 'accidental insurance']],
];

/**
 * A denied benefit is not a stated benefit: "no health insurance", "paid
 * leave is not provided", "without gratuity" name the benefit to rule it
 * out. The guard is per occurrence, so a denial in one sentence does not
 * erase a genuine statement of the same benefit elsewhere.
 */
const BENEFIT_WORDS = new Set(
  BENEFIT_PHRASES.flatMap(([, phrases]) => phrases.flatMap((phrase) => phrase.split(/[\s&]+/))),
);

function benefitOccurrenceStated(value: string, at: number, length: number): boolean {
  // The negation window never crosses a sentence boundary (kept as '|'
  // by statedBenefits): "No experience required. Health insurance
  // provided." denied the insurance because the previous sentence's "no"
  // sat within the window. Within one clause the window spans a denied
  // list: "no health insurance or gratuity" denies both, and so does the
  // comma form "no health insurance, gratuity or paid leave" — a comma
  // used to end the denial, leaking every later list item as stated.
  // A comma after a negation about something else ("no experience
  // required, health insurance provided") still breaks the denial: only
  // a list of benefit names carries it across the comma.
  const window = value.slice(Math.max(0, at - 90), at);
  const before = window
    .slice(window.lastIndexOf('|') + 1)
    .replace(/\bnot only\b/g, ' ')
    .replace(/\bno (?:cost|charge)\b/g, 'free');
  const negations = [
    ...before.matchAll(/\b(?:no|not|never|without|none|does not|do not|isn t|aren t|no longer)\b/g),
  ];
  for (const negation of negations) {
    const between = before.slice(negation.index + negation[0].length);
    const words = between.split(/[^a-z0-9()]+/).filter(Boolean);
    const benefitListOnly = words.every(
      (word) => BENEFIT_WORDS.has(word) || word === 'and' || word === 'or',
    );
    if (benefitListOnly) return false;
    if (!between.includes(',') && words.length <= 4) return false;
  }
  const after = value.slice(at + length, at + length + 40);
  return !/^\s*[|,]?\s*(?:is|are|was|were)?\s*(?:not|never|n t)\s+(?:provided|offered|included|available|applicable|given)\b/.test(
    after,
  );
}

/** Benefit labels explicitly stated in `text`, in catalogue order, de-duplicated. */
export function statedBenefits(text: string): string[] {
  // Sentence boundaries survive normalisation as '|' so a negation in
  // one sentence cannot reach a benefit stated in the next (see above).
  // Commas survive as ',' because they separate list items, and a denied
  // list is denied across its commas.
  const value = ` ${text
    .toLowerCase()
    .replace(/[.!?;\n]+/g, ' | ')
    .replace(/,/g, ' , ')
    .replace(/[^a-z0-9()&|,]+/g, ' ')} `;
  const found: string[] = [];
  for (const [label, phrases] of BENEFIT_PHRASES) {
    const stated = phrases.some((phrase) => {
      const name = phrase
        .toLowerCase()
        .replace(/[^a-z0-9()&]+/g, ' ')
        .trim();
      for (const needle of [` ${name} `, ` ${name}s `, ` ${name} ,`, ` ${name}s ,`]) {
        let at = value.indexOf(needle);
        while (at !== -1) {
          if (benefitOccurrenceStated(value, at + 1, name.length)) return true;
          at = value.indexOf(needle, at + 1);
        }
      }
      return false;
    });
    if (stated) found.push(label);
  }
  return found;
}

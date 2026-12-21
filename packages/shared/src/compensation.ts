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
export function hasStatedComponent(salary: Salary): boolean {
  return (salary.components ?? []).some(
    (c) => c.min !== null || c.max !== null || Boolean(c.raw?.trim()),
  );
}

/** True when the source stated any compensation: base figure, wording, or components. */
export function salaryDisclosed(salary: Salary): boolean {
  return (
    salary.annualMin !== null ||
    salary.annualMax !== null ||
    salary.min !== null ||
    salary.max !== null ||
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
    return {
      ...c,
      percent,
      quantified: c.min !== null || c.max !== null,
      annualMin: factor !== null && c.min !== null ? c.min * factor : null,
      annualMax: factor !== null && c.max !== null ? c.max * factor : null,
    };
  });
  // Total only when every component shares one currency and is annualisable;
  // otherwise a summed figure would invent precision.
  const currencies = new Set(rows.map((r) => r.currency?.toUpperCase()).filter(Boolean));
  const complete =
    rows.length > 0 &&
    currencies.size === 1 &&
    rows.every((r) => !r.percent && (r.annualMin !== null || r.annualMax !== null));
  const sum = (key: 'annualMin' | 'annualMax') =>
    complete
      ? rows.reduce(
          (total, r) => total + (r[key] ?? r[key === 'annualMin' ? 'annualMax' : 'annualMin'] ?? 0),
          0,
        )
      : null;
  return {
    rows,
    currency: currencies.size === 1 ? [...currencies][0]! : null,
    totalAnnualMin: sum('annualMin'),
    totalAnnualMax: sum('annualMax'),
    totalKnown: complete,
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
  if (Number.isNaN(ts)) {
    return {
      disclosed,
      ageDays: null,
      confidence: 'unknown',
      label: 'Employer-disclosed; observation date not recorded',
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
    for (const raw of new Set((posting.missingSkills ?? []).map((s) => s.trim()).filter(Boolean))) {
      const key = raw.toLowerCase();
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
  const annualPostings = disclosed.filter(
    (p) => p.salary.annualMin !== null || p.salary.annualMax !== null,
  );
  const currencies = [
    ...new Set(annualPostings.map((p) => p.salary.currency?.toUpperCase()).filter(Boolean)),
  ];
  // Median only within a single currency; cross-currency figures are never merged.
  const annual =
    currencies.length === 1
      ? annualPostings
          .map((p) => p.salary.annualMax ?? p.salary.annualMin)
          .filter((v): v is number => v !== null)
          .sort((a, b) => a - b)
      : [];
  const medianAnnualDisclosed = annual.length
    ? annual.length % 2
      ? annual[(annual.length - 1) / 2]!
      : (annual[annual.length / 2 - 1]! + annual[annual.length / 2]!) / 2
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

/** Benefit labels explicitly stated in `text`, in catalogue order, de-duplicated. */
export function statedBenefits(text: string): string[] {
  const value = ` ${text.toLowerCase().replace(/[^a-z0-9()&]+/g, ' ')} `;
  const found: string[] = [];
  for (const [label, phrases] of BENEFIT_PHRASES) {
    if (
      phrases.some((phrase) => {
        const name = phrase
          .toLowerCase()
          .replace(/[^a-z0-9()&]+/g, ' ')
          .trim();
        return value.includes(` ${name} `) || value.includes(` ${name}s `);
      })
    )
      found.push(label);
  }
  return found;
}

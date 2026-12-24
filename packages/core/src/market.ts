/**
 * Read-only market evidence from the user's own job sightings and saved leads: reposts, how long a
 * role has been open, and stalled applications. Reads tables written by `Database.settle` and `leads.ts`.
 */

import type { Pool } from 'pg';

import { planApplicationFollowUps } from './application-follow-up.js';

// The product argument for this file.
//
// A job board is paid by the employer, so it will never tell you that a role has
// been open for four months, that you have seen it in six consecutive searches,
// or that the company quietly refreshed the date to make it look new. None of
// that requires inference or a model -- it falls out of recording what was
// actually seen, run after run.
//
// Every value returned here is an observation. The word "ghost" does not appear
// in a response: signals are stated as facts and the reader draws the
// conclusion. Calling a real job fake is a worse failure than staying quiet.

export type MarketSignal =
  'reposted' | 'long_open' | 'persistent' | 'recently_posted' | 'first_sighting';

/** What was observed for one posting. `daysOpen` is null when no posted date was ever seen. */
export interface PostingEvidence {
  fingerprint: string;
  title: string;
  company: string;
  sightings: number;
  repostCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  firstPostedAt: string | null;
  daysOpen: number | null;
  daysTracked: number;
  signals: MarketSignal[];
}

// Thresholds are named rather than inlined so the meaning is reviewable. They
// are judgement calls, not measurements, and they are the first thing that
// should be challenged with real data.
const longOpenDays = 45;
const persistentSightings = 4;
const persistentSpanDays = 21;
const recentlyPostedDays = 7;

/** Derives signals from counts and the named thresholds above. */
function classify(row: {
  sightings: number;
  repostCount: number;
  daysOpen: number | null;
  daysTracked: number;
}): MarketSignal[] {
  const signals: MarketSignal[] = [];
  if (row.repostCount > 0) signals.push('reposted');
  if (row.daysOpen !== null && row.daysOpen >= longOpenDays) signals.push('long_open');
  if (row.sightings >= persistentSightings && row.daysTracked >= persistentSpanDays) {
    signals.push('persistent');
  }
  // A future posted date is a source error, not a fresh posting.
  if (row.daysOpen !== null && row.daysOpen >= 0 && row.daysOpen <= recentlyPostedDays)
    signals.push('recently_posted');
  if (row.sightings === 1) signals.push('first_sighting');
  return signals;
}

/** Upper bound for any caller-supplied page size. */
const maximumPageSize = 200;

/** Coerces a requested limit to 1..200, using `fallback` for missing or invalid input. */
function bounded(requested: unknown, fallback = 50) {
  const value = Number(requested);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.floor(value), maximumPageSize);
}

/** Read queries over `job_sightings` and `saved_leads`, always filtered by `owner_id`. */
export class MarketRepository {
  constructor(private readonly pool: Pool) {}

  // SELECT list shared by the posting queries; `daysOpen` and `daysTracked` are whole days computed in SQL.
  private static readonly projection = `
    fingerprint, title, company, sightings, repost_count AS "repostCount",
    first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt",
    first_posted_at AS "firstPostedAt",
    CASE WHEN first_posted_at IS NULL THEN NULL
         ELSE floor(extract(epoch FROM now() - first_posted_at) / 86400)::int END AS "daysOpen",
    floor(extract(epoch FROM last_seen_at - first_seen_at) / 86400)::int AS "daysTracked"`;

  /** Evidence for one posting by fingerprint, or null if the user never saw it. */
  async posting(ownerId: string, fingerprint: string): Promise<PostingEvidence | null> {
    const { rows } = await this.pool.query(
      `SELECT ${MarketRepository.projection} FROM job_sightings
       WHERE owner_id = $1 AND fingerprint = $2
         AND NOT EXISTS (
           SELECT 1 FROM moderated_subjects hidden
           WHERE hidden.subject_type = 'job' AND hidden.subject_id = job_sightings.fingerprint
         )`,
      [ownerId, fingerprint],
    );
    const row = rows[0];
    return row ? { ...row, signals: classify(row) } : null;
  }

  // Ordered by how long the role has been open, because that is the question a
  // candidate is actually asking: am I wasting my time on this one?
  async stalePostings(ownerId: string, options: { limit?: unknown } = {}) {
    const { rows } = await this.pool.query(
      `SELECT ${MarketRepository.projection} FROM job_sightings
       WHERE owner_id = $1
         AND NOT EXISTS (
           SELECT 1 FROM moderated_subjects hidden
           WHERE hidden.subject_type = 'job' AND hidden.subject_id = job_sightings.fingerprint
         )
         AND (repost_count > 0
              OR (first_posted_at IS NOT NULL AND first_posted_at < now() - ($2 || ' days')::interval)
              OR (sightings >= $3 AND last_seen_at - first_seen_at >= ($4 || ' days')::interval))
       ORDER BY first_posted_at ASC NULLS LAST, sightings DESC
       LIMIT $5`,
      [ownerId, longOpenDays, persistentSightings, persistentSpanDays, bounded(options.limit)],
    );
    return rows.map((row) => ({ ...row, signals: classify(row) }));
  }

  // Which companies keep the same roles open longest. Useful before spending an
  // evening on a cover letter.
  async companies(ownerId: string, options: { limit?: unknown } = {}) {
    const { rows } = await this.pool.query(
      `SELECT company,
              count(*)::int AS postings,
              sum(repost_count)::int AS reposts,
              max(sightings)::int AS "mostSightings",
              floor(avg(CASE WHEN first_posted_at IS NULL THEN NULL
                        ELSE extract(epoch FROM now() - first_posted_at) / 86400 END))::int
                AS "averageDaysOpen",
              max(last_seen_at) AS "lastSeenAt"
       FROM job_sightings WHERE owner_id = $1
         AND NOT EXISTS (
           SELECT 1 FROM moderated_subjects hidden
           WHERE hidden.subject_type = 'job' AND hidden.subject_id = job_sightings.fingerprint
         )
       GROUP BY company
       HAVING count(*) > 1
       ORDER BY sum(repost_count) DESC, count(*) DESC
       LIMIT $2`,
      [ownerId, bounded(options.limit, 25)],
    );
    return rows;
  }

  // A pipeline view that answers "what have I stopped touching", which is the
  // failure mode of every job search: applications quietly going cold.
  async pipeline(ownerId: string) {
    const { rows } = await this.pool.query(
      `SELECT status,
              count(*)::int AS count,
              floor(extract(epoch FROM now() - min(status_changed_at)) / 86400)::int AS "oldestDays",
              count(*) FILTER (
                WHERE status_changed_at < now() - interval '21 days'
              )::int AS "stalled"
       FROM saved_leads WHERE owner_id = $1
       GROUP BY status ORDER BY status`,
      [ownerId],
    );
    const active = rows.filter((row) => !['archived', 'rejected'].includes(row.status));
    return {
      stages: rows,
      // Deliberately excludes archived and rejected: those are finished, not
      // neglected, and counting them as stalled would train the user to ignore
      // the number.
      stalledActive: active.reduce((total, row) => total + row.stalled, 0),
    };
  }

  /**
   * Application analytics aggregate (9.13) over the owner's own leads:
   * funnel counts, recorded-response fraction, median days in current
   * status, coverage and follow-up thresholds. Descriptive only.
   */
  async analytics(ownerId: string) {
    const { rows } = await this.pool.query<{
      id: string;
      title: string | null;
      company: string | null;
      status: string;
      statusChangedAt: Date | string | null;
      acknowledged: boolean;
      nextInterviewAt: Date | string | null;
      feedbackFollowUpAt: Date | string | null;
    }>(
      `SELECT lead.id::text AS id,
              lead.data ->> 'title' AS title,
              lead.data ->> 'company' AS company,
              lead.status,
              lead.status_changed_at AS "statusChangedAt",
              EXISTS (
                SELECT 1 FROM employer_application_acknowledgements ack
                WHERE ack.owner_id = lead.owner_id AND ack.lead_id = lead.id
              ) AS acknowledged,
              (SELECT min(round.starts_at) FROM interview_rounds round
               WHERE round.owner_id = lead.owner_id AND round.lead_id = lead.id
                 AND round.status = 'scheduled' AND round.starts_at > now()
              ) AS "nextInterviewAt",
              -- Earliest governing feedback date in the current status
              -- period only: a stale date from before the status began must
              -- not mask a later governing one (the planner would discard
              -- the stale date and fall back to the generic threshold).
              (SELECT round.feedback_follow_up_at FROM interview_rounds round
               WHERE round.owner_id = lead.owner_id AND round.lead_id = lead.id
                 AND round.status <> 'cancelled'
                 AND round.feedback_follow_up_at >= lead.status_changed_at
               ORDER BY round.feedback_follow_up_at ASC, round.id ASC LIMIT 1
              ) AS "feedbackFollowUpAt"
       FROM saved_leads lead WHERE lead.owner_id = $1`,
      [ownerId],
    );
    return summarizeApplicationAnalytics(rows);
  }

  /**
   * Workspace-only trend series (15.13) over the owner's own sightings.
   * No other user's data and no external market data is read; weeks with
   * no sightings are explicit zeros, never interpolated.
   */
  async trends(ownerId: string, options: { weeks?: unknown } = {}) {
    const { rows } = await this.pool.query<{
      company: string;
      firstSeenAt: Date | string;
      lastSeenAt: Date | string;
      sightings: number;
      repostCount: number;
    }>(
      `SELECT company, first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt",
              sightings, repost_count AS "repostCount"
       FROM job_sightings
       WHERE owner_id = $1
         AND NOT EXISTS (
           SELECT 1 FROM moderated_subjects hidden
           WHERE hidden.subject_type = 'job' AND hidden.subject_id = job_sightings.fingerprint
         )`,
      [ownerId],
    );
    return summarizeMarketTrends(rows, options.weeks);
  }

  /**
   * Workspace-only salary summary (15.09) over the caller's own saved
   * leads and postings their own searches collected. `job_sightings`
   * stores no salary, so the salary-bearing own records are
   * `saved_leads.data.salary` and `search_jobs.data.salary`; both are
   * filtered by `owner_id`, deduplicated by fingerprint in the pure
   * summariser (saved lead first, then newest search run), and
   * moderated postings are excluded like the other market reads.
   */
  async salaryBenchmarks(ownerId: string) {
    const { rows } = await this.pool.query<{
      fingerprint: string;
      salary: unknown;
      totalRows: string;
    }>(
      `SELECT fingerprint, salary, count(*) OVER ()::text AS "totalRows" FROM (
         SELECT lead.fingerprint, lead.data->'salary' AS salary, 0 AS priority,
                lead.updated_at AS seen_at
         FROM saved_leads lead WHERE lead.owner_id = $1
         UNION ALL
         SELECT job.fingerprint, job.data->'salary' AS salary, 1 AS priority,
                run.created_at AS seen_at
         FROM search_jobs job
         JOIN search_runs run ON run.id = job.run_id AND run.owner_id = job.owner_id
         WHERE job.owner_id = $1
       ) own
       WHERE NOT EXISTS (
         SELECT 1 FROM moderated_subjects hidden
         WHERE hidden.subject_type = 'job' AND hidden.subject_id = own.fingerprint
       )
       ORDER BY priority ASC, seen_at DESC
       LIMIT 5000`,
      [ownerId],
    );
    return summarizeSalaryBenchmarks(rows, {
      sampledRows: rows.length,
      totalRows: Number(rows[0]?.totalRows ?? 0),
    });
  }

  /** Active leads whose status has not changed for `days` (default 21, 1 to 365), oldest first. */
  async stalled(ownerId: string, options: { days?: unknown; limit?: unknown } = {}) {
    const days = Math.min(Math.max(Number(options.days) || 21, 1), 365);
    const { rows } = await this.pool.query(
      `SELECT id, fingerprint, status, notes <> '' AS "hasNotes",
              status_changed_at AS "statusChangedAt",
              floor(extract(epoch FROM now() - status_changed_at) / 86400)::int AS "daysSinceChange",
              data ->> 'title' AS title, data ->> 'company' AS company
       FROM saved_leads
       WHERE owner_id = $1
         AND status NOT IN ('archived', 'rejected')
         AND status_changed_at < now() - ($2 || ' days')::interval
       ORDER BY status_changed_at ASC
       LIMIT $3`,
      [ownerId, days, bounded(options.limit)],
    );
    return rows;
  }
}

export interface ApplicationAnalyticsRow {
  id?: string | null;
  title?: string | null;
  company?: string | null;
  status: string;
  statusChangedAt: Date | string | null;
  acknowledged: boolean;
  /** Earliest future scheduled interview; feeds the follow-up planner. */
  nextInterviewAt?: Date | string | null;
  /** Earliest governing candidate-recorded feedback follow-up date in this status period. */
  feedbackFollowUpAt?: Date | string | null;
}

/**
 * Pure analytics summary (9.13). Response fraction counts only recorded
 * employer acknowledgements over leads that reached an application status;
 * unrecorded outcomes stay unknown and are never counted as rejections.
 * Median is over active leads (saved/applied/interviewing/offer).
 */
export function summarizeApplicationAnalytics(
  rows: readonly ApplicationAnalyticsRow[],
  now: number = Date.now(),
) {
  const statuses = [
    'saved',
    'applied',
    'interviewing',
    'offer',
    'rejected',
    'withdrawn',
    'archived',
  ];
  const funnel = statuses.map((status) => ({
    status,
    count: rows.filter((row) => row.status === status).length,
  }));
  const applicationRows = rows.filter((row) =>
    ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'].includes(row.status),
  );
  const acknowledged = applicationRows.filter((row) => row.acknowledged).length;
  const daysInStatus = rows
    .filter((row) => ['saved', 'applied', 'interviewing', 'offer'].includes(row.status))
    .map((row) =>
      row.statusChangedAt ? (now - new Date(row.statusChangedAt).getTime()) / 86_400_000 : null,
    )
    .filter((days): days is number => days !== null && Number.isFinite(days) && days >= 0)
    .sort((a, b) => a - b);
  const median =
    daysInStatus.length === 0
      ? null
      : daysInStatus.length % 2 === 1
        ? daysInStatus[(daysInStatus.length - 1) / 2]!
        : (daysInStatus[daysInStatus.length / 2 - 1]! + daysInStatus[daysInStatus.length / 2]!) / 2;
  const withStatusChangedAt = rows.filter((row) => row.statusChangedAt !== null).length;
  const stalled = rows.filter((row) => {
    if (!row.statusChangedAt) return false;
    const days = (now - new Date(row.statusChangedAt).getTime()) / 86_400_000;
    return (
      (row.status === 'saved' && days >= 7) ||
      (['applied', 'interviewing'].includes(row.status) && days >= 14)
    );
  }).length;
  return {
    total: rows.length,
    funnel,
    response: {
      acknowledged,
      denominator: applicationRows.length,
      fraction: applicationRows.length === 0 ? null : acknowledged / applicationRows.length,
    },
    medianDaysInCurrentStatus: median === null ? null : Math.round(median * 10) / 10,
    coverage: {
      withStatusChangedAt,
      total: rows.length,
      fraction: rows.length === 0 ? null : withStatusChangedAt / rows.length,
    },
    stalled,
    thresholds: { savedDays: 7, appliedInterviewingDays: 14 },
    // Dated, prioritised next actions (9.10) behind the stalled count;
    // offers also appear here after 3 days, so totalDue can exceed stalled.
    followUps: planApplicationFollowUps(rows, now),
  };
}

export interface MarketTrendRow {
  company: string;
  firstSeenAt: Date | string;
  lastSeenAt: Date | string;
  sightings: number;
  repostCount: number;
}

const DAY_MS = 86_400_000;

/** Monday 00:00 UTC of the week containing `time`. */
function weekStartUtc(time: number): number {
  const date = new Date(time);
  const monday = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return monday - ((date.getUTCDay() + 6) % 7) * DAY_MS;
}

/**
 * Pure weekly trend summary (15.13) from the candidate's own sightings only.
 * `newPostings` counts postings first seen that week, `newCompanies` the
 * distinct companies among them, `lastSeenPostings` postings whose most
 * recent sighting fell that week (a posting seen again later moves to the
 * later week — earlier weeks are never rewritten as if still active), and
 * `cumulativePostings` every posting first seen up to that week's end,
 * including before the window. Repost counts are cumulative observations
 * with no per-week date, so they are reported only as a total, never
 * attributed to a week. Invalid dates are excluded and counted.
 */
export function summarizeMarketTrends(
  rows: readonly MarketTrendRow[],
  requestedWeeks: unknown = 12,
  now: number = Date.now(),
) {
  const parsed = Number(requestedWeeks);
  const windowWeeks =
    Number.isFinite(parsed) && parsed > 0 ? Math.min(Math.max(Math.floor(parsed), 4), 26) : 12;
  const currentWeek = weekStartUtc(now);
  const firstWeek = currentWeek - (windowWeeks - 1) * 7 * DAY_MS;
  const weeks = Array.from({ length: windowWeeks }, (_, index) => ({
    weekStart: new Date(firstWeek + index * 7 * DAY_MS).toISOString(),
    newPostings: 0,
    companies: new Set<string>(),
    lastSeenPostings: 0,
    cumulativePostings: 0,
  }));
  let beforeWindow = 0;
  let excludedInvalid = 0;
  let sightings = 0;
  let reposts = 0;
  const companies = new Set<string>();
  let earliest: number | null = null;
  let latest: number | null = null;
  for (const row of rows) {
    const first = new Date(row.firstSeenAt).getTime();
    const last = new Date(row.lastSeenAt).getTime();
    if (!Number.isFinite(first) || !Number.isFinite(last)) {
      excludedInvalid += 1;
      continue;
    }
    companies.add(row.company);
    sightings += Math.max(0, row.sightings || 0);
    reposts += Math.max(0, row.repostCount || 0);
    earliest = earliest === null ? first : Math.min(earliest, first);
    latest = latest === null ? last : Math.max(latest, last);
    const firstIndex = Math.floor((weekStartUtc(first) - firstWeek) / (7 * DAY_MS));
    if (firstIndex < 0) beforeWindow += 1;
    else if (firstIndex < windowWeeks) {
      weeks[firstIndex]!.newPostings += 1;
      weeks[firstIndex]!.companies.add(row.company);
    }
    const lastIndex = Math.floor((weekStartUtc(last) - firstWeek) / (7 * DAY_MS));
    if (lastIndex >= 0 && lastIndex < windowWeeks) weeks[lastIndex]!.lastSeenPostings += 1;
  }
  let cumulative = beforeWindow;
  const series = weeks.map((week) => {
    cumulative += week.newPostings;
    return {
      weekStart: week.weekStart,
      newPostings: week.newPostings,
      newCompanies: week.companies.size,
      lastSeenPostings: week.lastSeenPostings,
      cumulativePostings: cumulative,
    };
  });
  return {
    scope: 'workspace-only' as const,
    windowWeeks,
    weeks: series,
    totals: {
      postings: rows.length - excludedInvalid,
      companies: companies.size,
      sightings,
      reposts,
      firstSeenAt: earliest === null ? null : new Date(earliest).toISOString(),
      lastSeenAt: latest === null ? null : new Date(latest).toISOString(),
      excludedInvalid,
    },
  };
}

export interface SalaryBenchmarkRow {
  fingerprint: string;
  /** Employer-disclosed salary object as stored, or anything else on legacy rows. */
  salary: unknown;
}

/** Groups below this many disclosed postings report counts only, never figures. */
export const salaryBenchmarkMinimumSample = 5;

function disclosedAnnualValue(salary: unknown): { currency: string; value: number } | null {
  if (!salary || typeof salary !== 'object') return null;
  const record = salary as Record<string, unknown>;
  const currency = typeof record.currency === 'string' ? record.currency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  const bound = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  const min = bound(record.annualMin);
  const max = bound(record.annualMax);
  if (min === null && max === null) return null;
  if (min !== null && max !== null && min > max) return null;
  // Midpoint of the disclosed annual range, or the single disclosed bound.
  // Undisclosed postings never reach here and are never estimated.
  return { currency, value: min !== null && max !== null ? (min + max) / 2 : (min ?? max)! };
}

/** Linear-interpolation percentile (the common spreadsheet definition). */
function percentile(sorted: readonly number[], fraction: number): number {
  const rank = fraction * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const value =
    lower === upper
      ? sorted[lower]!
      : sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (rank - lower);
  return Math.round(value);
}

/**
 * Pure workspace-only salary summary (15.09) from the candidate's own
 * postings. Only employer-disclosed annual figures with a stated
 * currency count; currencies are grouped separately and never converted
 * or merged, undisclosed postings are excluded from every figure and
 * reported only in coverage, and a currency group under the minimum
 * sample is suppressed to its count with null figures. This describes
 * the candidate's own workspace — it is not a market benchmark.
 */
export function summarizeSalaryBenchmarks(
  rows: readonly SalaryBenchmarkRow[],
  sample: { sampledRows: number; totalRows: number } = {
    sampledRows: rows.length,
    totalRows: rows.length,
  },
) {
  const seen = new Set<string>();
  const byCurrency = new Map<string, number[]>();
  let totalPostings = 0;
  let disclosedPostings = 0;
  for (const row of rows) {
    if (!row.fingerprint || seen.has(row.fingerprint)) continue;
    seen.add(row.fingerprint);
    totalPostings += 1;
    const disclosed = disclosedAnnualValue(row.salary);
    if (!disclosed) continue;
    disclosedPostings += 1;
    const values = byCurrency.get(disclosed.currency) ?? [];
    values.push(disclosed.value);
    byCurrency.set(disclosed.currency, values);
  }
  const groups = [...byCurrency.entries()]
    .map(([currency, values]) => {
      const sorted = [...values].sort((a, b) => a - b);
      const suppressed = sorted.length < salaryBenchmarkMinimumSample;
      return {
        currency,
        count: sorted.length,
        suppressed,
        medianAnnual: suppressed ? null : percentile(sorted, 0.5),
        p25Annual: suppressed ? null : percentile(sorted, 0.25),
        p75Annual: suppressed ? null : percentile(sorted, 0.75),
      };
    })
    .sort((a, b) => b.count - a.count || a.currency.localeCompare(b.currency));
  return {
    scope: 'workspace-only' as const,
    minimumSample: salaryBenchmarkMinimumSample,
    valueMethod: 'annual-range-midpoint-or-single-bound' as const,
    groups,
    coverage: {
      totalPostings,
      disclosedPostings,
      undisclosedPostings: totalPostings - disclosedPostings,
      fraction: totalPostings === 0 ? null : disclosedPostings / totalPostings,
      // The read is bounded (saved leads first, then newest search jobs);
      // when it truncates, coverage describes the sample, and says so.
      sampledRows: sample.sampledRows,
      totalRows: sample.totalRows,
      truncated: sample.totalRows > sample.sampledRows,
    },
    note: 'Based only on employer-disclosed salaries in your own saved jobs and searches — not a market benchmark. Currencies are never converted, and undisclosed salaries are never estimated.',
  };
}

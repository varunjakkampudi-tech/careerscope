/** Re-score stored search results after a successfully parsed resume changes. */

import {
  applyConfidenceCeiling,
  applyHybridRanking,
  buildCandidateContext,
  candidateRankingText,
  combine,
  MIN_FULL_DESCRIPTION_CHARS,
  scoreJob,
} from '@careerscope/matching';
import { normalizeJob } from '@careerscope/providers';
import { MATCH_WEIGHTS } from '@careerscope/shared';
import { logger, type CollectedJob, type Database, type Handler } from '@careerscope/core';

function scoreInput(data: CollectedJob, createdAt: Date) {
  if (data.matchingInput) return { job: data.matchingInput, exact: true };
  // Manual clipper leads live only in saved_leads, never in a search run.
  if (data.source === 'manual') throw new Error('Manual lead cannot be rescored as a search job');
  return {
    job: normalizeJob(
      {
        source: data.source,
        sourceJobId: data.sourceJobId ?? data.fingerprint,
        title: data.title,
        companyName: data.company,
        location: data.location,
        // Rows stored before `matchingInput` still carry the collected
        // remote flag, employment type and salary (8.02/15.01). Dropping
        // them re-derived the hard gates from prose alone, so a profile
        // change to remote-only / employment types could keep a stale
        // exclusion (or miss a new one) on exactly the rows recompute
        // exists to refresh.
        isRemote: data.isRemote,
        employmentType: data.employmentType,
        salaryRaw: data.salary?.raw ?? undefined,
        salaryMin: data.salary?.min ?? undefined,
        salaryMax: data.salary?.max ?? undefined,
        salaryCurrency: data.salary?.currency ?? undefined,
        salaryPeriod: data.salary?.period ?? undefined,
        compensationComponents: data.salary?.components,
        companyWebsite: data.companyWebsite ?? undefined,
        description: data.description,
        // A previous breakdown records whether the full description was
        // read. Without one (the run predates the profile), a stored
        // description long enough to score from is the only evidence;
        // defaulting to a teaser capped every such rescore at the
        // low-confidence ceiling.
        hasFullDescription:
          data.match?.confidence === 'high' ||
          (data.match == null && data.description.trim().length >= MIN_FULL_DESCRIPTION_CHARS),
        postedAt: data.postedAt ?? undefined,
        sourceUrl: data.sourceUrl,
        applyUrl: data.applyUrl,
      },
      { now: createdAt.getTime() },
    ),
    // The hard gates read only title/company/description (always stored)
    // plus remote and employment type. When both of those were stored,
    // the reconstruction decides exclusions exactly, even though the
    // location/compensation/recency dimensions are still preserved from
    // the previous breakdown below.
    exact: data.isRemote !== undefined && data.employmentType !== undefined,
  };
}

/**
 * Hybrid ordering (7.15) for recomputed matches, same rule as collection:
 * headline scores unchanged, ranking evidence stamped, excluded last.
 * Without a candidate profile the stored order is kept as-is.
 */
function rankRecomputed(
  candidate: ReturnType<typeof buildCandidateContext> | null,
  jobs: Array<{
    fingerprint: string;
    text: string;
    match: ReturnType<typeof scoreJob> | null;
  }>,
) {
  if (!candidate) return jobs.map(({ fingerprint, match }) => ({ fingerprint, match }));
  return applyHybridRanking(
    candidateRankingText(candidate),
    jobs.map((job) => ({ id: job.fingerprint, text: job.text, match: job.match, job })),
  ).map((entry) => ({ fingerprint: entry.job.fingerprint, match: entry.match }));
}

/**
 * Snapshot attempts inside one queue delivery. A stale snapshot (profile,
 * resume or corrections moved while re-scoring) is fenced at completion;
 * re-snapshotting here coalesces a burst of edits into this delivery
 * instead of burning the command's five queue attempts on snapshots that
 * were already superseded, which could dead-letter the only recompute a
 * rapid sequence of edits enqueued. The bound keeps a continuously
 * changing owner from pinning the worker: after it, the queue retry (with
 * backoff) is the right pace.
 */
const maxSnapshotAttempts = 3;

type RecomputeSnapshot = Awaited<ReturnType<Database['resumeRecomputeSnapshot']>>;

function rescoreSnapshot(snapshot: RecomputeSnapshot) {
  return snapshot.searches.map((search) => {
    const candidate = search.matchingProfile ? buildCandidateContext(search.matchingProfile) : null;
    return {
      id: search.id,
      profileRevision: search.profileRevision,
      matchingProfile: search.matchingProfile,
      jobs: rankRecomputed(
        candidate,
        search.jobs.map((job) => ({
          fingerprint: job.fingerprint,
          text: `${job.data.title} ${job.data.description}`,
          match: candidate
            ? (() => {
                const input = scoreInput(job.data, search.createdAt);
                const rescored = scoreJob(input.job, candidate, {
                  now: search.createdAt.getTime(),
                  windowDays: 30,
                });
                const previous = job.data.match;
                if (!previous) return rescored;
                // Legacy display rows may not retain remote/employment
                // details, so keep a previous hard exclusion when its
                // original gate inputs cannot be reconstructed.
                if (previous.excludedReason && !input.exact)
                  return { ...previous, resumeConsidered: candidate.resumeConsidered };
                if (rescored.excludedReason) return rescored;
                // A previously excluded listing was never dimension-
                // scored: its location/compensation/recency entries are
                // zero placeholders. Preserving them (below) would keep a
                // newly eligible listing scored as if those dimensions
                // had failed.
                if (previous.excludedReason) return rescored;
                // Exact inputs rescore every dimension: preserved location/
                // compensation/recency would ignore changed preferences.
                if (input.exact) return rescored;
                // Preserved legacy dimensions keep their score/reason but
                // take current weights, so combine() stays on v3 weights.
                const dimensions = {
                  ...rescored.dimensions,
                  location: {
                    ...previous.dimensions.location,
                    weight: MATCH_WEIGHTS.location,
                  },
                  compensation: {
                    ...previous.dimensions.compensation,
                    weight: MATCH_WEIGHTS.compensation,
                  },
                  recency: { ...previous.dimensions.recency, weight: MATCH_WEIGHTS.recency },
                };
                const heuristicScore = combine(dimensions);
                return {
                  ...rescored,
                  dimensions,
                  heuristicScore,
                  score: applyConfidenceCeiling(heuristicScore, previous.confidence),
                  confidence: previous.confidence,
                };
              })()
            : null,
        })),
      ),
    };
  });
}

export function resumeRecomputeHandler(database: Database): Handler {
  return async (command, fence, signal) => {
    if (command.type !== 'search.recompute') throw new Error('Unsupported recompute command');
    for (let attempt = 1; ; attempt += 1) {
      signal.throwIfAborted();
      const snapshot = await database.resumeRecomputeSnapshot(command.ownerId);
      const searches = rescoreSnapshot(snapshot);
      signal.throwIfAborted();
      const committed = await database.completeResumeRecompute(command, fence, {
        sourceUploadId: snapshot.sourceUploadId,
        searches,
      });
      if (committed) {
        logger.info(
          { runCount: searches.length },
          'Stored search matches refreshed after a successfully parsed resume',
        );
        return true;
      }
      if (attempt >= maxSnapshotAttempts) return false;
    }
  };
}

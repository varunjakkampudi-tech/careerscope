/** Re-score stored search results after a successfully parsed resume changes. */

import {
  applyConfidenceCeiling,
  applyHybridRanking,
  buildCandidateContext,
  candidateRankingText,
  combine,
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
        description: data.description,
        hasFullDescription: data.match?.confidence === 'high',
        postedAt: data.postedAt ?? undefined,
        sourceUrl: data.sourceUrl,
        applyUrl: data.applyUrl,
      },
      { now: createdAt.getTime() },
    ),
    exact: false,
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

export function resumeRecomputeHandler(database: Database): Handler {
  return async (command, fence, signal) => {
    if (command.type !== 'search.recompute') throw new Error('Unsupported recompute command');
    signal.throwIfAborted();
    const snapshot = await database.resumeRecomputeSnapshot(command.ownerId);
    const searches = snapshot.searches.flatMap((search) => {
      const candidate = search.matchingProfile
        ? buildCandidateContext(search.matchingProfile)
        : null;
      return [
        {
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
                    // Legacy display rows do not retain remote/employment details, so keep a
                    // previous hard exclusion when its original input cannot be reconstructed.
                    if (previous.excludedReason && !input.exact)
                      return { ...previous, resumeConsidered: candidate.resumeConsidered };
                    if (rescored.excludedReason) return rescored;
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
        },
      ];
    });
    signal.throwIfAborted();
    const committed = await database.completeResumeRecompute(command, fence, {
      sourceUploadId: snapshot.sourceUploadId,
      searches,
    });
    if (committed)
      logger.info(
        { runCount: searches.length },
        'Stored search matches refreshed after a successfully parsed resume',
      );
    return committed;
  };
}

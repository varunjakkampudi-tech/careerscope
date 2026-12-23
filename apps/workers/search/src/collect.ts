/**
 * Search collection: runs the selected providers for one search, normalises, de-duplicates and scores
 * jobs, and settles the result through `Database`. `searchHandler` is the queue handler used by
 * `main.ts`; providers come from `@careerscope/providers` and scoring from `@careerscope/matching`.
 */

import {
  collectedJobSchema,
  collectionStatus,
  evaluateSourceSuspension,
  logFailure,
  logger,
  sourceOutcomeSchema,
  sourceOutcomesSchema,
  type CollectedJob,
  type CreateSearchInput,
  type Database,
  type Handler,
  type MatchingProfile,
  type SourceOutcome,
} from '@careerscope/core';
import {
  createRemoteOkProvider,
  createHimalayasProvider,
  createAshbyProvider,
  createGreenhouseProvider,
  createLeverProvider,
  createWorkableProvider,
  dedupeJobs,
  HttpClient,
  normalizeJob,
  type JobProvider,
} from '@careerscope/providers';
import {
  applyHybridRanking,
  buildCandidateContext,
  candidateRankingText,
  scoreJob,
} from '@careerscope/matching';
import { isJobSourcePermittedForCandidateDiscovery, type SourceId } from '@careerscope/shared';

/** Provider constructors for the sources a search may request. Must stay in step with `searchSourceSchema` in `@careerscope/core`. */
const providerFactories = {
  remoteok: createRemoteOkProvider,
  himalayas: createHimalayasProvider,
  greenhouse: createGreenhouseProvider,
  lever: createLeverProvider,
  ashby: createAshbyProvider,
  workable: createWorkableProvider,
};

/**
 * Postings examined per source before the walk stops. Providers are asked
 * for at most 100 results, so this is generous headroom for invalid rows —
 * but without a bound a provider yielding invalid postings forever (each
 * one skipped, none counted toward the collected cap) loops on microtasks
 * and starves the very timeout timer meant to stop it.
 */
const MAX_EXAMINED_PER_SOURCE = 1_000;

/** Dot-joined field paths of a Zod validation error; empty for any other error. Never includes values. */
function issuePaths(error: unknown): string[] {
  const issues = (error as { issues?: unknown } | null)?.issues;
  if (!Array.isArray(issues)) return [];
  return issues.map((issue: { path?: unknown }) =>
    Array.isArray(issue.path) ? issue.path.map(String).join('.') || '(root)' : '(root)',
  );
}

function normalizeListing(raw: Parameters<typeof normalizeJob>[0], now: number) {
  const normalized = normalizeJob(raw, { now });
  collectedJobSchema.parse({
    fingerprint: normalized.fingerprint,
    sourceJobId: normalized.sourceJobId,
    title: normalized.title,
    company: normalized.company.name,
    location: normalized.location,
    description: normalized.descriptionText,
    source: normalized.source,
    sourceUrl: normalized.sourceUrl,
    applyUrl: normalized.applyUrl,
    postedAt: normalized.postedAt,
    isRemote: normalized.isRemote,
    employmentType: normalized.employmentType,
    // Validate every field buildJobs later stores, here where a failure
    // skips only this posting. Salary/company-website/matching-input
    // defects previously surfaced in buildJobs and failed the whole run.
    salary: normalized.salary,
    companyWebsite: normalized.company.website?.startsWith('https://')
      ? normalized.company.website
      : null,
    match: null,
    matchingInput: normalized,
  });
  return normalized;
}

/**
 * Runs one provider per requested source and returns scored jobs (best first, at most 100), a
 * per-source outcome and the overall status. The whole run has a 60 second limit and each source a
 * share of it. A failing source is recorded as a failed outcome without stopping the others;
 * cancellation of `signal` aborts the run. `options.now` and `options.profile` make it deterministic and enable scoring.
 */
export async function collect(
  request: CreateSearchInput,
  signal: AbortSignal,
  providers: JobProvider | JobProvider[] = request.sources.map((source) =>
    providerFactories[source](),
  ),
  http = new HttpClient({ timeoutMs: 20_000, retries: 1, maxBytes: 2_000_000 }),
  options: {
    profile?: MatchingProfile | null;
    now?: number;
    /** Incremental results (8.07): called with each source's scored jobs as it finishes. */
    onSourceComplete?: (jobs: CollectedJob[], outcome: SourceOutcome) => Promise<void>;
    /** Per-source progress (8.06): called as each source starts, before it runs. */
    onSourceStart?: (source: SourceOutcome['source']) => Promise<void>;
  } = {},
) {
  // Overall limit for the run; each source below also gets its own slice so one slow source cannot use all of it.
  const combined = AbortSignal.any([signal, AbortSignal.timeout(60_000)]);
  const normalizedJobs: ReturnType<typeof normalizeJob>[] = [];
  const now = options.now ?? Date.now();
  const profile = options.profile;
  const titles = request.useProfileTitles
    ? [
        ...new Map(
          (profile?.preferences.titles ?? [])
            .map((title) => title.trim().replace(/\s+/g, ' '))
            .filter((title) => title.length >= 2 && title.length <= 160)
            .map((title) => [title.toLowerCase(), title]),
        ).values(),
      ].slice(0, 5)
    : [request.query];
  if (!titles.length) throw new Error('Saved target roles are required for profile discovery');
  // The profile is passed straight through, with no `application` override.
  // `MatchingProfile` snapshots only the three application fields scoring
  // reads (see `MatchableProfile` in `@careerscope/shared`), so there is
  // nothing to blank, and inventing the other fields would risk a silently wrong
  // score if the matcher ever started reading them.
  const candidate = profile ? buildCandidateContext(profile) : null;
  const selected = Array.isArray(providers) ? providers : [providers];
  if (
    selected.length !== request.sources.length ||
    new Set(selected.map((provider) => provider.id)).size !== selected.length ||
    selected.some((provider) => !request.sources.some((source) => source === provider.id))
  )
    throw new Error('Providers must match selected sources');
  // Each provider must match a requested source exactly (checked above), so outcomes line up with the request.
  const buildJobs = (input: ReturnType<typeof normalizeJob>[]): CollectedJob[] => {
    const inputOrder = new Map<string, number>();
    const linkKey = (source: SourceId, url: string) => JSON.stringify([source, url]);
    for (const [index, job] of input.entries()) {
      const key = linkKey(job.source, job.sourceUrl);
      if (!inputOrder.has(key)) inputOrder.set(key, index);
    }
    const sourceLinks = new Map<
      ReturnType<typeof normalizeListing>,
      { source: SourceId; url: string }[]
    >();
    const deduped = dedupeJobs(input, (job, members) => {
      const links = new Map<string, { source: SourceId; url: string }>();
      for (const member of members) {
        links.set(linkKey(member.source, member.sourceUrl), {
          source: member.source,
          url: member.sourceUrl,
        });
      }
      sourceLinks.set(
        job,
        [...links.entries()]
          .sort(([a], [b]) => (inputOrder.get(a) ?? 0) - (inputOrder.get(b) ?? 0))
          .map(([, link]) => link),
      );
    });
    const scored = deduped.map((normalized) => {
      const match = candidate ? scoreJob(normalized, candidate, { now, windowDays: 30 }) : null;
      return collectedJobSchema.parse({
        fingerprint: normalized.fingerprint,
        sourceJobId: normalized.sourceJobId,
        title: normalized.title,
        company: normalized.company.name,
        location: normalized.location,
        description: normalized.descriptionText,
        source: normalized.source,
        sourceUrl: normalized.sourceUrl,
        // Schema caps stored links at 500; a fingerprint group larger
        // than that keeps its earliest links instead of failing the run.
        sourceLinks: (sourceLinks.get(normalized) ?? []).slice(0, 500),
        applyUrl: normalized.applyUrl,
        postedAt: normalized.postedAt,
        isRemote: normalized.isRemote,
        employmentType: normalized.employmentType,
        salary: normalized.salary,
        companyWebsite: normalized.company.website?.startsWith('https://')
          ? normalized.company.website
          : null,
        match,
        matchingInput: normalized,
      });
    });
    if (!candidate) {
      // No profile means no match score to order by (every match is
      // null), so freshness decides — the same signal provider ranking
      // uses under a cap. Fingerprint order is hash order: slicing at
      // 100 in that order kept an arbitrary subset and buried the
      // newest postings. Undated postings sort last; fingerprint is
      // only the deterministic tie-break.
      const postedMs = (value: string | null) => {
        const at = value ? Date.parse(value) : NaN;
        return Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY;
      };
      return scored
        .sort((left, right) => {
          const leftAt = postedMs(left.postedAt);
          const rightAt = postedMs(right.postedAt);
          if (leftAt !== rightAt) return rightAt - leftAt;
          return left.fingerprint.localeCompare(right.fingerprint);
        })
        .slice(0, 100);
    }
    // Hybrid ordering (7.15): the nine-dimension score stays the headline
    // score; a bounded text-overlap signal (candidate skills/titles only,
    // never identity or raw resume text) decides list position, and
    // hard-excluded listings stay last. Ranking evidence is stored on
    // each match so the order can be explained in the UI.
    return applyHybridRanking(
      candidateRankingText(candidate),
      scored.map((job) => ({
        id: job.fingerprint,
        text: `${job.title} ${job.description}`,
        match: job.match,
        job,
      })),
    )
      .map((entry) => ({ ...entry.job, match: entry.match }))
      .slice(0, 100);
  };
  const outcomes: SourceOutcome[] = [];
  for (const provider of selected) {
    combined.throwIfAborted();
    if (options.onSourceStart) {
      // Selected providers were validated above to match requested sources.
      await options.onSourceStart(provider.id as SourceOutcome['source']);
      combined.throwIfAborted();
    }
    const sourceStartedAt = performance.now();
    let collected = 0;
    let examined = 0;
    let detailed = 0;
    let limited = false;
    let skipped = 0;
    const skippedPaths = new Set<string>();
    let errorCode: SourceOutcome['errorCode'] = null;
    const sourceSignal = AbortSignal.any([
      combined,
      AbortSignal.timeout(Math.min(25_000, Math.floor(55_000 / selected.length))),
    ]);
    const context = {
      http,
      signal: sourceSignal,
      log: (event: { level: string; limited?: boolean }) => {
        if (event.limited) limited = true;
        if (event.level === 'warn' || event.level === 'error') errorCode = 'source_failed';
      },
    };
    try {
      for await (const raw of provider.search(
        {
          titles,
          locations: profile?.preferences.locations ?? [],
          excludeKeywords: profile?.preferences.excludeKeywords ?? [],
          remoteOnly: profile?.preferences.remoteOnly ?? false,
          employmentTypes: profile?.preferences.employmentTypes ?? [],
          postedWithinDays: 30,
          maxResults: 100,
        },
        context,
      )) {
        sourceSignal.throwIfAborted();
        examined += 1;
        try {
          if (raw.source !== provider.id) throw new Error('Source attribution mismatch');
          let normalized = normalizeListing(raw, now);
          // Optional details must not erase an otherwise valid listing.
          // Preserve the source and posting identity across the enrichment boundary.
          if (!raw.hasFullDescription && provider.fetchDetail && detailed < 20) {
            detailed += 1;
            try {
              const enriched = await provider.fetchDetail(raw, context);
              if (enriched.source !== raw.source || enriched.sourceJobId !== raw.sourceJobId) {
                throw new Error('Detail attribution mismatch');
              }
              normalized = normalizeListing(enriched, now);
            } catch {
              combined.throwIfAborted();
              errorCode = sourceSignal.aborted ? 'source_timeout' : 'source_failed';
            }
          }
          normalizedJobs.push(normalized);
          collected += 1;
        } catch (error) {
          // One unusable posting must not end the provider's loop and discard the
          // rest of its results. Zod issue paths identify the field without
          // logging any posting content.
          skipped += 1;
          for (const path of issuePaths(error)) skippedPaths.add(path);
          if (examined >= MAX_EXAMINED_PER_SOURCE) {
            limited = true;
            break;
          }
          continue;
        }
        if (collected >= 100) break;
        if (examined >= MAX_EXAMINED_PER_SOURCE) {
          limited = true;
          break;
        }
      }
      sourceSignal.throwIfAborted();
    } catch {
      combined.throwIfAborted();
      errorCode = sourceSignal.aborted ? 'source_timeout' : 'source_failed';
    }
    combined.throwIfAborted();
    if (skipped > 0) {
      logger.warn(
        { source: provider.id, skipped, collected, fields: [...skippedPaths].slice(0, 20) },
        'Skipped postings that failed validation',
      );
      // Keep valid rows and log malformed ones even if the source later times out.
      // The single outcome code must report the deadline when it cut acquisition short.
      if (errorCode !== 'source_timeout') errorCode = 'invalid_response';
    }
    outcomes.push(
      sourceOutcomeSchema.parse({
        source: provider.id,
        // A provider that ran without throwing but yielded nothing is not the
        // same claim as "found real results" - that silence is exactly what a
        // job board changing its markup looks like, and it must be visible as
        // its own state, not folded into 'completed'.
        status: errorCode ? 'failed' : collected === 0 ? 'empty' : 'completed',
        accepted: collected,
        limited: limited || collected >= 100,
        // Source-health reads latestDurationMs; it stayed null forever
        // because collection never recorded the per-source elapsed time.
        durationMs: Math.min(120_000, Math.max(0, Math.round(performance.now() - sourceStartedAt))),
        errorCode,
      }),
    );
    if (options.onSourceComplete) {
      const outcome = outcomes[outcomes.length - 1]!;
      await options.onSourceComplete(
        buildJobs(normalizedJobs.filter((job) => job.source === provider.id)),
        outcome,
      );
      combined.throwIfAborted();
    }
  }
  combined.throwIfAborted();
  const results = buildJobs(normalizedJobs);
  return {
    jobs: results,
    outcomes: sourceOutcomesSchema.parse(outcomes),
    status: collectionStatus(results, outcomes),
  };
}

/**
 * Queue handler for `search.collect`. Sources without a current permission profile are not run and
 * are recorded as `source_permission_pending`; permitted sources suspended after repeated real
 * failures (5.15) are not run and are recorded as `source_suspended`. If no source can run the
 * search is completed with only those outcomes. Otherwise it starts the run under the fence,
 * collects, and settles atomically. Returns false when the lease or fence was lost, so the queue
 * retries.
 */
export function searchHandler(
  database: Database,
  providers?: JobProvider[],
  sourcePermitted: (source: SourceId) => boolean = isJobSourcePermittedForCandidateDiscovery,
  options: { cancellationPollMs?: number } = {},
): Handler {
  return async (command, fence, signal) => {
    if (command.type !== 'search.collect') throw new Error('Unsupported search command');
    const search = await database.getSearch(command.ownerId, command.aggregateId);
    if (!search || !['queued', 'running'].includes(search.status))
      throw new Error('Search cannot run');
    const permissionBySource = new Map(
      search.request.sources.map((source) => [source, sourcePermitted(source)]),
    );
    const permittedSources = search.request.sources.filter((source) =>
      permissionBySource.get(source),
    );
    // Automated suspension (5.15): a permitted source whose recent recorded
    // outcomes are an unbroken streak of real failures inside the cooldown
    // is skipped, system-wide, until a probe run may retry it. The check is
    // fail-open - a history read failure must not block a search that could
    // otherwise run - and each skip is a structured warning so operators can
    // alert on it.
    const suspendedSources = new Set<SourceId>();
    for (const source of permittedSources) {
      try {
        const decision = evaluateSourceSuspension(await database.recentSourceOutcomes(source));
        if (decision.suspended) {
          suspendedSources.add(source);
          logger.warn(
            {
              runId: command.aggregateId,
              source,
              consecutiveFailures: decision.consecutiveFailures,
              retryAt: decision.retryAt?.toISOString() ?? null,
            },
            'Source is suspended after repeated failures; skipping it for this search',
          );
        }
      } catch (error) {
        logFailure(error, {}, 'Source suspension check failed; the source will run');
      }
    }
    const runnableSources = permittedSources.filter((source) => !suspendedSources.has(source));
    if (runnableSources.length === 0) {
      const outcomes = search.request.sources.map((source) => ({
        source,
        status: 'failed' as const,
        accepted: 0,
        limited: false,
        errorCode: suspendedSources.has(source)
          ? ('source_suspended' as const)
          : ('source_permission_pending' as const),
      }));
      logger.warn(
        { runId: command.aggregateId, sourceCount: outcomes.length },
        'Search was not run because no source is currently permitted and unsuspended',
      );
      return database.completeCollection(
        command,
        fence,
        [],
        outcomes,
        search.matchingProfile?.derived ?? null,
        search.profileRevision,
      );
    }
    if (!(await database.startSearch(command, fence))) return false;
    // Candidate cancellation (8.09): poll the run status while collecting
    // and abort the combined signal the moment it reads cancelled, so
    // in-flight provider requests stop promptly (the HTTP client already
    // honours the signal) instead of running to their source timeout.
    // The probe is fail-open: a read error never cancels a live search.
    const cancellation = new AbortController();
    const pollMs = Math.max(10, options.cancellationPollMs ?? 2_000);
    const watcher = setInterval(() => {
      void Promise.resolve()
        .then(() => database.isSearchCancelled(command.ownerId, command.aggregateId))
        .then((cancelled) => {
          if (cancelled) cancellation.abort();
        })
        .catch(() => undefined);
    }, pollMs);
    watcher.unref?.();
    const collectSignal = AbortSignal.any([signal, cancellation.signal]);
    const started = performance.now();
    const permittedRequest = { ...search.request, sources: runnableSources };
    const permittedSourceSet = new Set<SourceId>(runnableSources);
    const permittedProviders = providers?.filter((provider) => permittedSourceSet.has(provider.id));
    let result: Awaited<ReturnType<typeof collect>>;
    try {
      result = await collect(permittedRequest, collectSignal, permittedProviders, undefined, {
        profile: search.matchingProfile,
        now: search.createdAt.getTime(),
        // Incremental results (8.07): each finished source's jobs are persisted
        // under the fence so polling clients see them before settlement. A lost
        // fence aborts collection so the queue retries under the new owner.
        onSourceComplete: async (jobs, outcome) => {
          if (!(await database.appendPartialCollection(command, fence, jobs, outcome)))
            throw new Error('Search lease lost during incremental persistence');
        },
        // Per-source progress (8.06): a lost fence aborts collection the same
        // way, so a stale worker never writes progress for a run it lost.
        onSourceStart: async (source) => {
          if (!(await database.recordSourceStarted(command, fence, source)))
            throw new Error('Search lease lost during progress recording');
        },
      });
    } catch (error) {
      clearInterval(watcher);
      // The candidate cancelled: the run is already settled as cancelled
      // in the database and the fence was bumped, so there is nothing to
      // settle and no retry to request.
      if (cancellation.signal.aborted && !signal.aborted) {
        logger.info({ runId: command.aggregateId }, 'Search collection aborted by cancellation');
        return true;
      }
      throw error;
    }
    clearInterval(watcher);
    if (cancellation.signal.aborted && !signal.aborted) {
      logger.info({ runId: command.aggregateId }, 'Search collection aborted by cancellation');
      return true;
    }
    const skippedOutcome = (source: SourceId): SourceOutcome =>
      sourceOutcomeSchema.parse({
        source,
        status: 'failed',
        accepted: 0,
        limited: false,
        errorCode: suspendedSources.has(source) ? 'source_suspended' : 'source_permission_pending',
      });
    const outcomes = [
      ...result.outcomes,
      ...search.request.sources
        .filter((source) => !runnableSources.includes(source))
        .map(skippedOutcome),
    ];
    // Per-source outcome so a failing or throttled provider is identifiable.
    logger.info(
      {
        runId: command.aggregateId,
        fence,
        durationMs: Math.round(performance.now() - started),
        accepted: result.jobs.length,
        failedSources: outcomes.filter((outcome) => outcome.status === 'failed').length,
        emptySources: outcomes.filter((outcome) => outcome.status === 'empty').length,
        limitedSources: outcomes.filter((outcome) => outcome.limited).length,
        sources: outcomes.map((outcome) => ({
          source: outcome.source,
          status: outcome.status,
          accepted: outcome.accepted,
          limited: outcome.limited,
          errorCode: outcome.errorCode,
        })),
      },
      'Search collection finished',
    );
    signal.throwIfAborted();
    const settled = await database.completeCollection(
      command,
      fence,
      result.jobs,
      outcomes,
      search.matchingProfile?.derived ?? null,
      search.profileRevision,
    );
    // Checked after the current outcome is on record, so a streak that completes
    // on this run is counted. A source that runs without error but finds nothing
    // across several consecutive runs, system-wide, looks like a job board's
    // markup breaking. One empty run is unremarkable; a streak is not.
    //
    // This is a diagnostic side effect on an already-successful search, so a
    // transient failure here (for example a momentary Postgres error) must not
    // surface as a search failure. It has its own try/catch for that reason.
    try {
      const EMPTY_STREAK_THRESHOLD = 5;
      for (const outcome of outcomes) {
        // Alert the moment a failure streak reaches suspension (5.15), so the
        // suspension is visible to operators before searches start skipping.
        if (
          outcome.status === 'failed' &&
          outcome.errorCode !== 'source_suspended' &&
          outcome.errorCode !== 'source_permission_pending'
        ) {
          const decision = evaluateSourceSuspension(
            await database.recentSourceOutcomes(outcome.source),
          );
          if (decision.suspended)
            logger.warn(
              {
                source: outcome.source,
                consecutiveFailures: decision.consecutiveFailures,
                retryAt: decision.retryAt?.toISOString() ?? null,
              },
              'Source suspended after repeated failures; it will be skipped until the cooldown elapses',
            );
          continue;
        }
        if (outcome.status !== 'empty') continue;
        const recent = await database.recentSourceStatuses(outcome.source, EMPTY_STREAK_THRESHOLD);
        if (recent.length >= EMPTY_STREAK_THRESHOLD && recent.every((status) => status === 'empty'))
          logger.warn(
            { source: outcome.source, consecutiveEmptyRuns: recent.length },
            'Source has returned zero results for consecutive runs across all owners; its provider may need attention',
          );
      }
    } catch (error) {
      logFailure(error, {}, 'Source-health check failed; the search itself still completed');
    }
    return settled;
  };
}

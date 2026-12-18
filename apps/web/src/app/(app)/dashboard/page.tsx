'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bookmark,
  Check,
  ChevronRight,
  Circle,
  ClipboardCheck,
  FileText,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  UserRound,
} from 'lucide-react';
import { apiParsed } from '@/lib/api';
import {
  parseDashboardLeadPage,
  parseDashboardProfile,
  parseDashboardSearchDetail,
  parseResumeList,
  parseSearchRuns,
  type DashboardLeadPage as LeadPage,
  type DashboardSearchDetail,
} from '@/lib/api-schemas';
import { panelState, statDisplay } from '@/lib/dashboard-state';
import { profileCompletenessChecks, profileCompletenessPercent } from '@/lib/profile-completeness';
import { ownerKey, useSession } from '@/lib/session';
import HeroIllustration from '@/components/hero-illustration';
import { SaveJob } from '@/components/saved-leads';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui-states';
import styles from '@/components/dashboard-shell.module.css';
import { interfaceLocaleTag, localizedText, useInterfaceLocale } from '@/lib/locale';

type Job = DashboardSearchDetail['jobs'][number];

// Real, exact count when the page fits under the limit; an honest "50+"
// rather than a silently-capped number when it does not.
function countLabel(page: LeadPage | undefined) {
  if (!page) return null;
  return page.nextCursor === null ? String(page.items.length) : `${page.items.length}+`;
}

// A search run's job list is capped at 100 by the collector
// (apps/workers/search/src/collect.ts: `results.slice(0, 100)`) before it
// ever reaches the database, independent of the Lead pagination `countLabel`
// above handles. Hitting that cap means real matches were discarded, so — the
// same honesty rule as `countLabel` — a full page must never be presented as
// an exact total. Independent Reviewer finding 1, 2026-09-23.
function jobCountLabel(jobs: Job[] | undefined) {
  if (!jobs) return null;
  return jobs.length >= 100 ? '100+' : String(jobs.length);
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning!';
  if (hour < 18) return 'Good afternoon!';
  return 'Good evening!';
}

// CS-38: a plain, honest relative-time label computed once per render from
// a real dataUpdatedAt timestamp - never a ticking clock/interval.
function freshnessLabel(updatedAt: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - updatedAt) / 1000));
  if (seconds < 60) return 'Updated just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Updated ${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return `Updated ${hours}h ago`;
}

function DashboardContent() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  // Auth boundary, theme and the shared shell now live in
  // ../../components/authenticated-shell.tsx (CS-6) — this component only
  // ever renders once that boundary already let it through, so it can go
  // straight to its own data.
  const router = useRouter();
  const session = useSession();
  const authenticated = session.data?.authenticated === true;
  // CS-61: the owner digest is present exactly when authenticated, so every
  // query below that is gated on `authenticated` can be keyed on it safely.
  const owner = session.data?.owner;

  const profile = useQuery({
    queryKey: ownerKey(owner, 'dashboard-profile'),
    queryFn: ({ signal }) => apiParsed('/profile', parseDashboardProfile, { signal }),
    enabled: !!owner && authenticated,
    retry: 1,
  });
  const resumes = useQuery({
    queryKey: ownerKey(owner, 'dashboard-resumes'),
    queryFn: ({ signal }) => apiParsed('/resumes', parseResumeList, { signal }),
    enabled: !!owner && authenticated,
    retry: 1,
  });
  const runs = useQuery({
    queryKey: ownerKey(owner, 'dashboard-searches'),
    queryFn: ({ signal }) => apiParsed('/searches', parseSearchRuns, { signal }),
    enabled: !!owner && authenticated,
    retry: 1,
  });
  const savedLeads = useQuery({
    queryKey: ownerKey(owner, 'dashboard-leads', 'saved'),
    queryFn: ({ signal }) =>
      apiParsed('/leads?status=saved&limit=50', parseDashboardLeadPage, { signal }),
    enabled: !!owner && authenticated,
    retry: 1,
  });
  const appliedLeads = useQuery({
    queryKey: ownerKey(owner, 'dashboard-leads', 'applied'),
    queryFn: ({ signal }) =>
      apiParsed('/leads?status=applied&limit=50', parseDashboardLeadPage, { signal }),
    enabled: !!owner && authenticated,
    retry: 1,
  });

  // The most recent run that actually produced a real result set — the
  // source for "Recommended Jobs" and "Top skills in your last search".
  // Never a market-wide claim: only this owner's own most recent search.
  const latestUsableRun = useMemo(
    () => runs.data?.items.find((run) => ['completed', 'partial'].includes(run.status)),
    [runs.data],
  );
  const latestDetail = useQuery({
    queryKey: ownerKey(owner, 'dashboard-latest-run', latestUsableRun?.id),
    queryFn: ({ signal }) =>
      apiParsed(`/searches/${latestUsableRun!.id}`, parseDashboardSearchDetail, { signal }),
    enabled: !!owner && authenticated && !!latestUsableRun,
    retry: 1,
  });

  const recommended = useMemo(() => {
    const jobs = latestDetail.data?.jobs ?? [];
    return jobs
      .filter((job) => job.data.match)
      .sort((a, b) => (b.data.match!.score ?? 0) - (a.data.match!.score ?? 0))
      .slice(0, 4);
  }, [latestDetail.data]);

  const topSkills = useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of latestDetail.data?.jobs ?? []) {
      for (const skill of job.data.match?.matchedSkills ?? []) {
        counts.set(skill, (counts.get(skill) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [latestDetail.data]);

  const activity = useMemo(() => {
    type Entry = { key: string; text: string; at: string; kind: 'search' | 'saved' | 'resume' };
    const entries: Entry[] = [];
    for (const run of runs.data?.items.slice(0, 3) ?? []) {
      entries.push({
        key: `run-${run.id}`,
        text: `Searched for "${run.request.query}"`,
        at: run.createdAt,
        kind: 'search',
      });
    }
    for (const lead of savedLeads.data?.items.slice(0, 3) ?? []) {
      entries.push({
        key: `lead-${lead.id}`,
        text: `Saved ${lead.data.title} at ${lead.data.company}`,
        at: lead.createdAt,
        kind: 'saved',
      });
    }
    // Same success criterion as the "Resume uploaded" checklist item above —
    // an in-progress or failed upload is not "activity" worth reporting as
    // done. Independent Reviewer finding 3, 2026-09-23.
    const latestResume = resumes.data?.items.find((item) => item.status === 'parsed');
    if (latestResume) {
      entries.push({
        key: `resume-${latestResume.id}`,
        text: 'Updated your resume',
        at: latestResume.createdAt,
        kind: 'resume',
      });
    }
    return entries.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 5);
  }, [runs.data, savedLeads.data, resumes.data]);

  // Career progress reflects activity; profile completeness below is derived only
  // from saved profile fields and never from resume, application, or engagement data.
  const checks = useMemo(
    () => [
      {
        label: 'Resume uploaded',
        done: (resumes.data?.items ?? []).some((item) => item.status === 'parsed'),
      },
      {
        label: 'Skills added',
        done: (profile.data?.profile?.preferences.techStack.length ?? 0) > 0,
      },
      {
        label: 'Preferences set',
        done: profile.data?.profile !== null && profile.data?.profile !== undefined,
      },
      { label: 'Applied to a role', done: (appliedLeads.data?.items.length ?? 0) > 0 },
    ],
    [resumes.data, profile.data, appliedLeads.data],
  );
  const progressLoaded = resumes.isSuccess && profile.isSuccess && appliedLeads.isSuccess;
  const progressPercent = Math.round(
    (checks.filter((check) => check.done).length / checks.length) * 100,
  );
  const completenessChecks = profileCompletenessChecks(profile.data?.profile);
  const completenessLoaded = profile.isSuccess;
  const completenessPercent = profileCompletenessPercent(completenessChecks);

  // CS-38: "freshness semantics" - an honest "as of" indicator for the
  // owner-scoped data on this page, computed only from each query's own
  // dataUpdatedAt (never a ticking clock/interval - this component adds no
  // background polling, per the ticket's own explicit prohibition). Only
  // shown once the primary queries have loaded at least once.
  const freshnessSources = [profile, resumes, runs, savedLeads, appliedLeads];
  const allLoadedOnce = freshnessSources.every((query) => query.dataUpdatedAt > 0);
  const lastUpdatedAt = allLoadedOnce
    ? Math.max(...freshnessSources.map((query) => query.dataUpdatedAt))
    : null;
  const refreshing = freshnessSources.some((query) => query.isFetching);
  const refreshAll = () => {
    for (const query of freshnessSources) void query.refetch();
    if (latestUsableRun) void latestDetail.refetch();
  };

  const savedStat = statDisplay(savedLeads, countLabel(savedLeads.data));
  const appliedStat = statDisplay(appliedLeads, countLabel(appliedLeads.data));
  const activityQueries = [runs, savedLeads, resumes];
  const activityStatus = panelState(activityQueries);
  const retryActivity = () => {
    for (const query of activityQueries) if (query.isError) void query.refetch();
  };

  return (
    <>
      <div className={styles.masterGrid}>
        <div className={styles.leftColumn}>
          {lastUpdatedAt !== null && (
            <div className={styles.freshnessRow} role="status">
              <span>{freshnessLabel(lastUpdatedAt)}</span>
              <button
                type="button"
                onClick={refreshAll}
                disabled={refreshing}
                className={styles.freshnessRefresh}
              >
                <RefreshCw
                  size={13}
                  aria-hidden="true"
                  className={refreshing ? 'spin' : undefined}
                />
                {refreshing ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          )}
          <section className={styles.hero}>
            <div className={styles.heroIllustration}>
              <HeroIllustration />
            </div>
            <span className={styles.heroEyebrow}>Your private workspace</span>
            <h1>{greeting()}</h1>
            <p className={styles.heroSubtext}>
              Find roles that fit, save the ones worth your time, and track every application
              yourself.
            </p>
            <p className={styles.heroSubtextSecondary}>
              Nothing is sent or shared on your behalf — you decide what to apply to, and when.
            </p>
            <div className={styles.heroActions}>
              <Link href="/jobs" prefetch={false} data-primary="">
                <Search size={15} aria-hidden="true" /> Find jobs
              </Link>
              <Link href="/resume" prefetch={false} data-secondary="">
                <UserRound size={15} aria-hidden="true" /> Update your resume
              </Link>
            </div>
          </section>

          <div className={styles.statRow}>
            <div className={styles.statCard}>
              <span className={styles.statIcon} data-tone="blue">
                <Bookmark size={16} aria-hidden="true" />
              </span>
              <span
                className={styles.statValue}
                data-testid="dashboard-saved-count"
                aria-describedby={savedStat.hint ? 'dashboard-saved-hint' : undefined}
              >
                {savedStat.value}
              </span>
              <span className={styles.statLabel}>Saved jobs</span>
              {savedStat.hint && (
                <span id="dashboard-saved-hint" className={styles.statHint}>
                  {savedStat.hint}
                </span>
              )}
            </div>
            <div className={styles.statCard}>
              <span className={styles.statIcon} data-tone="purple">
                <ClipboardCheck size={16} aria-hidden="true" />
              </span>
              <span
                className={styles.statValue}
                aria-describedby={appliedStat.hint ? 'dashboard-applied-hint' : undefined}
              >
                {appliedStat.value}
              </span>
              <span className={styles.statLabel}>Applied</span>
              {appliedStat.hint && (
                <span id="dashboard-applied-hint" className={styles.statHint}>
                  {appliedStat.hint}
                </span>
              )}
            </div>
            <div className={styles.statCard}>
              <span className={styles.statIcon} data-tone="green">
                <Search size={16} aria-hidden="true" />
              </span>
              <span className={styles.statValue}>
                {!latestUsableRun ? '—' : (jobCountLabel(latestDetail.data?.jobs) ?? '—')}
              </span>
              <span className={styles.statLabel}>Jobs in last search</span>
              {!latestUsableRun && (
                <span className={styles.statHint}>Run a search to see this</span>
              )}
            </div>
            <div className={styles.statCard}>
              <span className={styles.statIcon} data-tone="orange">
                <TrendingUp size={16} aria-hidden="true" />
              </span>
              <span className={styles.statValue}>
                {recommended[0] ? `${Math.round(recommended[0].data.match!.score * 100)}%` : '—'}
              </span>
              <span className={styles.statLabel}>Best match this search</span>
              {!recommended[0] && <span className={styles.statHint}>Run a search to see this</span>}
            </div>
          </div>

          <section className={styles.panel}>
            <div className={styles.panelHeaderRow}>
              <h2>Recommended jobs for you</h2>
              <Link href="/jobs" prefetch={false} className={styles.viewAllLink}>
                View all jobs
                <ChevronRight size={14} aria-hidden="true" />
              </Link>
            </div>
            {!latestUsableRun && (
              <EmptyState
                variant="inline"
                className={styles.stateNotice}
                message="Run a search to see recommended jobs."
                reason="awaiting-input"
              />
            )}
            {latestUsableRun && latestDetail.isPending && (
              <LoadingState variant="inline" className={styles.stateNotice} message="Loading…" />
            )}
            {latestUsableRun && latestDetail.isError && (
              <ErrorState
                variant="inline"
                className={styles.stateNotice}
                what="Could not load your recommended jobs."
                detail={t('pleaseTryAgain')}
                action={
                  <button
                    type="button"
                    className={styles.retryButton}
                    onClick={() => void latestDetail.refetch()}
                  >
                    <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                  </button>
                }
              />
            )}
            {latestUsableRun && latestDetail.isSuccess && recommended.length === 0 && (
              <EmptyState
                variant="inline"
                className={styles.stateNotice}
                message="Your last search has no scored results yet."
                reason="nothing-yet"
              />
            )}
            {recommended.length > 0 && (
              <div className={styles.jobCardList}>
                {recommended.map((job) => (
                  <div className={styles.jobCard} key={job.id}>
                    <div className={styles.jobCardHeader}>
                      <span className={styles.jobCardLogo} aria-hidden="true">
                        {job.data.company.charAt(0).toUpperCase()}
                      </span>
                      <div className={styles.jobCardBody}>
                        <div className={styles.jobCardTop}>
                          <span className={styles.jobCardTitle}>{job.data.title}</span>
                          <span className={styles.matchBadge}>
                            {Math.round(job.data.match!.score * 100)}% match
                          </span>
                        </div>
                        <span className={styles.jobCardMeta}>
                          {job.data.company} · {job.data.location}
                        </span>
                      </div>
                      <SaveJob
                        jobId={job.id}
                        csrf={session.data?.csrf ?? ''}
                        // Carries the lead id, so this opens the lead it
                        // names rather than the bare list (F-1b).
                        onOpen={(leadId) =>
                          router.push(`/saved?lead=${encodeURIComponent(leadId)}`)
                        }
                        iconOnly
                      />
                    </div>
                    {job.data.match!.matchedSkills.length > 0 && (
                      <div className={styles.tagRow}>
                        {job.data.match!.matchedSkills.slice(0, 5).map((skill) => (
                          <span key={skill}>{skill}</span>
                        ))}
                      </div>
                    )}
                    <div className={styles.jobCardFooter}>
                      <a href={job.data.sourceUrl} target="_blank" rel="noreferrer">
                        View details <ChevronRight size={13} aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className={styles.splitPanels}>
            <section className={styles.panel}>
              <h2>Recent activity</h2>
              {activityStatus === 'error' ? (
                <ErrorState
                  variant="inline"
                  className={styles.stateNotice}
                  what="Could not load your recent activity."
                  detail={t('pleaseTryAgain')}
                  action={
                    <button type="button" className={styles.retryButton} onClick={retryActivity}>
                      <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                    </button>
                  }
                />
              ) : activityStatus === 'loading' ? (
                <LoadingState variant="inline" className={styles.stateNotice} message="Loading…" />
              ) : activity.length === 0 ? (
                <EmptyState
                  variant="inline"
                  className={styles.stateNotice}
                  message="No activity yet."
                  reason="nothing-yet"
                />
              ) : (
                <ul className={styles.activityList}>
                  {activity.map((entry) => (
                    <li key={entry.key}>
                      <span className={styles.activityText}>
                        <span className={styles.activityIcon} aria-hidden="true">
                          {entry.kind === 'search' ? (
                            <Search size={13} />
                          ) : entry.kind === 'saved' ? (
                            <Bookmark size={13} />
                          ) : (
                            <FileText size={13} />
                          )}
                        </span>
                        <span>{entry.text}</span>
                      </span>
                      <small>
                        {new Date(entry.at).toLocaleDateString(interfaceLocaleTag(locale))}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={styles.panel}>
              <h2>Top skills in your last search</h2>
              {!latestUsableRun && (
                <EmptyState
                  variant="inline"
                  className={styles.stateNotice}
                  message="Run a search to see this."
                  reason="awaiting-input"
                />
              )}
              {latestUsableRun && latestDetail.isError && (
                <ErrorState
                  variant="inline"
                  className={styles.stateNotice}
                  what="Could not load your top skills."
                  detail={t('pleaseTryAgain')}
                  action={
                    <button
                      type="button"
                      className={styles.retryButton}
                      onClick={() => void latestDetail.refetch()}
                    >
                      <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                    </button>
                  }
                />
              )}
              {latestUsableRun && topSkills.length === 0 && latestDetail.isSuccess && (
                <EmptyState
                  variant="inline"
                  className={styles.stateNotice}
                  message="No matched skills recorded for that search."
                  reason="nothing-yet"
                />
              )}
              {topSkills.length > 0 && (
                <ul className={styles.skillRankList}>
                  {topSkills.map(([skill, count], index) => (
                    <li key={skill}>
                      <span>
                        {index + 1}. {skill}
                      </span>
                      <span>{count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className={styles.panel}>
            <h2>Recent searches</h2>
            {runs.isPending && (
              <LoadingState
                variant="inline"
                className={styles.stateNotice}
                message="Loading searches…"
              />
            )}
            {runs.isError && (
              <ErrorState
                variant="inline"
                className={styles.stateNotice}
                what="Could not load your recent searches."
                detail="Refresh the page to try again."
                action={
                  <button className={styles.retryButton} onClick={() => runs.refetch()}>
                    <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                  </button>
                }
              />
            )}
            {runs.isSuccess && (runs.data?.items.length ?? 0) === 0 && (
              <EmptyState
                variant="inline"
                className={styles.stateNotice}
                message="No searches yet."
                reason="nothing-yet"
              />
            )}
            {(runs.data?.items.length ?? 0) > 0 && (
              <ul className={styles.runList}>
                {runs.data!.items.slice(0, 5).map((run) => (
                  <li key={run.id}>
                    {/* Names the run it is rendering (F-3): without `?run=`
                        every entry opened whichever run was most recent. */}
                    <Link href={`/jobs?run=${encodeURIComponent(run.id)}`} prefetch={false}>
                      <span>
                        <strong>{run.request.query}</strong>
                        <small>
                          {new Date(run.createdAt).toLocaleDateString(interfaceLocaleTag(locale))}
                        </small>
                      </span>
                      <span>{run.status}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className={styles.rightColumn}>
          <section className={styles.panel} aria-label="Your career progress">
            <h2>Your career progress {progressLoaded ? `${progressPercent}%` : ''}</h2>
            {!progressLoaded ? (
              <LoadingState variant="inline" className={styles.stateNotice} message="Loading…" />
            ) : (
              <>
                <div className={styles.progressBarTrack}>
                  <div
                    className={styles.progressBarFill}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <ul className={styles.checklist}>
                  {checks.map((check) => (
                    <li key={check.label}>
                      {check.done ? (
                        <Check size={15} aria-hidden="true" color="#157539" />
                      ) : (
                        <Circle size={15} aria-hidden="true" />
                      )}
                      <span data-done={check.done}>{check.label}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Link href="/resume" prefetch={false} className={styles.ctaLink}>
              Improve My Profile
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          </section>

          <section className={styles.panel} aria-label="Profile completeness">
            <h2>Profile completeness {completenessLoaded ? `${completenessPercent}%` : ''}</h2>
            <p className={styles.stateNotice}>
              Based on saved profile details. Optional contact details, links, and resume are not
              required.
            </p>
            {!completenessLoaded ? (
              profile.isError ? (
                <ErrorState
                  variant="inline"
                  className={styles.stateNotice}
                  what="Could not load your profile completeness."
                  detail={t('pleaseTryAgain')}
                  action={
                    <button
                      type="button"
                      className={styles.retryButton}
                      onClick={() => void profile.refetch()}
                    >
                      <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                    </button>
                  }
                />
              ) : (
                <LoadingState variant="inline" className={styles.stateNotice} message="Loading…" />
              )
            ) : (
              <>
                <div
                  className={styles.progressBarTrack}
                  role="progressbar"
                  aria-label="Profile completeness"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={completenessPercent}
                >
                  <div
                    className={styles.progressBarFill}
                    style={{ width: `${completenessPercent}%` }}
                  />
                </div>
                <ul className={styles.checklist}>
                  {completenessChecks.map((check) => (
                    <li key={check.id}>
                      {check.done ? (
                        <Check size={15} aria-hidden="true" color="#157539" />
                      ) : (
                        <Circle size={15} aria-hidden="true" />
                      )}
                      <span data-done={check.done}>{check.label}</span>
                    </li>
                  ))}
                </ul>
                <p className={styles.stateNotice}>
                  Education, experience, or projects can describe your background; we don&apos;t
                  verify these candidate-entered claims.
                </p>
              </>
            )}
            <Link href="/resume" prefetch={false} className={styles.ctaLink}>
              Complete your profile
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          </section>

          <section className={styles.aiPanel} aria-label="AI career assistant">
            <div className={styles.aiPanelHeader}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 15,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Sparkles size={16} aria-hidden="true" /> AI Career Assistant
              </h2>
              <span className={styles.aiBadge}>Not available yet</span>
            </div>
            <p className={styles.stateNotice}>
              CareerScope&apos;s AI features are not enabled in this build. When available, this
              will use only the deterministic evidence already shown on this page — never a
              replacement for it.
            </p>
          </section>

          <section className={styles.panel} aria-label="Quick actions">
            <h2>Quick actions</h2>
            <div className={styles.quickActions}>
              <Link href="/jobs" prefetch={false}>
                <span className={styles.statIcon} data-tone="blue">
                  <Search size={15} aria-hidden="true" />
                </span>
                Search jobs
                <ChevronRight size={14} aria-hidden="true" className={styles.quickActionChevron} />
              </Link>
              <Link href="/resume" prefetch={false}>
                <span className={styles.statIcon} data-tone="purple">
                  <UserRound size={15} aria-hidden="true" />
                </span>
                Update your resume
                <ChevronRight size={14} aria-hidden="true" className={styles.quickActionChevron} />
              </Link>
              <Link href="/saved" prefetch={false}>
                <span className={styles.statIcon} data-tone="green">
                  <Bookmark size={15} aria-hidden="true" />
                </span>
                View saved jobs
                <ChevronRight size={14} aria-hidden="true" className={styles.quickActionChevron} />
              </Link>
              <Link href="/applications" prefetch={false}>
                <span className={styles.statIcon} data-tone="purple">
                  <ClipboardCheck size={15} aria-hidden="true" />
                </span>
                Track Applications
                <ChevronRight size={14} aria-hidden="true" className={styles.quickActionChevron} />
              </Link>
              <Link href="/career-resources" prefetch={false}>
                <span className={styles.statIcon} data-tone="orange">
                  <TrendingUp size={15} aria-hidden="true" />
                </span>
                Explore Career Resources
                <ChevronRight size={14} aria-hidden="true" className={styles.quickActionChevron} />
              </Link>
            </div>
          </section>
        </div>
      </div>

      <div className={styles.proTip}>
        <span>
          <strong>Pro Tip:</strong> Complete your profile and add skills to improve your job
          matches.
        </span>
        <Link href="/resume" prefetch={false} className={styles.ctaLink}>
          Complete Profile
          <ChevronRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <p className={styles.footerQuote}>&quot;A smarter way to a brighter future.&quot;</p>
    </>
  );
}

export default DashboardContent;

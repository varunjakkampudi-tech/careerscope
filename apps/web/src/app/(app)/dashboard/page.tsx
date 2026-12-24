'use client';

import '@/lib/zod-config';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  Bookmark,
  Check,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Flag,
  MapPin,
  MoveRight,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  TrendingUp,
  UserRound,
  Users,
} from 'lucide-react';
import { SOURCE_LABELS, formatSalaryLabel } from '@careerscope/shared';
import { apiParsed } from '@/lib/api';
import {
  parseDashboardLeadPage,
  parseDashboardProfile,
  parseDashboardSearchDetail,
  parseOffers,
  parsePipeline,
  parseResumeList,
  parseSearchRuns,
  type DashboardLeadPage as LeadPage,
  type DashboardSearchDetail,
} from '@/lib/api-schemas';
import { panelState, statDisplay } from '@/lib/dashboard-state';
import { profileCompletenessChecks, profileCompletenessPercent } from '@/lib/profile-completeness';
import { ownerKey, useSession } from '@/lib/session';
import { SaveJob } from '@/components/saved-leads';
import { EmptyState, ErrorState, LoadingState, NoticeState } from '@/components/ui-states';
import fp from './page.module.css';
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

type Translate = (key: Parameters<typeof localizedText>[1]) => string;

function greeting(t: Translate) {
  const hour = new Date().getHours();
  if (hour < 12) return t('dashboardGreetingMorning');
  if (hour < 18) return t('dashboardGreetingAfternoon');
  return t('dashboardGreetingEvening');
}

function greetingNamed(t: Translate, firstName: string) {
  const hour = new Date().getHours();
  const key =
    hour < 12
      ? 'dashboardGreetingMorningName'
      : hour < 18
        ? 'dashboardGreetingAfternoonName'
        : 'dashboardGreetingEveningName';
  return t(key).replace('{value}', () => firstName);
}

// CS-38: a plain, honest relative-time label computed once per render from
// a real dataUpdatedAt timestamp - never a ticking clock/interval.
function freshnessLabel(updatedAt: number, t: Translate): string {
  const seconds = Math.max(0, Math.round((Date.now() - updatedAt) / 1000));
  if (seconds < 60) return t('dashboardUpdatedJustNow');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('dashboardUpdatedMinutesAgo').replace('{value}', String(minutes));
  const hours = Math.round(minutes / 60);
  return t('dashboardUpdatedHoursAgo').replace('{value}', String(hours));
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

  // Muse 5 panels from real owner data only: pipeline counts by status
  // and offer decision deadlines the candidate saved. Nothing is
  // estimated; empty data renders an honest empty state.
  const pipeline = useQuery({
    queryKey: ownerKey(owner, 'dashboard-pipeline'),
    queryFn: ({ signal }) => apiParsed('/pipeline', parsePipeline, { signal }),
    enabled: !!owner && authenticated,
    retry: 1,
  });
  const offers = useQuery({
    queryKey: ownerKey(owner, 'dashboard-offers'),
    queryFn: ({ signal }) => apiParsed('/offers', parseOffers, { signal }),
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
      .slice(0, 3);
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
        // Fill the slot with a function so a query containing "{value}"
        // is never mistaken for the slot itself.
        text: t('dashboardActivitySearched').replace('{value}', () => run.request.query),
        at: run.createdAt,
        kind: 'search',
      });
    }
    for (const lead of savedLeads.data?.items.slice(0, 3) ?? []) {
      entries.push({
        key: `lead-${lead.id}`,
        // Two slots: fill the company first, then the title through a
        // function, so user-entered text can never fill the wrong slot.
        text: t('dashboardActivitySaved')
          .replace('{count}', () => lead.data.company)
          .replace('{value}', () => lead.data.title),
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
        text: t('dashboardActivityUpdatedResume'),
        at: latestResume.createdAt,
        kind: 'resume',
      });
    }
    return entries.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t follows locale
  }, [runs.data, savedLeads.data, resumes.data, locale]);

  // Career progress reflects activity; profile completeness below is derived only
  // from saved profile fields and never from resume, application, or engagement data.
  const checks = useMemo(
    () => [
      {
        label: t('dashboardCheckResumeUploaded'),
        done: (resumes.data?.items ?? []).some((item) => item.status === 'parsed'),
      },
      {
        label: t('dashboardCheckSkillsAdded'),
        done: (profile.data?.profile?.preferences.techStack.length ?? 0) > 0,
      },
      {
        label: t('dashboardCheckPreferencesSet'),
        done: profile.data?.profile !== null && profile.data?.profile !== undefined,
      },
      { label: t('dashboardCheckAppliedRole'), done: (appliedLeads.data?.items.length ?? 0) > 0 },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t follows locale
    [resumes.data, profile.data, appliedLeads.data, locale],
  );
  const progressLoaded = resumes.isSuccess && profile.isSuccess && appliedLeads.isSuccess;
  const progressPercent = Math.round(
    (checks.filter((check) => check.done).length / checks.length) * 100,
  );
  const completenessChecks = profileCompletenessChecks(profile.data?.profile);
  const completenessLoaded = profile.isSuccess;
  const completenessPercent = profileCompletenessPercent(completenessChecks);
  const completenessLabels: Record<string, Parameters<typeof localizedText>[1]> = {
    contact: 'dashboardCompletenessContact',
    location: 'dashboardCompletenessLocation',
    background: 'dashboardCompletenessBackground',
    'target-role': 'dashboardCompletenessTargetRole',
    skills: 'dashboardCompletenessSkills',
  };
  const runStatusLabels: Record<string, Parameters<typeof localizedText>[1]> = {
    completed: 'dashboardRunStatusCompleted',
    partial: 'dashboardRunStatusPartial',
    failed: 'dashboardRunStatusFailed',
    cancelled: 'dashboardRunStatusCancelled',
    running: 'dashboardRunStatusRunning',
    queued: 'dashboardRunStatusQueued',
  };

  // CS-38: "freshness semantics" - an honest "as of" indicator for the
  // owner-scoped data on this page, computed only from each query's own
  // dataUpdatedAt (never a ticking clock/interval - this component adds no
  // background polling, per the ticket's own explicit prohibition). Only
  // shown once the primary queries have loaded at least once.
  const freshnessSources = [profile, resumes, runs, savedLeads, appliedLeads, pipeline, offers];
  const allLoadedOnce = freshnessSources.every((query) => query.dataUpdatedAt > 0);
  const lastUpdatedAt = allLoadedOnce
    ? Math.max(...freshnessSources.map((query) => query.dataUpdatedAt))
    : null;
  const refreshing = freshnessSources.some((query) => query.isFetching);
  const refreshAll = () => {
    for (const query of freshnessSources) void query.refetch();
    if (latestUsableRun) void latestDetail.refetch();
  };

  const pipelineCounts = new Map(
    (pipeline.data?.stages ?? []).map((stage) => [stage.status, stage.count]),
  );
  const pipelineStages = [
    { status: 'saved', label: t('dashboardPipelineSaved'), icon: Bookmark, tone: 'blue' },
    { status: 'applied', label: t('dashboardPipelineApplied'), icon: Send, tone: 'purple' },
    {
      status: 'interviewing',
      label: t('dashboardPipelineInterviewing'),
      icon: Users,
      tone: 'orange',
    },
    { status: 'offer', label: t('dashboardPipelineOffer'), icon: Award, tone: 'green' },
  ] as const;
  const pipelineTotal = pipelineStages.reduce(
    (sum, stage) => sum + (pipelineCounts.get(stage.status) ?? 0),
    0,
  );
  const deadlines = (offers.data?.items ?? [])
    .filter(
      (offer) =>
        offer.decisionDeadline !== null &&
        (offer.decisionStatus === 'pending' || offer.decisionStatus === 'negotiating'),
    )
    .sort((a, b) => a.decisionDeadline!.localeCompare(b.decisionDeadline!))
    .slice(0, 3)
    .map((offer) => {
      const due = new Date(`${offer.decisionDeadline}T00:00:00`);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const daysLeft = Math.round((due.getTime() - today.getTime()) / 86_400_000);
      return { offer, due, daysLeft };
    });

  const savedStat = statDisplay(savedLeads, countLabel(savedLeads.data));
  const appliedStat = statDisplay(appliedLeads, countLabel(appliedLeads.data));
  const activityQueries = [runs, savedLeads, resumes];
  const activityStatus = panelState(activityQueries);
  const retryActivity = () => {
    for (const query of activityQueries) if (query.isError) void query.refetch();
  };

  const firstName = profile.data?.profile?.candidate.fullName.trim().split(/\s+/)[0] || null;
  const targetRole = profile.data?.profile?.preferences.titles[0]?.trim() || null;
  const targetLocation = profile.data?.profile?.candidate.location.trim() || null;
  const upNextCheck = completenessChecks.find((check) => !check.done) ?? null;
  const savedTop = (savedLeads.data?.items ?? []).slice(0, 3);
  const maxSkillCount = topSkills[0]?.[1] ?? 0;

  // Weekly activity bars from real timestamps already loaded above
  // (search runs, saved leads, parsed resume) — never estimated hours.
  // Lists are capped pages, so this is "recent activity", labelled as such.
  const weekDays = useMemo(() => {
    const stamps: number[] = [];
    for (const run of runs.data?.items ?? []) stamps.push(new Date(run.createdAt).getTime());
    for (const lead of savedLeads.data?.items ?? [])
      stamps.push(new Date(lead.createdAt).getTime());
    for (const lead of appliedLeads.data?.items ?? [])
      stamps.push(new Date(lead.createdAt).getTime());
    for (const item of resumes.data?.items ?? []) {
      if (item.status === 'parsed') stamps.push(new Date(item.createdAt).getTime());
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(today);
      day.setDate(today.getDate() - (6 - index));
      const next = new Date(day);
      next.setDate(day.getDate() + 1);
      return {
        date: day,
        isToday: index === 6,
        count: stamps.filter((stamp) => stamp >= day.getTime() && stamp < next.getTime()).length,
      };
    });
  }, [runs.data, savedLeads.data, appliedLeads.data, resumes.data]);
  const weekTotal = weekDays.reduce((sum, day) => sum + day.count, 0);
  const weekMax = Math.max(1, ...weekDays.map((day) => day.count));
  const weekLoaded =
    runs.isSuccess && savedLeads.isSuccess && appliedLeads.isSuccess && resumes.isSuccess;

  return (
    <div className={fp.page}>
      <header className={fp.header}>
        <div className={fp.headerMain}>
          <h1>{firstName ? greetingNamed(t, firstName) : greeting(t)}</h1>
          {(targetRole || targetLocation) && (
            <div className={fp.targetRow}>
              {targetRole && (
                <span className={fp.targetPill}>
                  <span className={fp.targetDot} aria-hidden="true" />
                  {t('dashboardTargetLabel').replace('{value}', () => targetRole)}
                </span>
              )}
              {targetLocation && <span className={fp.targetMeta}>{targetLocation}</span>}
            </div>
          )}
          <p className={fp.heroSubtext}>{t('dashboardHeroSubtext')}</p>
          {lastUpdatedAt !== null && (
            <NoticeState as="div" tone="status" className={fp.freshnessRow}>
              <span>{freshnessLabel(lastUpdatedAt, t)}</span>
              <button
                type="button"
                onClick={refreshAll}
                disabled={refreshing}
                className={fp.freshnessRefresh}
              >
                <RefreshCw
                  size={13}
                  aria-hidden="true"
                  className={refreshing ? 'spin' : undefined}
                />
                {refreshing ? t('dashboardRefreshing') : t('dashboardRefresh')}
              </button>
            </NoticeState>
          )}
        </div>
        <div className={fp.headerActions}>
          <Link href="/resume" prefetch={false} className={fp.btnSecondary}>
            <FileText size={16} aria-hidden="true" /> {t('dashboardReviewResume')}
          </Link>
          <Link href="/jobs" prefetch={false} className={fp.btnPrimary}>
            <Search size={16} aria-hidden="true" /> {t('findJobs')}
          </Link>
        </div>
      </header>

      <div className={fp.rowWide}>
        <section className={fp.card} aria-label={t('dashboardProfileCompleteness')}>
          <div className={fp.cardHeaderRow}>
            <div>
              <p className={fp.eyebrow}>{t('dashboardJourneyTitle')}</p>
              <h2>
                {t('dashboardProfileCompleteness')}
                {completenessLoaded ? ` ${completenessPercent}%` : ''}
              </h2>
              <p className={fp.cardSub}>{t('dashboardJourneySubtext')}</p>
            </div>
            {completenessLoaded && (
              <span className={fp.bigPercent} aria-hidden="true">
                {completenessPercent}%
              </span>
            )}
          </div>
          {!completenessLoaded ? (
            profile.isError ? (
              <ErrorState
                variant="inline"
                className={fp.stateNotice}
                what={t('dashboardCompletenessError')}
                detail={t('pleaseTryAgain')}
                action={
                  <button
                    type="button"
                    className={fp.retryButton}
                    onClick={() => void profile.refetch()}
                  >
                    <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                  </button>
                }
              />
            ) : (
              <LoadingState variant="inline" className={fp.stateNotice} message={t('loading')} />
            )
          ) : (
            <>
              <div
                className={fp.progressTrack}
                role="progressbar"
                aria-label={t('dashboardProfileCompleteness')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={completenessPercent}
              >
                <div className={fp.progressFill} style={{ width: `${completenessPercent}%` }} />
              </div>
              <ul className={fp.checkList}>
                {completenessChecks.map((check) => (
                  <li key={check.id} data-done={check.done}>
                    <span className={fp.checkBox} aria-hidden="true">
                      {check.done ? <Check size={14} strokeWidth={3} /> : null}
                    </span>
                    <span className={fp.checkLabel}>
                      {completenessLabels[check.id]
                        ? t(completenessLabels[check.id]!)
                        : check.label}
                    </span>
                  </li>
                ))}
              </ul>
              <p className={fp.stateNotice}>{t('dashboardCompletenessNote')}</p>
              <div className={fp.upNextRow}>
                {upNextCheck ? (
                  <span className={fp.upNextText}>
                    <Flag size={15} aria-hidden="true" />
                    {t('dashboardUpNext').replace('{value}', () =>
                      completenessLabels[upNextCheck.id]
                        ? t(completenessLabels[upNextCheck.id]!)
                        : upNextCheck.label,
                    )}
                  </span>
                ) : (
                  <span className={fp.upNextText}>{t('dashboardCompletenessBasis')}</span>
                )}
                <Link href="/resume" prefetch={false} className={fp.viewAllLink}>
                  {t('dashboardCompleteProfile')}
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </>
          )}
        </section>

        <section className={fp.card} aria-label={t('dashboardWeeklyActivity')}>
          <div className={fp.cardHeaderRow}>
            <div>
              <h2>{t('dashboardWeeklyActivity')}</h2>
              <p className={fp.cardSub}>{t('dashboardWeeklyActivitySub')}</p>
            </div>
            {weekLoaded && (
              <div>
                <div className={fp.weekCount}>{weekTotal}</div>
                <div className={fp.weekCountSub}>{t('dashboardWeeklyActivityCount')}</div>
              </div>
            )}
          </div>
          {!weekLoaded ? (
            <LoadingState variant="inline" className={fp.stateNotice} message={t('loading')} />
          ) : (
            <>
              <div
                className={fp.weekBars}
                role="img"
                aria-label={`${t('dashboardWeeklyActivity')}: ${weekDays
                  .map(
                    (day) =>
                      `${day.date.toLocaleDateString(interfaceLocaleTag(locale), { weekday: 'short' })} ${day.count}`,
                  )
                  .join(', ')}`}
              >
                {weekDays.map((day) => (
                  <div className={fp.weekDay} key={day.date.toISOString()}>
                    <div className={fp.weekBarTrack}>
                      <div
                        className={fp.weekBar}
                        data-today={day.isToday}
                        data-zero={day.count === 0}
                        style={{
                          height: `${day.count === 0 ? 8 : Math.max(18, (day.count / weekMax) * 100)}%`,
                        }}
                      />
                    </div>
                    <span className={fp.weekDayLabel} data-today={day.isToday}>
                      {day.date.toLocaleDateString(interfaceLocaleTag(locale), {
                        weekday: 'short',
                      })}
                    </span>
                  </div>
                ))}
              </div>
              {weekTotal === 0 && (
                <p className={`${fp.stateNotice} ${fp.weekEmpty}`}>
                  {t('dashboardWeeklyActivityEmpty')}
                </p>
              )}
            </>
          )}
        </section>
      </div>

      <div className={fp.statRow}>
        <div className={fp.statCard}>
          <span className={fp.statIcon}>
            <Bookmark size={17} aria-hidden="true" />
          </span>
          <span
            className={fp.statValue}
            data-testid="dashboard-saved-count"
            aria-describedby={savedStat.hint ? 'dashboard-saved-hint' : undefined}
          >
            {savedStat.value}
          </span>
          <span className={fp.statLabel}>{t('dashboardSavedJobs')}</span>
          {!savedStat.hint && <span className={fp.statHint}>{t('dashboardSavedHint')}</span>}
          {savedStat.hint && (
            <span id="dashboard-saved-hint" className={fp.statHint}>
              {t('dashboardStatCouldNotLoad')}
            </span>
          )}
        </div>
        <div className={fp.statCard}>
          <span className={fp.statIcon}>
            <ClipboardCheck size={17} aria-hidden="true" />
          </span>
          <span
            className={fp.statValue}
            aria-describedby={appliedStat.hint ? 'dashboard-applied-hint' : undefined}
          >
            {appliedStat.value}
          </span>
          <span className={fp.statLabel}>{t('dashboardApplied')}</span>
          {!appliedStat.hint && <span className={fp.statHint}>{t('dashboardAppliedHint')}</span>}
          {appliedStat.hint && (
            <span id="dashboard-applied-hint" className={fp.statHint}>
              {t('dashboardStatCouldNotLoad')}
            </span>
          )}
        </div>
        <div className={fp.statCard}>
          <span className={fp.statIcon} data-tone="amber">
            <Search size={17} aria-hidden="true" />
          </span>
          <span className={fp.statValue}>
            {!latestUsableRun ? '—' : (jobCountLabel(latestDetail.data?.jobs) ?? '—')}
          </span>
          <span className={fp.statLabel}>{t('dashboardJobsInLastSearch')}</span>
          <span className={fp.statHint}>
            {latestUsableRun ? t('dashboardJobsHint') : t('dashboardRunSearchHint')}
          </span>
        </div>
        <div className={fp.statCard}>
          <span className={fp.statIcon} data-tone="amber">
            <TrendingUp size={17} aria-hidden="true" />
          </span>
          <span className={fp.statValue}>
            {recommended[0] ? `${Math.round(recommended[0].data.match!.score * 100)}%` : '—'}
          </span>
          <span className={fp.statLabel}>{t('dashboardBestMatch')}</span>
          <span className={fp.statHint}>
            {recommended[0] ? t('dashboardBestMatchHint') : t('dashboardRunSearchHint')}
          </span>
        </div>
      </div>

      <div className={fp.rowPair}>
        <section className={fp.card} aria-label={t('dashboardNextSteps')}>
          <div className={fp.cardHeaderRow}>
            <div>
              <h2>{t('dashboardNextSteps')}</h2>
              <p className={fp.cardSub}>{t('dashboardNextStepsSub')}</p>
            </div>
            {progressLoaded && (
              <span className={fp.donePill}>
                {t('dashboardStepsDone')
                  .replace('{count}', String(checks.filter((check) => check.done).length))
                  .replace('{value}', String(checks.length))}
              </span>
            )}
          </div>
          {!progressLoaded ? (
            <LoadingState variant="inline" className={fp.stateNotice} message={t('loading')} />
          ) : (
            <>
              <div
                className={fp.progressTrack}
                role="progressbar"
                aria-label={t('dashboardCareerProgress')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
              >
                <div className={fp.progressFill} style={{ width: `${progressPercent}%` }} />
              </div>
              <ul className={fp.checkList}>
                {checks.map((check) => (
                  <li key={check.label} data-done={check.done}>
                    <span className={fp.checkBox} aria-hidden="true">
                      {check.done ? <Check size={14} strokeWidth={3} /> : null}
                    </span>
                    <span className={fp.checkLabel}>{check.label}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className={fp.card} aria-label={t('dashboardTopSkillsTitle')}>
          <div className={fp.cardHeaderRow}>
            <div>
              <h2>{t('dashboardTopSkillsTitle')}</h2>
              <p className={fp.cardSub}>{t('dashboardJobsHint')}</p>
            </div>
            <Link href="/skills" prefetch={false} className={fp.viewAllLink}>
              {t('dashboardViewAll')}
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {!latestUsableRun && (
            <EmptyState
              variant="inline"
              className={fp.stateNotice}
              message={t('dashboardTopSkillsEmptyRun')}
              reason="awaiting-input"
            />
          )}
          {latestUsableRun && latestDetail.isError && (
            <ErrorState
              variant="inline"
              className={fp.stateNotice}
              what={t('dashboardTopSkillsError')}
              detail={t('pleaseTryAgain')}
              action={
                <button
                  type="button"
                  className={fp.retryButton}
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
              className={fp.stateNotice}
              message={t('dashboardTopSkillsNone')}
              reason="nothing-yet"
            />
          )}
          {topSkills.length > 0 && (
            <ul className={fp.skillList}>
              {topSkills.map(([skill, count]) => (
                <li key={skill}>
                  <div className={fp.skillMeta}>
                    <span>{skill}</span>
                    <span>{count}</span>
                  </div>
                  <div className={fp.skillTrack} aria-hidden="true">
                    <div
                      className={fp.skillFill}
                      style={{ width: `${maxSkillCount ? (count / maxSkillCount) * 100 : 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className={fp.rowPair}>
        <section className={fp.card} aria-label={t('dashboardDeadlinesTitle')}>
          <div className={fp.cardHeaderRow}>
            <div>
              <h2>{t('dashboardDeadlinesTitle')}</h2>
            </div>
            <Link href="/insights" prefetch={false} className={fp.viewAllLink}>
              {t('dashboardViewAll')}
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {offers.isPending ? (
            <LoadingState variant="inline" className={fp.stateNotice} message={t('loading')} />
          ) : offers.isError ? (
            <ErrorState
              variant="inline"
              className={fp.stateNotice}
              what={t('dashboardDeadlinesError')}
              detail={t('pleaseTryAgain')}
              action={
                <button
                  type="button"
                  className={fp.retryButton}
                  onClick={() => void offers.refetch()}
                >
                  <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                </button>
              }
            />
          ) : deadlines.length === 0 ? (
            <EmptyState
              variant="inline"
              className={fp.stateNotice}
              message={t('dashboardDeadlinesEmpty')}
              reason="nothing-yet"
            />
          ) : (
            <ul className={fp.rowList}>
              {deadlines.map(({ offer, due, daysLeft }) => (
                <li key={offer.id}>
                  <span className={fp.deadlineLeft}>
                    <span className={fp.deadlineDate} aria-hidden="true">
                      <span>
                        {due.toLocaleDateString(interfaceLocaleTag(locale), { month: 'short' })}
                      </span>
                      <strong>
                        {due.toLocaleDateString(interfaceLocaleTag(locale), { day: 'numeric' })}
                      </strong>
                    </span>
                    <span className={fp.rowMain}>
                      <strong>{offer.label}</strong>
                      <small>{due.toLocaleDateString(interfaceLocaleTag(locale))}</small>
                    </span>
                  </span>
                  <span
                    className={fp.deadlineBadge}
                    data-tone={daysLeft < 0 ? 'overdue' : daysLeft <= 3 ? 'soon' : 'open'}
                  >
                    {daysLeft < 0
                      ? t('dashboardDeadlineOverdue')
                      : daysLeft === 0
                        ? t('dashboardDeadlineDueToday')
                        : t('dashboardDeadlineDaysLeft').replace('{value}', String(daysLeft))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={fp.card} aria-label={t('dashboardSavedJobs')}>
          <div className={fp.cardHeaderRow}>
            <div>
              <h2>{t('dashboardSavedJobs')}</h2>
              <p className={fp.cardSub}>{t('dashboardSavedSub')}</p>
            </div>
            <Link href="/saved" prefetch={false} className={fp.viewAllLink}>
              {t('dashboardViewSavedJobs')}
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {savedLeads.isPending ? (
            <LoadingState variant="inline" className={fp.stateNotice} message={t('loading')} />
          ) : savedLeads.isError ? (
            <ErrorState
              variant="inline"
              className={fp.stateNotice}
              what={t('dashboardSavedError')}
              detail={t('pleaseTryAgain')}
              action={
                <button
                  type="button"
                  className={fp.retryButton}
                  onClick={() => void savedLeads.refetch()}
                >
                  <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                </button>
              }
            />
          ) : savedTop.length === 0 ? (
            <EmptyState
              variant="inline"
              className={fp.stateNotice}
              message={t('dashboardSavedEmpty')}
              reason="nothing-yet"
            />
          ) : (
            <ul className={fp.rowList}>
              {savedTop.map((lead) => (
                <li key={lead.id}>
                  <span className={fp.rowMain}>
                    <strong>{lead.data.title}</strong>
                    <small>{lead.data.company}</small>
                  </span>
                  <Link
                    href={`/saved?lead=${encodeURIComponent(lead.id)}`}
                    prefetch={false}
                    className={fp.viewAllLink}
                  >
                    {t('dashboardViewDetails')}
                    <ChevronRight size={14} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className={fp.rowPair}>
        <section className={fp.card}>
          <div className={fp.cardHeaderRow}>
            <h2>{t('dashboardRecommendedTitle')}</h2>
            <Link href="/jobs" prefetch={false} className={fp.viewAllLink}>
              {t('dashboardViewAllJobs')}
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {!latestUsableRun && (
            <EmptyState
              variant="inline"
              className={fp.stateNotice}
              message={t('dashboardRecommendedEmpty')}
              reason="awaiting-input"
            />
          )}
          {latestUsableRun && latestDetail.isPending && (
            <LoadingState variant="inline" className={fp.stateNotice} message={t('loading')} />
          )}
          {latestUsableRun && latestDetail.isError && (
            <ErrorState
              variant="inline"
              className={fp.stateNotice}
              what={t('dashboardRecommendedError')}
              detail={t('pleaseTryAgain')}
              action={
                <button
                  type="button"
                  className={fp.retryButton}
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
              className={fp.stateNotice}
              message={t('dashboardRecommendedNoScored')}
              reason="nothing-yet"
            />
          )}
          {recommended.length > 0 && (
            <div className={fp.jobCardList}>
              {recommended.map((job) => (
                <div className={fp.jobCard} key={job.id}>
                  <div className={fp.jobCardHeader}>
                    <span className={fp.jobCardLogo} aria-hidden="true">
                      {job.data.company.charAt(0).toUpperCase()}
                    </span>
                    <SaveJob
                      jobId={job.id}
                      csrf={session.data?.csrf ?? ''}
                      onOpen={(leadId) => router.push(`/saved?lead=${encodeURIComponent(leadId)}`)}
                      iconOnly
                    />
                  </div>
                  <span className={fp.jobCardTitle}>{job.data.title}</span>
                  <span className={fp.jobCardCompany}>{job.data.company}</span>
                  <span className={fp.jobCardMeta}>
                    <MapPin size={13} aria-hidden="true" />
                    <span>
                      {job.data.location}
                      {job.data.isRemote ? ` · ${t('remoteLabel')}` : ''}
                      {job.data.employmentType
                        ? ` · ${t(`employment_${job.data.employmentType}` as Parameters<typeof localizedText>[1])}`
                        : ''}
                    </span>
                  </span>
                  <div className={fp.jobCardPayRow}>
                    {job.data.salary ? (
                      <span className={fp.jobCardSalary} lang="en">
                        {formatSalaryLabel(
                          job.data.salary,
                          job.data.source === 'manual'
                            ? t('manualLeadSource')
                            : SOURCE_LABELS[job.data.source],
                        )}
                      </span>
                    ) : (
                      <span />
                    )}
                    <span className={fp.matchPill}>
                      <Check size={12} aria-hidden="true" strokeWidth={3} />
                      {t('dashboardMatchPercent').replace(
                        '{value}',
                        String(Math.round(job.data.match!.score * 100)),
                      )}
                    </span>
                  </div>
                  {job.data.match!.matchedSkills.length > 0 && (
                    <div className={fp.tagRow}>
                      {job.data.match!.matchedSkills.slice(0, 5).map((skill) => (
                        <span key={skill}>{skill}</span>
                      ))}
                    </div>
                  )}
                  <div className={fp.jobCardFooter}>
                    <a href={job.data.sourceUrl} target="_blank" rel="noreferrer">
                      {t('dashboardViewDetails')} <ChevronRight size={13} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={fp.card} aria-label={t('dashboardPipelineTitle')}>
          <div className={fp.cardHeaderRow}>
            <h2>{t('dashboardPipelineTitle')}</h2>
            <Link href="/applications" prefetch={false} className={fp.viewAllLink}>
              {t('dashboardViewAllApplications')}
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {pipeline.isPending ? (
            <LoadingState variant="inline" className={fp.stateNotice} message={t('loading')} />
          ) : pipeline.isError ? (
            <ErrorState
              variant="inline"
              className={fp.stateNotice}
              what={t('dashboardPipelineError')}
              detail={t('pleaseTryAgain')}
              action={
                <button
                  type="button"
                  className={fp.retryButton}
                  onClick={() => void pipeline.refetch()}
                >
                  <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                </button>
              }
            />
          ) : (
            <>
              <ol className={fp.pipelineStrip}>
                {pipelineStages.map((stage) => (
                  <li key={stage.status}>
                    <span className={fp.statIcon}>
                      <stage.icon size={17} aria-hidden="true" />
                    </span>
                    <span className={fp.pipelineStageText}>
                      <span>{stage.label}</span>
                      <strong>{pipelineCounts.get(stage.status) ?? 0}</strong>
                    </span>
                  </li>
                ))}
              </ol>
              <div className={fp.pipelineFooter}>
                <span>{t('dashboardPipelineTotal').replace('{value}', String(pipelineTotal))}</span>
                {lastUpdatedAt !== null && <span>{freshnessLabel(lastUpdatedAt, t)}</span>}
              </div>
            </>
          )}
          <div className={fp.upNextRow}>
            <span className={fp.upNextText}>
              <Sparkles size={15} aria-hidden="true" />
              {t('dashboardAssistantTitle')} · {t('dashboardAssistantNotAvailable')}
            </span>
            <Link href="/ai-assistant" prefetch={false} className={fp.viewAllLink}>
              {t('aiAssistant')}
              <MoveRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <p className={fp.stateNotice}>{t('dashboardAssistantBody')}</p>
        </section>
      </div>

      <div className={fp.rowPair}>
        <section className={fp.card}>
          <div className={fp.cardHeaderRow}>
            <h2>{t('dashboardRecentActivity')}</h2>
          </div>
          {activityStatus === 'error' ? (
            <ErrorState
              variant="inline"
              className={fp.stateNotice}
              what={t('dashboardActivityError')}
              detail={t('pleaseTryAgain')}
              action={
                <button type="button" className={fp.retryButton} onClick={retryActivity}>
                  <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                </button>
              }
            />
          ) : activityStatus === 'loading' ? (
            <LoadingState variant="inline" className={fp.stateNotice} message={t('loading')} />
          ) : activity.length === 0 ? (
            <EmptyState
              variant="inline"
              className={fp.stateNotice}
              message={t('dashboardActivityEmpty')}
              reason="nothing-yet"
            />
          ) : (
            <ul className={fp.activityList}>
              {activity.map((entry) => (
                <li key={entry.key}>
                  <span className={fp.activityText}>
                    <span className={fp.activityIcon} aria-hidden="true">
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
                  <small>{new Date(entry.at).toLocaleDateString(interfaceLocaleTag(locale))}</small>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={fp.card}>
          <div className={fp.cardHeaderRow}>
            <h2>{t('dashboardRecentSearches')}</h2>
          </div>
          {runs.isPending && (
            <LoadingState
              variant="inline"
              className={fp.stateNotice}
              message={t('loadingSearchHistory')}
            />
          )}
          {runs.isError && (
            <ErrorState
              variant="inline"
              className={fp.stateNotice}
              what={t('dashboardRecentSearchesError')}
              detail={t('dashboardRecentSearchesErrorDetail')}
              action={
                <button className={fp.retryButton} onClick={() => runs.refetch()}>
                  <RefreshCw size={13} aria-hidden="true" /> {t('retry')}
                </button>
              }
            />
          )}
          {runs.isSuccess && (runs.data?.items.length ?? 0) === 0 && (
            <EmptyState
              variant="inline"
              className={fp.stateNotice}
              message={t('dashboardRecentSearchesEmpty')}
              reason="nothing-yet"
            />
          )}
          {(runs.data?.items.length ?? 0) > 0 && (
            <ul className={fp.runList}>
              {runs.data!.items.slice(0, 5).map((run) => (
                <li key={run.id}>
                  <Link href={`/jobs?run=${encodeURIComponent(run.id)}`} prefetch={false}>
                    <span>
                      <strong>{run.request.query}</strong>
                      <small>
                        {new Date(run.createdAt).toLocaleDateString(interfaceLocaleTag(locale))}
                      </small>
                    </span>
                    <span>
                      {runStatusLabels[run.status] ? t(runStatusLabels[run.status]!) : run.status}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className={fp.card} aria-label={t('dashboardQuickActions')}>
        <h2>{t('dashboardQuickActions')}</h2>
        <div className={fp.quickActions}>
          <Link href="/jobs" prefetch={false}>
            <span className={fp.statIcon}>
              <Search size={15} aria-hidden="true" />
            </span>
            {t('dashboardSearchJobs')}
            <ChevronRight size={14} aria-hidden="true" className={fp.quickActionChevron} />
          </Link>
          <Link href="/resume" prefetch={false}>
            <span className={fp.statIcon}>
              <UserRound size={15} aria-hidden="true" />
            </span>
            {t('dashboardUpdateResume')}
            <ChevronRight size={14} aria-hidden="true" className={fp.quickActionChevron} />
          </Link>
          <Link href="/saved" prefetch={false}>
            <span className={fp.statIcon}>
              <Bookmark size={15} aria-hidden="true" />
            </span>
            {t('dashboardViewSavedJobs')}
            <ChevronRight size={14} aria-hidden="true" className={fp.quickActionChevron} />
          </Link>
          <Link href="/applications" prefetch={false}>
            <span className={fp.statIcon} data-tone="amber">
              <ClipboardCheck size={15} aria-hidden="true" />
            </span>
            {t('dashboardTrackApplications')}
            <ChevronRight size={14} aria-hidden="true" className={fp.quickActionChevron} />
          </Link>
          <Link href="/career-resources" prefetch={false}>
            <span className={fp.statIcon} data-tone="amber">
              <TrendingUp size={15} aria-hidden="true" />
            </span>
            {t('dashboardExploreResources')}
            <ChevronRight size={14} aria-hidden="true" className={fp.quickActionChevron} />
          </Link>
        </div>
      </section>

      <div className={fp.proTip}>
        <span>
          <strong>{t('dashboardProTipLabel')}</strong> {t('dashboardProTipBody')}
        </span>
        <Link href="/resume" prefetch={false} className={fp.ctaLink}>
          {t('dashboardCompleteProfileShort')}
          <ChevronRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <p className={fp.footerQuote}>{t('dashboardFooterQuote')}</p>
    </div>
  );
}

export default DashboardContent;

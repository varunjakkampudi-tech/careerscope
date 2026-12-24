'use client';
import { canWatchSearchRun, refreshSearchCache, resyncSearchRun } from '../lib/query-cache';

import '../lib/zod-config';
import { Suspense, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  LoaderCircle,
  MapPin,
  RefreshCw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import {
  JOB_SOURCE_PERMISSION_PENDING_MESSAGE,
  LAUNCH_JOB_SOURCE_CANDIDATES,
  SOURCE_LABELS,
  assessJobTrust,
  compensationBreakdownLabel,
  formatSalaryLabel,
  salaryFreshness,
  jobFeedbackReasons,
  type CreateSearch,
  type JobFeedbackReason,
} from '@careerscope/shared';
import { ApiError, apiJson, apiParsed, SESSION_EXPIRED_EVENT } from '@/lib/api';
import {
  parseJobFeedback,
  parseJobSourceCatalog,
  parseSearchCreated,
  parseSearchDetail,
  parseSearchHistoryCleared,
  parseSearchRuns,
  type SearchDetail,
} from '@/lib/api-schemas';
import { summarizeRecentSourceHealth } from '@/lib/source-health';
import { postingPossiblyClosed } from '@/lib/posting-freshness';
import {
  parseProgressEventData,
  parseSnapshotEventData,
  sourceProgressRows,
} from '@/lib/search-progress';
import type { SearchSourceProgress } from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { paginateSearchResults } from '@/lib/search-pagination';
import {
  emptySearchResultFilters,
  filterSearchResults,
  similarListingGroups,
  type SearchResultFilters,
  type SearchResultSort,
} from '@/lib/search-results';
import { ownerKey, useSession } from '@/lib/session';
import { SaveJob } from '@/components/saved-leads';
import MatchEvidence from '@/components/match-evidence';
import { EmptyState, ErrorState, LoadingState, NoticeState } from '@/components/ui-states';
import styles from './job-search-view.module.css';

const sourceNames = {
  remoteok: 'Remote OK',
  himalayas: 'Himalayas',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workable: 'Workable',
};
type LaunchSource = (typeof LAUNCH_JOB_SOURCE_CANDIDATES)[number];
const feedbackLabelKeys = {
  irrelevant: 'feedbackIrrelevant',
  duplicate: 'feedbackDuplicate',
  incorrect: 'feedbackIncorrect',
  unavailable: 'feedbackUnavailable',
  suspicious: 'feedbackSuspicious',
} as const satisfies Record<JobFeedbackReason, Parameters<typeof localizedText>[1]>;

// Known run statuses are localized by their stable id; an unknown status
// renders exactly as received rather than being guessed at.
const runStatusLabelKeys: Record<string, Parameters<typeof localizedText>[1]> = {
  queued: 'searchRunStatus_queued',
  running: 'searchRunStatus_running',
  completed: 'searchRunStatus_completed',
  partial: 'searchRunStatus_partial',
  failed: 'searchRunStatus_failed',
  cancelled: 'searchRunStatus_cancelled',
};
function runStatusLabel(locale: 'en' | 'te' | 'hi', status: string): string {
  const key = runStatusLabelKeys[status];
  return key ? localizedText(locale, key) : status;
}

function relativeTime(iso: string | null, locale: 'en' | 'te' | 'hi'): string | null {
  if (!iso) return null;
  const timestamp = new Date(iso).getTime();
  if (!Number.isFinite(timestamp)) return null;
  const ms = Date.now() - timestamp;
  const days = Math.floor(ms / 86_400_000);
  if (locale === 'en') {
    if (days <= 0) return 'Today';
    if (days === 1) return '1 day ago';
    if (days < 30) return `${days} days ago`;
  } else {
    const languageTag = locale === 'te' ? 'te-IN' : 'hi-IN';
    const formatter = new Intl.RelativeTimeFormat(languageTag, { numeric: 'auto' });
    if (days <= 0) return formatter.format(0, 'day');
    if (days < 30) return formatter.format(-days, 'day');
  }
  const months = Math.floor(days / 30);
  if (locale !== 'en') {
    const languageTag = locale === 'te' ? 'te-IN' : 'hi-IN';
    return new Intl.RelativeTimeFormat(languageTag, { numeric: 'auto' }).format(-months, 'month');
  }
  return months === 1 ? '1 month ago' : `${months} months ago`;
}

function JobFeedback({
  jobId,
  csrf,
  reason: savedReason,
  onSaved,
}: {
  jobId: string;
  csrf: string;
  reason: JobFeedbackReason | null;
  onSaved: (reason: JobFeedbackReason) => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [draftReason, setDraftReason] = useState<JobFeedbackReason | '' | null>(null);
  const reason = draftReason ?? savedReason ?? '';
  const feedback = useMutation({
    mutationFn: (nextReason: JobFeedbackReason) =>
      apiParsed(`/search-jobs/${jobId}/feedback`, parseJobFeedback, {
        method: 'PUT',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ reason: nextReason }),
      }),
    onSuccess: (result) => {
      onSaved(result.reason);
      setDraftReason(null);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reason && reason !== savedReason && !feedback.isPending) feedback.mutate(reason);
  }

  return (
    <form className="job-feedback" onSubmit={submit} lang={locale}>
      <label>
        <span>{t('reportPostingIssue')}</span>
        <select
          value={reason}
          onChange={(event) => {
            feedback.reset();
            const next = event.target.value as JobFeedbackReason | '';
            setDraftReason(next === (savedReason ?? '') ? null : next);
          }}
          disabled={feedback.isPending}
        >
          <option value="">{t('chooseFeedbackReason')}</option>
          {jobFeedbackReasons.map((value) => (
            <option key={value} value={value}>
              {t(feedbackLabelKeys[value])}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={!reason || feedback.isPending || reason === savedReason}>
        {feedback.isPending
          ? t('savingFeedback')
          : savedReason
            ? t('updateFeedback')
            : t('sendFeedback')}
      </button>
      {feedback.error && <NoticeState tone="alert" message={t('feedbackSaveError')} />}
      <NoticeState tone="status" ariaAtomic>
        {savedReason && draftReason === null && !feedback.isPending && !feedback.error
          ? t(savedReason === 'suspicious' ? 'feedbackReportedForReview' : 'feedbackRecorded')
          : ''}
      </NoticeState>
    </form>
  );
}

// The search/discovery workspace, mechanically extracted from the former
// monolithic page.tsx onto its own real route (CS-6). The visual/behavioural
// redesign this ticket's sibling tickets call for (CS-16 actionable results,
// CS-17 job detail view, CS-18 explainable match score, CS-19 coherent
// save/shortlist flow) is deliberately NOT done here — this move only gives
// each a real, independent route to be rewritten on, rather than bundling a
// large visual change into the routing/auth-boundary change.
function JobSearchWorkspace() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const cache = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const session = useSession();
  // CS-61: present exactly when authenticated.
  const owner = session.data?.owner;
  const [selected, setSelected] = useState<string | null>(null);
  const rerunHintId = useId();
  const [resultView, setResultView] = useState<{
    runId: string | undefined;
    filters: SearchResultFilters;
    sort: SearchResultSort;
    page: number;
  }>({ runId: undefined, filters: emptySearchResultFilters, sort: 'match', page: 1 });
  const filterInputRef = useRef<HTMLInputElement>(null);
  const keyboardHelpRef = useRef<HTMLDetailsElement>(null);
  const pageStatusRef = useRef<HTMLSpanElement>(null);
  const [sourceSelection, setSourceSelection] = useState<CreateSearch['sources'] | null>(null);
  const [useProfileTitles, setUseProfileTitles] = useState(false);
  const [historyMessage, setHistoryMessage] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState('');
  const [historyStatus, setHistoryStatus] = useState('all');
  // Per-source progress (8.06) received live over SSE, keyed by run so a
  // selection change never shows another run's sources.
  const [liveSourceProgress, setLiveSourceProgress] = useState<{
    runId: string;
    events: { sourceProgress: SearchSourceProgress }[];
  } | null>(null);

  const sourceCatalog = useQuery({
    queryKey: ownerKey(owner, 'job-sources'),
    queryFn: ({ signal }) => apiParsed('/job-sources', parseJobSourceCatalog, { signal }),
    enabled: !!owner && session.data?.authenticated === true,
    retry: 1,
  });
  const firstAvailableSource = sourceCatalog.data?.items.find((source) => source.available)?.id;
  const sources =
    sourceSelection ?? (firstAvailableSource ? [firstAvailableSource] : ([] as LaunchSource[]));

  const runs = useQuery({
    queryKey: ownerKey(owner, 'searches'),
    queryFn: ({ signal }) => apiParsed('/searches', parseSearchRuns, { signal }),
    enabled: !!owner && session.data?.authenticated === true,
    refetchInterval: 5000,
    retry: 1,
  });
  const recentSourceHealth = summarizeRecentSourceHealth(runs.data?.items ?? []);
  // The run being viewed is addressable (CS forensic audit F-3): a link to a
  // specific discovery run must open THAT run, not whichever one happens to be
  // newest. The URL wins when it carries a nonempty `?run=`, so back/forward and a shared
  // or bookmarked link are all authoritative; with a missing or empty parameter the
  // previous behaviour — local selection, else the most recent run — is
  // unchanged. An unknown, foreign-owner or malformed id is simply a run the
  // API refuses (404/400) and surfaces in this view's existing error state;
  // it is never trusted client-side.
  const runParam = params.get('run') || null;
  const selectedId = runParam ?? selected ?? runs.data?.items[0]?.id;
  // Reset the workspace result inputs when the actual selection changes, including
  // browser history and URL navigation. An untouched intervening run must still reset them.
  if (resultView.runId !== selectedId) {
    setResultView({
      runId: selectedId,
      filters: emptySearchResultFilters,
      sort: 'match',
      page: 1,
    });
  }
  const {
    filters,
    sort: resultSort,
    page: resultPage,
  } = resultView.runId === selectedId
    ? resultView
    : { filters: emptySearchResultFilters, sort: 'match' as SearchResultSort, page: 1 };
  const filter = filters.text;
  const updateFilters = (patch: Partial<SearchResultFilters>) =>
    setResultView((current) => ({
      runId: selectedId,
      filters: {
        ...(current.runId === selectedId ? current.filters : emptySearchResultFilters),
        ...patch,
      },
      sort: current.runId === selectedId ? current.sort : 'match',
      page: 1,
    }));
  const updateSort = (sort: SearchResultSort) =>
    setResultView((current) => ({
      runId: selectedId,
      filters: current.runId === selectedId ? current.filters : emptySearchResultFilters,
      sort,
      page: 1,
    }));
  const updatePage = (page: number) =>
    setResultView((current) => ({ ...current, runId: selectedId, page }));
  // Keeps the address bar in step with the selection so the view stays
  // linkable. `push` for a deliberate pick (back returns to the previous run),
  // `replace` for a run this view just created on the owner's behalf — that
  // was never a navigation the owner made.
  function showRun(runId: string, history: 'push' | 'replace' = 'push') {
    setSelected(runId);
    const next = new URLSearchParams(params.toString());
    next.set('run', runId);
    const target = `${pathname}?${next.toString()}`;
    if (history === 'replace') router.replace(target, { scroll: false });
    else router.push(target, { scroll: false });
  }
  const detail = useQuery({
    queryKey: ownerKey(owner, 'searches', selectedId),
    enabled: !!owner && !!selectedId && session.data?.authenticated === true,
    queryFn: ({ signal }) => apiParsed(`/searches/${selectedId}`, parseSearchDetail, { signal }),
    retry: 1,
    refetchInterval: (query) =>
      canWatchSearchRun(query.state.data?.status, query.state.error) ? 10000 : false,
  });
  const search = useMutation({
    mutationFn: (request: CreateSearch) =>
      apiParsed('/searches', parseSearchCreated, {
        method: 'POST',
        headers: {
          'x-csrf-token': session.data?.csrf ?? '',
          'idempotency-key': crypto.randomUUID(),
        },
        body: JSON.stringify(request),
      }),
    onSuccess: (result) => {
      showRun(result.runId, 'replace');
      exportSearch.reset();
      void refreshSearchCache(cache, owner);
    },
  });
  const cancel = useMutation({
    mutationFn: (runId: string) =>
      apiJson(`/searches/${runId}/cancel`, {
        method: 'POST',
        headers: { 'x-csrf-token': session.data?.csrf ?? '' },
      }),
    onSettled: (_data, _error, runId) => {
      void refreshSearchCache(cache, owner, runId);
    },
  });
  // 8.05 search-history delete/clear: settled runs only (the API refuses a
  // queued/running run with 409); saved jobs keep their own snapshot.
  const forgetRunSelection = (runIds: readonly string[]) => {
    if (!selectedId || !runIds.includes(selectedId)) return;
    setSelected(null);
    const next = new URLSearchParams(params.toString());
    next.delete('run');
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const deleteRun = useMutation({
    mutationFn: (runId: string) =>
      apiJson(`/searches/${runId}`, {
        method: 'DELETE',
        headers: { 'x-csrf-token': session.data?.csrf ?? '' },
      }),
    onSuccess: (_data, runId) => {
      setHistoryMessage(t('searchHistoryDeleted'));
      forgetRunSelection([runId]);
      cache.removeQueries({ queryKey: ownerKey(owner, 'searches', runId), exact: true });
      void refreshSearchCache(cache, owner);
    },
  });
  const clearHistory = useMutation({
    mutationFn: () =>
      apiParsed('/searches', parseSearchHistoryCleared, {
        method: 'DELETE',
        headers: { 'x-csrf-token': session.data?.csrf ?? '' },
      }),
    onSuccess: (result) => {
      setHistoryMessage(localizedValue(locale, 'searchHistoryCleared', String(result.deleted)));
      const settledIds = (runs.data?.items ?? [])
        .filter((run) => ['completed', 'partial', 'failed', 'cancelled'].includes(run.status))
        .map((run) => run.id);
      forgetRunSelection(settledIds);
      for (const runId of settledIds)
        cache.removeQueries({ queryKey: ownerKey(owner, 'searches', runId), exact: true });
      void refreshSearchCache(cache, owner);
    },
  });
  const exportSearch = useMutation({
    mutationFn: async (runId: string) => {
      const result = await apiJson(`/searches/${runId}/export`);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }),
      );
      const link = document.createElement('a');
      try {
        link.href = url;
        link.download = `careerscope-search-${runId}.json`;
        document.body.append(link);
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    },
  });

  const streamActive =
    session.data?.authenticated === true && canWatchSearchRun(detail.data?.status, detail.error);
  useEffect(() => {
    if (!streamActive || !selectedId) return;
    const source = new EventSource(`/api/searches/${selectedId}/events`);
    const refresh = () => {
      void refreshSearchCache(cache, owner, selectedId);
    };
    source.addEventListener('progress', (event) => {
      const progress = parseProgressEventData((event as MessageEvent<string>).data);
      if (progress)
        setLiveSourceProgress((current) => ({
          runId: selectedId,
          events: [
            ...(current?.runId === selectedId ? current.events : []),
            { sourceProgress: progress },
          ].slice(-50),
        }));
      refresh();
    });
    source.addEventListener('reset', () => {
      void resyncSearchRun(cache, owner, selectedId);
    });
    source.addEventListener('snapshot', (event) => {
      // Cursor predated the retained window (8.08): the snapshot names the
      // run state and retained bounds; resync from run detail regardless.
      parseSnapshotEventData((event as MessageEvent<string>).data);
      void resyncSearchRun(cache, owner, selectedId);
    });
    source.addEventListener('settled', () => {
      source.close();
      refresh();
    });
    source.addEventListener('session-expired', () => {
      source.close();
      // Single centralized handler now (AuthenticatedShell listens for
      // SESSION_EXPIRED_EVENT) — Independent Reviewer finding 3, 2026-09-23:
      // this used to also call router.replace('/sign-in?expired=1') itself while
      // AuthenticatedShell separately replaced to plain '/sign-in' on the same
      // tick, a last-write-wins race that could silently drop the query
      // param. One dispatch, one listener, one redirect target.
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      cache.removeQueries({ queryKey: ['searches'] });
      cache.removeQueries({ queryKey: ['profile'] });
      cache.removeQueries({ queryKey: ['leads'] });
    });
    return () => source.close();
  }, [cache, owner, selectedId, streamActive]);

  function startSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (sources.length)
      search.mutate({
        // Stored run label sent to the API as data, not interface copy:
        // it stays in English so source queries never change with the
        // interface language.
        query: useProfileTitles ? 'Saved target roles' : String(data.get('query')),
        sources,
        origin: 'manual',
        ...(useProfileTitles ? { useProfileTitles: true } : {}),
      });
  }

  const availableSources = new Set(
    sourceCatalog.data?.items.filter((source) => source.available).map((source) => source.id) ?? [],
  );
  const permissionReviewPending =
    sourceCatalog.data?.items.some(
      (source) => source.unavailableReason === JOB_SOURCE_PERMISSION_PENDING_MESSAGE,
    ) ?? false;
  const hasAvailableSelection = sources.some((source) =>
    availableSources.has(source as LaunchSource),
  );
  const currentRun = detail.data;
  const canRerunCurrentSearch =
    currentRun &&
    ['completed', 'partial', 'failed', 'cancelled'].includes(currentRun.status) &&
    currentRun.request.sources.length > 0 &&
    sourceCatalog.isSuccess &&
    currentRun.request.sources.every((source) => availableSources.has(source as LaunchSource));
  const filteredResults = filterSearchResults(
    (detail.data?.jobs ?? []).map((job) => ({
      ...job,
      data: {
        ...job.data,
        matchScore: job.data.match?.score ?? null,
        rankingScore: job.data.match?.ranking?.hybridScore ?? null,
      },
    })),
    filters,
    resultSort,
  );
  const jobs = filteredResults.items;
  const resultPageWindow = paginateSearchResults(jobs, resultPage);
  // Duplicate grouping (6.05) over all filtered results, not just the page:
  // resemblance only, nothing is hidden or merged.
  const similarGroups = similarListingGroups(jobs);

  // Keyboard-first search (8.12): / or f filter, j/k move between jobs, n/p
  // pages, ? help. Ignored while typing, with modifiers, or in a dialog.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      )
        return;
      if (document.querySelector('dialog[open]')) return;
      if (event.key === '/' || event.key === 'f') {
        event.preventDefault();
        filterInputRef.current?.focus();
      } else if (event.key === '?') {
        const help = keyboardHelpRef.current;
        if (help) {
          help.open = !help.open;
          if (help.open) help.querySelector('summary')?.focus();
        }
      } else if (event.key === 'j' || event.key === 'k') {
        const summaries = [...document.querySelectorAll<HTMLElement>('.job-list .job > summary')];
        if (summaries.length === 0) return;
        const index = summaries.indexOf(document.activeElement as HTMLElement);
        const next =
          event.key === 'j'
            ? summaries[Math.min(summaries.length - 1, index + 1)]
            : summaries[Math.max(0, index - 1)];
        next?.focus();
      } else if (event.key === 'n' && resultPageWindow.page < resultPageWindow.pageCount) {
        updatePage(resultPageWindow.page + 1);
      } else if (event.key === 'p' && resultPageWindow.page > 1) {
        updatePage(resultPageWindow.page - 1);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // updatePage is recreated per render; page window values are the inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultPageWindow.page, resultPageWindow.pageCount, selectedId]);

  return (
    <div className="workspace">
      <aside className="history" lang={locale}>
        <h2 className={styles.historyHeading}>{t('searchHistoryHeading')}</h2>
        {runs.isPending && <LoadingState message={t('loadingSearchHistory')} />}
        {runs.error && (
          <ErrorState
            title={t('searchHistoryErrorTitle')}
            message={
              locale === 'en' && runs.error instanceof ApiError
                ? runs.error.message
                : t('searchHistoryErrorDetail')
            }
            onRetry={() => runs.refetch()}
            retryLabel={t('retry')}
          />
        )}
        {runs.data?.items.length === 0 && (
          // No runs at all: the "nothing yet" case. A filter with no
          // matches is handled separately below (reason="filtered").
          <EmptyState variant="inline" reason="nothing-yet" message={t('noSearchHistory')} />
        )}
        {runs.data && runs.data.items.length > 0 && (
          <>
            <div className={styles.historyFilter}>
              <label>
                {t('searchHistoryFilterLabel')}
                <input
                  type="search"
                  value={historyFilter}
                  placeholder={t('searchHistoryFilterPlaceholder')}
                  onChange={(event) => setHistoryFilter(event.target.value)}
                />
              </label>
              <label>
                {t('searchHistoryStatusAll')}
                <select
                  value={historyStatus}
                  onChange={(event) => setHistoryStatus(event.target.value)}
                >
                  <option value="all">{t('searchHistoryStatusAll')}</option>
                  {[...new Set(runs.data.items.map((run) => run.status))].map((status) => (
                    <option key={status} value={status}>
                      {runStatusLabel(locale, status)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className={styles.historyRetention}>{t('searchHistoryRetention')}</p>
            {runs.data.items.filter(
              (run) =>
                (historyStatus === 'all' || run.status === historyStatus) &&
                run.request.query.toLowerCase().includes(historyFilter.trim().toLowerCase()),
            ).length === 0 && (
              <EmptyState
                variant="inline"
                reason="filtered"
                message={t('searchHistoryNoMatches')}
              />
            )}
            <nav aria-label={t('searchHistoryLabel')}>
              {runs.data.items
                .filter(
                  (run) =>
                    (historyStatus === 'all' || run.status === historyStatus) &&
                    run.request.query.toLowerCase().includes(historyFilter.trim().toLowerCase()),
                )
                .map((run) => (
                  <div key={run.id} className={styles.historyItem}>
                    <button
                      aria-current={selectedId === run.id ? 'true' : undefined}
                      onClick={() => {
                        showRun(run.id);
                        cancel.reset();
                        exportSearch.reset();
                      }}
                    >
                      <strong lang="und">{run.request.query}</strong>
                      <span>
                        <span>{runStatusLabel(locale, run.status)}</span> &middot;{' '}
                        {new Date(run.createdAt).toLocaleDateString(
                          locale === 'en' ? 'en-IN' : locale === 'te' ? 'te-IN' : 'hi-IN',
                        )}
                      </span>
                    </button>
                    {['completed', 'partial', 'failed', 'cancelled'].includes(run.status) && (
                      <button
                        type="button"
                        className={styles.historyDelete}
                        aria-label={localizedValue(
                          locale,
                          'searchHistoryDeleteLabel',
                          run.request.query,
                        )}
                        title={t('searchHistoryDelete')}
                        disabled={deleteRun.isPending || clearHistory.isPending}
                        onClick={() => {
                          if (window.confirm(t('searchHistoryDeleteConfirm'))) {
                            setHistoryMessage(null);
                            deleteRun.mutate(run.id);
                          }
                        }}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
            </nav>
            {runs.data.items.some((run) =>
              ['completed', 'partial', 'failed', 'cancelled'].includes(run.status),
            ) && (
              <button
                type="button"
                className={styles.historyClear}
                disabled={deleteRun.isPending || clearHistory.isPending}
                onClick={() => {
                  if (window.confirm(t('searchHistoryClearConfirm'))) {
                    setHistoryMessage(null);
                    clearHistory.mutate();
                  }
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                {t('searchHistoryClear')}
              </button>
            )}
            {historyMessage && (
              <NoticeState tone="status" className={styles.historyStatus}>
                {historyMessage}
              </NoticeState>
            )}
            {(deleteRun.error || clearHistory.error) && (
              <ErrorState
                variant="inline"
                what={t('searchHistoryActionError')}
                detail={
                  locale === 'en'
                    ? (deleteRun.error?.message ?? clearHistory.error?.message ?? '')
                    : ''
                }
              />
            )}
          </>
        )}
        {runs.data && runs.data.items.length > 0 && (
          <section className={styles.sourceHealth} aria-labelledby="source-health-heading">
            <h3 id="source-health-heading">{t('sourceHealthHeading')}</h3>
            <p>{t('sourceHealthScope')}</p>
            {recentSourceHealth.length === 0 ? (
              <p>{t('sourceHealthNone')}</p>
            ) : (
              <ul>
                {recentSourceHealth.map((summary) => {
                  const latest =
                    summary.latestStatus === 'completed'
                      ? t('sourceHealthCompleted')
                      : summary.latestStatus === 'empty'
                        ? t('sourceHealthEmpty')
                        : summary.latestErrorCode === 'source_permission_pending'
                          ? t('sourceHealthPermissionPending')
                          : summary.latestErrorCode === 'source_suspended'
                            ? t('sourceHealthSuspended')
                            : t('sourceHealthFailed');
                  return (
                    <li key={summary.source}>
                      <strong>{sourceNames[summary.source]}</strong>
                      <span>
                        {t('sourceHealthLatest')}: {latest} · {t('sourceHealthObservations')}:{' '}
                        {summary.observations}
                      </span>
                      <span>
                        {summary.completed} {t('sourceHealthCompleted')} · {summary.empty}{' '}
                        {t('sourceHealthEmpty')} ·{' '}
                        {summary.failed - summary.permissionPending - summary.suspended}{' '}
                        {t('sourceHealthFailed')}
                        {summary.permissionPending > 0 &&
                          ` · ${summary.permissionPending} ${t('sourceHealthPermissionPending')}`}
                        {summary.suspended > 0 &&
                          ` · ${summary.suspended} ${t('sourceHealthSuspended')}`}
                      </span>
                      <span>
                        {t('sourceHealthAccepted')}: {summary.accepted}
                      </span>
                      {summary.latestDurationMs !== null && (
                        <span>
                          {t('sourceHealthLatestDuration')}:{' '}
                          {new Intl.NumberFormat(locale, {
                            style: 'unit',
                            unit: 'millisecond',
                          }).format(summary.latestDurationMs)}
                        </span>
                      )}
                      <span>
                        {t('sourceHealthLatestRun')}:{' '}
                        {new Date(summary.latestRunAt).toLocaleString(
                          locale === 'en' ? 'en-IN' : locale === 'te' ? 'te-IN' : 'hi-IN',
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </aside>
      <section className="results">
        <div className="section-heading" lang={locale}>
          <div>
            <p className="eyebrow">{t('searchWorkspaceEyebrow')}</p>
            <h1>{t('findYourNextRole')}</h1>
          </div>
        </div>
        <fieldset
          className={styles.sourceOptions}
          lang={locale}
          disabled={search.isPending || sourceCatalog.isPending || !!sourceCatalog.error}
          aria-describedby="source-availability"
        >
          <legend>{t('searchSourcesLegend')}</legend>
          {LAUNCH_JOB_SOURCE_CANDIDATES.map((source) => {
            const entry = sourceCatalog.data?.items.find((item) => item.id === source);
            const reasonId = `job-source-${source}-reason`;
            const hasPermissionBlock =
              entry?.unavailableReason === JOB_SOURCE_PERMISSION_PENDING_MESSAGE;
            return (
              <label key={source} className={!entry?.available ? styles.disabledSource : undefined}>
                <input
                  type="checkbox"
                  aria-label={sourceNames[source] ?? SOURCE_LABELS[source]}
                  checked={sources.includes(source as CreateSearch['sources'][number])}
                  disabled={!entry?.available || search.isPending || sourceCatalog.isPending}
                  // No reference until the catalog has answered: there is no reason element to point at yet.
                  aria-describedby={
                    entry && !entry.available
                      ? hasPermissionBlock
                        ? 'source-availability'
                        : reasonId
                      : undefined
                  }
                  onChange={(event) =>
                    setSourceSelection((current) => {
                      const currentSelection =
                        current ?? (firstAvailableSource ? [firstAvailableSource] : []);
                      return event.target.checked
                        ? [...currentSelection, source as CreateSearch['sources'][number]]
                        : currentSelection.filter((selectedSource) => selectedSource !== source);
                    })
                  }
                />
                <span className="source-option-copy">
                  <span>{sourceNames[source] ?? SOURCE_LABELS[source]}</span>
                  {entry && !entry.available && !hasPermissionBlock && (
                    <span id={reasonId} className="source-unavailable-reason">
                      {t('sourceUnavailable')}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </fieldset>
        <NoticeState id="source-availability" tone="status" ariaLive="polite" lang={locale}>
          {sourceCatalog.isPending
            ? t('checkingApprovedSources')
            : sourceCatalog.error
              ? t('sourceAvailabilityError')
              : permissionReviewPending
                ? t('sourcePermissionPending')
                : availableSources.size === 0
                  ? t('noApprovedSources')
                  : undefined}
        </NoticeState>
        {sourceCatalog.error && (
          <div lang={locale}>
            <ErrorState
              variant="inline"
              what={t('jobSourcesErrorTitle')}
              detail={
                locale === 'en' && sourceCatalog.error instanceof ApiError
                  ? sourceCatalog.error.message
                  : t('searchConnectionError')
              }
              action={
                <button type="button" onClick={() => void sourceCatalog.refetch()}>
                  {t('retry')}
                </button>
              }
            />
          </div>
        )}
        <form className="search-form" onSubmit={startSearch} lang={locale}>
          <label className="discovery-mode">
            <span className="sr-only">{t('discoveryMode')}</span>
            <select
              className={styles.discoverySelect}
              aria-label={t('discoveryMode')}
              value={useProfileTitles ? 'profile' : 'query'}
              disabled={search.isPending}
              onChange={(event) => setUseProfileTitles(event.target.value === 'profile')}
            >
              <option value="query">{t('roleOrTechnology')}</option>
              <option value="profile">{t('savedTargetRoles')}</option>
            </select>
          </label>
          <label className="search-input">
            <Search size={19} aria-hidden="true" />
            <span className="sr-only">{t('roleOrTechnology')}</span>
            <input
              name="query"
              placeholder={t('roleOrTechnology')}
              minLength={2}
              maxLength={160}
              required={!useProfileTitles}
              disabled={useProfileTitles || search.isPending}
            />
          </label>
          <button className="primary" disabled={search.isPending || !hasAvailableSelection}>
            {search.isPending ? <LoaderCircle className="spin" size={18} /> : <Search size={18} />}
            {search.isPending ? t('searchStarting') : t('searchButton')}
          </button>
        </form>
        {(search.error || cancel.error) && (
          <div lang={locale}>
            <ErrorState
              title={search.error ? t('searchStartError') : t('searchCancelError')}
              message={
                locale === 'en' && (search.error ?? cancel.error) instanceof ApiError
                  ? (search.error ?? cancel.error)!.message
                  : t('searchConnectionError')
              }
              retryLabel={t('retry')}
            />
          </div>
        )}
        {detail.error && (
          <div lang={locale}>
            <ErrorState
              title={t('searchResultsError')}
              message={
                locale === 'en' && detail.error instanceof ApiError
                  ? detail.error.message
                  : t('searchConnectionError')
              }
              onRetry={() => detail.refetch()}
              retryLabel={t('retry')}
            />
          </div>
        )}
        {!selectedId ? (
          <div lang={locale}>
            <EmptyState
              icon={Search}
              reason="awaiting-input"
              title={t('noSearchSelected')}
              description={t('startOrChooseSearch')}
            />
          </div>
        ) : detail.isPending ? (
          <div lang={locale}>
            <LoadingState message={t('loadingSearchResults')} />
          </div>
        ) : (
          detail.data && (
            <>
              <p className="source-label" aria-label={t('searchSourcesLabel')} lang={locale}>
                <span lang="en">
                  {detail.data.request.sources.map((source) => sourceNames[source]).join(' + ')}
                </span>
              </p>
              <div className="result-toolbar" lang={locale}>
                <h2>
                  <span lang="und">{detail.data.request.query}</span>
                  <span className="count">{detail.data.jobs.length}</span>
                </h2>
                <NoticeState as="span" tone="status" className={`status ${detail.data.status}`}>
                  {runStatusLabel(locale, detail.data.status)}
                </NoticeState>
                {['completed', 'partial'].includes(detail.data.status) && (
                  <button
                    className="icon-button"
                    type="button"
                    title={t('searchDownloadJson')}
                    aria-label={t('searchDownloadJson')}
                    disabled={exportSearch.isPending}
                    onClick={() => exportSearch.mutate(detail.data!.runId)}
                  >
                    {exportSearch.isPending ? (
                      <LoaderCircle className="spin" size={18} />
                    ) : (
                      <Download size={18} />
                    )}
                  </button>
                )}
                {['queued', 'running'].includes(detail.data.status) && (
                  <button
                    className="icon-button"
                    type="button"
                    title={t('searchCancel')}
                    aria-label={t('searchCancel')}
                    disabled={cancel.isPending}
                    onClick={() => {
                      if (window.confirm(t('searchCancelConfirm')))
                        cancel.mutate(detail.data!.runId);
                    }}
                  >
                    {cancel.isPending ? (
                      <LoaderCircle className="spin" size={18} />
                    ) : (
                      <Square size={18} />
                    )}
                  </button>
                )}
              </div>
              {canRerunCurrentSearch && currentRun && (
                <div lang={locale}>
                  <button
                    type="button"
                    className="secondary"
                    disabled={search.isPending}
                    aria-describedby={rerunHintId}
                    onClick={() =>
                      search.mutate({
                        ...currentRun.request,
                        origin: 'manual',
                      })
                    }
                  >
                    {t('rerunWithCurrentProfile')}
                  </button>
                  <p id={rerunHintId}>{t('rerunWithCurrentProfileHint')}</p>
                </div>
              )}
              {exportSearch.variables === detail.data.runId && exportSearch.error && (
                <div lang={locale}>
                  <ErrorState
                    variant="inline"
                    what={t('searchExportError')}
                    detail={locale === 'en' ? exportSearch.error.message : ''}
                  />
                </div>
              )}
              {exportSearch.variables === detail.data.runId && exportSearch.isSuccess && (
                <NoticeState tone="status" lang={locale}>
                  {t('searchDownloadStarted')}
                </NoticeState>
              )}
              {['queued', 'running'].includes(detail.data.status) && (
                <>
                  <NoticeState tone="status" className="progress" lang={locale}>
                    <LoaderCircle className="spin" size={16} />
                    {t('searchInProgress')}
                  </NoticeState>
                  <div lang={locale}>
                    <h3>{t('searchSourceProgressHeading')}</h3>
                    <ul className="source-outcomes" aria-label={t('searchSourceProgressHeading')}>
                      {sourceProgressRows(
                        detail.data.request.sources,
                        [
                          ...detail.data.events,
                          ...(liveSourceProgress?.runId === detail.data.runId
                            ? liveSourceProgress.events
                            : []),
                        ],
                        detail.data.sourceOutcomes,
                      ).map((row) => (
                        <li key={row.source}>
                          <strong>{sourceNames[row.source]}</strong>:{' '}
                          {t(
                            row.state === 'waiting'
                              ? 'searchSourceWaiting'
                              : row.state === 'started'
                                ? 'searchSourceStarted'
                                : row.state === 'completed'
                                  ? 'searchSourceCompleted'
                                  : row.state === 'empty'
                                    ? 'searchSourceEmpty'
                                    : 'searchSourceFailed',
                          )}
                          {row.accepted !== null
                            ? ` · ${localizedValue(locale, 'searchSourceAccepted', row.accepted)}`
                            : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}
              {detail.data.status === 'failed' && (
                <div lang={locale}>
                  <ErrorState
                    variant="inline"
                    what={t('searchFailed')}
                    detail={t('searchFailedDetail')}
                  />
                </div>
              )}
              {detail.data.status === 'partial' && (
                <NoticeState tone="status" lang={locale}>
                  {t('searchPartialResults')}
                </NoticeState>
              )}
              {detail.data.sourceOutcomes && (
                <ul
                  className="source-outcomes"
                  aria-label={t('searchSourceOutcomesLabel')}
                  lang={locale}
                >
                  {detail.data.sourceOutcomes.map((outcome) => (
                    <li key={outcome.source}>
                      <strong lang="en">{sourceNames[outcome.source]}</strong>:{' '}
                      {localizedValue(locale, 'searchOutcomeAccepted', outcome.accepted)}
                      {'; '}
                      {t(
                        outcome.status === 'completed'
                          ? 'searchOutcomeComplete'
                          : outcome.status === 'empty'
                            ? 'searchOutcomeEmpty'
                            : outcome.errorCode === 'source_timeout'
                              ? 'searchOutcomeTimeout'
                              : outcome.errorCode === 'invalid_response'
                                ? 'searchOutcomeInvalidResponse'
                                : outcome.errorCode === 'source_permission_pending'
                                  ? 'searchOutcomePermissionPending'
                                  : outcome.errorCode === 'source_suspended'
                                    ? 'searchOutcomeSuspended'
                                    : 'searchOutcomeFailed',
                      )}
                      {outcome.limited ? `; ${t('searchOutcomeLimited')}` : ''}
                    </li>
                  ))}
                </ul>
              )}
              {detail.data.sourceOutcomes?.some(
                (outcome) =>
                  outcome.status === 'failed' &&
                  outcome.errorCode !== 'source_suspended' &&
                  availableSources.has(outcome.source as LaunchSource),
              ) && (
                <button
                  type="button"
                  lang={locale}
                  disabled={search.isPending}
                  onClick={() =>
                    search.mutate({
                      query: detail.data!.request.query,
                      origin: 'manual',
                      ...(detail.data!.request.useProfileTitles ? { useProfileTitles: true } : {}),
                      sources: detail
                        .data!.sourceOutcomes!.filter(
                          (outcome) =>
                            outcome.status === 'failed' &&
                            availableSources.has(outcome.source as LaunchSource),
                        )
                        .map((outcome) => outcome.source),
                    })
                  }
                >
                  <RefreshCw size={16} />
                  {t('searchRetryFailedSources')}
                </button>
              )}
              {detail.data.jobs.length > 0 && (
                <div lang={locale}>
                  <label className="filter">
                    <span className="sr-only">{t('searchFilterResults')}</span>
                    <input
                      ref={filterInputRef}
                      placeholder={t('searchFilterResults')}
                      value={filter}
                      onChange={(event) => updateFilters({ text: event.target.value })}
                    />
                  </label>
                  <div className={styles.resultFilters}>
                    <label>
                      {t('filterCompany')}
                      <select
                        value={filters.company}
                        onChange={(event) => updateFilters({ company: event.target.value })}
                      >
                        <option value="">{t('filterAny')}</option>
                        {filteredResults.facets.companies.map((facet) => (
                          <option key={facet.value} value={facet.value}>
                            {facet.value} ({facet.count})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('filterLocation')}
                      <select
                        value={filters.location}
                        onChange={(event) => updateFilters({ location: event.target.value })}
                      >
                        <option value="">{t('filterAny')}</option>
                        {filteredResults.facets.locations.map((facet) => (
                          <option key={facet.value} value={facet.value}>
                            {facet.value} ({facet.count})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('filterSource')}
                      <select
                        value={filters.source}
                        onChange={(event) => updateFilters({ source: event.target.value })}
                      >
                        <option value="">{t('filterAny')}</option>
                        {filteredResults.facets.sources.map((facet) => (
                          <option key={facet.value} value={facet.value}>
                            {sourceNames[facet.value as LaunchSource] ?? facet.value} ({facet.count}
                            )
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('filterRemote')}
                      <select
                        value={filters.remote}
                        onChange={(event) =>
                          updateFilters({
                            remote: event.target.value as SearchResultFilters['remote'],
                          })
                        }
                      >
                        <option value="all">{t('filterAny')}</option>
                        <option value="remote">{t('filterRemoteOnly')}</option>
                        <option value="not-remote">{t('filterNotRemote')}</option>
                      </select>
                    </label>
                    <label>
                      {t('filterEmployment')}
                      <select
                        value={filters.employmentType}
                        onChange={(event) =>
                          updateFilters({
                            employmentType: event.target
                              .value as SearchResultFilters['employmentType'],
                          })
                        }
                      >
                        <option value="">{t('filterAny')}</option>
                        {(
                          ['fulltime', 'parttime', 'contract', 'internship', 'temporary'] as const
                        ).map((value) => (
                          <option key={value} value={value}>
                            {t(`employment_${value}` as Parameters<typeof t>[0])}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('filterPostedWithin')}
                      <select
                        value={filters.postedWithinDays ?? ''}
                        onChange={(event) =>
                          updateFilters({
                            postedWithinDays: event.target.value
                              ? Number(event.target.value)
                              : null,
                          })
                        }
                      >
                        <option value="">{t('filterAny')}</option>
                        {[7, 30, 90].map((days) => (
                          <option key={days} value={days}>
                            {localizedValue(locale, 'filterPostedDays', days)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('filterMinMatch')}
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={filters.minMatchPercent ?? ''}
                        onChange={(event) =>
                          updateFilters({
                            minMatchPercent: event.target.value
                              ? Math.min(100, Math.max(0, Number(event.target.value)))
                              : null,
                          })
                        }
                      />
                    </label>
                    <label>
                      {t('filterSalaryCurrency')}
                      <select
                        value={filters.salaryCurrency}
                        onChange={(event) => updateFilters({ salaryCurrency: event.target.value })}
                      >
                        <option value="">{t('filterAny')}</option>
                        {filteredResults.facets.salaryCurrencies.map((facet) => (
                          <option key={facet.value} value={facet.value}>
                            {facet.value} ({facet.count})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('filterMinSalary')}
                      <input
                        type="number"
                        min={0}
                        value={filters.minSalary ?? ''}
                        onChange={(event) =>
                          updateFilters({
                            minSalary: event.target.value ? Number(event.target.value) : null,
                          })
                        }
                      />
                    </label>
                    <label>
                      {t('filterTrust')}
                      <select
                        value={filters.trust}
                        onChange={(event) =>
                          updateFilters({
                            trust: event.target.value as SearchResultFilters['trust'],
                          })
                        }
                      >
                        <option value="all">{t('trustAll')}</option>
                        <option value="no-caution">{t('trustNoCaution')}</option>
                        <option value="caution-only">{t('trustCautionOnly')}</option>
                      </select>
                    </label>
                    <label>
                      {t('sortResults')}
                      <select
                        value={resultSort}
                        onChange={(event) => updateSort(event.target.value as SearchResultSort)}
                      >
                        <option value="match">{t('sortMatch')}</option>
                        <option value="newest">{t('sortNewest')}</option>
                        <option value="company">{t('sortCompany')}</option>
                        <option value="salary">{t('sortSalary')}</option>
                        <option value="trust">{t('sortTrust')}</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        setResultView({
                          runId: selectedId,
                          filters: emptySearchResultFilters,
                          sort: 'match',
                          page: 1,
                        })
                      }
                    >
                      {t('clearAllFilters')}
                    </button>
                  </div>
                  <p aria-live="polite">
                    {localizedValue(
                      locale,
                      'showingResults',
                      `${jobs.length} / ${filteredResults.total}`,
                    )}
                  </p>
                  {filteredResults.unknownExcluded > 0 && (
                    <p>
                      {localizedValue(locale, 'unknownExcluded', filteredResults.unknownExcluded)}
                    </p>
                  )}
                  <details ref={keyboardHelpRef}>
                    <summary>{t('keyboardShortcuts')}</summary>
                    <p>{t('keyboardShortcutsHelp')}</p>
                  </details>
                </div>
              )}
              {jobs.length === 0 && ['completed', 'partial'].includes(detail.data.status) && (
                <div lang={locale}>
                  <EmptyState
                    icon={Search}
                    // Derived from the SAME condition as the copy below, not
                    // chosen independently: if the two ever disagreed, the
                    // machine-readable reason would contradict the words.
                    reason={detail.data.jobs.length === 0 ? 'nothing-yet' : 'filtered'}
                    title={detail.data.jobs.length === 0 ? t('noJobsFound') : t('noMatchingJobs')}
                    description={
                      detail.data.jobs.length === 0
                        ? t('searchReturnedNoResults')
                        : t('noResultsMatchFilter')
                    }
                    action={
                      detail.data.jobs.length > 0
                        ? {
                            label: t('clearAllFilters'),
                            onClick: () => {
                              setResultView({
                                runId: selectedId,
                                filters: emptySearchResultFilters,
                                sort: 'match',
                                page: 1,
                              });
                            },
                          }
                        : undefined
                    }
                  />
                </div>
              )}
              <div className="job-list">
                {resultPageWindow.items.map(({ id, data, feedbackReason, observation }) => (
                  <details className="job" key={id}>
                    <summary>
                      <div>
                        <p className="company" lang="und">
                          {data.company}
                        </p>
                        <h3 lang="und">{data.title}</h3>
                        <p className="location" lang="und">
                          <MapPin size={14} />
                          {data.location}
                          {relativeTime(data.postedAt, locale) && (
                            <span className="job-posted" lang={locale}>
                              {' '}
                              &middot; {relativeTime(data.postedAt, locale)}
                            </span>
                          )}
                        </p>
                        {similarGroups.get(id) && (
                          <p lang={locale}>
                            <span className="job-similar-badge">
                              {localizedValue(
                                locale,
                                'duplicateSimilar',
                                String(similarGroups.get(id)!.count),
                              )}
                            </span>
                          </p>
                        )}
                        {(data.isRemote || data.employmentType) && (
                          <p lang={locale}>
                            {[
                              data.isRemote ? t('remoteLabel') : null,
                              data.employmentType
                                ? t(`employment_${data.employmentType}` as Parameters<typeof t>[0])
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        {data.match && data.match.matchedSkills.length > 0 && (
                          <div className="job-skill-chips" lang="und">
                            {data.match.matchedSkills.slice(0, 5).map((skill) => (
                              <span key={skill}>{skill}</span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="job-match" lang={locale}>
                        <span>
                          {data.match
                            ? localizedValue(
                                locale,
                                'searchMatchPercent',
                                Math.round(data.match.score * 100),
                              )
                            : t('searchNotScored')}
                        </span>
                        <ChevronDown size={20} aria-hidden="true" />
                      </div>
                    </summary>
                    <div className="job-body">
                      <div>
                        <SaveJob
                          jobId={id}
                          csrf={session.data?.csrf ?? ''}
                          // The lead id this control already knows must reach
                          // /saved, or "Open Saved Lead" opens nothing (F-1a).
                          onOpen={(leadId) =>
                            router.push(`/saved?lead=${encodeURIComponent(leadId)}`)
                          }
                        />
                        {data.match && <MatchEvidence match={data.match} />}
                      </div>
                      <div className="job-links">
                        {(data.sourceLinks?.length
                          ? data.sourceLinks
                          : [{ source: data.source, url: data.sourceUrl }]
                        ).map((link) => (
                          <a
                            key={`${link.source}:${link.url}`}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {link.source === 'manual'
                              ? t('manualLeadSource')
                              : sourceNames[link.source]}{' '}
                            <ExternalLink size={14} />
                          </a>
                        ))}
                        <a
                          href={data.applyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          lang={locale}
                        >
                          {t('searchOpenPosting')} <ExternalLink size={14} />
                        </a>
                      </div>
                      {similarGroups.get(id) && <p lang={locale}>{t('duplicateSimilarNote')}</p>}
                      {observation && (
                        <p lang={locale}>
                          {t('jobFirstObserved')}:{' '}
                          <time dateTime={observation.firstSeenAt}>
                            {new Date(observation.firstSeenAt).toLocaleDateString(locale)}
                          </time>
                          {' · '}
                          {t('jobLastObserved')}:{' '}
                          <time dateTime={observation.lastSeenAt}>
                            {new Date(observation.lastSeenAt).toLocaleDateString(locale)}
                          </time>
                        </p>
                      )}
                      {(observation?.claimedDateAdvances ?? 0) > 0 && (
                        <p lang={locale}>{t('jobClaimedDateChanged')}</p>
                      )}
                      {postingPossiblyClosed(observation?.lastSeenAt) && (
                        <p lang={locale}>{t('postingPossiblyClosed')}</p>
                      )}
                      {data.salary && (
                        <p lang="en">
                          {formatSalaryLabel(
                            data.salary,
                            data.source === 'manual'
                              ? t('manualLeadSource')
                              : sourceNames[data.source],
                          )}
                          {' · '}
                          {
                            salaryFreshness(data.salary, observation?.lastSeenAt ?? data.postedAt)
                              .label
                          }
                          {data.salary.components?.length ? (
                            <>
                              {' · '}
                              <span lang={locale}>
                                {compensationBreakdownLabel(data.salary.components, {
                                  base: t('compensationBase'),
                                  bonus: t('compensationBonus'),
                                  equity: t('compensationEquity'),
                                  other: t('compensationOther'),
                                  notQuantified: t('compensationNotQuantified'),
                                  perYear: t('compensationPerYear'),
                                  total: t('compensationTotal'),
                                })}
                              </span>
                            </>
                          ) : null}
                        </p>
                      )}
                      {(() => {
                        const trust = assessJobTrust({
                          applyUrl: data.applyUrl,
                          sourceUrl: data.sourceUrl,
                          source: data.source,
                          companyWebsite: data.companyWebsite ?? null,
                          title: data.title,
                          description: data.description,
                        });
                        return (
                          <section aria-label={t('jobTrustHeading')} lang={locale}>
                            <h4>
                              {t('jobTrustHeading')}
                              {trust.level === 'review' ? ` — ${t('jobTrustReview')}` : ''}
                            </h4>
                            <ul lang="en">
                              {trust.observations.map((o) => (
                                <li key={o.code}>{o.message}</li>
                              ))}
                            </ul>
                            <p>{t('jobTrustNote')}</p>
                          </section>
                        );
                      })()}
                      <p className="description" lang={data.description ? 'und' : locale}>
                        {data.description || t('jobDescriptionUnavailable')}
                      </p>
                      <JobFeedback
                        jobId={id}
                        csrf={session.data?.csrf ?? ''}
                        reason={feedbackReason}
                        onSaved={(reason) => {
                          cache.setQueryData<SearchDetail>(
                            ownerKey(owner, 'searches', selectedId),
                            (current) =>
                              current
                                ? {
                                    ...current,
                                    jobs: current.jobs.map((job) =>
                                      job.id === id ? { ...job, feedbackReason: reason } : job,
                                    ),
                                  }
                                : current,
                          );
                        }}
                      />
                    </div>
                  </details>
                ))}
              </div>
              {resultPageWindow.pageCount > 1 && (
                <nav className={styles.resultPagination} aria-label={t('searchResultPages')}>
                  <button
                    type="button"
                    className="secondary"
                    disabled={resultPageWindow.page === 1}
                    onClick={() => {
                      const page = resultPageWindow.page - 1;
                      if (page === 1) pageStatusRef.current?.focus();
                      updatePage(page);
                    }}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                    {t('searchPreviousPage')}
                  </button>
                  <span aria-live="polite" ref={pageStatusRef} tabIndex={-1}>
                    {t('searchPageLabel')} {resultPageWindow.page} {t('searchPageOf')}{' '}
                    {resultPageWindow.pageCount}
                  </span>
                  <button
                    type="button"
                    className="secondary"
                    disabled={resultPageWindow.page === resultPageWindow.pageCount}
                    onClick={() => {
                      const page = resultPageWindow.page + 1;
                      if (page === resultPageWindow.pageCount) pageStatusRef.current?.focus();
                      updatePage(page);
                    }}
                  >
                    {t('searchNextPage')}
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </nav>
              )}
            </>
          )
        )}
      </section>
    </div>
  );
}

// `useSearchParams()` requires a Suspense boundary in the App Router (same
// pattern as app/page.tsx).
export default function JobSearchView() {
  return (
    <Suspense fallback={null}>
      <JobSearchWorkspace />
    </Suspense>
  );
}

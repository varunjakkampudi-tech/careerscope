'use client';

/**
 * Application analytics (9.13) over the owner's pipeline: funnel counts,
 * recorded-response fraction, median days in current status, coverage and
 * the follow-up list. Descriptive only — unrecorded outcomes stay unknown.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Clock,
  ListTodo,
} from 'lucide-react';
import Link from 'next/link';
import { apiParsed } from '@/lib/api';
import { parseApplicationAnalytics } from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import {
  filterFollowUps,
  followUpActionKey,
  followUpPriorities,
  followUpPriorityCounts,
  followUpPriorityKey,
  type FollowUpFilter,
} from '@/lib/follow-ups';
import { notificationLeadHref } from '@/lib/notification-link';
import { ownerKey, useOwner } from '@/lib/session';
import { EmptyState, ErrorState, LoadingState } from './ui-states';
import styles from './application-analytics.module.css';

export default function ApplicationAnalytics() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const analytics = useQuery({
    queryKey: ownerKey(owner, 'pipeline-analytics'),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed('/pipeline/analytics', parseApplicationAnalytics, { signal }),
    retry: 1,
  });
  // No separate /pipeline read: the stalled/follow-up derivation that once
  // needed it is gone, and the queue arrives with the analytics payload.
  // Keeping the unused query meant its failure showed an analytics error
  // over a panel that had loaded fine.
  // The follow-up queue (9.10) arrives with the analytics payload: dated,
  // prioritised next actions planned by the API from the candidate's own
  // recorded state, offers included. There is no create/edit/complete API
  // for queue items — acting on one means opening the job and updating its
  // recorded status, which refreshes this list.
  const [followUpFilter, setFollowUpFilter] = useState<FollowUpFilter>('all');
  const queue = analytics.data?.followUps;
  const visibleFollowUps = queue ? filterFollowUps(queue.items, followUpFilter) : [];
  const priorityCounts = queue ? followUpPriorityCounts(queue.items) : null;
  const dueDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(
      new Date(iso),
    );

  return (
    <section
      className={`application-analytics ${styles.card}`}
      aria-labelledby="application-analytics-heading"
      lang={locale}
    >
      <h2 id="application-analytics-heading">
        <BarChart3 size={18} aria-hidden="true" /> {t('analyticsHeading')}
      </h2>
      {analytics.isPending && <LoadingState variant="inline" message={t('analyticsLoading')} />}
      {analytics.error && (
        <ErrorState
          variant="inline"
          what={t('analyticsError')}
          detail={t('analyticsError')}
          action={
            <button type="button" onClick={() => void analytics.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {analytics.data && analytics.data.total === 0 && (
        <>
          <p className={styles.empty}>{t('analyticsEmpty')}</p>
          <Link className={styles.emptyAction} href="/jobs" prefetch={false}>
            {t('findJobs')}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </>
      )}
      {analytics.data && analytics.data.total > 0 && (
        <>
          <h3>{t('analyticsFunnel')}</h3>
          <ul>
            {analytics.data.funnel
              .filter((stage) => stage.count > 0)
              .map((stage) => {
                // Batch 146: built-in pipeline stages carry the same
                // localized labels as the saved/applications lists; a
                // candidate-named custom stage stays exactly as entered.
                const statusKey = (
                  {
                    saved: 'leadStatusSaved',
                    applied: 'leadStatusApplied',
                    interviewing: 'leadStatusInterviewing',
                    offer: 'leadStatusOffer',
                    rejected: 'leadStatusRejected',
                    withdrawn: 'leadStatusWithdrawn',
                    archived: 'leadStatusArchived',
                  } as const
                )[stage.status as 'saved'];
                return (
                  <li key={stage.status}>
                    {statusKey ? (
                      <span>{t(statusKey)}</span>
                    ) : (
                      <span lang="und">{stage.status}</span>
                    )}
                    : {stage.count}
                  </li>
                );
              })}
          </ul>
          <dl className="application-analytics-stats">
            <div>
              <dt>{t('analyticsResponse')}</dt>
              <dd>
                {analytics.data.response.fraction === null
                  ? t('notAvailable')
                  : `${analytics.data.response.acknowledged} / ${analytics.data.response.denominator} (${Math.round(analytics.data.response.fraction * 100)}%)`}
              </dd>
            </div>
            <div>
              <dt>{t('analyticsMedianDays')}</dt>
              <dd>
                {analytics.data.medianDaysInCurrentStatus === null
                  ? t('notAvailable')
                  : localizedValue(
                      locale,
                      'analyticsDays',
                      analytics.data.medianDaysInCurrentStatus,
                    )}
              </dd>
            </div>
            <div>
              <dt>{t('analyticsCoverage')}</dt>
              <dd>
                {analytics.data.coverage.withStatusChangedAt} / {analytics.data.coverage.total}
              </dd>
            </div>
          </dl>
          <p>{t('analyticsResponseNote')}</p>
        </>
      )}
      {analytics.data && analytics.data.total > 0 && queue && (
        <div className={styles.followUps}>
          <div className={styles.followUpHeader}>
            <h3>
              <ListTodo size={18} aria-hidden="true" /> {t('followUpQueueHeading')}
            </h3>
            <span className={styles.dueCount}>
              {localizedValue(locale, 'followUpTotalDue', queue.totalDue)}
            </span>
          </div>
          <p className={styles.followUpNote}>{t('followUpQueueNote')}</p>
          {queue.totalDue === 0 ? (
            <EmptyState
              reason="nothing-yet"
              icon={CheckCircle2}
              title={t('followUpQueueEmpty')}
              description={t('followUpCandidateAction')}
            />
          ) : (
            <>
              <div className={styles.filters} role="group" aria-label={t('followUpQueueHeading')}>
                <button
                  type="button"
                  className={styles.chip}
                  aria-pressed={followUpFilter === 'all'}
                  onClick={() => setFollowUpFilter('all')}
                >
                  {t('followUpFilterAll')} ({queue.items.length})
                </button>
                {followUpPriorities.map((priority) => (
                  <button
                    key={priority}
                    type="button"
                    className={styles.chip}
                    aria-pressed={followUpFilter === priority}
                    onClick={() => setFollowUpFilter(priority)}
                  >
                    {t(followUpPriorityKey(priority))} ({priorityCounts?.[priority] ?? 0})
                  </button>
                ))}
              </div>
              {visibleFollowUps.length === 0 ? (
                <EmptyState
                  variant="inline"
                  reason="filtered"
                  announce
                  className={styles.filterEmpty}
                  message={t('followUpQueueFilterEmpty')}
                />
              ) : (
                <ul className={styles.followUpList}>
                  {visibleFollowUps.map((item) => {
                    const statusKey = (
                      {
                        saved: 'leadStatusSaved',
                        applied: 'leadStatusApplied',
                        interviewing: 'leadStatusInterviewing',
                        offer: 'leadStatusOffer',
                        rejected: 'leadStatusRejected',
                        withdrawn: 'leadStatusWithdrawn',
                        archived: 'leadStatusArchived',
                      } as const
                    )[item.status as 'saved'];
                    const PriorityIcon =
                      item.priority === 'high'
                        ? AlertTriangle
                        : item.priority === 'medium'
                          ? Clock
                          : CalendarClock;
                    return (
                      <li
                        key={item.leadId ?? `${item.status}-${item.dueAt}`}
                        className={styles.followUpItem}
                      >
                        <div className={styles.followUpMain}>
                          <p className={styles.followUpAction}>
                            {t(followUpActionKey(item.action))}
                          </p>
                          <p className={styles.followUpJob}>
                            <span lang="und">{item.title ?? t('followUpUntitled')}</span>
                            {item.company ? (
                              <>
                                {' — '}
                                <span lang="und">{item.company}</span>
                              </>
                            ) : null}
                          </p>
                          <p className={styles.followUpMeta}>
                            <span>
                              {statusKey ? t(statusKey) : <span lang="und">{item.status}</span>}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {localizedValue(locale, 'followUpDueOn', dueDate(item.dueAt))}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {item.daysOverdue > 0
                                ? localizedValue(locale, 'followUpOverdue', item.daysOverdue)
                                : t('followUpDueToday')}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {localizedValue(locale, 'followUpDaysInStatus', item.daysInStatus)}
                            </span>
                          </p>
                        </div>
                        <span
                          className={`${styles.priority} ${styles[`priority-${item.priority}`] ?? ''}`}
                        >
                          <PriorityIcon size={14} aria-hidden="true" />
                          {t(followUpPriorityKey(item.priority))}
                        </span>
                        {item.leadId && (
                          <Link
                            className={styles.openLink}
                            href={notificationLeadHref(item.leadId, item.status)}
                            prefetch={false}
                          >
                            {t('followUpOpen')}
                            <ArrowRight size={16} aria-hidden="true" />
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {queue.truncated > 0 && (
                <p className={styles.followUpNote}>
                  {localizedValue(locale, 'followUpMoreDue', queue.truncated)}
                </p>
              )}
            </>
          )}
          {queue.excludedUndated > 0 && (
            <p className={styles.followUpNote}>
              {localizedValue(locale, 'followUpUndated', queue.excludedUndated)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

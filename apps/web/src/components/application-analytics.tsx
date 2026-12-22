'use client';

/**
 * Application analytics (9.13) over the owner's pipeline: funnel counts,
 * recorded-response fraction, median days in current status, coverage and
 * the follow-up list. Descriptive only — unrecorded outcomes stay unknown.
 */
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { apiParsed } from '@/lib/api';
import { parseApplicationAnalytics, parsePipeline, parseStalledLeads } from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { notificationLeadHref } from '@/lib/notification-link';
import { ownerKey, useOwner } from '@/lib/session';
import { ErrorState, LoadingState } from './ui-states';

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
  const pipeline = useQuery({
    queryKey: ownerKey(owner, 'pipeline'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/pipeline', parsePipeline, { signal }),
    retry: 1,
  });
  const stalled = useQuery({
    queryKey: ownerKey(owner, 'pipeline-stalled'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/pipeline/stalled?days=7', parseStalledLeads, { signal }),
    retry: 1,
  });
  const followUps = (stalled.data?.entries ?? []).filter(
    (entry) =>
      (entry.status === 'saved' && entry.daysSinceChange >= 7) ||
      (['applied', 'interviewing'].includes(entry.status) && entry.daysSinceChange >= 14),
  );

  return (
    <section
      className="application-analytics"
      aria-labelledby="application-analytics-heading"
      lang={locale}
    >
      <h2 id="application-analytics-heading">{t('analyticsHeading')}</h2>
      {(analytics.isPending || pipeline.isPending) && (
        <LoadingState variant="inline" message={t('analyticsLoading')} />
      )}
      {(analytics.error || pipeline.error) && (
        <ErrorState
          variant="inline"
          what={t('analyticsError')}
          detail={t('analyticsError')}
          action={
            <button
              type="button"
              onClick={() => {
                void analytics.refetch();
                void pipeline.refetch();
                void stalled.refetch();
              }}
            >
              {t('retry')}
            </button>
          }
        />
      )}
      {analytics.data && analytics.data.total === 0 && <p>{t('analyticsEmpty')}</p>}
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
      {followUps.length > 0 && (
        <>
          <h3>{t('analyticsStalled')}</h3>
          <p>{t('analyticsStalledNote')}</p>
          <ul>
            {followUps.map((entry) => (
              <li key={entry.id}>
                <Link href={notificationLeadHref(entry.id, entry.status)} prefetch={false}>
                  <span lang="und">{entry.title ?? entry.id}</span>
                </Link>{' '}
                <span lang="und">{entry.company ?? ''}</span> —{' '}
                {localizedValue(locale, 'analyticsDays', entry.daysSinceChange)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

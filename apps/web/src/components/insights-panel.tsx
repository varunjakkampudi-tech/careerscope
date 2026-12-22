'use client';

/**
 * Career insights (15.11/15.12): the candidate's own funnel, disclosed-salary
 * summary and missing-skill counts from saved leads. Descriptive only —
 * undisclosed salaries are never estimated and no market benchmark is claimed.
 */
import { useQuery } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import { apiParsed } from '@/lib/api';
import { parseInsights, parseMarketTrends, parseSalaryBenchmarks } from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { SkillGapList, SkillStudyPlanSection, useSkillStudyPlan } from './skill-study-plan';
import { EmptyState, ErrorState, LoadingState } from './ui-states';
import styles from './insights-admin.module.css';

export default function InsightsPanel() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const studyPlan = useSkillStudyPlan();
  const query = useQuery({
    queryKey: ownerKey(owner, 'insights'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/insights', parseInsights, { signal }),
    retry: 1,
  });
  const trends = useQuery({
    queryKey: ownerKey(owner, 'market-trends'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/market/trends?weeks=12', parseMarketTrends, { signal }),
    retry: 1,
  });
  const benchmarks = useQuery({
    queryKey: ownerKey(owner, 'market-benchmarks'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/market/benchmarks', parseSalaryBenchmarks, { signal }),
    retry: 1,
  });
  const data = query.data;
  const trendWeeks = trends.data?.weeks ?? [];
  const trendMax = Math.max(1, ...trendWeeks.map((week) => week.newPostings));
  const byStatus = data?.insights.applicationsByStatus ?? {};
  const funnel: Array<[string, number]> = [
    [t('insightsSaved'), byStatus.saved ?? 0],
    [t('insightsApplied'), byStatus.applied ?? 0],
    [t('insightsInterviewing'), byStatus.interviewing ?? 0],
    [t('insightsOffers'), byStatus.offer ?? 0],
  ];
  const money = (value: number, currency: string) =>
    new Intl.NumberFormat(locale === 'en' ? 'en-IN' : locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  return (
    <div className={styles.page} lang={locale}>
      <header>
        <h1>{t('insightsTitle')}</h1>
        <p className={styles.intro}>{t('insightsIntro')}</p>
      </header>
      {query.isPending && <LoadingState variant="inline" message={t('loading')} />}
      {query.error && (
        <ErrorState
          variant="inline"
          what={t('insightsLoadError')}
          detail={t('insightsLoadError')}
          action={
            <button type="button" onClick={() => void query.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {data && data.sampledLeads === 0 && (
        <EmptyState
          reason="nothing-yet"
          icon={BarChart3}
          title={t('insightsTitle')}
          description={t('insightsEmpty')}
          action={{ label: t('findJobs'), href: '/jobs' }}
        />
      )}
      {data && data.sampledLeads > 0 && (
        <>
          <section className={styles.card} aria-labelledby="insights-funnel">
            <h2 id="insights-funnel">{t('insightsFunnel')}</h2>
            <div className={styles.grid}>
              {funnel.map(([label, count]) => (
                <div key={label}>
                  <div className={styles.stat}>{count}</div>
                  <div className={styles.muted}>{label}</div>
                </div>
              ))}
            </div>
          </section>
          <div className={styles.grid}>
            <section className={styles.card} aria-labelledby="insights-salary">
              <h2 id="insights-salary">{t('insightsSalary')}</h2>
              {data.insights.medianAnnualDisclosed !== null && data.insights.medianCurrency ? (
                <>
                  <div className={styles.stat}>
                    {money(data.insights.medianAnnualDisclosed, data.insights.medianCurrency)}
                  </div>
                  <p className={styles.muted}>{t('insightsSalaryMedian')}</p>
                  <p>
                    {localizedValue(
                      locale,
                      'insightsSalaryCoverage',
                      `${data.insights.salaryDisclosedPostings}/${data.insights.postingsSeen}`,
                    )}
                  </p>
                </>
              ) : (
                <p className={styles.muted}>{t('insightsSalaryNone')}</p>
              )}
            </section>
            <section className={styles.card} aria-labelledby="insights-skills">
              <h2 id="insights-skills">{t('insightsSkillGaps')}</h2>
              <SkillGapList gaps={data.skillGaps} studyPlan={studyPlan} />
            </section>
          </div>
          <p className={styles.muted}>
            {localizedValue(locale, 'insightsWorkspaceNote', String(data.sampledLeads))}
          </p>
        </>
      )}
      <SkillStudyPlanSection headingId="insights-study-plan" studyPlan={studyPlan} />
      <section className={styles.card} aria-labelledby="insights-trends">
        <h2 id="insights-trends">{t('trendsTitle')}</h2>
        <p className={styles.muted}>{t('trendsIntro')}</p>
        {trends.isPending && <LoadingState variant="inline" message={t('trendsTitle')} />}
        {trends.error && (
          <ErrorState
            variant="inline"
            what={t('trendsLoadError')}
            detail={t('trendsLoadError')}
            action={
              <button type="button" onClick={() => void trends.refetch()}>
                {t('retry')}
              </button>
            }
          />
        )}
        {trends.data && trends.data.totals.postings === 0 && (
          <p className={styles.muted}>{t('trendsEmpty')}</p>
        )}
        {trends.data && trends.data.totals.postings > 0 && (
          <>
            <p>{localizedValue(locale, 'trendsTotals', String(trends.data.totals.postings))}</p>
            <ul className={styles.list}>
              {trendWeeks.map((week) => (
                <li key={week.weekStart}>
                  <div className={styles.row}>
                    <strong>
                      {localizedValue(
                        locale,
                        'trendsWeekOf',
                        new Date(week.weekStart).toLocaleDateString(locale, {
                          day: 'numeric',
                          month: 'short',
                          timeZone: 'UTC',
                        }),
                      )}
                    </strong>
                    <span className={styles.muted}>
                      {week.newPostings} {t('trendsNewPostings')} · {week.newCompanies}{' '}
                      {t('trendsNewCompanies')} · {week.lastSeenPostings} {t('trendsLastSeen')} ·{' '}
                      {week.cumulativePostings} {t('trendsCumulative')}
                    </span>
                  </div>
                  <div className={styles.bar} aria-hidden="true">
                    <span
                      style={{ width: `${Math.round((week.newPostings / trendMax) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className={styles.card} aria-labelledby="insights-benchmarks">
        <h2 id="insights-benchmarks">{t('benchmarksTitle')}</h2>
        <p className={styles.muted}>{t('benchmarksIntro')}</p>
        {benchmarks.isPending && <LoadingState variant="inline" message={t('benchmarksTitle')} />}
        {benchmarks.error && (
          <ErrorState
            variant="inline"
            what={t('benchmarksLoadError')}
            detail={t('benchmarksLoadError')}
            action={
              <button type="button" onClick={() => void benchmarks.refetch()}>
                {t('retry')}
              </button>
            }
          />
        )}
        {benchmarks.data && benchmarks.data.coverage.disclosedPostings === 0 && (
          <p className={styles.muted}>{t('benchmarksEmpty')}</p>
        )}
        {benchmarks.data && benchmarks.data.coverage.disclosedPostings > 0 && (
          <>
            <ul className={styles.list}>
              {benchmarks.data.groups.map((group) => (
                <li key={group.currency}>
                  <div className={styles.row}>
                    <strong>{group.currency}</strong>
                    <span className={styles.muted}>
                      {localizedValue(locale, 'benchmarksCount', String(group.count))}
                    </span>
                  </div>
                  {group.suppressed ||
                  group.medianAnnual === null ||
                  group.p25Annual === null ||
                  group.p75Annual === null ? (
                    <p className={styles.muted}>
                      {localizedValue(
                        locale,
                        'benchmarksSuppressed',
                        `${group.count}/${benchmarks.data.minimumSample}`,
                      )}
                    </p>
                  ) : (
                    <>
                      <div className={styles.stat}>{money(group.medianAnnual, group.currency)}</div>
                      <p className={styles.muted}>{t('benchmarksMedian')}</p>
                      <p>
                        {t('benchmarksMiddleRange')}: {money(group.p25Annual, group.currency)} –{' '}
                        {money(group.p75Annual, group.currency)}
                      </p>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <p className={styles.muted}>
              {localizedValue(
                locale,
                'benchmarksCoverage',
                `${benchmarks.data.coverage.disclosedPostings}/${benchmarks.data.coverage.totalPostings}`,
              )}
            </p>
          </>
        )}
      </section>
    </div>
  );
}

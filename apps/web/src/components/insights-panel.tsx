'use client';

/**
 * Career insights (15.11/15.12): the candidate's own funnel, disclosed-salary
 * summary and missing-skill counts from saved leads. Descriptive only —
 * undisclosed salaries are never estimated and no market benchmark is claimed.
 */
import { useQuery } from '@tanstack/react-query';
import { apiParsed } from '@/lib/api';
import { parseInsights } from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { ErrorState, LoadingState } from './ui-states';
import styles from './insights-admin.module.css';

export default function InsightsPanel() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const query = useQuery({
    queryKey: ownerKey(owner, 'insights'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/insights', parseInsights, { signal }),
    retry: 1,
  });
  const data = query.data;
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
      {query.isPending && <LoadingState variant="inline" message={t('insightsTitle')} />}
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
        <section className={styles.card}>
          <p className={styles.muted}>{t('insightsEmpty')}</p>
        </section>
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
              {data.skillGaps.length === 0 ? (
                <p className={styles.muted}>{t('insightsSkillGapsEmpty')}</p>
              ) : (
                <ul className={styles.list}>
                  {data.skillGaps.map((gap) => (
                    <li key={gap.skill}>
                      <div className={styles.row}>
                        <strong>{gap.skill}</strong>
                        <span className={styles.muted}>
                          {localizedValue(
                            locale,
                            'insightsSkillShare',
                            `${Math.round(gap.share * 100)}%`,
                          )}
                        </span>
                      </div>
                      <div className={styles.bar} aria-hidden="true">
                        <span style={{ width: `${Math.min(100, Math.round(gap.share * 100))}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          <p className={styles.muted}>
            {localizedValue(locale, 'insightsWorkspaceNote', String(data.sampledLeads))}
          </p>
        </>
      )}
    </div>
  );
}

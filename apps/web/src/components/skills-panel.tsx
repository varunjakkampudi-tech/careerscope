'use client';

/**
 * Skills (15.11): the candidate's own missing skills from saved jobs plus
 * their study plan, shared with Career insights through skill-study-plan.
 * No courses or learning material are added or recommended.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, TrendingUp } from 'lucide-react';
import { apiParsed } from '@/lib/api';
import { parseInsights } from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { SkillGapList, SkillStudyPlanSection, useSkillStudyPlan } from './skill-study-plan';
import { buildCareerMap } from '@/lib/career-map';
import { ErrorState, LoadingState } from './ui-states';
import styles from './insights-admin.module.css';

export default function SkillsPanel() {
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
  const data = query.data;
  return (
    <div className={styles.page} lang={locale}>
      <header>
        <h1>{t('skillsTitle')}</h1>
        <p className={styles.intro}>{t('skillsIntro')}</p>
      </header>
      {query.isPending && <LoadingState variant="inline" message={t('skillsLoading')} />}
      {query.error && (
        <ErrorState
          variant="inline"
          what={t('skillsLoadError')}
          detail={t('skillsLoadError')}
          action={
            <button type="button" onClick={() => void query.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {data && data.sampledLeads === 0 && (
        <section className={styles.card} aria-labelledby="skills-gaps">
          <h2 id="skills-gaps">
            <TrendingUp size={18} aria-hidden="true" /> {t('insightsSkillGaps')}
          </h2>
          <p className={styles.muted}>{t('skillsEmpty')}</p>
          <div className={styles.actions}>
            <Link className={styles.cardLink} href="/jobs" prefetch={false}>
              {t('findJobs')} <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}
      {data && data.sampledLeads > 0 && (
        <section className={styles.card} aria-labelledby="skills-gaps">
          <h2 id="skills-gaps">
            <TrendingUp size={18} aria-hidden="true" /> {t('insightsSkillGaps')}
          </h2>
          <SkillGapList gaps={data.skillGaps} studyPlan={studyPlan} />
          <p className={styles.muted}>
            {localizedValue(locale, 'insightsWorkspaceNote', String(data.sampledLeads))}
          </p>
          <div className={styles.actions}>
            <Link className={styles.cardLink} href="/insights" prefetch={false}>
              {t('skillsInsightsLink')} <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}
      <CareerMapSection gaps={data?.skillGaps ?? []} plan={studyPlan.plan.data?.items ?? []} />
      <SkillStudyPlanSection headingId="skills-study-plan" studyPlan={studyPlan} />
    </div>
  );
}

/**
 * Career map (Batch 131): Now / Next / Later / Done from the candidate's
 * own gaps and study plan only — no courses or market claims are added.
 */
function CareerMapSection({
  gaps,
  plan,
}: {
  gaps: { skill: string; postings: number; share: number }[];
  plan: { skill: string; status: 'planned' | 'learning' | 'done'; targetDate: string | null }[];
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const map = buildCareerMap(gaps, plan);
  const stages = [
    ['careerMapNow', map.now],
    ['careerMapNext', map.next],
    ['careerMapLater', map.later],
    ['careerMapDone', map.done],
  ] as const;
  return (
    <section className={styles.card} aria-labelledby="skills-career-map">
      <h2 id="skills-career-map">{t('careerMapTitle')}</h2>
      <p className={styles.muted}>{t('careerMapIntro')}</p>
      {map.empty ? (
        <p className={styles.muted}>{t('careerMapEmpty')}</p>
      ) : (
        <div className={styles.grid}>
          {stages.map(([labelKey, items]) => (
            <div key={labelKey}>
              <h3>{t(labelKey)}</h3>
              {items.length === 0 ? (
                <p className={styles.muted}>{t('careerMapStageEmpty')}</p>
              ) : (
                <ul className={styles.list}>
                  {items.map((item) => (
                    <li key={item.skill} className={styles.row}>
                      <strong>{item.skill}</strong>
                      <span className={styles.muted}>
                        {item.share !== null
                          ? localizedValue(
                              locale,
                              'insightsSkillShare',
                              `${Math.round(item.share * 100)}%`,
                            )
                          : ''}
                        {item.targetDate ? ` · ${item.targetDate}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

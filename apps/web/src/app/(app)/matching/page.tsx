'use client';

import '@/lib/zod-config';
import { MATCH_WEIGHTS, type MatchDimension } from '@careerscope/shared';
import Link from 'next/link';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
import styles from './page.module.css';

// Dimension labels and explanations are keyed by the stable dimension id
// the matching engine uses, so the catalogue copy always describes the
// same signal the weight beside it scores. The weights still come from
// the shared definitions; this page maintains no scoring constants.
const dimensionLabelKeys: Record<MatchDimension, InterfaceMessage> = {
  skills: 'matchDimension_skills',
  title: 'matchDimension_title',
  seniority: 'matchDimension_seniority',
  experience: 'matchDimension_experience',
  education: 'matchDimension_education',
  location: 'matchDimension_location',
  industry: 'matchDimension_industry',
  compensation: 'matchDimension_compensation',
  recency: 'matchDimension_recency',
};

const dimensionDescriptionKeys: Record<MatchDimension, InterfaceMessage> = {
  skills: 'matchingDimension_skills',
  title: 'matchingDimension_title',
  seniority: 'matchingDimension_seniority',
  experience: 'matchingDimension_experience',
  education: 'matchingDimension_education',
  location: 'matchingDimension_location',
  industry: 'matchingDimension_industry',
  compensation: 'matchingDimension_compensation',
  recency: 'matchingDimension_recency',
};

export default function MatchingTransparencyPage() {
  const locale = useInterfaceLocale();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  const dimensionsInOrder = Object.keys(MATCH_WEIGHTS) as MatchDimension[];

  return (
    <article className={styles.page} lang={locale}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>{t('matchingEyebrow')}</p>
        <h1>{t('matchingHeading')}</h1>
        <p>{t('matchingIntro')}</p>
      </header>

      <section className={styles.panel} aria-labelledby="score-heading">
        <h2 id="score-heading">{t('matchingScoreHeading')}</h2>
        <p>{t('matchingScoreIntro')}</p>
        <dl className={styles.dimensions}>
          {dimensionsInOrder.map((dimension) => (
            <div
              className={styles.dimension}
              data-dimension={dimension}
              data-testid="matching-dimension"
              key={dimension}
            >
              <dt>
                <span>{t(dimensionLabelKeys[dimension])}</span>
                <strong>{Math.round(MATCH_WEIGHTS[dimension] * 100)}%</strong>
              </dt>
              <dd>{t(dimensionDescriptionKeys[dimension])}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={styles.panel} aria-labelledby="limits-heading">
        <h2 id="limits-heading">{t('matchingLimitsHeading')}</h2>
        <ul className={styles.limits}>
          <li>{t('matchingLimitMissing')}</li>
          <li>{t('matchingLimitExcluded')}</li>
          <li>{t('matchingLimitSnippet')}</li>
          <li>{t('matchingLimitRules')}</li>
          <li>{t('matchingLimitChanges')}</li>
        </ul>
      </section>

      <p className={styles.backLink}>
        <Link href="/jobs">{t('matchingBackLink')}</Link>
      </p>
    </article>
  );
}

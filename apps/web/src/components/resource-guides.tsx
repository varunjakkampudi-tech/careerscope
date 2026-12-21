'use client';

/** Public resource guides (18.06): localized index cards and article view.
 * Titles/summaries/chrome follow the interface language; article bodies are
 * English only for now and the page states that in the reader's language. */

import Link from 'next/link';
import { ArrowLeft, ArrowRight, BookOpen } from 'lucide-react';
import PublicPage from './public-page';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { publishedGuides } from '@/lib/content-registry';
import { resourceGuideRoute, type ResourceGuide } from '@/lib/resource-guides';
import styles from './public-page.module.css';

export function ResourcesIndex() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <PublicPage titleKey="publicResources" bodyKey="publicResourcesBody">
      <div className={styles.cards}>
        {publishedGuides().map((guide) => (
          <section key={guide.slug} className={styles.card}>
            <h2>{t(guide.titleKey)}</h2>
            <p>{t(guide.summaryKey)}</p>
            <Link href={resourceGuideRoute(guide)} prefetch={false} className={styles.guideLink}>
              <BookOpen size={16} aria-hidden="true" />
              {t('publicGuideRead')}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </section>
        ))}
      </div>
    </PublicPage>
  );
}

export function ResourceGuideView({ guide }: { guide: ResourceGuide }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <PublicPage titleKey={guide.titleKey} bodyKey={guide.summaryKey}>
      <p className={styles.note}>{t('publicGuideEnglishOnly')}</p>
      <article lang="en" className={styles.article}>
        {guide.sections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph.slice(0, 48)}>{paragraph}</p>
            ))}
            {section.bullets && (
              <ul>
                {section.bullets.map((bullet) => (
                  <li key={bullet.slice(0, 48)}>{bullet}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </article>
      <p className={styles.contact}>
        <Link href="/resources" prefetch={false} className={styles.guideLink}>
          <ArrowLeft size={16} aria-hidden="true" />
          {t('publicGuideBack')}
        </Link>
      </p>
    </PublicPage>
  );
}

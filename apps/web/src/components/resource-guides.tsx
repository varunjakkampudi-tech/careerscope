'use client';

/** Public resource guides (18.06): localized index cards and article view.
 * Titles/summaries/chrome follow the interface language; article bodies are
 * English only for now and the page states that in the reader's language. */

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, BookOpen } from 'lucide-react';
import PublicPage from './public-page';
import { apiParsed } from '@/lib/api';
import { parsePublishedGuide, parsePublishedGuides } from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { publishedGuides } from '@/lib/content-registry';
import { resourceGuideRoute, type ResourceGuide } from '@/lib/resource-guides';
import { PUBLIC_ORIGIN, publicLogoImage, publicOgImage } from '@/lib/public-routes';
import styles from './public-page.module.css';

export function ResourcesIndex() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  // Guides published from the content editor (16.11) join the built-in
  // guides here. The API serves the published snapshot only; when it is
  // unreachable the built-in guides still list, with no error shown.
  const published = useQuery({
    queryKey: ['published-guides'],
    queryFn: ({ signal }) => apiParsed('/content/guides', parsePublishedGuides, { signal }),
    retry: 1,
  });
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
        {(published.data?.guides ?? []).map((guide) => (
          <section key={guide.slug} className={styles.card}>
            <h2>{guide.title}</h2>
            <p>{guide.summary}</p>
            <Link
              href={`/resources/guide?slug=${encodeURIComponent(guide.slug)}`}
              prefetch={false}
              className={styles.guideLink}
            >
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
      {/* Article structured data with no author or date claimed. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: guide.metaTitle,
            description: guide.metaDescription,
            url: `${PUBLIC_ORIGIN}${resourceGuideRoute(guide)}`,
            mainEntityOfPage: `${PUBLIC_ORIGIN}${resourceGuideRoute(guide)}`,
            image: publicOgImage.url,
            inLanguage: 'en',
            isPartOf: { '@type': 'WebSite', name: 'CareerScope', url: PUBLIC_ORIGIN },
            publisher: {
              '@type': 'Organization',
              name: 'CareerScope',
              logo: publicLogoImage.url,
            },
          }),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              {
                '@type': 'ListItem',
                position: 1,
                name: 'Resources',
                item: `${PUBLIC_ORIGIN}/resources`,
              },
              {
                '@type': 'ListItem',
                position: 2,
                name: guide.metaTitle,
                item: `${PUBLIC_ORIGIN}${resourceGuideRoute(guide)}`,
              },
            ],
          }),
        }}
      />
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

/**
 * One guide published from the content editor (16.11), read from the
 * public published-snapshot endpoint. The static shell carries no guide
 * text of its own, so an unpublished or archived slug shows the honest
 * not-available state and nothing else.
 */
function PublishedGuideArticle() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const slug = useSearchParams().get('slug') ?? '';
  const guide = useQuery({
    queryKey: ['published-guide', slug],
    enabled: slug.length > 0,
    queryFn: ({ signal }) =>
      apiParsed(`/content/guides/${encodeURIComponent(slug)}`, parsePublishedGuide, { signal }),
    retry: 1,
  });
  return (
    <PublicPage titleKey="publicResources" bodyKey="publicResourcesBody">
      {/* No slug is not a loading state: the query stays disabled, so
          isPending would show "Loading the guide…" forever. A missing or
          unknown slug is the same honest not-available state. */}
      {slug.length > 0 && guide.isPending && (
        <p className={styles.note}>{t('publicGuideLoading')}</p>
      )}
      {(slug.length === 0 || guide.error) && (
        <p className={styles.note}>{t('publicGuideNotFound')}</p>
      )}
      {guide.data && (
        <>
          {/* The published snapshot carries its own title and summary, so
              the note must not claim they follow the interface language
              the way the built-in guides' localized titles do. */}
          <p className={styles.note}>{t('publicGuidePublishedEnglishOnly')}</p>
          <article lang="en" className={styles.article}>
            <h2>{guide.data.guide.title}</h2>
            <p>{guide.data.guide.summary}</p>
            {guide.data.guide.sections.map((section) => (
              <section key={section.heading}>
                <h2>{section.heading}</h2>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph.slice(0, 48)}>{paragraph}</p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul>
                    {section.bullets.map((bullet) => (
                      <li key={bullet.slice(0, 48)}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </article>
        </>
      )}
      <p className={styles.contact}>
        <Link href="/resources" prefetch={false} className={styles.guideLink}>
          <ArrowLeft size={16} aria-hidden="true" />
          {t('publicGuideBack')}
        </Link>
      </p>
    </PublicPage>
  );
}

export function PublishedGuideView() {
  return (
    <Suspense>
      <PublishedGuideArticle />
    </Suspense>
  );
}

'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { PublicFooter, PublicHeader } from './public-chrome';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
import { useTheme } from '@/lib/theme';
import { PUBLIC_ORIGIN, publicLogoImage } from '@/lib/public-routes';
import styles from './public-page.module.css';

/** Shared public-site shell, Fresh Path: warm-white hero band, white
 * cards, mint closing band. Truthful copy only; registration is closed,
 * so the closing action is Sign in or Explore — never sign-up. */
export default function PublicPage({
  titleKey,
  bodyKey,
  cards,
  showContact,
  currentPath,
  children,
}: {
  titleKey: InterfaceMessage;
  bodyKey: InterfaceMessage;
  /** Route this page is served at, so the closing CTA never links to itself. */
  currentPath?: string;
  // Icons arrive as rendered nodes: component functions cannot cross the
  // server-to-client boundary (prerendering /about failed at Batch 164).
  cards?: { titleKey: InterfaceMessage; bodyKey: InterfaceMessage; icon?: ReactNode }[];
  showContact?: boolean;
  children?: ReactNode;
}) {
  const locale = useInterfaceLocale();
  const { theme } = useTheme();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'CareerScope',
    url: PUBLIC_ORIGIN,
    publisher: {
      '@type': 'Organization',
      name: 'CareerScope',
      url: PUBLIC_ORIGIN,
      logo: publicLogoImage.url,
      email: 'admin@careerscope.tech',
    },
  };
  return (
    <div className={styles.page} data-theme={theme} lang={locale}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <PublicHeader />
      <main id="main-content" className={styles.main} tabIndex={-1}>
        <section className={styles.heroBand}>
          <div className={styles.heroInner}>
            <p className={styles.pill}>
              <span className={styles.pillDot} aria-hidden="true" />
              {t('publicLandingPill')}
            </p>
            <h1>{t(titleKey)}</h1>
            <p className={styles.lead}>{t(bodyKey)}</p>
          </div>
        </section>
        <section className={styles.bodyBand}>
          <div className={styles.bodyInner}>
            {cards && (
              <div className={styles.cards}>
                {cards.map(({ icon, ...card }) => (
                  <section key={card.titleKey} className={styles.card}>
                    {icon ? (
                      <span className={styles.cardIcon} aria-hidden="true">
                        {icon}
                      </span>
                    ) : null}
                    <h2>{t(card.titleKey)}</h2>
                    <p>{t(card.bodyKey)}</p>
                  </section>
                ))}
              </div>
            )}
            {children}
            {showContact && (
              <p className={styles.contact}>
                <a href="mailto:admin@careerscope.tech">admin@careerscope.tech</a>
              </p>
            )}
          </div>
        </section>
        <section className={styles.ctaBand}>
          <div className={styles.ctaInner}>
            <div>
              <h2>{t('publicCtaTitle')}</h2>
              <p>{t('publicCtaBody')}</p>
            </div>
            <div className={styles.ctaActions}>
              <Link href="/sign-in" prefetch={false} className={styles.primary}>
                {t('publicSignIn')}
              </Link>
              {currentPath === '/features' ? (
                <Link href="/how-it-works" prefetch={false} className={styles.secondary}>
                  {t('publicSeeHow')}
                </Link>
              ) : (
                <Link href="/features" prefetch={false} className={styles.secondary}>
                  {t('publicLandingExplore')}
                </Link>
              )}
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}

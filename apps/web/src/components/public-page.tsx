'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import BrandLogo from './brand-logo';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
import { useTheme } from '@/lib/theme';
import styles from './public-page.module.css';

const nav: { href: string; key: InterfaceMessage }[] = [
  { href: '/features', key: 'publicFeatures' },
  { href: '/how-it-works', key: 'publicHow' },
  { href: '/about', key: 'publicAbout' },
  { href: '/resources', key: 'publicResources' },
  { href: '/contact', key: 'publicContact' },
  { href: '/grievance', key: 'publicGrievance' },
];

/** Shared public-site shell (Stage 18): truthful copy only, no sign-up claim while registration is closed. */
export default function PublicPage({
  titleKey,
  bodyKey,
  cards,
  showContact,
  children,
}: {
  titleKey: InterfaceMessage;
  bodyKey: InterfaceMessage;
  cards?: { titleKey: InterfaceMessage; bodyKey: InterfaceMessage }[];
  showContact?: boolean;
  children?: ReactNode;
}) {
  const locale = useInterfaceLocale();
  // Batch 145: the public shell honours the same stored Muse 5 theme as
  // the signed-in workspace instead of always rendering light.
  const { theme } = useTheme();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  // Truthful structured data only: the site and its publisher, with no
  // ratings, job postings, statistics or claims registration is open.
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'CareerScope',
    url: 'https://careerscope.tech',
    publisher: {
      '@type': 'Organization',
      name: 'CareerScope',
      url: 'https://careerscope.tech',
      logo: 'https://careerscope.tech/brand/logo-full.png',
      email: 'admin@careerscope.tech',
    },
  };
  return (
    <div className={styles.page} data-theme={theme} lang={locale}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <header className={styles.header}>
        <BrandLogo />
        <nav aria-label={t('publicFeatures')}>
          {nav.map((item) => (
            <Link key={item.href} href={item.href} prefetch={false}>
              {t(item.key)}
            </Link>
          ))}
        </nav>
        <Link href="/" prefetch={false} className={styles.signIn}>
          {t('publicSignIn')}
        </Link>
      </header>
      <main className={styles.main}>
        <h1>{t(titleKey)}</h1>
        <p className={styles.lead}>{t(bodyKey)}</p>
        <p className={styles.note}>{t('publicClosedNote')}</p>
        {cards && (
          <div className={styles.cards}>
            {cards.map((card) => (
              <section key={card.titleKey} className={styles.card}>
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
      </main>
      {/* Batch 141: public pages ended mid-canvas with no footer. The
          footer carries the brand, the same registration-closed note and
          the contact address only — no duplicate nav links, no claim. */}
      <footer className={styles.footer}>
        <BrandLogo compact />
        <p>{t('publicClosedNote')}</p>
        <a href="mailto:admin@careerscope.tech">admin@careerscope.tech</a>
      </footer>
    </div>
  );
}

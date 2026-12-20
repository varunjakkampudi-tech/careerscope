'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import BrandLogo from './brand-logo';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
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
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  return (
    <div className={styles.page} lang={locale}>
      <header className={styles.header}>
        <BrandLogo />
        <nav aria-label={t('publicFeatures')}>
          {nav.map((item) => (
            <Link key={item.href} href={item.href} prefetch={false}>
              {t(item.key)}
            </Link>
          ))}
          <Link href="/" prefetch={false} className={styles.signIn}>
            {t('publicSignIn')}
          </Link>
        </nav>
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
    </div>
  );
}

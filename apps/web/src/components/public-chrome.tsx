'use client';

/** Fresh Path public header/footer, shared by the landing and every
 * public page. Registration is closed, so the primary action is Sign in
 * (for people who already have access) — never a request-access or
 * sign-up claim. All copy comes from the en/te/hi catalogue. */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import BrandLogo from './brand-logo';
import {
  localizedText,
  localizedValue,
  useInterfaceLocale,
  type InterfaceMessage,
} from '@/lib/locale';
import styles from './public-chrome.module.css';

const nav: { href: string; key: InterfaceMessage }[] = [
  { href: '/features', key: 'publicFeatures' },
  { href: '/how-it-works', key: 'publicHow' },
  { href: '/resources', key: 'publicResources' },
  { href: '/about', key: 'publicAbout' },
  { href: '/contact', key: 'publicContact' },
  { href: '/grievance', key: 'publicGrievance' },
];

export function PublicHeader() {
  const locale = useInterfaceLocale();
  const pathname = usePathname();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  return (
    <header className={styles.header}>
      <a className="skip-link" href="#main-content">
        {t('skipContent')}
      </a>
      <Link href="/" prefetch={false} className={styles.brand} aria-label={t('brandName')}>
        <BrandLogo />
      </Link>
      <nav aria-label={t('publicPrimaryNav')}>
        {nav.map((item) => {
          const current = pathname === item.href || pathname?.startsWith(`${item.href}/`) === true;
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              aria-current={current ? 'page' : undefined}
              className={current ? styles.navCurrent : undefined}
            >
              {t(item.key)}
            </Link>
          );
        })}
      </nav>
      <Link href="/sign-in" prefetch={false} className={styles.signIn}>
        {t('publicSignIn')}
      </Link>
    </header>
  );
}

const columns: { titleKey: InterfaceMessage; links: { href: string; key: InterfaceMessage }[] }[] =
  [
    {
      titleKey: 'publicFooterProduct',
      links: [
        { href: '/features', key: 'publicFeatures' },
        { href: '/how-it-works', key: 'publicHow' },
        { href: '/resources', key: 'publicResources' },
      ],
    },
    {
      titleKey: 'publicFooterCompany',
      links: [
        { href: '/about', key: 'publicAbout' },
        { href: '/contact', key: 'publicContact' },
        { href: '/grievance', key: 'publicGrievance' },
      ],
    },
    {
      titleKey: 'publicFooterLegal',
      links: [
        { href: '/grievance', key: 'publicGrievance' },
        { href: '/sign-in', key: 'publicSignIn' },
      ],
    },
  ];

export function PublicFooter() {
  const locale = useInterfaceLocale();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <div className={styles.footerBrand}>
          <BrandLogo />
          <p>{t('publicFooterTagline')}</p>
          <p className={styles.footerNote}>{t('publicClosedNote')}</p>
          <a href="mailto:admin@careerscope.tech">admin@careerscope.tech</a>
        </div>
        {columns.map((column) => (
          <nav key={column.titleKey} aria-label={t(column.titleKey)}>
            <h2>{t(column.titleKey)}</h2>
            {column.links.map((link) => (
              <Link key={`${column.titleKey}-${link.href}`} href={link.href} prefetch={false}>
                {t(link.key)}
              </Link>
            ))}
          </nav>
        ))}
      </div>
      <div className={styles.footerBase}>
        <p>{localizedValue(locale, 'publicCopyright', new Date().getFullYear())}</p>
        <Link href="/sign-in" prefetch={false}>
          {t('publicSignIn')}
        </Link>
      </div>
    </footer>
  );
}

'use client';

/** Public landing (root), Landing 1: light navy/blue hero, photo-led and
 * low on text, while registration is closed. Sign in is the primary
 * action; nothing here collects details or offers account creation.
 *
 * The shared PublicPage shell renders its own heading and lead above its
 * children, which cannot sit above this hero, so the landing carries the
 * same header, footer, theme and structured data itself (same nav keys,
 * same registration-closed note). If PublicPage gains a hero variant,
 * fold this shell back into it.
 *
 * i18n: all copy uses en/te/hi catalogue keys. */

import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import BrandLogo from './brand-logo';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
import { PUBLIC_ORIGIN, publicLogoImage } from '@/lib/public-routes';
import { useTheme } from '@/lib/theme';
import styles from './public-landing.module.css';

const nav: { href: string; key: InterfaceMessage }[] = [
  { href: '/features', key: 'publicFeatures' },
  { href: '/how-it-works', key: 'publicHow' },
  { href: '/about', key: 'publicAbout' },
  { href: '/resources', key: 'publicResources' },
  { href: '/contact', key: 'publicContact' },
  { href: '/grievance', key: 'publicGrievance' },
];

/* Photo cards: one short line each, linking to the page that carries the
 * detail. Photographs are decorative next to their captions (empty alt). */
const cards = [
  {
    href: '/resources/tailoring-a-resume-honestly',
    src: '/brand/landing-resume.jpg',
    titleKey: 'publicLandingCardResumeTitle',
    bodyKey: 'publicLandingCardResumeBody',
  },
  {
    href: '/resources/interview-preparation',
    src: '/brand/landing-interview.jpg',
    titleKey: 'publicLandingCardInterviewTitle',
    bodyKey: 'publicLandingCardInterviewBody',
  },
  {
    href: '/features',
    src: '/brand/landing-focus.jpg',
    titleKey: 'publicLandingCardFocusTitle',
    bodyKey: 'publicLandingCardFocusBody',
  },
];

const cardRise = [styles.riseCard1, styles.riseCard2, styles.riseCard3];

export default function PublicLanding() {
  const locale = useInterfaceLocale();
  const { theme } = useTheme();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  // Truthful structured data only, matching the shared public shell: the
  // site and its publisher, with no claim registration is open.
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
      <header className={styles.header}>
        <BrandLogo />
        <nav>
          {nav.map((item) => (
            <Link key={item.href} href={item.href} prefetch={false}>
              {t(item.key)}
            </Link>
          ))}
        </nav>
        <Link href="/sign-in" prefetch={false} className={styles.headerSignIn}>
          {t('publicSignIn')}
        </Link>
      </header>

      <main className={styles.main}>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={`${styles.pill} ${styles.rise1}`}>
              <span className={styles.pillDot} aria-hidden="true" />
              {t('publicLandingPill')}
            </p>
            <h1 className={styles.rise2}>
              {t('publicLandingTitleLead')}
              <span className={styles.focus}>{t('publicLandingTitleFocus')}</span>.
            </h1>
            <p className={`${styles.sub} ${styles.rise3}`}>{t('publicLandingSub')}</p>
            <div className={`${styles.actions} ${styles.rise4}`}>
              <Link href="/sign-in" prefetch={false} className={styles.primary}>
                {t('publicSignIn')}
                <ArrowRight size={18} aria-hidden="true" className={styles.primaryArrow} />
              </Link>
              <Link href="/features" prefetch={false} className={styles.secondary}>
                {t('publicLandingExplore')}
              </Link>
            </div>
            <p className={`${styles.note} ${styles.rise5}`}>
              <span className={styles.noteDot} aria-hidden="true" />
              {t('publicLandingOpeningSoon')}
            </p>
          </div>

          <div className={`${styles.heroPhoto} ${styles.risePhoto}`}>
            <Image
              src="/brand/landing-team.jpg"
              alt=""
              aria-hidden="true"
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 560px"
              draggable={false}
            />
          </div>
        </section>

        <section className={styles.cards} aria-label={t('publicFeatures')}>
          {cards.map((card, index) => (
            <Link
              key={card.src}
              href={card.href}
              prefetch={false}
              className={`${styles.card} ${cardRise[index]}`}
            >
              <span className={styles.cardPhoto}>
                <Image
                  src={card.src}
                  alt=""
                  aria-hidden="true"
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 33vw, 380px"
                  draggable={false}
                />
              </span>
              <span className={styles.cardText}>
                <span className={styles.cardTitle}>{t(card.titleKey as InterfaceMessage)}</span>
                <span className={styles.cardBody}>{t(card.bodyKey as InterfaceMessage)}</span>
              </span>
            </Link>
          ))}
        </section>
      </main>

      <footer className={styles.footer}>
        <BrandLogo compact />
        <p>{t('publicClosedNote')}</p>
        <a href="mailto:admin@careerscope.tech">admin@careerscope.tech</a>
      </footer>
    </div>
  );
}

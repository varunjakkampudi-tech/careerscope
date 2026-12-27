'use client';

/** Public landing (root), Fresh Path: warm white, headline left, team
 * photograph right with four overlapping preview cards, career-path
 * photo cards, tool cards, three steps, mint trust band, footer.
 * Registration is closed: the primary action is Sign in, the secondary
 * is Explore/See how it works, and the closed note is stated plainly.
 * No statistics, names or testimonials are claimed; the mini cards are
 * qualitative previews of the workspace, not user data. Photographs are
 * the existing local brand images, cropped per card.
 *
 * i18n: all copy uses en/te/hi catalogue keys. */

import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, BadgeCheck, Globe2, Lock } from 'lucide-react';
import { PublicFooter, PublicHeader } from './public-chrome';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
import { PUBLIC_ORIGIN, publicLogoImage } from '@/lib/public-routes';
import { useTheme } from '@/lib/theme';
import styles from './public-landing.module.css';

const miniCards: {
  labelKey: InterfaceMessage;
  titleKey: InterfaceMessage;
  bodyKey: InterfaceMessage;
  badge?: boolean;
  arrow?: boolean;
  progress?: boolean;
}[] = [
  {
    labelKey: 'publicMiniRoadmapLabel',
    titleKey: 'publicMiniRoadmapTitle',
    bodyKey: 'publicMiniRoadmapBody',
    progress: true,
  },
  {
    labelKey: 'publicMiniResumeLabel',
    titleKey: 'publicMiniResumeTitle',
    bodyKey: 'publicMiniResumeBody',
    badge: true,
  },
  {
    labelKey: 'publicMiniMatchLabel',
    titleKey: 'publicMiniMatchTitle',
    bodyKey: 'publicMiniMatchBody',
  },
  {
    labelKey: 'publicMiniNextLabel',
    titleKey: 'publicMiniNextTitle',
    bodyKey: 'publicMiniNextBody',
    arrow: true,
  },
];

/* Career-path cards link to the features page that carries the detail.
 * Only four local photographs exist, so crops differ per card
 * (object-position) instead of importing external imagery. */
const paths: {
  src: string;
  position: string;
  titleKey: InterfaceMessage;
  bodyKey: InterfaceMessage;
}[] = [
  {
    src: '/brand/landing-focus.jpg',
    position: '50% 30%',
    titleKey: 'publicPathSoftwareTitle',
    bodyKey: 'publicPathSoftwareBody',
  },
  {
    src: '/brand/landing-team.jpg',
    position: '72% 35%',
    titleKey: 'publicPathDataTitle',
    bodyKey: 'publicPathDataBody',
  },
  {
    src: '/brand/landing-interview.jpg',
    position: '50% 25%',
    titleKey: 'publicPathProductTitle',
    bodyKey: 'publicPathProductBody',
  },
  {
    src: '/brand/landing-resume.jpg',
    position: '30% 40%',
    titleKey: 'publicPathDesignTitle',
    bodyKey: 'publicPathDesignBody',
  },
  {
    src: '/brand/landing-focus.jpg',
    position: '78% 65%',
    titleKey: 'publicPathMarketingTitle',
    bodyKey: 'publicPathMarketingBody',
  },
  {
    src: '/brand/landing-team.jpg',
    position: '22% 60%',
    titleKey: 'publicPathFinanceTitle',
    bodyKey: 'publicPathFinanceBody',
  },
];

const tools: {
  href: string;
  src: string;
  position: string;
  titleKey: InterfaceMessage;
  bodyKey: InterfaceMessage;
}[] = [
  {
    href: '/how-it-works',
    src: '/brand/landing-resume.jpg',
    position: '65% 35%',
    titleKey: 'publicToolRoadmapTitle',
    bodyKey: 'publicToolRoadmapBody',
  },
  {
    href: '/resources/tailoring-a-resume-honestly',
    src: '/brand/landing-focus.jpg',
    position: '35% 55%',
    titleKey: 'publicToolResumeTitle',
    bodyKey: 'publicToolResumeBody',
  },
  {
    href: '/resources/interview-preparation',
    src: '/brand/landing-interview.jpg',
    position: '50% 45%',
    titleKey: 'publicToolInterviewTitle',
    bodyKey: 'publicToolInterviewBody',
  },
  {
    href: '/features',
    src: '/brand/landing-team.jpg',
    position: '50% 20%',
    titleKey: 'publicToolSkillsTitle',
    bodyKey: 'publicToolSkillsBody',
  },
];

const steps: { titleKey: InterfaceMessage; bodyKey: InterfaceMessage }[] = [
  { titleKey: 'publicStep1Title', bodyKey: 'publicStep1Body' },
  { titleKey: 'publicStep2Title', bodyKey: 'publicStep2Body' },
  { titleKey: 'publicStep3Title', bodyKey: 'publicStep3Body' },
];

const trust = [
  { icon: Globe2, titleKey: 'publicTrustIndiaTitle', bodyKey: 'publicTrustIndiaBody' },
  { icon: Lock, titleKey: 'publicTrustPrivateTitle', bodyKey: 'publicTrustPrivateBody' },
  {
    icon: BadgeCheck,
    titleKey: 'publicTrustStandardsTitle',
    bodyKey: 'publicTrustStandardsBody',
  },
] as const;

export default function PublicLanding() {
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
      <main id="main-content" tabIndex={-1}>
        <section className={styles.heroBand}>
          <div className={styles.hero}>
            <div className={styles.heroCopy}>
              <p className={styles.pill}>
                <span className={styles.pillDot} aria-hidden="true" />
                {t('publicLandingPill')}
              </p>
              <h1>
                {t('publicLandingTitleLead')}
                <span className={styles.focus}>{t('publicLandingTitleFocus')}.</span>
              </h1>
              <p className={styles.sub}>{t('publicLandingSub')}</p>
              <div className={styles.actions}>
                <Link href="/sign-in" prefetch={false} className={styles.primary}>
                  {t('publicSignIn')}
                </Link>
                <Link href="/how-it-works" prefetch={false} className={styles.secondary}>
                  {t('publicSeeHow')}
                </Link>
              </div>
              <p className={styles.note}>
                <span className={styles.noteDot} aria-hidden="true" />
                {t('publicLandingOpeningSoon')}
              </p>
            </div>
            <div className={styles.heroVisual}>
              <div className={styles.heroPhoto}>
                <Image
                  src="/brand/landing-team.jpg"
                  alt=""
                  aria-hidden="true"
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 760px"
                  draggable={false}
                />
              </div>
              <div className={styles.miniCards}>
                {miniCards.map((card) => (
                  <div key={card.labelKey} className={styles.miniCard}>
                    <p className={styles.miniLabel}>
                      {t(card.labelKey)}
                      {card.badge ? (
                        <span className={styles.miniBadge}>{t('publicMiniResumeBadge')}</span>
                      ) : card.arrow ? (
                        <ArrowRight size={15} aria-hidden="true" className={styles.miniArrow} />
                      ) : (
                        <span
                          className={card.progress ? styles.miniDotTeal : styles.miniDotAmber}
                          aria-hidden="true"
                        />
                      )}
                    </p>
                    <p className={styles.miniTitle}>{t(card.titleKey)}</p>
                    {card.progress ? (
                      <span className={styles.miniProgress} aria-hidden="true">
                        <span />
                      </span>
                    ) : (
                      <p className={styles.miniBody}>{t(card.bodyKey)}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className={styles.pathsBand} aria-labelledby="paths-title">
          <div className={styles.bandInner}>
            <div className={styles.bandHead}>
              <div>
                <p className={styles.eyebrow}>{t('publicPathsEyebrow')}</p>
                <h2 id="paths-title">{t('publicPathsTitle')}</h2>
              </div>
              <p className={styles.bandLead}>{t('publicPathsLead')}</p>
            </div>
            <div className={styles.pathGrid}>
              {paths.map((path) => (
                <Link
                  key={path.titleKey}
                  href="/features"
                  prefetch={false}
                  className={styles.photoCard}
                >
                  <span className={styles.cardPhoto}>
                    <Image
                      src={path.src}
                      alt=""
                      aria-hidden="true"
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 430px"
                      style={{ objectPosition: path.position }}
                      draggable={false}
                    />
                  </span>
                  <span className={styles.cardText}>
                    <span className={styles.cardTitle}>{t(path.titleKey)}</span>
                    <span className={styles.cardBody}>{t(path.bodyKey)}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.toolsBand} aria-labelledby="tools-title">
          <div className={styles.bandInner}>
            <p className={styles.eyebrow}>{t('publicToolsEyebrow')}</p>
            <h2 id="tools-title" className={styles.bandTitle}>
              {t('publicToolsTitle')}
            </h2>
            <div className={styles.toolGrid}>
              {tools.map((tool) => (
                <Link
                  key={tool.titleKey}
                  href={tool.href}
                  prefetch={false}
                  className={styles.photoCard}
                >
                  <span className={`${styles.cardPhoto} ${styles.toolPhoto}`}>
                    <Image
                      src={tool.src}
                      alt=""
                      aria-hidden="true"
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 320px"
                      style={{ objectPosition: tool.position }}
                      draggable={false}
                    />
                  </span>
                  <span className={styles.cardText}>
                    <span className={styles.cardTitle}>{t(tool.titleKey)}</span>
                    <span className={styles.cardBody}>{t(tool.bodyKey)}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.stepsBand} aria-labelledby="steps-title">
          <div className={styles.bandInner}>
            <p className={styles.eyebrow}>{t('publicStepsEyebrow')}</p>
            <h2 id="steps-title" className={styles.bandTitle}>
              {t('publicStepsTitle')}
            </h2>
            <ol className={styles.stepGrid}>
              {steps.map((step, index) => (
                <li key={step.titleKey} className={styles.stepCard}>
                  <span className={styles.stepNumber} aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <h3>{t(step.titleKey)}</h3>
                  <p>{t(step.bodyKey)}</p>
                </li>
              ))}
            </ol>
            <div className={styles.stepsActions}>
              <Link href="/sign-in" prefetch={false} className={styles.primary}>
                {t('publicSignIn')}
              </Link>
              <Link href="/features" prefetch={false} className={styles.secondary}>
                {t('publicLandingExplore')}
              </Link>
            </div>
          </div>
        </section>

        <section className={styles.trustBand}>
          <div className={styles.trustInner}>
            {trust.map(({ icon: Icon, titleKey, bodyKey }) => (
              <div key={titleKey} className={styles.trustItem}>
                <Icon size={24} aria-hidden="true" className={styles.trustIcon} />
                <div>
                  <h2>{t(titleKey)}</h2>
                  <p>{t(bodyKey)}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}

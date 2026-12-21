'use client';

/**
 * AI Assistant: an honest status page, not a chat. AI help is off unless
 * the deployment enables it (the session reports the real state), and the
 * tools linked here already exist in the workspace and work with built-in
 * rules. Nothing here calls a provider or applies for a job.
 */
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  ClipboardCheck,
  FileText,
  MailCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
import { useSession } from '@/lib/session';
import { LoadingState, NoticeState } from './ui-states';
import styles from './insights-admin.module.css';

interface AssistantTool {
  icon: LucideIcon;
  title: InterfaceMessage;
  body: InterfaceMessage;
  link: InterfaceMessage;
  href: string;
}

const tools: AssistantTool[] = [
  {
    icon: FileText,
    title: 'builderBulletTitle',
    body: 'assistantBulletBody',
    link: 'assistantBulletLink',
    href: '/resume',
  },
  {
    icon: ClipboardCheck,
    title: 'mockTitle',
    body: 'assistantPrepBody',
    link: 'assistantPrepLink',
    href: '/preparation',
  },
  {
    icon: MailCheck,
    title: 'emailCheckTitle',
    body: 'assistantEmailBody',
    link: 'assistantEmailLink',
    href: '/applications',
  },
  {
    icon: BarChart3,
    title: 'matchingHeading',
    body: 'assistantMatchingBody',
    link: 'matchHowMatchingWorks',
    href: '/matching',
  },
];

export default function AssistantPanel() {
  const locale = useInterfaceLocale();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  const session = useSession();
  const aiEnabled = session.data?.aiEnabled;
  return (
    <div className={styles.page} lang={locale}>
      <header>
        <h1>{t('assistantTitle')}</h1>
        <p className={styles.intro}>{t('assistantIntro')}</p>
      </header>
      <section className={styles.card} aria-labelledby="assistant-status">
        <h2 id="assistant-status">
          <Sparkles size={18} aria-hidden="true" /> {t('assistantStatusTitle')}
        </h2>
        {session.isPending ? (
          <LoadingState variant="inline" message={t('assistantStatusLoading')} />
        ) : (
          <NoticeState
            tone="status"
            message={t(
              aiEnabled === true
                ? 'assistantStatusOn'
                : aiEnabled === false
                  ? 'assistantStatusOff'
                  : 'assistantStatusUnknown',
            )}
          />
        )}
        <p className={styles.muted}>{t('assistantNoAutoApply')}</p>
      </section>
      <section aria-labelledby="assistant-tools">
        <h2 id="assistant-tools">{t('assistantToolsTitle')}</h2>
        <div className={styles.grid}>
          {tools.map(({ icon: Icon, title, body, link, href }) => (
            <article key={href} className={styles.card}>
              <h3>
                <Icon size={18} aria-hidden="true" /> {t(title)}
              </h3>
              <p className={styles.muted}>{t(body)}</p>
              <div className={styles.actions}>
                <Link className={styles.cardLink} href={href} prefetch={false}>
                  {t(link)} <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

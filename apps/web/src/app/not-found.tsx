'use client';

import Link from 'next/link';
import { Signpost } from 'lucide-react';
import BrandLogo from '@/components/brand-logo';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { useTheme } from '@/lib/theme';
import styles from './route-state.module.css';

/** Not-found page (Fresh Path sys-errors board, 404 frame). */
export default function NotFound() {
  const locale = useInterfaceLocale();
  const { theme } = useTheme();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <main className={styles.page} data-theme={theme}>
      <div className={`route-state-card ${styles.card}`}>
        <BrandLogo />
        <span className={styles.iconCircle} aria-hidden="true">
          <Signpost size={36} />
        </span>
        <h1>{t('pageNotFoundTitle')}</h1>
        <p>{t('pageNotFoundBody')}</p>
        <div className={styles.actions}>
          <Link href="/dashboard" className={styles.primary}>
            {t('goToDashboard')}
          </Link>
          <Link href="/jobs" className={styles.secondary}>
            {t('findJobs')}
          </Link>
        </div>
      </div>
    </main>
  );
}

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CircleAlert, RotateCcw, WifiOff } from 'lucide-react';
import BrandLogo from '@/components/brand-logo';
import { NoticeState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { useTheme } from '@/lib/theme';
import styles from './route-state.module.css';

/**
 * Route error boundary (Fresh Path sys-errors board): plain-language
 * recovery, never a raw error dump. When the device is offline the
 * same card says so instead of blaming the server, and it flips back
 * on its own when the connection returns.
 */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const locale = useInterfaceLocale();
  const { theme } = useTheme();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return (
    <main className={styles.page} data-theme={theme}>
      <NoticeState as="div" tone="alert" className={`route-state-card ${styles.card}`}>
        <BrandLogo />
        <span
          className={`${styles.iconCircle} ${offline ? '' : styles.iconCircleAmber}`}
          aria-hidden="true"
        >
          {offline ? <WifiOff size={36} /> : <CircleAlert size={36} />}
        </span>
        <h1>{offline ? t('offlineTitle') : t('pageLoadErrorTitle')}</h1>
        <p>{offline ? t('offlineBody') : t('pageLoadErrorBody')}</p>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => reset()}>
            <RotateCcw size={16} aria-hidden="true" /> {t('tryAgain')}
          </button>
          <Link href="/dashboard" className={styles.secondary}>
            {t('goToDashboard')}
          </Link>
        </div>
      </NoticeState>
    </main>
  );
}

'use client';

import Link from 'next/link';
import BrandLogo from '@/components/brand-logo';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { useTheme } from '@/lib/theme';

/** Not-found page in the same Mobile 1 style as every other route. */
export default function NotFound() {
  const locale = useInterfaceLocale();
  const { theme } = useTheme();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <main className="route-state" data-theme={theme}>
      <div className="route-state-card">
        <BrandLogo />
        <h1>{t('pageNotFoundTitle')}</h1>
        <p>{t('pageNotFoundBody')}</p>
        <div className="route-state-actions">
          <Link href="/dashboard" className="route-state-primary">
            {t('goToDashboard')}
          </Link>
          <Link href="/jobs" className="route-state-secondary">
            {t('findJobs')}
          </Link>
        </div>
      </div>
    </main>
  );
}

'use client';

import Link from 'next/link';
import { RotateCcw } from 'lucide-react';
import BrandLogo from '@/components/brand-logo';
import { localizedText, useInterfaceLocale } from '@/lib/locale';

/** Route error boundary: plain-language recovery, never a raw error dump. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <main className="route-state">
      <div className="route-state-card" role="alert">
        <BrandLogo />
        <h1>{t('pageLoadErrorTitle')}</h1>
        <p>{t('pageLoadErrorBody')}</p>
        <div className="route-state-actions">
          <button type="button" className="route-state-primary" onClick={() => reset()}>
            <RotateCcw size={16} aria-hidden="true" /> {t('tryAgain')}
          </button>
          <Link href="/dashboard" className="route-state-secondary">
            {t('goToDashboard')}
          </Link>
        </div>
      </div>
    </main>
  );
}

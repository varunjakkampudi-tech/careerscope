'use client';

import BrandLogo from '@/components/brand-logo';
import { localizedText, useInterfaceLocale } from '@/lib/locale';

/** Route loader shown while a screen's code/data loads (Mobile 1 style). */
export default function Loading() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <main className="route-state">
      <div className="route-state-card" role="status" aria-label={t('routeLoadingCareerScope')}>
        <BrandLogo />
        <span className="route-loader-ring" aria-hidden="true" />
        <p>{t('routeLoadingWorkspace')}</p>
        <div className="route-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    </main>
  );
}

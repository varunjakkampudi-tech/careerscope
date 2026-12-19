'use client';

import { localizedText, useInterfaceLocale } from '@/lib/locale';

/** In-shell skeleton while an authenticated route loads. */
export default function AppLoading() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <div
      className="route-state-card"
      role="status"
      aria-label={t('loading')}
      style={{ margin: '8px auto' }}
    >
      <span className="route-loader-ring" aria-hidden="true" />
      <p>{t('loading')}</p>
      <div className="route-skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

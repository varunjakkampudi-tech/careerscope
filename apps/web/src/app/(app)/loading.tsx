'use client';

import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { NoticeState } from '@/components/ui-states';

/** In-shell skeleton while an authenticated route loads. */
export default function AppLoading() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <NoticeState
      as="div"
      tone="status"
      className="route-state-card"
      ariaLabel={t('loading')}
      style={{ margin: '8px auto' }}
    >
      <span className="route-loader-ring" aria-hidden="true" />
      <p>{t('loading')}</p>
      <div className="route-skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </NoticeState>
  );
}

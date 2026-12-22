'use client';

import BrandLogo from '@/components/brand-logo';
import { NoticeState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { useTheme } from '@/lib/theme';

/** Route loader shown while a screen's code/data loads (Mobile 1 style). */
export default function Loading() {
  const locale = useInterfaceLocale();
  const { theme } = useTheme();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <main className="route-state" data-theme={theme}>
      <NoticeState
        as="div"
        tone="status"
        className="route-state-card"
        ariaLabel={t('routeLoadingCareerScope')}
      >
        <BrandLogo />
        <span className="route-loader-ring" aria-hidden="true" />
        <p>{t('routeLoadingWorkspace')}</p>
        <div className="route-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </NoticeState>
    </main>
  );
}

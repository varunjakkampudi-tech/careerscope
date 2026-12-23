'use client';

import BrandLogo from '@/components/brand-logo';
import { NoticeState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { useTheme } from '@/lib/theme';
import styles from './route-state.module.css';

/** Route loader shown while a screen's code/data loads (Fresh Path sys-loading board). */
export default function Loading() {
  const locale = useInterfaceLocale();
  const { theme } = useTheme();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <main className={styles.page} data-theme={theme}>
      <NoticeState
        as="div"
        tone="status"
        className={`route-state-card ${styles.card}`}
        ariaLabel={t('routeLoadingCareerScope')}
      >
        <BrandLogo />
        <span className={styles.ring} aria-hidden="true" />
        <p>{t('routeLoadingWorkspace')}</p>
        <div className={styles.skeleton} data-route-skeleton aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </NoticeState>
    </main>
  );
}

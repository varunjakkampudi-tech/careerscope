'use client';

import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { NoticeState } from '@/components/ui-states';
import styles from '../route-state.module.css';

/** In-shell skeleton while an authenticated route loads (Fresh Path sys-loading board). */
export default function AppLoading() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <NoticeState
      as="div"
      tone="status"
      className={`route-state-card ${styles.card} ${styles.inlineCard}`}
      ariaLabel={t('loading')}
    >
      <span className={styles.ring} aria-hidden="true" />
      <p>{t('loading')}</p>
      <div className={styles.skeleton} data-route-skeleton aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </NoticeState>
  );
}

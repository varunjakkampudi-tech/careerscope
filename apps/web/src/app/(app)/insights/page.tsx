'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import styles from './page.module.css';

const InsightsPanel = lazy(() => import('@/components/insights-panel'));
const OffersPanel = lazy(() => import('@/components/offers-panel'));

export default function InsightsPage() {
  const locale = useInterfaceLocale();
  return (
    <div className={styles.page}>
      <Suspense fallback={<LoadingState message={localizedText(locale, 'loading')} />}>
        <InsightsPanel />
        <OffersPanel />
      </Suspense>
    </div>
  );
}

'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import styles from './page.module.css';

const AssistantPanel = lazy(() => import('@/components/assistant-panel'));

export default function AssistantPage() {
  const locale = useInterfaceLocale();
  return (
    <div className={styles.page}>
      <Suspense fallback={<LoadingState message={localizedText(locale, 'assistantLoading')} />}>
        <AssistantPanel />
      </Suspense>
    </div>
  );
}

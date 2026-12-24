'use client';

import { lazy, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import styles from './page.module.css';

const PreparationPanel = lazy(() => import('@/components/preparation-panel'));

export default function PreparationPage() {
  const router = useRouter();
  const locale = useInterfaceLocale();
  return (
    <div className={styles.page}>
      <Suspense fallback={<LoadingState message={localizedText(locale, 'loading')} />}>
        <PreparationPanel onProfile={() => router.push('/resume')} />
      </Suspense>
    </div>
  );
}

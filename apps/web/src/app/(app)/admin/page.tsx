'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import styles from './page.module.css';

const AdminPanel = lazy(() => import('@/components/admin-panel'));

export default function AdminPage() {
  const locale = useInterfaceLocale();
  return (
    <div className={styles.wrap}>
      <Suspense fallback={<LoadingState message={localizedText(locale, 'adminTitle')} />}>
        <AdminPanel />
      </Suspense>
    </div>
  );
}

'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import styles from './page.module.css';

const SkillsPanel = lazy(() => import('@/components/skills-panel'));

export default function SkillsPage() {
  const locale = useInterfaceLocale();
  return (
    <div className={styles.page}>
      <Suspense fallback={<LoadingState message={localizedText(locale, 'skillsLoading')} />}>
        <SkillsPanel />
      </Suspense>
    </div>
  );
}

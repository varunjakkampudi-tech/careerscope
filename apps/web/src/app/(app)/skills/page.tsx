'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';

const SkillsPanel = lazy(() => import('@/components/skills-panel'));

export default function SkillsPage() {
  const locale = useInterfaceLocale();
  return (
    <Suspense fallback={<LoadingState message={localizedText(locale, 'skillsLoading')} />}>
      <SkillsPanel />
    </Suspense>
  );
}

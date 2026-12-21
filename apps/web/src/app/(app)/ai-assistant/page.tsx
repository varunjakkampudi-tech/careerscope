'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';

const AssistantPanel = lazy(() => import('@/components/assistant-panel'));

export default function AssistantPage() {
  const locale = useInterfaceLocale();
  return (
    <Suspense fallback={<LoadingState message={localizedText(locale, 'assistantLoading')} />}>
      <AssistantPanel />
    </Suspense>
  );
}

'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';

const InsightsPanel = lazy(() => import('@/components/insights-panel'));

export default function InsightsPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading insights…" />}>
      <InsightsPanel />
    </Suspense>
  );
}

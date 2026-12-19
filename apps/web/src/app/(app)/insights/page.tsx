'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';

const InsightsPanel = lazy(() => import('@/components/insights-panel'));
const OffersPanel = lazy(() => import('@/components/offers-panel'));

export default function InsightsPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading insights…" />}>
      <InsightsPanel />
      <OffersPanel />
    </Suspense>
  );
}

'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';

const ReferralsPanel = lazy(() => import('@/components/referrals-panel'));

// Direct route only: no navigation entry while referrals are flagged
// off, so the gated surface is not advertised to candidates.
export default function ReferralsPage() {
  const locale = useInterfaceLocale();
  return (
    <Suspense fallback={<LoadingState message={localizedText(locale, 'referralsTitle')} />}>
      <ReferralsPanel />
    </Suspense>
  );
}

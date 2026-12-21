'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';

const RecruiterDashboard = lazy(() => import('@/components/recruiter-dashboard'));

// Direct route only: no navigation entry while the recruiter portal is
// flagged off, so the gated surface is not advertised to candidates.
export default function RecruiterPage() {
  const locale = useInterfaceLocale();
  return (
    <Suspense fallback={<LoadingState message={localizedText(locale, 'recruiterTitle')} />}>
      <RecruiterDashboard />
    </Suspense>
  );
}

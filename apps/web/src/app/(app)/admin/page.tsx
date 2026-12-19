'use client';

import { lazy, Suspense } from 'react';
import { LoadingState } from '@/components/ui-states';

const AdminPanel = lazy(() => import('@/components/admin-panel'));

export default function AdminPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading administration…" />}>
      <AdminPanel />
    </Suspense>
  );
}

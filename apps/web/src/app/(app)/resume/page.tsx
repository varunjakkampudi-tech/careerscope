'use client';

import { lazy, Suspense, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import { setHasUnsavedChanges } from '@/lib/unsaved-changes';
import { LoadingState } from '@/components/ui-states';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import styles from './page.module.css';

const ProfileEditor = lazy(() => import('@/components/profile-editor'));
const ResumeBuilderPanel = lazy(() => import('@/components/resume-builder-panel'));

export default function ResumePage() {
  const router = useRouter();
  const session = useSession();
  const locale = useInterfaceLocale();
  useEffect(() => {
    setHasUnsavedChanges(false);
  }, [session.data?.owner]);
  return (
    <Suspense fallback={<LoadingState message={localizedText(locale, 'profileLoading')} />}>
      <div className={styles.resumePage}>
        <ProfileEditor
          key={session.data?.owner ?? '__no-owner__'}
          csrf={session.data?.csrf ?? ''}
          onDirty={setHasUnsavedChanges}
          onBack={() => router.push('/dashboard')}
        />
        <ResumeBuilderPanel key={`builder-${session.data?.owner ?? '__no-owner__'}`} />
      </div>
    </Suspense>
  );
}

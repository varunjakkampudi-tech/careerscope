'use client';

import { lazy, Suspense, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import { LoadingState } from '@/components/ui-states';
import InterfaceLanguagePreference from '@/components/interface-language-preference';
import { ArrowLeft } from 'lucide-react';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import styles from './page.module.css';

const AccountSecurity = lazy(() => import('@/components/account-security'));
const NotificationPreferences = lazy(() => import('@/components/notification-preferences'));
const PrivacyPanel = lazy(() => import('@/components/privacy-panel'));
const CandidateVerification = lazy(() => import('@/components/candidate-verification'));
const ConsentRegistry = lazy(() => import('@/components/consent-registry'));

export default function SettingsPage() {
  const router = useRouter();
  const session = useSession();
  const locale = useInterfaceLocale();
  // Leaving while a sign-out request is in flight would drop its result, so the way back waits.
  const [signingOut, setSigningOut] = useState(false);
  return (
    <div className={styles.page} lang={locale}>
      <header className={styles.header}>
        <div>
          <h1>{localizedText(locale, 'settings')}</h1>
          <p className={styles.intro}>{localizedText(locale, 'settingsIntro')}</p>
        </div>
        <button
          type="button"
          className={styles.backButton}
          disabled={signingOut}
          onClick={() => router.push('/dashboard')}
        >
          <ArrowLeft size={18} aria-hidden="true" />
          {localizedText(locale, 'backToSearch')}
        </button>
      </header>
      <InterfaceLanguagePreference />
      <Suspense fallback={<LoadingState message={localizedText(locale, 'loading')} />}>
        <AccountSecurity csrf={session.data?.csrf ?? ''} onBusyChange={setSigningOut} />
      </Suspense>
      <Suspense
        fallback={
          <LoadingState message={localizedText(locale, 'notificationPreferencesLoading')} />
        }
      >
        <NotificationPreferences />
      </Suspense>
      <Suspense fallback={<LoadingState message={localizedText(locale, 'consentLoading')} />}>
        <ConsentRegistry />
      </Suspense>
      <Suspense fallback={<LoadingState message={localizedText(locale, 'loading')} />}>
        <CandidateVerification />
      </Suspense>
      <Suspense fallback={<LoadingState message={localizedText(locale, 'loading')} />}>
        <PrivacyPanel />
      </Suspense>
    </div>
  );
}

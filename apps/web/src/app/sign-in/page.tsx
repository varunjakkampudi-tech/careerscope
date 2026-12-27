'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import AccountForm from '@/components/account-form';
import BrandLogo from '@/components/brand-logo';
import { LoadingState, NoticeState } from '@/components/ui-states';
import { useSession } from '@/lib/session';
import { clearAuthQueryCache } from '@/lib/query-cache';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { useTheme } from '@/lib/theme';
import Image from 'next/image';
import Link from 'next/link';
import styles from './sign-in.module.css';

function SignIn() {
  const router = useRouter();
  const cache = useQueryClient();
  const params = useSearchParams();
  const session = useSession();
  const locale = useInterfaceLocale();
  // Batch 145: sign-in honours the stored Muse 5 theme (registration
  // stays closed; only the palette follows the visitor's preference).
  const { theme } = useTheme();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const authenticated = session.data?.authenticated === true;
  const expired = params.get('expired') === '1';
  const noticeParam = params.get('notice');
  const notice = noticeParam === 'rate_limited' ? t('noticeRateLimited') : '';

  useEffect(() => {
    // The one other authenticated-boundary redirect (CS-6): a signed-in
    // visitor to the sign-in screen has nothing to do here, so send them
    // straight to the real workspace rather than re-showing a form that
    // would just look broken next to an already-valid session.
    if (session.isSuccess && authenticated) router.replace('/dashboard');
  }, [authenticated, router, session.isSuccess]);

  return (
    <div className={`auth-shell ${styles.page}`} data-theme={theme} lang={locale}>
      <a className="skip-link" href="#workspace-content">
        {t('skipContent')}
      </a>
      <header className={styles.header}>
        <Link href="/" prefetch={false} className={styles.brand} aria-label={t('brandName')}>
          <BrandLogo />
        </Link>
        <span className={styles.mode}>
          {session.data?.testUsersEnabled
            ? t('testModeBrandVersion')
            : session.data?.emailOtpEnabled
              ? t('secureEmailSignIn')
              : t('signInUnavailable')}
        </span>
        <Link href="/features" prefetch={false} className={styles.explore}>
          {t('publicLandingExplore')}
        </Link>
      </header>
      <main id="workspace-content" tabIndex={-1} className={styles.main}>
        <aside className={styles.panel}>
          <p className={styles.pill}>
            <span className={styles.pillDot} aria-hidden="true" />
            {t('publicLandingPill')}
          </p>
          <p className={styles.panelTitle}>
            {t('publicLandingTitleLead')}
            {t('publicLandingTitleFocus')}.
          </p>
          <p className={styles.panelBody}>{t('publicLandingSub')}</p>
          <div className={styles.panelPhoto}>
            <Image
              src="/brand/landing-team.jpg"
              alt=""
              aria-hidden="true"
              fill
              sizes="(max-width: 1024px) 100vw, 560px"
              draggable={false}
            />
          </div>
          <p className={styles.panelNote}>{t('signInClosedNote')}</p>
        </aside>
        <div className={styles.formColumn}>
          {session.isPending ? (
            <LoadingState message={t('loadingWorkspace')} />
          ) : session.isError ? (
            <div className="state">
              <h1>{t('workspaceUnavailable')}</h1>
              <NoticeState tone="alert" message={t('localServiceError')} />
              <button onClick={() => session.refetch()}>
                <RefreshCw size={16} />
                {t('retry')}
              </button>
            </div>
          ) : authenticated ? null : (
            <AccountForm
              testUsersEnabled={session.data?.testUsersEnabled === true}
              emailOtpEnabled={session.data?.emailOtpEnabled === true}
              accounts={session.data?.testAccounts}
              registrationEnabled={session.data?.registrationEnabled === true}
              legalDocuments={session.data?.legalDocuments}
              expired={expired}
              notice={notice}
              onAuthenticated={async () => {
                clearAuthQueryCache(cache);
                // Authentication changes the identity discovered by this shared
                // query. Refresh it explicitly after the authenticated shell
                // clears private cache entries at the session boundary.
                await session.refetch();
                router.replace('/dashboard');
              }}
            />
          )}
        </div>
      </main>
    </div>
  );
}

// `useSearchParams()` requires a Suspense boundary in the App Router.
export default function SignInPage() {
  return (
    <Suspense fallback={null}>
      <SignIn />
    </Suspense>
  );
}

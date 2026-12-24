'use client';

/**
 * Candidate verification (16.05), claims-only attestation in Settings.
 * The candidate confirms the profile details are their own and accurate,
 * with an optional bounded statement; an administrator reviews that claim.
 * The copy states plainly that identity is not verified, no identity
 * documents are asked for and no badge is shown. Withdrawal clears the
 * attestation server-side; re-submission is offered after rejection or
 * withdrawal, never while pending, reviewed or suspended.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import { apiParsed } from '@/lib/api';
import { parseCandidateClaim, type CandidateClaimStatus } from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import styles from './insights-admin.module.css';
import { ErrorState, LoadingState, NoticeState } from './ui-states';

type LocaleKey = Parameters<typeof localizedText>[1];

const statusKeys: Record<CandidateClaimStatus, LocaleKey> = {
  none: 'candidateVerificationStatusNone',
  pending: 'candidateVerificationStatusPending',
  verified_claim: 'candidateVerificationStatusVerifiedClaim',
  rejected: 'candidateVerificationStatusRejected',
  suspended: 'candidateVerificationStatusSuspended',
  withdrawn: 'candidateVerificationStatusWithdrawn',
};

export default function CandidateVerification() {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [confirmOwn, setConfirmOwn] = useState(false);
  const [confirmAccurate, setConfirmAccurate] = useState(false);
  const [statement, setStatement] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const claim = useQuery({
    queryKey: ownerKey(owner, 'candidate-verification'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/account/verification', parseCandidateClaim, { signal }),
    retry: 1,
  });
  const status = claim.data?.verification.status;
  const canSubmit = status === 'none' || status === 'rejected' || status === 'withdrawn';
  const canWithdraw = status === 'pending' || status === 'verified_claim';

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'candidate-verification') });
  };
  const submit = useMutation({
    mutationFn: () =>
      apiParsed('/account/verification', parseCandidateClaim, {
        method: 'POST',
        body: JSON.stringify({
          confirmsOwnProfile: true,
          confirmsAccurate: true,
          statement: statement.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setNotice(t('candidateVerificationSaved'));
      setConfirmOwn(false);
      setConfirmAccurate(false);
      setStatement('');
      await refresh();
    },
    onError: () => setNotice(t('candidateVerificationError')),
  });
  const withdraw = useMutation({
    mutationFn: () =>
      apiParsed('/account/verification/withdraw', parseCandidateClaim, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: async () => {
      setNotice(t('candidateVerificationSaved'));
      await refresh();
    },
    onError: () => setNotice(t('candidateVerificationError')),
  });

  return (
    <section className={styles.card} aria-labelledby="candidate-verification-title" lang={locale}>
      <h2 id="candidate-verification-title">
        <ClipboardCheck size={20} aria-hidden="true" /> {t('candidateVerificationTitle')}
      </h2>
      <p className={styles.muted}>{t('candidateVerificationNote')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      {claim.isPending && (
        <LoadingState variant="inline" message={t('candidateVerificationTitle')} />
      )}
      {claim.error && (
        <ErrorState
          variant="inline"
          what={t('candidateVerificationError')}
          detail={t('candidateVerificationError')}
          action={
            <button type="button" onClick={() => void claim.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {status && (
        <p>
          <span className={styles.badge}>{t(statusKeys[status])}</span>
        </p>
      )}
      {canSubmit && (
        <>
          <div className={styles.field}>
            <label htmlFor="candidate-verification-own">
              <input
                id="candidate-verification-own"
                type="checkbox"
                checked={confirmOwn}
                onChange={(event) => setConfirmOwn(event.target.checked)}
              />{' '}
              {t('candidateVerificationConfirmOwn')}
            </label>
          </div>
          <div className={styles.field}>
            <label htmlFor="candidate-verification-accurate">
              <input
                id="candidate-verification-accurate"
                type="checkbox"
                checked={confirmAccurate}
                onChange={(event) => setConfirmAccurate(event.target.checked)}
              />{' '}
              {t('candidateVerificationConfirmAccurate')}
            </label>
          </div>
          <div className={styles.field}>
            <label htmlFor="candidate-verification-statement">
              {t('candidateVerificationStatement')}
            </label>
            <input
              id="candidate-verification-statement"
              value={statement}
              maxLength={500}
              onChange={(event) => setStatement(event.target.value)}
            />
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              disabled={submit.isPending || !confirmOwn || !confirmAccurate}
              onClick={() => submit.mutate()}
            >
              {t('candidateVerificationSubmit')}
            </button>
          </div>
        </>
      )}
      {canWithdraw && (
        <div className={styles.actions}>
          <button type="button" disabled={withdraw.isPending} onClick={() => withdraw.mutate()}>
            {t('candidateVerificationWithdraw')}
          </button>
        </div>
      )}
    </section>
  );
}

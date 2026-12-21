'use client';

/**
 * Consent registry (12.17) on the settings screen: every consent recorded
 * for the signed-in account, its stored state, and a withdraw control wired
 * to the existing endpoint the registry names for that consent. Absent
 * records read as not recorded; nothing is presented as granted by default.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { apiBlob, apiJson, apiParsed } from '@/lib/api';
import { parseConsentRegistry, type ConsentRegistryEntry } from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import styles from './insights-admin.module.css';
import { ErrorState, LoadingState, NoticeState } from './ui-states';

const labelKeys = {
  marketing: 'consentMarketing',
  recruiter_discoverability: 'consentRecruiter',
  scheduled_discovery: 'consentScheduled',
  notification_channels: 'consentNotifications',
  mailbox_integration: 'consentMailbox',
} as const;
const stateKeys = {
  granted: 'consentGranted',
  not_granted: 'consentNotGranted',
  not_recorded: 'consentNotRecorded',
  not_available: 'consentNotAvailable',
} as const;
const kindLabelKeys = {
  interview: 'notificationKindInterview',
  jobMatch: 'notificationKindJobMatch',
  application: 'notificationKindApplication',
  recruiter: 'notificationKindRecruiter',
} as const;

export default function ConsentRegistry() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const registry = useQuery({
    queryKey: ownerKey(owner, 'consent-registry'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/account/consents', parseConsentRegistry, { signal }),
    retry: 1,
  });
  const downloadReceipt = useMutation({
    mutationFn: async () => {
      const blob = await apiBlob('/account/consents/receipt');
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = 'careerscope-consent-receipt.json';
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: () => setNotice(t('consentError')),
  });
  const revoke = useMutation({
    mutationFn: async (entry: ConsentRegistryEntry) => {
      if (!entry.revoke?.available || !entry.revoke.path.startsWith('/api/'))
        throw new Error('unavailable');
      await apiJson(entry.revoke.path.slice('/api'.length), {
        method: entry.revoke.method,
        body: JSON.stringify(entry.revoke.body),
      });
    },
    onSuccess: async () => {
      setNotice(t('consentUpdated'));
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'consent-registry') });
      await queryClient.invalidateQueries({ queryKey: ['marketingConsent'] });
      await queryClient.invalidateQueries({ queryKey: ['notificationPreferences'] });
    },
    onError: () => setNotice(t('consentError')),
  });
  const channelSummary = (entry: ConsentRegistryEntry): string | null => {
    if (!entry.channels) return null;
    return (Object.keys(kindLabelKeys) as Array<keyof typeof kindLabelKeys>)
      .map((kind) => {
        const switches = entry.channels![kind];
        const on = [
          switches.inApp ? t('notificationChannelInApp') : null,
          switches.email ? t('notificationChannelEmail') : null,
        ].filter(Boolean);
        return `${t(kindLabelKeys[kind])}: ${on.length ? on.join(', ') : t('consentNotGranted')}`;
      })
      .join(' · ');
  };
  return (
    <section className={styles.card} aria-labelledby="consent-title" lang={locale}>
      <h2 id="consent-title">
        <ShieldCheck size={18} aria-hidden="true" /> {t('consentTitle')}
      </h2>
      <p className={styles.muted}>{t('consentIntro')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      {registry.isLoading && <LoadingState variant="inline" message={t('consentLoading')} />}
      {registry.isError && (
        <ErrorState
          title={t('consentTitle')}
          message={t('consentError')}
          onRetry={() => void registry.refetch()}
          retryLabel={t('retry')}
        />
      )}
      {registry.data && (
        <ul className={styles.list}>
          {registry.data.consents.map((entry) => (
            <li key={entry.id} className={styles.row}>
              <span>
                <strong>{t(labelKeys[entry.id])}</strong>
                {entry.version ? ` (${entry.version})` : ''}
                {channelSummary(entry) ? (
                  <>
                    <br />
                    <span className={styles.muted}>{channelSummary(entry)}</span>
                  </>
                ) : null}
                {entry.state === 'granted' && entry.revoke && !entry.revoke.available ? (
                  <>
                    <br />
                    <span className={styles.muted}>{t('consentRevokeUnavailable')}</span>
                  </>
                ) : null}
              </span>
              <span className={styles.badge}>{t(stateKeys[entry.state])}</span>
              {entry.state === 'granted' && entry.revoke?.available && (
                <button
                  type="button"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(entry)}
                >
                  {t('consentRevoke')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className={styles.muted}>{t('consentDeletionNote')}</p>
      <button
        type="button"
        disabled={downloadReceipt.isPending}
        onClick={() => downloadReceipt.mutate()}
      >
        {t('consentReceipt')}
      </button>
    </section>
  );
}

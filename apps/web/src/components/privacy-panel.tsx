'use client';

/**
 * Candidate privacy self-service (16.09/16.10): open access / rectification /
 * erasure requests, withdraw an open one, download the instant self-service
 * export, and see moderation reports the candidate filed.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiBlob, apiJson, apiParsed } from '@/lib/api';
import { parseModerationCases, parsePrivacyRequests } from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import styles from './insights-admin.module.css';
import { NoticeState } from './ui-states';

export default function PrivacyPanel() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [type, setType] = useState('access');
  const [details, setDetails] = useState('');
  const [complaint, setComplaint] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const requests = useQuery({
    queryKey: ownerKey(owner, 'privacy-requests'),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed('/account/privacy-requests', parsePrivacyRequests, { signal }),
    retry: 1,
  });
  const reports = useQuery({
    queryKey: ownerKey(owner, 'own-reports'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/moderation/reports', parseModerationCases, { signal }),
    retry: 1,
  });
  const act = useMutation({
    mutationFn: async (input: { path: string; body?: unknown }) =>
      apiJson(input.path, { method: 'POST', body: JSON.stringify(input.body ?? {}) }),
    onSuccess: async () => {
      setNotice(t('privacySent'));
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'privacy-requests') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'own-reports') });
    },
    onError: () => setNotice(t('privacyError')),
  });
  const download = useMutation({
    mutationFn: async (receiptId?: string) => {
      const blob = await apiBlob(
        receiptId ? `/account/privacy-requests/${receiptId}/receipt` : '/account/privacy-export',
      );
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = receiptId ? 'careerscope-privacy-receipt.json' : 'careerscope-export.json';
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: () => setNotice(t('privacyError')),
  });
  return (
    <section className={styles.card} aria-labelledby="privacy-title" lang={locale}>
      <h2 id="privacy-title">{t('privacyTitle')}</h2>
      <p className={styles.muted}>{t('privacyIntro')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      <div className={styles.field}>
        <label htmlFor="privacy-type">{t('privacyTitle')}</label>
        <select id="privacy-type" value={type} onChange={(event) => setType(event.target.value)}>
          <option value="access">{t('privacyAccess')}</option>
          <option value="rectification">{t('privacyRectification')}</option>
          <option value="erasure">{t('privacyErasure')}</option>
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor="privacy-details">{t('privacyDetails')}</label>
        <input
          id="privacy-details"
          value={details}
          maxLength={2000}
          onChange={(event) => setDetails(event.target.value)}
        />
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primary}
          disabled={act.isPending}
          onClick={() =>
            act.mutate({
              path: '/account/privacy-requests',
              body: { type, details: details.trim() || undefined },
            })
          }
        >
          {t('privacySubmit')}
        </button>
        <button
          type="button"
          disabled={download.isPending}
          onClick={() => download.mutate(undefined)}
        >
          {t('privacyExport')}
        </button>
      </div>
      {(requests.data?.items ?? []).length === 0 ? (
        <p className={styles.muted}>{t('privacyEmpty')}</p>
      ) : (
        <ul className={styles.list}>
          {(requests.data?.items ?? []).map((item) => (
            <li key={item.id} className={styles.row}>
              <span>
                <strong>{item.type}</strong> · {item.status}
              </span>
              <button
                type="button"
                disabled={download.isPending}
                onClick={() => download.mutate(item.id)}
              >
                {t('privacyReceipt')}
              </button>
              {(item.status === 'received' || item.status === 'in_progress') && (
                <button
                  type="button"
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({ path: `/account/privacy-requests/${item.id}/withdraw` })
                  }
                >
                  {t('privacyWithdraw')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <h3>{t('complaintTitle')}</h3>
      <p className={styles.muted}>{t('complaintIntro')}</p>
      <div className={styles.field}>
        <label htmlFor="complaint-details">{t('complaintDetails')}</label>
        <input
          id="complaint-details"
          value={complaint}
          maxLength={2000}
          onChange={(event) => setComplaint(event.target.value)}
        />
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={act.isPending || !complaint.trim()}
          onClick={() =>
            act.mutate({
              path: '/moderation/reports',
              body: {
                subjectType: 'service',
                subjectId: 'careerscope-service',
                reason: 'complaint',
                details: complaint.trim(),
              },
            })
          }
        >
          {t('complaintSubmit')}
        </button>
      </div>
      <h3>{t('privacyReports')}</h3>
      {(reports.data?.items ?? []).length === 0 ? (
        <p className={styles.muted}>{t('privacyEmpty')}</p>
      ) : (
        <ul className={styles.list}>
          {(reports.data?.items ?? []).map((item) => (
            <li key={item.id} className={styles.row}>
              <span>
                {item.subjectType}: {item.subjectId}
              </span>
              <span className={styles.badge}>{item.status}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

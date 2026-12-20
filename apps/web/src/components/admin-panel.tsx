'use client';

/**
 * Administration (16.03): moderation queue, privacy (DSAR) queue with
 * execution, audit log and super-admin role assignment. Sections render only
 * for permissions the API confirms for this account; every decision is
 * audited server-side in the same transaction.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiJson, apiParsed } from '@/lib/api';
import {
  parseAdminAnalytics,
  parseAdminMe,
  parseAdminProviders,
  parseAdminUsers,
  parseAuditEntries,
  parseModerationCases,
  parseModerationQuality,
  parsePrivacyRequests,
  parseReleaseStatus,
  parseSystemHealth,
} from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { ErrorState, LoadingState } from './ui-states';
import styles from './insights-admin.module.css';

const post = (path: string, body: unknown) =>
  apiJson(path, { method: 'POST', body: JSON.stringify(body) });

export default function AdminPanel() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [confirmErasure, setConfirmErasure] = useState(false);
  const [roleUserId, setRoleUserId] = useState('');
  const [role, setRole] = useState('moderator');
  const [patchName, setPatchName] = useState('');
  const [patchPhone, setPatchPhone] = useState('');
  const [patchLocation, setPatchLocation] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');

  const me = useQuery({
    queryKey: ownerKey(owner, 'admin-me'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/admin/me', parseAdminMe, { signal }),
    retry: 1,
  });
  const permissions = new Set(me.data?.permissions ?? []);
  const moderation = useQuery({
    queryKey: ownerKey(owner, 'admin-moderation'),
    enabled: !!owner && permissions.has('moderation:read'),
    queryFn: ({ signal }) => apiParsed('/admin/moderation', parseModerationCases, { signal }),
    retry: 1,
  });
  const quality = useQuery({
    queryKey: ownerKey(owner, 'admin-moderation-quality'),
    enabled: !!owner && permissions.has('moderation:read'),
    queryFn: ({ signal }) =>
      apiParsed('/admin/moderation/quality', parseModerationQuality, { signal }),
    retry: 1,
  });
  const privacy = useQuery({
    queryKey: ownerKey(owner, 'admin-privacy'),
    enabled: !!owner && permissions.has('privacy:read'),
    queryFn: ({ signal }) => apiParsed('/admin/privacy-requests', parsePrivacyRequests, { signal }),
    retry: 1,
  });
  const audit = useQuery({
    queryKey: ownerKey(owner, 'admin-audit'),
    enabled: !!owner && permissions.has('audit:read'),
    queryFn: ({ signal }) => apiParsed('/admin/audit', parseAuditEntries, { signal }),
    retry: 1,
  });
  const users = useQuery({
    queryKey: ownerKey(owner, 'admin-users', userSearch),
    enabled: !!owner && permissions.has('users:read'),
    queryFn: ({ signal }) =>
      apiParsed(
        `/admin/users${userSearch.trim() ? `?q=${encodeURIComponent(userSearch.trim())}` : ''}`,
        parseAdminUsers,
        { signal },
      ),
    retry: 1,
  });
  const analytics = useQuery({
    queryKey: ownerKey(owner, 'admin-analytics'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/analytics', parseAdminAnalytics, { signal }),
    retry: 1,
  });
  const releaseStatus = useQuery({
    queryKey: ownerKey(owner, 'admin-release-status'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/release-status', parseReleaseStatus, { signal }),
    retry: 1,
  });
  const systemHealth = useQuery({
    queryKey: ownerKey(owner, 'admin-system-health'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/system-health', parseSystemHealth, { signal }),
    retry: 1,
  });
  const providers = useQuery({
    queryKey: ownerKey(owner, 'admin-providers'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/providers', parseAdminProviders, { signal }),
    retry: 1,
  });
  const decide = useMutation({
    mutationFn: (input: { path: string; body: unknown }) => post(input.path, input.body),
    onSuccess: async () => {
      setNotice(t('adminSaved'));
      setConfirmErasure(false);
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-moderation') });
      await queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'admin-moderation-quality'),
      });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-privacy') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-audit') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-users') });
    },
    onError: () => setNotice(t('adminLoadError')),
  });
  const roleLabel = (value: string) =>
    value === 'super_admin'
      ? t('adminRoleSuper')
      : value === 'admin'
        ? t('adminRoleAdmin')
        : value === 'moderator'
          ? t('adminRoleModerator')
          : t('adminRoleCandidate');
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-IN' : locale, { dateStyle: 'medium' }).format(
      new Date(value),
    );

  return (
    <div className={styles.page} lang={locale}>
      <header>
        <h1>{t('adminTitle')}</h1>
        <p className={styles.intro}>{t('adminIntro')}</p>
      </header>
      {me.isPending && <LoadingState variant="inline" message={t('adminTitle')} />}
      {me.error && (
        <ErrorState
          variant="inline"
          what={t('adminLoadError')}
          detail={t('adminLoadError')}
          action={
            <button type="button" onClick={() => void me.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {me.data && (
        <p>
          {t('adminRole')}: <span className={styles.badge}>{roleLabel(me.data.role)}</span>
        </p>
      )}
      {me.data && me.data.role === 'candidate' && (
        <section className={styles.card}>
          <p className={styles.muted}>{t('adminNoAccess')}</p>
        </section>
      )}
      {notice && (
        <p role="status" className={styles.card}>
          {notice}
        </p>
      )}
      {permissions.has('moderation:read') && quality.data && (
        <section className={styles.card} aria-labelledby="admin-quality">
          <h2 id="admin-quality">{t('adminQuality')}</h2>
          <p className={styles.muted}>{t('adminQualityNote')}</p>
          <ul className={styles.list}>
            <li>
              {t('adminQualityDismissal')}:{' '}
              {quality.data.dismissalRate === null
                ? t('adminQualityUnknown')
                : `${Math.round(quality.data.dismissalRate * 100)}% (${quality.data.decided})`}
            </li>
            <li>
              {t('adminQualityOverturn')}:{' '}
              {quality.data.overturnRate === null
                ? t('adminQualityUnknown')
                : `${Math.round(quality.data.overturnRate * 100)}% (${quality.data.appealed})`}
            </li>
          </ul>
          {quality.data.needsAttention && <p role="alert">{t('adminQualityAttention')}</p>}
        </section>
      )}
      {permissions.has('moderation:read') && (
        <section className={styles.card} aria-labelledby="admin-moderation">
          <h2 id="admin-moderation">{t('adminModeration')}</h2>
          {moderation.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(moderation.data?.items ?? []).map((item) => (
              <li key={item.id}>
                <div className={styles.row}>
                  <strong>
                    {item.subjectType}: {item.subjectId}
                  </strong>
                  <span className={styles.badge}>{item.status}</span>
                </div>
                <p className={styles.muted}>
                  {item.reason}
                  {item.details ? ` — ${item.details}` : ''}
                </p>
                <div className={styles.actions}>
                  {item.status === 'open' && (
                    <button
                      type="button"
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/moderation/${item.id}/decision`,
                          body: { action: 'start_review' },
                        })
                      }
                    >
                      {t('adminStartReview')}
                    </button>
                  )}
                  {item.status === 'in_review' && (
                    <>
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/moderation/${item.id}/decision`,
                            body: { action: 'action', note: note || undefined },
                          })
                        }
                      >
                        {t('adminAction')}
                      </button>
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/moderation/${item.id}/decision`,
                            body: { action: 'dismiss', note: note || undefined },
                          })
                        }
                      >
                        {t('adminDismiss')}
                      </button>
                    </>
                  )}
                  {item.status === 'appealed' && (
                    <button
                      type="button"
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/moderation/${item.id}/decision`,
                          body: { action: 'reopen' },
                        })
                      }
                    >
                      {t('adminReopen')}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('privacy:read') && (
        <section className={styles.card} aria-labelledby="admin-privacy">
          <h2 id="admin-privacy">{t('adminPrivacy')}</h2>
          <div className={styles.field}>
            <label htmlFor="admin-note">{t('adminNote')}</label>
            <input id="admin-note" value={note} onChange={(event) => setNote(event.target.value)} />
          </div>
          <div className={styles.field}>
            <label htmlFor="admin-patch-name">{t('builderName')}</label>
            <input
              id="admin-patch-name"
              value={patchName}
              onChange={(e) => setPatchName(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="admin-patch-phone">{t('builderPhone')}</label>
            <input
              id="admin-patch-phone"
              value={patchPhone}
              onChange={(e) => setPatchPhone(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="admin-patch-location">{t('builderLocation')}</label>
            <input
              id="admin-patch-location"
              value={patchLocation}
              onChange={(e) => setPatchLocation(e.target.value)}
            />
          </div>
          <label className={styles.row}>
            <span>{t('adminConfirmErasure')}</span>
            <input
              type="checkbox"
              checked={confirmErasure}
              onChange={(event) => setConfirmErasure(event.target.checked)}
            />
          </label>
          {privacy.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(privacy.data?.items ?? []).map((item) => (
              <li key={item.id}>
                <div className={styles.row}>
                  <strong>{item.type}</strong>
                  <span className={styles.badge}>{item.status}</span>
                  {item.overdue && <span className={styles.badge}>{t('adminOverdue')}</span>}
                </div>
                <p className={styles.muted}>
                  {localizedValue(locale, 'adminDue', date(item.dueAt))}
                  {item.details ? ` — ${item.details}` : ''}
                </p>
                <div className={styles.actions}>
                  {item.status === 'received' && (
                    <button
                      type="button"
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/privacy-requests/${item.id}/decision`,
                          body: { action: 'start' },
                        })
                      }
                    >
                      {t('adminStart')}
                    </button>
                  )}
                  {item.status === 'in_progress' && (
                    <>
                      <button
                        type="button"
                        disabled={decide.isPending || (item.type === 'erasure' && !confirmErasure)}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/privacy-requests/${item.id}/decision`,
                            body: {
                              action: 'complete',
                              note: note || undefined,
                              confirmErasure: item.type === 'erasure' ? confirmErasure : undefined,
                              profilePatch:
                                item.type === 'rectification'
                                  ? {
                                      ...(patchName.trim() ? { fullName: patchName.trim() } : {}),
                                      ...(patchPhone.trim() ? { phone: patchPhone.trim() } : {}),
                                      ...(patchLocation.trim()
                                        ? { location: patchLocation.trim() }
                                        : {}),
                                    }
                                  : undefined,
                            },
                          })
                        }
                      >
                        {t('adminComplete')}
                      </button>
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/privacy-requests/${item.id}/decision`,
                            body: { action: 'reject', note: note || undefined },
                          })
                        }
                      >
                        {t('adminReject')}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('roles:assign') && (
        <section className={styles.card} aria-labelledby="admin-role">
          <h2 id="admin-role">{t('adminAssignRole')}</h2>
          <div className={styles.field}>
            <label htmlFor="admin-user-id">{t('adminUserId')}</label>
            <input
              id="admin-user-id"
              value={roleUserId}
              onChange={(event) => setRoleUserId(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="admin-role-select">{t('adminRole')}</label>
            <select
              id="admin-role-select"
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              <option value="candidate">{t('adminRoleCandidate')}</option>
              <option value="moderator">{t('adminRoleModerator')}</option>
              <option value="admin">{t('adminRoleAdmin')}</option>
              <option value="super_admin">{t('adminRoleSuper')}</option>
            </select>
          </div>
          <button
            type="button"
            className={styles.primary}
            disabled={decide.isPending || roleUserId.trim().length === 0}
            onClick={() =>
              decide.mutate({ path: `/admin/users/${roleUserId.trim()}/role`, body: { role } })
            }
          >
            {t('adminAssignRole')}
          </button>
        </section>
      )}

      {permissions.has('users:read') && (
        <section className={styles.card} aria-labelledby="admin-users">
          <h2 id="admin-users">{t('adminUsers')}</h2>
          <div className={styles.field}>
            <label htmlFor="admin-user-search">{t('adminUserSearch')}</label>
            <input
              id="admin-user-search"
              value={userSearch}
              maxLength={160}
              onChange={(event) => setUserSearch(event.target.value)}
            />
          </div>
          {users.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(users.data?.items ?? []).map((item) => (
              <li key={item.id} className={styles.row}>
                <span>
                  <strong>{item.email ?? item.id}</strong> · {roleLabel(item.role)}
                  {item.suspended ? ` · ${t('adminSuspended')}` : ''}
                </span>
                <span className={styles.muted}>{date(item.createdAt)}</span>
                {permissions.has('users:manage') && (
                  <>
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/users/${item.id}/suspend`,
                          body: { suspended: !item.suspended },
                        })
                      }
                    >
                      {item.suspended ? t('adminUnsuspend') : t('adminSuspend')}
                    </button>
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/users/${item.id}/reset-credentials`,
                          body: { confirm: true },
                        })
                      }
                    >
                      {t('adminResetCredentials')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && analytics.data && (
        <section className={styles.card} aria-labelledby="admin-analytics">
          <h2 id="admin-analytics">{t('adminAnalytics')}</h2>
          <p className={styles.muted}>{t('adminAnalyticsNote')}</p>
          <ul className={styles.list}>
            {[
              ...Object.entries(analytics.data.usersByRole).map(
                ([key, count]) => [`users: ${key}`, count] as const,
              ),
              ...Object.entries(analytics.data.leadsByStatus).map(
                ([key, count]) => [`leads: ${key}`, count] as const,
              ),
              ...Object.entries(analytics.data.moderationByStatus).map(
                ([key, count]) => [`moderation: ${key}`, count] as const,
              ),
              ...Object.entries(analytics.data.privacyByStatus).map(
                ([key, count]) => [`privacy: ${key}`, count] as const,
              ),
            ].map(([key, count]) => (
              <li key={key} className={styles.row}>
                <span>{key}</span>
                <strong>{count}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && releaseStatus.data && (
        <section className={styles.card} aria-labelledby="admin-release-status">
          <h2 id="admin-release-status">{t('adminReleaseTitle')}</h2>
          <p className={styles.muted}>{t('adminReleaseNote')}</p>
          <ul className={styles.list}>
            <li className={styles.row}>
              <span>{t('adminReleaseVersion')}</span>
              <strong>{releaseStatus.data.version}</strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseRegistration')}</span>
              <strong>
                {releaseStatus.data.registration.enabled
                  ? t('adminReleaseOpen')
                  : t('adminReleaseClosed')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseRecruiter')}</span>
              <strong>
                {releaseStatus.data.features.recruiterPortalEnabled
                  ? t('adminReleaseOn')
                  : t('adminReleaseOff')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseReferrals')}</span>
              <strong>
                {releaseStatus.data.features.referralsEnabled
                  ? t('adminReleaseOn')
                  : t('adminReleaseOff')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseProviders')}</span>
              <strong>
                {releaseStatus.data.providers.activation} (
                {releaseStatus.data.providers.permittedLaunchSources}/
                {releaseStatus.data.providers.launchSourceCandidates},{' '}
                {releaseStatus.data.providers.gate})
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseLegal')}</span>
              <strong>
                {releaseStatus.data.legal.state} ({releaseStatus.data.legal.gate})
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseRollback')}</span>
              <strong>
                {releaseStatus.data.rollback.procedureDoc} · {t('adminReleaseUnknown')}
              </strong>
            </li>
          </ul>
          <ul>
            {releaseStatus.data.unknowns.map((item) => (
              <li key={item}>
                {t('adminReleaseUnknown')}: {item}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && systemHealth.data && (
        <section className={styles.card} aria-labelledby="admin-system-health">
          <h2 id="admin-system-health">{t('adminHealthTitle')}</h2>
          <p className={styles.muted}>{t('adminHealthNote')}</p>
          <ul className={styles.list}>
            <li className={styles.row}>
              <span>{t('adminHealthState')}</span>
              <strong>{systemHealth.data.state}</strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminHealthOutbox')}</span>
              <strong>
                {systemHealth.data.queue.outboxUnpublished ?? t('adminReleaseUnknown')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminHealthOldestOutbox')}</span>
              <strong>
                {systemHealth.data.queue.oldestUnpublishedOutboxAgeSeconds ??
                  t('adminReleaseUnknown')}
              </strong>
            </li>
            {[
              [t('adminHealthExecutions'), systemHealth.data.queue.executionsByStatus],
              [t('adminHealthSearchRuns'), systemHealth.data.queue.searchRunsByStatus],
              [t('adminHealthDeliveries'), systemHealth.data.notifications.deliveriesByStatus],
              [t('adminHealthChannels'), systemHealth.data.notifications.deliveriesByChannel],
            ].flatMap(([label, grouped]) =>
              grouped === null
                ? [
                    <li key={label as string} className={styles.row}>
                      <span>{label as string}</span>
                      <strong>{t('adminReleaseUnknown')}</strong>
                    </li>,
                  ]
                : Object.entries(grouped as Record<string, number>).map(([key, count]) => (
                    <li key={`${label as string}:${key}`} className={styles.row}>
                      <span>
                        {label as string}: {key}
                      </span>
                      <strong>{count}</strong>
                    </li>
                  )),
            )}
            <li className={styles.row}>
              <span>{t('adminHealthDeadLetters')}</span>
              <strong>
                {systemHealth.data.notifications.deadLetters ?? t('adminReleaseUnknown')}
              </strong>
            </li>
          </ul>
          <h3>{t('adminFlagsTitle')}</h3>
          <p className={styles.muted}>{t('adminFlagsNote')}</p>
          <ul className={styles.list}>
            {systemHealth.data.featureFlags.map((flag) => (
              <li key={flag.key} className={styles.row}>
                <span>
                  {flag.key} · {flag.source}
                </span>
                <strong>
                  {flag.enabled === null
                    ? t('adminReleaseUnknown')
                    : flag.enabled
                      ? t('adminReleaseOn')
                      : t('adminReleaseOff')}
                </strong>
              </li>
            ))}
          </ul>
          <ul>
            {systemHealth.data.unknowns.map((item) => (
              <li key={item}>
                {t('adminReleaseUnknown')}: {item}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && providers.data && (
        <section className={styles.card} aria-labelledby="admin-providers">
          <h2 id="admin-providers">{t('adminProvidersTitle')}</h2>
          <p className={styles.muted}>{t('adminProvidersNote')}</p>
          <p className={styles.muted}>
            {providers.data.summary.enabled}/{providers.data.summary.total} · {providers.data.gate}
          </p>
          <ul className={styles.list}>
            {providers.data.providers.map((provider) => (
              <li key={provider.source} className={styles.row}>
                <span>
                  <strong>{provider.label}</strong> · {provider.source} · {provider.kind}
                  {' · '}
                  {provider.permittedUse === 'permitted'
                    ? t('adminProviderPermitted')
                    : provider.permittedUse === 'not-permitted'
                      ? t('adminProviderNotPermitted')
                      : t('adminProviderNotLaunch')}
                  {' · '}
                  {provider.enabled
                    ? t('adminProviderEnabled')
                    : provider.activationState === 'blocked-permitted-use'
                      ? t('adminProviderBlocked')
                      : t('adminReleaseOff')}
                  {!provider.implemented ? ` · ${t('adminProviderNotImplemented')}` : ''}
                  {' · '}
                  {t('adminProviderCredential')}:{' '}
                  {!provider.credential.required
                    ? t('adminProviderCredentialNotRequired')
                    : provider.credential.configured === null
                      ? t('adminReleaseUnknown')
                      : provider.credential.configured
                        ? t('adminProviderCredentialConfigured')
                        : t('adminProviderCredentialMissing')}
                  {' · '}
                  {t('adminProviderHealthUnknown')}
                </span>
                <span className={styles.badge}>
                  {provider.enabled ? t('adminReleaseOn') : t('adminReleaseOff')}
                </span>
              </li>
            ))}
          </ul>
          <ul>
            {providers.data.unknowns.map((item) => (
              <li key={item}>
                {t('adminReleaseUnknown')}: {item}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('audit:read') && (
        <section className={styles.card} aria-labelledby="admin-audit">
          <h2 id="admin-audit">{t('adminAudit')}</h2>
          {audit.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(audit.data?.items ?? []).map((item) => (
              <li key={item.id} className={styles.row}>
                <span>
                  <strong>{item.action}</strong> · {item.targetType} · {roleLabel(item.actorRole)}
                </span>
                <span className={styles.muted}>{date(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

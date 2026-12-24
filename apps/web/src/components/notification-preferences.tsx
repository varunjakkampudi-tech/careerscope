'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiParsed } from '@/lib/api';
import { parseNotificationPreferences, type NotificationPreferences } from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { NO_OWNER, useSession } from '@/lib/session';
import { ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './notification-preferences.module.css';

type KindKey = keyof NotificationPreferences['kinds'];
type PreferencePatch = Record<string, unknown>;

const kindLabelKeys = {
  interview: 'notificationKindInterview',
  jobMatch: 'notificationKindJobMatch',
  application: 'notificationKindApplication',
  recruiter: 'notificationKindRecruiter',
} as const;

/** IANA zones offered for quiet hours/digests; the saved zone is always included. */
function timeZoneOptions(current: string): string[] {
  const supported =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return supported.includes(current) ? supported : [current, ...supported];
}

export default function NotificationPreferences() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const session = useSession();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [refreshedAfterSave, setRefreshedAfterSave] = useState(false);
  const [preferenceUnconfirmed, setPreferenceUnconfirmed] = useState(false);
  const owner = session.data?.owner ?? NO_OWNER;
  const preferences = useQuery({
    queryKey: ['notificationPreferences', owner],
    queryFn: () => apiParsed('/notifications/preferences', parseNotificationPreferences),
    enabled: session.data?.authenticated === true && !!session.data.owner,
  });

  async function changePreference(patch: PreferencePatch) {
    if (saving || preferenceUnconfirmed) return;
    setSaving(true);
    setSaved(false);
    setRefreshedAfterSave(false);
    try {
      const updated = await apiParsed('/notifications/preferences', parseNotificationPreferences, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      queryClient.setQueryData(['notificationPreferences', owner], updated);
      setSaved(true);
    } catch {
      // A failed response does not prove the write failed: the server may have
      // committed before a proxy/network error. Hide the cached controls until
      // a fresh read succeeds, so they cannot imply an unconfirmed setting.
      setPreferenceUnconfirmed(true);
      const refreshed = await preferences.refetch();
      if (refreshed.isSuccess && refreshed.data) {
        setPreferenceUnconfirmed(false);
        setRefreshedAfterSave(true);
      }
    } finally {
      setSaving(false);
    }
  }

  async function retryPreferenceRead() {
    const refreshed = await preferences.refetch();
    if (refreshed.isSuccess && refreshed.data) {
      setPreferenceUnconfirmed(false);
    } else setPreferenceUnconfirmed(true);
  }

  const data = preferences.data;
  const kindFieldset = (kind: KindKey) => {
    if (!data) return null;
    const switches = data.kinds[kind];
    return (
      <fieldset key={kind} className={styles.kindGroup} disabled={saving}>
        <legend>{t(kindLabelKeys[kind])}</legend>
        {kind === 'interview' ? (
          <>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={switches.inApp}
                aria-describedby="interview-reminder-preference-note"
                onChange={(event) =>
                  void changePreference({
                    interviewRemindersInAppEnabled: event.currentTarget.checked,
                  })
                }
              />
              <span>{t('notificationReminderToggle')}</span>
            </label>
            <p className={styles.note} id="interview-reminder-preference-note">
              {t('notificationReminderNote')}
            </p>
          </>
        ) : (
          <label className={styles.checkItem}>
            <input
              type="checkbox"
              checked={switches.inApp}
              onChange={(event) =>
                void changePreference({
                  kinds: { [kind]: { inApp: event.currentTarget.checked } },
                })
              }
            />
            <span>{`${t(kindLabelKeys[kind])} — ${t('notificationChannelInApp')}`}</span>
          </label>
        )}
        <label className={styles.checkItem}>
          <input
            type="checkbox"
            checked={switches.email}
            disabled={!session.data?.emailVerifiedAt}
            onChange={(event) =>
              void changePreference({ kinds: { [kind]: { email: event.currentTarget.checked } } })
            }
          />
          <span>{`${t(kindLabelKeys[kind])} — ${t('notificationChannelEmail')}`}</span>
        </label>
      </fieldset>
    );
  };

  return (
    <section
      className={styles.panel}
      aria-labelledby="notification-preferences-heading"
      lang={locale}
    >
      <div className={styles.heading}>
        <h2 id="notification-preferences-heading">{t('notificationPreferencesHeading')}</h2>
        <p>{t('notificationPreferencesDescription')}</p>
      </div>
      {preferences.isLoading && (
        <div lang={locale}>
          <LoadingState variant="inline" message={t('notificationPreferencesLoading')} />
        </div>
      )}
      {(preferences.isError || preferenceUnconfirmed) && (
        <div lang={locale}>
          <ErrorState
            title={t('notificationPreferencesLoadError')}
            message={
              preferenceUnconfirmed
                ? t('notificationPreferencesUnconfirmed')
                : t('notificationPreferencesConnection')
            }
            onRetry={() => void retryPreferenceRead()}
            retryLabel={t('retry')}
          />
        </div>
      )}
      {data && !preferences.isError && !preferenceUnconfirmed && (
        <div className={styles.control}>
          {(['interview', 'jobMatch', 'application', 'recruiter'] as const).map(kindFieldset)}
          <p className={styles.note}>{t('notificationEmailNote')}</p>
          <p className={styles.note}>{t('notificationSecurityNote')}</p>
          <div className={styles.fieldRow}>
            <label className={styles.field}>
              <span>{t('notificationLocaleLabel')}</span>
              <select
                value={data.locale}
                disabled={saving}
                onChange={(event) => void changePreference({ locale: event.currentTarget.value })}
              >
                <option value="en">{t('english')}</option>
                <option value="te">{t('telugu')}</option>
                <option value="hi">{t('hindi')}</option>
              </select>
            </label>
            <label className={styles.field}>
              <span>{t('notificationTimeZoneLabel')}</span>
              <select
                value={data.timeZone}
                disabled={saving}
                onChange={(event) => void changePreference({ timeZone: event.currentTarget.value })}
              >
                {timeZoneOptions(data.timeZone).map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className={styles.kindGroup} disabled={saving}>
            <legend>{t('notificationQuietHoursToggle')}</legend>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={data.quietHours.enabled}
                onChange={(event) =>
                  void changePreference({
                    quietHours: { enabled: event.currentTarget.checked },
                  })
                }
              />
              <span>{t('notificationQuietHoursToggle')}</span>
            </label>
            <div className={styles.fieldRow}>
              <label className={styles.field}>
                <span>{t('notificationQuietHoursStart')}</span>
                <input
                  type="time"
                  value={data.quietHours.start}
                  disabled={!data.quietHours.enabled}
                  onChange={(event) =>
                    event.currentTarget.value &&
                    void changePreference({ quietHours: { start: event.currentTarget.value } })
                  }
                />
              </label>
              <label className={styles.field}>
                <span>{t('notificationQuietHoursEnd')}</span>
                <input
                  type="time"
                  value={data.quietHours.end}
                  disabled={!data.quietHours.enabled}
                  onChange={(event) =>
                    event.currentTarget.value &&
                    void changePreference({ quietHours: { end: event.currentTarget.value } })
                  }
                />
              </label>
            </div>
          </fieldset>
          <fieldset className={styles.kindGroup} disabled={saving}>
            <legend>{t('notificationDigestLabel')}</legend>
            <label className={styles.checkItem}>
              <input
                type="radio"
                name="notification-digest-mode"
                checked={data.digest.mode === 'immediate'}
                onChange={() => void changePreference({ digest: { mode: 'immediate' } })}
              />
              <span>{t('notificationDigestImmediate')}</span>
            </label>
            <label className={styles.checkItem}>
              <input
                type="radio"
                name="notification-digest-mode"
                checked={data.digest.mode === 'daily'}
                onChange={() => void changePreference({ digest: { mode: 'daily' } })}
              />
              <span>{t('notificationDigestDaily')}</span>
            </label>
            <label className={styles.field}>
              <span>{t('notificationDigestTime')}</span>
              <input
                type="time"
                value={data.digest.time}
                disabled={data.digest.mode !== 'daily'}
                onChange={(event) =>
                  event.currentTarget.value &&
                  void changePreference({ digest: { time: event.currentTarget.value } })
                }
              />
            </label>
          </fieldset>
          <label className={styles.field}>
            <span>{t('notificationThresholdLabel')}</span>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              defaultValue={data.jobMatchThresholdPercent}
              key={data.jobMatchThresholdPercent}
              disabled={saving}
              aria-describedby="notification-threshold-help"
              onBlur={(event) => {
                const value = Number(event.currentTarget.value);
                if (
                  Number.isInteger(value) &&
                  value >= 0 &&
                  value <= 100 &&
                  value !== data.jobMatchThresholdPercent
                )
                  void changePreference({ jobMatchThresholdPercent: value });
              }}
            />
          </label>
          <p className={styles.note} id="notification-threshold-help">
            {t('notificationThresholdHelp')}
          </p>
          {saving && <NoticeState tone="status" message={t('notificationPreferenceSaving')} />}
          {saved && <NoticeState tone="status" message={t('notificationPreferenceSaved')} />}
          {refreshedAfterSave && (
            <NoticeState tone="status" message={t('notificationPreferenceReloaded')} />
          )}
        </div>
      )}
    </section>
  );
}

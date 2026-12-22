'use client';

/**
 * Saved searches (12.03): the candidate's own named queries with a daily or
 * weekly alert schedule. Alerts arrive on the notification spine when new
 * matching jobs appear in the candidate's own results; nothing is searched
 * or applied for automatically.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PREVIEW_MODE, apiJson, apiParsed } from '@/lib/api';
import { parseSavedSearch, parseSavedSearches, type SavedSearch } from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { ErrorState, LoadingState, NoticeState } from './ui-states';
import cardStyles from './insights-admin.module.css';
import styles from './saved-searches-panel.module.css';

type Schedule = SavedSearch['schedule'];

export default function SavedSearchesPanel() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [schedule, setSchedule] = useState<Schedule>('daily');
  const [error, setError] = useState('');

  const list = useQuery({
    queryKey: ownerKey(owner, 'saved-searches'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/saved-searches', parseSavedSearches, { signal }),
    retry: 1,
  });
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'saved-searches') });

  const create = useMutation({
    mutationFn: () =>
      apiParsed('/saved-searches', parseSavedSearch, {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), query: query.trim(), schedule }),
      }),
    onSuccess: () => {
      setName('');
      setQuery('');
      setError('');
      refresh();
    },
    onError: () => setError(t('savedSearchError')),
  });
  const toggle = useMutation({
    mutationFn: (search: SavedSearch) =>
      apiJson(`/saved-searches/${search.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ alertEnabled: !search.alertEnabled }),
      }),
    onSuccess: refresh,
    onError: () => setError(t('savedSearchError')),
  });
  const remove = useMutation({
    mutationFn: (search: SavedSearch) =>
      apiJson(`/saved-searches/${search.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: () => setError(t('savedSearchError')),
  });

  const scheduleLabel = (value: Schedule) =>
    value === 'daily'
      ? t('savedSearchDaily')
      : value === 'weekly'
        ? t('savedSearchWeekly')
        : t('savedSearchOff');

  return (
    <section className={`${cardStyles.card} ${styles.card}`} aria-labelledby="saved-searches-title">
      <h2 id="saved-searches-title">{t('savedSearchesTitle')}</h2>
      <p className={cardStyles.muted}>{t('savedSearchesIntro')}</p>
      {list.isPending && <LoadingState variant="inline" message={t('savedSearchesTitle')} />}
      {list.error && (
        <ErrorState
          variant="inline"
          what={t('savedSearchError')}
          detail={t('savedSearchError')}
          action={
            <button type="button" onClick={() => void list.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {list.data && list.data.items.length === 0 && (
        <p className={cardStyles.muted}>{t('savedSearchEmpty')}</p>
      )}
      {list.data && list.data.items.length > 0 && (
        <ul className={cardStyles.list}>
          {list.data.items.map((search) => (
            <li key={search.id} className={cardStyles.row}>
              <span className={styles.itemText}>
                <strong>{search.name}</strong>
                <span className={cardStyles.muted}>
                  {search.query} · {scheduleLabel(search.schedule)} ·{' '}
                  {search.alertEnabled ? t('savedSearchAlertsOn') : t('savedSearchAlertsOff')}
                </span>
              </span>
              <span className={cardStyles.actions}>
                <button
                  type="button"
                  disabled={PREVIEW_MODE || toggle.isPending}
                  onClick={() => toggle.mutate(search)}
                >
                  {search.alertEnabled ? t('savedSearchAlertsOff') : t('savedSearchAlertsOn')}
                </button>
                <button
                  type="button"
                  disabled={PREVIEW_MODE || remove.isPending}
                  onClick={() => remove.mutate(search)}
                >
                  {t('savedSearchDelete')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!PREVIEW_MODE && name.trim() && query.trim()) create.mutate();
        }}
      >
        <label>
          {t('savedSearchName')}
          <input
            value={name}
            maxLength={80}
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          {t('savedSearchQuery')}
          <input
            value={query}
            maxLength={200}
            required
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          {t('savedSearchSchedule')}
          <select
            value={schedule}
            onChange={(event) => setSchedule(event.target.value as Schedule)}
          >
            <option value="daily">{t('savedSearchDaily')}</option>
            <option value="weekly">{t('savedSearchWeekly')}</option>
            <option value="off">{t('savedSearchOff')}</option>
          </select>
        </label>
        <button
          type="submit"
          className={cardStyles.primary}
          disabled={PREVIEW_MODE || create.isPending || !name.trim() || !query.trim()}
        >
          {t('savedSearchAdd')}
        </button>
      </form>
      {error && (
        <NoticeState tone="alert" className={styles.error}>
          {error}
        </NoticeState>
      )}
    </section>
  );
}

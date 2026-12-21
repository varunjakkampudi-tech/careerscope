'use client';

/**
 * Networking contacts (Batch 129): the candidate's own record of people
 * they already know, with follow-up dates. CareerScope never discovers,
 * messages or verifies these people and never shares the list.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Plus, Trash2, Users } from 'lucide-react';
import { apiJson, apiParsed } from '@/lib/api';
import { parseNetworkContact, parseNetworkContacts, type NetworkContact } from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './network-contacts.module.css';

const relationships = [
  'recruiter',
  'hiring_manager',
  'mentor',
  'peer',
  'referrer',
  'other',
] as const;
type Relationship = (typeof relationships)[number];

const relationshipKeys: Record<Relationship, Parameters<typeof localizedText>[1]> = {
  recruiter: 'contactsRelRecruiter',
  hiring_manager: 'contactsRelHiringManager',
  mentor: 'contactsRelMentor',
  peer: 'contactsRelPeer',
  referrer: 'contactsRelReferrer',
  other: 'contactsRelOther',
};

function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export default function NetworkContacts() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [relationship, setRelationship] = useState<Relationship>('other');
  const [email, setEmail] = useState('');
  const [profileUrl, setProfileUrl] = useState('');
  const [nextFollowUpOn, setNextFollowUpOn] = useState('');
  const [note, setNote] = useState('');

  const contacts = useQuery({
    queryKey: ownerKey(owner, 'network-contacts'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/network-contacts', parseNetworkContacts, { signal }),
    retry: 1,
  });
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'network-contacts') });
  const failed = () => {
    setSaved(false);
    setError(t('contactsError'));
  };

  const add = useMutation({
    mutationFn: () =>
      apiParsed('/network-contacts', parseNetworkContact, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          company: company.trim() || null,
          role: role.trim() || null,
          relationship,
          email: email.trim() || null,
          profileUrl: profileUrl.trim() || null,
          nextFollowUpOn: nextFollowUpOn || null,
          note: note.trim() || null,
        }),
      }),
    onSuccess: () => {
      setError('');
      setSaved(true);
      setName('');
      setCompany('');
      setRole('');
      setEmail('');
      setProfileUrl('');
      setNextFollowUpOn('');
      setNote('');
      refresh();
    },
    onError: failed,
  });
  const markContacted = useMutation({
    mutationFn: (contact: NetworkContact) =>
      apiParsed(`/network-contacts/${contact.id}`, parseNetworkContact, {
        method: 'PATCH',
        body: JSON.stringify({ lastContactedOn: todayLocal(), nextFollowUpOn: null }),
      }),
    onSuccess: () => {
      setError('');
      refresh();
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: (contact: NetworkContact) =>
      apiJson(`/network-contacts/${contact.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setError('');
      refresh();
    },
    onError: failed,
  });

  const today = todayLocal();
  const items = contacts.data?.items ?? [];
  const ready =
    name.trim().length > 0 &&
    (profileUrl.trim() === '' || profileUrl.trim().startsWith('https://'));

  return (
    <section className={styles.card} aria-labelledby="network-contacts-title">
      <h2 id="network-contacts-title">
        <Users size={18} aria-hidden="true" /> {t('contactsTitle')}
      </h2>
      <p className={styles.muted}>{t('contactsIntro')}</p>
      {contacts.isPending && <LoadingState variant="inline" message={t('contactsTitle')} />}
      {contacts.error && (
        <ErrorState
          variant="inline"
          what={t('contactsLoadError')}
          detail={t('contactsLoadError')}
          action={
            <button type="button" onClick={() => void contacts.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {contacts.data && items.length === 0 && <p className={styles.muted}>{t('contactsEmpty')}</p>}
      {items.length > 0 && (
        <ul className={styles.list}>
          {items.map((contact) => {
            const overdue = contact.nextFollowUpOn !== null && contact.nextFollowUpOn < today;
            const dueToday = contact.nextFollowUpOn === today;
            return (
              <li key={contact.id} className={styles.row}>
                <div className={styles.who}>
                  <strong>{contact.name}</strong>
                  <span className={styles.muted}>
                    {[contact.role, contact.company, t(relationshipKeys[contact.relationship])]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {contact.note && <span>{contact.note}</span>}
                  <span className={styles.muted}>
                    {contact.lastContactedOn &&
                      `${t('contactsLastContacted')}: ${contact.lastContactedOn}`}
                    {contact.nextFollowUpOn &&
                      ` ${localizedValue(locale, 'contactsFollowUpOn', contact.nextFollowUpOn)}`}
                  </span>
                  {(overdue || dueToday) && (
                    <span className={styles.badge}>
                      {overdue ? t('contactsOverdue') : t('contactsDueToday')}
                    </span>
                  )}
                  {contact.profileUrl && (
                    <a href={contact.profileUrl} target="_blank" rel="noopener noreferrer">
                      {t('contactsProfileUrl')} <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                </div>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={markContacted.isPending}
                    onClick={() => markContacted.mutate(contact)}
                  >
                    {t('contactsMarkContacted')}
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    aria-label={localizedValue(locale, 'contactsDeleteFor', contact.name)}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(contact)}
                  >
                    <Trash2 size={16} aria-hidden="true" /> {t('contactsDelete')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className={styles.grid}>
        <label className={styles.field}>
          <span>{t('contactsName')}</span>
          <input value={name} maxLength={160} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className={styles.field}>
          <span>{t('contactsCompany')}</span>
          <input
            value={company}
            maxLength={200}
            onChange={(event) => setCompany(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{t('contactsRole')}</span>
          <input value={role} maxLength={160} onChange={(event) => setRole(event.target.value)} />
        </label>
        <label className={styles.field}>
          <span>{t('contactsRelationship')}</span>
          <select
            value={relationship}
            onChange={(event) => setRelationship(event.target.value as Relationship)}
          >
            {relationships.map((value) => (
              <option key={value} value={value}>
                {t(relationshipKeys[value])}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>{t('contactsEmail')}</span>
          <input
            type="email"
            value={email}
            maxLength={254}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{t('contactsProfileUrl')}</span>
          <input
            type="url"
            inputMode="url"
            value={profileUrl}
            maxLength={2048}
            onChange={(event) => setProfileUrl(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{t('contactsNextFollowUp')}</span>
          <input
            type="date"
            value={nextFollowUpOn}
            onChange={(event) => setNextFollowUpOn(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{t('contactsNote')}</span>
          <input value={note} maxLength={2000} onChange={(event) => setNote(event.target.value)} />
        </label>
      </div>
      <button
        type="button"
        className={styles.primary}
        disabled={!ready || add.isPending}
        onClick={() => add.mutate()}
      >
        <Plus size={16} aria-hidden="true" />{' '}
        {add.isPending ? t('contactsAdding') : t('contactsAdd')}
      </button>
      {saved && <NoticeState tone="status">{t('contactsSaved')}</NoticeState>}
      {error && <ErrorState variant="inline" what={error} detail={error} />}
    </section>
  );
}

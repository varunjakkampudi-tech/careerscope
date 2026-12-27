import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Trash2 } from 'lucide-react';
import { apiJson, apiParsed } from '../lib/api';
import {
  parseProfileVisibility,
  parseVerificationClaim,
  parseVerificationClaims,
  type VerificationClaim,
} from '../lib/api-schemas';
import {
  localizedErrorDetail,
  localizedText,
  useInterfaceLocale,
  type InterfaceMessage,
} from '../lib/locale';
import { useOwner, ownerKey } from '../lib/session';
import styles from './profile-editor.module.css';
import { ErrorState, NoticeState } from './ui-states';

const claimTypes = [
  ['education', 'privacyClaimTypeEducation'],
  ['employment', 'privacyClaimTypeEmployment'],
  ['certification', 'privacyClaimTypeCertification'],
  ['identity-document', 'privacyClaimTypeIdentityDocument'],
  ['profile-link', 'privacyClaimTypeProfileLink'],
  ['other', 'privacyClaimTypeOther'],
] as const satisfies readonly (readonly [string, InterfaceMessage])[];

type ClaimDraft = { type: string; issuer: string; reference: string; date: string };
const emptyDraft: ClaimDraft = { type: 'education', issuer: '', reference: '', date: '' };

/**
 * Verification claims (3.14) and profile visibility (3.15).
 *
 * Claims are candidate-declared only: the copy says so, the status is shown
 * as "Claimed — not verified", and there is no verified badge anywhere.
 * Visibility is private-only; the other options are present but disabled so
 * the limitation is explicit rather than hidden.
 */
export default function ProfilePrivacyClaims({ csrf }: { csrf: string }) {
  const locale = useInterfaceLocale();
  const owner = useOwner();
  const cache = useQueryClient();
  const [draft, setDraft] = useState<ClaimDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState<InterfaceMessage | ''>('');

  const claims = useQuery({
    queryKey: ownerKey(owner, 'profile-verification-claims'),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed('/profile/verification-claims', parseVerificationClaims, { signal }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const visibility = useQuery({
    queryKey: ownerKey(owner, 'profile-visibility'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/profile/visibility', parseProfileVisibility, { signal }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ownerKey(owner, 'profile-verification-claims') });
    void cache.invalidateQueries({ queryKey: ownerKey(owner, 'profile-visibility') });
  };
  const saveClaim = useMutation({
    mutationFn: () =>
      apiParsed(
        editingId ? `/profile/verification-claims/${editingId}` : '/profile/verification-claims',
        parseVerificationClaim,
        {
          method: editingId ? 'PUT' : 'POST',
          headers: { 'x-csrf-token': csrf },
          body: JSON.stringify(draft),
        },
      ),
    onSuccess: () => {
      setDraft(emptyDraft);
      setEditingId(null);
      setMessage(editingId ? 'privacyClaimUpdated' : 'privacyClaimAdded');
      refresh();
    },
  });
  const deleteClaim = useMutation({
    mutationFn: (id: string) =>
      apiJson(`/profile/verification-claims/${id}`, {
        method: 'DELETE',
        headers: { 'x-csrf-token': csrf },
      }),
    onSuccess: () => {
      setMessage('privacyClaimRemoved');
      refresh();
    },
  });
  const saveVisibility = useMutation({
    mutationFn: () =>
      apiParsed('/profile/visibility', parseProfileVisibility, {
        method: 'PUT',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ visibility: 'private' }),
      }),
    onSuccess: () => {
      setMessage('privacyVisibilitySaved');
      refresh();
    },
  });

  function submitClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    saveClaim.mutate();
  }
  function startEdit(claim: VerificationClaim) {
    setEditingId(claim.id);
    setDraft({
      type: claim.type,
      issuer: claim.issuer,
      reference: claim.reference,
      date: claim.date,
    });
    setMessage('');
  }

  const error = saveClaim.error ?? deleteClaim.error ?? saveVisibility.error;
  return (
    <>
      <section aria-labelledby="profile-visibility-heading" lang={locale}>
        <h2 id="profile-visibility-heading">{localizedText(locale, 'privacyVisibilityHeading')}</h2>
        <p>{localizedText(locale, 'privacyVisibilityIntro')}</p>
        <div className="check-row" role="radiogroup" aria-labelledby="profile-visibility-heading">
          <label>
            <input
              type="radio"
              name="profile-visibility"
              value="private"
              checked={(visibility.data?.visibility ?? 'private') === 'private'}
              onChange={() => saveVisibility.mutate()}
              disabled={saveVisibility.isPending}
            />
            {localizedText(locale, 'privacyVisibilityPrivate')}
          </label>
          <label>
            <input type="radio" name="profile-visibility" value="recruiters" disabled />
            {localizedText(locale, 'privacyVisibilityRecruiters')}
          </label>
          <label>
            <input type="radio" name="profile-visibility" value="public" disabled />
            {localizedText(locale, 'privacyVisibilityPublic')}
          </label>
        </div>
      </section>
      <section aria-labelledby="verification-claims-heading" lang={locale}>
        <h2 id="verification-claims-heading">{localizedText(locale, 'privacyClaimsHeading')}</h2>
        <p>{localizedText(locale, 'privacyClaimsIntro')}</p>
        {claims.isPending ? (
          <NoticeState tone="status">{localizedText(locale, 'privacyClaimsLoading')}</NoticeState>
        ) : claims.isError ? (
          <ErrorState
            variant="inline"
            what={localizedText(locale, 'privacyClaimsLoadError')}
            detail={
              localizedErrorDetail(locale, claims.error) ??
              localizedText(locale, 'privacyClaimsLoadError')
            }
          />
        ) : claims.data.claims.length === 0 ? (
          <p>{localizedText(locale, 'privacyClaimsNone')}</p>
        ) : (
          <ul>
            {claims.data.claims.map((claim) => (
              <li key={claim.id}>
                <strong>
                  {(() => {
                    const typeKey = claimTypes.find(([value]) => value === claim.type)?.[1];
                    return typeKey ? localizedText(locale, typeKey) : claim.type;
                  })()}
                </strong>{' '}
                — {claim.issuer}, {claim.reference}, {claim.date}.{' '}
                <span>{localizedText(locale, 'privacyClaimNotVerified')}</span>{' '}
                <button type="button" onClick={() => startEdit(claim)}>
                  {localizedText(locale, 'privacyClaimEdit')}
                </button>{' '}
                <button
                  type="button"
                  onClick={() => deleteClaim.mutate(claim.id)}
                  disabled={deleteClaim.isPending}
                >
                  <Trash2 size={16} aria-hidden="true" />{' '}
                  {localizedText(locale, 'privacyClaimDelete')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={submitClaim}>
          <div className="field-grid">
            <label>
              {localizedText(locale, 'privacyClaimTypeLabel')}
              <select
                value={draft.type}
                onChange={(event) => setDraft({ ...draft, type: event.currentTarget.value })}
              >
                {claimTypes.map(([value, labelKey]) => (
                  <option key={value} value={value}>
                    {localizedText(locale, labelKey)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {localizedText(locale, 'privacyClaimIssuer')}
              <input
                required
                maxLength={120}
                placeholder={localizedText(locale, 'privacyClaimIssuerPlaceholder')}
                value={draft.issuer}
                onChange={(event) => setDraft({ ...draft, issuer: event.currentTarget.value })}
              />
            </label>
            <label>
              {localizedText(locale, 'privacyClaimReference')}
              <input
                required
                maxLength={300}
                placeholder={localizedText(locale, 'privacyClaimReferencePlaceholder')}
                value={draft.reference}
                onChange={(event) => setDraft({ ...draft, reference: event.currentTarget.value })}
              />
            </label>
            <label>
              {localizedText(locale, 'privacyClaimDate')}
              <input
                type="date"
                required
                value={draft.date}
                onChange={(event) => setDraft({ ...draft, date: event.currentTarget.value })}
              />
            </label>
          </div>
          <button type="submit" className="primary" disabled={saveClaim.isPending}>
            {saveClaim.isPending ? (
              <LoaderCircle className="spin" size={18} aria-hidden="true" />
            ) : null}
            {localizedText(locale, editingId ? 'privacyClaimSave' : 'privacyClaimAdd')}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setDraft(emptyDraft);
              }}
            >
              {localizedText(locale, 'privacyClaimCancelEdit')}
            </button>
          )}
        </form>
        {error && (
          <NoticeState tone="alert" className={styles.photoError}>
            {localizedErrorDetail(locale, error) ?? localizedText(locale, 'privacyError')}
          </NoticeState>
        )}
        {message && (
          <NoticeState tone="status" className={styles.photoStatus}>
            {localizedText(locale, message)}
          </NoticeState>
        )}
      </section>
    </>
  );
}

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
import { useOwner, ownerKey } from '../lib/session';
import styles from './profile-editor.module.css';

const claimTypes = [
  ['education', 'Education'],
  ['employment', 'Employment'],
  ['certification', 'Certification'],
  ['identity-document', 'Identity document'],
  ['profile-link', 'Profile link'],
  ['other', 'Other'],
] as const;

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
  const owner = useOwner();
  const cache = useQueryClient();
  const [draft, setDraft] = useState<ClaimDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');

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
      setMessage(editingId ? 'Claim updated.' : 'Claim added.');
      refresh();
    },
  });
  const deleteClaim = useMutation({
    mutationFn: (id: string) => apiJson(`/profile/verification-claims/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setMessage('Claim removed.');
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
      setMessage('Visibility saved as private.');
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
      <section aria-labelledby="profile-visibility-heading">
        <h2 id="profile-visibility-heading">Profile visibility</h2>
        <p>
          Your profile is private. Only you can see it. Public and recruiter visibility are not
          available, so nobody else can view your profile through CareerScope.
        </p>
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
            Private — only me
          </label>
          <label>
            <input type="radio" name="profile-visibility" value="recruiters" disabled />
            Visible to recruiters (not available yet)
          </label>
          <label>
            <input type="radio" name="profile-visibility" value="public" disabled />
            Public (not available yet)
          </label>
        </div>
      </section>
      <section aria-labelledby="verification-claims-heading">
        <h2 id="verification-claims-heading">Verification claims</h2>
        <p>
          Record qualifications you want to keep track of, such as a degree or certificate. These
          are your own claims: CareerScope has not checked them, and they are never shown as
          verified. Only you can see this list.
        </p>
        {claims.isPending ? (
          <p role="status">Loading claims…</p>
        ) : claims.isError ? (
          <p role="alert">Could not load your claims. {claims.error.message}</p>
        ) : claims.data.claims.length === 0 ? (
          <p>No claims recorded yet.</p>
        ) : (
          <ul>
            {claims.data.claims.map((claim) => (
              <li key={claim.id}>
                <strong>
                  {claimTypes.find(([value]) => value === claim.type)?.[1] ?? claim.type}
                </strong>{' '}
                — {claim.issuer}, {claim.reference}, {claim.date}.{' '}
                <span>Claimed — not verified</span>{' '}
                <button type="button" onClick={() => startEdit(claim)}>
                  Edit claim
                </button>{' '}
                <button
                  type="button"
                  onClick={() => deleteClaim.mutate(claim.id)}
                  disabled={deleteClaim.isPending}
                >
                  <Trash2 size={16} aria-hidden="true" /> Delete claim
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={submitClaim}>
          <div className="field-grid">
            <label>
              Claim type
              <select
                value={draft.type}
                onChange={(event) => setDraft({ ...draft, type: event.currentTarget.value })}
              >
                {claimTypes.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Issuer
              <input
                required
                maxLength={120}
                placeholder="Issuing organisation"
                value={draft.issuer}
                onChange={(event) => setDraft({ ...draft, issuer: event.currentTarget.value })}
              />
            </label>
            <label>
              Reference or link
              <input
                required
                maxLength={300}
                placeholder="Certificate number or https link"
                value={draft.reference}
                onChange={(event) => setDraft({ ...draft, reference: event.currentTarget.value })}
              />
            </label>
            <label>
              Date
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
            {editingId ? 'Save claim' : 'Add claim'}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setDraft(emptyDraft);
              }}
            >
              Cancel edit
            </button>
          )}
        </form>
        {error && (
          <p className={styles.photoError} role="alert">
            {error.message}
          </p>
        )}
        {message && (
          <p className={styles.photoStatus} role="status">
            {message}
          </p>
        )}
      </section>
    </>
  );
}

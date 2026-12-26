'use client';

/**
 * Referrer profile claim (14.01) and availability (14.03), referral
 * requests (14.04), approval/rejection (14.07), participant
 * messaging (14.06) and candidate-confirmed outcomes (14.09), direct route
 * only: referrals are flagged off by default, so this screen normally
 * shows an honest unavailable state and no form is reachable. When
 * enabled it lists only requests the signed-in account is part of; the
 * other participant is never identified (a candidate sees the referrer
 * claimed company name only, a referrer sees no candidate name, photo or
 * contact details). A candidate can request a referral from a verified,
 * available referrer from the consenting-referrer directory (14.04) or
 * using a reference that referrer shared. Only the referrer can accept or decline, and
 * the server enforces every transition regardless of what is offered
 * here.
 */
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Handshake, MessageSquare, Send } from 'lucide-react';
import { ApiError, apiParsed } from '@/lib/api';
import {
  parseReferralDecision,
  parseReferralDirectory,
  parseReferralMessageSent,
  parseReferralMessages,
  parseReferralOutcome,
  parseReferralRequestCreated,
  parseReferralRequests,
  parseReferrerProfile,
  parseReferrerProfileSaved,
  type ReferralRequests,
  type ReferrerProfile,
} from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import {
  createReferralDirectorySearch,
  normalizeReferralDirectoryQuery,
  referralDirectoryPath,
} from '@/lib/referral-directory-search';
import { ownerKey, useOwner } from '@/lib/session';
import { EmptyState, ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './referrals-panel.module.css';

type ReferralRequest = ReferralRequests['items'][number];
type LocaleKey = Parameters<typeof localizedText>[1];
type DecisionAction = 'accept' | 'decline' | 'introduce' | 'withdraw' | 'revoke';

const statusKeys: Record<ReferralRequest['status'], LocaleKey> = {
  pending: 'referralsStatusPending',
  accepted: 'referralsStatusAccepted',
  declined: 'referralsStatusDeclined',
  introduced: 'referralsStatusIntroduced',
  completed: 'referralsStatusCompleted',
  withdrawn: 'referralsStatusWithdrawn',
  revoked: 'referralsStatusRevoked',
  expired: 'referralsStatusExpired',
};

const outcomeKeys: Record<Exclude<ReferralRequest['outcome'], 'unknown'>, LocaleKey> = {
  applied: 'referralsOutcomeApplied',
  interviewing: 'referralsOutcomeInterviewing',
  offer: 'referralsOutcomeOffer',
  hired: 'referralsOutcomeHired',
  not_progressed: 'referralsOutcomeNotProgressed',
};

const profileStatusKeys: Record<ReferrerProfile['verificationStatus'], LocaleKey> = {
  unverified: 'referralsProfileStatusUnverified',
  pending: 'referralsProfileStatusPending',
  verified: 'referralsProfileStatusVerified',
  rejected: 'referralsProfileStatusRejected',
  suspended: 'referralsProfileStatusSuspended',
};

const actionKeys: Record<DecisionAction, LocaleKey> = {
  accept: 'referralsActionAccept',
  decline: 'referralsActionDecline',
  introduce: 'referralsActionIntroduce',
  withdraw: 'referralsActionWithdraw',
  revoke: 'referralsActionRevoke',
};

/**
 * Actions offered per role and status, mirroring the server transition
 * table: only the referrer accepts or declines a pending request and
 * introduces an accepted one; the candidate withdraws a pending or
 * accepted request; either side may revoke a live request, which erases
 * the message and shared details.
 */
function actionsFor(request: ReferralRequest): DecisionAction[] {
  const live =
    request.status === 'pending' ||
    request.status === 'accepted' ||
    request.status === 'introduced' ||
    request.status === 'completed';
  if (!live) return [];
  const actions: DecisionAction[] = [];
  if (request.role === 'referrer' && request.status === 'pending')
    actions.push('accept', 'decline');
  if (request.role === 'referrer' && request.status === 'accepted') actions.push('introduce');
  if (
    request.role === 'candidate' &&
    (request.status === 'pending' || request.status === 'accepted')
  )
    actions.push('withdraw');
  actions.push('revoke');
  return actions;
}

const outcomeOrder = ['unknown', 'applied', 'interviewing', 'offer', 'hired'] as const;
type WritableOutcome = Exclude<ReferralRequest['outcome'], 'unknown'>;

/** Forward-only outcomes the candidate may confirm next (14.09). */
function nextOutcomes(current: ReferralRequest['outcome']): WritableOutcome[] {
  if (current === 'hired' || current === 'not_progressed') return [];
  const index = outcomeOrder.indexOf(current as (typeof outcomeOrder)[number]);
  const forward = outcomeOrder
    .slice(index + 1)
    .filter((o): o is Exclude<WritableOutcome, 'not_progressed'> => o !== 'unknown');
  return [...forward, 'not_progressed'];
}

function OutcomeForm({
  request,
  t,
  onSaved,
}: {
  request: ReferralRequest;
  t: (key: LocaleKey) => string;
  onSaved: () => void;
}) {
  const options = nextOutcomes(request.outcome);
  const [outcome, setOutcome] = useState<WritableOutcome | ''>('');
  const [confirmed, setConfirmed] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      apiParsed(`/referrals/requests/${request.id}/outcome`, parseReferralOutcome, {
        method: 'POST',
        body: JSON.stringify({ outcome, confirmed: true }),
      }),
    onSuccess: onSaved,
  });
  if (request.role !== 'candidate' || options.length === 0) return null;
  if (!['accepted', 'introduced', 'completed'].includes(request.status)) return null;
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (outcome && confirmed) save.mutate();
      }}
    >
      <h3>{t('referralsOutcomeTitle')}</h3>
      <p className={styles.muted}>{t('referralsOutcomeIntro')}</p>
      <div className={styles.field}>
        <label htmlFor={`referral-outcome-${request.id}`}>{t('referralsOutcomeSelect')}</label>
        <select
          id={`referral-outcome-${request.id}`}
          value={outcome}
          onChange={(event) => setOutcome(event.target.value as WritableOutcome)}
          required
        >
          <option value="" disabled>
            {t('referralsOutcomeSelect')}
          </option>
          {options.map((option) => (
            <option key={option} value={option}>
              {t(outcomeKeys[option])}
            </option>
          ))}
        </select>
      </div>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        {t('referralsOutcomeConfirm')}
      </label>
      <div className={styles.actions}>
        <button type="submit" disabled={!outcome || !confirmed || save.isPending}>
          {t('referralsOutcomeSave')}
        </button>
      </div>
      {save.isError && <NoticeState tone="alert" message={t('referralsOutcomeError')} />}
    </form>
  );
}

/**
 * A load failure with its next action attached: the copy says "try
 * again", so a retry control must exist beside it (the shared error
 * rule in ui-states.tsx), disabled while the refetch is in flight.
 */
function LoadErrorNotice({
  message,
  t,
  fetching,
  onRetry,
}: {
  message: string;
  t: (key: LocaleKey) => string;
  fetching: boolean;
  onRetry: () => void;
}) {
  return (
    <NoticeState as="div" tone="alert">
      <p>{message}</p>
      <div className={styles.actions}>
        <button type="button" disabled={fetching} aria-busy={fetching} onClick={onRetry}>
          {t(fetching ? 'retrying' : 'retry')}
        </button>
      </div>
    </NoticeState>
  );
}

function MessageThread({
  request,
  owner,
  t,
}: {
  request: ReferralRequest;
  owner: string | undefined;
  t: (key: LocaleKey) => string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ownerKey(owner, 'referral-messages', request.id),
    enabled: open && !!owner,
    queryFn: ({ signal }) =>
      apiParsed(`/referrals/requests/${request.id}/messages`, parseReferralMessages, { signal }),
    retry: false,
  });
  const send = useMutation({
    mutationFn: () =>
      apiParsed(`/referrals/requests/${request.id}/messages`, parseReferralMessageSent, {
        method: 'POST',
        body: JSON.stringify({ body: draft.trim() }),
      }),
    onSuccess: () => {
      setDraft('');
      void queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'referral-messages', request.id),
      });
    },
  });
  if (!['accepted', 'introduced', 'completed'].includes(request.status)) return null;
  // The API only accepts messages while accepted/introduced; a completed
  // thread is read-only, so offering the send form there always 409s.
  const canSend =
    request.candidateConsented &&
    request.referrerConsented &&
    (request.status === 'accepted' || request.status === 'introduced');
  return (
    <div>
      <div className={styles.actions}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <MessageSquare size={16} aria-hidden="true" />{' '}
          {t(open ? 'referralsThreadClose' : 'referralsThreadOpen')}
        </button>
      </div>
      {open && (
        <div aria-label={t('referralsThreadTitle')}>
          {query.isPending && <LoadingState variant="inline" message={t('referralsThreadTitle')} />}
          {query.error && (
            <LoadErrorNotice
              message={t('referralsThreadLoadError')}
              t={t}
              fetching={query.isFetching}
              onRetry={() => void query.refetch()}
            />
          )}
          {query.data && query.data.items.length === 0 && (
            <p className={styles.muted}>{t('referralsThreadEmpty')}</p>
          )}
          {query.data && query.data.items.length > 0 && (
            <ul className={styles.thread}>
              {query.data.items.map((item) => (
                <li key={item.id} className={item.mine ? styles.mine : styles.theirs}>
                  <strong>{t(item.mine ? 'referralsThreadMine' : 'referralsThreadTheirs')}</strong>
                  <p>{item.body}</p>
                </li>
              ))}
            </ul>
          )}
          {canSend && (
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                if (draft.trim()) send.mutate();
              }}
            >
              <div className={styles.field}>
                <label htmlFor={`referral-thread-${request.id}`}>{t('referralsThreadLabel')}</label>
                <textarea
                  id={`referral-thread-${request.id}`}
                  maxLength={2000}
                  rows={3}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </div>
              <div className={styles.actions}>
                <button type="submit" disabled={!draft.trim() || send.isPending}>
                  {t('referralsThreadSend')}
                </button>
              </div>
              {send.isError && <NoticeState tone="alert" message={t('referralsThreadError')} />}
            </form>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Own referrer profile (14.01/14.03). Rendered only after the requests
 * query succeeded, so while referrals are flagged off the profile route
 * is never called and the unavailable state above stands alone. The
 * claim stores only the work-email domain server-side; a verified
 * profile cannot be re-claimed, and availability can be turned on only
 * when the server says canSignal (turning it off is always offered).
 */
function ProfileSection({
  owner,
  t,
}: {
  owner: string | undefined;
  t: (key: LocaleKey) => string;
}) {
  const queryClient = useQueryClient();
  const [companyName, setCompanyName] = useState('');
  const [companyDomain, setCompanyDomain] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const query = useQuery({
    queryKey: ownerKey(owner, 'referrer-profile'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/referrals/profile', parseReferrerProfile, { signal }),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'referrer-profile') });
    void queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'referral-requests') });
  };
  const claim = useMutation({
    mutationFn: () =>
      apiParsed('/referrals/profile', parseReferrerProfileSaved, {
        method: 'POST',
        body: JSON.stringify({
          companyName: companyName.trim(),
          companyDomain: companyDomain.trim(),
          workEmail: workEmail.trim(),
        }),
      }),
    onSuccess: () => {
      // The full work email is never kept in state after sending; only
      // its domain exists server-side.
      setWorkEmail('');
      invalidate();
    },
  });
  const availability = useMutation({
    mutationFn: (available: boolean) =>
      apiParsed('/referrals/profile/availability', parseReferrerProfileSaved, {
        method: 'PUT',
        body: JSON.stringify({ available }),
      }),
    onSuccess: invalidate,
  });
  const profile = query.data?.profile ?? null;
  const pending = claim.isPending || availability.isPending;
  return (
    <section className={styles.card} aria-label={t('referralsProfileTitle')}>
      <h2>
        <BadgeCheck size={18} aria-hidden="true" /> {t('referralsProfileTitle')}
      </h2>
      <p className={styles.muted}>{t('referralsProfileIntro')}</p>
      {query.isPending && <LoadingState variant="inline" message={t('referralsProfileTitle')} />}
      {query.error && (
        <LoadErrorNotice
          message={t('referralsProfileLoadError')}
          t={t}
          fetching={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      )}
      {query.data && !profile && <p className={styles.muted}>{t('referralsProfileNone')}</p>}
      {profile && (
        <>
          <dl className={styles.meta}>
            <div>
              <dt>{t('referralsProfileCompany')}</dt>
              <dd>{profile.companyName}</dd>
            </div>
            <div>
              <dt>{t('referralsProfileCompanyDomain')}</dt>
              <dd>{profile.companyDomain}</dd>
            </div>
            <div>
              <dt>{t('referralsProfileWorkEmailDomain')}</dt>
              <dd>{profile.workEmailDomain ?? t('referralsProfileDomainUnknown')}</dd>
            </div>
            <div>
              <dt>{t('referralsProfileVerification')}</dt>
              <dd>{t(profileStatusKeys[profile.verificationStatus])}</dd>
            </div>
            <div>
              <dt>{t('referralsProfileAssociation')}</dt>
              <dd>
                {t(
                  profile.associationVerified
                    ? 'referralsProfileAssociationVerified'
                    : 'referralsProfileAssociationNotVerified',
                )}
              </dd>
            </div>
            <div>
              <dt>{t('referralsProfileAvailability')}</dt>
              <dd>
                {t(
                  profile.available ? 'referralsProfileAvailable' : 'referralsProfileNotAvailable',
                )}
              </dd>
            </div>
            <div>
              <dt>{t('referralsProfileOpenRequests')}</dt>
              <dd>{profile.openRequests}</dd>
            </div>
          </dl>
          <p className={styles.muted}>
            {t(profile.canSignal ? 'referralsProfileCanSignal' : 'referralsProfileCannotSignal')}
          </p>
          {(profile.available || profile.canSignal) && (
            <div className={styles.actions}>
              <button
                type="button"
                disabled={pending}
                onClick={() => availability.mutate(!profile.available)}
              >
                {t(profile.available ? 'referralsProfileTurnOff' : 'referralsProfileTurnOn')}
              </button>
            </div>
          )}
          {availability.isError && (
            <NoticeState tone="alert" message={t('referralsProfileAvailabilityError')} />
          )}
          {profile.verificationStatus === 'verified' && (
            <p className={styles.muted}>{t('referralsProfileVerifiedLocked')}</p>
          )}
        </>
      )}
      {query.data && profile?.verificationStatus !== 'verified' && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (companyName.trim() && companyDomain.trim() && workEmail.trim()) claim.mutate();
          }}
        >
          <h3>{t('referralsProfileClaimTitle')}</h3>
          <p className={styles.muted}>{t('referralsProfileClaimIntro')}</p>
          <div className={styles.field}>
            <label htmlFor="referrer-company-name">{t('referralsProfileCompanyNameLabel')}</label>
            <input
              id="referrer-company-name"
              maxLength={200}
              required
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="referrer-company-domain">{t('referralsProfileCompanyDomain')}</label>
            <input
              id="referrer-company-domain"
              maxLength={253}
              required
              value={companyDomain}
              onChange={(event) => setCompanyDomain(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="referrer-work-email">{t('referralsProfileWorkEmailLabel')}</label>
            <input
              id="referrer-work-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              value={workEmail}
              onChange={(event) => setWorkEmail(event.target.value)}
            />
            <p className={styles.muted}>{t('referralsProfileWorkEmailHelp')}</p>
          </div>
          <div className={styles.actions}>
            <button
              type="submit"
              disabled={
                pending || !companyName.trim() || !companyDomain.trim() || !workEmail.trim()
              }
            >
              {t('referralsProfileClaimSubmit')}
            </button>
          </div>
        </form>
      )}
      {claim.isSuccess && <NoticeState tone="status" message={t('referralsProfileClaimed')} />}
      {claim.isError && <NoticeState tone="alert" message={t('referralsProfileClaimError')} />}
    </section>
  );
}

export default function ReferralsPanel() {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [referrerId, setReferrerId] = useState('');
  const [companyQuery, setCompanyQuery] = useState('');
  // 14.04 directory search is debounced (the endpoint is rate-limited
  // per account): only the committed term reaches the query, so typing
  // spends no request per keystroke and a stale term can never replace
  // a newer one. Cancelling on unmount drops a pending commit.
  // The commit sequence distinguishes a re-commit of the term already
  // keyed — only possible after a failed fetch forgot it — from no
  // change: setting the identical term alone would bail out and never
  // refetch, so the effect below refetches on a same-term re-commit.
  const [directoryCommit, setDirectoryCommit] = useState({ query: '', sequence: 0 });
  const debouncedCompanyQuery = directoryCommit.query;
  const [directorySearch] = useState(() =>
    createReferralDirectorySearch((committedQuery) =>
      setDirectoryCommit((current) => ({
        query: committedQuery,
        sequence: current.sequence + 1,
      })),
    ),
  );
  useEffect(() => () => directorySearch.cancel(), [directorySearch]);
  const [message, setMessage] = useState('');
  const query = useQuery({
    queryKey: ownerKey(owner, 'referral-requests'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/referrals/requests', parseReferralRequests, { signal }),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'referral-requests') });
  const create = useMutation({
    mutationFn: (input: { referrerId: string; message: string }) =>
      apiParsed('/referrals/requests', parseReferralRequestCreated, {
        method: 'POST',
        body: JSON.stringify({
          referrerId: input.referrerId,
          ...(input.message ? { message: input.message } : {}),
        }),
      }),
    onSuccess: () => {
      setReferrerId('');
      setMessage('');
      invalidate();
    },
  });
  const decide = useMutation({
    mutationFn: (input: { id: string; action: DecisionAction }) =>
      apiParsed(`/referrals/requests/${input.id}/decision`, parseReferralDecision, {
        method: 'POST',
        body: JSON.stringify({ action: input.action }),
      }),
    onSuccess: invalidate,
  });
  const directory = useQuery({
    // Keyed by the committed term, and the path is built from that same
    // term, so a late response can only ever land in its own term's
    // cache entry, never over the results for the term on screen. The
    // signal aborts the fetch when the term moves on or the screen
    // unmounts.
    queryKey: ownerKey(owner, 'referral-directory', debouncedCompanyQuery),
    enabled: !!owner && !!query.data,
    queryFn: ({ signal }) =>
      apiParsed(referralDirectoryPath(debouncedCompanyQuery), parseReferralDirectory, { signal }),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const directoryRefetch = directory.refetch;
  const lastDirectoryCommitRef = useRef(directoryCommit);
  useEffect(() => {
    const last = lastDirectoryCommitRef.current;
    if (last.sequence === directoryCommit.sequence) return;
    lastDirectoryCommitRef.current = directoryCommit;
    // Same term re-committed after a failure: the query key did not
    // change, so nothing would fetch without this explicit refetch.
    if (last.query === directoryCommit.query) void directoryRefetch();
  }, [directoryCommit, directoryRefetch]);
  // A failed directory fetch means the committed term's results are not
  // on screen, so forget it: retyping that same term then commits
  // again (and refetches, per the same-term effect above) instead of
  // being suppressed as already showing. Keyed by errorUpdatedAt so a
  // repeat failure of the retried term forgets it again.
  const directoryErrorUpdatedAt = directory.errorUpdatedAt;
  const directoryIsError = directory.isError;
  useEffect(() => {
    if (directoryIsError) directorySearch.forget();
  }, [directorySearch, directoryIsError, directoryErrorUpdatedAt]);
  // While the typed term has not committed yet, or its fetch is still
  // in flight, any results on screen belong to the previous term:
  // they stay visible but must not be actionable for the wrong company.
  const directoryStale =
    normalizeReferralDirectoryQuery(companyQuery) !== debouncedCompanyQuery || directory.isFetching;
  const unavailable = query.error instanceof ApiError && query.error.status === 403;
  const pending = create.isPending || decide.isPending;

  return (
    <div className={styles.page} lang={locale}>
      <header>
        <h1>{t('referralsTitle')}</h1>
        <p className={styles.intro}>{t('referralsIntro')}</p>
      </header>
      {query.isPending && <LoadingState variant="inline" message={t('referralsTitle')} />}
      {query.error && (
        <ErrorState
          title={unavailable ? t('referralsUnavailableTitle') : t('referralsLoadError')}
          message={unavailable ? t('referralsUnavailableBody') : t('pleaseTryAgain')}
          onRetry={() => void query.refetch()}
          retryLabel={t('retry')}
        />
      )}
      {query.data && (
        <>
          <ProfileSection owner={owner} t={t} />
          <section className={styles.card} aria-label={t('referralsDirectoryTitle')}>
            <h2>
              <Handshake size={18} aria-hidden="true" /> {t('referralsDirectoryTitle')}
            </h2>
            <p className={styles.muted}>{t('referralsDirectoryIntro')}</p>
            <div className={styles.field}>
              <label htmlFor="referral-directory-search">
                {t('referralsDirectorySearchLabel')}
              </label>
              <input
                id="referral-directory-search"
                maxLength={100}
                value={companyQuery}
                onChange={(event) => {
                  setCompanyQuery(event.target.value);
                  directorySearch.update(event.target.value);
                }}
              />
            </div>
            {directory.isPending && (
              <LoadingState variant="inline" message={t('referralsDirectoryTitle')} />
            )}
            {directory.error && (
              <LoadErrorNotice
                message={t(
                  directory.data ? 'referralsDirectoryRefreshError' : 'referralsDirectoryLoadError',
                )}
                t={t}
                fetching={directory.isFetching}
                onRetry={() => void directory.refetch()}
              />
            )}
            {directoryStale && directory.data && !directory.isPending && (
              <LoadingState variant="inline" message={t('referralsDirectoryUpdating')} />
            )}
            {directory.data && directory.data.items.length === 0 && (
              <p className={styles.muted} aria-busy={directoryStale}>
                {t('referralsDirectoryEmpty')}
              </p>
            )}
            {directory.data && directory.data.items.length > 0 && (
              <ul className={styles.list} aria-busy={directoryStale}>
                {directory.data.items.map((entry) => (
                  <li key={entry.reference} className={styles.row}>
                    <span>{entry.companyName}</span>
                    <span className={styles.badge}>{entry.companyDomain}</span>
                    <button
                      type="button"
                      disabled={directoryStale}
                      onClick={() => setReferrerId(entry.reference)}
                    >
                      {t('referralsDirectoryUse')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={styles.card} aria-label={t('referralsCreateTitle')}>
            <h2>
              <Send size={18} aria-hidden="true" /> {t('referralsCreateTitle')}
            </h2>
            <p className={styles.muted}>{t('referralsCreateIntro')}</p>
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                if (referrerId.trim())
                  create.mutate({ referrerId: referrerId.trim(), message: message.trim() });
              }}
            >
              <div className={styles.field}>
                <label htmlFor="referral-referrer-id">{t('referralsReferrerIdLabel')}</label>
                <input
                  id="referral-referrer-id"
                  maxLength={64}
                  required
                  value={referrerId}
                  onChange={(event) => setReferrerId(event.target.value)}
                />
                <p className={styles.muted}>{t('referralsReferrerIdHelp')}</p>
              </div>
              <div className={styles.field}>
                <label htmlFor="referral-message">{t('referralsMessageLabel')}</label>
                <textarea
                  id="referral-message"
                  maxLength={2000}
                  rows={4}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                />
              </div>
              <div className={styles.actions}>
                <button type="submit" disabled={pending || referrerId.trim().length === 0}>
                  {t('referralsCreateSubmit')}
                </button>
              </div>
            </form>
            {create.isSuccess && <NoticeState tone="status" message={t('referralsCreated')} />}
            {create.isError && <NoticeState tone="alert" message={t('referralsCreateError')} />}
          </section>
          <section className={styles.card} aria-label={t('referralsMineTitle')}>
            <h2>
              <Handshake size={18} aria-hidden="true" /> {t('referralsMineTitle')}
            </h2>
            {query.data.items.length === 0 && (
              <EmptyState
                reason="nothing-yet"
                icon={Handshake}
                title={t('referralsMineTitle')}
                description={t('referralsEmpty')}
              />
            )}
            {query.data.items.length > 0 && (
              <ul className={styles.list}>
                {query.data.items.map((request) => (
                  <li key={request.id} className={styles.request}>
                    <div className={styles.row}>
                      <strong>
                        {t(
                          request.role === 'candidate'
                            ? 'referralsRoleCandidate'
                            : 'referralsRoleReferrer',
                        )}
                        {request.role === 'candidate'
                          ? ` · ${request.companyName ?? t('referralsCompanyUnknown')}`
                          : ''}
                      </strong>
                      <span className={styles.badge}>{t(statusKeys[request.status])}</span>
                    </div>
                    <p className={styles.description}>
                      {request.message || t('referralsMessageEmpty')}
                    </p>
                    {request.outcome !== 'unknown' && (
                      <p className={styles.muted}>
                        {t('referralsOutcomeLabel')}: {t(outcomeKeys[request.outcome])}
                      </p>
                    )}
                    {(request.status === 'pending' || request.status === 'accepted') && (
                      <p className={styles.muted}>
                        {t(
                          request.candidateConsented && request.referrerConsented
                            ? 'referralsConsentBoth'
                            : 'referralsConsentWaiting',
                        )}
                      </p>
                    )}
                    {actionsFor(request).length > 0 && (
                      <div className={styles.actions}>
                        {actionsFor(request).map((action) => (
                          <button
                            key={action}
                            type="button"
                            disabled={pending}
                            onClick={() => {
                              if (
                                action === 'revoke' &&
                                !window.confirm(t('referralsRevokeConfirm'))
                              )
                                return;
                              decide.mutate({ id: request.id, action });
                            }}
                          >
                            {t(actionKeys[action])}
                          </button>
                        ))}
                      </div>
                    )}
                    <OutcomeForm request={request} t={t} onSaved={invalidate} />
                    <MessageThread request={request} owner={owner} t={t} />
                  </li>
                ))}
              </ul>
            )}
            {decide.isError && <NoticeState tone="alert" message={t('referralsDecisionError')} />}
          </section>
        </>
      )}
    </div>
  );
}

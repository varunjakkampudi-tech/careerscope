'use client';

/**
 * Candidate-side employer invitations (13.11), direct route only: the
 * recruiter portal is flagged off by default, so this screen normally
 * shows an honest unavailable state and no invitation is reachable.
 * When enabled it lists only invitations addressed to the signed-in
 * candidate, with the employer claimed name/domain and verification
 * status, invitation status, pipeline stage and timestamps — never
 * another candidate or a recruiter identity, contact or photo.
 * Accept/decline is offered only while an invitation is sent, through
 * the existing decision route, the message thread opens only for
 * an accepted invitation through the existing messages routes, and
 * interview times (13.13) for an accepted invitation can be confirmed,
 * declined or cancelled by the candidate alone, where
 * `mine` is the only sender signal. The server enforces every rule
 * regardless of what is offered here, and nothing is applied for on
 * the candidate's behalf.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, MessageSquare } from 'lucide-react';
import { ApiError, apiParsed } from '@/lib/api';
import {
  parseCandidateInvitationDecision,
  parseCandidateInvitations,
  parseRecruiterMessageSent,
  parseRecruiterMessages,
  type CandidateInvitations,
} from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import InterviewSchedules from './interview-schedules';
import { EmptyState, ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './invitations-panel.module.css';

type Invitation = CandidateInvitations['items'][number];
type LocaleKey = Parameters<typeof localizedText>[1];

const statusKeys: Record<Invitation['status'], LocaleKey> = {
  sent: 'recruiterInvitationStatusSent',
  accepted: 'recruiterInvitationStatusAccepted',
  declined: 'recruiterInvitationStatusDeclined',
  withdrawn: 'recruiterInvitationStatusWithdrawn',
  expired: 'recruiterInvitationStatusExpired',
};

const stageKeys: Record<Invitation['pipelineStage'], LocaleKey> = {
  sourced: 'recruiterStageSourced',
  invited: 'recruiterStageInvited',
  screening: 'recruiterStageScreening',
  interview: 'recruiterStageInterview',
  offer: 'recruiterStageOffer',
  hired: 'recruiterStageHired',
  rejected: 'recruiterStageRejected',
  withdrawn: 'recruiterStageWithdrawn',
};

const verificationKeys: Record<Invitation['employerVerificationStatus'], LocaleKey> = {
  unverified: 'recruiterVerificationUnverified',
  pending: 'recruiterVerificationPending',
  verified: 'recruiterVerificationVerified',
  rejected: 'recruiterVerificationRejected',
  suspended: 'recruiterVerificationSuspended',
};

/**
 * Message thread for one accepted invitation, candidate side. Messages
 * carry a mine flag only — the employer side is never identified by
 * name, photo or contact details. Rendered only for accepted
 * invitations, matching the API.
 */
function InvitationMessageThread({
  invitation,
  owner,
  t,
}: {
  invitation: Invitation;
  owner: string | undefined;
  t: (key: LocaleKey) => string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-messages', invitation.id),
    enabled: open && !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/invitations/${encodeURIComponent(invitation.id)}/messages`,
        parseRecruiterMessages,
        { signal },
      ),
    retry: false,
  });
  const send = useMutation({
    mutationFn: () =>
      apiParsed(
        `/recruiter/invitations/${encodeURIComponent(invitation.id)}/messages`,
        parseRecruiterMessageSent,
        { method: 'POST', body: JSON.stringify({ body: draft.trim() }) },
      ),
    onSuccess: () => {
      setDraft('');
      void queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'recruiter-messages', invitation.id),
      });
    },
  });
  if (invitation.status !== 'accepted') return null;
  return (
    <div>
      <div className={styles.actions}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={
            t(open ? 'recruiterThreadClose' : 'recruiterThreadOpen') +
            ': ' +
            invitation.employerName
          }
          onClick={() => setOpen(!open)}
        >
          <MessageSquare size={16} aria-hidden="true" />{' '}
          {t(open ? 'recruiterThreadClose' : 'recruiterThreadOpen')}
        </button>
      </div>
      {open && (
        <div aria-label={t('recruiterThreadTitle')}>
          {query.isPending && <LoadingState variant="inline" message={t('recruiterThreadTitle')} />}
          {query.error && <NoticeState tone="alert" message={t('recruiterThreadLoadError')} />}
          {query.data && query.data.items.length === 0 && (
            <p className={styles.muted}>{t('recruiterThreadEmpty')}</p>
          )}
          {query.data && query.data.items.length > 0 && (
            <ul className={styles.thread}>
              {query.data.items.map((item) => (
                <li key={item.id} className={item.mine ? styles.mine : styles.theirs}>
                  <strong>
                    {t(item.mine ? 'recruiterThreadMine' : 'invitationsThreadTheirs')}
                  </strong>
                  <p>{item.body}</p>
                </li>
              ))}
            </ul>
          )}
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.trim()) send.mutate();
            }}
          >
            <div className={styles.field}>
              <label htmlFor={`invitation-thread-${invitation.id}`}>
                {t('recruiterThreadLabel')}
              </label>
              <textarea
                id={`invitation-thread-${invitation.id}`}
                maxLength={2000}
                rows={3}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            </div>
            <div className={styles.actions}>
              <button type="submit" disabled={!draft.trim() || send.isPending}>
                {t('recruiterThreadSend')}
              </button>
            </div>
            {send.isError && <NoticeState tone="alert" message={t('recruiterThreadError')} />}
          </form>
        </div>
      )}
    </div>
  );
}

export default function InvitationsPanel() {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ownerKey(owner, 'candidate-invitations'),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed('/recruiter/invitations', parseCandidateInvitations, { signal }),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const decide = useMutation({
    mutationFn: (input: { id: string; action: 'accept' | 'decline' }) =>
      apiParsed(
        `/recruiter/invitations/${encodeURIComponent(input.id)}/decision`,
        parseCandidateInvitationDecision,
        { method: 'POST', body: JSON.stringify({ action: input.action }) },
      ),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'candidate-invitations') }),
  });
  const unavailable = query.error instanceof ApiError && query.error.status === 403;
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-IN' : locale, {
      dateStyle: 'medium',
    }).format(new Date(value));

  return (
    <div className={styles.page} lang={locale}>
      <header>
        <h1>{t('invitationsTitle')}</h1>
        <p className={styles.intro}>{t('invitationsIntro')}</p>
      </header>
      {query.isPending && <LoadingState variant="inline" message={t('invitationsTitle')} />}
      {query.error && (
        <ErrorState
          title={unavailable ? t('invitationsUnavailableTitle') : t('invitationsLoadError')}
          message={unavailable ? t('invitationsUnavailableBody') : t('invitationsLoadError')}
          onRetry={() => void query.refetch()}
          retryLabel={t('retry')}
        />
      )}
      {query.data && (
        <section className={styles.card} aria-label={t('invitationsTitle')}>
          <h2>
            <Mail size={18} aria-hidden="true" /> {t('invitationsTitle')}
          </h2>
          {query.data.items.length === 0 && (
            <EmptyState
              reason="nothing-yet"
              icon={Mail}
              title={t('invitationsTitle')}
              description={t('invitationsEmpty')}
            />
          )}
          {query.data.items.length > 0 && (
            <ul className={styles.list}>
              {query.data.items.map((invitation) => (
                <li key={invitation.id} className={styles.request}>
                  <div className={styles.row}>
                    <strong>{invitation.employerName}</strong>
                    <span className={styles.badge}>{t(statusKeys[invitation.status])}</span>
                  </div>
                  <dl className={styles.meta}>
                    <div>
                      <dt>{t('invitationsDomain')}</dt>
                      <dd>{invitation.employerDomain}</dd>
                    </div>
                    <div>
                      <dt>{t('invitationsVerification')}</dt>
                      <dd>{t(verificationKeys[invitation.employerVerificationStatus])}</dd>
                    </div>
                    <div>
                      <dt>{t('invitationsStatus')}</dt>
                      <dd>{t(statusKeys[invitation.status])}</dd>
                    </div>
                    <div>
                      <dt>{t('invitationsStage')}</dt>
                      <dd>{t(stageKeys[invitation.pipelineStage])}</dd>
                    </div>
                    <div>
                      <dt>{t('invitationsReceived')}</dt>
                      <dd>{formatDate(invitation.createdAt)}</dd>
                    </div>
                    <div>
                      <dt>{t('invitationsUpdated')}</dt>
                      <dd>{formatDate(invitation.updatedAt)}</dd>
                    </div>
                  </dl>
                  {invitation.status === 'sent' && (
                    <div className={styles.actions}>
                      <button
                        type="button"
                        aria-label={t('invitationsAccept') + ': ' + invitation.employerName}
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ id: invitation.id, action: 'accept' })}
                      >
                        {t('invitationsAccept')}
                      </button>
                      <button
                        type="button"
                        aria-label={t('invitationsDecline') + ': ' + invitation.employerName}
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ id: invitation.id, action: 'decline' })}
                      >
                        {t('invitationsDecline')}
                      </button>
                    </div>
                  )}
                  <InvitationMessageThread invitation={invitation} owner={owner} t={t} />
                  {invitation.status === 'accepted' && (
                    <InterviewSchedules
                      invitationId={invitation.id}
                      mode="candidate"
                      contextLabel={invitation.employerName}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {decide.isError && <NoticeState tone="alert" message={t('invitationsDecisionError')} />}
        </section>
      )}
    </div>
  );
}

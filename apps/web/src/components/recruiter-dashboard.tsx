'use client';

/**
 * Employer dashboard (13.04), direct route only: the recruiter portal is
 * flagged off by default, so this screen normally shows an honest
 * unavailable state. When enabled it lists only employers the signed-in
 * account belongs to, with posting counts, job creation/drafts,
 * approval/publishing (13.05/13.06), posting field editing (13.07),
 * the member-visible company profile (13.03, editable by admin and
 * above) and, for recruiter-and-above roles, aggregate pipeline-stage
 * counts, consenting candidate search (13.09), applicant review
 * (13.08) with a message thread and interview scheduling per accepted
 * applicant (13.11/13.13) grouped as a talent pipeline board by
 * stage (13.12), employer registration (13.01), the owner
 * verification request (13.02) and, for admin-and-above roles, team
 * permissions with member invitations (13.15) and the employer audit history (13.16)
 * — candidate results carry a reference, status, stage and
 * consent-gated skills only, never name, photo or contact details,
 * and messages carry a mine flag only, never a sender identity.
 * While the
 * flag is off the dashboard query refuses with 403 and only the honest
 * unavailable state renders; no posting form is reachable.
 */
import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Briefcase,
  Building2,
  Download,
  History,
  MailPlus,
  MessageSquare,
  Search,
  ShieldCheck,
  SquareKanban,
  Users,
} from 'lucide-react';
import { ApiError, apiBlob, apiParsed } from '@/lib/api';
import {
  parseRecruiterAnalytics,
  parseRecruiterAuditHistory,
  parseRecruiterApplicants,
  parseRecruiterCandidateMatches,
  parseRecruiterInvitationCreated,
  parseRecruiterDashboard,
  parseRecruiterEmployerCreated,
  parseRecruiterEmployerProfile,
  parseRecruiterMessageSent,
  parseRecruiterMessages,
  parseRecruiterPipelineMove,
  parseRecruiterPostingAction,
  parseRecruiterPostingCreated,
  parseRecruiterPostingEdited,
  parseRecruiterPostings,
  parseRecruiterMyInvitations,
  parseRecruiterTeamInvitationSaved,
  parseRecruiterTeamInvitations,
  parseRecruiterTeamMemberRemoved,
  parseRecruiterTeamMemberSaved,
  parseRecruiterTeamMembers,
  parseRecruiterVerificationRequested,
  type RecruiterAnalytics,
  type RecruiterApplicants,
  type RecruiterCandidateMatches,
  type RecruiterDashboard,
  type RecruiterPostings,
  type RecruiterTeamMembers,
} from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { groupApplicantsByPipelineStage } from '@/lib/recruiter-pipeline';
import { ownerKey, useOwner } from '@/lib/session';
import InterviewSchedules from './interview-schedules';
import { EmptyState, ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './recruiter-dashboard.module.css';

type Employer = RecruiterDashboard['employers'][number];
type LocaleKey = Parameters<typeof localizedText>[1];

const statusKeys: Array<[keyof Employer['postingsByStatus'], LocaleKey]> = [
  ['draft', 'recruiterStatusDraft'],
  ['pendingApproval', 'recruiterStatusPendingApproval'],
  ['published', 'recruiterStatusPublished'],
  ['paused', 'recruiterStatusPaused'],
  ['expired', 'recruiterStatusExpired'],
  ['rejected', 'recruiterStatusRejected'],
];

const verificationKeys: Record<Employer['verificationStatus'], LocaleKey> = {
  unverified: 'recruiterVerificationUnverified',
  pending: 'recruiterVerificationPending',
  verified: 'recruiterVerificationVerified',
  rejected: 'recruiterVerificationRejected',
  suspended: 'recruiterVerificationSuspended',
};

const roleKeys: Record<Employer['teamRole'], LocaleKey> = {
  viewer: 'recruiterRoleViewer',
  recruiter: 'recruiterRoleRecruiter',
  admin: 'recruiterRoleAdmin',
  owner: 'recruiterRoleOwner',
};

const stageKeys: Array<[keyof RecruiterAnalytics['byStage'], LocaleKey]> = [
  ['sourced', 'recruiterStageSourced'],
  ['invited', 'recruiterStageInvited'],
  ['screening', 'recruiterStageScreening'],
  ['interview', 'recruiterStageInterview'],
  ['offer', 'recruiterStageOffer'],
  ['hired', 'recruiterStageHired'],
  ['rejected', 'recruiterStageRejected'],
  ['withdrawn', 'recruiterStageWithdrawn'],
];

/**
 * Pipeline summary (13.14) for one employer: aggregate stage counts and
 * the hired share only. An unknown share (empty pipeline) is shown as
 * not enough data, never 0%. Rendered only for recruiter-and-above team
 * roles; the API enforces the same permission server-side.
 */
function EmployerAnalytics({ employerId }: { employerId: string }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-analytics', employerId),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/analytics?employerId=${encodeURIComponent(employerId)}`,
        parseRecruiterAnalytics,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });

  return (
    <>
      <h3>
        <BarChart3 size={16} aria-hidden="true" /> {t('recruiterAnalyticsTitle')}
      </h3>
      {query.isPending && <LoadingState variant="inline" message={t('recruiterAnalyticsTitle')} />}
      {query.error && <p className={styles.muted}>{t('recruiterAnalyticsLoadError')}</p>}
      {query.data && (
        <>
          <p className={styles.muted}>
            {localizedValue(locale, 'recruiterAnalyticsTotal', String(query.data.total))}
            {' · '}
            {t('recruiterAnalyticsHireRate')}:{' '}
            {query.data.hireRate === null
              ? t('recruiterAnalyticsUnknown')
              : `${Math.round(query.data.hireRate * 100)}%`}
          </p>
          <ul className={styles.list}>
            {stageKeys.map(([stage, labelKey]) => (
              <li key={stage} className={styles.row}>
                <span>{t(labelKey)}</span>
                <strong>{query.data.byStage[stage]}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

type Posting = RecruiterPostings['items'][number];
type PostingAction = 'submit' | 'approve' | 'reject' | 'pause' | 'resume' | 'expire';

const postingStatusKeys: Record<Posting['status'], LocaleKey> = {
  draft: 'recruiterStatusDraft',
  pending_approval: 'recruiterStatusPendingApproval',
  published: 'recruiterStatusPublished',
  paused: 'recruiterStatusPaused',
  expired: 'recruiterStatusExpired',
  rejected: 'recruiterStatusRejected',
};

const postingActionKeys: Record<PostingAction, LocaleKey> = {
  submit: 'recruiterPostingActionSubmit',
  approve: 'recruiterPostingActionApprove',
  reject: 'recruiterPostingActionReject',
  pause: 'recruiterPostingActionPause',
  resume: 'recruiterPostingActionResume',
  expire: 'recruiterPostingActionExpire',
};

/**
 * Lifecycle actions offered per status, mirroring the server transition
 * table. Field editing (13.07) is the separate form below, offered only
 * for the statuses the server allows editing: draft, rejected and
 * paused. Saving a rejected or paused posting returns it to draft.
 */
const postingActionsByStatus: Record<Posting['status'], PostingAction[]> = {
  draft: ['submit'],
  pending_approval: ['approve', 'reject'],
  published: ['pause', 'expire'],
  paused: ['resume', 'expire'],
  expired: [],
  rejected: [],
};

const editableStatuses: ReadonlySet<Posting['status']> = new Set(['draft', 'rejected', 'paused']);

type CandidateMatch = RecruiterCandidateMatches['items'][number];

function skillList(value: string): string[] {
  return value
    .split(',')
    .map((skill) => skill.trim())
    .filter((skill) => skill.length > 0)
    .slice(0, 30);
}

/**
 * Consenting candidate search (13.09) for one employer, through the
 * existing match route. Only candidates who agreed to be discoverable
 * are ranked, and each result shows a candidate reference, the match
 * score and matched/missing skills only — the response carries no
 * name, photo or contact details to show. Rendered only for
 * recruiter-and-above roles; an unverified employer sees why search is
 * unavailable instead of a form that would fail. The API enforces
 * verified employer plus candidates:search server-side regardless.
 */
function EmployerCandidateSearch({ employer }: { employer: Employer }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const [requiredSkills, setRequiredSkills] = useState('');
  const [preferredSkills, setPreferredSkills] = useState('');
  const [invited, setInvited] = useState<ReadonlySet<string>>(new Set());
  const invite = useMutation({
    mutationFn: (candidateId: string) =>
      apiParsed('/recruiter/invitations', parseRecruiterInvitationCreated, {
        method: 'POST',
        body: JSON.stringify({ employerId: employer.id, candidateId }),
      }),
    onSuccess: (_data, candidateId) => setInvited((current) => new Set(current).add(candidateId)),
  });
  const search = useMutation({
    mutationFn: (input: { requiredSkills: string[]; preferredSkills: string[] }) =>
      apiParsed('/recruiter/candidates/match', parseRecruiterCandidateMatches, {
        method: 'POST',
        body: JSON.stringify({
          employerId: employer.id,
          requiredSkills: input.requiredSkills,
          ...(input.preferredSkills.length > 0 ? { preferredSkills: input.preferredSkills } : {}),
        }),
      }),
  });
  const requiredId = `candidate-required-${employer.id}`;
  const preferredId = `candidate-preferred-${employer.id}`;
  const skillsOrNone = (skills: string[]) =>
    skills.length > 0 ? skills.join(', ') : t('recruiterCandidateNone');

  return (
    <>
      <h3>
        <Search size={16} aria-hidden="true" /> {t('recruiterCandidateSearchTitle')}
      </h3>
      <p className={styles.muted}>{t('recruiterCandidateSearchIntro')}</p>
      {employer.verificationStatus !== 'verified' ? (
        <p className={styles.muted}>{t('recruiterCandidateSearchNeedsVerified')}</p>
      ) : (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            const required = skillList(requiredSkills);
            if (required.length > 0)
              search.mutate({
                requiredSkills: required,
                preferredSkills: skillList(preferredSkills),
              });
          }}
        >
          <div className={styles.field}>
            <label htmlFor={requiredId}>{t('recruiterCandidateRequiredSkills')}</label>
            <input
              id={requiredId}
              required
              value={requiredSkills}
              onChange={(event) => setRequiredSkills(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={preferredId}>{t('recruiterCandidatePreferredSkills')}</label>
            <input
              id={preferredId}
              value={preferredSkills}
              onChange={(event) => setPreferredSkills(event.target.value)}
            />
          </div>
          <div className={styles.actions}>
            <button
              type="submit"
              disabled={search.isPending || skillList(requiredSkills).length === 0}
            >
              {t('recruiterCandidateSearchSubmit')}
            </button>
          </div>
        </form>
      )}
      {search.isPending && (
        <LoadingState variant="inline" message={t('recruiterCandidateSearchTitle')} />
      )}
      {search.error && <NoticeState tone="alert" message={t('recruiterCandidateSearchError')} />}
      {invite.error && <NoticeState tone="alert" message={t('recruiterCandidateInviteError')} />}
      {search.data && search.data.items.length === 0 && (
        <p className={styles.muted}>{t('recruiterCandidateSearchEmpty')}</p>
      )}
      {search.data && search.data.items.length > 0 && (
        <ul className={styles.list}>
          {search.data.items.map((match: CandidateMatch) => (
            <li key={match.candidateId} className={styles.posting}>
              <div className={styles.row}>
                <span className={styles.reference}>
                  {t('recruiterCandidateReference')}: {match.candidateId}
                </span>
                <span className={styles.badge}>
                  {localizedValue(locale, 'recruiterCandidateScore', String(match.scorePercent))}
                </span>
              </div>
              <p className={styles.muted}>
                {t('recruiterCandidateMatched')}: {skillsOrNone(match.matchedRequired)}
              </p>
              <p className={styles.muted}>
                {t('recruiterCandidateMissing')}: {skillsOrNone(match.missingRequired)}
              </p>
              <p className={styles.muted}>
                {t('recruiterCandidateMatchedPreferred')}: {skillsOrNone(match.matchedPreferred)}
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  disabled={invite.isPending || invited.has(match.candidateId)}
                  onClick={() => invite.mutate(match.candidateId)}
                >
                  <MailPlus size={16} aria-hidden="true" />{' '}
                  {invited.has(match.candidateId)
                    ? t('recruiterCandidateInvited')
                    : t('recruiterCandidateInvite')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * Job creation/drafts (13.05), approval/publishing (13.06) and posting
 * field editing (13.07) for one employer. The list is
 * membership-scoped; creating, acting and editing need a
 * recruiter-and-above role, and approving additionally needs a verified
 * employer, an admin-and-above role and a submitter who is not the
 * caller (four-eyes). The API enforces every rule server-side; the
 * disabled approve button and its note only explain it. Nothing here
 * invents postings: a 403 shows the load error, and a failed save keeps
 * the typed draft so it can be retried.
 */
function EmployerPostings({ employer }: { employer: Employer }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editExpires, setEditExpires] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const canWrite = employer.teamRole !== 'viewer';
  const canPublish = employer.teamRole === 'admin' || employer.teamRole === 'owner';
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-postings', employer.id),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/postings`,
        parseRecruiterPostings,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: ownerKey(owner, 'recruiter-postings', employer.id),
    });
    await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'recruiter-dashboard') });
  };
  const create = useMutation({
    mutationFn: (input: { title: string; description: string }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/postings`,
        parseRecruiterPostingCreated,
        { method: 'POST', body: JSON.stringify(input) },
      ),
    onSuccess: async () => {
      setTitle('');
      setDescription('');
      setFailed(false);
      setNotice(t('recruiterPostingCreated'));
      await refresh();
    },
    onError: () => {
      setNotice(null);
      setFailed(true);
    },
  });
  const act = useMutation({
    mutationFn: (input: { postingId: string; action: PostingAction }) =>
      apiParsed(
        `/recruiter/postings/${encodeURIComponent(input.postingId)}/action`,
        parseRecruiterPostingAction,
        { method: 'POST', body: JSON.stringify({ action: input.action }) },
      ),
    onSuccess: async () => {
      setFailed(false);
      setNotice(t('recruiterPostingUpdated'));
      await refresh();
    },
    onError: () => {
      setNotice(null);
      setFailed(true);
    },
  });
  const edit = useMutation({
    mutationFn: (input: {
      postingId: string;
      title: string;
      description: string;
      expiresAt: string | null;
    }) =>
      apiParsed(
        `/recruiter/postings/${encodeURIComponent(input.postingId)}`,
        parseRecruiterPostingEdited,
        {
          method: 'PATCH',
          body: JSON.stringify({
            title: input.title,
            description: input.description,
            expiresAt: input.expiresAt,
          }),
        },
      ),
    onSuccess: async () => {
      setEditingId(null);
      setFailed(false);
      setNotice(t('recruiterPostingUpdated'));
      await refresh();
    },
    onError: () => {
      // Keep the edit form open with the typed values so it can be retried.
      setNotice(null);
      setFailed(true);
    },
  });
  const startEdit = (posting: Posting) => {
    setEditingId(posting.id);
    setEditTitle(posting.title);
    setEditDescription(posting.description);
    setEditExpires(posting.expiresAt ? posting.expiresAt.slice(0, 10) : '');
    setFailed(false);
  };
  const pending = create.isPending || act.isPending || edit.isPending;
  const titleId = `posting-title-${employer.id}`;
  const descriptionId = `posting-description-${employer.id}`;

  return (
    <>
      <h3>
        <Briefcase size={16} aria-hidden="true" /> {t('recruiterPostingsTitle')}
      </h3>
      <p className={styles.muted}>{t('recruiterPostingsIntro')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      {failed && <NoticeState tone="alert" message={t('recruiterPostingSaveError')} />}
      {query.isPending && <LoadingState variant="inline" message={t('recruiterPostingsTitle')} />}
      {query.error && <p className={styles.muted}>{t('recruiterPostingsLoadError')}</p>}
      {query.data && query.data.items.length === 0 && (
        <p className={styles.muted}>{t('recruiterPostingsEmpty')}</p>
      )}
      {query.data && query.data.items.length > 0 && (
        <ul className={styles.list}>
          {query.data.items.map((posting) => {
            const approveBlocked =
              posting.submittedBySelf || !canPublish || employer.verificationStatus !== 'verified';
            return (
              <li key={posting.id} className={styles.posting}>
                <div className={styles.row}>
                  <strong>{posting.title}</strong>
                  <span className={styles.badge}>{t(postingStatusKeys[posting.status])}</span>
                </div>
                {posting.description && <p className={styles.description}>{posting.description}</p>}
                {posting.status === 'pending_approval' && posting.submittedBySelf && (
                  <p className={styles.muted}>{t('recruiterPostingFourEyes')}</p>
                )}
                {posting.status === 'pending_approval' &&
                  !posting.submittedBySelf &&
                  (!canPublish || employer.verificationStatus !== 'verified') && (
                    <p className={styles.muted}>{t('recruiterPostingPublishNeedsVerified')}</p>
                  )}
                {canWrite &&
                  editingId !== posting.id &&
                  (postingActionsByStatus[posting.status].length > 0 ||
                    editableStatuses.has(posting.status)) && (
                    <div className={styles.actions}>
                      {postingActionsByStatus[posting.status].map((action) => (
                        <button
                          key={action}
                          type="button"
                          aria-label={t(postingActionKeys[action]) + ': ' + posting.title}
                          disabled={pending || (action === 'approve' && approveBlocked)}
                          onClick={() => act.mutate({ postingId: posting.id, action })}
                        >
                          {t(postingActionKeys[action])}
                        </button>
                      ))}
                      {editableStatuses.has(posting.status) && (
                        <button
                          type="button"
                          aria-label={t('recruiterPostingActionEdit') + ': ' + posting.title}
                          disabled={pending}
                          onClick={() => startEdit(posting)}
                        >
                          {t('recruiterPostingActionEdit')}
                        </button>
                      )}
                    </div>
                  )}
                {canWrite && editingId === posting.id && (
                  <form
                    className={styles.form}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (editTitle.trim())
                        edit.mutate({
                          postingId: posting.id,
                          title: editTitle.trim(),
                          description: editDescription.trim(),
                          expiresAt: editExpires
                            ? new Date(`${editExpires}T23:59:59`).toISOString()
                            : null,
                        });
                    }}
                  >
                    {posting.status !== 'draft' && (
                      <p className={styles.muted}>{t('recruiterPostingEditReturnsDraft')}</p>
                    )}
                    <div className={styles.field}>
                      <label htmlFor={`edit-title-${posting.id}`}>
                        {t('recruiterPostingTitleLabel')}
                      </label>
                      <input
                        id={`edit-title-${posting.id}`}
                        maxLength={200}
                        required
                        value={editTitle}
                        onChange={(event) => setEditTitle(event.target.value)}
                      />
                    </div>
                    <div className={styles.field}>
                      <label htmlFor={`edit-description-${posting.id}`}>
                        {t('recruiterPostingDescriptionLabel')}
                      </label>
                      <textarea
                        id={`edit-description-${posting.id}`}
                        maxLength={20000}
                        rows={4}
                        value={editDescription}
                        onChange={(event) => setEditDescription(event.target.value)}
                      />
                    </div>
                    <div className={styles.field}>
                      <label htmlFor={`edit-expires-${posting.id}`}>
                        {t('recruiterPostingExpiresLabel')}
                      </label>
                      <input
                        id={`edit-expires-${posting.id}`}
                        type="date"
                        value={editExpires}
                        onChange={(event) => setEditExpires(event.target.value)}
                      />
                    </div>
                    <div className={styles.actions}>
                      <button type="submit" disabled={pending || editTitle.trim().length === 0}>
                        {t('recruiterPostingEditSave')}
                      </button>
                      <button type="button" disabled={pending} onClick={() => setEditingId(null)}>
                        {t('recruiterPostingEditCancel')}
                      </button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canWrite ? (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (title.trim())
              create.mutate({ title: title.trim(), description: description.trim() });
          }}
        >
          <div className={styles.field}>
            <label htmlFor={titleId}>{t('recruiterPostingTitleLabel')}</label>
            <input
              id={titleId}
              maxLength={200}
              required
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={descriptionId}>{t('recruiterPostingDescriptionLabel')}</label>
            <textarea
              id={descriptionId}
              maxLength={20000}
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className={styles.actions}>
            <button type="submit" disabled={pending || title.trim().length === 0}>
              {t('recruiterPostingCreate')}
            </button>
          </div>
        </form>
      ) : (
        <p className={styles.muted}>{t('recruiterPostingReadOnly')}</p>
      )}
    </>
  );
}

type Applicant = RecruiterApplicants['items'][number];
type PipelineStage = Applicant['pipelineStage'];
type PipelineMoveStage = 'interview' | 'offer' | 'hired' | 'rejected';

const stageLabelKeys: Record<PipelineStage, LocaleKey> = {
  sourced: 'recruiterStageSourced',
  invited: 'recruiterStageInvited',
  screening: 'recruiterStageScreening',
  interview: 'recruiterStageInterview',
  offer: 'recruiterStageOffer',
  hired: 'recruiterStageHired',
  rejected: 'recruiterStageRejected',
  withdrawn: 'recruiterStageWithdrawn',
};

const invitationStatusKeys: Record<Applicant['status'], LocaleKey> = {
  sent: 'recruiterInvitationStatusSent',
  accepted: 'recruiterInvitationStatusAccepted',
  declined: 'recruiterInvitationStatusDeclined',
  withdrawn: 'recruiterInvitationStatusWithdrawn',
  expired: 'recruiterInvitationStatusExpired',
};

/**
 * Legal next stages for an accepted invitation, mirroring the server
 * pipeline transition table: screening -> interview -> offer -> hired,
 * with rejected reachable from screening, interview and offer. No
 * other move is offered, and the API re-validates every move.
 */
const nextStagesByStage: Partial<Record<PipelineStage, PipelineMoveStage[]>> = {
  screening: ['interview', 'rejected'],
  interview: ['offer', 'rejected'],
  offer: ['hired', 'rejected'],
};

/**
 * Message thread (13.11) for one accepted applicant, employer side.
 * Messages carry a mine flag only — the candidate is never identified
 * by name, photo or contact details. Rendered only for accepted
 * invitations, matching the API; the candidate side is /invitations.
 */
function ApplicantMessageThread({ applicant }: { applicant: Applicant }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-messages', applicant.id),
    enabled: open && !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/invitations/${encodeURIComponent(applicant.id)}/messages`,
        parseRecruiterMessages,
        { signal },
      ),
    retry: false,
  });
  const send = useMutation({
    mutationFn: () =>
      apiParsed(
        `/recruiter/invitations/${encodeURIComponent(applicant.id)}/messages`,
        parseRecruiterMessageSent,
        { method: 'POST', body: JSON.stringify({ body: draft.trim() }) },
      ),
    onSuccess: () => {
      setDraft('');
      void queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'recruiter-messages', applicant.id),
      });
    },
  });
  if (applicant.status !== 'accepted') return null;
  return (
    <div>
      <div className={styles.actions}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={
            t(open ? 'recruiterThreadClose' : 'recruiterThreadOpen') + ': ' + applicant.candidateId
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
                  <strong>{t(item.mine ? 'recruiterThreadMine' : 'recruiterThreadTheirs')}</strong>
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
              <label htmlFor={`recruiter-thread-${applicant.id}`}>
                {t('recruiterThreadLabel')}
              </label>
              <textarea
                id={`recruiter-thread-${applicant.id}`}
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

/**
 * Applicant review (13.08) for one employer: its invitations with the
 * candidate reference, invitation status, pipeline stage and skills
 * shown only while the candidate's recorded consent is discoverable —
 * a withdrawn or unrecorded consent hides skills behind an honest
 * note. Accepted invitations can move to the legal next pipeline
 * stages through the existing pipeline route. Rendered only for
 * recruiter-and-above roles; the API enforces candidates:search
 * server-side regardless. No name, photo or contact field exists in
 * the response to render.
 */
function EmployerApplicants({ employer }: { employer: Employer }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-applicants', employer.id),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/applicants`,
        parseRecruiterApplicants,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const move = useMutation({
    mutationFn: (input: { invitationId: string; stage: PipelineMoveStage }) =>
      apiParsed(
        `/recruiter/invitations/${encodeURIComponent(input.invitationId)}/pipeline`,
        parseRecruiterPipelineMove,
        { method: 'POST', body: JSON.stringify({ stage: input.stage }) },
      ),
    onSuccess: async () => {
      setFailed(false);
      setNotice(t('recruiterApplicantUpdated'));
      await queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'recruiter-applicants', employer.id),
      });
      await queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'recruiter-analytics', employer.id),
      });
    },
    onError: () => {
      setNotice(null);
      setFailed(true);
    },
  });

  return (
    <>
      <h3>
        <SquareKanban size={16} aria-hidden="true" /> {t('recruiterPipelineTitle')}
      </h3>
      <p className={styles.muted}>{t('recruiterPipelineIntro')}</p>
      <p className={styles.muted}>{t('recruiterApplicantsIntro')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      {failed && <NoticeState tone="alert" message={t('recruiterApplicantSaveError')} />}
      {query.isPending && <LoadingState variant="inline" message={t('recruiterApplicantsTitle')} />}
      {query.error && <p className={styles.muted}>{t('recruiterApplicantsLoadError')}</p>}
      {query.data && query.data.items.length === 0 && (
        <p className={styles.muted}>{t('recruiterApplicantsEmpty')}</p>
      )}
      {query.data &&
        groupApplicantsByPipelineStage(query.data.items).map((group) => (
          <section key={group.stage} aria-label={t(stageLabelKeys[group.stage])}>
            <h4 className={styles.stageHeading}>
              {t(stageLabelKeys[group.stage])}
              {' · '}
              {localizedValue(
                locale,
                'recruiterPipelineStageCount',
                String(group.applicants.length),
              )}
            </h4>
            <ul className={styles.list}>
              {group.applicants.map((applicant) => {
                const nextStages =
                  applicant.status === 'accepted'
                    ? (nextStagesByStage[applicant.pipelineStage] ?? [])
                    : [];
                return (
                  <li key={applicant.id} className={styles.posting}>
                    <div className={styles.row}>
                      <span className={styles.reference}>
                        {t('recruiterCandidateReference')}: {applicant.candidateId}
                      </span>
                      <span className={styles.badge}>
                        {t(invitationStatusKeys[applicant.status])}
                      </span>
                    </div>
                    <p className={styles.muted}>
                      {t('recruiterApplicantStatus')}: {t(invitationStatusKeys[applicant.status])}
                      {' · '}
                      {t('recruiterApplicantStage')}: {t(stageLabelKeys[applicant.pipelineStage])}
                    </p>
                    {applicant.consentState === 'discoverable' ? (
                      <p className={styles.muted}>
                        {t('recruiterApplicantSkills')}:{' '}
                        {applicant.skills.length > 0
                          ? applicant.skills.join(', ')
                          : t('recruiterCandidateNone')}
                      </p>
                    ) : (
                      <p className={styles.muted}>
                        {t(
                          applicant.consentState === 'withdrawn'
                            ? 'recruiterApplicantConsentWithdrawn'
                            : 'recruiterApplicantConsentNotRecorded',
                        )}
                      </p>
                    )}
                    {nextStages.length > 0 && (
                      <div className={styles.actions}>
                        {nextStages.map((stage) => (
                          <button
                            key={stage}
                            type="button"
                            aria-label={
                              localizedValue(
                                locale,
                                'recruiterApplicantMoveTo',
                                t(stageLabelKeys[stage]),
                              ) +
                              ': ' +
                              applicant.candidateId
                            }
                            disabled={move.isPending}
                            onClick={() => move.mutate({ invitationId: applicant.id, stage })}
                          >
                            {localizedValue(
                              locale,
                              'recruiterApplicantMoveTo',
                              t(stageLabelKeys[stage]),
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                    <ApplicantMessageThread applicant={applicant} />
                    {applicant.status === 'accepted' && (
                      <InterviewSchedules
                        invitationId={applicant.id}
                        mode="employer"
                        contextLabel={applicant.candidateId}
                        canPropose={
                          employer.verificationStatus === 'verified' &&
                          (applicant.pipelineStage === 'screening' ||
                            applicant.pipelineStage === 'interview')
                        }
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
    </>
  );
}

/**
 * Employer audit history (13.16) for one employer: newest recorded
 * changes first, action and allowlisted state only. Rendered only for
 * admin-and-above roles, mirroring the server audit:read permission;
 * no actor, candidate or member identifier exists in the response to
 * render.
 */
function EmployerAuditHistory({ employer }: { employer: Employer }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const query = useInfiniteQuery({
    queryKey: ownerKey(owner, 'recruiter-audit', employer.id),
    enabled: !!owner,
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/audit${
          pageParam ? `?before=${encodeURIComponent(pageParam)}` : ''
        }`,
        parseRecruiterAuditHistory,
        { signal },
      ),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const [exportFailed, setExportFailed] = useState(false);
  const exportAudit = useMutation({
    mutationFn: async () => {
      const blob = await apiBlob(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/audit/export`,
      );
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = 'careerscope-employer-audit.csv';
      link.click();
      URL.revokeObjectURL(url);
    },
    onSuccess: () => setExportFailed(false),
    onError: () => setExportFailed(true),
  });
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-IN' : locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  const stateSummary = (state: Record<string, string | string[]>) =>
    Object.entries(state)
      .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`)
      .join(' · ');

  return (
    <>
      <h3>
        <History size={16} aria-hidden="true" /> {t('recruiterAuditTitle')}
      </h3>
      <p className={styles.muted}>{t('recruiterAuditIntro')}</p>
      {query.isPending && <LoadingState variant="inline" message={t('recruiterAuditTitle')} />}
      {query.error && <p className={styles.muted}>{t('recruiterAuditLoadError')}</p>}
      {query.data && items.length === 0 && (
        <p className={styles.muted}>{t('recruiterAuditEmpty')}</p>
      )}
      {items.length > 0 && (
        <ul className={styles.list}>
          {items.map((item) => (
            <li key={item.id} className={styles.row}>
              <span className={styles.reference}>
                <strong>{item.action}</strong>
                {stateSummary(item.state) ? ` · ${stateSummary(item.state)}` : ''}
              </span>
              <span className={styles.muted}>{formatDate(item.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.actions}>
        <button type="button" disabled={exportAudit.isPending} onClick={() => exportAudit.mutate()}>
          <Download size={16} aria-hidden="true" /> {t('recruiterAuditExport')}
        </button>
      </div>
      {exportFailed && <NoticeState tone="alert" message={t('recruiterAuditExportError')} />}
      {query.hasNextPage && (
        <button
          type="button"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('recruiterAuditLoadMore')}
        </button>
      )}
    </>
  );
}

/**
 * Company profile (13.03) for one employer: description, industry,
 * headquarters and website, visible to members only — there is no
 * public company page. Admin and owner roles can edit it (the API
 * requires team:manage); viewer and recruiter roles see a read-only
 * note. The website renders as a link only when it is an https URL,
 * which the API enforces on save.
 */
function EmployerProfile({ employer }: { employer: Employer }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState('');
  const [industry, setIndustry] = useState('');
  const [headquarters, setHeadquarters] = useState('');
  const [website, setWebsite] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const canEdit = employer.teamRole === 'admin' || employer.teamRole === 'owner';
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-profile', employer.id),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/profile`,
        parseRecruiterEmployerProfile,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const save = useMutation({
    mutationFn: (input: {
      description: string;
      industry: string | null;
      headquarters: string | null;
      website: string | null;
    }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/profile`,
        parseRecruiterEmployerProfile,
        { method: 'PATCH', body: JSON.stringify(input) },
      ),
    onSuccess: async () => {
      setEditing(false);
      setFailed(false);
      setNotice(t('recruiterProfileSaved'));
      await queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'recruiter-profile', employer.id),
      });
    },
    onError: () => {
      // Keep the edit form open with the typed values so it can be retried.
      setNotice(null);
      setFailed(true);
    },
  });
  const startEdit = () => {
    if (!query.data) return;
    setDescription(query.data.description);
    setIndustry(query.data.industry ?? '');
    setHeadquarters(query.data.headquarters ?? '');
    setWebsite(query.data.website ?? '');
    setFailed(false);
    setEditing(true);
  };
  const profile = query.data;

  return (
    <>
      <h3>
        <Building2 size={16} aria-hidden="true" /> {t('recruiterProfileTitle')}
      </h3>
      <p className={styles.muted}>{t('recruiterProfileIntro')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      {failed && <NoticeState tone="alert" message={t('recruiterProfileSaveError')} />}
      {query.isPending && <LoadingState variant="inline" message={t('recruiterProfileTitle')} />}
      {query.error && <p className={styles.muted}>{t('recruiterProfileLoadError')}</p>}
      {profile && !editing && (
        <>
          <p className={styles.description}>
            {profile.description ? profile.description : t('recruiterProfileNotSet')}
          </p>
          <dl className={styles.meta}>
            <div>
              <dt>{t('recruiterProfileIndustryLabel')}</dt>
              <dd>{profile.industry ?? t('recruiterProfileNotSet')}</dd>
            </div>
            <div>
              <dt>{t('recruiterProfileHeadquartersLabel')}</dt>
              <dd>{profile.headquarters ?? t('recruiterProfileNotSet')}</dd>
            </div>
            <div>
              <dt>{t('recruiterProfileWebsiteLabel')}</dt>
              <dd>
                {profile.website && profile.website.startsWith('https://') ? (
                  <a href={profile.website} target="_blank" rel="noreferrer">
                    {profile.website}
                  </a>
                ) : (
                  t('recruiterProfileNotSet')
                )}
              </dd>
            </div>
          </dl>
          {canEdit ? (
            <div className={styles.actions}>
              <button type="button" disabled={save.isPending} onClick={startEdit}>
                {t('recruiterProfileEdit')}
              </button>
            </div>
          ) : (
            <p className={styles.muted}>{t('recruiterProfileReadOnly')}</p>
          )}
        </>
      )}
      {profile && editing && canEdit && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({
              description: description.trim(),
              industry: industry.trim() ? industry.trim() : null,
              headquarters: headquarters.trim() ? headquarters.trim() : null,
              website: website.trim() ? website.trim() : null,
            });
          }}
        >
          <div className={styles.field}>
            <label htmlFor={`profile-description-${employer.id}`}>
              {t('recruiterProfileDescriptionLabel')}
            </label>
            <textarea
              id={`profile-description-${employer.id}`}
              maxLength={2000}
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`profile-industry-${employer.id}`}>
              {t('recruiterProfileIndustryLabel')}
            </label>
            <input
              id={`profile-industry-${employer.id}`}
              maxLength={120}
              value={industry}
              onChange={(event) => setIndustry(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`profile-headquarters-${employer.id}`}>
              {t('recruiterProfileHeadquartersLabel')}
            </label>
            <input
              id={`profile-headquarters-${employer.id}`}
              maxLength={200}
              value={headquarters}
              onChange={(event) => setHeadquarters(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`profile-website-${employer.id}`}>
              {t('recruiterProfileWebsiteLabel')}
            </label>
            <input
              id={`profile-website-${employer.id}`}
              maxLength={500}
              inputMode="url"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </div>
          <div className={styles.actions}>
            <button type="submit" disabled={save.isPending}>
              {t('recruiterProfileSave')}
            </button>
            <button type="button" disabled={save.isPending} onClick={() => setEditing(false)}>
              {t('recruiterProfileCancel')}
            </button>
          </div>
        </form>
      )}
    </>
  );
}

type TeamMember = RecruiterTeamMembers['items'][number];
type TeamRole = TeamMember['teamRole'];

/**
 * Team permissions (13.15) for one employer, through the existing
 * members routes. Rendered only for admin-and-above roles, mirroring
 * the server team:manage permission; the owner role is offered only
 * when the actor is an owner, and an admin gets no controls on an
 * owner member, mirroring the server owner-role rules. Members are
 * user references and roles only — no name, photo or contact field
 * exists in the response to render — and adding a member sends no
 * invitation or message. Server refusals are shown honestly by
 * status: a duplicate or full team and the last-owner guard are 409,
 * an unknown user or member is 404, and owner-role changes by a
 * non-owner are 403.
 */
function EmployerTeam({ employer }: { employer: Employer }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [newUserId, setNewUserId] = useState('');
  const [newRole, setNewRole] = useState<TeamRole>('viewer');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<LocaleKey | null>(null);
  const actorIsOwner = employer.teamRole === 'owner';
  const offerableRoles: TeamRole[] = actorIsOwner
    ? ['viewer', 'recruiter', 'admin', 'owner']
    : ['viewer', 'recruiter', 'admin'];
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-team', employer.id),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/members`,
        parseRecruiterTeamMembers,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: ownerKey(owner, 'recruiter-team', employer.id),
    });
    await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'recruiter-dashboard') });
  };
  const fail = (operation: 'add' | 'change' | 'remove') => (error: unknown) => {
    setNotice(null);
    if (error instanceof ApiError && error.status === 409)
      setErrorKey(
        operation === 'add' ? 'recruiterTeamErrorDuplicate' : 'recruiterTeamErrorLastOwner',
      );
    else if (error instanceof ApiError && error.status === 404)
      setErrorKey('recruiterTeamErrorNotFound');
    else if (error instanceof ApiError && error.status === 403)
      setErrorKey('recruiterTeamErrorForbidden');
    else setErrorKey('recruiterTeamErrorGeneric');
  };
  const succeed = async (messageKey: LocaleKey) => {
    setErrorKey(null);
    setNotice(t(messageKey));
    await refresh();
  };
  const add = useMutation({
    mutationFn: (input: { userId: string; teamRole: TeamRole }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/members`,
        parseRecruiterTeamMemberSaved,
        { method: 'POST', body: JSON.stringify(input) },
      ),
    onSuccess: async () => {
      setNewUserId('');
      setNewRole('viewer');
      await succeed('recruiterTeamAdded');
    },
    onError: fail('add'),
  });
  const change = useMutation({
    mutationFn: (input: { userId: string; teamRole: TeamRole }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/members/${encodeURIComponent(input.userId)}`,
        parseRecruiterTeamMemberSaved,
        { method: 'PATCH', body: JSON.stringify({ teamRole: input.teamRole }) },
      ),
    onSuccess: () => succeed('recruiterTeamUpdated'),
    onError: fail('change'),
  });
  const remove = useMutation({
    mutationFn: (userId: string) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/members/${encodeURIComponent(userId)}`,
        parseRecruiterTeamMemberRemoved,
        { method: 'DELETE' },
      ),
    onSuccess: () => succeed('recruiterTeamRemoved'),
    onError: fail('remove'),
  });
  const invitations = useQuery({
    queryKey: ownerKey(owner, 'recruiter-team-invitations', employer.id),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/member-invitations`,
        parseRecruiterTeamInvitations,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const invite = useMutation({
    mutationFn: (input: { userId: string; teamRole: TeamRole }) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/member-invitations`,
        parseRecruiterTeamInvitationSaved,
        { method: 'POST', body: JSON.stringify(input) },
      ),
    onSuccess: async () => {
      setNewUserId('');
      setNewRole('viewer');
      await queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'recruiter-team-invitations', employer.id),
      });
      await succeed('recruiterTeamInvited');
    },
    onError: fail('add'),
  });
  const revokeInvite = useMutation({
    mutationFn: (invitationId: string) =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/member-invitations/${encodeURIComponent(invitationId)}`,
        parseRecruiterTeamInvitationSaved,
        { method: 'DELETE' },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'recruiter-team-invitations', employer.id),
      });
      await succeed('recruiterTeamInvitationRevokedNotice');
    },
    onError: fail('change'),
  });
  const pending =
    add.isPending ||
    change.isPending ||
    remove.isPending ||
    invite.isPending ||
    revokeInvite.isPending;
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-IN' : locale, {
      dateStyle: 'medium',
    }).format(new Date(value));

  return (
    <>
      <h3>
        <Users size={16} aria-hidden="true" /> {t('recruiterTeamTitle')}
      </h3>
      <p className={styles.muted}>{t('recruiterTeamIntro')}</p>
      {!actorIsOwner && <p className={styles.muted}>{t('recruiterTeamOwnerOnlyNote')}</p>}
      {notice && <NoticeState tone="status" message={notice} />}
      {errorKey && <NoticeState tone="alert" message={t(errorKey)} />}
      {query.isPending && <LoadingState variant="inline" message={t('recruiterTeamTitle')} />}
      {query.error && <p className={styles.muted}>{t('recruiterTeamLoadError')}</p>}
      {query.data && query.data.items.length === 0 && (
        <p className={styles.muted}>{t('recruiterTeamEmpty')}</p>
      )}
      {query.data && query.data.items.length > 0 && (
        <ul className={styles.list}>
          {query.data.items.map((member) => (
            <TeamMemberRow
              key={`${member.userId}-${member.teamRole}`}
              employer={employer}
              member={member}
              offerableRoles={offerableRoles}
              actorIsOwner={actorIsOwner}
              pending={pending}
              joinedLabel={formatDate(member.createdAt)}
              onChange={(teamRole) => change.mutate({ userId: member.userId, teamRole })}
              onRemove={() => remove.mutate(member.userId)}
            />
          ))}
        </ul>
      )}
      {query.data && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (newUserId.trim()) add.mutate({ userId: newUserId.trim(), teamRole: newRole });
          }}
        >
          <div className={styles.field}>
            <label htmlFor={`team-add-user-${employer.id}`}>{t('recruiterTeamAddUserLabel')}</label>
            <input
              id={`team-add-user-${employer.id}`}
              maxLength={64}
              required
              value={newUserId}
              onChange={(event) => setNewUserId(event.target.value)}
            />
            <p className={styles.muted}>{t('recruiterTeamAddHelp')}</p>
          </div>
          <div className={styles.field}>
            <label htmlFor={`team-add-role-${employer.id}`}>{t('recruiterTeamRoleLabel')}</label>
            <select
              id={`team-add-role-${employer.id}`}
              value={newRole}
              onChange={(event) => setNewRole(event.target.value as TeamRole)}
            >
              {offerableRoles.map((role) => (
                <option key={role} value={role}>
                  {t(roleKeys[role])}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.actions}>
            <button type="submit" disabled={pending || newUserId.trim().length === 0}>
              {t('recruiterTeamAddSubmit')}
            </button>
            <button
              type="button"
              disabled={pending || newUserId.trim().length === 0}
              onClick={() => invite.mutate({ userId: newUserId.trim(), teamRole: newRole })}
            >
              {t('recruiterTeamInviteSubmit')}
            </button>
          </div>
        </form>
      )}
      <h4>{t('recruiterTeamInvitationsTitle')}</h4>
      {invitations.data && invitations.data.items.length === 0 && (
        <p className={styles.muted}>{t('recruiterTeamInvitationsEmpty')}</p>
      )}
      {invitations.data && invitations.data.items.length > 0 && (
        <ul className={styles.list}>
          {invitations.data.items.map((invitation) => (
            <li key={invitation.id} className={styles.row}>
              <span>
                {t('recruiterTeamMemberReference')}: {invitation.userId}
              </span>
              <span className={styles.badge}>{t(roleKeys[invitation.teamRole])}</span>
              <span className={styles.badge}>
                {t(
                  invitation.status === 'pending'
                    ? 'recruiterTeamInvitationPending'
                    : invitation.status === 'accepted'
                      ? 'recruiterTeamInvitationAccepted'
                      : invitation.status === 'declined'
                        ? 'recruiterTeamInvitationDeclined'
                        : invitation.status === 'revoked'
                          ? 'recruiterTeamInvitationRevoked'
                          : 'recruiterTeamInvitationExpired',
                )}
              </span>
              <span className={styles.muted}>
                {t('recruiterTeamInvitationExpires')}: {formatDate(invitation.expiresAt)}
              </span>
              {invitation.status === 'pending' &&
                (actorIsOwner || invitation.teamRole !== 'owner') && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => revokeInvite.mutate(invitation.id)}
                  >
                    {t('recruiterTeamInvitationRevoke')}
                  </button>
                )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function TeamMemberRow({
  employer,
  member,
  offerableRoles,
  actorIsOwner,
  pending,
  joinedLabel,
  onChange,
  onRemove,
}: {
  employer: Employer;
  member: TeamMember;
  offerableRoles: TeamRole[];
  actorIsOwner: boolean;
  pending: boolean;
  joinedLabel: string;
  onChange: (teamRole: TeamRole) => void;
  onRemove: () => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const [selectedRole, setSelectedRole] = useState<TeamRole>(member.teamRole);
  // An admin gets no controls on an owner member, mirroring the server.
  const controllable = actorIsOwner || member.teamRole !== 'owner';
  const roleId = `team-role-${employer.id}-${member.userId}`;
  return (
    <li className={styles.posting}>
      <div className={styles.row}>
        <span className={styles.reference}>
          {t('recruiterTeamMemberReference')}: {member.userId}
        </span>
        <span className={styles.badge}>{t(roleKeys[member.teamRole])}</span>
      </div>
      <p className={styles.muted}>
        {t('recruiterTeamMemberRole')}: {t(roleKeys[member.teamRole])}
        {' · '}
        {t('recruiterTeamJoined')}: {joinedLabel}
      </p>
      {controllable && (
        <>
          <div className={styles.field}>
            <label htmlFor={roleId}>{t('recruiterTeamRoleLabel')}</label>
            <select
              id={roleId}
              value={selectedRole}
              onChange={(event) => setSelectedRole(event.target.value as TeamRole)}
            >
              {offerableRoles.map((role) => (
                <option key={role} value={role}>
                  {t(roleKeys[role])}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              aria-label={t('recruiterTeamChangeRole') + ': ' + member.userId}
              disabled={pending || selectedRole === member.teamRole}
              onClick={() => onChange(selectedRole)}
            >
              {t('recruiterTeamChangeRole')}
            </button>
            <button
              type="button"
              aria-label={t('recruiterTeamRemove') + ': ' + member.userId}
              disabled={pending}
              onClick={() => {
                if (window.confirm(t('recruiterTeamRemoveConfirm'))) onRemove();
              }}
            >
              {t('recruiterTeamRemove')}
            </button>
          </div>
        </>
      )}
    </li>
  );
}

/**
 * Employer registration (13.01): creates an employer the caller owns
 * through the existing create route. It starts unverified and nothing
 * is published; the notice says verification review is still pending.
 * Rendered only after the dashboard query succeeded, so while the
 * portal flag is off the form is unreachable.
 */
function RegisterEmployer() {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const create = useMutation({
    mutationFn: (input: { name: string; domain: string }) =>
      apiParsed('/recruiter/employers', parseRecruiterEmployerCreated, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      setName('');
      setDomain('');
      setFailed(false);
      setNotice(t('recruiterRegisterCreated'));
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'recruiter-dashboard') });
    },
    onError: () => {
      setNotice(null);
      setFailed(true);
    },
  });
  return (
    <section className={styles.card} aria-label={t('recruiterRegisterTitle')}>
      <h2>
        <Building2 size={20} aria-hidden="true" /> {t('recruiterRegisterTitle')}
      </h2>
      <p className={styles.muted}>{t('recruiterRegisterIntro')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      {failed && <NoticeState tone="alert" message={t('recruiterRegisterError')} />}
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() && domain.trim())
            create.mutate({ name: name.trim(), domain: domain.trim() });
        }}
      >
        <div className={styles.field}>
          <label htmlFor="recruiter-register-name">{t('recruiterRegisterNameLabel')}</label>
          <input
            id="recruiter-register-name"
            maxLength={200}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="recruiter-register-domain">{t('recruiterRegisterDomainLabel')}</label>
          <input
            id="recruiter-register-domain"
            maxLength={253}
            required
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
          />
        </div>
        <div className={styles.actions}>
          <button
            type="submit"
            disabled={create.isPending || !name.trim() || domain.trim().length < 3}
          >
            {t('recruiterRegisterSubmit')}
          </button>
        </div>
      </form>
    </section>
  );
}

/**
 * Verification request (13.02), employer side: only the owner
 * (employer:manage server-side) may ask for review, and only from
 * unverified, rejected or suspended. The request stays pending until
 * an administrator decides; no identity documents are collected.
 */
function EmployerVerificationRequest({ employer }: { employer: Employer }) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useMutation({
    mutationFn: () =>
      apiParsed(
        `/recruiter/employers/${encodeURIComponent(employer.id)}/verification-request`,
        parseRecruiterVerificationRequested,
        { method: 'POST', body: JSON.stringify({}) },
      ),
    onSuccess: async () => {
      setFailed(false);
      setNotice(t('recruiterVerificationRequested'));
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'recruiter-dashboard') });
    },
    onError: () => {
      setNotice(null);
      setFailed(true);
    },
  });
  if (
    employer.teamRole !== 'owner' ||
    !['unverified', 'rejected', 'suspended'].includes(employer.verificationStatus)
  )
    return notice ? <NoticeState tone="status" message={notice} /> : null;
  return (
    <>
      <p className={styles.muted}>{t('recruiterVerificationRequestIntro')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      {failed && <NoticeState tone="alert" message={t('recruiterVerificationRequestError')} />}
      <div className={styles.actions}>
        <button type="button" disabled={request.isPending} onClick={() => request.mutate()}>
          <ShieldCheck size={16} aria-hidden="true" /> {t('recruiterVerificationRequest')}
        </button>
      </div>
    </>
  );
}

/**
 * Invitations addressed to the signed-in account (13.15). Accepting is
 * what creates membership; declining is terminal. Rendered only when the
 * portal is enabled and at least one pending invitation exists.
 */
function MyTeamInvitations() {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-my-invitations'),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed('/recruiter/member-invitations', parseRecruiterMyInvitations, { signal }),
    retry: (failureCount, err) =>
      !(err instanceof ApiError && err.status === 403) && failureCount < 1,
  });
  const respond = useMutation({
    mutationFn: (input: { id: string; decision: 'accept' | 'decline' }) =>
      apiParsed(
        `/recruiter/member-invitations/${encodeURIComponent(input.id)}/respond`,
        parseRecruiterTeamInvitationSaved,
        { method: 'POST', body: JSON.stringify({ decision: input.decision }) },
      ),
    onSuccess: async (_data, input) => {
      setError(false);
      setNotice(
        t(
          input.decision === 'accept'
            ? 'recruiterInvitationAcceptedNotice'
            : 'recruiterInvitationDeclinedNotice',
        ),
      );
      await queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'recruiter-my-invitations'),
      });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'recruiter-dashboard') });
    },
    onError: () => {
      setNotice(null);
      setError(true);
    },
  });
  if (!query.data || query.data.items.length === 0)
    return notice ? <NoticeState tone="status" message={notice} /> : null;
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-IN' : locale, {
      dateStyle: 'medium',
    }).format(new Date(value));
  return (
    <section className={styles.card} aria-label={t('recruiterMyInvitationsTitle')}>
      <h2>
        <Users size={20} aria-hidden="true" /> {t('recruiterMyInvitationsTitle')}
      </h2>
      <p className={styles.muted}>{t('recruiterMyInvitationsIntro')}</p>
      {notice && <NoticeState tone="status" message={notice} />}
      {error && <NoticeState tone="alert" message={t('recruiterTeamErrorGeneric')} />}
      <ul className={styles.list}>
        {query.data.items.map((invitation) => (
          <li key={invitation.id} className={styles.row}>
            <span>{invitation.employerName}</span>
            <span className={styles.badge}>{t(roleKeys[invitation.teamRole])}</span>
            <span className={styles.muted}>
              {t('recruiterTeamInvitationExpires')}: {formatDate(invitation.expiresAt)}
            </span>
            <button
              type="button"
              disabled={respond.isPending}
              onClick={() => respond.mutate({ id: invitation.id, decision: 'accept' })}
            >
              {t('recruiterInvitationAccept')}
            </button>
            <button
              type="button"
              disabled={respond.isPending}
              onClick={() => respond.mutate({ id: invitation.id, decision: 'decline' })}
            >
              {t('recruiterInvitationDecline')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function RecruiterDashboard() {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-dashboard'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/recruiter/dashboard', parseRecruiterDashboard, { signal }),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const unavailable = query.error instanceof ApiError && query.error.status === 403;

  return (
    <div className={styles.page} lang={locale}>
      <header>
        <h1>{t('recruiterTitle')}</h1>
        <p className={styles.intro}>{t('recruiterIntro')}</p>
      </header>
      {query.isPending && <LoadingState variant="inline" message={t('recruiterTitle')} />}
      {query.error && (
        <ErrorState
          title={unavailable ? t('recruiterUnavailableTitle') : t('recruiterLoadError')}
          message={unavailable ? t('recruiterUnavailableBody') : t('recruiterLoadError')}
          onRetry={() => void query.refetch()}
          retryLabel={t('retry')}
        />
      )}
      {query.data && <MyTeamInvitations />}
      {query.data && <RegisterEmployer />}
      {query.data && query.data.employers.length === 0 && (
        <EmptyState
          reason="nothing-yet"
          icon={Building2}
          title={t('recruiterTitle')}
          description={t('recruiterEmpty')}
        />
      )}
      {query.data && query.data.employers.length > 0 && (
        <div className={styles.grid}>
          {query.data.employers.map((employer) => (
            <section key={employer.id} className={styles.card} aria-label={employer.name}>
              <div className={styles.row}>
                <h2>
                  <Building2 size={20} aria-hidden="true" /> {employer.name}
                </h2>
                <span className={styles.badge}>
                  {localizedValue(locale, 'recruiterTotalPostings', String(employer.totalPostings))}
                </span>
              </div>
              <p className={styles.muted}>{employer.domain}</p>
              <dl className={styles.meta}>
                <div>
                  <dt>{t('recruiterVerification')}</dt>
                  <dd>{t(verificationKeys[employer.verificationStatus])}</dd>
                </div>
                <div>
                  <dt>{t('recruiterTeamRole')}</dt>
                  <dd>{t(roleKeys[employer.teamRole])}</dd>
                </div>
              </dl>
              <EmployerVerificationRequest employer={employer} />
              <h3>{t('recruiterPostingsByStatus')}</h3>
              <ul className={styles.list}>
                {statusKeys.map(([status, labelKey]) => (
                  <li key={status} className={styles.row}>
                    <span>{t(labelKey)}</span>
                    <strong>{employer.postingsByStatus[status]}</strong>
                  </li>
                ))}
              </ul>
              <EmployerProfile employer={employer} />
              {(employer.teamRole === 'admin' || employer.teamRole === 'owner') && (
                <EmployerTeam employer={employer} />
              )}
              {(employer.teamRole === 'admin' || employer.teamRole === 'owner') && (
                <EmployerAuditHistory employer={employer} />
              )}
              <EmployerPostings employer={employer} />
              {employer.teamRole !== 'viewer' && <EmployerApplicants employer={employer} />}
              {employer.teamRole !== 'viewer' && <EmployerCandidateSearch employer={employer} />}
              {employer.teamRole !== 'viewer' && <EmployerAnalytics employerId={employer.id} />}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

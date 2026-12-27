'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  Bookmark,
  CalendarClock,
  ClipboardCheck,
  ExternalLink,
  FileText,
  History as HistoryIcon,
  LoaderCircle,
  MailCheck,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { apiParsed, offersDiscardAndReload } from '../lib/api';
import {
  parseBulkArchiveLeads,
  parseApplicationStageCreated,
  parseApplicationStageRemoved,
  parseApplicationStages,
  parseLead,
  parseLeadByJob,
  parseLeadHistoryPage,
  parseLeadPage,
  parseLeadStatusProposal,
  parseLeadStatusProposalDecision,
  parseLeadStatusProposals,
  parsePossibleDuplicates,
  parseResumeList,
  type Lead,
  type LeadStatusProposal,
  type WithdrawalReason,
} from '../lib/api-schemas';
import { panelState, saveJobIconError, shouldSyncSelection } from '../lib/dashboard-state';
import { leadTrustEvidence } from '../lib/lead-trust';
import { stageEmailTemplate } from '../lib/email-templates';
import { useOwner, ownerKey } from '../lib/session';
import {
  interfaceLocaleTag,
  localizedErrorDetail,
  localizedText,
  localizedValue,
  localizedValues,
  useInterfaceLocale,
  type InterfaceLocale,
} from '../lib/locale';
import MatchEvidence from './match-evidence';
import InterviewOrganizer from './interview-organizer';
import InterviewDrawer from './interview-drawer';
import { EmptyState, ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './saved-leads.module.css';

// The real, complete backend status pipeline (packages/core/src/leads.ts:
// leadStatusSchema) — every one of these six must stay reachable in the UI.
// Collapsing them down to just "Saved"/"Archived" (as an earlier version of
// this page did) hides four real states a lead can genuinely be in.
function statusLabel(locale: InterfaceLocale, status: Lead['status']): string {
  return localizedText(
    locale,
    (
      {
        saved: 'leadStatusSaved',
        applied: 'leadStatusApplied',
        interviewing: 'leadStatusInterviewing',
        offer: 'leadStatusOffer',
        rejected: 'leadStatusRejected',
        withdrawn: 'leadStatusWithdrawn',
        archived: 'leadStatusArchived',
      } as const
    )[status],
  );
}

const WITHDRAWAL_REASONS: readonly WithdrawalReason[] = [
  'accepted_other_offer',
  'role_not_fit',
  'compensation',
  'location_or_remote',
  'process_too_slow',
  'no_longer_interested',
  'other',
];

function withdrawalReasonLabel(locale: InterfaceLocale, reason: WithdrawalReason): string {
  return localizedText(
    locale,
    (
      {
        accepted_other_offer: 'withdrawalReasonAcceptedOtherOffer',
        role_not_fit: 'withdrawalReasonRoleNotFit',
        compensation: 'withdrawalReasonCompensation',
        location_or_remote: 'withdrawalReasonLocationOrRemote',
        process_too_slow: 'withdrawalReasonProcessTooSlow',
        no_longer_interested: 'withdrawalReasonNoLongerInterested',
        other: 'withdrawalReasonOther',
      } as const
    )[reason],
  );
}

const SOURCE_NAMES: Record<string, string> = {
  remoteok: 'Remote OK',
  himalayas: 'Himalayas',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  workable: 'Workable',
};

function sourceName(locale: InterfaceLocale, source: string): string {
  return source === 'manual'
    ? localizedText(locale, 'manualLeadSource')
    : (SOURCE_NAMES[source] ?? source);
}

// Real-file-type label only — CareerScope has no stored filename, so a
// fabricated one is never shown (Visual Designer spec, 2026-09-23).
function resumeKind(locale: InterfaceLocale, contentType: string | undefined): string {
  if (!contentType) return localizedText(locale, 'savedLeadResume');
  if (contentType.includes('pdf')) return localizedText(locale, 'savedLeadResumePdf');
  if (contentType.includes('word') || contentType.includes('officedocument'))
    return localizedText(locale, 'savedLeadResumeDocx');
  return localizedText(locale, 'savedLeadResume');
}

function absoluteDate(iso: string, localeTag: string): string {
  return new Date(iso).toLocaleString(localeTag, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Honest liveness wording (6.06): live means only that the link responded,
// never that applications are open; stale means not found; unknown means
// the check could not confirm either way.
function applicationLinkCheckLabel(locale: InterfaceLocale, record: Lead): string {
  if (!record.livenessCheckedAt) return localizedText(locale, 'linkCheckNotChecked');
  switch (record.livenessStatus) {
    case 'live':
      return localizedText(locale, 'linkCheckLive');
    case 'stale':
      return localizedText(locale, 'linkCheckStale');
    case 'unknown':
      return localizedText(locale, 'linkCheckUnknown');
  }
}

function parseLeadTags(value: string): string[] {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

// The two real screens this component now serves (CS-19's shortlist and
// CS-50's honest Applications v1) each show a different, non-overlapping
// subset of the same six real statuses - never all six in both places,
// which would make "Applications" just a relabelled copy of "Saved".
const SCOPE_STATUSES = {
  saved: ['saved', 'archived'],
  applications: ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'],
} satisfies Record<'saved' | 'applications', Lead['status'][]>;

export function SaveJob({
  jobId,
  csrf,
  onOpen,
  iconOnly = false,
}: {
  jobId: string;
  csrf: string;
  onOpen: (id: string) => void;
  // CS-38/Lovable visual parity: a compact icon-only presentation for a
  // small card corner (Dashboard's recommended-job cards), reusing the exact
  // same real save/undo mutations below rather than a second, fake local
  // bookmark state. The full labelled button remains the default (Jobs page
  // detail panel) — this is a presentation change, not new domain behavior.
  iconOnly?: boolean;
}) {
  const locale = useInterfaceLocale();
  const cache = useQueryClient();
  const owner = useOwner();
  const existing = useQuery({
    queryKey: ownerKey(owner, 'lead-by-job', jobId),
    queryFn: ({ signal }) => apiParsed(`/leads/by-job/${jobId}`, parseLeadByJob, { signal }),
    enabled: Boolean(jobId),
    staleTime: 30_000,
  });
  const save = useMutation({
    mutationFn: () =>
      apiParsed('/leads', parseLead, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ jobId }),
      }),
    onSuccess: (lead) => {
      cache.setQueryData(ownerKey(owner, 'lead', lead.id), lead);
      void cache.invalidateQueries({ queryKey: ['leads'] });
    },
  });
  // A real, immediate undo for a save just made in this same interaction —
  // not a fake "Saved!" toast with nothing behind it. Uses the same status
  // endpoint the lead editor uses; there is no separate delete endpoint, and
  // archiving is the correct real equivalent of "never mind" for a lead the
  // owner never opened. CS-19: "immediate confirmation and an undo".
  const undo = useMutation({
    mutationFn: (lead: Lead) =>
      apiParsed(`/leads/${lead.id}`, parseLead, {
        method: 'PUT',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ revision: lead.revision, notes: lead.notes, status: 'archived' }),
      }),
    onSuccess: (lead) => {
      cache.setQueryData(ownerKey(owner, 'lead', lead.id), lead);
      void cache.invalidateQueries({ queryKey: ['leads'] });
    },
  });
  const hydratedLead = save.data ?? existing.data?.lead ?? null;
  const justSaved = save.data && !undo.data && save.data.status === 'saved';
  const currentStatus = hydratedLead ? (undo.data ?? hydratedLead).status : null;
  if (iconOnly) {
    // Compact variant: a single toggle-styled icon button. Undo is still a
    // real action (not omitted) - once saved, the same control becomes an
    // "unsave" (archive) button rather than opening a separate confirmation,
    // since a small card corner has no room for a second control.
    const label = localizedText(
      locale,
      save.isPending || existing.isPending
        ? 'saveJobSaving'
        : !hydratedLead
          ? 'saveJobLabel'
          : currentStatus === 'archived'
            ? 'saveJobRemovedOpen'
            : 'saveJobSavedRemove',
    );
    // The compact control must surface the same failures as the labelled
    // one: without this, a failed saved-state check read as "not saved"
    // and a failed save/undo read as a click that did nothing.
    const iconError = saveJobIconError({
      existingError: existing.isError,
      hasLead: Boolean(hydratedLead),
      saveError: Boolean(save.error),
      undoError: Boolean(undo.error),
    });
    const iconErrorText =
      iconError === 'state'
        ? localizedText(locale, 'saveJobStateError')
        : iconError === 'save'
          ? localizedText(locale, 'saveJobError')
          : iconError === 'undo'
            ? localizedText(locale, 'saveJobUndoError')
            : null;
    const retryIconError = () => {
      if (iconError === 'state') void existing.refetch();
      else if (iconError === 'save') save.mutate();
      else if (iconError === 'undo' && hydratedLead) undo.mutate(hydratedLead);
    };
    return (
      <span className="save-job-icon-wrap" lang={locale}>
        <button
          type="button"
          className="save-job-icon"
          aria-label={label}
          title={label}
          aria-pressed={currentStatus === 'saved'}
          disabled={save.isPending || undo.isPending || existing.isPending}
          onClick={() => {
            if (!hydratedLead) save.mutate();
            else if (currentStatus === 'saved') undo.mutate(hydratedLead);
            else onOpen(hydratedLead.id);
          }}
        >
          {save.isPending || undo.isPending || existing.isPending ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Bookmark size={16} fill={currentStatus === 'saved' ? 'currentColor' : 'none'} />
          )}
        </button>
        {iconErrorText && (
          <NoticeState as="span" tone="alert" className="save-job-icon-error">
            {iconErrorText}{' '}
            <button type="button" className="save-undo" onClick={retryIconError}>
              {localizedText(locale, 'retry')}
            </button>
          </NoticeState>
        )}
      </span>
    );
  }
  return (
    <div className="save-job" lang={locale}>
      <button
        type="button"
        onClick={() => (hydratedLead ? onOpen(hydratedLead.id) : save.mutate())}
        disabled={save.isPending || existing.isPending}
      >
        {save.isPending || existing.isPending ? (
          <LoaderCircle size={16} className="spin" />
        ) : (
          <Bookmark size={16} />
        )}
        {localizedText(
          locale,
          hydratedLead
            ? (undo.data ?? hydratedLead).status === 'archived'
              ? 'saveJobOpenArchived'
              : 'saveJobOpenSaved'
            : 'saveJobButton',
        )}
      </button>
      {justSaved && (
        <button
          type="button"
          className="save-undo"
          disabled={undo.isPending}
          onClick={() => undo.mutate(hydratedLead!)}
        >
          {localizedText(locale, 'saveJobSavedUndo')}
        </button>
      )}
      {undo.data?.status === 'archived' && (
        <NoticeState as="span" tone="status">
          {localizedText(locale, 'saveJobUndone')}
        </NoticeState>
      )}
      {existing.isError && !hydratedLead && (
        <ErrorState
          variant="inline"
          what={localizedText(locale, 'saveJobStateError')}
          detail={localizedText(locale, 'saveJobStateError')}
          action={
            <button type="button" onClick={() => void existing.refetch()}>
              {localizedText(locale, 'retry')}
            </button>
          }
        />
      )}
      {save.error && (
        <ErrorState
          variant="inline"
          what={localizedText(locale, 'saveJobError')}
          detail={localizedErrorDetail(locale, save.error) ?? localizedText(locale, 'saveJobError')}
        />
      )}
      {undo.error && (
        <ErrorState
          variant="inline"
          what={localizedText(locale, 'saveJobUndoError')}
          detail={
            localizedErrorDetail(locale, undo.error) ?? localizedText(locale, 'saveJobUndoError')
          }
        />
      )}
    </div>
  );
}

/**
 * Custom application stages (9.05): owner-defined labels over the built-in
 * status. Creating/deleting stages and assigning this lead never changes
 * the built-in status or application evidence.
 */
function CustomStageControl({ record, csrf }: { record: Lead; csrf: string }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const cache = useQueryClient();
  const [name, setName] = useState('');
  const stages = useQuery({
    queryKey: ownerKey(owner, 'application-stages'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/application-stages', parseApplicationStages, { signal }),
    retry: 1,
  });
  const refresh = async () => {
    await cache.invalidateQueries({ queryKey: ownerKey(owner, 'application-stages') });
    await cache.invalidateQueries({ queryKey: ownerKey(owner, 'lead', record.id) });
    await cache.invalidateQueries({ queryKey: ['leads'] });
  };
  const create = useMutation({
    mutationFn: (stageName: string) =>
      apiParsed('/application-stages', parseApplicationStageCreated, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ name: stageName }),
      }),
    onSuccess: async () => {
      setName('');
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (stageId: string) =>
      apiParsed(`/application-stages/${stageId}`, parseApplicationStageRemoved, {
        method: 'DELETE',
        headers: { 'x-csrf-token': csrf },
      }),
    onSuccess: refresh,
  });
  const assign = useMutation({
    mutationFn: (customStageId: string | null) =>
      apiParsed(`/leads/${record.id}/custom-stage`, parseLead, {
        method: 'PUT',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ customStageId }),
      }),
    onSuccess: async (lead) => {
      cache.setQueryData(ownerKey(owner, 'lead', record.id), lead);
      await refresh();
    },
  });
  const pending = create.isPending || remove.isPending || assign.isPending;
  const failed = create.isError || remove.isError || assign.isError;
  return (
    <section className={styles.card} aria-label={t('customStagesTitle')}>
      <h2>{t('customStagesTitle')}</h2>
      <p className={styles.muted}>{t('customStagesIntro')}</p>
      {panelState([stages]) === 'error' && (
        <ErrorState
          variant="inline"
          what={t('customStageLoadError')}
          detail={t('customStageLoadError')}
          action={
            <button type="button" onClick={() => void stages.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      <div className={styles.field}>
        <label htmlFor={`custom-stage-${record.id}`}>{t('customStageAssignLabel')}</label>
        <select
          id={`custom-stage-${record.id}`}
          value={record.customStageId ?? ''}
          disabled={pending || !stages.data}
          onChange={(event) => assign.mutate(event.target.value || null)}
        >
          <option value="">{t('customStageNone')}</option>
          {(stages.data?.items ?? []).map((stage) => (
            <option key={stage.id} value={stage.id}>
              {stage.name} ({stage.leadCount})
            </option>
          ))}
        </select>
      </div>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <div className={styles.field}>
          <label htmlFor={`custom-stage-name-${record.id}`}>{t('customStageNameLabel')}</label>
          <input
            id={`custom-stage-name-${record.id}`}
            maxLength={40}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className={styles.actions}>
          <button type="submit" className={styles.btnSecondary} disabled={pending || !name.trim()}>
            {t('customStageCreate')}
          </button>
        </div>
      </form>
      {(stages.data?.items ?? []).length > 0 && (
        <ul className={styles.list}>
          {(stages.data?.items ?? []).map((stage) => (
            <li key={stage.id} className={styles.row}>
              <span className={styles.badge}>{stage.name}</span>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={pending}
                onClick={() => remove.mutate(stage.id)}
              >
                {t('customStageDelete')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {failed && <NoticeState tone="alert" message={t('customStageError')} />}
    </section>
  );
}

function EmailTemplateSection({ record }: { record: Lead }) {
  const locale = useInterfaceLocale();
  const [copied, setCopied] = useState(false);
  const template = stageEmailTemplate(record.status, record.data.title, record.data.company);
  const text = `Subject: ${template.subject}\n\n${template.body}`;
  return (
    <section
      className={`${styles.card} ${styles.emailTemplate}`}
      lang={locale}
      aria-label={localizedText(locale, 'emailTemplateHeading')}
    >
      <h2>{localizedText(locale, 'emailTemplateHeading')}</h2>
      <p>{localizedText(locale, 'emailTemplateNote')}</p>
      <pre className={styles.emailTemplateText}>{text}</pre>
      <button
        type="button"
        className={styles.btnSecondary}
        onClick={() => {
          void navigator.clipboard
            .writeText(text)
            .then(() => setCopied(true))
            .catch(() => setCopied(false));
        }}
      >
        {localizedText(locale, copied ? 'emailTemplateCopied' : 'emailTemplateCopy')}
      </button>
    </section>
  );
}

function LeadEditor({
  record,
  csrf,
  onDirty,
  onStatus,
  allowedStatuses,
}: {
  record: Lead;
  csrf: string;
  onDirty: (dirty: boolean) => void;
  onStatus: (status: Lead['status']) => void;
  // CS-50 / Independent Reviewer finding 1, 2026-09-23: the status editor
  // must not be able to move a lead into the *other* screen's status space
  // out from under the scope the owner is currently looking at - it always
  // included the record's own current status too, so a lead already outside
  // `allowedStatuses` (reached some other way) never becomes an unselectable
  // value.
  allowedStatuses: readonly Lead['status'][];
}) {
  const locale = useInterfaceLocale();
  const localeTag = interfaceLocaleTag(locale);
  const cache = useQueryClient();
  // CS-61: owner-scoped query keys. Present exactly when authenticated.
  const owner = useOwner();
  const [notes, setNotes] = useState(record.notes);
  const [tagsText, setTagsText] = useState(record.tags.join(', '));
  const [applicationEvidenceOpen, setApplicationEvidenceOpen] = useState(false);
  const [applicationMethod, setApplicationMethod] = useState(() =>
    localizedText(locale, 'savedLeadMethodDefault'),
  );
  const [appliedAtLocal, setAppliedAtLocal] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [confirmation, setConfirmation] = useState<'unknown' | 'received' | 'not_received'>(
    'unknown',
  );
  const [evidenceSource, setEvidenceSource] = useState('');
  const [confidence, setConfidence] = useState<'unknown' | 'low' | 'medium' | 'high'>('unknown');
  const [acknowledgementOpen, setAcknowledgementOpen] = useState(false);
  const [withdrawalOpen, setWithdrawalOpen] = useState(false);
  const [withdrawalReason, setWithdrawalReason] = useState<WithdrawalReason>(
    record.withdrawal?.reason ?? 'no_longer_interested',
  );
  const [withdrawalNoteText, setWithdrawalNoteText] = useState(record.withdrawal?.note ?? '');
  const [interviewDrawerOpen, setInterviewDrawerOpen] = useState(false);
  const [acknowledgementReceivedAtLocal, setAcknowledgementReceivedAtLocal] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [acknowledgementSource, setAcknowledgementSource] = useState('');
  const [acknowledgementReference, setAcknowledgementReference] = useState('');
  const save = useMutation({
    mutationFn: (input: {
      status: Lead['status'];
      applicationEvidence?: NonNullable<Lead['applicationEvidence']>;
      withdrawal?: NonNullable<Lead['withdrawal']>;
      tags?: string[];
    }) =>
      apiParsed(`/leads/${record.id}`, parseLead, {
        method: 'PUT',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ revision: record.revision, notes, ...input }),
      }),
    onSuccess: (lead) => {
      onDirty(false);
      onStatus(lead.status);
      setApplicationEvidenceOpen(false);
      setWithdrawalOpen(false);
      cache.setQueryData(ownerKey(owner, 'lead', record.id), lead);
      void cache.invalidateQueries({ queryKey: ['leads'] });
      void cache.invalidateQueries({ queryKey: ownerKey(owner, 'lead-history', record.id) });
    },
  });
  // 9.09: candidate records an acknowledgement they received; the API
  // refuses saved/archived leads, so the form is only offered for
  // application statuses below.
  const recordAcknowledgement = useMutation({
    mutationFn: (input: { receivedAt: string; source: string; reference: string | null }) =>
      apiParsed(`/leads/${record.id}/acknowledgement`, parseLead, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify(input),
      }),
    onSuccess: (lead) => {
      setAcknowledgementOpen(false);
      setAcknowledgementSource('');
      setAcknowledgementReference('');
      cache.setQueryData(ownerKey(owner, 'lead', record.id), lead);
      void cache.invalidateQueries({ queryKey: ['leads'] });
    },
  });
  // 12.16: paste application email text, review the suggested status, and
  // explicitly approve or reject it. The pasted text is sent once for
  // classification and cleared from the form; it is never stored.
  const [pastedText, setPastedText] = useState('');
  const [proposalNotice, setProposalNotice] = useState<string | null>(null);
  const statusProposals = useQuery({
    queryKey: ownerKey(owner, 'lead-status-proposals', record.id),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(`/leads/${record.id}/status-proposals`, parseLeadStatusProposals, { signal }),
    retry: 1,
  });
  const pendingProposal: LeadStatusProposal | undefined = statusProposals.data?.items.find(
    (item) => item.state === 'pending',
  );
  const createProposal = useMutation({
    mutationFn: (text: string) =>
      apiParsed(`/leads/${record.id}/status-proposals`, parseLeadStatusProposal, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ text }),
      }),
    onSuccess: () => {
      setPastedText('');
      setProposalNotice(null);
      void cache.invalidateQueries({
        queryKey: ownerKey(owner, 'lead-status-proposals', record.id),
      });
    },
  });
  const decideProposal = useMutation({
    mutationFn: (input: { proposalId: string; decision: 'approve' | 'reject' }) =>
      apiParsed(
        `/leads/${record.id}/status-proposals/${input.proposalId}/decision`,
        parseLeadStatusProposalDecision,
        {
          method: 'POST',
          headers: { 'x-csrf-token': csrf },
          body: JSON.stringify({ decision: input.decision }),
        },
      ),
    onSuccess: (result) => {
      setProposalNotice(
        localizedText(
          locale,
          result.proposal.state === 'approved'
            ? 'statusProposalApproved'
            : 'statusProposalRejected',
        ),
      );
      if (result.proposal.state === 'approved') onStatus(result.lead.status);
      cache.setQueryData(ownerKey(owner, 'lead', record.id), result.lead);
      void cache.invalidateQueries({ queryKey: ['leads'] });
      void cache.invalidateQueries({
        queryKey: ownerKey(owner, 'lead-status-proposals', record.id),
      });
      void cache.invalidateQueries({ queryKey: ownerKey(owner, 'lead-history', record.id) });
    },
  });
  const reload = useMutation({
    mutationFn: () => apiParsed(`/leads/${record.id}`, parseLead),
    onSuccess: (lead) => {
      onDirty(false);
      setNotes(lead.notes);
      setTagsText(lead.tags.join(', '));
      save.reset();
      cache.setQueryData(ownerKey(owner, 'lead', record.id), lead);
    },
  });
  const history = useInfiniteQuery({
    queryKey: ownerKey(owner, 'lead-history', record.id),
    // CS-61: MANDATORY. Without this the query can run before the session
    // resolves, building `[name, undefined, ...]` - which merges every owner
    // back into one bucket and looks owner-scoped in the source.
    enabled: !!owner,
    initialPageParam: null as number | null,
    queryFn: ({ pageParam, signal }) =>
      apiParsed(
        `/leads/${record.id}/history${pageParam ? `?before=${pageParam}` : ''}`,
        parseLeadHistoryPage,
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
    retry: 1,
  });
  // A real resume, if one exists — never a fabricated "Resume v3" or a
  // cover-letter/portfolio placeholder (Visual Designer spec, 2026-09-23).
  const resumes = useQuery({
    queryKey: ownerKey(owner, 'resumes'),
    // CS-61: MANDATORY. Without this the query can run before the session
    // resolves, building `[name, undefined, ...]` - which merges every owner
    // back into one bucket and looks owner-scoped in the source.
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/resumes', parseResumeList, { signal }),
    retry: 1,
  });
  const latestResume = resumes.data?.items.find((item) => item.status === 'parsed');
  const possibleDuplicates = useQuery({
    queryKey: ownerKey(owner, 'lead-possible-duplicates', record.id),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(`/leads/${record.id}/possible-duplicates`, parsePossibleDuplicates, { signal }),
    retry: 1,
  });
  const historyEntries = history.data?.pages.flatMap((page) => page.items) ?? [];
  const [showAllHistory, setShowAllHistory] = useState(false);
  const visibleHistory = showAllHistory ? historyEntries : historyEntries.slice(0, 6);
  const pending = save.isPending || reload.isPending;
  const changedTags = tagsText === record.tags.join(', ') ? {} : { tags: parseLeadTags(tagsText) };
  const links = record.data.sourceLinks?.length
    ? record.data.sourceLinks
    : [{ source: record.data.source, url: record.data.sourceUrl }];
  const postingHref = links[0]?.url ?? record.data.applyUrl;
  // Same trust evidence the search view shows (9.03), derived offline from
  // the lead's recorded links so click-through is never evidence-free.
  const trust = leadTrustEvidence(record.data);
  return (
    <article aria-label={localizedText(locale, 'savedLeadDetailsLabel')} lang={locale}>
      <header className={styles.header}>
        <div className={styles.headerMain}>
          <span className={styles.companyTile} aria-hidden="true">
            {record.data.company.charAt(0).toUpperCase()}
          </span>
          <div className={styles.headerText}>
            <h1>{record.data.title}</h1>
            <p className={styles.company}>{record.data.company}</p>
            <div className={styles.metaRow}>
              <span>
                {record.data.location || localizedText(locale, 'savedLeadLocationNotProvided')}
              </span>
              <span>{sourceName(locale, record.data.source)}</span>
              {record.data.postedAt && (
                <span>
                  {localizedValue(
                    locale,
                    'savedLeadPostedOn',
                    absoluteDate(record.data.postedAt, localeTag),
                  )}
                </span>
              )}
            </div>
            {historyEntries[0] && (
              <p className={styles.latestChange}>
                {localizedValue(
                  locale,
                  'savedLeadLatestStatusChange',
                  absoluteDate(historyEntries[0].createdAt, localeTag),
                )}
              </p>
            )}
            {record.statusChangedAt && (
              <div lang={locale}>
                <p>
                  {localizedValue(
                    locale,
                    record.status === 'saved'
                      ? 'followUpNoteSaved'
                      : ['applied', 'interviewing'].includes(record.status)
                        ? 'followUpNoteApplied'
                        : 'followUpNoteGeneric',
                    absoluteDate(record.statusChangedAt, localeTag),
                  )}
                </p>
                <p>{localizedText(locale, 'followUpCandidateAction')}</p>
              </div>
            )}
            {panelState([possibleDuplicates]) === 'error' && (
              <ErrorState
                variant="inline"
                what={localizedText(locale, 'duplicateWarningLoadError')}
                detail={localizedText(locale, 'duplicateWarningLoadError')}
                action={
                  <button type="button" onClick={() => void possibleDuplicates.refetch()}>
                    {localizedText(locale, 'retry')}
                  </button>
                }
              />
            )}
            {(possibleDuplicates.data?.entries.length ?? 0) > 0 && (
              <section
                lang={locale}
                role="note"
                aria-label={localizedText(locale, 'duplicateWarningHeading')}
              >
                <h2>{localizedText(locale, 'duplicateWarningHeading')}</h2>
                <p>{localizedText(locale, 'duplicateWarningBody')}</p>
                <ul>
                  {possibleDuplicates.data!.entries.map((entry) => (
                    <li key={entry.id}>
                      <span lang="und">
                        {entry.title} — {entry.company}
                      </span>{' '}
                      {localizedValue(
                        locale,
                        'duplicateWarningStatus',
                        statusLabel(locale, entry.status),
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
        <div className={styles.headerActions}>
          <span className={styles.statusBadge} data-status={record.status}>
            <span className={styles.statusDot} aria-hidden="true" />
            {statusLabel(locale, record.status)}
          </span>
          <div className={styles.headerButtons}>
            {postingHref ? (
              <a
                className={styles.btnPrimary}
                href={postingHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                {localizedText(locale, 'savedLeadOpenPosting')}{' '}
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            ) : (
              <span className={styles.btnSecondary} aria-disabled="true">
                {localizedText(locale, 'savedLeadPostingUnavailable')}
              </span>
            )}
            <a href="#lead-notes" className={styles.btnSecondary}>
              {localizedText(locale, record.notes ? 'savedLeadEditNotes' : 'savedLeadAddNote')}
            </a>
          </div>
        </div>
      </header>

      <CustomStageControl record={record} csrf={csrf} />
      <EmailTemplateSection record={record} />
      <div className={styles.grid}>
        <section
          className={styles.card}
          aria-label={localizedText(locale, 'savedLeadJobDetailsLabel')}
        >
          <h2>{localizedText(locale, 'savedLeadJobDetailsHeading')}</h2>
          <dl className={styles.detailList}>
            <dt>{localizedText(locale, 'savedLeadJobTitle')}</dt>
            <dd>{record.data.title}</dd>
            <dt>{localizedText(locale, 'savedLeadCompany')}</dt>
            <dd>{record.data.company}</dd>
            <dt>{localizedText(locale, 'savedLeadLocation')}</dt>
            <dd>{record.data.location || localizedText(locale, 'savedLeadNotProvided')}</dd>
            <dt>{localizedText(locale, 'savedLeadPosted')}</dt>
            <dd>
              {record.data.postedAt
                ? absoluteDate(record.data.postedAt, localeTag)
                : localizedText(locale, 'savedLeadNotProvided')}
            </dd>
            <dt>{localizedText(locale, 'savedLeadSource')}</dt>
            <dd>{sourceName(locale, record.data.source)}</dd>
            {links.length > 1 && (
              <>
                <dt>{localizedText(locale, 'savedLeadRecordedSources')}</dt>
                <dd>
                  <ul
                    aria-label={localizedText(locale, 'savedLeadRecordedSources')}
                    className={styles.postingSources}
                  >
                    {links.map((link) => (
                      <li key={`${link.source}:${link.url}`}>
                        <a href={link.url} target="_blank" rel="noopener noreferrer">
                          {sourceName(locale, link.source)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
            <dt>{localizedText(locale, 'linkCheckTitle')}</dt>
            <dd>
              {applicationLinkCheckLabel(locale, record)}
              {record.livenessCheckedAt && (
                <>
                  {` ${localizedText(locale, 'linkCheckChecked')} `}
                  <time dateTime={record.livenessCheckedAt}>
                    {absoluteDate(record.livenessCheckedAt, localeTag)}
                  </time>
                </>
              )}
            </dd>
          </dl>
          <section
            className={styles.trustEvidence}
            aria-label={localizedText(locale, 'jobTrustHeading')}
            lang={locale}
          >
            <h3>
              {localizedText(locale, 'jobTrustHeading')}
              {trust.level === 'review' ? ` — ${localizedText(locale, 'jobTrustReview')}` : ''}
            </h3>
            <ul lang="en">
              {trust.observations.map((observation) => (
                <li key={observation.code}>{observation.message}</li>
              ))}
            </ul>
            <p>{localizedText(locale, 'jobTrustNote')}</p>
          </section>
        </section>

        <section
          className={styles.card}
          aria-label={localizedText(locale, 'savedLeadTimelineLabel')}
        >
          <h2>{localizedText(locale, 'savedLeadTimelineHeading')}</h2>
          <p className={styles.cardSubtitle}>
            {localizedText(locale, 'savedLeadTimelineSubtitle')}
          </p>
          {history.isPending && (
            <LoadingState
              variant="inline"
              message={localizedText(locale, 'savedLeadLoadingHistory')}
            />
          )}
          {history.error && (
            <ErrorState
              variant="inline"
              what={localizedText(locale, 'savedLeadTimelineError')}
              detail={
                localizedErrorDetail(locale, history.error) ??
                localizedText(locale, 'savedLeadTimelineError')
              }
              action={
                <button onClick={() => history.refetch()}>
                  <RefreshCw size={16} aria-hidden="true" />
                  {localizedText(locale, 'retry')}
                </button>
              }
            />
          )}
          {history.isSuccess && historyEntries.length === 0 && (
            // No filter exists on this timeline — every empty here is a
            // genuine "nothing yet", so it says exactly that.
            <EmptyState
              variant="inline"
              reason="nothing-yet"
              message={localizedText(locale, 'savedLeadNoStatusChanges')}
            />
          )}
          <ol className={styles.timelineList}>
            {visibleHistory.map((entry, index) => (
              <li key={entry.revision} className={styles.timelineEntry}>
                <span
                  className={styles.timelineMarker}
                  style={{
                    background: `var(--dash-status-${entry.status}-bg)`,
                    color: `var(--dash-status-${entry.status}-fg)`,
                  }}
                  aria-hidden="true"
                >
                  <HistoryIcon size={13} />
                </span>
                <div
                  className={
                    index === 0
                      ? `${styles.timelineContent} ${styles.timelineLatest}`
                      : styles.timelineContent
                  }
                >
                  {index === 0 && (
                    <span className={styles.timelineLatestLabel}>
                      {localizedText(locale, 'savedLeadLatestRecorded')}
                    </span>
                  )}
                  <p className={styles.timelineTitle}>
                    {entry.revision === 1
                      ? localizedValue(
                          locale,
                          'savedLeadStatusRecorded',
                          statusLabel(locale, entry.status),
                        )
                      : entry.previousStatus
                        ? localizedValues(locale, 'savedLeadStatusChangedFromTo', [
                            statusLabel(locale, entry.previousStatus),
                            statusLabel(locale, entry.status),
                          ])
                        : localizedValue(
                            locale,
                            'savedLeadStatusChangedTo',
                            statusLabel(locale, entry.status),
                          )}
                  </p>
                  <p className={styles.timelineTime}>{absoluteDate(entry.createdAt, localeTag)}</p>
                  <p className={styles.timelineMeta}>
                    {localizedValue(locale, 'savedLeadRevision', entry.revision)}
                    {entry.notesChanged ? localizedText(locale, 'savedLeadNotesAlsoChanged') : ''}
                    {entry.applicationEvidenceChanged
                      ? localizedText(locale, 'savedLeadEvidenceAlsoUpdated')
                      : ''}
                    {entry.tagsChanged ? localizedText(locale, 'savedLeadTagsAlsoUpdated') : ''}
                  </p>
                  {entry.statusSource === 'candidate-approved-from-pasted-text' && (
                    <p className={styles.timelineMeta} lang={locale}>
                      {localizedText(locale, 'statusProposalHistory')}
                    </p>
                  )}
                  {entry.withdrawal && (
                    <p className={styles.timelineMeta} lang={locale}>
                      {localizedValue(
                        locale,
                        'withdrawalHistory',
                        withdrawalReasonLabel(locale, entry.withdrawal.reason),
                      )}
                      {entry.withdrawal.note ? (
                        <>
                          {' — '}
                          <span lang="und">{entry.withdrawal.note}</span>
                        </>
                      ) : null}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
          {historyEntries.length > 6 && !showAllHistory && (
            <button type="button" onClick={() => setShowAllHistory(true)}>
              {localizedText(locale, 'savedLeadShowOlder')}
            </button>
          )}
          {history.hasNextPage && showAllHistory && (
            <button disabled={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>
              {localizedText(locale, 'savedLeadOlderHistory')}
            </button>
          )}
          <p className={styles.tzNote}>{localizedText(locale, 'savedLeadTimezoneNote')}</p>
        </section>

        <section
          className={styles.card}
          aria-label={localizedText(locale, 'savedLeadEvidenceLabel')}
        >
          <h2>{localizedText(locale, 'savedLeadEvidenceHeading')}</h2>
          {record.applicationEvidence ? (
            <>
              <p>{localizedText(locale, 'savedLeadEvidenceNote')}</p>
              <dl className={styles.detailList}>
                <dt>{localizedText(locale, 'savedLeadMethod')}</dt>
                <dd>{record.applicationEvidence.method}</dd>
                <dt>{localizedText(locale, 'savedLeadReportedTime')}</dt>
                <dd>{absoluteDate(record.applicationEvidence.appliedAt, localeTag)}</dd>
                <dt>{localizedText(locale, 'savedLeadConfirmationReported')}</dt>
                <dd>
                  {localizedText(
                    locale,
                    record.applicationEvidence.confirmation === 'unknown'
                      ? 'savedLeadNotRecorded'
                      : record.applicationEvidence.confirmation === 'received'
                        ? 'savedLeadConfirmationReceived'
                        : 'savedLeadConfirmationNone',
                  )}
                </dd>
                <dt>{localizedText(locale, 'savedLeadEvidenceSource')}</dt>
                <dd>
                  {record.applicationEvidence.source ||
                    localizedText(locale, 'savedLeadNotProvided')}
                </dd>
                <dt>{localizedText(locale, 'savedLeadCandidateConfidence')}</dt>
                <dd>
                  {localizedText(
                    locale,
                    record.applicationEvidence.confidence === 'unknown'
                      ? 'savedLeadNotRecorded'
                      : record.applicationEvidence.confidence === 'low'
                        ? 'savedLeadConfidenceLowValue'
                        : record.applicationEvidence.confidence === 'medium'
                          ? 'savedLeadConfidenceMediumValue'
                          : 'savedLeadConfidenceHighValue',
                  )}
                </dd>
              </dl>
            </>
          ) : (
            <EmptyState
              variant="inline"
              reason="awaiting-input"
              message={localizedText(locale, 'savedLeadNoEvidence')}
            />
          )}
        </section>

        {record.status === 'withdrawn' && (
          <section
            className={styles.card}
            lang={locale}
            aria-label={localizedText(locale, 'withdrawalRecorded')}
          >
            <h2>{localizedText(locale, 'withdrawalRecorded')}</h2>
            {record.withdrawal && <p>{withdrawalReasonLabel(locale, record.withdrawal.reason)}</p>}
            {record.withdrawal?.note && <p lang="und">{record.withdrawal.note}</p>}
            <p>{localizedText(locale, 'withdrawalNote')}</p>
            {!withdrawalOpen && (
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={pending}
                onClick={() => {
                  setWithdrawalReason(record.withdrawal?.reason ?? 'no_longer_interested');
                  setWithdrawalNoteText(record.withdrawal?.note ?? '');
                  setWithdrawalOpen(true);
                }}
              >
                {localizedText(locale, 'withdrawalEdit')}
              </button>
            )}
          </section>
        )}

        {(!['saved', 'archived'].includes(record.status) || record.employerAcknowledgement) && (
          <section
            className={styles.card}
            lang={locale}
            aria-label={localizedText(locale, 'acknowledgementHeading')}
          >
            <h2>
              <MailCheck size={16} aria-hidden="true" />{' '}
              {localizedText(locale, 'acknowledgementHeading')}
            </h2>
            <p>{localizedText(locale, 'acknowledgementNote')}</p>
            {record.employerAcknowledgement ? (
              <dl className={styles.detailList}>
                <dt>{localizedText(locale, 'acknowledgementReceivedAt')}</dt>
                <dd>{absoluteDate(record.employerAcknowledgement.receivedAt, localeTag)}</dd>
                <dt>{localizedText(locale, 'acknowledgementSource')}</dt>
                <dd lang="und">{record.employerAcknowledgement.source}</dd>
                {record.employerAcknowledgement.reference && (
                  <>
                    <dt>{localizedText(locale, 'acknowledgementReference')}</dt>
                    <dd lang="und">{record.employerAcknowledgement.reference}</dd>
                  </>
                )}
              </dl>
            ) : (
              <EmptyState
                variant="inline"
                reason="awaiting-input"
                message={localizedText(locale, 'acknowledgementNone')}
              />
            )}
            {recordAcknowledgement.isSuccess && !acknowledgementOpen && (
              <NoticeState tone="status" message={localizedText(locale, 'acknowledgementSaved')} />
            )}
            {!['saved', 'archived'].includes(record.status) && !acknowledgementOpen && (
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={recordAcknowledgement.isPending}
                onClick={() => setAcknowledgementOpen(true)}
              >
                <MailCheck size={16} aria-hidden="true" />
                {localizedText(locale, 'acknowledgementRecord')}
              </button>
            )}
            {acknowledgementOpen && (
              <form
                className={styles.evidenceForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  const receivedAt = new Date(acknowledgementReceivedAtLocal);
                  if (Number.isNaN(receivedAt.getTime())) return;
                  recordAcknowledgement.mutate({
                    receivedAt: receivedAt.toISOString(),
                    source: acknowledgementSource.trim(),
                    reference: acknowledgementReference.trim() || null,
                  });
                }}
              >
                <label>
                  {localizedText(locale, 'acknowledgementReceivedLabel')}
                  <input
                    required
                    type="datetime-local"
                    value={acknowledgementReceivedAtLocal}
                    onChange={(event) => setAcknowledgementReceivedAtLocal(event.target.value)}
                  />
                </label>
                <label>
                  {localizedText(locale, 'acknowledgementSourceLabel')}
                  <input
                    required
                    maxLength={160}
                    value={acknowledgementSource}
                    onChange={(event) => setAcknowledgementSource(event.target.value)}
                  />
                </label>
                <label>
                  {localizedText(locale, 'acknowledgementReferenceLabel')}
                  <input
                    maxLength={240}
                    value={acknowledgementReference}
                    onChange={(event) => setAcknowledgementReference(event.target.value)}
                  />
                </label>
                <button
                  type="submit"
                  className={styles.btnPrimary}
                  disabled={recordAcknowledgement.isPending || !acknowledgementSource.trim()}
                >
                  {recordAcknowledgement.isPending
                    ? localizedText(locale, 'acknowledgementSaving')
                    : localizedText(locale, 'acknowledgementSave')}
                </button>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={recordAcknowledgement.isPending}
                  onClick={() => setAcknowledgementOpen(false)}
                >
                  {localizedText(locale, 'acknowledgementCancel')}
                </button>
              </form>
            )}
            {recordAcknowledgement.error && (
              <ErrorState
                variant="inline"
                what={localizedText(locale, 'acknowledgementError')}
                detail={
                  localizedErrorDetail(locale, recordAcknowledgement.error) ??
                  localizedText(locale, 'acknowledgementError')
                }
              />
            )}
          </section>
        )}

        <section
          className={styles.card}
          lang={locale}
          aria-label={localizedText(locale, 'statusProposalHeading')}
        >
          <h2>
            <MailCheck size={16} aria-hidden="true" />{' '}
            {localizedText(locale, 'statusProposalHeading')}
          </h2>
          <p>{localizedText(locale, 'statusProposalNote')}</p>
          {proposalNotice && <NoticeState tone="status" message={proposalNotice} />}
          {panelState([statusProposals]) === 'error' && (
            <ErrorState
              variant="inline"
              what={localizedText(locale, 'statusProposalLoadError')}
              detail={localizedText(locale, 'statusProposalLoadError')}
              action={
                <button type="button" onClick={() => void statusProposals.refetch()}>
                  {localizedText(locale, 'retry')}
                </button>
              }
            />
          )}
          {pendingProposal ? (
            <div>
              <p>
                {localizedValue(
                  locale,
                  'statusProposalSuggested',
                  statusLabel(locale, pendingProposal.proposedStatus),
                )}
              </p>
              <p>
                {localizedText(
                  locale,
                  pendingProposal.confidence === 'high'
                    ? 'statusProposalConfidenceHigh'
                    : pendingProposal.confidence === 'medium'
                      ? 'statusProposalConfidenceMedium'
                      : 'statusProposalConfidenceLow',
                )}
              </p>
              <div>
                <button
                  type="button"
                  className={styles.btnPrimary}
                  disabled={decideProposal.isPending}
                  onClick={() =>
                    decideProposal.mutate({ proposalId: pendingProposal.id, decision: 'approve' })
                  }
                >
                  {localizedText(locale, 'statusProposalApprove')}
                </button>{' '}
                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={decideProposal.isPending}
                  onClick={() =>
                    decideProposal.mutate({ proposalId: pendingProposal.id, decision: 'reject' })
                  }
                >
                  {localizedText(locale, 'statusProposalReject')}
                </button>
              </div>
            </div>
          ) : (
            <form
              className={styles.evidenceForm}
              onSubmit={(event) => {
                event.preventDefault();
                if (pastedText.trim().length >= 10) createProposal.mutate(pastedText.trim());
              }}
            >
              <label>
                {localizedText(locale, 'statusProposalLabel')}
                <textarea
                  required
                  minLength={10}
                  maxLength={8000}
                  rows={5}
                  value={pastedText}
                  onChange={(event) => setPastedText(event.target.value)}
                />
              </label>
              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={createProposal.isPending || pastedText.trim().length < 10}
              >
                {createProposal.isPending
                  ? localizedText(locale, 'statusProposalChecking')
                  : localizedText(locale, 'statusProposalCheck')}
              </button>
            </form>
          )}
          {(createProposal.error || decideProposal.error) && (
            <ErrorState
              variant="inline"
              what={localizedText(locale, 'statusProposalError')}
              detail={localizedText(locale, 'statusProposalError')}
            />
          )}
        </section>

        <section
          className={`${styles.card} ${styles.actionsCard}`}
          aria-label={localizedText(locale, 'savedLeadActionsLabel')}
        >
          <h2>{localizedText(locale, 'savedLeadActionsHeading')}</h2>
          <div className={styles.actionsList}>
            {postingHref && (
              <a
                className={styles.btnPrimary}
                href={postingHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                {localizedText(locale, 'savedLeadOpenPosting')}{' '}
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            )}
            <label className={styles.statusSelect}>
              {localizedText(locale, 'savedLeadStatus')}
              <select
                value={record.status}
                disabled={pending}
                onChange={(event) => {
                  const next = event.target.value as Lead['status'];
                  if (next === record.status) return;
                  if (next === 'withdrawn') {
                    // 9.07: dedicated confirmation/reason flow instead of a
                    // bare status flip; nothing is sent to the employer.
                    setWithdrawalReason(record.withdrawal?.reason ?? 'no_longer_interested');
                    setWithdrawalNoteText(record.withdrawal?.note ?? '');
                    setWithdrawalOpen(true);
                    return;
                  }
                  if (
                    window.confirm(
                      localizedValue(
                        locale,
                        'savedLeadChangeStatusConfirm',
                        statusLabel(locale, next),
                      ),
                    )
                  )
                    if (next === 'applied' && !record.applicationEvidence)
                      setApplicationEvidenceOpen(true);
                    else save.mutate({ status: next, ...changedTags });
                }}
              >
                {[
                  ...new Set([
                    ...(record.status === 'saved' ? ['applied' as const] : []),
                    ...allowedStatuses.filter(
                      (value) =>
                        ['saved', 'archived', 'applied'].includes(value) ||
                        record.applicationEvidence !== null,
                    ),
                    record.status,
                  ]),
                ].map((value) => (
                  <option key={value} value={value}>
                    {statusLabel(locale, value)}
                  </option>
                ))}
              </select>
            </label>
            {!record.applicationEvidence && (
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={pending}
                onClick={() => setApplicationEvidenceOpen(true)}
              >
                {localizedText(
                  locale,
                  ['saved', 'archived'].includes(record.status)
                    ? 'savedLeadRecordApplication'
                    : 'savedLeadAddEvidence',
                )}
              </button>
            )}
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={pending || record.status === 'archived'}
              onClick={() => {
                if (window.confirm(localizedText(locale, 'savedLeadArchiveConfirm')))
                  save.mutate({ status: 'archived', ...changedTags });
              }}
            >
              <Archive size={16} aria-hidden="true" />
              {localizedText(locale, 'savedLeadArchive')}
            </button>
            {record.status === 'archived' && (
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={pending}
                onClick={() => {
                  if (window.confirm(localizedText(locale, 'savedLeadRestoreConfirm')))
                    save.mutate({ status: 'saved', ...changedTags });
                }}
              >
                <Undo2 size={16} aria-hidden="true" />
                {localizedText(locale, 'savedLeadRestore')}
              </button>
            )}
            {pending && (
              <NoticeState tone="status">{localizedText(locale, 'saveJobSaving')}</NoticeState>
            )}
            {(save.error || reload.error) && (
              <ErrorState
                variant="inline"
                what={localizedText(locale, 'savedLeadSaveError')}
                detail={
                  (save.error
                    ? localizedErrorDetail(locale, save.error)
                    : reload.error
                      ? localizedErrorDetail(locale, reload.error)
                      : undefined) ?? ''
                }
              />
            )}
            {/* CS-35: a reload only repairs a stale record, so it is offered
                for a revision conflict (or an unrecognised one) and not for a
                conflict the unsaved notes would survive. */}
            {offersDiscardAndReload(save.error) && (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(localizedText(locale, 'savedLeadDiscardReloadConfirm')))
                    reload.mutate();
                }}
              >
                <RefreshCw size={16} aria-hidden="true" />
                {localizedText(locale, 'savedLeadDiscardReload')}
              </button>
            )}
          </div>
          {withdrawalOpen && (
            <form
              className={styles.evidenceForm}
              lang={locale}
              onSubmit={(event) => {
                event.preventDefault();
                save.mutate({
                  status: 'withdrawn',
                  ...changedTags,
                  withdrawal: { reason: withdrawalReason, note: withdrawalNoteText.trim() },
                });
              }}
            >
              <h3>{localizedText(locale, 'withdrawalHeading')}</h3>
              <p>{localizedText(locale, 'withdrawalNote')}</p>
              <label>
                {localizedText(locale, 'withdrawalReasonLabel')}
                <select
                  value={withdrawalReason}
                  onChange={(event) => setWithdrawalReason(event.target.value as WithdrawalReason)}
                >
                  {WITHDRAWAL_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {withdrawalReasonLabel(locale, reason)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {localizedText(locale, 'withdrawalNoteLabel')}
                <textarea
                  maxLength={500}
                  value={withdrawalNoteText}
                  onChange={(event) => setWithdrawalNoteText(event.target.value)}
                />
              </label>
              <button type="submit" className={styles.btnPrimary} disabled={pending}>
                {localizedText(locale, 'withdrawalConfirm')}
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={pending}
                onClick={() => setWithdrawalOpen(false)}
              >
                {localizedText(locale, 'withdrawalCancel')}
              </button>
            </form>
          )}
          {applicationEvidenceOpen && (
            <form
              className={styles.evidenceForm}
              onSubmit={(event) => {
                event.preventDefault();
                const appliedAt = new Date(appliedAtLocal);
                if (Number.isNaN(appliedAt.getTime())) return;
                save.mutate({
                  status: ['saved', 'archived'].includes(record.status) ? 'applied' : record.status,
                  ...changedTags,
                  applicationEvidence: {
                    method: applicationMethod,
                    appliedAt: appliedAt.toISOString(),
                    confirmation,
                    source: evidenceSource,
                    confidence,
                  },
                });
              }}
            >
              <h3>{localizedText(locale, 'savedLeadRecordHeading')}</h3>
              <p>{localizedText(locale, 'savedLeadRecordNote')}</p>
              <label>
                {localizedText(locale, 'savedLeadApplicationMethod')}
                <input
                  required
                  maxLength={120}
                  value={applicationMethod}
                  onChange={(event) => setApplicationMethod(event.target.value)}
                />
              </label>
              <label>
                {localizedText(locale, 'savedLeadAppliedAt')}
                <input
                  required
                  type="datetime-local"
                  value={appliedAtLocal}
                  onChange={(event) => setAppliedAtLocal(event.target.value)}
                />
              </label>
              <label>
                {localizedText(locale, 'savedLeadConfirmationQuestion')}
                <select
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value as typeof confirmation)}
                >
                  <option value="unknown">{localizedText(locale, 'savedLeadNotRecorded')}</option>
                  <option value="received">
                    {localizedText(locale, 'savedLeadConfirmationReceivedOption')}
                  </option>
                  <option value="not_received">
                    {localizedText(locale, 'savedLeadConfirmationNoneOption')}
                  </option>
                </select>
              </label>
              <label>
                {localizedText(locale, 'savedLeadEvidenceSourceOptional')}
                <input
                  maxLength={160}
                  value={evidenceSource}
                  onChange={(event) => setEvidenceSource(event.target.value)}
                />
              </label>
              <label>
                {localizedText(locale, 'savedLeadConfidenceQuestion')}
                <select
                  value={confidence}
                  onChange={(event) => setConfidence(event.target.value as typeof confidence)}
                >
                  <option value="unknown">{localizedText(locale, 'savedLeadNotRecorded')}</option>
                  <option value="low">{localizedText(locale, 'savedLeadConfidenceLow')}</option>
                  <option value="medium">
                    {localizedText(locale, 'savedLeadConfidenceMedium')}
                  </option>
                  <option value="high">{localizedText(locale, 'savedLeadConfidenceHigh')}</option>
                </select>
              </label>
              <button type="submit" className={styles.btnPrimary} disabled={pending}>
                {localizedText(locale, pending ? 'savedLeadRecording' : 'savedLeadRecordApplied')}
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={pending}
                onClick={() => setApplicationEvidenceOpen(false)}
              >
                {localizedText(locale, 'savedLeadCancel')}
              </button>
            </form>
          )}
        </section>
      </div>

      {record.data.match && (
        <section
          className={styles.card}
          aria-label={localizedText(locale, 'savedLeadMatchEvidenceLabel')}
          style={{ marginBottom: 24 }}
        >
          <MatchEvidence match={record.data.match} />
        </section>
      )}

      <section
        className={styles.descriptionCard}
        aria-label={localizedText(locale, 'savedLeadDescriptionLabel')}
      >
        <h2>{localizedText(locale, 'savedLeadDescriptionHeading')}</h2>
        <p className={styles.descriptionBody} lang={record.data.description ? 'und' : locale}>
          {record.data.description || localizedText(locale, 'savedLeadDescriptionUnavailable')}
        </p>
      </section>

      <div className={styles.lowerGrid}>
        <section className={styles.card} aria-label={localizedText(locale, 'savedLeadDocuments')}>
          <h2>{localizedText(locale, 'savedLeadDocuments')}</h2>
          {resumes.isError && (
            <ErrorState
              variant="inline"
              what={localizedText(locale, 'savedLeadResumesError')}
              detail={latestResume ? localizedText(locale, 'savedLeadResumesRetain') : ''}
              action={
                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={resumes.isFetching}
                  onClick={() => void resumes.refetch()}
                >
                  {localizedText(locale, 'savedLeadRetryResumes')}
                </button>
              }
            />
          )}
          {resumes.isPending ? (
            <LoadingState variant="inline" message={localizedText(locale, 'loading')} />
          ) : latestResume ? (
            <>
              <div className={styles.documentRow}>
                <FileText size={18} aria-hidden="true" />
                <span>
                  {localizedValues(locale, 'savedLeadResumeUploaded', [
                    resumeKind(locale, undefined),
                    absoluteDate(latestResume.createdAt, localeTag),
                  ])}
                </span>
              </div>
              <p className={styles.documentClarification}>
                {localizedText(locale, 'savedLeadResumeClarification')}
              </p>
            </>
          ) : resumes.isError ? null : (
            <EmptyState
              variant="inline"
              reason="nothing-yet"
              message={localizedText(locale, 'savedLeadNoResume')}
            />
          )}
        </section>

        {allowedStatuses.includes('saved') && (
          <section
            className={styles.card}
            aria-label={localizedText(locale, 'savedLeadTagsLabel')}
            id="lead-tags"
          >
            <h2>{localizedText(locale, 'savedLeadYourTags')}</h2>
            {record.tags.length > 0 && (
              <ul
                className={styles.tagList}
                aria-label={localizedText(locale, 'savedLeadCurrentTagsLabel')}
              >
                {record.tags.map((tag) => (
                  <li className={styles.tag} key={tag}>
                    {tag}
                  </li>
                ))}
              </ul>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                save.mutate({ status: record.status, tags: parseLeadTags(tagsText) });
              }}
            >
              <label className={styles.tagField}>
                <span>{localizedText(locale, 'savedLeadTagsField')}</span>
                <input
                  name="lead-tags"
                  // 12 tags of at most 32 Unicode code points (64 UTF-16 units)
                  // plus 11 comma-space separators.
                  maxLength={790}
                  value={tagsText}
                  disabled={pending}
                  aria-describedby="lead-tags-help"
                  onChange={(event) => {
                    const value = event.target.value;
                    setTagsText(value);
                    onDirty(notes !== record.notes || value !== record.tags.join(', '));
                  }}
                />
              </label>
              <p className={styles.tagHelp} id="lead-tags-help">
                {localizedText(locale, 'savedLeadTagsHelp')}
              </p>
              <button
                type="submit"
                className={styles.btnSecondary}
                disabled={pending || tagsText === record.tags.join(', ')}
              >
                {localizedText(locale, pending ? 'saveJobSaving' : 'savedLeadSaveTags')}
              </button>
            </form>
          </section>
        )}
        <section
          className={styles.card}
          aria-label={localizedText(locale, 'savedLeadNotesLabel')}
          id="lead-notes"
        >
          <h2>{localizedText(locale, 'savedLeadNotesHeading')}</h2>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate({
                status: record.status,
                ...(tagsText === record.tags.join(', ') ? {} : { tags: parseLeadTags(tagsText) }),
              });
            }}
          >
            <label className={styles.notesField}>
              <span className="sr-only">{localizedText(locale, 'savedLeadNotesField')}</span>
              <textarea
                name="notes"
                maxLength={10000}
                value={notes}
                disabled={pending}
                placeholder={localizedText(locale, 'savedLeadNotesPlaceholder')}
                onChange={(event) => {
                  setNotes(event.target.value);
                  onDirty(
                    event.target.value !== record.notes || tagsText !== record.tags.join(', '),
                  );
                }}
              />
            </label>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={pending || (notes === record.notes && tagsText === record.tags.join(', '))}
            >
              <Save size={16} aria-hidden="true" />
              {localizedText(locale, 'savedLeadSaveNotes')}
            </button>
          </form>
        </section>
      </div>

      {!['saved', 'archived'].includes(record.status) && (
        <section className={styles.card} aria-label={localizedText(locale, 'interviewDrawerOpen')}>
          <h2>{localizedText(locale, 'interviewDrawerOpen')}</h2>
          <p className={styles.cardSubtitle}>{localizedText(locale, 'interviewDrawerIntro')}</p>
          <button
            type="button"
            className={styles.btnSecondary}
            aria-haspopup="dialog"
            aria-expanded={interviewDrawerOpen}
            onClick={() => setInterviewDrawerOpen(true)}
          >
            <CalendarClock size={16} aria-hidden="true" />
            {localizedText(locale, 'interviewDrawerOpen')}
          </button>
          <InterviewDrawer open={interviewDrawerOpen} onClose={() => setInterviewDrawerOpen(false)}>
            <InterviewOrganizer leadId={record.id} csrf={csrf} />
          </InterviewDrawer>
        </section>
      )}

      <section
        className={styles.aiPanel}
        aria-label={localizedText(locale, 'savedLeadInsightsLabel')}
      >
        <div className={styles.aiPanelHeader}>
          <h2>
            <Sparkles size={16} aria-hidden="true" />{' '}
            {localizedText(locale, 'savedLeadInsightsHeading')}
          </h2>
          <span className={styles.aiBadge}>
            {localizedText(locale, 'savedLeadNotAvailableYet')}
          </span>
        </div>
        <p className={styles.aiBody}>{localizedText(locale, 'savedLeadInsightsUnavailable')}</p>
      </section>
    </article>
  );
}

// Batch 128 manual clipper: paste a posting link found elsewhere and type
// the role/company. The page is not copied or scored here.
function ManualLeadForm({ csrf }: { csrf: string }) {
  const locale = useInterfaceLocale();
  const cache = useQueryClient();
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [location, setLocation] = useState('');
  const [url, setUrl] = useState('');
  const save = useMutation({
    mutationFn: () =>
      apiParsed('/leads/manual', parseLead, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({
          title: title.trim(),
          company: company.trim(),
          location: location.trim(),
          url: url.trim(),
        }),
      }),
    onSuccess: () => {
      setTitle('');
      setCompany('');
      setLocation('');
      setUrl('');
      void cache.invalidateQueries({ queryKey: ['leads'] });
    },
  });
  const ready = title.trim() && company.trim() && url.trim().startsWith('https://');
  return (
    <section className={styles.manualLead} aria-label={localizedText(locale, 'manualLeadHeading')}>
      <h2>{localizedText(locale, 'manualLeadHeading')}</h2>
      <p>{localizedText(locale, 'manualLeadBody')}</p>
      <div className={styles.manualLeadGrid}>
        <label>
          <span>{localizedText(locale, 'manualLeadTitle')}</span>
          <input value={title} maxLength={500} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          <span>{localizedText(locale, 'manualLeadCompany')}</span>
          <input
            value={company}
            maxLength={500}
            onChange={(event) => setCompany(event.target.value)}
          />
        </label>
        <label>
          <span>{localizedText(locale, 'manualLeadLocation')}</span>
          <input
            value={location}
            maxLength={500}
            onChange={(event) => setLocation(event.target.value)}
          />
        </label>
        <label>
          <span>{localizedText(locale, 'manualLeadUrl')}</span>
          <input
            type="url"
            inputMode="url"
            value={url}
            maxLength={4096}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
      </div>
      <button
        type="button"
        className={styles.btnSecondary}
        disabled={!ready || save.isPending}
        onClick={() => save.mutate()}
      >
        {save.isPending
          ? localizedText(locale, 'manualLeadSaving')
          : localizedText(locale, 'manualLeadSave')}
      </button>
      {save.isSuccess && (
        <NoticeState tone="status">{localizedText(locale, 'manualLeadSaved')}</NoticeState>
      )}
      {save.error && (
        <ErrorState
          variant="inline"
          what={localizedText(locale, 'manualLeadError')}
          detail={
            localizedErrorDetail(locale, save.error) ?? localizedText(locale, 'manualLeadError')
          }
        />
      )}
    </section>
  );
}

export default function SavedLeads({
  csrf,
  initialId,
  onBack,
  onDirty,
  scope = 'saved',
}: {
  csrf: string;
  initialId: string | null;
  onBack: () => void;
  onDirty: (dirty: boolean) => void;
  // CS-50: an honest v1 for "Applications" reuses this exact real component
  // and real data instead of a separate screen with a fabricated
  // interview-stage timeline. 'saved' is the shortlist (saved/archived);
  // 'applications' is what you've actually applied to and what happened
  // since (applied/interviewing/offer/rejected) - the real, dated status
  // history below already IS the honest equivalent of a timeline.
  scope?: 'saved' | 'applications';
}) {
  const statuses: readonly Lead['status'][] = SCOPE_STATUSES[scope];
  const locale = useInterfaceLocale();
  const cache = useQueryClient();
  // CS-61: owner-scoped query keys. Present exactly when authenticated.
  const owner = useOwner();
  const [status, setStatus] = useState<Lead['status']>(
    statuses[0] ?? (scope === 'saved' ? 'saved' : 'applied'),
  );
  const [selected, setSelected] = useState(initialId);
  // 9.02 notes/title/company/tag search, debounced so typing does not spend
  // the leads read budget per keystroke.
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const [pendingDeepLink, setPendingDeepLink] = useState(initialId);
  const [dirty, setDirty] = useState(false);
  // `?lead=` can change while this screen stays mounted (a notification or
  // dashboard link followed from /saved). Keying the component on the param
  // would remount it and silently drop unsaved edits, so the selection follows
  // the param here instead - but only when nothing is unsaved. With unsaved
  // edits the open lead stays put rather than being replaced without consent.
  // The deferred param stays pending in `seenInitialId` while edits are unsaved,
  // so it is applied once the screen is clean, not silently dropped.
  const [seenInitialId, setSeenInitialId] = useState(initialId);
  if (seenInitialId !== initialId && !dirty) {
    setSeenInitialId(initialId);
    if (shouldSyncSelection(seenInitialId, initialId, selected)) {
      setSelected(initialId);
      setPendingDeepLink(initialId);
    }
  }
  function markDirty(value: boolean) {
    setDirty(value);
    onDirty(value);
  }
  function discard() {
    if (dirty && !window.confirm(localizedText(locale, 'savedLeadDiscardConfirm'))) return false;
    markDirty(false);
    return true;
  }
  // A manual pick settles the screen's selection, so a `?lead=` that was still
  // deferred must not replace it later when edits are saved or discarded.
  function selectManually(id: string | null) {
    setSeenInitialId(initialId);
    setPendingDeepLink(null);
    setSelected(id);
  }
  // CS-36: clears the caller's dirty signal (and, via SavedPage/
  // ApplicationsPage, the shared unsaved-changes registry AuthenticatedShell
  // reads on session expiry) when this whole screen unmounts - e.g. the
  // sidebar's plain <Link> navigation away from /saved or /applications,
  // which (like every client-side route change today) does not itself run
  // discard()'s confirmation. Without this, a stale "true" from an earlier
  // visit would incorrectly still read as dirty on an unrelated later page.
  useEffect(() => () => onDirty(false), [onDirty]);
  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [dirty]);
  const detail = useQuery({
    queryKey: ownerKey(owner, 'lead', selected),
    enabled: !!owner && !!selected,
    queryFn: ({ signal }) => apiParsed(`/leads/${selected}`, parseLead, { signal }),
    refetchOnWindowFocus: false,
    retry: 1,
  });
  // Resolve a deep link against its authenticated detail, not an unscoped
  // cache lookup. An out-of-scope link can still show details without moving
  // this screen into the other screen's status space.
  if (pendingDeepLink && pendingDeepLink === selected && detail.data?.id === pendingDeepLink) {
    setPendingDeepLink(null);
    if (statuses.includes(detail.data.status)) setStatus(detail.data.status);
  }
  const leads = useInfiniteQuery({
    queryKey: ownerKey(owner, 'leads', status, debouncedSearch),
    // CS-61: MANDATORY. Without this the query can run before the session
    // resolves, building `[name, undefined, ...]` - which merges every owner
    // back into one bucket and looks owner-scoped in the source.
    enabled: !!owner,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      apiParsed(
        `/leads?status=${status}${debouncedSearch ? `&q=${encodeURIComponent(debouncedSearch)}` : ''}${pageParam ? `&before=${pageParam}` : ''}`,
        parseLeadPage,
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
    retry: 1,
  });
  // Read-only: whichever *other* status tab on this same screen has already
  // been loaded and is known to contain leads. It issues no extra request and
  // invents nothing — an unvisited tab is simply unknown, and unknown is
  // treated as "nothing is known", not as "empty".
  const populatedSibling = statuses.find(
    (value) =>
      value !== status &&
      (cache
        .getQueryData<{ pages: { items: Lead[] }[] }>(
          ownerKey(owner, 'leads', value, debouncedSearch),
        )
        ?.pages.some((page) => page.items.length > 0) ??
        false),
  );
  // 9.02 bulk archive covers the saved leads currently listed (first 50,
  // the API bound); it never reaches into unloaded pages.
  const listedSaved =
    scope === 'saved' && status === 'saved'
      ? (leads.data?.pages.flatMap((page) => page.items) ?? [])
          .filter((lead) => lead.status === 'saved')
          .slice(0, 50)
      : [];
  const bulkArchive = useMutation({
    mutationFn: (ids: string[]) =>
      apiParsed('/leads/bulk-archive', parseBulkArchiveLeads, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ ids }),
      }),
    onSuccess: (result) => {
      if (selected && result.archived.includes(selected)) selectManually(null);
      void cache.invalidateQueries({ queryKey: ['leads'] });
    },
  });
  return (
    <section className="results saved-workspace" lang={locale}>
      <div className={styles.workspaceActions}>
        <button
          className="icon-button"
          title={localizedText(locale, 'savedLeadBackToSearch')}
          aria-label={localizedText(locale, 'savedLeadBackToSearch')}
          onClick={() => {
            if (discard()) onBack();
          }}
        >
          <ArrowLeft size={18} />
        </button>
        <h1>
          {localizedText(locale, scope === 'applications' ? 'applications' : 'savedLeadsHeading')}
        </h1>
        {scope === 'applications' ? (
          // The download attribute is load-bearing, not decorative: WebKit
          // treats a plain navigation to the export endpoint as a page load
          // even though the API answers 200 with Content-Disposition
          // attachment, so no download starts (and no Playwright download
          // event fires). Naming the file here makes every engine save the
          // CSV in place, matching the resume original-file link.
          <a
            className={styles.btnSecondary}
            href="/api/applications/export"
            download="careerscope-applications.csv"
            lang={locale}
          >
            {localizedText(locale, 'exportApplicationsCsv')}
          </a>
        ) : (
          <a
            className={styles.btnSecondary}
            href="/api/applications/export?scope=all"
            download="careerscope-leads.csv"
            lang={locale}
          >
            {localizedText(locale, 'exportAllLeadsCsv')}
          </a>
        )}
      </div>
      <div
        className={styles.tabsRow}
        role="group"
        aria-label={localizedText(locale, 'savedLeadStatusGroupLabel')}
      >
        {statuses.map((value) => (
          <button
            key={value}
            className={styles.tab}
            aria-pressed={status === value}
            onClick={() => {
              if (discard()) {
                setStatus(value);
                selectManually(null);
              }
            }}
          >
            {statusLabel(locale, value)}
          </button>
        ))}
      </div>
      {scope === 'saved' && <ManualLeadForm csrf={csrf} />}
      <div className={styles.leadTools} lang={locale}>
        <label className={styles.leadSearch}>
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">{localizedText(locale, 'leadSearchLabel')}</span>
          <input
            type="search"
            name="lead-search"
            maxLength={120}
            value={search}
            placeholder={localizedText(
              locale,
              scope === 'applications' ? 'applicationSearchPlaceholder' : 'leadSearchPlaceholder',
            )}
            aria-label={localizedText(locale, 'leadSearchLabel')}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {listedSaved.length > 0 && (
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={bulkArchive.isPending || dirty}
            onClick={() => {
              if (
                window.confirm(
                  localizedValue(locale, 'bulkArchiveConfirm', String(listedSaved.length)),
                )
              )
                bulkArchive.mutate(listedSaved.map((lead) => lead.id));
            }}
          >
            <Archive size={16} aria-hidden="true" />
            {bulkArchive.isPending
              ? localizedText(locale, 'bulkArchiving')
              : localizedText(locale, 'bulkArchiveListed')}
          </button>
        )}
        {bulkArchive.data && (
          <NoticeState tone="status">
            {localizedValue(locale, 'bulkArchiveDone', String(bulkArchive.data.archived.length))}
            {bulkArchive.data.skipped.length > 0 &&
              ` ${localizedValue(locale, 'bulkArchiveSkipped', String(bulkArchive.data.skipped.length))}`}
          </NoticeState>
        )}
        {bulkArchive.error && (
          <ErrorState
            variant="inline"
            what={localizedText(locale, 'bulkArchiveError')}
            detail={
              localizedErrorDetail(locale, bulkArchive.error) ??
              localizedText(locale, 'bulkArchiveError')
            }
          />
        )}
      </div>
      {/* An empty list has no detail column to sit beside, so the empty
          card takes the full shell measure instead of the narrow list
          track with blank canvas to its right. */}
      <div
        className={
          leads.data?.pages[0]?.items.length === 0
            ? `${styles.layout} ${styles.layoutEmpty}`
            : styles.layout
        }
      >
        <div>
          {leads.isPending && (
            <LoadingState
              variant="inline"
              message={localizedText(locale, 'savedLeadLoadingLeads')}
            />
          )}
          {leads.error && !leads.isFetchNextPageError && (
            <ErrorState
              variant="inline"
              what={localizedText(
                locale,
                scope === 'applications'
                  ? 'savedLeadLoadApplicationsError'
                  : 'savedLeadLoadSavedError',
              )}
              detail={
                localizedErrorDetail(locale, leads.error) ??
                localizedText(
                  locale,
                  scope === 'applications'
                    ? 'savedLeadLoadApplicationsError'
                    : 'savedLeadLoadSavedError',
                )
              }
              action={
                <button onClick={() => leads.refetch()}>
                  <RefreshCw size={16} />
                  {localizedText(locale, 'savedLeadRetryLeads')}
                </button>
              }
            />
          )}
          {leads.data?.pages[0]?.items.length === 0 && (
            // CS-13 AC3: this list is ALWAYS filtered by the status tabs
            // above, so an empty result has two genuinely different meanings
            // and the owner has to be able to tell them apart. When another
            // status in this same screen is already known — from its own
            // loaded query, never a guess or an invented count — to hold
            // leads, this is "nothing matches the filter you picked" and the
            // message names the status that does have them. Otherwise
            // nothing is known beyond this status, so it stays the plain
            // "nothing here yet" message and points at the one action that
            // actually populates it.
            <div className={styles.emptyListCard}>
              {scope === 'applications' ? (
                <ClipboardCheck size={28} className={styles.emptyListIcon} aria-hidden="true" />
              ) : (
                <Bookmark size={28} className={styles.emptyListIcon} aria-hidden="true" />
              )}
              <EmptyState
                variant="inline"
                className={styles.emptyListMessage}
                // Same condition as the copy: a populated sibling status means
                // data exists and only THIS filtered view is empty.
                reason={populatedSibling || debouncedSearch ? 'filtered' : 'nothing-yet'}
                message={
                  debouncedSearch
                    ? localizedText(locale, 'leadSearchEmpty')
                    : scope === 'saved'
                      ? populatedSibling
                        ? localizedValues(locale, 'savedLeadEmptyJobsSibling', [
                            statusLabel(locale, status),
                            statusLabel(locale, populatedSibling),
                          ])
                        : localizedValue(locale, 'savedLeadEmptyJobs', statusLabel(locale, status))
                      : populatedSibling
                        ? localizedValues(locale, 'savedLeadEmptyLeadsSibling', [
                            statusLabel(locale, status),
                            statusLabel(locale, populatedSibling),
                          ])
                        : localizedValue(locale, 'savedLeadEmptyLeads', statusLabel(locale, status))
                }
              />
              {scope === 'saved' && !debouncedSearch && !populatedSibling && (
                <Link
                  className={`${styles.btnSecondary} ${styles.emptyListAction}`}
                  href="/jobs"
                  prefetch={false}
                >
                  {localizedText(locale, 'findJobs')}
                </Link>
              )}
              {scope === 'applications' &&
                status === 'applied' &&
                !debouncedSearch &&
                !populatedSibling && (
                  <Link
                    className={`${styles.btnSecondary} ${styles.emptyListAction}`}
                    href="/saved"
                    prefetch={false}
                  >
                    {localizedText(locale, 'savedLeadOpenSavedJobs')}
                  </Link>
                )}
            </div>
          )}
          <nav className={styles.list} aria-label={localizedText(locale, 'savedLeadListLabel')}>
            {leads.data?.pages
              .flatMap((page) => page.items)
              .map((lead) => (
                <button
                  key={lead.id}
                  className={styles.leadCard}
                  aria-current={selected === lead.id ? 'true' : undefined}
                  onClick={() => {
                    if (selected !== lead.id && discard()) selectManually(lead.id);
                  }}
                >
                  <span className={styles.leadCardIdentity}>
                    <strong>{lead.data.title}</strong>
                    <span>{lead.data.company}</span>
                    {lead.data.location && <small>{lead.data.location}</small>}
                    {scope === 'saved' && lead.tags.length > 0 && (
                      <span
                        className={styles.tagList}
                        aria-label={localizedText(locale, 'savedLeadTagsLabel')}
                      >
                        {lead.tags.map((tag) => (
                          <span className={styles.tag} key={tag}>
                            {tag}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  <span className={styles.leadCardMeta}>
                    <span className={styles.statusBadge} data-status={lead.status}>
                      <span className={styles.statusDot} aria-hidden="true" />
                      {statusLabel(locale, lead.status)}
                    </span>
                    {lead.data.match && (
                      <span className={styles.leadCardMatch}>
                        {localizedValue(
                          locale,
                          'savedLeadMatchPercent',
                          Math.round(lead.data.match.score * 100),
                        )}
                      </span>
                    )}
                  </span>
                </button>
              ))}
          </nav>
          {leads.hasNextPage && (
            <>
              <button disabled={leads.isFetchingNextPage} onClick={() => leads.fetchNextPage()}>
                {localizedText(
                  locale,
                  leads.isFetchNextPageError ? 'savedLeadRetryMore' : 'savedLeadMore',
                )}
              </button>
              {leads.isFetchNextPageError && (
                <NoticeState tone="status">
                  {localizedText(locale, 'savedLeadLoadMoreError')}
                </NoticeState>
              )}
            </>
          )}
        </div>
        {!selected && leads.data?.pages[0]?.items.length !== 0 ? (
          <EmptyState
            variant="inline"
            reason="awaiting-input"
            message={localizedText(locale, 'savedLeadSelect')}
          />
        ) : !selected ? null : detail.isPending ? (
          <LoadingState variant="inline" message={localizedText(locale, 'savedLeadLoadingLead')} />
        ) : detail.error ? (
          <ErrorState
            variant="inline"
            what={localizedText(locale, 'savedLeadOpenError')}
            detail={
              localizedErrorDetail(locale, detail.error) ??
              localizedText(locale, 'savedLeadOpenError')
            }
            action={
              <button onClick={() => detail.refetch()}>
                <RefreshCw size={16} />
                {localizedText(locale, 'savedLeadRetryLead')}
              </button>
            }
          />
        ) : (
          detail.data && (
            <LeadEditor
              key={`${detail.data.id}:${detail.data.revision}`}
              record={detail.data}
              csrf={csrf}
              onDirty={markDirty}
              allowedStatuses={statuses}
              onStatus={(next) => {
                // Independent Reviewer finding 1, 2026-09-23: a status change
                // that lands outside this screen's own scope (e.g. archiving
                // a lead from /applications) must not silently reassign the
                // visible tab filter to a status this screen doesn't show -
                // that left no tab highlighted and quietly listed the other
                // screen's leads. Deselect instead; the list itself already
                // refetches and the now out-of-scope lead simply drops out.
                if (statuses.includes(next)) setStatus(next);
                else selectManually(null);
              }}
            />
          )
        )}
      </div>
    </section>
  );
}

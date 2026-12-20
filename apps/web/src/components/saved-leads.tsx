'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  Bookmark,
  CalendarClock,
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
  parseLead,
  parseLeadByJob,
  parseLeadHistoryPage,
  parseLeadPage,
  parsePossibleDuplicates,
  parseResumeList,
  type Lead,
} from '../lib/api-schemas';
import { shouldSyncSelection } from '../lib/dashboard-state';
import { useOwner, ownerKey } from '../lib/session';
import {
  interfaceLocaleTag,
  localizedText,
  localizedValue,
  useInterfaceLocale,
} from '../lib/locale';
import MatchEvidence from './match-evidence';
import InterviewOrganizer from './interview-organizer';
import InterviewDrawer from './interview-drawer';
import { EmptyState, ErrorState, LoadingState } from './ui-states';
import styles from './saved-leads.module.css';

// The real, complete backend status pipeline (packages/core/src/leads.ts:
// leadStatusSchema) — every one of these six must stay reachable in the UI.
// Collapsing them down to just "Saved"/"Archived" (as an earlier version of
// this page did) hides four real states a lead can genuinely be in.
function statusLabel(status: Lead['status']): string {
  return (
    {
      saved: 'Saved',
      applied: 'Applied',
      interviewing: 'Interviewing',
      offer: 'Offer',
      rejected: 'Rejected',
      withdrawn: 'Withdrawn',
      archived: 'Archived',
    } satisfies Record<Lead['status'], string>
  )[status];
}

const SOURCE_NAMES: Record<string, string> = {
  remoteok: 'Remote OK',
  himalayas: 'Himalayas',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  workable: 'Workable',
};

// Real-file-type label only — CareerScope has no stored filename, so a
// fabricated one is never shown (Visual Designer spec, 2026-09-23).
function resumeKind(contentType: string | undefined): string {
  if (!contentType) return 'Resume';
  if (contentType.includes('pdf')) return 'Resume (PDF)';
  if (contentType.includes('word') || contentType.includes('officedocument'))
    return 'Resume (DOCX)';
  return 'Resume';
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

function applicationLinkCheckLabel(record: Lead): string {
  if (!record.livenessCheckedAt) return 'Not checked';
  switch (record.livenessStatus) {
    case 'live':
      return 'Link responded; applications may still be closed.';
    case 'stale':
      return 'Application URL returned not found at the last check.';
    case 'unknown':
      return 'The last check could not confirm whether the link works.';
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
    const label =
      save.isPending || existing.isPending
        ? 'Saving…'
        : !hydratedLead
          ? 'Save job'
          : currentStatus === 'archived'
            ? 'Removed from saved — open archived lead'
            : 'Saved — remove from saved';
    return (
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
    );
  }
  return (
    <div className="save-job">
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
        {hydratedLead
          ? (undo.data ?? hydratedLead).status === 'archived'
            ? 'Open Archived Lead'
            : 'Open Saved Lead'
          : 'Save Job'}
      </button>
      {justSaved && (
        <button
          type="button"
          className="save-undo"
          disabled={undo.isPending}
          onClick={() => undo.mutate(hydratedLead!)}
        >
          Saved. Undo?
        </button>
      )}
      {undo.data?.status === 'archived' && <span role="status">Undone — moved to Archived.</span>}
      {save.error && (
        <ErrorState variant="inline" what="Could not save this job." detail={save.error.message} />
      )}
      {undo.error && (
        <ErrorState variant="inline" what="Could not undo that save." detail={undo.error.message} />
      )}
    </div>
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
  const [applicationMethod, setApplicationMethod] = useState('Employer website');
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
  return (
    <article aria-label="Lead details">
      <header className={styles.header}>
        <div className={styles.headerMain}>
          <span className={styles.companyTile} aria-hidden="true">
            {record.data.company.charAt(0).toUpperCase()}
          </span>
          <div className={styles.headerText}>
            <h1>{record.data.title}</h1>
            <p className={styles.company}>{record.data.company}</p>
            <div className={styles.metaRow}>
              <span>{record.data.location || 'Location not provided'}</span>
              <span>{SOURCE_NAMES[record.data.source] ?? record.data.source}</span>
              {record.data.postedAt && (
                <span>Posted {absoluteDate(record.data.postedAt, localeTag)}</span>
              )}
            </div>
            {historyEntries[0] && (
              <p className={styles.latestChange}>
                Latest recorded status change:{' '}
                {absoluteDate(historyEntries[0].createdAt, localeTag)}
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
                      {localizedValue(locale, 'duplicateWarningStatus', statusLabel(entry.status))}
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
            {statusLabel(record.status)}
          </span>
          <div className={styles.headerButtons}>
            {postingHref ? (
              <a
                className={styles.btnPrimary}
                href={postingHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open job posting <ExternalLink size={16} aria-hidden="true" />
              </a>
            ) : (
              <span className={styles.btnSecondary} aria-disabled="true">
                Posting link not available
              </span>
            )}
            <a href="#lead-notes" className={styles.btnSecondary}>
              {record.notes ? 'Edit notes' : 'Add note'}
            </a>
          </div>
        </div>
      </header>

      <div className={styles.grid}>
        <section className={styles.card} aria-label="Job details">
          <h2>Job Details</h2>
          <dl className={styles.detailList}>
            <dt>Job title</dt>
            <dd>{record.data.title}</dd>
            <dt>Company</dt>
            <dd>{record.data.company}</dd>
            <dt>Location</dt>
            <dd>{record.data.location || 'Not provided'}</dd>
            <dt>Posted</dt>
            <dd>
              {record.data.postedAt
                ? absoluteDate(record.data.postedAt, localeTag)
                : 'Not provided'}
            </dd>
            <dt>Source</dt>
            <dd>{SOURCE_NAMES[record.data.source] ?? record.data.source}</dd>
            {links.length > 1 && (
              <>
                <dt>Recorded posting sources</dt>
                <dd>
                  <ul aria-label="Recorded posting sources" className={styles.postingSources}>
                    {links.map((link) => (
                      <li key={`${link.source}:${link.url}`}>
                        <a href={link.url} target="_blank" rel="noopener noreferrer">
                          {SOURCE_NAMES[link.source] ?? link.source}
                        </a>
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
            <dt>Application link check</dt>
            <dd>
              {applicationLinkCheckLabel(record)}
              {record.livenessCheckedAt && (
                <>
                  {' Checked '}
                  <time dateTime={record.livenessCheckedAt}>
                    {absoluteDate(record.livenessCheckedAt, localeTag)}
                  </time>
                </>
              )}
            </dd>
          </dl>
        </section>

        <section className={styles.card} aria-label="Application timeline">
          <h2>Application Timeline</h2>
          <p className={styles.cardSubtitle}>Recorded changes only.</p>
          {history.isPending && <LoadingState variant="inline" message="Loading history…" />}
          {history.error && (
            <ErrorState
              variant="inline"
              what="Could not load this lead's timeline."
              detail={history.error.message}
              action={
                <button onClick={() => history.refetch()}>
                  <RefreshCw size={16} aria-hidden="true" />
                  Retry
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
              message="No status changes recorded yet."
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
                    <span className={styles.timelineLatestLabel}>Latest recorded</span>
                  )}
                  <p className={styles.timelineTitle}>
                    {entry.revision === 1
                      ? `Status recorded: ${statusLabel(entry.status)}`
                      : entry.previousStatus
                        ? `Changed from ${statusLabel(entry.previousStatus)} to ${statusLabel(entry.status)}`
                        : `Changed to ${statusLabel(entry.status)}`}
                  </p>
                  <p className={styles.timelineTime}>{absoluteDate(entry.createdAt, localeTag)}</p>
                  <p className={styles.timelineMeta}>
                    Revision {entry.revision}
                    {entry.notesChanged ? ' — Notes also changed' : ''}
                    {entry.applicationEvidenceChanged
                      ? ' — Candidate-reported application evidence updated'
                      : ''}
                    {entry.tagsChanged ? ' — Saved-job tags updated' : ''}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {historyEntries.length > 6 && !showAllHistory && (
            <button type="button" onClick={() => setShowAllHistory(true)}>
              Show older changes
            </button>
          )}
          {history.hasNextPage && showAllHistory && (
            <button disabled={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>
              Older History
            </button>
          )}
          <p className={styles.tzNote}>Times shown in your local timezone.</p>
        </section>

        <section className={styles.card} aria-label="Candidate-reported application evidence">
          <h2>Application Evidence</h2>
          {record.applicationEvidence ? (
            <>
              <p>
                Candidate-reported only. This record does not confirm that an employer or ATS
                received or acknowledged the application.
              </p>
              <dl className={styles.detailList}>
                <dt>Method</dt>
                <dd>{record.applicationEvidence.method}</dd>
                <dt>Reported application time</dt>
                <dd>{absoluteDate(record.applicationEvidence.appliedAt, localeTag)}</dd>
                <dt>Confirmation reported</dt>
                <dd>
                  {record.applicationEvidence.confirmation === 'unknown'
                    ? 'Not recorded'
                    : record.applicationEvidence.confirmation === 'received'
                      ? 'Candidate reports receiving confirmation'
                      : 'Candidate reports no confirmation'}
                </dd>
                <dt>Evidence source</dt>
                <dd>{record.applicationEvidence.source || 'Not provided'}</dd>
                <dt>Candidate confidence</dt>
                <dd>
                  {record.applicationEvidence.confidence === 'unknown'
                    ? 'Not recorded'
                    : record.applicationEvidence.confidence}
                </dd>
              </dl>
            </>
          ) : (
            <EmptyState
              variant="inline"
              reason="awaiting-input"
              message="No candidate-reported application evidence has been recorded."
            />
          )}
        </section>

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
              <p role="status">{localizedText(locale, 'acknowledgementSaved')}</p>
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
                detail={recordAcknowledgement.error.message}
              />
            )}
          </section>
        )}

        <section
          className={`${styles.card} ${styles.actionsCard}`}
          aria-label="Application actions"
        >
          <h2>Application Actions</h2>
          <div className={styles.actionsList}>
            {postingHref && (
              <a
                className={styles.btnPrimary}
                href={postingHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open job posting <ExternalLink size={16} aria-hidden="true" />
              </a>
            )}
            <label className={styles.statusSelect}>
              Status
              <select
                value={record.status}
                disabled={pending}
                onChange={(event) => {
                  const next = event.target.value as Lead['status'];
                  if (next === record.status) return;
                  if (
                    window.confirm(
                      `Change status to "${statusLabel(next)}" and save current notes and tags?`,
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
                    {statusLabel(value)}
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
                {['saved', 'archived'].includes(record.status)
                  ? 'Record application'
                  : 'Add application evidence'}
              </button>
            )}
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={pending || record.status === 'archived'}
              onClick={() => {
                if (
                  window.confirm(
                    'Archive this lead in CareerScope and save current notes and tags?',
                  )
                )
                  save.mutate({ status: 'archived', ...changedTags });
              }}
            >
              <Archive size={16} aria-hidden="true" />
              Archive in CareerScope
            </button>
            {record.status === 'archived' && (
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={pending}
                onClick={() => {
                  if (window.confirm('Restore this lead to Saved and save current notes and tags?'))
                    save.mutate({ status: 'saved', ...changedTags });
                }}
              >
                <Undo2 size={16} aria-hidden="true" />
                Restore Lead
              </button>
            )}
            {pending && <p role="status">Saving…</p>}
            {(save.error || reload.error) && (
              <ErrorState
                variant="inline"
                what="Could not save this lead."
                detail={save.error?.message ?? reload.error?.message ?? ''}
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
                  if (window.confirm('Discard unsaved notes and reload this lead?'))
                    reload.mutate();
                }}
              >
                <RefreshCw size={16} aria-hidden="true" />
                Discard Edits and Reload
              </button>
            )}
          </div>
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
              <h3>Record your application</h3>
              <p>
                This records your report only. CareerScope does not submit the application or verify
                an employer response.
              </p>
              <label>
                Application method
                <input
                  required
                  maxLength={120}
                  value={applicationMethod}
                  onChange={(event) => setApplicationMethod(event.target.value)}
                />
              </label>
              <label>
                Date and time you applied
                <input
                  required
                  type="datetime-local"
                  value={appliedAtLocal}
                  onChange={(event) => setAppliedAtLocal(event.target.value)}
                />
              </label>
              <label>
                Did you receive a confirmation?
                <select
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value as typeof confirmation)}
                >
                  <option value="unknown">Not recorded</option>
                  <option value="received">I received one</option>
                  <option value="not_received">I did not receive one</option>
                </select>
              </label>
              <label>
                Evidence source (optional)
                <input
                  maxLength={160}
                  value={evidenceSource}
                  onChange={(event) => setEvidenceSource(event.target.value)}
                />
              </label>
              <label>
                Your confidence in this record
                <select
                  value={confidence}
                  onChange={(event) => setConfidence(event.target.value as typeof confidence)}
                >
                  <option value="unknown">Not recorded</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </label>
              <button type="submit" className={styles.btnPrimary} disabled={pending}>
                {pending ? 'Recording…' : 'Record I applied'}
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={pending}
                onClick={() => setApplicationEvidenceOpen(false)}
              >
                Cancel
              </button>
            </form>
          )}
        </section>
      </div>

      {record.data.match && (
        <section className={styles.card} aria-label="Match evidence" style={{ marginBottom: 24 }}>
          <MatchEvidence match={record.data.match} />
        </section>
      )}

      <section className={styles.descriptionCard} aria-label="Job description">
        <h2>Job Description</h2>
        <p className={styles.descriptionBody}>
          {record.data.description || 'Description not available.'}
        </p>
      </section>

      <div className={styles.lowerGrid}>
        <section className={styles.card} aria-label="Documents">
          <h2>Documents</h2>
          {resumes.isError && (
            <ErrorState
              variant="inline"
              what="Could not load account resumes."
              detail={latestResume ? 'Showing the last loaded resume.' : ''}
              action={
                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={resumes.isFetching}
                  onClick={() => void resumes.refetch()}
                >
                  Retry account resumes
                </button>
              }
            />
          )}
          {resumes.isPending ? (
            <LoadingState variant="inline" message="Loading…" />
          ) : latestResume ? (
            <>
              <div className={styles.documentRow}>
                <FileText size={18} aria-hidden="true" />
                <span>
                  {resumeKind(undefined)} — uploaded{' '}
                  {absoluteDate(latestResume.createdAt, localeTag)}
                </span>
              </div>
              <p className={styles.documentClarification}>
                Account resume; not a record of what was submitted for this specific application.
              </p>
            </>
          ) : resumes.isError ? null : (
            <EmptyState variant="inline" reason="nothing-yet" message="No resume uploaded." />
          )}
        </section>

        {allowedStatuses.includes('saved') && (
          <section className={styles.card} aria-label="Saved-job tags" id="lead-tags">
            <h2>Your tags</h2>
            {record.tags.length > 0 && (
              <ul className={styles.tagList} aria-label="Current saved-job tags">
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
                <span>Comma-separated tags</span>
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
                Up to 12 tags, 32 characters each. Separate tags with commas.
              </p>
              <button
                type="submit"
                className={styles.btnSecondary}
                disabled={pending || tagsText === record.tags.join(', ')}
              >
                {pending ? 'Saving…' : 'Save Tags'}
              </button>
            </form>
          </section>
        )}
        <section className={styles.card} aria-label="Your notes" id="lead-notes">
          <h2>Your Notes</h2>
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
              <span className="sr-only">Notes</span>
              <textarea
                name="notes"
                maxLength={10000}
                value={notes}
                disabled={pending}
                placeholder="No notes added."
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
              Save Notes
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

      <section className={styles.aiPanel} aria-label="AI insights">
        <div className={styles.aiPanelHeader}>
          <h2>
            <Sparkles size={16} aria-hidden="true" /> AI Insights &amp; Suggestions
          </h2>
          <span className={styles.aiBadge}>Not available yet</span>
        </div>
        <p className={styles.aiBody}>
          CareerScope&apos;s AI features are not enabled in this build.
        </p>
      </section>
    </article>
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
    if (dirty && !window.confirm('Discard unsaved changes to this saved job?')) return false;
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
    <section className="results saved-workspace">
      <div className={styles.workspaceActions}>
        <button
          className="icon-button"
          title="Back to search"
          aria-label="Back to search"
          onClick={() => {
            if (discard()) onBack();
          }}
        >
          <ArrowLeft size={18} />
        </button>
        <h1>{scope === 'applications' ? 'Applications' : 'Saved Leads'}</h1>
        {scope === 'applications' ? (
          <a className={styles.btnSecondary} href="/api/applications/export" lang={locale}>
            {localizedText(locale, 'exportApplicationsCsv')}
          </a>
        ) : (
          <a
            className={styles.btnSecondary}
            href="/api/applications/export?scope=all"
            lang={locale}
          >
            {localizedText(locale, 'exportAllLeadsCsv')}
          </a>
        )}
      </div>
      <div className={styles.tabsRow} role="group" aria-label="Lead status">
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
            {statusLabel(value)}
          </button>
        ))}
      </div>
      <div className={styles.leadTools} lang={locale}>
        <label className={styles.leadSearch}>
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">{localizedText(locale, 'leadSearchLabel')}</span>
          <input
            type="search"
            name="lead-search"
            maxLength={120}
            value={search}
            placeholder={localizedText(locale, 'leadSearchPlaceholder')}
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
          <p role="status">
            {localizedValue(locale, 'bulkArchiveDone', String(bulkArchive.data.archived.length))}
            {bulkArchive.data.skipped.length > 0 &&
              ` ${localizedValue(locale, 'bulkArchiveSkipped', String(bulkArchive.data.skipped.length))}`}
          </p>
        )}
        {bulkArchive.error && (
          <ErrorState
            variant="inline"
            what={localizedText(locale, 'bulkArchiveError')}
            detail={bulkArchive.error.message}
          />
        )}
      </div>
      <div className={styles.layout}>
        <div>
          {leads.isPending && <LoadingState variant="inline" message="Loading leads..." />}
          {leads.error && !leads.isFetchNextPageError && (
            <ErrorState
              variant="inline"
              what={`Could not load your ${scope === 'applications' ? 'applications' : 'saved leads'}.`}
              detail={leads.error.message}
              action={
                <button onClick={() => leads.refetch()}>
                  <RefreshCw size={16} />
                  Retry Leads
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
            <EmptyState
              variant="inline"
              // Same condition as the copy: a populated sibling status means
              // data exists and only THIS filtered view is empty.
              reason={populatedSibling || debouncedSearch ? 'filtered' : 'nothing-yet'}
              message={
                debouncedSearch
                  ? localizedText(locale, 'leadSearchEmpty')
                  : scope === 'saved'
                    ? populatedSibling
                      ? `No jobs with status “${statusLabel(status)}”. That is this status filter only — “${statusLabel(populatedSibling)}” has jobs; choose it above to see them.`
                      : `No jobs with status “${statusLabel(status)}” yet.`
                    : populatedSibling
                      ? `No leads with status “${statusLabel(status)}”. That is this status filter only — “${statusLabel(populatedSibling)}” has leads; choose it above to see them.`
                      : `No leads with status “${statusLabel(status)}” yet. Open a saved job and record its application to start tracking it here.`
              }
            />
          )}
          {scope === 'saved' &&
            !debouncedSearch &&
            leads.data?.pages[0]?.items.length === 0 &&
            !populatedSibling && (
              <Link className={styles.btnSecondary} href="/jobs" prefetch={false}>
                Find jobs
              </Link>
            )}
          {scope === 'applications' &&
            status === 'applied' &&
            !debouncedSearch &&
            leads.data?.pages[0]?.items.length === 0 &&
            !populatedSibling && (
              <Link className={styles.btnSecondary} href="/saved" prefetch={false}>
                Open saved jobs
              </Link>
            )}
          <nav className={styles.list} aria-label="Saved lead list">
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
                      <span className={styles.tagList} aria-label="Saved-job tags">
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
                      {statusLabel(lead.status)}
                    </span>
                    {lead.data.match && (
                      <span className={styles.leadCardMatch}>
                        {Math.round(lead.data.match.score * 100)}% match
                      </span>
                    )}
                  </span>
                </button>
              ))}
          </nav>
          {leads.hasNextPage && (
            <>
              <button disabled={leads.isFetchingNextPage} onClick={() => leads.fetchNextPage()}>
                {leads.isFetchNextPageError ? 'Retry more leads' : 'More Leads'}
              </button>
              {leads.isFetchNextPageError && (
                <p role="status">
                  Could not load more leads. The leads already shown are unchanged.
                </p>
              )}
            </>
          )}
        </div>
        {!selected && leads.data?.pages[0]?.items.length !== 0 ? (
          <EmptyState variant="inline" reason="awaiting-input" message="Select a lead." />
        ) : !selected ? null : detail.isPending ? (
          <LoadingState variant="inline" message="Loading lead..." />
        ) : detail.error ? (
          <ErrorState
            variant="inline"
            what="Could not open this lead."
            detail={detail.error.message}
            action={
              <button onClick={() => detail.refetch()}>
                <RefreshCw size={16} />
                Retry Lead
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

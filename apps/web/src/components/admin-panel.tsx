'use client';

/**
 * Administration (16.03): moderation queue, privacy (DSAR) queue with
 * execution, employer (16.06), referrer (14.02) and candidate claim
 * (16.05, claims-only) verification queues, content management (16.11:
 * built-in guide registry plus the database-backed
 * draft/review/schedule/publish editor), audit log and super-admin role
 * assignment. Sections render only
 * for permissions the API confirms for this account; every decision is
 * audited server-side in the same transaction.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  CalendarClock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiJson, apiParsed } from '@/lib/api';
import {
  parseAdminAiUsage,
  parseAdminAnalytics,
  parseAdminEmployerDecision,
  parseAdminEmployers,
  parseAdminReferrerDecision,
  parseAdminReferrers,
  parseAdminCandidateDecision,
  parseAdminCandidates,
  parseAdminContent,
  parseAdminContentEntry,
  type AdminContentEntry,
  type CandidateClaimStatus,
  parseAdminMe,
  parseAdminProviders,
  parseAdminUsers,
  parseAuditEntries,
  parseFraudInvestigations,
  parseModerationCases,
  parseModerationQuality,
  parsePrivacyRequests,
  parseReleaseStatus,
  parseSystemHealth,
} from '@/lib/api-schemas';
import {
  contentAdminSummary,
  emptyContentEditorForm,
  NEW_CONTENT_DRAFT_KEY,
  settleContentEditorFormAfterSave,
  switchContentEditorForm,
  type ContentEditorDrafts,
  type ContentEditorFormDraft,
} from '@/lib/content-registry';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './insights-admin.module.css';

const post = (path: string, body: unknown) =>
  apiJson(path, { method: 'POST', body: JSON.stringify(body) });

// Layout effects flush synchronously with the commit, so a ref updated
// here can never lag a keystroke that has already rendered; on the
// server (where layout effects warn and never run) fall back to a
// passive effect, which is equally inert there.
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected' | 'suspended';
type VerificationDecision = 'verified' | 'rejected' | 'suspended';
type LocaleKey = Parameters<typeof localizedText>[1];

const verificationStatusKeys: Record<VerificationStatus, LocaleKey> = {
  unverified: 'adminVerificationStatusUnverified',
  pending: 'adminVerificationStatusPending',
  verified: 'adminVerificationStatusVerified',
  rejected: 'adminVerificationStatusRejected',
  suspended: 'adminVerificationStatusSuspended',
};

const verificationStatuses: VerificationStatus[] = [
  'unverified',
  'pending',
  'verified',
  'rejected',
  'suspended',
];

/** Editorial status labels for the content registry and editor (16.11). */
type AdminContentStatus = AdminContentEntry['status'];
const contentStatusKeys: Record<AdminContentStatus, LocaleKey> = {
  draft: 'adminContentStatusDraft',
  in_review: 'adminContentStatusInReview',
  scheduled: 'adminContentStatusScheduled',
  published: 'adminContentStatusPublished',
  archived: 'adminContentStatusArchived',
};

/**
 * Decisions offered per status, mirroring the server transition table
 * for both employer and referrer verification: pending may be verified
 * or rejected, verified may be suspended, and every other state waits
 * on the owner claiming or requesting review again.
 */
function verificationDecisions(status: VerificationStatus): VerificationDecision[] {
  if (status === 'pending') return ['verified', 'rejected'];
  if (status === 'verified') return ['suspended'];
  return [];
}

/**
 * Candidate claim review (16.05), claims-only: pending may be marked
 * reviewed (`verified_claim`, never identity verified) or rejected, a
 * reviewed claim may be suspended, and every other state waits on the
 * candidate. Mirrors the server transition table.
 */
type CandidateClaimDecision = 'verified_claim' | 'rejected' | 'suspended' | 'pending';
const candidateClaimStatuses: Array<Exclude<CandidateClaimStatus, 'none'>> = [
  'pending',
  'verified_claim',
  'rejected',
  'suspended',
  'withdrawn',
];
const candidateClaimStatusKeys: Record<Exclude<CandidateClaimStatus, 'none'>, LocaleKey> = {
  pending: 'candidateVerificationStatusPending',
  verified_claim: 'candidateVerificationStatusVerifiedClaim',
  rejected: 'candidateVerificationStatusRejected',
  suspended: 'candidateVerificationStatusSuspended',
  withdrawn: 'candidateVerificationStatusWithdrawn',
};
function candidateClaimDecisions(status: CandidateClaimStatus): CandidateClaimDecision[] {
  if (status === 'pending') return ['verified_claim', 'rejected'];
  if (status === 'verified_claim') return ['suspended'];
  if (status === 'suspended') return ['pending'];
  return [];
}

/** Open a fraud investigation (16.08) from one moderation case, with its own summary field. */
function OpenInvestigation({
  caseId,
  pending,
  onOpen,
}: {
  caseId: string;
  pending: boolean;
  onOpen: (caseId: string, summary: string) => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [summary, setSummary] = useState('');
  return (
    <span className={styles.row}>
      <input
        aria-label={t('adminInvestigationSummary')}
        placeholder={t('adminInvestigationSummary')}
        maxLength={1000}
        value={summary}
        onChange={(event) => setSummary(event.target.value)}
      />
      <button
        type="button"
        disabled={pending || summary.trim().length === 0}
        onClick={() => onOpen(caseId, summary.trim())}
      >
        {t('adminInvestigationOpen')}
      </button>
    </span>
  );
}

/** Add one bounded evidence note (16.08) to an active investigation. */
function AddEvidence({
  investigationId,
  pending,
  onAdd,
}: {
  investigationId: string;
  pending: boolean;
  onAdd: (investigationId: string, note: string) => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [note, setNote] = useState('');
  return (
    <span className={styles.row}>
      <input
        aria-label={t('adminInvestigationEvidence')}
        placeholder={t('adminInvestigationEvidence')}
        maxLength={2000}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <button
        type="button"
        disabled={pending || note.trim().length === 0}
        onClick={() => onAdd(investigationId, note.trim())}
      >
        {t('adminInvestigationAddEvidence')}
      </button>
    </span>
  );
}

/** One editable section in the content editor: heading plus body text. */
type ContentSectionDraft = { heading: string; body: string };

/**
 * Serialise editor sections for the API: blank lines separate paragraphs
 * and lines starting with "- " become bullets, matching how a stored
 * entry is loaded back into the editor below.
 */
function contentSectionsPayload(sections: ContentSectionDraft[]) {
  return sections.map((section) => {
    const paragraphs: string[] = [];
    const bullets: string[] = [];
    for (const block of section.body.split(/\n\s*\n/)) {
      const lines = block
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const bulletLines = lines.filter((line) => line.startsWith('- '));
      if (lines.length > 0 && bulletLines.length === lines.length)
        bullets.push(...lines.map((line) => line.slice(2).trim()));
      else if (lines.length > 0) paragraphs.push(lines.join(' '));
    }
    return {
      heading: section.heading.trim(),
      paragraphs,
      ...(bullets.length > 0 ? { bullets } : {}),
    };
  });
}

function contentSectionDrafts(entry: AdminContentEntry): ContentSectionDraft[] {
  return entry.sections.map((section) => ({
    heading: section.heading,
    body: [
      ...section.paragraphs,
      ...(section.bullets && section.bullets.length > 0
        ? [section.bullets.map((bullet) => `- ${bullet}`).join('\n')]
        : []),
    ].join('\n\n'),
  }));
}

/**
 * Database-backed content editor (16.11). Drafts stay private, review
 * freezes the working copy, publishing changes what readers see now and
 * scheduling changes it at the chosen future time; the server enforces
 * every transition and audits it.
 */
function ContentEditor({
  entries,
  pending,
  onCreate,
  onSave,
  onTransition,
}: {
  entries: AdminContentEntry[];
  pending: boolean;
  /** Resolve true only when the server confirms, so a failed save keeps the form. */
  onCreate: (payload: unknown) => Promise<boolean>;
  onSave: (id: string, payload: unknown) => Promise<boolean>;
  onTransition: (id: string, to: AdminContentStatus, publishAt?: string) => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [slug, setSlug] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [metaTitle, setMetaTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [sections, setSections] = useState<ContentSectionDraft[]>([{ heading: '', body: '' }]);
  const [scheduleAt, setScheduleAt] = useState<Record<string, string>>({});
  const [scheduleReady, setScheduleReady] = useState<Record<string, boolean>>({});
  // Unsaved forms for targets the editor has switched away from, so
  // selecting another guide never discards in-progress edits.
  const [drafts, setDrafts] = useState<ContentEditorDrafts>({});

  const currentForm = (): ContentEditorFormDraft => ({
    slug,
    title,
    summary,
    metaTitle,
    metaDescription,
    sections,
  });
  const applyForm = (form: ContentEditorFormDraft) => {
    setSlug(form.slug);
    setTitle(form.title);
    setSummary(form.summary);
    setMetaTitle(form.metaTitle);
    setMetaDescription(form.metaDescription);
    setSections(form.sections);
  };
  // Leave the current target for `nextKey`, stashing the current form
  // unless it is being discarded (explicit cancel or confirmed save);
  // a stashed draft for the next target wins over `nextForm`.
  const leaveFor = (nextKey: string, nextForm: ContentEditorFormDraft, stashCurrent: boolean) => {
    const switched = switchContentEditorForm({
      drafts,
      currentKey: editingId ?? NEW_CONTENT_DRAFT_KEY,
      currentForm: currentForm(),
      nextKey,
      nextForm,
      stashCurrent,
    });
    setDrafts(switched.drafts);
    setEditingId(nextKey === NEW_CONTENT_DRAFT_KEY ? null : nextKey);
    applyForm(switched.form);
  };
  const reset = () => leaveFor(NEW_CONTENT_DRAFT_KEY, emptyContentEditorForm(), false);
  // Latest editor state for settling a confirmed save: the click
  // handler's closure predates keystrokes typed while the save is in
  // flight, so the completion must read current values, not captured
  // ones, or those keystrokes would be cleared by the success reset.
  // The ref is refreshed in a layout effect, not a passive one: a save
  // completing between a keystroke's commit and the passive-effect
  // flush would otherwise settle against the pre-keystroke snapshot
  // and wipe that keystroke.
  const latestEditorRef = useRef({ drafts, editingId, form: currentForm() });
  useIsomorphicLayoutEffect(() => {
    latestEditorRef.current = { drafts, editingId, form: currentForm() };
  });
  const startEdit = (entry: AdminContentEntry) =>
    leaveFor(
      entry.id,
      {
        slug: entry.slug,
        title: entry.title,
        summary: entry.summary,
        metaTitle: entry.metaTitle,
        metaDescription: entry.metaDescription,
        sections: contentSectionDrafts(entry),
      },
      true,
    );
  const payload = {
    title: title.trim(),
    summary: summary.trim(),
    metaTitle: metaTitle.trim(),
    metaDescription: metaDescription.trim(),
    sections: contentSectionsPayload(sections),
  };
  const formReady =
    (editingId !== null || slug.trim().length > 0) &&
    payload.title.length > 0 &&
    payload.summary.length > 0 &&
    payload.metaTitle.length > 0 &&
    payload.metaDescription.length > 0 &&
    payload.sections.every(
      (section) => section.heading.length > 0 && section.paragraphs.length > 0,
    );
  const transitionLabel = (entry: AdminContentEntry, to: AdminContentStatus) =>
    to === 'in_review'
      ? entry.status === 'scheduled'
        ? t('adminContentCancelSchedule')
        : t('adminContentSendReview')
      : to === 'published'
        ? t('adminContentPublish')
        : to === 'scheduled'
          ? t('adminContentSchedule')
          : to === 'archived'
            ? t('adminContentArchive')
            : entry.status === 'archived'
              ? t('adminContentRestoreDraft')
              : t('adminContentReturnDraft');
  const transitionIcon = (to: AdminContentStatus) =>
    to === 'in_review' ? (
      <Send size={16} aria-hidden="true" />
    ) : to === 'published' ? (
      <BookOpen size={16} aria-hidden="true" />
    ) : to === 'scheduled' ? (
      <CalendarClock size={16} aria-hidden="true" />
    ) : to === 'archived' ? (
      <Archive size={16} aria-hidden="true" />
    ) : (
      <RotateCcw size={16} aria-hidden="true" />
    );
  // A schedule needs a future local time, checked when the editor picks
  // it; the server re-checks the bound on the transition itself.

  return (
    <>
      {entries.length === 0 && <p className={styles.muted}>{t('adminContentEmpty')}</p>}
      <ul className={styles.list}>
        {entries.map((entry) => (
          <li key={entry.id}>
            <div className={styles.row}>
              <span>
                <strong>{entry.title}</strong> · {entry.slug}
              </span>
              <span className={styles.badge}>{t(contentStatusKeys[entry.status])}</span>
            </div>
            <p className={styles.muted}>
              {entry.hasPublishedSnapshot
                ? `${t('adminContentLiveVersion')} ${entry.publishedVersion}`
                : t('adminContentNotLive')}
              {entry.scheduledPublishAt
                ? ` · ${t('adminContentScheduledFor')} ${new Intl.DateTimeFormat(
                    locale === 'en' ? 'en-IN' : locale,
                    { dateStyle: 'medium', timeStyle: 'short' },
                  ).format(new Date(entry.scheduledPublishAt))}`
                : ''}{' '}
              ·{' '}
              {entry.problems.length === 0
                ? t('adminContentValid')
                : `${t('adminContentProblems')}: ${entry.problems.join('; ')}`}
            </p>
            {entry.status === 'in_review' && (
              <div className={styles.field}>
                <label htmlFor={`admin-content-schedule-${entry.id}`}>
                  {t('adminContentScheduleAt')}
                </label>
                <input
                  id={`admin-content-schedule-${entry.id}`}
                  type="datetime-local"
                  value={scheduleAt[entry.id] ?? ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    setScheduleAt((current) => ({ ...current, [entry.id]: value }));
                    setScheduleReady((current) => ({
                      ...current,
                      [entry.id]: !!value && new Date(value).getTime() > Date.now(),
                    }));
                  }}
                />
              </div>
            )}
            <div className={styles.actions}>
              {entry.status === 'draft' && (
                <button type="button" disabled={pending} onClick={() => startEdit(entry)}>
                  <Pencil size={16} aria-hidden="true" /> {t('adminContentEdit')}
                </button>
              )}
              {entry.nextStatuses.map((to) => (
                <button
                  key={to}
                  type="button"
                  disabled={pending || (to === 'scheduled' && !scheduleReady[entry.id])}
                  onClick={() =>
                    onTransition(
                      entry.id,
                      to,
                      to === 'scheduled'
                        ? new Date(scheduleAt[entry.id]!).toISOString()
                        : undefined,
                    )
                  }
                >
                  {transitionIcon(to)} {transitionLabel(entry, to)}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <h3>{editingId ? t('adminContentEdit') : t('adminContentNew')}</h3>
      <div className={styles.field}>
        <label htmlFor="admin-content-slug">{t('adminContentSlug')}</label>
        <input
          id="admin-content-slug"
          value={slug}
          disabled={editingId !== null}
          maxLength={80}
          onChange={(event) => setSlug(event.target.value)}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor="admin-content-title">{t('adminContentGuideTitle')}</label>
        <input
          id="admin-content-title"
          value={title}
          maxLength={160}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor="admin-content-summary">{t('adminContentSummary')}</label>
        <textarea
          id="admin-content-summary"
          value={summary}
          maxLength={400}
          rows={3}
          onChange={(event) => setSummary(event.target.value)}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor="admin-content-meta-title">{t('adminContentMetaTitle')}</label>
        <input
          id="admin-content-meta-title"
          value={metaTitle}
          maxLength={70}
          onChange={(event) => setMetaTitle(event.target.value)}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor="admin-content-meta-description">{t('adminContentMetaDescription')}</label>
        <textarea
          id="admin-content-meta-description"
          value={metaDescription}
          maxLength={200}
          rows={3}
          onChange={(event) => setMetaDescription(event.target.value)}
        />
      </div>
      {sections.map((section, index) => (
        <div key={index}>
          <div className={styles.field}>
            <label htmlFor={`admin-content-heading-${index}`}>
              {t('adminContentSectionHeading')} {index + 1}
            </label>
            <input
              id={`admin-content-heading-${index}`}
              value={section.heading}
              maxLength={160}
              onChange={(event) =>
                setSections((current) =>
                  current.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, heading: event.target.value } : item,
                  ),
                )
              }
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`admin-content-body-${index}`}>
              {t('adminContentSectionBody')} {index + 1}
            </label>
            <textarea
              id={`admin-content-body-${index}`}
              value={section.body}
              maxLength={20000}
              rows={6}
              onChange={(event) =>
                setSections((current) =>
                  current.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, body: event.target.value } : item,
                  ),
                )
              }
            />
          </div>
          {sections.length > 1 && (
            <div className={styles.actions}>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  setSections((current) => current.filter((_, itemIndex) => itemIndex !== index))
                }
              >
                <Trash2 size={16} aria-hidden="true" /> {t('adminContentRemoveSection')}
              </button>
            </div>
          )}
        </div>
      ))}
      <div className={styles.actions}>
        <button
          type="button"
          disabled={pending || sections.length >= 20}
          onClick={() => setSections((current) => [...current, { heading: '', body: '' }])}
        >
          <Plus size={16} aria-hidden="true" /> {t('adminContentAddSection')}
        </button>
        <button
          type="button"
          disabled={pending || !formReady}
          onClick={() => {
            // Clear the form only after the server confirms; a failed
            // save must leave every field intact so it can be retried.
            // Snapshot the submitted form so edits typed while the save
            // is in flight survive the success reset.
            const submittedKey = editingId ?? NEW_CONTENT_DRAFT_KEY;
            const submittedForm = currentForm();
            void (async () => {
              const saved = editingId
                ? await onSave(editingId, payload)
                : await onCreate({ slug: slug.trim(), ...payload });
              if (!saved) return;
              const latest = latestEditorRef.current;
              // Switching targets is disabled while a save is in
              // flight; if the target somehow changed, never clear
              // another target's form.
              if ((latest.editingId ?? NEW_CONTENT_DRAFT_KEY) !== submittedKey) return;
              const settled = settleContentEditorFormAfterSave({
                drafts: latest.drafts,
                currentKey: submittedKey,
                submittedForm,
                currentForm: latest.form,
              });
              setDrafts(settled.drafts);
              setEditingId(settled.key === NEW_CONTENT_DRAFT_KEY ? null : settled.key);
              // Staying on the same entry with preserved edits: the
              // live form already holds them, so do not re-apply a
              // snapshot over keystrokes still being typed.
              if (!(settled.preservedEdits && settled.key === submittedKey && editingId !== null))
                applyForm(settled.form);
            })();
          }}
        >
          <Save size={16} aria-hidden="true" />{' '}
          {editingId ? t('adminContentSaveDraft') : t('adminContentCreateDraft')}
        </button>
        {editingId && (
          <button type="button" disabled={pending} onClick={reset}>
            <X size={16} aria-hidden="true" /> {t('adminContentCancelEdit')}
          </button>
        )}
      </div>
    </>
  );
}

export default function AdminPanel() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [confirmErasure, setConfirmErasure] = useState(false);
  const [roleUserId, setRoleUserId] = useState('');
  const [role, setRole] = useState('moderator');
  const [patchName, setPatchName] = useState('');
  const [patchPhone, setPatchPhone] = useState('');
  const [patchLocation, setPatchLocation] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState('');
  const [investigationOutcome, setInvestigationOutcome] = useState('inconclusive');
  const [employerStatus, setEmployerStatus] = useState<VerificationStatus | ''>('pending');
  const [referrerStatus, setReferrerStatus] = useState<VerificationStatus | ''>('pending');
  const [candidateStatus, setCandidateStatus] = useState<
    Exclude<CandidateClaimStatus, 'none'> | ''
  >('pending');

  const me = useQuery({
    queryKey: ownerKey(owner, 'admin-me'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/admin/me', parseAdminMe, { signal }),
    retry: 1,
  });
  const permissions = new Set(me.data?.permissions ?? []);
  const moderation = useQuery({
    queryKey: ownerKey(owner, 'admin-moderation'),
    enabled: !!owner && permissions.has('moderation:read'),
    queryFn: ({ signal }) => apiParsed('/admin/moderation', parseModerationCases, { signal }),
    retry: 1,
  });
  const quality = useQuery({
    queryKey: ownerKey(owner, 'admin-moderation-quality'),
    enabled: !!owner && permissions.has('moderation:read'),
    queryFn: ({ signal }) =>
      apiParsed('/admin/moderation/quality', parseModerationQuality, { signal }),
    retry: 1,
  });
  const investigations = useQuery({
    queryKey: ownerKey(owner, 'admin-investigations'),
    enabled: !!owner && permissions.has('moderation:read'),
    queryFn: ({ signal }) =>
      apiParsed('/admin/investigations', parseFraudInvestigations, { signal }),
    retry: 1,
  });
  const privacy = useQuery({
    queryKey: ownerKey(owner, 'admin-privacy'),
    enabled: !!owner && permissions.has('privacy:read'),
    queryFn: ({ signal }) => apiParsed('/admin/privacy-requests', parsePrivacyRequests, { signal }),
    retry: 1,
  });
  // The API filters the audit log by exact action; only send values its
  // schema accepts, so partial typing never turns into a 400.
  const auditAction = /^[a-z][a-z0-9_.-]{0,127}$/.test(auditFilter.trim())
    ? auditFilter.trim()
    : '';
  const audit = useQuery({
    queryKey: ownerKey(owner, 'admin-audit', auditAction),
    enabled: !!owner && permissions.has('audit:read'),
    queryFn: ({ signal }) =>
      apiParsed(
        `/admin/audit${auditAction ? `?action=${encodeURIComponent(auditAction)}` : ''}`,
        parseAuditEntries,
        { signal },
      ),
    retry: 1,
  });
  const users = useQuery({
    queryKey: ownerKey(owner, 'admin-users', userSearch),
    enabled: !!owner && permissions.has('users:read'),
    queryFn: ({ signal }) =>
      apiParsed(
        `/admin/users${userSearch.trim() ? `?q=${encodeURIComponent(userSearch.trim())}` : ''}`,
        parseAdminUsers,
        { signal },
      ),
    retry: 1,
  });
  const analytics = useQuery({
    queryKey: ownerKey(owner, 'admin-analytics'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/analytics', parseAdminAnalytics, { signal }),
    retry: 1,
  });
  const releaseStatus = useQuery({
    queryKey: ownerKey(owner, 'admin-release-status'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/release-status', parseReleaseStatus, { signal }),
    retry: 1,
  });
  const systemHealth = useQuery({
    queryKey: ownerKey(owner, 'admin-system-health'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/system-health', parseSystemHealth, { signal }),
    retry: 1,
  });
  const providers = useQuery({
    queryKey: ownerKey(owner, 'admin-providers'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/providers', parseAdminProviders, { signal }),
    retry: 1,
  });
  const aiUsage = useQuery({
    queryKey: ownerKey(owner, 'admin-ai-usage'),
    enabled: !!owner && permissions.has('analytics:read'),
    queryFn: ({ signal }) => apiParsed('/admin/ai-usage', parseAdminAiUsage, { signal }),
    retry: 1,
  });
  const employers = useQuery({
    queryKey: ownerKey(owner, 'admin-employers', employerStatus),
    enabled: !!owner && permissions.has('employers:read'),
    queryFn: ({ signal }) =>
      apiParsed(
        `/admin/employers${employerStatus ? `?status=${employerStatus}` : ''}`,
        parseAdminEmployers,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const referrers = useQuery({
    queryKey: ownerKey(owner, 'admin-referrers', referrerStatus),
    enabled: !!owner && permissions.has('referrers:read'),
    queryFn: ({ signal }) =>
      apiParsed(
        `/admin/referrers${referrerStatus ? `?status=${referrerStatus}` : ''}`,
        parseAdminReferrers,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const candidates = useQuery({
    queryKey: ownerKey(owner, 'admin-candidates', candidateStatus),
    enabled: !!owner && permissions.has('candidates:read'),
    queryFn: ({ signal }) =>
      apiParsed(
        `/admin/candidates${candidateStatus ? `?status=${candidateStatus}` : ''}`,
        parseAdminCandidates,
        { signal },
      ),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const content = useQuery({
    queryKey: ownerKey(owner, 'admin-content'),
    enabled: !!owner && permissions.has('content:read'),
    queryFn: ({ signal }) => apiParsed('/admin/content', parseAdminContent, { signal }),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 403) && failureCount < 1,
  });
  const contentWrite = useMutation({
    mutationFn: (input: { path: string; method: 'POST' | 'PATCH'; body: unknown }) =>
      apiParsed(input.path, parseAdminContentEntry, {
        method: input.method,
        body: JSON.stringify(input.body),
      }),
    onSuccess: async () => {
      setNotice(t('adminSaved'));
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-content') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-audit') });
    },
    onError: () => setNotice(t('adminContentError')),
  });
  const decide = useMutation({
    mutationFn: (input: { path: string; body: unknown }) => post(input.path, input.body),
    onSuccess: async () => {
      setNotice(t('adminSaved'));
      setConfirmErasure(false);
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-moderation') });
      await queryClient.invalidateQueries({
        queryKey: ownerKey(owner, 'admin-moderation-quality'),
      });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-privacy') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-audit') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-users') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-investigations') });
    },
    onError: () => setNotice(t('adminLoadError')),
  });
  const verificationDecide = useMutation({
    mutationFn: (input: {
      kind: 'employers' | 'referrers';
      id: string;
      decision: VerificationDecision;
    }): Promise<{ verificationStatus: VerificationDecision }> =>
      input.kind === 'employers'
        ? apiParsed(`/admin/employers/${input.id}/verification`, parseAdminEmployerDecision, {
            method: 'POST',
            body: JSON.stringify({ decision: input.decision }),
          })
        : apiParsed(`/admin/referrers/${input.id}/verification`, parseAdminReferrerDecision, {
            method: 'POST',
            body: JSON.stringify({ decision: input.decision }),
          }),
    onSuccess: async () => {
      setNotice(t('adminSaved'));
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-employers') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-referrers') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-audit') });
    },
    onError: () => setNotice(t('adminVerificationError')),
  });
  const candidateDecide = useMutation({
    mutationFn: (input: { id: string; decision: CandidateClaimDecision }) =>
      apiParsed(`/admin/candidates/${input.id}/verification`, parseAdminCandidateDecision, {
        method: 'POST',
        body: JSON.stringify({ decision: input.decision }),
      }),
    onSuccess: async () => {
      setNotice(t('adminSaved'));
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-candidates') });
      await queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'admin-audit') });
    },
    onError: () => setNotice(t('adminVerificationError')),
  });
  const roleLabel = (value: string) =>
    value === 'super_admin'
      ? t('adminRoleSuper')
      : value === 'admin'
        ? t('adminRoleAdmin')
        : value === 'moderator'
          ? t('adminRoleModerator')
          : t('adminRoleCandidate');
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-IN' : locale, { dateStyle: 'medium' }).format(
      new Date(value),
    );
  // Built-in content registry (16.11): the code-reviewed static guides,
  // shown beside the database-backed editor below.
  const contentEntries = permissions.has('content:read') ? contentAdminSummary() : [];

  return (
    <div className={styles.page} lang={locale}>
      <header>
        <h1>{t('adminTitle')}</h1>
        <p className={styles.intro}>{t('adminIntro')}</p>
      </header>
      {me.isPending && <LoadingState variant="inline" message={t('adminTitle')} />}
      {me.error && (
        <ErrorState
          variant="inline"
          what={t('adminLoadError')}
          detail={t('pleaseTryAgain')}
          action={
            <button type="button" onClick={() => void me.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {me.data && (
        <>
          <p>
            {t('adminRole')}: <span className={styles.badge}>{roleLabel(me.data.role)}</span>
          </p>
          <p className={styles.muted}>
            {t('adminPermissions')}: {me.data.permissions.join(', ')}
          </p>
        </>
      )}
      {me.data && me.data.role === 'candidate' && (
        <section className={styles.card}>
          <p className={styles.muted}>{t('adminNoAccess')}</p>
        </section>
      )}
      {notice && (
        <NoticeState tone="status" className={styles.card}>
          {notice}
        </NoticeState>
      )}
      {permissions.has('moderation:read') && quality.data && (
        <section className={styles.card} aria-labelledby="admin-quality">
          <h2 id="admin-quality">{t('adminQuality')}</h2>
          <p className={styles.muted}>{t('adminQualityNote')}</p>
          <ul className={styles.list}>
            <li>
              {t('adminQualityDismissal')}:{' '}
              {quality.data.dismissalRate === null
                ? t('adminQualityUnknown')
                : `${Math.round(quality.data.dismissalRate * 100)}% (${quality.data.decided})`}
            </li>
            <li>
              {t('adminQualityOverturn')}:{' '}
              {quality.data.overturnRate === null
                ? t('adminQualityUnknown')
                : `${Math.round(quality.data.overturnRate * 100)}% (${quality.data.appealed})`}
            </li>
          </ul>
          {quality.data.needsAttention && (
            <NoticeState tone="alert" message={t('adminQualityAttention')} />
          )}
        </section>
      )}
      {permissions.has('moderation:read') && (
        <section className={styles.card} aria-labelledby="admin-moderation">
          <h2 id="admin-moderation">{t('adminModeration')}</h2>
          {moderation.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(moderation.data?.items ?? []).map((item) => (
              <li key={item.id}>
                <div className={styles.row}>
                  <strong>
                    {item.subjectType}: {item.subjectId}
                  </strong>
                  <span className={styles.badge}>{item.status}</span>
                </div>
                <p className={styles.muted}>
                  {item.reason}
                  {item.details ? ` — ${item.details}` : ''}
                </p>
                <div className={styles.actions}>
                  {item.status === 'open' && (
                    <button
                      type="button"
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/moderation/${item.id}/decision`,
                          body: { action: 'start_review' },
                        })
                      }
                    >
                      {t('adminStartReview')}
                    </button>
                  )}
                  {item.status === 'in_review' && (
                    <>
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/moderation/${item.id}/decision`,
                            body: { action: 'action', note: note || undefined },
                          })
                        }
                      >
                        {t('adminAction')}
                      </button>
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/moderation/${item.id}/decision`,
                            body: { action: 'dismiss', note: note || undefined },
                          })
                        }
                      >
                        {t('adminDismiss')}
                      </button>
                    </>
                  )}
                  {item.status === 'appealed' && (
                    <button
                      type="button"
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/moderation/${item.id}/decision`,
                          body: { action: 'reopen' },
                        })
                      }
                    >
                      {t('adminReopen')}
                    </button>
                  )}
                  {permissions.has('moderation:decide') && (
                    <OpenInvestigation
                      caseId={item.id}
                      pending={decide.isPending}
                      onOpen={(caseId, summary) =>
                        decide.mutate({
                          path: `/admin/moderation/${caseId}/investigations`,
                          body: { summary },
                        })
                      }
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('moderation:read') && (
        <section className={styles.card} aria-labelledby="admin-investigations">
          <h2 id="admin-investigations">{t('adminInvestigations')}</h2>
          <p className={styles.muted}>{t('adminInvestigationsNote')}</p>
          <p className={styles.muted}>{t('adminInvestigationNoSecrets')}</p>
          <div className={styles.field}>
            <label htmlFor="admin-investigation-outcome">{t('adminInvestigationOutcome')}</label>
            <select
              id="admin-investigation-outcome"
              value={investigationOutcome}
              onChange={(event) => setInvestigationOutcome(event.target.value)}
            >
              <option value="confirmed_fraud">{t('adminInvestigationOutcomeConfirmed')}</option>
              <option value="not_fraud">{t('adminInvestigationOutcomeNotFraud')}</option>
              <option value="inconclusive">{t('adminInvestigationOutcomeInconclusive')}</option>
              <option value="referred">{t('adminInvestigationOutcomeReferred')}</option>
            </select>
          </div>
          {investigations.data?.items.length === 0 && (
            <p className={styles.muted}>{t('adminEmpty')}</p>
          )}
          <ul className={styles.list}>
            {(investigations.data?.items ?? []).map((item) => (
              <li key={item.id}>
                <div className={styles.row}>
                  <strong lang="und">{item.summary}</strong>
                  <span className={styles.badge}>{item.status}</span>
                  {item.outcome && <span className={styles.badge}>{item.outcome}</span>}
                </div>
                <p className={styles.muted}>
                  {date(item.createdAt)}
                  {item.decidedAt ? ` · ${date(item.decidedAt)}` : ''}
                  {item.closedAt ? ` · ${date(item.closedAt)}` : ''}
                </p>
                {item.evidence.length > 0 && (
                  <ul className={styles.list}>
                    {item.evidence.map((entry) => (
                      <li key={entry.id}>
                        <span lang="und">{entry.note}</span>{' '}
                        <span className={styles.muted}>{date(entry.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {item.decisionNote && <p lang="und">{item.decisionNote}</p>}
                {permissions.has('moderation:decide') && (
                  <div className={styles.actions}>
                    {(item.status === 'open' || item.status === 'in_progress') && (
                      <AddEvidence
                        investigationId={item.id}
                        pending={decide.isPending}
                        onAdd={(investigationId, note) =>
                          decide.mutate({
                            path: `/admin/investigations/${investigationId}/evidence`,
                            body: { note },
                          })
                        }
                      />
                    )}
                    {item.status === 'open' && (
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/investigations/${item.id}/transition`,
                            body: { action: 'start' },
                          })
                        }
                      >
                        {t('adminInvestigationStart')}
                      </button>
                    )}
                    {(item.status === 'open' || item.status === 'in_progress') && (
                      <button
                        type="button"
                        disabled={decide.isPending || item.evidence.length === 0}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/investigations/${item.id}/transition`,
                            body: { action: 'decide', outcome: investigationOutcome },
                          })
                        }
                      >
                        {t('adminInvestigationDecide')}
                      </button>
                    )}
                    {item.status === 'decided' && (
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/investigations/${item.id}/transition`,
                            body: { action: 'close' },
                          })
                        }
                      >
                        {t('adminInvestigationClose')}
                      </button>
                    )}
                    {(item.status === 'decided' || item.status === 'closed') && (
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/investigations/${item.id}/transition`,
                            body: { action: 'reopen' },
                          })
                        }
                      >
                        {t('adminInvestigationReopen')}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('privacy:read') && (
        <section className={styles.card} aria-labelledby="admin-privacy">
          <h2 id="admin-privacy">{t('adminPrivacy')}</h2>
          <div className={styles.field}>
            <label htmlFor="admin-note">{t('adminNote')}</label>
            <input id="admin-note" value={note} onChange={(event) => setNote(event.target.value)} />
          </div>
          <div className={styles.field}>
            <label htmlFor="admin-patch-name">{t('builderName')}</label>
            <input
              id="admin-patch-name"
              value={patchName}
              onChange={(e) => setPatchName(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="admin-patch-phone">{t('builderPhone')}</label>
            <input
              id="admin-patch-phone"
              value={patchPhone}
              onChange={(e) => setPatchPhone(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="admin-patch-location">{t('builderLocation')}</label>
            <input
              id="admin-patch-location"
              value={patchLocation}
              onChange={(e) => setPatchLocation(e.target.value)}
            />
          </div>
          <label className={styles.row}>
            <span>{t('adminConfirmErasure')}</span>
            <input
              type="checkbox"
              checked={confirmErasure}
              onChange={(event) => setConfirmErasure(event.target.checked)}
            />
          </label>
          {privacy.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(privacy.data?.items ?? []).map((item) => (
              <li key={item.id}>
                <div className={styles.row}>
                  <strong>{item.type}</strong>
                  <span className={styles.badge}>{item.status}</span>
                  {item.overdue && <span className={styles.badge}>{t('adminOverdue')}</span>}
                </div>
                <p className={styles.muted}>
                  {localizedValue(locale, 'adminDue', date(item.dueAt))}
                  {item.details ? ` — ${item.details}` : ''}
                </p>
                <div className={styles.actions}>
                  {item.status === 'received' && (
                    <button
                      type="button"
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/privacy-requests/${item.id}/decision`,
                          body: { action: 'start' },
                        })
                      }
                    >
                      {t('adminStart')}
                    </button>
                  )}
                  {item.status === 'in_progress' && (
                    <>
                      <button
                        type="button"
                        disabled={decide.isPending || (item.type === 'erasure' && !confirmErasure)}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/privacy-requests/${item.id}/decision`,
                            body: {
                              action: 'complete',
                              note: note || undefined,
                              confirmErasure: item.type === 'erasure' ? confirmErasure : undefined,
                              profilePatch:
                                item.type === 'rectification'
                                  ? {
                                      ...(patchName.trim() ? { fullName: patchName.trim() } : {}),
                                      ...(patchPhone.trim() ? { phone: patchPhone.trim() } : {}),
                                      ...(patchLocation.trim()
                                        ? { location: patchLocation.trim() }
                                        : {}),
                                    }
                                  : undefined,
                            },
                          })
                        }
                      >
                        {t('adminComplete')}
                      </button>
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            path: `/admin/privacy-requests/${item.id}/decision`,
                            body: { action: 'reject', note: note || undefined },
                          })
                        }
                      >
                        {t('adminReject')}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('roles:assign') && (
        <section className={styles.card} aria-labelledby="admin-role">
          <h2 id="admin-role">{t('adminAssignRole')}</h2>
          <div className={styles.field}>
            <label htmlFor="admin-user-id">{t('adminUserId')}</label>
            <input
              id="admin-user-id"
              value={roleUserId}
              onChange={(event) => setRoleUserId(event.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="admin-role-select">{t('adminRole')}</label>
            <select
              id="admin-role-select"
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              <option value="candidate">{t('adminRoleCandidate')}</option>
              <option value="moderator">{t('adminRoleModerator')}</option>
              <option value="admin">{t('adminRoleAdmin')}</option>
              <option value="super_admin">{t('adminRoleSuper')}</option>
            </select>
          </div>
          <button
            type="button"
            className={styles.primary}
            disabled={decide.isPending || roleUserId.trim().length === 0}
            onClick={() =>
              decide.mutate({ path: `/admin/users/${roleUserId.trim()}/role`, body: { role } })
            }
          >
            {t('adminAssignRole')}
          </button>
        </section>
      )}

      {permissions.has('users:read') && (
        <section className={styles.card} aria-labelledby="admin-users">
          <h2 id="admin-users">{t('adminUsers')}</h2>
          <div className={styles.field}>
            <label htmlFor="admin-user-search">{t('adminUserSearch')}</label>
            <input
              id="admin-user-search"
              value={userSearch}
              maxLength={160}
              onChange={(event) => setUserSearch(event.target.value)}
            />
          </div>
          {users.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(users.data?.items ?? []).map((item) => (
              <li key={item.id} className={styles.row}>
                <span>
                  <strong>{item.email ?? item.id}</strong> · {roleLabel(item.role)}
                  {item.suspended ? ` · ${t('adminSuspended')}` : ''}
                </span>
                <span className={styles.muted}>{date(item.createdAt)}</span>
                {permissions.has('users:manage') && (
                  <>
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/users/${item.id}/suspend`,
                          body: { suspended: !item.suspended },
                        })
                      }
                    >
                      {item.suspended ? t('adminUnsuspend') : t('adminSuspend')}
                    </button>
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          path: `/admin/users/${item.id}/reset-credentials`,
                          body: { confirm: true },
                        })
                      }
                    >
                      {t('adminResetCredentials')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && analytics.data && (
        <section className={styles.card} aria-labelledby="admin-analytics">
          <h2 id="admin-analytics">{t('adminAnalytics')}</h2>
          <p className={styles.muted}>{t('adminAnalyticsNote')}</p>
          <p>
            <a href="/api/admin/analytics/export" download="careerscope-admin-analytics.csv">
              {t('adminAnalyticsExportCsv')}
            </a>
          </p>
          <ul className={styles.list}>
            {[
              ...Object.entries(analytics.data.usersByRole).map(
                ([key, count]) => [`users: ${key}`, count] as const,
              ),
              ...Object.entries(analytics.data.leadsByStatus).map(
                ([key, count]) => [`leads: ${key}`, count] as const,
              ),
              ...Object.entries(analytics.data.moderationByStatus).map(
                ([key, count]) => [`moderation: ${key}`, count] as const,
              ),
              ...Object.entries(analytics.data.privacyByStatus).map(
                ([key, count]) => [`privacy: ${key}`, count] as const,
              ),
            ].map(([key, count]) => (
              <li key={key} className={styles.row}>
                <span>{key}</span>
                <strong>{count}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && releaseStatus.data && (
        <section className={styles.card} aria-labelledby="admin-release-status">
          <h2 id="admin-release-status">{t('adminReleaseTitle')}</h2>
          <p className={styles.muted}>{t('adminReleaseNote')}</p>
          <ul className={styles.list}>
            <li className={styles.row}>
              <span>{t('adminReleaseVersion')}</span>
              <strong>{releaseStatus.data.version}</strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseRegistration')}</span>
              <strong>
                {releaseStatus.data.registration.enabled
                  ? t('adminReleaseOpen')
                  : t('adminReleaseClosed')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseRecruiter')}</span>
              <strong>
                {releaseStatus.data.features.recruiterPortalEnabled
                  ? t('adminReleaseOn')
                  : t('adminReleaseOff')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseReferrals')}</span>
              <strong>
                {releaseStatus.data.features.referralsEnabled
                  ? t('adminReleaseOn')
                  : t('adminReleaseOff')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseProviders')}</span>
              <strong>
                {releaseStatus.data.providers.activation} (
                {releaseStatus.data.providers.permittedLaunchSources}/
                {releaseStatus.data.providers.launchSourceCandidates},{' '}
                {releaseStatus.data.providers.gate})
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseLegal')}</span>
              <strong>
                {releaseStatus.data.legal.state} ({releaseStatus.data.legal.gate})
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminReleaseRollback')}</span>
              <strong>
                {releaseStatus.data.rollback.procedureDoc} · {t('adminReleaseUnknown')}
              </strong>
            </li>
          </ul>
          <ul>
            {releaseStatus.data.unknowns.map((item) => (
              <li key={item}>
                {t('adminReleaseUnknown')}: {item}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && systemHealth.data && (
        <section className={styles.card} aria-labelledby="admin-system-health">
          <h2 id="admin-system-health">{t('adminHealthTitle')}</h2>
          <p className={styles.muted}>{t('adminHealthNote')}</p>
          <ul className={styles.list}>
            <li className={styles.row}>
              <span>{t('adminHealthState')}</span>
              <strong>{systemHealth.data.state}</strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminHealthOutbox')}</span>
              <strong>
                {systemHealth.data.queue.outboxUnpublished ?? t('adminReleaseUnknown')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminHealthOldestOutbox')}</span>
              <strong>
                {systemHealth.data.queue.oldestUnpublishedOutboxAgeSeconds ??
                  t('adminReleaseUnknown')}
              </strong>
            </li>
            {[
              [t('adminHealthExecutions'), systemHealth.data.queue.executionsByStatus],
              [t('adminHealthSearchRuns'), systemHealth.data.queue.searchRunsByStatus],
              [t('adminHealthDeliveries'), systemHealth.data.notifications.deliveriesByStatus],
              [t('adminHealthChannels'), systemHealth.data.notifications.deliveriesByChannel],
            ].flatMap(([label, grouped]) =>
              grouped === null
                ? [
                    <li key={label as string} className={styles.row}>
                      <span>{label as string}</span>
                      <strong>{t('adminReleaseUnknown')}</strong>
                    </li>,
                  ]
                : Object.entries(grouped as Record<string, number>).map(([key, count]) => (
                    <li key={`${label as string}:${key}`} className={styles.row}>
                      <span>
                        {label as string}: {key}
                      </span>
                      <strong>{count}</strong>
                    </li>
                  )),
            )}
            <li className={styles.row}>
              <span>{t('adminHealthDeadLetters')}</span>
              <strong>
                {systemHealth.data.notifications.deadLetters ?? t('adminReleaseUnknown')}
              </strong>
            </li>
          </ul>
          <h3>{t('adminFlagsTitle')}</h3>
          <p className={styles.muted}>{t('adminFlagsNote')}</p>
          <ul className={styles.list}>
            {systemHealth.data.featureFlags.map((flag) => (
              <li key={flag.key} className={styles.row}>
                <span>
                  {flag.key} · {flag.source}
                </span>
                <strong>
                  {flag.enabled === null
                    ? t('adminReleaseUnknown')
                    : flag.enabled
                      ? t('adminReleaseOn')
                      : t('adminReleaseOff')}
                </strong>
              </li>
            ))}
          </ul>
          <ul>
            {systemHealth.data.unknowns.map((item) => (
              <li key={item}>
                {t('adminReleaseUnknown')}: {item}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && providers.data && (
        <section className={styles.card} aria-labelledby="admin-providers">
          <h2 id="admin-providers">{t('adminProvidersTitle')}</h2>
          <p className={styles.muted}>{t('adminProvidersNote')}</p>
          <p className={styles.muted}>
            {providers.data.summary.enabled}/{providers.data.summary.total} · {providers.data.gate}
          </p>
          <ul className={styles.list}>
            {providers.data.providers.map((provider) => (
              <li key={provider.source} className={styles.row}>
                <span>
                  <strong>{provider.label}</strong> · {provider.source} · {provider.kind}
                  {' · '}
                  {provider.permittedUse === 'permitted'
                    ? t('adminProviderPermitted')
                    : provider.permittedUse === 'not-permitted'
                      ? t('adminProviderNotPermitted')
                      : t('adminProviderNotLaunch')}
                  {' · '}
                  {provider.enabled
                    ? t('adminProviderEnabled')
                    : provider.activationState === 'blocked-permitted-use'
                      ? t('adminProviderBlocked')
                      : t('adminReleaseOff')}
                  {!provider.implemented ? ` · ${t('adminProviderNotImplemented')}` : ''}
                  {' · '}
                  {t('adminProviderCredential')}:{' '}
                  {!provider.credential.required
                    ? t('adminProviderCredentialNotRequired')
                    : provider.credential.configured === null
                      ? t('adminReleaseUnknown')
                      : provider.credential.configured
                        ? t('adminProviderCredentialConfigured')
                        : t('adminProviderCredentialMissing')}
                  {' · '}
                  {t('adminProviderHealthUnknown')}
                </span>
                <span className={styles.badge}>
                  {provider.enabled ? t('adminReleaseOn') : t('adminReleaseOff')}
                </span>
              </li>
            ))}
          </ul>
          <ul>
            {providers.data.unknowns.map((item) => (
              <li key={item}>
                {t('adminReleaseUnknown')}: {item}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('analytics:read') && aiUsage.data && (
        <section className={styles.card} aria-labelledby="admin-ai-usage">
          <h2 id="admin-ai-usage">{t('adminAiTitle')}</h2>
          <p className={styles.muted}>{t('adminAiNote')}</p>
          <ul className={styles.list}>
            <li className={styles.row}>
              <span>{t('adminAiGateway')}</span>
              <strong>
                {aiUsage.data.gateway.state} (
                {aiUsage.data.gateway.enabled ? t('adminReleaseOn') : t('adminReleaseOff')})
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiProvider')}</span>
              <strong>{aiUsage.data.provider ?? t('adminReleaseUnknown')}</strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiModel')}</span>
              <strong>{aiUsage.data.model ?? t('adminReleaseUnknown')}</strong>
            </li>
            <li className={styles.row}>
              <span>
                {t('adminProviderCredential')}: {aiUsage.data.credential.name}
              </span>
              <strong>
                {aiUsage.data.credential.configured === null
                  ? t('adminReleaseUnknown')
                  : aiUsage.data.credential.configured
                    ? t('adminProviderCredentialConfigured')
                    : t('adminProviderCredentialMissing')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiHardCap')}</span>
              <strong>{aiUsage.data.limits.hardCapMicroUsd}</strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiConfiguredCap')}</span>
              <strong>
                {aiUsage.data.limits.configuredCapMicroUsd ?? t('adminReleaseUnknown')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiZdr')}</span>
              <strong>
                {aiUsage.data.limits.zeroDataRetentionRequired
                  ? t('adminReleaseOn')
                  : t('adminReleaseOff')}{' '}
                · {aiUsage.data.limits.dataCollection}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiLedger')}</span>
              <strong>
                {aiUsage.data.ledger
                  ? `${aiUsage.data.ledger.spentMicroUsd} / ${aiUsage.data.ledger.remainingMicroUsd}`
                  : t('adminReleaseUnknown')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiDurableLedger')}</span>
              <strong>
                {aiUsage.data.durableLedger
                  ? `${aiUsage.data.durableLedger.entries} / ${aiUsage.data.durableLedger.totalCostMicroUsd}`
                  : t('adminReleaseUnknown')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiReconciliation')}</span>
              <strong>
                {aiUsage.data.settlementReconciliation
                  ? `${aiUsage.data.settlementReconciliation.status} / ${aiUsage.data.settlementReconciliation.driftMicroUsd ?? t('adminReleaseUnknown')}`
                  : t('adminReleaseUnknown')}
              </strong>
            </li>
            <li className={styles.row}>
              <span>{t('adminAiBilling')}</span>
              <strong>{t('adminAiBillingNone')}</strong>
            </li>
          </ul>
          {aiUsage.data.settlementReconciliation?.alerts.map((alert) => (
            <NoticeState key={alert.code} tone="alert" className={styles.muted}>
              {alert.severity}: {alert.message}
            </NoticeState>
          ))}
          <p className={styles.muted}>{aiUsage.data.billing.note}</p>
          <ul>
            {aiUsage.data.unknowns.map((item) => (
              <li key={item}>
                {t('adminReleaseUnknown')}: {item}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('content:read') && (
        <section className={styles.card} aria-labelledby="admin-content">
          <h2 id="admin-content">{t('adminContentTitle')}</h2>
          <p className={styles.muted}>{t('adminContentNote')}</p>
          <ul className={styles.list}>
            {contentEntries.map((entry) => (
              <li key={entry.slug}>
                <div className={styles.row}>
                  <span>
                    <strong>{entry.slug}</strong> · {entry.route}
                  </span>
                  <span className={styles.badge}>{t(contentStatusKeys[entry.status])}</span>
                </div>
                <p className={styles.muted}>
                  {t('adminContentVersion')} {entry.version} · {t('adminContentNext')}:{' '}
                  {entry.nextTransitions.map((status) => t(contentStatusKeys[status])).join(', ')} ·{' '}
                  {entry.problems.length === 0
                    ? t('adminContentValid')
                    : `${t('adminContentProblems')}: ${entry.problems.length} (${entry.problems.join('; ')})`}
                </p>
              </li>
            ))}
          </ul>
          {content.isPending && <LoadingState variant="inline" message={t('adminContentTitle')} />}
          {content.error && (
            <NoticeState
              tone="alert"
              message={t(
                content.error instanceof ApiError && content.error.status === 403
                  ? 'adminContentUnavailable'
                  : 'adminLoadError',
              )}
            />
          )}
          {content.data && permissions.has('content:write') && (
            <ContentEditor
              entries={content.data.entries}
              pending={contentWrite.isPending}
              onCreate={(payload) =>
                contentWrite
                  .mutateAsync({ path: '/admin/content', method: 'POST', body: payload })
                  .then(
                    () => true,
                    () => false,
                  )
              }
              onSave={(id, payload) =>
                contentWrite
                  .mutateAsync({
                    path: `/admin/content/${id}`,
                    method: 'PATCH',
                    body: payload,
                  })
                  .then(
                    () => true,
                    () => false,
                  )
              }
              onTransition={(id, to, publishAt) =>
                contentWrite.mutate({
                  path: `/admin/content/${id}/transition`,
                  method: 'POST',
                  body: publishAt ? { to, publishAt } : { to },
                })
              }
            />
          )}
        </section>
      )}
      {permissions.has('employers:read') && (
        <section className={styles.card} aria-labelledby="admin-employers">
          <h2 id="admin-employers">{t('adminEmployersTitle')}</h2>
          <p className={styles.muted}>{t('adminEmployersNote')}</p>
          <div className={styles.field}>
            <label htmlFor="admin-employer-status">{t('adminVerificationFilter')}</label>
            <select
              id="admin-employer-status"
              value={employerStatus}
              onChange={(event) => setEmployerStatus(event.target.value as VerificationStatus | '')}
            >
              <option value="">{t('adminVerificationAll')}</option>
              {verificationStatuses.map((status) => (
                <option key={status} value={status}>
                  {t(verificationStatusKeys[status])}
                </option>
              ))}
            </select>
          </div>
          {employers.isPending && (
            <LoadingState variant="inline" message={t('adminEmployersTitle')} />
          )}
          {employers.error && (
            <NoticeState
              tone="alert"
              message={t(
                employers.error instanceof ApiError && employers.error.status === 403
                  ? 'adminVerificationUnavailable'
                  : 'adminLoadError',
              )}
            />
          )}
          {employers.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(employers.data?.items ?? []).map((item) => (
              <li key={item.id}>
                <div className={styles.row}>
                  <strong>{item.name}</strong>
                  <span className={styles.badge}>
                    {t(verificationStatusKeys[item.verificationStatus])}
                  </span>
                </div>
                <p className={styles.muted}>
                  {t('adminVerificationDomain')}: {item.domain} · {date(item.createdAt)}
                </p>
                {permissions.has('employers:decide') &&
                  verificationDecisions(item.verificationStatus).length > 0 && (
                    <div className={styles.actions}>
                      {verificationDecisions(item.verificationStatus).map((decision) => (
                        <button
                          key={decision}
                          type="button"
                          disabled={verificationDecide.isPending}
                          onClick={() =>
                            verificationDecide.mutate({
                              kind: 'employers',
                              id: item.id,
                              decision,
                            })
                          }
                        >
                          {t(
                            decision === 'verified'
                              ? 'adminVerificationVerify'
                              : decision === 'rejected'
                                ? 'adminReject'
                                : 'adminSuspend',
                          )}
                        </button>
                      ))}
                    </div>
                  )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('referrers:read') && (
        <section className={styles.card} aria-labelledby="admin-referrers">
          <h2 id="admin-referrers">{t('adminReferrersTitle')}</h2>
          <p className={styles.muted}>{t('adminReferrersNote')}</p>
          <div className={styles.field}>
            <label htmlFor="admin-referrer-status">{t('adminVerificationFilter')}</label>
            <select
              id="admin-referrer-status"
              value={referrerStatus}
              onChange={(event) => setReferrerStatus(event.target.value as VerificationStatus | '')}
            >
              <option value="">{t('adminVerificationAll')}</option>
              {verificationStatuses.map((status) => (
                <option key={status} value={status}>
                  {t(verificationStatusKeys[status])}
                </option>
              ))}
            </select>
          </div>
          {referrers.isPending && (
            <LoadingState variant="inline" message={t('adminReferrersTitle')} />
          )}
          {referrers.error && (
            <NoticeState
              tone="alert"
              message={t(
                referrers.error instanceof ApiError && referrers.error.status === 403
                  ? 'adminVerificationUnavailable'
                  : 'adminLoadError',
              )}
            />
          )}
          {referrers.data?.referrers.length === 0 && (
            <p className={styles.muted}>{t('adminEmpty')}</p>
          )}
          <ul className={styles.list}>
            {(referrers.data?.referrers ?? []).map((item) => (
              <li key={item.ownerId}>
                <div className={styles.row}>
                  <strong>{item.companyName}</strong>
                  <span className={styles.badge}>
                    {t(verificationStatusKeys[item.verificationStatus])}
                  </span>
                </div>
                <p className={styles.muted}>
                  {t('adminVerificationDomain')}: {item.companyDomain} ·{' '}
                  {t('adminVerificationWorkEmailDomain')}:{' '}
                  {item.workEmailDomain ?? t('adminVerificationDomainUnknown')} ·{' '}
                  {date(item.createdAt)}
                </p>
                <p className={styles.muted}>
                  {t(
                    item.associationVerified
                      ? 'adminVerificationAssociationVerified'
                      : 'adminVerificationAssociationNotVerified',
                  )}{' '}
                  ·{' '}
                  {t(
                    item.available ? 'adminVerificationAvailable' : 'adminVerificationNotAvailable',
                  )}
                </p>
                {permissions.has('referrers:decide') &&
                  verificationDecisions(item.verificationStatus).length > 0 && (
                    <div className={styles.actions}>
                      {verificationDecisions(item.verificationStatus).map((decision) => (
                        <button
                          key={decision}
                          type="button"
                          disabled={verificationDecide.isPending}
                          onClick={() =>
                            verificationDecide.mutate({
                              kind: 'referrers',
                              id: item.ownerId,
                              decision,
                            })
                          }
                        >
                          {t(
                            decision === 'verified'
                              ? 'adminVerificationVerify'
                              : decision === 'rejected'
                                ? 'adminReject'
                                : 'adminSuspend',
                          )}
                        </button>
                      ))}
                    </div>
                  )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('candidates:read') && (
        <section className={styles.card} aria-labelledby="admin-candidates">
          <h2 id="admin-candidates">{t('adminCandidatesTitle')}</h2>
          <p className={styles.muted}>{t('adminCandidatesNote')}</p>
          <div className={styles.field}>
            <label htmlFor="admin-candidate-status">{t('adminVerificationFilter')}</label>
            <select
              id="admin-candidate-status"
              value={candidateStatus}
              onChange={(event) =>
                setCandidateStatus(event.target.value as Exclude<CandidateClaimStatus, 'none'> | '')
              }
            >
              <option value="">{t('adminVerificationAll')}</option>
              {candidateClaimStatuses.map((status) => (
                <option key={status} value={status}>
                  {t(candidateClaimStatusKeys[status])}
                </option>
              ))}
            </select>
          </div>
          {candidates.isPending && (
            <LoadingState variant="inline" message={t('adminCandidatesTitle')} />
          )}
          {candidates.error && (
            <NoticeState
              tone="alert"
              message={t(
                candidates.error instanceof ApiError && candidates.error.status === 403
                  ? 'adminVerificationUnavailable'
                  : 'adminLoadError',
              )}
            />
          )}
          {candidates.data?.candidates.length === 0 && (
            <p className={styles.muted}>{t('adminEmpty')}</p>
          )}
          <ul className={styles.list}>
            {(candidates.data?.candidates ?? []).map((item) => (
              <li key={item.ownerId}>
                <div className={styles.row}>
                  <strong>{t('adminCandidatesTitle')}</strong>
                  <span className={styles.badge}>
                    {item.status !== 'none' && t(candidateClaimStatusKeys[item.status])}
                  </span>
                </div>
                {item.statement && (
                  <p className={styles.muted}>
                    {t('adminCandidateStatement')}: {item.statement}
                  </p>
                )}
                {item.submittedAt && <p className={styles.muted}>{date(item.submittedAt)}</p>}
                {permissions.has('candidates:decide') &&
                  candidateClaimDecisions(item.status).length > 0 && (
                    <div className={styles.actions}>
                      {candidateClaimDecisions(item.status).map((decision) => (
                        <button
                          key={decision}
                          type="button"
                          disabled={candidateDecide.isPending}
                          onClick={() => candidateDecide.mutate({ id: item.ownerId, decision })}
                        >
                          {t(
                            decision === 'verified_claim'
                              ? 'adminCandidateMarkReviewed'
                              : decision === 'rejected'
                                ? 'adminReject'
                                : decision === 'pending'
                                  ? 'adminCandidateReinstate'
                                  : 'adminSuspend',
                          )}
                        </button>
                      ))}
                    </div>
                  )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {permissions.has('audit:read') && (
        <section className={styles.card} aria-labelledby="admin-audit">
          <h2 id="admin-audit">{t('adminAudit')}</h2>
          <div className={styles.field}>
            <label htmlFor="admin-audit-filter">{t('adminAuditFilter')}</label>
            <input
              id="admin-audit-filter"
              value={auditFilter}
              maxLength={128}
              placeholder={t('adminAuditFilterPlaceholder')}
              onChange={(event) => setAuditFilter(event.target.value)}
            />
          </div>
          {audit.data?.items.length === 0 && <p className={styles.muted}>{t('adminEmpty')}</p>}
          <ul className={styles.list}>
            {(audit.data?.items ?? []).map((item) => (
              <li key={item.id} className={styles.row}>
                <span>
                  <strong>{item.action}</strong> · {item.targetType} · {roleLabel(item.actorRole)}
                </span>
                <span className={styles.muted}>{date(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

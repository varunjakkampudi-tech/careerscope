'use client';

import '../lib/zod-config';

import { useCallback, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, LoaderCircle, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { ApiError, apiJson, apiParsed, resumeUploadIntentHeaders } from '../lib/api';
import {
  parseResumeDetail,
  parseResumeList,
  parseResumeStatus,
  parseResumeUpload,
  type ResumeProposal,
} from '../lib/api-schemas';
import {
  interfaceLocaleTag,
  localizedApiErrorMessage,
  localizedErrorDetail,
  localizedText,
  localizedValue,
  localizedValues,
  useInterfaceLocale,
  type InterfaceLocale,
  type InterfaceMessage,
} from '../lib/locale';
import { refreshResumeCache } from '../lib/query-cache';
import { useOwner, ownerKey } from '../lib/session';
import { applyAllResumeCorrections } from '@careerscope/shared';
import { previewPageScrollTop } from '../lib/resume-text-preview';
import ResumeDocxPreview from './resume-docx-preview';
import ResumeFieldCorrections from './resume-field-corrections';
import ResumeSkillCorrections from './resume-skill-corrections';
import ResumePdfPreview from './resume-pdf-preview';
import ResumeQualityDiagnostics from './resume-quality-diagnostics';
import { EmptyState, ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './resume-panel.module.css';

export type { ResumeProposal };

const draftFieldLabelKeys = {
  fullName: 'resumePanelFieldFullName',
  email: 'resumePanelFieldEmail',
  phone: 'resumePanelFieldPhone',
  location: 'resumePanelFieldLocation',
  linkedin: 'resumePanelFieldLinkedin',
  github: 'resumePanelFieldGithub',
  portfolio: 'resumePanelFieldPortfolio',
  techStack: 'resumePanelFieldSkills',
  titles: 'resumePanelFieldTitles',
  yearsOfExperience: 'resumePanelFieldYears',
} as const satisfies Partial<Record<keyof ResumeProposal, InterfaceMessage>>;
type DraftField = keyof typeof draftFieldLabelKeys;
const draftFields = Object.keys(draftFieldLabelKeys) as DraftField[];

/** Known resume statuses read in the interface language; anything else renders as received. */
const resumeStatusMessageKeys = {
  queued: 'resumePanelStatusQueued',
  uploading: 'resumePanelStatusUploading',
  cancelling: 'resumePanelStatusCancelling',
  parsed: 'resumePanelStatusParsed',
  rejected: 'resumePanelStatusRejected',
} as const satisfies Record<string, InterfaceMessage>;

function resumeStatusLabel(locale: InterfaceLocale, status: string): string {
  const key = (resumeStatusMessageKeys as Record<string, InterfaceMessage | undefined>)[status];
  return key ? localizedText(locale, key) : status;
}

function ResumeDraftSelection({
  derived,
  onReview,
}: {
  derived: ResumeProposal;
  onReview: (proposal: ResumeProposal) => void;
}) {
  const locale = useInterfaceLocale();
  const extracted = draftFields.flatMap((field) => {
    const value = derived[field];
    const text = Array.isArray(value) ? value.join(', ') : (value?.toString() ?? '');
    return text.trim() ? [{ field, text }] : [];
  });
  const [skipped, setSkipped] = useState<ReadonlySet<DraftField>>(new Set());
  const hasSelection = extracted.some(({ field }) => !skipped.has(field));
  if (!extracted.length) return <p>{localizedText(locale, 'resumePanelDraftNone')}</p>;

  function openDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasSelection) return;
    const proposal = { ...derived };
    for (const field of skipped) {
      if (field === 'techStack' || field === 'titles') proposal[field] = [];
      else if (field === 'yearsOfExperience') proposal[field] = null;
      else delete proposal[field];
    }
    onReview(proposal);
  }

  return (
    <form className={styles.draftSelection} onSubmit={openDraft}>
      <fieldset>
        <legend>{localizedText(locale, 'resumePanelDraftLegend')}</legend>
        <p>{localizedText(locale, 'resumePanelDraftHelp')}</p>
        {extracted.map(({ field, text }) => (
          <label key={field}>
            <input
              type="checkbox"
              checked={!skipped.has(field)}
              onChange={(event) => {
                const checked = event.target.checked;
                setSkipped((current) => {
                  const next = new Set(current);
                  if (checked) next.delete(field);
                  else next.add(field);
                  return next;
                });
              }}
            />
            <span>
              {localizedText(locale, draftFieldLabelKeys[field])}: <bdi lang="und">{text}</bdi>
            </span>
          </label>
        ))}
      </fieldset>
      <button type="submit" disabled={!hasSelection}>
        <FileText size={17} aria-hidden="true" />
        {localizedText(locale, 'resumePanelDraftReview')}
      </button>
    </form>
  );
}
/** User-facing text for a failed resume call: 507, the action-specific 409 and every other API failure come from localized copy; anything else uses the caller's catalogue fallback. */
function failureText(
  locale: ReturnType<typeof useInterfaceLocale>,
  failure: unknown,
  action: 'upload' | 'cancel',
  fallback: string,
) {
  if (failure instanceof ApiError) {
    if (failure.status === 507) return localizedApiErrorMessage(locale, 507);
    if (failure.status === 409)
      return localizedText(
        locale,
        action === 'cancel' ? 'resumeCancelUnavailable' : 'resumeUploadChanged',
      );
  }
  return localizedErrorDetail(locale, failure) ?? fallback;
}

export default function ResumePanel({
  csrf,
  onReview,
  onReviewDraft,
}: {
  csrf: string;
  onReviewDraft: (proposal: ResumeProposal) => void;
  onReview: (proposal: ResumeProposal, resumeId: string, resumeName: string) => void;
}) {
  const cache = useQueryClient();
  const locale = useInterfaceLocale();
  // CS-61: owner-scoped query keys. Present exactly when authenticated.
  const owner = useOwner();
  const input = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [targetRole, setTargetRole] = useState('');
  const [versionGroupId, setVersionGroupId] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const uploadKeys = useRef(new Map<string, string>());
  const bindUploadInput = useCallback((field: HTMLInputElement | null) => {
    input.current = field;
    if (!field) {
      // A removed native input no longer owns a browser-selected file.
      uploadKeys.current.clear();
      setFile(null);
    }
  }, []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const resumes = useQuery({
    queryKey: ownerKey(owner, 'resumes'),
    // CS-61: MANDATORY. Without this the query can run before the session
    // resolves, building `[name, undefined, ...]` - which merges every owner
    // back into one bucket and looks owner-scoped in the source.
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/resumes', parseResumeList, { signal }),
    retry: 1,
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => ['queued', 'uploading'].includes(item.status))
        ? 3000
        : false,
  });
  const detail = useQuery({
    queryKey: ownerKey(owner, 'resume', selected),
    enabled: !!owner && !!selected,
    queryFn: ({ signal }) => {
      if (!selected) throw new Error(localizedText(locale, 'resumePanelSelectToReview'));
      return apiParsed(`/resumes/${encodeURIComponent(selected)}`, parseResumeDetail(selected), {
        signal,
      });
    },
    retry: 1,
    refetchInterval: (query) =>
      query.state.data && ['queued', 'uploading'].includes(query.state.data.status) ? 3000 : false,
  });
  const latestRoleVersions = useMemo(() => {
    const groups = new Map<
      string,
      {
        latestParsed?: {
          versionGroupId: string;
          targetRole: string | null;
          versionNumber: number;
          status: string;
        };
        pending: boolean;
      }
    >();
    for (const item of resumes.data?.items ?? []) {
      if (!item.targetRole) continue;
      const group = groups.get(item.versionGroupId) ?? { pending: false };
      if (['uploading', 'cancelling', 'queued'].includes(item.status)) group.pending = true;
      if (
        item.status === 'parsed' &&
        (!group.latestParsed || item.versionNumber > group.latestParsed.versionNumber)
      )
        group.latestParsed = item;
      groups.set(item.versionGroupId, group);
    }
    return [...groups.values()]
      .filter((group) => !group.pending && group.latestParsed)
      .map((group) => group.latestParsed!);
  }, [resumes.data?.items]);
  const roleLabels = useMemo(
    () =>
      [
        ...new Set(
          (resumes.data?.items ?? []).flatMap((item) => (item.targetRole ? [item.targetRole] : [])),
        ),
      ].sort(),
    [resumes.data?.items],
  );
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiJson(`/resumes/${id}`, { method: 'DELETE', headers: { 'x-csrf-token': csrf } }),
    onSuccess: (_result, id) => {
      setSelected((current) => (current === id ? null : current));
      void refreshResumeCache(cache, owner, { id, remove: true });
    },
  });
  const recover = useMutation({
    mutationFn: (id: string) =>
      apiParsed(`/resumes/${id}/recover`, parseResumeStatus, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
      }),
    onSuccess: (result) => {
      setSelected(result.id);
      setError('');
      void refreshResumeCache(cache, owner, { id: result.id });
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      apiParsed(`/resumes/${id}/cancel`, parseResumeStatus, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
      }),
    onSuccess: () => {
      uploadKeys.current.clear();
      setFile(null);
      if (input.current) input.current.value = '';
      setError('');
    },
    onSettled: (_result, _error, id) => {
      void refreshResumeCache(cache, owner, { id });
    },
  });
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || pending) return;
    if (file.size < 1 || file.size > 5 * 1024 * 1024) {
      setError(localizedText(locale, 'resumePanelFileSizeError'));
      return;
    }
    setPending(true);
    setError('');
    try {
      const result = await apiParsed('/resumes', parseResumeUpload, {
        method: 'POST',
        body: file,
        headers: {
          'content-type': 'application/octet-stream',
          'x-csrf-token': csrf,
          ...resumeUploadIntentHeaders(uploadKeys.current, targetRole, versionGroupId),
        },
      });
      setSelected(result.id);
      uploadKeys.current.clear();
      setFile(null);
      setVersionGroupId('');
      if (input.current) input.current.value = '';
      await refreshResumeCache(cache, owner);
    } catch (failure) {
      setError(
        failureText(locale, failure, 'upload', localizedText(locale, 'resumePanelUploadFailed')),
      );
      await refreshResumeCache(cache, owner);
    } finally {
      setPending(false);
    }
  }
  const resumeLabel = (item: NonNullable<typeof resumes.data>['items'][number]) => {
    const role = (item.targetRole ?? localizedText(locale, 'resumePanelGeneral'))
      .replace(/\s+/g, ' ')
      .trim();
    const uploadedAt = Date.parse(item.createdAt);
    const timestamp = Number.isFinite(uploadedAt)
      ? new Date(uploadedAt).toISOString().replace('T', ' ').replace('Z', ' UTC')
      : localizedText(locale, 'resumePanelUnknownTime');
    return localizedValues(locale, 'resumePanelLabel', [role, item.versionNumber, timestamp]);
  };
  const labelCounts = new Map<string, number>();
  for (const item of resumes.data?.items ?? []) {
    const label = resumeLabel(item);
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  const result = detail.data?.result;
  // A transient server failure during polling should not unmount a selected file.
  // Keep the last successful owner-scoped list only for server errors, not 4xx.
  const resumeList =
    !resumes.error || (resumes.error instanceof ApiError && resumes.error.status >= 500)
      ? resumes.data
      : undefined;
  return (
    <section className="resume-section" aria-labelledby="resume-heading" lang={locale}>
      <h2 id="resume-heading">
        <FileText size={19} aria-hidden="true" /> {localizedText(locale, 'resumePanelHeading')}
      </h2>
      {resumes.isError && (
        <NoticeState as="div" tone="alert">
          <p>
            {localizedText(locale, resumeList ? 'resumePanelRefreshError' : 'resumePanelLoadError')}{' '}
            <span>
              {localizedErrorDetail(locale, resumes.error) ??
                localizedText(locale, 'apiErrorDefault')}
            </span>
          </p>
          <button
            type="button"
            disabled={resumes.isFetching}
            aria-busy={resumes.isFetching}
            onClick={() => void resumes.refetch()}
          >
            <RefreshCw size={16} aria-hidden="true" />
            {localizedText(locale, 'retry')}
          </button>
        </NoticeState>
      )}
      {resumes.isPending ? (
        <LoadingState variant="inline" message={localizedText(locale, 'resumePanelLoading')} />
      ) : !resumeList ? null : !resumeList.enabled ? (
        <p>{localizedText(locale, 'resumePanelUploadsUnavailable')}</p>
      ) : (
        <>
          <form onSubmit={upload} className="resume-upload">
            <label>
              {localizedText(locale, 'resumePanelFileLabel')}
              <input
                ref={bindUploadInput}
                className={styles.fileInput}
                type="file"
                accept=".pdf,.docx"
                disabled={pending}
                onChange={(event) => {
                  const value = event.target.files?.[0];
                  uploadKeys.current.clear();
                  setFile(value ?? null);
                  setError('');
                }}
              />
            </label>
            <label>
              {localizedText(locale, 'resumePanelTargetRole')}
              <input
                type="text"
                maxLength={80}
                value={targetRole}
                disabled={!!versionGroupId}
                onChange={(event) => setTargetRole(event.target.value)}
                aria-describedby="resume-target-role-hint"
              />
            </label>
            <span id="resume-target-role-hint" className={styles.uploadHint}>
              {localizedText(locale, 'resumePanelTargetRoleHint')}
            </span>
            <label>
              {localizedText(locale, 'resumePanelNewVersionOf')}
              <select
                value={versionGroupId}
                onChange={(event) => {
                  const groupId = event.target.value;
                  setVersionGroupId(groupId);
                  const group = latestRoleVersions.find((item) => item.versionGroupId === groupId);
                  if (group?.targetRole) setTargetRole(group.targetRole);
                }}
              >
                <option value="">{localizedText(locale, 'resumePanelNewSeries')}</option>
                {latestRoleVersions.map((item) => (
                  <option key={item.versionGroupId} value={item.versionGroupId}>
                    {localizedValues(locale, 'resumePanelContinueFrom', [
                      item.targetRole ?? '',
                      item.versionNumber,
                    ])}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={!file || pending}
              aria-describedby={!file && !pending ? 'resume-upload-hint' : undefined}
            >
              {pending ? <LoaderCircle className="spin" size={17} /> : <Upload size={17} />}
              {localizedText(locale, 'resumePanelUpload')}
            </button>
            {!file && !pending && (
              <span id="resume-upload-hint" className={styles.uploadHint}>
                {localizedText(locale, 'resumePanelChooseFileFirst')}
              </span>
            )}
          </form>
          {error && <NoticeState tone="alert" message={error} />}
          {!resumes.isError && resumeList.items.length === 0 && (
            // This list has no filter — its only empty is "nothing yet".
            <EmptyState
              variant="inline"
              reason="nothing-yet"
              message={localizedText(locale, 'resumePanelNoneUploaded')}
            />
          )}
          {roleLabels.length > 0 && (
            <label>
              {localizedText(locale, 'resumePanelFilterLabel')}
              <select
                value={roleFilter}
                onChange={(event) => {
                  const role = event.target.value;
                  setRoleFilter(role);
                  // A filter change must not leave the controls for a hidden version active.
                  if (
                    role &&
                    selected &&
                    !resumeList.items.some(
                      (item) => item.id === selected && item.targetRole === role,
                    )
                  ) {
                    setSelected(null);
                  }
                }}
              >
                <option value="">{localizedText(locale, 'resumePanelAll')}</option>
                {roleLabels.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </label>
          )}
          <ul className="resume-list">
            {resumeList.items
              .filter((item) => !roleFilter || item.targetRole === roleFilter)
              .map((item) => {
                const label = resumeLabel(item);
                const identifyingLabel =
                  labelCounts.get(label) === 1
                    ? label
                    : localizedValues(locale, 'resumePanelLabelRef', [label, item.id]);
                return { item, identifyingLabel };
              })
              .map(({ item, identifyingLabel }) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={selected === item.id}
                    onClick={() => {
                      setSelected(item.id);
                      remove.reset();
                      recover.reset();
                      cancel.reset();
                    }}
                  >
                    <FileText size={17} aria-hidden="true" />
                    {identifyingLabel}
                    <span>{resumeStatusLabel(locale, item.status)}</span>
                  </button>
                  {item.status === 'uploading' && (
                    <button
                      type="button"
                      title={localizedText(locale, 'resumePanelRecover')}
                      aria-label={localizedText(locale, 'resumePanelRecover')}
                      disabled={recover.isPending || cancel.isPending || pending}
                      onClick={() => recover.mutate(item.id)}
                    >
                      <RefreshCw className={recover.isPending ? 'spin' : undefined} size={17} />
                    </button>
                  )}
                  {item.cancellable === true && (
                    <button
                      type="button"
                      title={localizedText(
                        locale,
                        item.status === 'cancelling'
                          ? 'resumePanelRetryCleanup'
                          : 'resumePanelCancelUpload',
                      )}
                      aria-label={localizedText(
                        locale,
                        item.status === 'cancelling'
                          ? 'resumePanelRetryCleanup'
                          : 'resumePanelCancelUpload',
                      )}
                      disabled={cancel.isPending || recover.isPending || pending}
                      onClick={() => {
                        if (window.confirm(localizedText(locale, 'resumePanelCancelConfirm')))
                          cancel.mutate(item.id);
                      }}
                    >
                      <X size={17} />
                    </button>
                  )}
                  <button
                    type="button"
                    title={localizedText(locale, 'resumePanelDelete')}
                    aria-label={localizedValue(locale, 'resumePanelDeleteLabel', identifyingLabel)}
                    disabled={remove.isPending || !['parsed', 'rejected'].includes(item.status)}
                    onClick={() => {
                      if (
                        window.confirm(
                          localizedValue(locale, 'resumePanelDeleteConfirm', identifyingLabel),
                        )
                      )
                        remove.mutate(item.id);
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                </li>
              ))}
          </ul>
          {remove.error && (
            <ErrorState
              variant="inline"
              what={localizedText(locale, 'resumePanelDeleteError')}
              detail={
                localizedErrorDetail(locale, remove.error) ??
                localizedText(locale, 'resumePanelDeleteError')
              }
            />
          )}
          {recover.isPending && (
            <NoticeState tone="status">
              {localizedText(locale, 'resumePanelRecovering')}
            </NoticeState>
          )}
          {recover.error && (
            <ErrorState
              variant="inline"
              what={localizedText(locale, 'resumePanelRecoverError')}
              detail={failureText(
                locale,
                recover.error,
                'upload',
                localizedText(locale, 'resumePanelRecoverError'),
              )}
            />
          )}
          {cancel.isPending && (
            <NoticeState tone="status">
              {localizedText(locale, 'resumePanelCancelling')}
            </NoticeState>
          )}
          {cancel.error && (
            <ErrorState
              variant="inline"
              what={localizedText(locale, 'resumePanelCancelError')}
              detail={failureText(
                locale,
                cancel.error,
                'cancel',
                localizedText(locale, 'resumePanelCancelError'),
              )}
            />
          )}
          {recover.data?.status === 'uploading' && (
            <NoticeState tone="status">
              {localizedText(locale, 'resumePanelNoCompleteFile')}
            </NoticeState>
          )}
          {selected &&
            (detail.isPending ? (
              <LoadingState
                variant="inline"
                message={localizedText(locale, 'resumePanelLoadingOne')}
              />
            ) : detail.error ? (
              <ErrorState
                variant="inline"
                what={localizedText(locale, 'resumePanelLoadOneError')}
                detail={
                  localizedErrorDetail(locale, detail.error) ??
                  localizedText(locale, 'resumePanelLoadOneError')
                }
                action={
                  <>
                    {' '}
                    <button
                      type="button"
                      aria-busy={detail.isFetching}
                      disabled={detail.isFetching}
                      onClick={() => void detail.refetch()}
                    >
                      {localizedText(
                        locale,
                        detail.isFetching ? 'resumePanelRetrying' : 'resumePanelRetryDetails',
                      )}
                    </button>
                  </>
                }
              />
            ) : (
              <div className="resume-review">
                {!result && (
                  <NoticeState tone="status">
                    {localizedValue(
                      locale,
                      'resumePanelProcessing',
                      resumeStatusLabel(locale, detail.data?.status ?? ''),
                    )}
                  </NoticeState>
                )}
                {result?.status === 'rejected' && (
                  <NoticeState tone="alert">
                    {localizedText(
                      locale,
                      result.errorCode === 'invalid_document'
                        ? 'resumePanelInvalidDocument'
                        : 'resumePanelProcessingFailed',
                    )}
                  </NoticeState>
                )}
                {result?.status === 'parsed' && (
                  <>
                    <NoticeState tone="status">
                      {localizedText(locale, 'resumePanelReady')}
                    </NoticeState>
                    {detail.data?.id === selected && (
                      <>
                        {result.parsed.format === 'docx' ||
                        resumeList.items.find((item) => item.id === selected)?.contentType ===
                          'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ? (
                          <ResumeDocxPreview
                            key={JSON.stringify([owner, selected])}
                            text={result.parsed.text}
                          />
                        ) : (
                          <ResumePdfPreview
                            key={JSON.stringify([owner, selected])}
                            filePath={`/api/resumes/${encodeURIComponent(selected)}/file`}
                          />
                        )}
                        <p>
                          <a href={`/api/resumes/${encodeURIComponent(selected)}/file`} download>
                            {localizedText(locale, 'resumePanelDownloadOriginal')}
                          </a>
                        </p>
                      </>
                    )}
                    <ResumeQualityDiagnostics
                      text={result.parsed.text}
                      derived={result.parsed.derived}
                    />
                    <ResumeFieldCorrections
                      key={`${selected}:${JSON.stringify(detail.data?.corrections ?? [])}`}
                      resumeId={selected}
                      derived={result.parsed.derived}
                      corrections={detail.data?.corrections ?? []}
                      csrf={csrf}
                      onSaved={() => {
                        void refreshResumeCache(cache, owner, { id: selected });
                      }}
                    />
                    <ResumeSkillCorrections
                      key={`${selected}:skills:${JSON.stringify(detail.data?.skillCorrections ?? [])}`}
                      resumeId={selected}
                      derived={result.parsed.derived}
                      skillCorrections={detail.data?.skillCorrections ?? []}
                      csrf={csrf}
                      onSaved={() => {
                        void refreshResumeCache(cache, owner, { id: selected });
                      }}
                    />
                    <ResumeDraftSelection
                      key={selected}
                      derived={applyAllResumeCorrections(
                        result.parsed.derived,
                        detail.data?.corrections ?? [],
                        detail.data?.skillCorrections ?? [],
                      )}
                      onReview={onReviewDraft}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const selectedResume = resumeList.items.find(
                          (item) => item.id === detail.data!.id,
                        );
                        const uploadedAt = selectedResume
                          ? new Date(selectedResume.createdAt).toLocaleDateString(
                              interfaceLocaleTag(locale),
                            )
                          : detail.data!.id;
                        const versionName = selectedResume
                          ? localizedValues(locale, 'resumePanelVersionName', [
                              selectedResume.targetRole ??
                                localizedText(locale, 'resumePanelHeading'),
                              selectedResume.versionNumber,
                            ])
                          : localizedText(locale, 'resumePanelHeading');
                        const resumeName = `${versionName} · ${uploadedAt} · ${detail.data!.id.slice(0, 8)}`;
                        onReview(
                          applyAllResumeCorrections(
                            result.parsed.derived,
                            detail.data?.corrections ?? [],
                            detail.data?.skillCorrections ?? [],
                          ),
                          detail.data!.id,
                          resumeName,
                        );
                      }}
                    >
                      <FileText size={17} />
                      {localizedText(locale, 'resumePanelCorrectFields')}
                    </button>
                    <details>
                      <summary>{localizedText(locale, 'resumePanelExtractedText')}</summary>
                      <textarea
                        className={styles.extractedText}
                        aria-label={localizedText(locale, 'resumePanelExtractedTextLabel')}
                        value={result.parsed.text}
                        rows={10}
                        readOnly
                        onKeyDown={(event) => {
                          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
                            return;
                          const field = event.currentTarget;
                          // Native page keys can scroll the document instead on some platforms.
                          const next = previewPageScrollTop(
                            event.key,
                            field.scrollTop,
                            field.clientHeight,
                            field.scrollHeight,
                          );
                          if (next === null) return;
                          event.preventDefault();
                          field.scrollTop = next;
                        }}
                      />
                    </details>
                  </>
                )}
              </div>
            ))}
        </>
      )}
    </section>
  );
}

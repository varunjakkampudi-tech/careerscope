'use client';

/**
 * Deterministic resume builder panel (Stage 10): structured editor on the
 * left, live preview on the right, plus ATS/keyword analysis, a job-specific
 * variant, a cover letter, a bullet wording suggestion and PDF export.
 * All computation happens in the builder API; a draft is saved only when the candidate chooses Save version,
 * which appends an immutable owner-scoped version they can reload or delete.
 */

import { useEffect, useId, useMemo, useState } from 'react';
import { Download, FileText, LoaderCircle, PenLine, Sparkles, Target } from 'lucide-react';
import { PREVIEW_MODE, apiBlob, apiJson, apiParsed } from '../lib/api';
import {
  parseBulletRewrite,
  parseSavedBuilderDocument,
  parseSavedBuilderDocuments,
  type BulletRewrite,
} from '../lib/api-schemas';
import {
  localizedErrorDetail,
  localizedText,
  localizedValue,
  useInterfaceLocale,
} from '../lib/locale';
import {
  builderAnalysisInputKey,
  builderBulletRewriteInputKey,
  builderCoverLetterInputKey,
  builderLinkedinChecklistInputKey,
  builderPreviewInputKey,
  builderVariantInputKey,
  currentBuilderResult,
  documentToEditorState,
  editorStateToDocument,
  emptyBuilderEditorState,
  type BuilderDocument,
  type BuilderEditorState,
  type KeyedBuilderResult,
} from '../lib/resume-builder-document';
import styles from './resume-builder-panel.module.css';
import { ErrorState, NoticeState } from './ui-states';

type TemplateId = 'classic' | 'modern' | 'compact' | 'minimal' | 'executive';
const templateIds: TemplateId[] = ['classic', 'modern', 'compact', 'minimal', 'executive'];

interface AtsCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}
interface KeywordComparison {
  matched: string[];
  missing: string[];
  coveragePercent: number;
}
interface Analysis {
  ats: { score: number; checks: AtsCheck[]; sectionsMissing: string[] };
  keywords: KeywordComparison | null;
}
interface Variant {
  document: BuilderDocument;
  highlightedSkills: string[];
  keywords: KeywordComparison;
  diff: { field: string; kind: string; detail: string }[];
  html: string;
}
interface CoverLetter {
  text: string;
  usedFacts: string[];
}

function post(path: string, body: unknown, signal?: AbortSignal): Promise<unknown> {
  return apiJson(path, { method: 'POST', body: JSON.stringify(body), signal });
}

export default function ResumeBuilderPanel() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const idPrefix = useId();
  const [state, setState] = useState<BuilderEditorState>(emptyBuilderEditorState);
  const [templateId, setTemplateId] = useState<TemplateId>('classic');
  const [templateNames, setTemplateNames] = useState<Record<string, string>>({});
  const [previewHtml, setPreviewHtml] = useState('');
  // Input key of the latest preview render that failed, if any. While it
  // matches the current inputs the preview on screen may be stale, and the
  // panel says so instead of silently presenting the last good render.
  const [previewFailedFor, setPreviewFailedFor] = useState<string | null>(null);
  const [jobText, setJobText] = useState('');
  const [jobRole, setJobRole] = useState('');
  const [jobOrganization, setJobOrganization] = useState('');
  // Every computed result is keyed to the exact inputs it was computed
  // from; editing those inputs makes it stale and it simply stops
  // rendering instead of describing inputs it no longer matches. The
  // variant also keeps its job text and template so its PDF export
  // rebuilds exactly the variant on screen.
  const [analysis, setAnalysis] = useState<KeyedBuilderResult<Analysis> | null>(null);
  const [variant, setVariant] = useState<
    (KeyedBuilderResult<Variant> & { jobText: string; templateId: TemplateId }) | null
  >(null);
  const [letter, setLetter] = useState<KeyedBuilderResult<CoverLetter> | null>(null);
  const [linkedin, setLinkedin] = useState<KeyedBuilderResult<{
    items: { id: string; label: string; status: 'done' | 'todo'; detail: string }[];
    doneCount: number;
    total: number;
  }> | null>(null);
  const [bulletText, setBulletText] = useState('');
  const [bulletResult, setBulletResult] = useState<KeyedBuilderResult<BulletRewrite> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<
    { id: string; groupId: string; version: number; title: string; templateId: string }[]
  >([]);
  const [groupId, setGroupId] = useState<string | undefined>(undefined);
  // A failed saved-versions load must not read as "no saved versions yet".
  const [savedLoadFailed, setSavedLoadFailed] = useState(false);
  const [prefillError, setPrefillError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  // Notice and error are keyed to the inputs at the time of the action, so
  // editing afterwards does not leave a stale "saved" or failure message
  // describing inputs it no longer belongs to.
  const [notice, setNotice] = useState<KeyedBuilderResult<string> | null>(null);
  const [error, setError] = useState<KeyedBuilderResult<string> | null>(null);

  const document = useMemo(() => editorStateToDocument(state), [state]);
  const ready = document.fullName.length > 0;

  const variantInputKey = builderVariantInputKey(document, jobText, templateId);
  const activeVariant = currentBuilderResult(variant, variantInputKey);
  const activeLinkedin = currentBuilderResult(linkedin, builderLinkedinChecklistInputKey(document));
  const activeBulletResult = currentBuilderResult(
    bulletResult,
    builderBulletRewriteInputKey(bulletText),
  );
  const previewInputKey = builderPreviewInputKey(document, templateId);
  const previewStale = ready && previewFailedFor === previewInputKey;
  // Every input an action can depend on; notice/error currency is judged
  // against it (see the state declarations above).
  const actionInputKey = JSON.stringify({
    document,
    templateId,
    jobText,
    jobRole,
    jobOrganization,
    bulletText,
  });
  const activeNotice = currentBuilderResult(notice, actionInputKey);
  const activeError = currentBuilderResult(error, actionInputKey);
  const analysisInputKey = builderAnalysisInputKey(document, jobText);
  const activeAnalysis = currentBuilderResult(analysis, analysisInputKey);
  const coverLetterInputKey = builderCoverLetterInputKey(document, {
    role: jobRole,
    organization: jobOrganization,
    jobText,
  });
  const activeLetter = currentBuilderResult(letter, coverLetterInputKey);

  // Debounced live preview. The last good preview stays on screen while
  // typing so it never flashes, but a failed render for the current inputs
  // is reported: otherwise that preview would silently stop matching the
  // edits. A superseded (aborted) render is not a failure.
  useEffect(() => {
    if (!ready || PREVIEW_MODE) return;
    const controller = new AbortController();
    const inputKey = previewInputKey;
    const timer = setTimeout(() => {
      post('/resume-builder/render', { document, templateId }, controller.signal)
        .then((result) => {
          const body = result as {
            html?: unknown;
            templates?: { id: string; name: string }[];
          };
          if (typeof body.html === 'string') {
            setPreviewHtml(body.html);
            setPreviewFailedFor((current) => (current === inputKey ? null : current));
          } else {
            setPreviewFailedFor(inputKey);
          }
          if (Array.isArray(body.templates))
            setTemplateNames(
              Object.fromEntries(body.templates.map((entry) => [entry.id, entry.name])),
            );
        })
        .catch(() => {
          if (!controller.signal.aborted) setPreviewFailedFor(inputKey);
        });
    }, 700);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [document, templateId, ready, previewInputKey, previewAttempt]);

  // Saved versions + one-time profile prefill for an empty editor. Prefill only
  // copies the candidate's own saved profile facts; it never overwrites typing.
  useEffect(() => {
    if (PREVIEW_MODE) return;
    const controller = new AbortController();
    apiParsed('/resume-builder/documents', parseSavedBuilderDocuments, {
      signal: controller.signal,
    })
      .then((result) => {
        setSavedLoadFailed(false);
        setSaved(result.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSavedLoadFailed(true);
      });
    apiJson('/profile', { signal: controller.signal })
      .then((result) => {
        setPrefillError(false);
        const profile = (
          result as {
            profile?: {
              candidate?: {
                fullName?: string;
                email?: string;
                phone?: string;
                location?: string;
                linkedin?: string;
                github?: string;
                portfolio?: string;
              };
              preferences?: { titles?: string[]; techStack?: string[] };
            } | null;
          }
        ).profile;
        if (!profile?.candidate) return;
        setState((current) => {
          if (current.fullName || current.summary || current.skills) return current;
          const links = [
            profile.candidate?.linkedin ? `LinkedIn | ${profile.candidate.linkedin}` : '',
            profile.candidate?.github ? `GitHub | ${profile.candidate.github}` : '',
            profile.candidate?.portfolio ? `Portfolio | ${profile.candidate.portfolio}` : '',
          ]
            .filter(Boolean)
            .join('\n');
          return {
            ...current,
            fullName: profile.candidate?.fullName ?? '',
            headline: profile.preferences?.titles?.[0] ?? '',
            email: profile.candidate?.email ?? '',
            phone: profile.candidate?.phone ?? '',
            location: profile.candidate?.location ?? '',
            links,
            skills: (profile.preferences?.techStack ?? []).join(', '),
          };
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setPrefillError(true);
      });
    return () => controller.abort();
  }, [loadAttempt]);

  async function run(action: string, task: () => Promise<void>) {
    const inputKey = actionInputKey;
    setBusy(action);
    setError(null);
    try {
      await task();
    } catch (failure) {
      setError({
        inputKey,
        result: localizedErrorDetail(locale, failure) ?? t('builderError'),
      });
    } finally {
      setBusy(null);
    }
  }

  const field = (
    key: keyof BuilderEditorState,
    label: Parameters<typeof localizedText>[1],
    options: { rows?: number; hint?: Parameters<typeof localizedText>[1]; type?: string } = {},
  ) => {
    const id = `${idPrefix}-${key}`;
    const hintId = options.hint ? `${id}-hint` : undefined;
    return (
      <div className={styles.field}>
        <label htmlFor={id}>{t(label)}</label>
        {options.rows ? (
          <textarea
            id={id}
            rows={options.rows}
            value={state[key]}
            aria-describedby={hintId}
            onChange={(event) => setState({ ...state, [key]: event.target.value })}
          />
        ) : (
          <input
            id={id}
            type={options.type ?? 'text'}
            value={state[key]}
            aria-describedby={hintId}
            onChange={(event) => setState({ ...state, [key]: event.target.value })}
          />
        )}
        {options.hint ? (
          <small id={hintId} className={styles.hint}>
            {t(options.hint)}
          </small>
        ) : null}
      </div>
    );
  };

  const keywordList = (
    label: Parameters<typeof localizedText>[1],
    keywords: string[],
    className: string | undefined,
  ) =>
    keywords.length ? (
      <div>
        <h4>{t(label)}</h4>
        <ul className={styles.chips} aria-label={t(label)}>
          {keywords.map((keyword) => (
            <li key={keyword} className={className}>
              {keyword}
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <section className={styles.panel} aria-labelledby={`${idPrefix}-title`}>
      <h2 id={`${idPrefix}-title`}>{t('builderTitle')}</h2>
      <p className={styles.intro}>{t('builderIntro')}</p>
      {activeError ? (
        <NoticeState tone="alert" className={styles.error}>
          {activeError}
        </NoticeState>
      ) : null}
      {prefillError ? (
        <ErrorState
          variant="inline"
          className={styles.error}
          what={t('builderPrefillError')}
          detail={t('builderPrefillError')}
          action={
            <button type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
              {t('retry')}
            </button>
          }
        />
      ) : null}
      <div className={styles.split}>
        <div className={styles.editor}>
          <div className={styles.grid2}>
            {field('fullName', 'builderName')}
            {field('headline', 'builderHeadline')}
            {field('email', 'builderEmail', { type: 'email' })}
            {field('phone', 'builderPhone', { type: 'tel' })}
            {field('location', 'builderLocation')}
            <div className={styles.field}>
              <label htmlFor={`${idPrefix}-template`}>{t('builderTemplate')}</label>
              <select
                id={`${idPrefix}-template`}
                value={templateId}
                onChange={(event) => setTemplateId(event.target.value as TemplateId)}
              >
                {templateIds.map((id) => (
                  <option key={id} value={id}>
                    {templateNames[id] ?? id}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {field('links', 'builderLinks', { rows: 2 })}
          {field('summary', 'builderSummary', { rows: 3 })}
          {field('skills', 'builderSkills')}
          {field('experience', 'builderExperience', { rows: 6, hint: 'builderExperienceHint' })}
          {field('education', 'builderEducation', { rows: 3, hint: 'builderEducationHint' })}
          {field('projects', 'builderProjects', { rows: 5, hint: 'builderProjectsHint' })}
          <div className={styles.field}>
            <label htmlFor={`${idPrefix}-job`}>{t('builderJobText')}</label>
            <textarea
              id={`${idPrefix}-job`}
              rows={5}
              value={jobText}
              onChange={(event) => setJobText(event.target.value)}
            />
          </div>
          <div className={styles.grid2}>
            <div className={styles.field}>
              <label htmlFor={`${idPrefix}-role`}>{t('builderJobRole')}</label>
              <input
                id={`${idPrefix}-role`}
                value={jobRole}
                onChange={(event) => setJobRole(event.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor={`${idPrefix}-organization`}>{t('builderJobOrganization')}</label>
              <input
                id={`${idPrefix}-organization`}
                value={jobOrganization}
                onChange={(event) => setJobOrganization(event.target.value)}
              />
            </div>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              disabled={!ready || busy !== null}
              onClick={() =>
                run('analyze', async () => {
                  const inputKey = analysisInputKey;
                  const result = await post('/resume-builder/analyze', {
                    document,
                    jobText: jobText.trim() || undefined,
                  });
                  setAnalysis({ inputKey, result: result as Analysis });
                })
              }
            >
              <Target size={16} aria-hidden="true" />
              {busy === 'analyze' ? t('builderWorking') : t('builderAnalyze')}
            </button>
            <button
              type="button"
              disabled={!ready || !jobText.trim() || busy !== null}
              onClick={() =>
                run('variant', async () => {
                  const inputKey = variantInputKey;
                  const result = await post('/resume-builder/variant', {
                    document,
                    jobText: jobText.trim(),
                    templateId,
                  });
                  setVariant({
                    inputKey,
                    jobText: jobText.trim(),
                    templateId,
                    result: result as Variant,
                  });
                })
              }
            >
              <Sparkles size={16} aria-hidden="true" />
              {busy === 'variant' ? t('builderWorking') : t('builderVariant')}
            </button>
            <button
              type="button"
              disabled={!ready || !jobRole.trim() || busy !== null}
              onClick={() =>
                run('letter', async () => {
                  const inputKey = coverLetterInputKey;
                  const result = await post('/resume-builder/cover-letter', {
                    document,
                    role: jobRole.trim(),
                    organization: jobOrganization.trim() || undefined,
                    jobText: jobText.trim() || undefined,
                  });
                  setLetter({ inputKey, result: result as CoverLetter });
                })
              }
            >
              <FileText size={16} aria-hidden="true" />
              {busy === 'letter' ? t('builderWorking') : t('builderCoverLetter')}
            </button>
            <button
              type="button"
              disabled={!ready || busy !== null}
              onClick={() =>
                run('pdf', async () => {
                  const blob = await apiBlob('/resume-builder/export.pdf', {
                    method: 'POST',
                    body: JSON.stringify({ document, templateId }),
                  });
                  const url = URL.createObjectURL(blob);
                  const link = window.document.createElement('a');
                  link.href = url;
                  link.download = 'resume.pdf';
                  link.click();
                  URL.revokeObjectURL(url);
                })
              }
            >
              {busy === 'pdf' ? (
                <LoaderCircle size={16} aria-hidden="true" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              {busy === 'pdf' ? t('builderWorking') : t('builderDownloadPdf')}
            </button>
            <button
              type="button"
              disabled={!ready || busy !== null}
              onClick={() =>
                run('portfolio', async () => {
                  const blob = await apiBlob('/resume-builder/portfolio', {
                    method: 'POST',
                    body: JSON.stringify({ document }),
                  });
                  const url = URL.createObjectURL(blob);
                  const link = window.document.createElement('a');
                  link.href = url;
                  link.download = 'portfolio.html';
                  link.click();
                  URL.revokeObjectURL(url);
                })
              }
            >
              <Download size={16} aria-hidden="true" />
              {busy === 'portfolio' ? t('builderWorking') : t('builderDownloadPortfolio')}
            </button>
            <button
              type="button"
              disabled={!ready || busy !== null}
              onClick={() =>
                run('linkedin', async () => {
                  const inputKey = builderLinkedinChecklistInputKey(document);
                  const result = await post('/resume-builder/linkedin-checklist', { document });
                  setLinkedin({
                    inputKey,
                    result: result as NonNullable<typeof activeLinkedin>,
                  });
                })
              }
            >
              <Target size={16} aria-hidden="true" />
              {busy === 'linkedin' ? t('builderWorking') : t('builderLinkedinChecklist')}
            </button>
          </div>
          <p className={styles.hint}>{t('builderLinkedinIntro')}</p>
          {activeLinkedin ? (
            <div className={styles.results} aria-live="polite">
              <h3>{t('builderLinkedinChecklist')}</h3>
              <p className={styles.hint}>
                {localizedValue(
                  locale,
                  'builderLinkedinProgress',
                  `${activeLinkedin.doneCount}/${activeLinkedin.total}`,
                )}
              </p>
              <ul>
                {activeLinkedin.items.map((item) => (
                  <li key={item.id}>
                    <strong>
                      {item.status === 'done' ? t('builderCheckDone') : t('builderCheckTodo')}:{' '}
                      {item.label}
                    </strong>{' '}
                    — {item.detail}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className={styles.results}>
            <h3>{t('builderBulletTitle')}</h3>
            <p className={styles.hint}>{t('builderBulletIntro')}</p>
            <div className={styles.field}>
              <label htmlFor={`${idPrefix}-bullet`}>{t('builderBulletLabel')}</label>
              <textarea
                id={`${idPrefix}-bullet`}
                rows={3}
                maxLength={600}
                value={bulletText}
                onChange={(event) => setBulletText(event.target.value)}
              />
            </div>
            <div className={styles.actions}>
              <button
                type="button"
                disabled={!bulletText.trim() || busy !== null}
                onClick={() =>
                  run('bullet-rewrite', async () => {
                    const inputKey = builderBulletRewriteInputKey(bulletText);
                    const result = await apiParsed(
                      '/resume-builder/bullet-rewrite',
                      parseBulletRewrite,
                      {
                        method: 'POST',
                        body: JSON.stringify({ bullet: bulletText.trim() }),
                      },
                    );
                    setBulletResult({ inputKey, result });
                  })
                }
              >
                {busy === 'bullet-rewrite' ? (
                  <LoaderCircle size={16} aria-hidden="true" />
                ) : (
                  <PenLine size={16} aria-hidden="true" />
                )}
                {busy === 'bullet-rewrite' ? t('builderWorking') : t('builderBulletButton')}
              </button>
            </div>
            {activeBulletResult ? (
              <div aria-live="polite">
                {activeBulletResult.suggestion ? (
                  <>
                    <div className={styles.field}>
                      <label htmlFor={`${idPrefix}-bullet-suggestion`}>
                        {t('builderBulletSuggestion')}
                      </label>
                      <textarea
                        id={`${idPrefix}-bullet-suggestion`}
                        className={styles.letter}
                        readOnly
                        rows={3}
                        value={activeBulletResult.suggestion}
                      />
                    </div>
                    <p className={styles.hint}>
                      {activeBulletResult.source === 'ai'
                        ? t('builderBulletSourceAi')
                        : t('builderBulletSourceDeterministic')}
                      {!activeBulletResult.ai.enabled ? ` ${t('builderBulletAiOff')}` : ''}
                    </p>
                    <p className={styles.hint}>{t('builderBulletManual')}</p>
                  </>
                ) : (
                  <p className={styles.hint}>{t('builderBulletNone')}</p>
                )}
              </div>
            ) : null}
          </div>
          <div className={styles.results}>
            <h3>{t('builderSavedVersions')}</h3>
            {activeNotice ? <NoticeState tone="status" message={activeNotice} /> : null}
            {savedLoadFailed ? (
              <ErrorState
                variant="inline"
                className={styles.error}
                what={t('builderSavedLoadError')}
                detail={t('builderSavedLoadError')}
                action={
                  <button type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
                    {t('retry')}
                  </button>
                }
              />
            ) : null}
            <div className={styles.actions}>
              <button
                type="button"
                disabled={!ready || busy !== null}
                onClick={() =>
                  run('save-version', async () => {
                    const created = (await post('/resume-builder/documents', {
                      document,
                      templateId,
                      groupId,
                    })) as {
                      id: string;
                      groupId: string;
                      version: number;
                      title: string;
                      templateId: string;
                    };
                    setGroupId(created.groupId);
                    setSaved((current) => [created, ...current]);
                    setSavedLoadFailed(false);
                    setNotice({ inputKey: actionInputKey, result: t('builderSaved') });
                  })
                }
              >
                {busy === 'save-version' ? t('builderWorking') : t('builderSaveVersion')}
              </button>
            </div>
            {saved.length === 0 ? (
              savedLoadFailed ? null : (
                <p>{t('builderNoSaved')}</p>
              )
            ) : (
              <ul>
                {saved.map((item) => (
                  <li key={item.id}>
                    <span>
                      {item.title} ·{' '}
                      {localizedValue(locale, 'builderVersion', String(item.version))}
                    </span>{' '}
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        run('load-version', async () => {
                          const loaded = await apiParsed(
                            `/resume-builder/documents/${item.id}`,
                            parseSavedBuilderDocument,
                          );
                          setState(documentToEditorState(loaded.document as BuilderDocument));
                          setTemplateId(
                            templateIds.includes(loaded.templateId as TemplateId)
                              ? (loaded.templateId as TemplateId)
                              : 'classic',
                          );
                          setGroupId(loaded.groupId);
                        })
                      }
                    >
                      {t('builderLoad')}
                    </button>{' '}
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        run('delete-version', async () => {
                          await apiJson(`/resume-builder/documents/${item.id}`, {
                            method: 'DELETE',
                          });
                          setSaved((current) => current.filter((entry) => entry.id !== item.id));
                        })
                      }
                    >
                      {t('builderDelete')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className={styles.previewColumn}>
          <h3>{t('builderPreview')}</h3>
          {previewStale ? (
            <ErrorState
              variant="inline"
              className={styles.error}
              what={t('builderPreviewError')}
              detail={t('builderPreviewError')}
              action={
                <button type="button" onClick={() => setPreviewAttempt((attempt) => attempt + 1)}>
                  {t('retry')}
                </button>
              }
            />
          ) : null}
          {ready && !PREVIEW_MODE && previewHtml && activeVariant ? (
            <div>
              <h3>{t('builderCompare')}</h3>
              <div className={styles.compare}>
                <figure>
                  <figcaption>{t('builderBefore')}</figcaption>
                  <iframe
                    className={styles.preview}
                    title={t('builderBefore')}
                    sandbox=""
                    srcDoc={previewHtml}
                  />
                </figure>
                <figure>
                  <figcaption>{t('builderAfter')}</figcaption>
                  <iframe
                    className={styles.preview}
                    title={t('builderAfter')}
                    sandbox=""
                    srcDoc={activeVariant.html}
                  />
                </figure>
              </div>
            </div>
          ) : ready && !PREVIEW_MODE && previewHtml ? (
            <iframe
              className={styles.preview}
              title={t('builderPreview')}
              sandbox=""
              srcDoc={previewHtml}
            />
          ) : (
            <p className={styles.previewEmpty}>{t('builderPreviewEmpty')}</p>
          )}
          {activeAnalysis ? (
            <div className={styles.results} aria-live="polite">
              <h3>{localizedValue(locale, 'builderAtsScore', activeAnalysis.ats.score)}</h3>
              <ul className={styles.checks}>
                {activeAnalysis.ats.checks.map((check) => (
                  <li key={check.id} className={styles[check.status]}>
                    <strong>{check.label}</strong>
                    <span>{check.detail}</span>
                  </li>
                ))}
              </ul>
              {activeAnalysis.keywords ? (
                <>
                  {keywordList('builderMatched', activeAnalysis.keywords.matched, styles.chipGood)}
                  {keywordList(
                    'builderMissing',
                    activeAnalysis.keywords.missing,
                    styles.chipMissing,
                  )}
                </>
              ) : null}
            </div>
          ) : null}
          {activeVariant ? (
            <div className={styles.results} aria-live="polite">
              {keywordList('builderHighlighted', activeVariant.highlightedSkills, styles.chipGood)}
              {keywordList('builderMissing', activeVariant.keywords.missing, styles.chipMissing)}
              <h4>{t('builderChanges')}</h4>
              <ul className={styles.diff}>
                {activeVariant.diff.map((entry) => (
                  <li key={`${entry.field}-${entry.detail}`}>{entry.detail}</li>
                ))}
              </ul>
              <button
                type="button"
                className={styles.applyButton}
                onClick={() => {
                  setState(documentToEditorState(activeVariant.document));
                  setVariant(null);
                }}
              >
                {t('builderApplyVariant')}
              </button>{' '}
              <button
                type="button"
                className={styles.applyButton}
                disabled={busy !== null || !activeVariant}
                onClick={() =>
                  variant &&
                  run('variant-pdf', async () => {
                    const blob = await apiBlob('/resume-builder/variant/export.pdf', {
                      method: 'POST',
                      body: JSON.stringify({
                        document,
                        jobText: variant.jobText,
                        templateId: variant.templateId,
                      }),
                    });
                    const url = URL.createObjectURL(blob);
                    const link = window.document.createElement('a');
                    link.href = url;
                    link.download = 'resume-job-version.pdf';
                    link.click();
                    URL.revokeObjectURL(url);
                  })
                }
              >
                {busy === 'variant-pdf' ? (
                  <LoaderCircle size={16} aria-hidden="true" />
                ) : (
                  <Download size={16} aria-hidden="true" />
                )}{' '}
                {busy === 'variant-pdf' ? t('builderWorking') : t('builderDownloadVariantPdf')}
              </button>
            </div>
          ) : null}
          {activeLetter ? (
            <div className={styles.results} aria-live="polite">
              <h3>{t('builderCoverLetterResult')}</h3>
              <textarea
                className={styles.letter}
                readOnly
                rows={14}
                value={activeLetter.text}
                aria-label={t('builderCoverLetterResult')}
              />
              <h4>{t('builderUsedFacts')}</h4>
              <ul className={styles.diff}>
                {activeLetter.usedFacts.map((fact) => (
                  <li key={fact}>{fact}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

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
import { localizedText, localizedValue, useInterfaceLocale } from '../lib/locale';
import {
  documentToEditorState,
  editorStateToDocument,
  emptyBuilderEditorState,
  type BuilderDocument,
  type BuilderEditorState,
} from '../lib/resume-builder-document';
import styles from './resume-builder-panel.module.css';
import { NoticeState } from './ui-states';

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
  const [jobText, setJobText] = useState('');
  const [jobRole, setJobRole] = useState('');
  const [jobOrganization, setJobOrganization] = useState('');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  // The variant is keyed to the exact document it was built from; editing
  // the editor makes it stale and it simply stops rendering.
  const [variant, setVariant] = useState<{
    forDocument: string;
    jobText: string;
    templateId: TemplateId;
    result: Variant;
  } | null>(null);
  const [letter, setLetter] = useState<CoverLetter | null>(null);
  const [linkedin, setLinkedin] = useState<{
    items: { id: string; label: string; status: 'done' | 'todo'; detail: string }[];
    doneCount: number;
    total: number;
  } | null>(null);
  const [bulletText, setBulletText] = useState('');
  const [bulletResult, setBulletResult] = useState<BulletRewrite | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<
    { id: string; groupId: string; version: number; title: string; templateId: string }[]
  >([]);
  const [groupId, setGroupId] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const document = useMemo(() => editorStateToDocument(state), [state]);
  const ready = document.fullName.length > 0;

  const documentKey = JSON.stringify(document);
  const activeVariant = variant?.forDocument === documentKey ? variant.result : null;

  // Debounced live preview. Failures stay silent here (the last good preview
  // remains) so typing never flashes errors; explicit actions report them.
  useEffect(() => {
    if (!ready || PREVIEW_MODE) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      post('/resume-builder/render', { document, templateId }, controller.signal)
        .then((result) => {
          const body = result as {
            html?: unknown;
            templates?: { id: string; name: string }[];
          };
          if (typeof body.html === 'string') setPreviewHtml(body.html);
          if (Array.isArray(body.templates))
            setTemplateNames(
              Object.fromEntries(body.templates.map((entry) => [entry.id, entry.name])),
            );
        })
        .catch(() => undefined);
    }, 700);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [document, templateId, ready]);

  // Saved versions + one-time profile prefill for an empty editor. Prefill only
  // copies the candidate's own saved profile facts; it never overwrites typing.
  useEffect(() => {
    if (PREVIEW_MODE) return;
    const controller = new AbortController();
    apiParsed('/resume-builder/documents', parseSavedBuilderDocuments, {
      signal: controller.signal,
    })
      .then((result) => setSaved(result.items))
      .catch(() => undefined);
    apiJson('/profile', { signal: controller.signal })
      .then((result) => {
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
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function run(action: string, task: () => Promise<void>) {
    setBusy(action);
    setError('');
    try {
      await task();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('builderError'));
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
      {error ? (
        <NoticeState tone="alert" className={styles.error}>
          {error}
        </NoticeState>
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
                  const result = await post('/resume-builder/analyze', {
                    document,
                    jobText: jobText.trim() || undefined,
                  });
                  setAnalysis(result as Analysis);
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
                  const result = await post('/resume-builder/variant', {
                    document,
                    jobText,
                    templateId,
                  });
                  setVariant({
                    forDocument: documentKey,
                    jobText,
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
                  const result = await post('/resume-builder/cover-letter', {
                    document,
                    role: jobRole.trim(),
                    organization: jobOrganization.trim() || undefined,
                    jobText: jobText.trim() || undefined,
                  });
                  setLetter(result as CoverLetter);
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
                  const result = await post('/resume-builder/linkedin-checklist', { document });
                  setLinkedin(result as typeof linkedin);
                })
              }
            >
              <Target size={16} aria-hidden="true" />
              {busy === 'linkedin' ? t('builderWorking') : t('builderLinkedinChecklist')}
            </button>
          </div>
          <p className={styles.hint}>{t('builderLinkedinIntro')}</p>
          {linkedin ? (
            <div className={styles.results} aria-live="polite">
              <h3>{t('builderLinkedinChecklist')}</h3>
              <p className={styles.hint}>
                {localizedValue(
                  locale,
                  'builderLinkedinProgress',
                  `${linkedin.doneCount}/${linkedin.total}`,
                )}
              </p>
              <ul>
                {linkedin.items.map((item) => (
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
                onChange={(event) => {
                  setBulletText(event.target.value);
                  setBulletResult(null);
                }}
              />
            </div>
            <div className={styles.actions}>
              <button
                type="button"
                disabled={!bulletText.trim() || busy !== null}
                onClick={() =>
                  run('bullet-rewrite', async () => {
                    const result = await apiParsed(
                      '/resume-builder/bullet-rewrite',
                      parseBulletRewrite,
                      {
                        method: 'POST',
                        body: JSON.stringify({ bullet: bulletText.trim() }),
                      },
                    );
                    setBulletResult(result);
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
            {bulletResult ? (
              <div aria-live="polite">
                {bulletResult.suggestion ? (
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
                        value={bulletResult.suggestion}
                      />
                    </div>
                    <p className={styles.hint}>
                      {bulletResult.source === 'ai'
                        ? t('builderBulletSourceAi')
                        : t('builderBulletSourceDeterministic')}
                      {!bulletResult.ai.enabled ? ` ${t('builderBulletAiOff')}` : ''}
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
            {notice ? <NoticeState tone="status" message={notice} /> : null}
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
                    setNotice(t('builderSaved'));
                  }).catch(() => setError(t('builderSaveError')))
                }
              >
                {busy === 'save-version' ? t('builderWorking') : t('builderSaveVersion')}
              </button>
            </div>
            {saved.length === 0 ? (
              <p>{t('builderNoSaved')}</p>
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
                        }).catch(() => setError(t('builderDeleteError')))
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
          {analysis ? (
            <div className={styles.results} aria-live="polite">
              <h3>{localizedValue(locale, 'builderAtsScore', analysis.ats.score)}</h3>
              <ul className={styles.checks}>
                {analysis.ats.checks.map((check) => (
                  <li key={check.id} className={styles[check.status]}>
                    <strong>{check.label}</strong>
                    <span>{check.detail}</span>
                  </li>
                ))}
              </ul>
              {analysis.keywords ? (
                <>
                  {keywordList('builderMatched', analysis.keywords.matched, styles.chipGood)}
                  {keywordList('builderMissing', analysis.keywords.missing, styles.chipMissing)}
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
                disabled={busy !== null || !variant}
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
          {letter ? (
            <div className={styles.results} aria-live="polite">
              <h3>{t('builderCoverLetterResult')}</h3>
              <textarea
                className={styles.letter}
                readOnly
                rows={14}
                value={letter.text}
                aria-label={t('builderCoverLetterResult')}
              />
              <h4>{t('builderUsedFacts')}</h4>
              <ul className={styles.diff}>
                {letter.usedFacts.map((fact) => (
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

'use client';

import '../lib/zod-config';

import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Ban, RotateCcw } from 'lucide-react';
import { resumeSkillKey, type ResumeSkillCorrection } from '@careerscope/shared';
import { apiParsed } from '../lib/api';
import { parseResumeSkillCorrections, type ResumeProposal } from '../lib/api-schemas';
import {
  localizedErrorDetail,
  localizedText,
  localizedValue,
  useInterfaceLocale,
} from '../lib/locale';
import styles from './resume-panel.module.css';
import { ErrorState, NoticeState } from './ui-states';

/**
 * Per-skill correction of one parsed resume (Stage 7.02): exclude a parsed
 * skill the owner does not claim, or rename it to the owner's name for it.
 * Decisions are saved against this parsed result and matching reads the
 * corrected view; skills typed into the profile are never touched here.
 */
export default function ResumeSkillCorrections({
  resumeId,
  derived,
  skillCorrections,
  csrf,
  onSaved,
}: {
  resumeId: string;
  derived: ResumeProposal;
  skillCorrections: ResumeSkillCorrection[];
  csrf: string;
  onSaved: () => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const skills = [
    ...new Map(
      [...derived.techStack, ...derived.recentSkills].map((skill) => [
        resumeSkillKey(skill),
        skill,
      ]),
    ).values(),
  ];
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        skillCorrections
          .filter(({ decision }) => decision === 'excluded')
          .map(({ skill }) => resumeSkillKey(skill)),
      ),
  );
  const [renames, setRenames] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      skillCorrections
        .filter(({ decision }) => decision === 'renamed')
        .map(({ skill, replacement }) => [resumeSkillKey(skill), replacement ?? '']),
    ),
  );
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (payload: ResumeSkillCorrection[]) =>
      apiParsed(
        `/resumes/${encodeURIComponent(resumeId)}/skill-corrections`,
        parseResumeSkillCorrections,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
          body: JSON.stringify({ skillCorrections: payload }),
        },
      ),
    onSuccess: () => {
      setSaved(true);
      onSaved();
    },
  });

  if (!skills.length) return null;

  const invalid = skills.some((skill) => {
    const rename = (renames[resumeSkillKey(skill)] ?? '').trim();
    return rename !== '' && resumeSkillKey(rename) === resumeSkillKey(skill);
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalid || save.isPending) return;
    const payload: ResumeSkillCorrection[] = skills.flatMap((skill): ResumeSkillCorrection[] => {
      const key = resumeSkillKey(skill);
      if (excluded.has(key)) return [{ skill, decision: 'excluded', replacement: null }];
      const rename = (renames[key] ?? '').trim();
      return rename ? [{ skill, decision: 'renamed', replacement: rename }] : [];
    });
    setSaved(false);
    save.mutate(payload);
  }

  return (
    <form className={styles.draftSelection} onSubmit={submit} lang={locale}>
      <fieldset>
        <legend>{t('resumeSkillCorrectionLegend')}</legend>
        <p>{t('resumeSkillCorrectionIntro')}</p>
        <ul>
          {skills.map((skill) => {
            const key = resumeSkillKey(skill);
            const isExcluded = excluded.has(key);
            const renameId = `resume-skill-rename-${key.replaceAll(/[^a-z0-9]+/g, '-')}`;
            return (
              <li key={key}>
                <bdi lang="und">{skill}</bdi>
                {isExcluded && <span> {t('resumeSkillCorrectionExcluded')}</span>}
                <button
                  type="button"
                  aria-label={localizedValue(
                    locale,
                    isExcluded ? 'resumeSkillCorrectionRestore' : 'resumeSkillCorrectionExclude',
                    skill,
                  )}
                  onClick={() => {
                    setSaved(false);
                    setExcluded((current) => {
                      const next = new Set(current);
                      if (next.has(key)) next.delete(key);
                      else next.add(key);
                      return next;
                    });
                  }}
                >
                  {isExcluded ? <RotateCcw size={16} /> : <Ban size={16} />}
                  {localizedValue(
                    locale,
                    isExcluded ? 'resumeSkillCorrectionRestore' : 'resumeSkillCorrectionExclude',
                    skill,
                  )}
                </button>
                {!isExcluded && (
                  <>
                    <label htmlFor={renameId}>
                      {localizedValue(locale, 'resumeSkillCorrectionRenameLabel', skill)}
                    </label>
                    <input
                      id={renameId}
                      type="text"
                      maxLength={120}
                      value={renames[key] ?? ''}
                      onChange={(event) => {
                        setSaved(false);
                        setRenames((current) => ({
                          ...current,
                          [key]: event.currentTarget.value,
                        }));
                      }}
                    />
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {invalid && <NoticeState tone="alert">{t('resumeSkillCorrectionInvalid')}</NoticeState>}
      </fieldset>
      <button type="submit" disabled={save.isPending || invalid}>
        {t('resumeSkillCorrectionSave')}
      </button>
      {saved && !save.isPending && (
        <NoticeState tone="status">{t('resumeSkillCorrectionSaved')}</NoticeState>
      )}
      {save.error && (
        <ErrorState
          variant="inline"
          what={t('resumeSkillCorrectionSaveError')}
          detail={localizedErrorDetail(locale, save.error) ?? t('resumeSkillCorrectionSaveError')}
        />
      )}
    </form>
  );
}

'use client';

import '../lib/zod-config';

import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  isValidResumeCorrectionValue,
  type ResumeCorrectionDecision,
  type ResumeFieldCorrection,
  type ResumeImportField,
} from '@careerscope/shared';
import { apiParsed } from '../lib/api';
import { parseResumeCorrections, type ResumeProposal } from '../lib/api-schemas';
import {
  localizedErrorDetail,
  localizedText,
  localizedValue,
  useInterfaceLocale,
  type InterfaceMessage,
} from '../lib/locale';
import styles from './resume-panel.module.css';
import { ErrorState, NoticeState } from './ui-states';

const fieldLabelKeys: Record<ResumeImportField, InterfaceMessage> = {
  fullName: 'resumeCorrectionField_fullName',
  email: 'resumeCorrectionField_email',
  phone: 'resumeCorrectionField_phone',
  location: 'resumeCorrectionField_location',
  linkedin: 'resumeCorrectionField_linkedin',
  github: 'resumeCorrectionField_github',
  portfolio: 'resumeCorrectionField_portfolio',
  techStack: 'resumeCorrectionField_techStack',
  titles: 'resumeCorrectionField_titles',
  yearsOfExperience: 'resumeCorrectionField_yearsOfExperience',
  education: 'resumeCorrectionField_education',
  experience: 'resumeCorrectionField_experience',
};
const listFields = new Set<ResumeImportField>(['techStack', 'titles', 'education', 'experience']);

/** The parsed value of one field as editable text, or '' when the parser found none. */
function parsedFieldText(derived: ResumeProposal, field: ResumeImportField): string {
  switch (field) {
    case 'techStack':
      return derived.techStack.join('\n');
    case 'titles':
      return derived.titles.join('\n');
    case 'yearsOfExperience':
      return derived.yearsOfExperience?.toString() ?? '';
    case 'education':
      return (
        derived.educationClaims.length
          ? derived.educationClaims.map((claim) => claim.normalizedText)
          : derived.education
      ).join('\n');
    case 'experience':
      return (
        derived.experienceClaims.length
          ? derived.experienceClaims.map((claim) => claim.normalizedText)
          : derived.experience
      ).join('\n');
    default:
      return derived[field] ?? '';
  }
}

type Decision = ResumeCorrectionDecision | 'undecided';

/**
 * Per-field manual correction of one parsed resume (Stage 4.08): accept,
 * edit, or reject each parsed field. Decisions are saved against this parsed
 * result on the server and survive reloads; the parsed result itself is
 * never rewritten, and clearing every decision restores the parser view.
 * Saved corrections shape the profile draft and proposal review below.
 */
export default function ResumeFieldCorrections({
  resumeId,
  derived,
  corrections,
  csrf,
  onSaved,
}: {
  resumeId: string;
  derived: ResumeProposal;
  corrections: ResumeFieldCorrection[];
  csrf: string;
  onSaved: () => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  const fieldLabel = (field: ResumeImportField) => t(fieldLabelKeys[field]);
  const fields = (Object.keys(fieldLabelKeys) as ResumeImportField[]).filter(
    (field) => parsedFieldText(derived, field).trim() !== '',
  );
  const [decisions, setDecisions] = useState<Partial<Record<ResumeImportField, Decision>>>(() =>
    Object.fromEntries(corrections.map(({ field, decision }) => [field, decision])),
  );
  const [values, setValues] = useState<Partial<Record<ResumeImportField, string>>>(() =>
    Object.fromEntries(
      corrections
        .filter(({ decision }) => decision === 'edited')
        .map(({ field, value }) => [field, value ?? '']),
    ),
  );
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (payload: ResumeFieldCorrection[]) =>
      apiParsed(`/resumes/${encodeURIComponent(resumeId)}/corrections`, parseResumeCorrections, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ corrections: payload }),
      }),
    onSuccess: () => {
      setSaved(true);
      onSaved();
    },
  });

  if (!fields.length) return <p lang={locale}>{t('resumeCorrectionNone')}</p>;

  const invalid = fields.filter(
    (field) =>
      decisions[field] === 'edited' &&
      !isValidResumeCorrectionValue(field, values[field] ?? parsedFieldText(derived, field)),
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalid.length || save.isPending) return;
    const payload: ResumeFieldCorrection[] = fields.flatMap((field) => {
      const decision = decisions[field] ?? 'undecided';
      if (decision === 'undecided') return [];
      return [
        {
          field,
          decision,
          value: decision === 'edited' ? (values[field] ?? parsedFieldText(derived, field)) : null,
        },
      ];
    });
    setSaved(false);
    save.mutate(payload);
  }

  return (
    <form className={styles.draftSelection} onSubmit={submit} lang={locale}>
      <fieldset>
        <legend>{t('resumeCorrectionLegend')}</legend>
        <p>{t('resumeCorrectionIntro')}</p>
        {fields.map((field) => {
          const parsed = parsedFieldText(derived, field);
          const decision = decisions[field] ?? 'undecided';
          const value = values[field] ?? parsed;
          const inputId = `resume-correction-${field}`;
          const isInvalid = invalid.includes(field);
          return (
            <fieldset key={field}>
              <legend>
                {fieldLabel(field)}: <bdi lang="und">{parsed.replaceAll('\n', ', ')}</bdi>
              </legend>
              {(
                [
                  ['undecided', 'resumeCorrectionUndecided'],
                  ['accepted', 'resumeCorrectionAccepted'],
                  ['edited', 'resumeCorrectionEdited'],
                  ['rejected', 'resumeCorrectionRejected'],
                ] as const satisfies readonly (readonly [Decision, InterfaceMessage])[]
              ).map(([option, labelKey]) => (
                <label key={option}>
                  <input
                    type="radio"
                    name={inputId}
                    value={option}
                    checked={decision === option}
                    onChange={() => {
                      setSaved(false);
                      setDecisions((current) => ({ ...current, [field]: option }));
                    }}
                  />
                  <span>{t(labelKey)}</span>
                </label>
              ))}
              {decision === 'edited' &&
                (listFields.has(field) ? (
                  <textarea
                    id={`${inputId}-value`}
                    aria-label={localizedValue(
                      locale,
                      'resumeCorrectionCorrectedLabelPerLine',
                      fieldLabel(field).toLowerCase(),
                    )}
                    aria-invalid={isInvalid}
                    aria-describedby={isInvalid ? `${inputId}-error` : undefined}
                    rows={Math.min(Math.max(value.split('\n').length, 2), 6)}
                    value={value}
                    onChange={(event) => {
                      setSaved(false);
                      setValues((current) => ({ ...current, [field]: event.currentTarget.value }));
                    }}
                  />
                ) : (
                  <input
                    id={`${inputId}-value`}
                    aria-label={localizedValue(
                      locale,
                      'resumeCorrectionCorrectedLabel',
                      fieldLabel(field).toLowerCase(),
                    )}
                    aria-invalid={isInvalid}
                    aria-describedby={isInvalid ? `${inputId}-error` : undefined}
                    type={field === 'yearsOfExperience' ? 'number' : 'text'}
                    min={field === 'yearsOfExperience' ? 0 : undefined}
                    max={field === 'yearsOfExperience' ? 60 : undefined}
                    step={field === 'yearsOfExperience' ? 0.5 : undefined}
                    value={value}
                    onChange={(event) => {
                      setSaved(false);
                      setValues((current) => ({ ...current, [field]: event.currentTarget.value }));
                    }}
                  />
                ))}
              {isInvalid && (
                <NoticeState tone="alert" id={`${inputId}-error`}>
                  {localizedValue(
                    locale,
                    'resumeCorrectionInvalid',
                    fieldLabel(field).toLowerCase(),
                  )}
                </NoticeState>
              )}
            </fieldset>
          );
        })}
      </fieldset>
      <button type="submit" disabled={save.isPending || invalid.length > 0}>
        {t('resumeCorrectionSave')}
      </button>
      {saved && !save.isPending && (
        <NoticeState tone="status">{t('resumeCorrectionSaved')}</NoticeState>
      )}
      {save.error && (
        <ErrorState
          variant="inline"
          what={t('resumeCorrectionSaveError')}
          detail={localizedErrorDetail(locale, save.error) ?? t('resumeCorrectionSaveError')}
        />
      )}
    </form>
  );
}

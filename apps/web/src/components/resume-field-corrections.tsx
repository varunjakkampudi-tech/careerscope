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
import styles from './resume-panel.module.css';

const fieldLabels: Record<ResumeImportField, string> = {
  fullName: 'Full name',
  email: 'Email',
  phone: 'Phone',
  location: 'Location',
  linkedin: 'LinkedIn',
  github: 'GitHub',
  portfolio: 'Portfolio',
  techStack: 'Skills',
  titles: 'Role titles',
  yearsOfExperience: 'Years of experience',
  education: 'Education',
  experience: 'Experience',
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
  const fields = (Object.keys(fieldLabels) as ResumeImportField[]).filter(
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

  if (!fields.length) return <p>No parsed fields are available to correct for this resume.</p>;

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
    <form className={styles.draftSelection} onSubmit={submit}>
      <fieldset>
        <legend>Correct parsed fields</legend>
        <p>
          Accept, edit, or reject each field the parser found. Decisions are saved with this resume
          and used when you build your profile draft. The original parsed result is kept.
        </p>
        {fields.map((field) => {
          const parsed = parsedFieldText(derived, field);
          const decision = decisions[field] ?? 'undecided';
          const value = values[field] ?? parsed;
          const inputId = `resume-correction-${field}`;
          const isInvalid = invalid.includes(field);
          return (
            <fieldset key={field}>
              <legend>
                {fieldLabels[field]}: <bdi lang="und">{parsed.replaceAll('\n', ', ')}</bdi>
              </legend>
              {(
                [
                  ['undecided', 'No decision'],
                  ['accepted', 'Accept as parsed'],
                  ['edited', 'Edit'],
                  ['rejected', 'Reject'],
                ] as const
              ).map(([option, label]) => (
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
                  <span>{label}</span>
                </label>
              ))}
              {decision === 'edited' &&
                (listFields.has(field) ? (
                  <textarea
                    id={`${inputId}-value`}
                    aria-label={`Corrected ${fieldLabels[field].toLowerCase()}, one entry per line`}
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
                    aria-label={`Corrected ${fieldLabels[field].toLowerCase()}`}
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
                <p id={`${inputId}-error`} role="alert">
                  Enter a valid {fieldLabels[field].toLowerCase()} value, or choose another
                  decision.
                </p>
              )}
            </fieldset>
          );
        })}
      </fieldset>
      <button type="submit" disabled={save.isPending || invalid.length > 0}>
        Save corrections
      </button>
      {saved && !save.isPending && <p role="status">Corrections saved for this resume.</p>}
      {save.error && <p role="alert">Could not save corrections. {save.error.message}</p>}
    </form>
  );
}

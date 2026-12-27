'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, X } from 'lucide-react';
import { PREVIEW_MODE, apiBlob, apiParsed } from '../lib/api';
import {
  parseInterviewRound,
  parseInterviewRounds,
  parseResumeList,
  type InterviewRound as Round,
} from '../lib/api-schemas';
import { ownerKey, useOwner } from '../lib/session';
import {
  interfaceLocaleTag,
  localizedErrorDetail,
  localizedText,
  localizedValue,
  useInterfaceLocale,
} from '../lib/locale';
import { ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './interview-organizer.module.css';

type Draft = Omit<
  Round,
  'id' | 'leadId' | 'startsAt' | 'reminderAt' | 'revision' | 'feedbackFollowUpAt'
> & {
  startsAtLocal: string;
  reminderAtLocal: string;
  feedbackFollowUpDateLocal: string;
};
type WriteInput = Omit<Draft, 'startsAtLocal' | 'reminderAtLocal' | 'feedbackFollowUpDateLocal'> & {
  startsAt: string;
  reminderAt: string | null;
  feedbackFollowUpAt: string | null;
};

const feedbackOutcomeKeys = {
  pending: 'interviewFeedbackOutcomePending',
  advanced: 'interviewFeedbackOutcomeAdvanced',
  rejected: 'interviewFeedbackOutcomeRejected',
  offer: 'interviewFeedbackOutcomeOffer',
  no_decision: 'interviewFeedbackOutcomeNoDecision',
} as const;

const formatValueKeys = {
  video: 'interviewFormatVideoValue',
  phone: 'interviewFormatPhoneValue',
  onsite: 'interviewFormatOnsiteValue',
  other: 'interviewFormatOtherValue',
} as const;
const formatOptionKeys = {
  video: 'interviewFormatVideo',
  phone: 'interviewFormatPhone',
  onsite: 'interviewFormatOnsite',
  other: 'interviewFormatOther',
} as const;
const statusValueKeys = {
  scheduled: 'interviewStatusScheduledValue',
  completed: 'interviewStatusCompletedValue',
  cancelled: 'interviewStatusCancelledValue',
} as const;
const statusOptionKeys = {
  scheduled: 'interviewStatusScheduled',
  completed: 'interviewStatusCompleted',
  cancelled: 'interviewStatusCancelled',
} as const;

function localTimeInZone(value: string, timeZone: string): string {
  const instant = new Date(value);
  const fields = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const parts = Object.fromEntries(fields.map(({ type, value: part }) => [type, part]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

type TimeZoneErrors = { invalid: string; invalidCalendar: string; missing: string; twice: string };

function instantForTimeZone(value: string, timeZone: string, errors: TimeZoneErrors): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(errors.invalid);
  const [, year, month, day, hour, minute] = match;
  const expected = [Number(year), Number(month), Number(day), Number(hour), Number(minute)];
  const target = Date.UTC(expected[0]!, expected[1]! - 1, expected[2]!, expected[3]!, expected[4]!);
  if (new Date(target).toISOString().slice(0, 16) !== value)
    throw new Error(errors.invalidCalendar);

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const candidates = new Set<number>();
  for (let delta = -36; delta <= 36; delta += 6) {
    const sample = target + delta * 60 * 60 * 1000;
    const fields = Object.fromEntries(
      formatter.formatToParts(new Date(sample)).map(({ type, value: part }) => [type, part]),
    );
    const represented = Date.UTC(
      Number(fields.year),
      Number(fields.month) - 1,
      Number(fields.day),
      Number(fields.hour),
      Number(fields.minute),
      Number(fields.second),
    );
    const candidate = target - (represented - sample);
    const check = formatter.formatToParts(new Date(candidate));
    const actual = Object.fromEntries(check.map(({ type, value: part }) => [type, part]));
    if (
      Number(actual.year) === expected[0] &&
      Number(actual.month) === expected[1] &&
      Number(actual.day) === expected[2] &&
      Number(actual.hour) === expected[3] &&
      Number(actual.minute) === expected[4]
    )
      candidates.add(candidate);
  }
  if (candidates.size !== 1) throw new Error(candidates.size === 0 ? errors.missing : errors.twice);
  return new Date([...candidates][0]!).toISOString();
}

function emptyDraft(): Draft {
  return {
    title: '',
    startsAtLocal: '',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    format: 'video',
    status: 'scheduled',
    contacts: [],
    checklist: [],
    notes: '',
    reminderAtLocal: '',
    feedbackOutcome: 'pending',
    feedbackOutcomeReason: '',
    feedbackStrengths: '',
    feedbackImprovements: '',
    feedbackFollowUpAction: '',
    feedbackFollowUpDateLocal: '',
    resumeUploadIds: [],
  };
}

function editDraft(round: Round): Draft {
  return {
    title: round.title,
    startsAtLocal: localTimeInZone(round.startsAt, round.timeZone),
    timeZone: round.timeZone,
    format: round.format,
    status: round.status,
    contacts: round.contacts.map((contact) => ({ ...contact })),
    checklist: round.checklist.map((item) => ({ ...item })),
    notes: round.notes,
    reminderAtLocal: round.reminderAt ? localTimeInZone(round.reminderAt, round.timeZone) : '',
    feedbackOutcome: round.feedbackOutcome,
    feedbackOutcomeReason: round.feedbackOutcomeReason,
    feedbackStrengths: round.feedbackStrengths,
    feedbackImprovements: round.feedbackImprovements,
    feedbackFollowUpAction: round.feedbackFollowUpAction,
    feedbackFollowUpDateLocal: round.feedbackFollowUpAt
      ? localTimeInZone(round.feedbackFollowUpAt, round.timeZone).slice(0, 10)
      : '',
    resumeUploadIds: [...round.resumeUploadIds],
  };
}

function displayDate(value: string, timeZone: string, localeTag: string): string {
  return new Intl.DateTimeFormat(localeTag, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
}

export default function InterviewOrganizer({ leadId, csrf }: { leadId: string; csrf: string }) {
  const locale = useInterfaceLocale();
  const localeTag = interfaceLocaleTag(locale);
  const owner = useOwner();
  const cache = useQueryClient();
  const [editing, setEditing] = useState<{ id: string; revision: number } | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [newChecklistItem, setNewChecklistItem] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const roundsKey = ownerKey(owner, 'interview-rounds', leadId);
  const rounds = useQuery({
    queryKey: roundsKey,
    queryFn: ({ signal }) =>
      apiParsed(`/leads/${leadId}/interviews`, parseInterviewRounds, { signal }),
    enabled: Boolean(owner),
    retry: 1,
  });
  const resumes = useQuery({
    queryKey: ownerKey(owner, 'resumes'),
    queryFn: ({ signal }) => apiParsed('/resumes', parseResumeList, { signal }),
    enabled: Boolean(owner),
    retry: 1,
  });
  const mutation = useMutation({
    mutationFn: (payload: WriteInput) =>
      editing && editing !== 'new'
        ? apiParsed(`/interviews/${editing.id}`, parseInterviewRound, {
            method: 'PUT',
            headers: { 'x-csrf-token': csrf },
            body: JSON.stringify({
              ...payload,
              revision: editing.revision,
            }),
          })
        : apiParsed(`/leads/${leadId}/interviews`, parseInterviewRound, {
            method: 'POST',
            headers: { 'x-csrf-token': csrf },
            body: JSON.stringify(payload),
          }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: roundsKey });
      setEditing(null);
      setDraft(emptyDraft());
      setFormError(null);
    },
  });
  const parsedResumes = useMemo(
    () => (resumes.data?.items ?? []).filter((item) => item.status === 'parsed'),
    [resumes.data?.items],
  );

  const roundChanged =
    editing !== null &&
    editing !== 'new' &&
    rounds.data !== undefined &&
    rounds.data.items.find((item) => item.id === editing.id)?.revision !== editing.revision;

  function beginEdit(round: Round): void {
    setEditing({ id: round.id, revision: round.revision });
    setDraft(editDraft(round));
    setFormError(null);
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (roundChanged) return;
    setFormError(null);
    try {
      const timeZoneErrors = {
        invalid: localizedText(locale, 'interviewInvalidDateTime'),
        invalidCalendar: localizedText(locale, 'interviewInvalidCalendarDateTime'),
        missing: localizedText(locale, 'interviewLocalTimeMissing'),
        twice: localizedText(locale, 'interviewLocalTimeTwice'),
      };
      const startsAt = instantForTimeZone(draft.startsAtLocal, draft.timeZone, timeZoneErrors);
      const reminderAt = draft.reminderAtLocal
        ? instantForTimeZone(draft.reminderAtLocal, draft.timeZone, timeZoneErrors)
        : null;
      if (reminderAt && Date.parse(reminderAt) >= Date.parse(startsAt))
        throw new Error(localizedText(locale, 'interviewReminderBefore'));
      if (draft.feedbackFollowUpDateLocal && !draft.feedbackFollowUpAction.trim())
        throw new Error(localizedText(locale, 'interviewFollowUpActionNeeded'));
      mutation.mutate({
        feedbackOutcome: draft.feedbackOutcome,
        feedbackOutcomeReason: draft.feedbackOutcomeReason,
        feedbackStrengths: draft.feedbackStrengths,
        feedbackImprovements: draft.feedbackImprovements,
        feedbackFollowUpAction: draft.feedbackFollowUpAction,
        feedbackFollowUpAt: draft.feedbackFollowUpDateLocal
          ? instantForTimeZone(
              `${draft.feedbackFollowUpDateLocal}T09:00`,
              draft.timeZone,
              timeZoneErrors,
            )
          : null,
        title: draft.title,
        startsAt,
        timeZone: draft.timeZone,
        format: draft.format,
        status: draft.status,
        checklist: draft.checklist,
        notes: draft.notes,
        reminderAt,
        resumeUploadIds: draft.resumeUploadIds,
        contacts: draft.contacts.filter((contact) => contact.name.trim()),
      });
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : localizedText(locale, 'interviewCheckDetails'),
      );
    }
  }

  return (
    <section className={styles.panel} aria-label={localizedText(locale, 'interviewOrganizerLabel')}>
      <div className={styles.heading}>
        <div>
          <h2>{localizedText(locale, 'interviewDrawerOpen')}</h2>
          <p>{localizedText(locale, 'interviewOrganizerIntro')}</p>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={PREVIEW_MODE}
          onClick={() => {
            void apiBlob('/interviews/calendar.ics').then((blob) => {
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = 'careerscope-interviews.ics';
              link.click();
              URL.revokeObjectURL(url);
            });
          }}
        >
          {localizedText(locale, 'interviewCalendarDownload')}
        </button>
        {!editing && (
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              setDraft(emptyDraft());
              setEditing('new');
            }}
          >
            <Plus size={16} aria-hidden="true" /> {localizedText(locale, 'interviewAddRound')}
          </button>
        )}
      </div>

      {rounds.error && (
        <ErrorState
          variant="inline"
          what={
            rounds.data
              ? localizedText(locale, 'interviewRoundsRefreshError')
              : localizedText(locale, 'interviewRoundsLoadError')
          }
          detail={
            localizedErrorDetail(locale, rounds.error) ??
            localizedText(locale, 'interviewRoundsLoadError')
          }
          action={
            <>
              {' '}
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={rounds.isFetching}
                onClick={() => void rounds.refetch()}
              >
                {rounds.isFetching
                  ? localizedText(locale, 'retrying')
                  : localizedText(locale, 'interviewRetryRounds')}
              </button>
            </>
          }
        />
      )}
      {rounds.isPending ? (
        <LoadingState variant="inline" message={localizedText(locale, 'interviewLoadingRounds')} />
      ) : rounds.data?.items.length ? (
        <ol className={styles.roundList}>
          {rounds.data.items.map((round) => (
            <li key={round.id} className={styles.round}>
              <div className={styles.roundHeader}>
                <div>
                  <h3>{round.title}</h3>
                  <p>
                    {displayDate(round.startsAt, round.timeZone, localeTag)} · {round.timeZone} ·{' '}
                    {localizedText(locale, formatValueKeys[round.format])}
                  </p>
                </div>
                <span className={styles.status} data-status={round.status}>
                  {localizedText(locale, statusValueKeys[round.status])}
                </span>
              </div>
              {round.contacts.length > 0 && (
                <p className={styles.detailLine}>
                  {localizedText(locale, 'interviewInterviewer', round.contacts.length)}:{' '}
                  {round.contacts.map((contact) => contact.name).join(', ')}
                </p>
              )}
              {round.checklist.length > 0 && (
                <ul
                  className={styles.checklist}
                  aria-label={localizedValue(locale, 'interviewChecklistLabel', round.title)}
                >
                  {round.checklist.map((item) => (
                    <li key={item.id}>
                      {`${localizedText(
                        locale,
                        item.completed ? 'interviewChecklistDone' : 'interviewChecklistToDo',
                      )} `}
                      {item.label}
                    </li>
                  ))}
                </ul>
              )}
              {round.notes && <p className={styles.notes}>{round.notes}</p>}
              {round.feedbackOutcome !== 'pending' && (
                <p className={styles.detailLine}>
                  {localizedText(locale, 'interviewFeedbackOutcome')}:{' '}
                  {localizedText(locale, feedbackOutcomeKeys[round.feedbackOutcome])}
                  {round.feedbackOutcomeReason ? ` — ${round.feedbackOutcomeReason}` : ''}
                </p>
              )}
              {round.feedbackFollowUpAction && (
                <p className={styles.detailLine}>
                  {localizedText(locale, 'interviewFeedbackFollowUpAction')}:{' '}
                  {round.feedbackFollowUpAction}
                  {round.feedbackFollowUpAt
                    ? ` · ${displayDate(round.feedbackFollowUpAt, round.timeZone, localeTag)}`
                    : ''}
                </p>
              )}
              {round.reminderAt && (
                <p className={styles.notice}>
                  {localizedValue(
                    locale,
                    'interviewReminderSaved',
                    displayDate(round.reminderAt, round.timeZone, localeTag),
                  )}
                </p>
              )}
              {round.resumeUploadIds.length > 0 && (
                <p className={styles.detailLine}>
                  {localizedValue(locale, 'interviewResumeAttached', round.resumeUploadIds.length)}
                </p>
              )}
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => beginEdit(round)}
              >
                {localizedText(locale, 'interviewEditRound')}
              </button>
            </li>
          ))}
        </ol>
      ) : rounds.data && !rounds.error ? (
        <p className={styles.empty}>{localizedText(locale, 'interviewRoundsEmpty')}</p>
      ) : null}

      {editing && (
        <form className={styles.form} onSubmit={submit}>
          <h3>
            {localizedText(
              locale,
              editing === 'new' ? 'interviewAddRoundTitle' : 'interviewEditRoundTitle',
            )}
          </h3>
          <label>
            {localizedText(locale, 'interviewRoundName')}
            <input
              required
              maxLength={120}
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <label>
            {localizedText(locale, 'interviewDateTime')}
            <input
              required
              type="datetime-local"
              value={draft.startsAtLocal}
              onChange={(event) => setDraft({ ...draft, startsAtLocal: event.target.value })}
            />
          </label>
          <label>
            {localizedText(locale, 'interviewTimeZone')}
            <input
              required
              maxLength={128}
              value={draft.timeZone}
              onChange={(event) => setDraft({ ...draft, timeZone: event.target.value })}
            />
          </label>
          <label>
            {localizedText(locale, 'interviewFormat')}
            <select
              value={draft.format}
              onChange={(event) =>
                setDraft({ ...draft, format: event.target.value as Draft['format'] })
              }
            >
              {(Object.keys(formatOptionKeys) as Array<keyof typeof formatOptionKeys>).map(
                (format) => (
                  <option key={format} value={format}>
                    {localizedText(locale, formatOptionKeys[format])}
                  </option>
                ),
              )}
            </select>
          </label>
          <label>
            {localizedText(locale, 'interviewStatus')}
            <select
              value={draft.status}
              onChange={(event) =>
                setDraft({ ...draft, status: event.target.value as Draft['status'] })
              }
            >
              {(Object.keys(statusOptionKeys) as Array<keyof typeof statusOptionKeys>).map(
                (status) => (
                  <option key={status} value={status}>
                    {localizedText(locale, statusOptionKeys[status])}
                  </option>
                ),
              )}
            </select>
          </label>
          <fieldset>
            <legend>{localizedText(locale, 'interviewContacts')}</legend>
            {draft.contacts.map((contact, index) => (
              <div className={styles.contact} key={index}>
                <label>
                  {localizedText(locale, 'interviewContactName')}
                  <input
                    maxLength={120}
                    value={contact.name}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        contacts: draft.contacts.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, name: event.target.value } : item,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  {localizedText(locale, 'interviewContactRole')}
                  <input
                    maxLength={120}
                    value={contact.role ?? ''}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        contacts: draft.contacts.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, role: event.target.value || null }
                            : item,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  {localizedText(locale, 'interviewContactEmail')}
                  <input
                    type="email"
                    maxLength={254}
                    value={contact.email ?? ''}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        contacts: draft.contacts.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, email: event.target.value || null }
                            : item,
                        ),
                      })
                    }
                  />
                </label>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={localizedValue(locale, 'interviewRemoveContact', index + 1)}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      contacts: draft.contacts.filter((_, itemIndex) => itemIndex !== index),
                    })
                  }
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            {draft.contacts.length < 10 && (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() =>
                  setDraft({
                    ...draft,
                    contacts: [...draft.contacts, { name: '', role: null, email: null }],
                  })
                }
              >
                <Plus size={16} aria-hidden="true" /> {localizedText(locale, 'interviewAddContact')}
              </button>
            )}
          </fieldset>
          <fieldset>
            <legend>{localizedText(locale, 'interviewChecklist')}</legend>
            {draft.checklist.map((item) => (
              <div className={styles.checkItem} key={item.id}>
                <input
                  type="checkbox"
                  checked={item.completed}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      checklist: draft.checklist.map((entry) =>
                        entry.id === item.id
                          ? { ...entry, completed: event.target.checked }
                          : entry,
                      ),
                    })
                  }
                  aria-label={localizedValue(locale, 'interviewCompletedItem', item.label)}
                />
                <span>{item.label}</span>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={localizedValue(locale, 'interviewRemoveItem', item.label)}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      checklist: draft.checklist.filter((entry) => entry.id !== item.id),
                    })
                  }
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            <div className={styles.inlineAdd}>
              <label className="sr-only" htmlFor={`new-check-${leadId}`}>
                {localizedText(locale, 'interviewNewItem')}
              </label>
              <input
                id={`new-check-${leadId}`}
                maxLength={200}
                value={newChecklistItem}
                onChange={(event) => setNewChecklistItem(event.target.value)}
              />
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={!newChecklistItem.trim() || draft.checklist.length >= 30}
                onClick={() => {
                  setDraft({
                    ...draft,
                    checklist: [
                      ...draft.checklist,
                      { id: crypto.randomUUID(), label: newChecklistItem.trim(), completed: false },
                    ],
                  });
                  setNewChecklistItem('');
                }}
              >
                <Plus size={16} aria-hidden="true" /> {localizedText(locale, 'interviewAddItem')}
              </button>
            </div>
          </fieldset>
          <label>
            {localizedText(locale, 'interviewReminderOptional')}
            <input
              type="datetime-local"
              value={draft.reminderAtLocal}
              onChange={(event) => setDraft({ ...draft, reminderAtLocal: event.target.value })}
            />
          </label>
          <p className={styles.notice}>{localizedText(locale, 'interviewReminderNote')}</p>
          {parsedResumes.length > 0 && (
            <label>
              {localizedText(locale, 'interviewAttachResumes')}
              <select
                multiple
                value={draft.resumeUploadIds}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    resumeUploadIds: Array.from(
                      event.target.selectedOptions,
                      (option) => option.value,
                    ),
                  })
                }
              >
                {parsedResumes.map((resume) => (
                  <option key={resume.id} value={resume.id}>
                    {localizedText(
                      locale,
                      resume.contentType.includes('pdf')
                        ? 'interviewPdfResume'
                        : 'interviewDocxResume',
                    )}{' '}
                    · {displayDate(resume.createdAt, draft.timeZone || 'UTC', localeTag)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {localizedText(locale, 'interviewNotes')}
            <textarea
              maxLength={10000}
              rows={4}
              value={draft.notes}
              onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
            />
          </label>
          <fieldset>
            <legend>{localizedText(locale, 'interviewFeedbackTitle')}</legend>
            <p className={styles.notice}>{localizedText(locale, 'interviewFeedbackIntro')}</p>
            <label>
              {localizedText(locale, 'interviewFeedbackOutcome')}
              <select
                value={draft.feedbackOutcome}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    feedbackOutcome: event.target.value as Draft['feedbackOutcome'],
                  })
                }
              >
                {(Object.keys(feedbackOutcomeKeys) as Array<keyof typeof feedbackOutcomeKeys>).map(
                  (outcome) => (
                    <option key={outcome} value={outcome}>
                      {localizedText(locale, feedbackOutcomeKeys[outcome])}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              {localizedText(locale, 'interviewFeedbackReason')}
              <textarea
                maxLength={1000}
                rows={2}
                value={draft.feedbackOutcomeReason}
                onChange={(event) =>
                  setDraft({ ...draft, feedbackOutcomeReason: event.target.value })
                }
              />
            </label>
            <label>
              {localizedText(locale, 'interviewFeedbackStrengths')}
              <textarea
                maxLength={2000}
                rows={2}
                value={draft.feedbackStrengths}
                onChange={(event) => setDraft({ ...draft, feedbackStrengths: event.target.value })}
              />
            </label>
            <label>
              {localizedText(locale, 'interviewFeedbackImprovements')}
              <textarea
                maxLength={2000}
                rows={2}
                value={draft.feedbackImprovements}
                onChange={(event) =>
                  setDraft({ ...draft, feedbackImprovements: event.target.value })
                }
              />
            </label>
            <label>
              {localizedText(locale, 'interviewFeedbackFollowUpAction')}
              <input
                maxLength={500}
                value={draft.feedbackFollowUpAction}
                onChange={(event) =>
                  setDraft({ ...draft, feedbackFollowUpAction: event.target.value })
                }
              />
            </label>
            <label>
              {localizedText(locale, 'interviewFeedbackFollowUpDate')}
              <input
                type="date"
                value={draft.feedbackFollowUpDateLocal}
                onChange={(event) =>
                  setDraft({ ...draft, feedbackFollowUpDateLocal: event.target.value })
                }
              />
            </label>
          </fieldset>
          {roundChanged && (
            <NoticeState tone="status" className={styles.notice}>
              {localizedText(locale, 'interviewRoundChanged')}
            </NoticeState>
          )}
          {(formError || mutation.error) && (
            <ErrorState
              variant="inline"
              what={localizedText(locale, 'interviewSaveError')}
              detail={
                formError ??
                (mutation.error ? localizedErrorDetail(locale, mutation.error) : undefined) ??
                ''
              }
            />
          )}
          <div className={styles.formActions}>
            <button
              type="submit"
              className={styles.primaryButton}
              disabled={mutation.isPending || roundChanged}
            >
              <Save size={16} aria-hidden="true" />
              {localizedText(locale, mutation.isPending ? 'interviewSaving' : 'interviewSaveRound')}
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={mutation.isPending}
              onClick={() => {
                setEditing(null);
                setFormError(null);
              }}
            >
              {localizedText(locale, 'interviewCancel')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

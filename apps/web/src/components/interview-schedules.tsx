'use client';

/**
 * Interview scheduling (13.13) for one accepted invitation, shared by
 * the candidate invitations screen and the employer applicant review.
 * The employer proposes a future window of up to 8 hours; the
 * candidate alone confirms or declines, and either side may cancel a
 * proposed or confirmed time that has not started. Confirming creates
 * no calendar invitation and nothing is booked on the candidate's
 * behalf. The server re-validates every rule (flag, membership,
 * verification, pipeline stage, window, transitions) regardless of
 * what is offered here, and schedule details stay participant-only.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { apiParsed } from '@/lib/api';
import {
  parseRecruiterScheduleDecision,
  parseRecruiterScheduleProposed,
  parseRecruiterSchedules,
  type RecruiterSchedules,
} from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { LoadingState, NoticeState } from './ui-states';
import styles from './interview-schedules.module.css';

type Schedule = RecruiterSchedules['items'][number];
type LocaleKey = Parameters<typeof localizedText>[1];
type ScheduleFormat = Schedule['format'];

const statusKeys: Record<Schedule['status'], LocaleKey> = {
  proposed: 'scheduleStatusProposed',
  confirmed: 'scheduleStatusConfirmed',
  declined: 'scheduleStatusDeclined',
  cancelled: 'scheduleStatusCancelled',
};

const formatKeys: Record<ScheduleFormat, LocaleKey> = {
  video: 'scheduleFormatVideo',
  phone: 'scheduleFormatPhone',
  in_person: 'scheduleFormatInPerson',
};

const MAX_WINDOW_MS = 8 * 60 * 60 * 1000;

export default function InterviewSchedules({
  invitationId,
  mode,
  contextLabel,
  canPropose = false,
}: {
  invitationId: string;
  mode: 'candidate' | 'employer';
  contextLabel: string;
  canPropose?: boolean;
}) {
  const locale = useInterfaceLocale();
  const t = (key: LocaleKey) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [timeZone, setTimeZone] = useState(() => {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  });
  // Render-time snapshot for offering actions; the server re-checks the
  // start time on every decision, so a stale snapshot cannot move a
  // schedule that has already started.
  const [format, setFormat] = useState<ScheduleFormat>('video');
  const [details, setDetails] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [invalidWindow, setInvalidWindow] = useState(false);
  const [renderedAt] = useState(() => Date.now());

  const query = useQuery({
    queryKey: ownerKey(owner, 'recruiter-schedules', invitationId),
    enabled: open && !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/recruiter/invitations/${encodeURIComponent(invitationId)}/schedules`,
        parseRecruiterSchedules,
        { signal },
      ),
    retry: false,
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({
      queryKey: ownerKey(owner, 'recruiter-schedules', invitationId),
    });

  const propose = useMutation({
    mutationFn: () =>
      apiParsed(
        `/recruiter/invitations/${encodeURIComponent(invitationId)}/schedule`,
        parseRecruiterScheduleProposed,
        {
          method: 'POST',
          body: JSON.stringify({
            startsAt: new Date(startsAt).toISOString(),
            endsAt: new Date(endsAt).toISOString(),
            timeZone: timeZone.trim(),
            format,
            ...(details.trim() ? { details: details.trim() } : {}),
          }),
        },
      ),
    onSuccess: () => {
      setStartsAt('');
      setEndsAt('');
      setDetails('');
      setInvalidWindow(false);
      setNotice(t('scheduleProposed'));
      invalidate();
    },
  });

  const decide = useMutation({
    mutationFn: (input: { id: string; action: 'accept' | 'decline' | 'cancel' }) =>
      apiParsed(
        `/recruiter/schedules/${encodeURIComponent(input.id)}/decision`,
        parseRecruiterScheduleDecision,
        { method: 'POST', body: JSON.stringify({ action: input.action }) },
      ),
    onSuccess: () => {
      setNotice(null);
      invalidate();
    },
  });

  const formatWhen = (schedule: Schedule) => {
    const options: Intl.DateTimeFormatOptions = {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: schedule.timeZone,
    };
    try {
      const formatter = new Intl.DateTimeFormat(locale === 'en' ? 'en-IN' : locale, options);
      return `${formatter.format(new Date(schedule.startsAt))} – ${formatter.format(
        new Date(schedule.endsAt),
      )} (${schedule.timeZone})`;
    } catch {
      return `${schedule.startsAt} – ${schedule.endsAt} (${schedule.timeZone})`;
    }
  };

  const submitProposal = () => {
    const start = new Date(startsAt).getTime();
    const end = new Date(endsAt).getTime();
    const valid =
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start > renderedAt &&
      end > start &&
      end - start <= MAX_WINDOW_MS &&
      timeZone.trim().length > 0;
    setInvalidWindow(!valid);
    if (valid) propose.mutate();
  };

  return (
    <div>
      <div className={styles.actions}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={t(open ? 'scheduleClose' : 'scheduleOpen') + ': ' + contextLabel}
          onClick={() => setOpen(!open)}
        >
          <CalendarClock size={16} aria-hidden="true" />{' '}
          {t(open ? 'scheduleClose' : 'scheduleOpen')}
        </button>
      </div>
      {open && (
        <div aria-label={t('scheduleTitle')}>
          <p className={styles.muted}>
            {t(mode === 'candidate' ? 'scheduleCandidateNote' : 'scheduleEmployerNote')}
          </p>
          {notice && <NoticeState tone="status" message={notice} />}
          {query.isPending && <LoadingState variant="inline" message={t('scheduleTitle')} />}
          {query.error && <NoticeState tone="alert" message={t('scheduleLoadError')} />}
          {query.data && query.data.items.length === 0 && (
            <p className={styles.muted}>{t('scheduleEmpty')}</p>
          )}
          {query.data && query.data.items.length > 0 && (
            <ul className={styles.list}>
              {query.data.items.map((schedule) => {
                const upcoming = new Date(schedule.startsAt).getTime() > renderedAt;
                const openState =
                  upcoming && (schedule.status === 'proposed' || schedule.status === 'confirmed');
                return (
                  <li key={schedule.id} className={styles.item}>
                    <div className={styles.row}>
                      <strong>{formatWhen(schedule)}</strong>
                      <span className={styles.badge}>{t(statusKeys[schedule.status])}</span>
                    </div>
                    <p className={styles.muted}>{t(formatKeys[schedule.format])}</p>
                    {schedule.details && <p className={styles.details}>{schedule.details}</p>}
                    {openState && (
                      <div className={styles.actions}>
                        {mode === 'candidate' && schedule.status === 'proposed' && (
                          <>
                            <button
                              type="button"
                              aria-label={t('scheduleConfirm') + ': ' + formatWhen(schedule)}
                              disabled={decide.isPending}
                              onClick={() => decide.mutate({ id: schedule.id, action: 'accept' })}
                            >
                              {t('scheduleConfirm')}
                            </button>
                            <button
                              type="button"
                              aria-label={t('scheduleDecline') + ': ' + formatWhen(schedule)}
                              disabled={decide.isPending}
                              onClick={() => decide.mutate({ id: schedule.id, action: 'decline' })}
                            >
                              {t('scheduleDecline')}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          aria-label={t('scheduleCancel') + ': ' + formatWhen(schedule)}
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ id: schedule.id, action: 'cancel' })}
                        >
                          {t('scheduleCancel')}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {decide.isError && <NoticeState tone="alert" message={t('scheduleDecisionError')} />}
          {mode === 'employer' && canPropose && (
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                submitProposal();
              }}
            >
              <div className={styles.field}>
                <label htmlFor={`schedule-starts-${invitationId}`}>
                  {t('scheduleStartsLabel')}
                </label>
                <input
                  id={`schedule-starts-${invitationId}`}
                  type="datetime-local"
                  required
                  value={startsAt}
                  onChange={(event) => setStartsAt(event.target.value)}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor={`schedule-ends-${invitationId}`}>{t('scheduleEndsLabel')}</label>
                <input
                  id={`schedule-ends-${invitationId}`}
                  type="datetime-local"
                  required
                  value={endsAt}
                  onChange={(event) => setEndsAt(event.target.value)}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor={`schedule-zone-${invitationId}`}>
                  {t('scheduleTimeZoneLabel')}
                </label>
                <input
                  id={`schedule-zone-${invitationId}`}
                  type="text"
                  required
                  maxLength={128}
                  value={timeZone}
                  onChange={(event) => setTimeZone(event.target.value)}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor={`schedule-format-${invitationId}`}>
                  {t('scheduleFormatLabel')}
                </label>
                <select
                  id={`schedule-format-${invitationId}`}
                  value={format}
                  onChange={(event) => setFormat(event.target.value as ScheduleFormat)}
                >
                  <option value="video">{t('scheduleFormatVideo')}</option>
                  <option value="phone">{t('scheduleFormatPhone')}</option>
                  <option value="in_person">{t('scheduleFormatInPerson')}</option>
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor={`schedule-details-${invitationId}`}>
                  {t('scheduleDetailsLabel')}
                </label>
                <textarea
                  id={`schedule-details-${invitationId}`}
                  maxLength={500}
                  rows={3}
                  aria-describedby={`schedule-details-help-${invitationId}`}
                  value={details}
                  onChange={(event) => setDetails(event.target.value)}
                />
                <p id={`schedule-details-help-${invitationId}`} className={styles.muted}>
                  {t('scheduleDetailsHelp')}
                </p>
              </div>
              <div className={styles.actions}>
                <button type="submit" disabled={propose.isPending}>
                  {t('schedulePropose')}
                </button>
              </div>
              {(invalidWindow || propose.isError) && (
                <NoticeState tone="alert" message={t('scheduleProposeError')} />
              )}
            </form>
          )}
        </div>
      )}
    </div>
  );
}

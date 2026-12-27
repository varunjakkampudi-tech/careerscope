'use client';

/**
 * Application email check (12.14/12.15) on the applications screen: the
 * candidate pastes an application email they received and sees what kind
 * of email it looks like, any interview/offer/rejection/assessment event
 * detected in the wording, and the dates and times it mentions. The
 * pasted text is not stored, no mailbox is read, and a suggested status
 * changes nothing until the candidate approves it on the saved job.
 */
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MailSearch } from 'lucide-react';
import { apiParsed } from '@/lib/api';
import { parseEmailClassification } from '@/lib/api-schemas';
import {
  localizedErrorDetail,
  localizedText,
  localizedValue,
  useInterfaceLocale,
} from '@/lib/locale';
import styles from './insights-admin.module.css';
import ownStyles from './email-classifier.module.css';
import { ErrorState, NoticeState } from './ui-states';

const categoryKeys = {
  application_received: 'emailCategoryApplicationReceived',
  assessment: 'emailCategoryAssessment',
  interview_invitation: 'emailCategoryInterview',
  offer: 'emailCategoryOffer',
  rejection: 'emailCategoryRejection',
  recruiter_outreach: 'emailCategoryOutreach',
  job_alert: 'emailCategoryJobAlert',
  other: 'emailCategoryOther',
} as const;
const eventKeys = {
  interview: 'emailEventInterview',
  offer: 'emailEventOffer',
  rejection: 'emailEventRejection',
  assessment: 'emailEventAssessment',
  deadline: 'emailEventDeadline',
} as const;
const statusKeys = {
  applied: 'emailStatusApplied',
  interviewing: 'emailStatusInterviewing',
  offer: 'emailStatusOffer',
  rejected: 'emailStatusRejected',
} as const;
const confidenceKeys = {
  high: 'statusProposalConfidenceHigh',
  medium: 'statusProposalConfidenceMedium',
  low: 'statusProposalConfidenceLow',
} as const;

export default function EmailClassifier() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [text, setText] = useState('');
  const classify = useMutation({
    mutationFn: (value: string) =>
      apiParsed('/account/email-classification', parseEmailClassification, {
        method: 'POST',
        body: JSON.stringify({ text: value }),
      }),
  });
  const result = classify.data;
  return (
    <section
      className={`${styles.card} ${ownStyles.card}`}
      aria-labelledby="email-check-title"
      lang={locale}
    >
      <h2 id="email-check-title" className={ownStyles.heading}>
        <MailSearch size={18} aria-hidden="true" /> {t('emailCheckTitle')}
      </h2>
      <p className={styles.muted}>{t('emailCheckIntro')}</p>
      <div className={styles.field}>
        <label htmlFor="email-check-text">{t('emailCheckLabel')}</label>
        <textarea
          id="email-check-text"
          rows={5}
          maxLength={8000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primary}
          disabled={classify.isPending || text.trim().length < 10}
          onClick={() => classify.mutate(text.trim())}
        >
          {classify.isPending ? t('emailCheckChecking') : t('emailCheckButton')}
        </button>
      </div>
      {classify.isError && (
        <ErrorState
          variant="inline"
          what={t('emailCheckError')}
          detail={localizedErrorDetail(locale, classify.error) ?? t('emailCheckError')}
        />
      )}
      {result && (
        <div aria-live="polite">
          <p>
            <strong>
              {localizedValue(locale, 'emailCheckCategory', t(categoryKeys[result.category]))}
            </strong>{' '}
            <span className={styles.badge}>{t(confidenceKeys[result.confidence])}</span>
          </p>
          {result.detectedEvents.length > 0 && (
            <p>
              {localizedValue(
                locale,
                'emailCheckEvents',
                result.detectedEvents.map((event) => t(eventKeys[event.type])).join(', '),
              )}
            </p>
          )}
          {result.dates.length > 0 && (
            <p>{localizedValue(locale, 'emailCheckDates', result.dates.join(', '))}</p>
          )}
          {result.times.length > 0 && (
            <p>{localizedValue(locale, 'emailCheckTimes', result.times.join(', '))}</p>
          )}
          {result.actionRequired && <NoticeState tone="status" message={t('emailCheckAction')} />}
          {result.deadlineMentioned && (
            <NoticeState tone="status" message={t('emailCheckDeadline')} />
          )}
          {result.suggestedLeadStatus && (
            <p>
              {localizedValue(
                locale,
                'emailCheckSuggested',
                t(statusKeys[result.suggestedLeadStatus]),
              )}
            </p>
          )}
          {result.needsReview && <NoticeState tone="status" message={t('emailCheckNeedsReview')} />}
        </div>
      )}
    </section>
  );
}

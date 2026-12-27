import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  LoaderCircle,
  MessagesSquare,
  Mic,
  RefreshCw,
  Square,
  UserRound,
  Volume2,
} from 'lucide-react';
import { apiJson, apiParsed, ApiError } from '../lib/api';
import {
  parseAnswerDraft,
  parseBehavioralQuestions,
  parseJobInterviewQuestions,
  parseLeadPage,
  parseMockInterviewReview,
  parseMockInterviewSession,
  parsePreparationReport,
  parsePreparationReview,
  parseTechnicalExercises,
  parseSystemDesignExercises,
  parseSystemDesignReview,
  type PreparationReport,
} from '../lib/api-schemas';
import {
  localizedErrorDetail,
  localizedText,
  localizedValue,
  useInterfaceLocale,
} from '../lib/locale';
import {
  appendDictation,
  nextVoiceActivity,
  speechRecognitionConstructor,
  voiceCapabilities,
  voiceLanguage,
  type SpeechRecognitionLike,
  type VoiceActivity,
  type VoiceCapabilities,
} from '../lib/voice-practice';
import { panelState, practiceInputKey, submittedResultIsCurrent } from '../lib/dashboard-state';
import { ownerKey, useSession } from '../lib/session';
import { EmptyState, ErrorState, LoadingState, NoticeState } from './ui-states';

export default function PreparationPanel({ onProfile }: { onProfile: () => void }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const cache = useQueryClient();
  const session = useSession();
  // CS-61: present exactly when authenticated.
  const owner = session.data?.owner;
  const report = useQuery({
    queryKey: ownerKey(owner, 'preparation'),
    // CS-61: MANDATORY. Without this the query can run before the session
    // resolves, building `[name, undefined, ...]` - which merges every owner
    // back into one bucket and looks owner-scoped in the source.
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/preparation', parsePreparationReport, { signal }),
    retry: false,
    gcTime: 0,
  });
  const expired = report.error instanceof ApiError && report.error.status === 401;
  const retainLastReport =
    !!report.data && report.error instanceof ApiError && report.error.status >= 500;
  useEffect(() => {
    // The API client already dispatches SESSION_EXPIRED_EVENT on every 401, which
    // AuthenticatedShell is the single listener for (Independent Reviewer
    // finding 2, 2026-09-23) - this effect only needs to exist because a
    // query with retry:false surfaces the 401 as report.error rather than
    // rethrowing somewhere already observed.
    if (expired) cache.removeQueries({ queryKey: ['preparation'] });
  }, [cache, expired]);
  return (
    <section className="workspace-overview preparation" aria-labelledby="preparation-heading">
      <p className="eyebrow">{t('preparationEyebrow')}</p>
      <h1 id="preparation-heading" className="preparation-heading">
        {t('preparationHeading')}
      </h1>
      <div className="overview-actions">
        <button type="button" onClick={onProfile}>
          <UserRound size={17} />
          {t('preparationEditProfile')}
        </button>
        <button type="button" onClick={() => void report.refetch()} disabled={report.isFetching}>
          <RefreshCw size={17} className={report.isFetching ? 'spin' : undefined} />
          {t('dashboardRefresh')}
        </button>
      </div>
      {report.isPending ? (
        <LoadingState
          variant="inline"
          message={t('preparationPreparing')}
          icon={<LoaderCircle size={18} className="spin" />}
        />
      ) : report.isError && !retainLastReport ? (
        <ErrorState
          variant="inline"
          what={t('preparationPrepareError')}
          detail={localizedValue(
            locale,
            'preparationPrepareErrorDetail',
            localizedErrorDetail(locale, report.error) ?? t('preparationPrepareError'),
          )}
        />
      ) : (
        report.data && (
          <>
            {retainLastReport && (
              <ErrorState
                variant="inline"
                what={t('preparationPrepareError')}
                detail={t('preparationRetainDetail')}
              />
            )}
            <p className="muted">
              {report.data.status === 'profile-required'
                ? t('preparationRulesNoProfile')
                : localizedValue(locale, 'preparationRulesRevision', report.data.profileRevision)}
            </p>
            {report.data.status === 'profile-required' ? (
              // Not a filtered empty: this report has no filter at all, so
              // this is the "nothing yet" case and names the one action that
              // fills it (the Edit profile control above).
              <EmptyState
                variant="inline"
                announce
                reason="awaiting-input"
                message={t('preparationSaveProfileEmpty')}
              />
            ) : (
              <>
                <h2>{t('preparationReviewChecklist')}</h2>
                <ul className="preparation-list">
                  {report.data.checks.map((check) => (
                    <li key={check.id}>
                      <h3>{check.title}</h3>
                      <span className="muted">
                        {t(
                          check.state === 'not-assessed'
                            ? 'preparationNotAssessed'
                            : 'preparationNeedsReview',
                        )}
                      </span>
                      <p>{check.detail}</p>
                      <Evidence items={check.evidence} />
                    </li>
                  ))}
                </ul>
                <h2>{t('preparationClarifyProfile')}</h2>
                <Questions
                  items={report.data.questions.filter(
                    (question) => question.kind === 'clarification',
                  )}
                />
                <h2>{t('preparationInterviewPractice')}</h2>
                <Questions
                  items={report.data.questions.filter((question) => question.kind === 'practice')}
                />
              </>
            )}
            <aside aria-label={t('preparationAssessmentLimits')} className="preparation-limits">
              <h2>{t('preparationAssessmentLimits')}</h2>
              <ul>
                {report.data.limitations.map((limit) => (
                  <li key={limit}>{limit}</li>
                ))}
              </ul>
            </aside>
          </>
        )
      )}
      <JobSpecificPractice owner={owner} />
      <MockPractice owner={owner} />
      <TechnicalPractice owner={owner} />
      <BehavioralPractice owner={owner} />
      <SystemDesignPractice owner={owner} />
      <AnswerDrafts />
    </section>
  );
}

function Evidence({ items }: { items: PreparationReport['questions'][number]['evidence'] }) {
  const locale = useInterfaceLocale();
  if (!items.length) return null;
  return (
    <ul
      className="preparation-evidence"
      aria-label={localizedText(locale, 'preparationEvidenceLabel')}
    >
      {items.map((item, index) => (
        <li key={`${item.field}-${index}`}>
          <span>{item.field}</span>: <q>{item.value}</q>
        </li>
      ))}
    </ul>
  );
}

function Questions({ items }: { items: PreparationReport['questions'] }) {
  return (
    <ol className="preparation-list">
      {items.map((item) => (
        <li key={item.id}>
          <p>{item.question}</p>
          <Evidence items={item.evidence} />
        </li>
      ))}
    </ol>
  );
}

/** Job-specific practice (11.06): pick one of the candidate's own saved
 * jobs; questions come from that saved posting only and are labelled as
 * such. No employer facts beyond the saved snapshot are shown. */
function JobSpecificPractice({ owner }: { owner: string | undefined }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [leadId, setLeadId] = useState('');
  const leads = useQuery({
    queryKey: ownerKey(owner, 'job-prep-leads'),
    enabled: !!owner,
    queryFn: async ({ signal }) => {
      const pages = await Promise.all(
        ['saved', 'applied', 'interviewing', 'offer'].map((status) =>
          apiParsed(`/leads?status=${status}&limit=50`, parseLeadPage, { signal }),
        ),
      );
      const byId = new Map(pages.flatMap((page) => page.items).map((lead) => [lead.id, lead]));
      return [...byId.values()];
    },
    retry: false,
    gcTime: 0,
  });
  const questions = useQuery({
    queryKey: ownerKey(owner, 'job-prep-questions', leadId),
    enabled: !!owner && !!leadId,
    queryFn: ({ signal }) =>
      apiParsed(`/leads/${leadId}/interview-questions`, parseJobInterviewQuestions, { signal }),
    retry: false,
    gcTime: 0,
  });
  return (
    <section aria-labelledby="job-prep-heading">
      <h2 id="job-prep-heading">
        <Briefcase size={18} aria-hidden="true" /> {t('jobPrepTitle')}
      </h2>
      <p className="muted">{t('jobPrepIntro')}</p>
      {panelState([leads]) === 'error' && (
        <ErrorState
          variant="inline"
          what={t('preparationLeadsError')}
          detail={t('preparationLeadsError')}
          action={
            <button type="button" onClick={() => void leads.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {leads.data && leads.data.length === 0 ? (
        <p className="muted">{t('jobPrepEmpty')}</p>
      ) : (
        <div>
          <label htmlFor="job-prep-lead">{t('jobPrepLead')}</label>
          <select
            id="job-prep-lead"
            value={leadId}
            onChange={(event) => setLeadId(event.target.value)}
          >
            <option value="" />
            {(leads.data ?? []).map((lead) => (
              <option key={lead.id} value={lead.id}>
                {lead.data.title} — {lead.data.company}
              </option>
            ))}
          </select>
        </div>
      )}
      {questions.isError && (
        <ErrorState
          variant="inline"
          what={t('jobPrepError')}
          detail={t('jobPrepError')}
          action={
            <button type="button" onClick={() => void questions.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {questions.data && (
        <>
          <p className="muted">{questions.data.sourceLabel}</p>
          <ol className="preparation-list">
            {questions.data.questions.map((item) => (
              <li key={item.id}>
                <p>{item.question}</p>
                {item.basis.length > 0 && (
                  <ul className="preparation-evidence">
                    {item.basis.map((basis, index) => (
                      <li key={`${basis.field}-${index}`}>
                        <span>{basis.field}</span>: <q>{basis.value}</q>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          <ul>
            {questions.data.limitations.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Mock interview practice (11.10): ordered session from a saved job or the
 * general set; written answers get practice-coverage feedback and are not
 * stored. */
function MockPractice({ owner }: { owner: string | undefined }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [leadId, setLeadId] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const leads = useQuery({
    queryKey: ownerKey(owner, 'job-prep-leads'),
    enabled: !!owner,
    queryFn: async ({ signal }) => {
      const pages = await Promise.all(
        ['saved', 'applied', 'interviewing', 'offer'].map((status) =>
          apiParsed(`/leads?status=${status}&limit=50`, parseLeadPage, { signal }),
        ),
      );
      const byId = new Map(pages.flatMap((page) => page.items).map((lead) => [lead.id, lead]));
      return [...byId.values()];
    },
    retry: false,
    gcTime: 0,
  });
  const session = useQuery({
    queryKey: ownerKey(owner, 'mock-interview', leadId),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed(
        `/preparation/mock-interview${leadId ? `?leadId=${leadId}` : ''}`,
        parseMockInterviewSession,
        { signal },
      ),
    retry: false,
    gcTime: 0,
  });
  const review = useMutation({
    mutationFn: async (input: {
      key: string;
      leadId: string;
      answers: Array<{ questionId: string; answer: string }>;
    }) =>
      parseMockInterviewReview(
        await apiJson('/preparation/mock-interview/review', {
          method: 'POST',
          body: JSON.stringify({ leadId: input.leadId || undefined, answers: input.answers }),
        }),
      ),
  });
  const reviewInput = {
    leadId,
    answers: (session.data?.questions ?? []).map((item) => ({
      questionId: item.id,
      answer: answers[item.id] ?? '',
    })),
  };
  const reviewKey = practiceInputKey([
    reviewInput.leadId,
    ...reviewInput.answers.flatMap((item) => [item.questionId, item.answer]),
  ]);
  return (
    <section aria-labelledby="mock-interview-heading">
      <h2 id="mock-interview-heading">
        <MessagesSquare size={18} aria-hidden="true" /> {t('mockTitle')}
      </h2>
      <p className="muted">{t('mockIntro')}</p>
      <p className="muted">{t('voiceNote')}</p>
      {panelState([leads]) === 'error' && (
        <ErrorState
          variant="inline"
          what={t('preparationLeadsError')}
          detail={t('preparationLeadsError')}
          action={
            <button type="button" onClick={() => void leads.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      <div>
        <label htmlFor="mock-interview-source">{t('mockSource')}</label>
        <select
          id="mock-interview-source"
          value={leadId}
          onChange={(event) => {
            setLeadId(event.target.value);
            setAnswers({});
          }}
        >
          <option value="">{t('mockGeneric')}</option>
          {(leads.data ?? []).map((lead) => (
            <option key={lead.id} value={lead.id}>
              {lead.data.title} — {lead.data.company}
            </option>
          ))}
        </select>
      </div>
      {session.isError && (
        <ErrorState
          variant="inline"
          what={t('mockError')}
          detail={t('mockError')}
          action={
            <button type="button" onClick={() => void session.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {session.data && (
        <>
          <ol className="preparation-list">
            {session.data.questions.map((item) => (
              <li key={item.id}>
                <p>{item.question}</p>
                <ol>
                  {item.guidance.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <VoicePractice
                  question={item.question}
                  answer={answers[item.id] ?? ''}
                  onAnswerChange={(answer) =>
                    setAnswers((current) => ({ ...current, [item.id]: answer }))
                  }
                />
                <div>
                  <label htmlFor={`mock-answer-${item.id}`}>{t('mockAnswer')}</label>
                  <textarea
                    id={`mock-answer-${item.id}`}
                    value={answers[item.id] ?? ''}
                    maxLength={5000}
                    rows={5}
                    onChange={(event) =>
                      setAnswers((current) => ({ ...current, [item.id]: event.target.value }))
                    }
                  />
                </div>
              </li>
            ))}
          </ol>
          <button
            type="button"
            disabled={session.data.questions.length === 0 || review.isPending}
            onClick={() => review.mutate({ key: reviewKey, ...reviewInput })}
          >
            {t('mockReview')}
          </button>
          {review.isError && <NoticeState tone="alert" message={t('preparationReviewError')} />}
          {review.data && submittedResultIsCurrent(review.variables?.key, reviewKey) && (
            <>
              <p>
                {t('mockCoverage')}: {review.data.practiceCoverage.covered}/
                {review.data.practiceCoverage.total} ({review.data.practiceCoverage.percent}%)
                {' · '}
                {t('mockAnswered')}: {review.data.answeredQuestions}/{review.data.totalQuestions}
              </p>
              <ul>
                {review.data.perQuestion.map((item) => (
                  <li key={item.questionId}>
                    {item.covered.map((covered) => covered.label).join('; ')}
                    {item.missing.length > 0
                      ? ` — ${t('systemDesignMissing')}: ${item.missing
                          .map((missing) => missing.hint)
                          .join(' ')}`
                      : ''}
                  </li>
                ))}
              </ul>
              <ul>
                {review.data.limitations.map((limit) => (
                  <li key={limit}>{limit}</li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

// Browser voice support never changes during a session, so the snapshot
// is computed once and cached for useSyncExternalStore; the server
// snapshot is null (unknown until the browser is asked).
let cachedVoiceCapabilities: VoiceCapabilities | null = null;
function subscribeVoiceCapabilities(): () => void {
  return () => {};
}
function voiceCapabilitiesSnapshot(): VoiceCapabilities {
  cachedVoiceCapabilities ??= voiceCapabilities(window);
  return cachedVoiceCapabilities;
}
function voiceCapabilitiesServerSnapshot(): null {
  return null;
}

/**
 * Optional voice practice (11.11) for one mock question: read the
 * question aloud and/or dictate into the answer box, using only the
 * browser's own speech features. Audio and transcripts are never
 * uploaded or stored — dictated text lands in the local answer state
 * for editing, exactly like typing. Unsupported browsers get an honest
 * unavailable note and typing always works. Speaking/listening stop on
 * unmount and whenever the question changes.
 */
function VoicePractice({
  question,
  answer,
  onAnswerChange,
}: {
  question: string;
  answer: string;
  onAnswerChange: (answer: string) => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const capabilities = useSyncExternalStore(
    subscribeVoiceCapabilities,
    voiceCapabilitiesSnapshot,
    voiceCapabilitiesServerSnapshot,
  );
  const [activity, setActivity] = useState<VoiceActivity>('idle');
  const [failed, setFailed] = useState(false);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const answerRef = useRef(answer);
  const changeRef = useRef(onAnswerChange);
  useEffect(() => {
    answerRef.current = answer;
    changeRef.current = onAnswerChange;
  }, [answer, onAnswerChange]);

  const stopAll = useCallback(() => {
    // Detach handlers first so a deliberate stop never reads as a failure.
    if (recognition.current) {
      recognition.current.onresult = null;
      recognition.current.onerror = null;
      recognition.current.onend = null;
      recognition.current.abort();
      recognition.current = null;
    }
    if (utteranceRef.current) {
      utteranceRef.current.onend = null;
      utteranceRef.current.onerror = null;
      utteranceRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setActivity('idle');
  }, []);

  // Cleanup on unmount and on question change (new practice set).
  useEffect(() => stopAll, [question, stopAll]);

  const speak = () => {
    if (nextVoiceActivity(activity, 'speak') === 'idle') {
      stopAll();
      return;
    }
    stopAll();
    setFailed(false);
    const utterance = new SpeechSynthesisUtterance(question);
    utterance.lang = voiceLanguage(locale);
    utterance.onend = () => setActivity('idle');
    utterance.onerror = () => {
      setActivity('idle');
      setFailed(true);
    };
    utteranceRef.current = utterance;
    setActivity('speaking');
    window.speechSynthesis.speak(utterance);
  };

  const dictate = () => {
    if (nextVoiceActivity(activity, 'dictate') === 'idle') {
      stopAll();
      return;
    }
    const Recognition = speechRecognitionConstructor(window);
    if (!Recognition) return;
    stopAll();
    setFailed(false);
    const session = new Recognition();
    session.lang = voiceLanguage(locale);
    session.interimResults = false;
    session.continuous = true;
    session.onresult = (event) => changeRef.current(appendDictation(answerRef.current, event));
    session.onerror = () => {
      recognition.current = null;
      setActivity('idle');
      setFailed(true);
    };
    session.onend = () => {
      recognition.current = null;
      setActivity((current) => (current === 'listening' ? 'idle' : current));
    };
    recognition.current = session;
    setActivity('listening');
    try {
      session.start();
    } catch {
      recognition.current = null;
      setActivity('idle');
      setFailed(true);
    }
  };

  if (!capabilities) return null;
  if (!capabilities.canSpeak && !capabilities.canDictate)
    return <p className="muted">{t('voiceUnavailable')}</p>;
  return (
    <div>
      {capabilities.canSpeak && (
        <button type="button" onClick={speak} aria-pressed={activity === 'speaking'}>
          {activity === 'speaking' ? (
            <Square size={16} aria-hidden="true" />
          ) : (
            <Volume2 size={16} aria-hidden="true" />
          )}{' '}
          {activity === 'speaking' ? t('voiceStopSpeaking') : t('voiceListen')}
        </button>
      )}
      {capabilities.canDictate && (
        <button type="button" onClick={dictate} aria-pressed={activity === 'listening'}>
          {activity === 'listening' ? (
            <Square size={16} aria-hidden="true" />
          ) : (
            <Mic size={16} aria-hidden="true" />
          )}{' '}
          {activity === 'listening' ? t('voiceStopDictating') : t('voiceDictate')}
        </button>
      )}
      {activity !== 'idle' && (
        <NoticeState
          tone="status"
          className="muted"
          message={activity === 'speaking' ? t('voiceSpeaking') : t('voiceListening')}
        />
      )}
      {failed && activity === 'idle' && (
        <NoticeState tone="alert" className="muted" message={t('voiceError')} />
      )}
    </div>
  );
}

type PracticeItem = { id: string; heading: string; prompt: string; structure: string[] };

/** Shared technical/behavioral practice section (11.07/11.08): catalogue
 * picker, structure, answer box and rules-based coverage review. */
function PracticeSection({
  kind,
  titleKey,
  introKey,
  answerKey,
  items,
  loadFailed,
  onRetryLoad,
  reviewPath,
  idField,
}: {
  kind: 'technical' | 'behavioral';
  titleKey: 'technicalPrepTitle' | 'behavioralPrepTitle';
  introKey: 'technicalPrepIntro' | 'behavioralPrepIntro';
  answerKey: 'technicalPrepAnswer' | 'behavioralPrepAnswer';
  items: PracticeItem[];
  loadFailed: boolean;
  onRetryLoad: () => void;
  reviewPath: string;
  idField: 'exerciseId' | 'questionId';
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [itemId, setItemId] = useState('');
  const [answer, setAnswer] = useState('');
  const review = useMutation({
    mutationFn: async (input: { key: string; itemId: string; answer: string }) =>
      parsePreparationReview(
        await apiJson(reviewPath, {
          method: 'POST',
          body: JSON.stringify({ [idField]: input.itemId, answer: input.answer }),
        }),
      ),
  });
  const reviewKey = practiceInputKey([kind, itemId, answer]);
  const selected = items.find((item) => item.id === itemId);
  const headingId = `${kind}-prep-heading`;
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>{t(titleKey)}</h2>
      <p className="muted">{t(introKey)}</p>
      {loadFailed && (
        <ErrorState
          variant="inline"
          what={t('preparationCatalogueError')}
          detail={t('preparationCatalogueError')}
          action={
            <button type="button" onClick={onRetryLoad}>
              {t('retry')}
            </button>
          }
        />
      )}
      <div>
        <label htmlFor={`${kind}-prep-item`}>{t(titleKey)}</label>
        <select
          id={`${kind}-prep-item`}
          value={itemId}
          onChange={(event) => setItemId(event.target.value)}
        >
          <option value="" />
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.heading}
            </option>
          ))}
        </select>
      </div>
      {selected && (
        <>
          <p>{selected.prompt}</p>
          <ol>
            {selected.structure.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </>
      )}
      <div>
        <label htmlFor={`${kind}-prep-answer`}>{t(answerKey)}</label>
        <textarea
          id={`${kind}-prep-answer`}
          value={answer}
          maxLength={20000}
          rows={8}
          onChange={(event) => setAnswer(event.target.value)}
        />
      </div>
      <button
        type="button"
        disabled={!itemId || review.isPending}
        onClick={() => review.mutate({ key: reviewKey, itemId, answer })}
      >
        {t('systemDesignReview')}
      </button>
      {review.isError && <NoticeState tone="alert" message={t('preparationReviewError')} />}
      {review.data && submittedResultIsCurrent(review.variables?.key, reviewKey) && (
        <>
          <h3>{t('systemDesignCovered')}</h3>
          <ul>
            {review.data.covered.map((item) => (
              <li key={item.id}>{item.label}</li>
            ))}
          </ul>
          <h3>{t('systemDesignMissing')}</h3>
          <ul>
            {review.data.missing.map((item) => (
              <li key={item.id}>
                {item.label} — {item.hint}
              </li>
            ))}
          </ul>
          <ul>
            {review.data.limitations.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function TechnicalPractice({ owner }: { owner: string | undefined }) {
  const exercises = useQuery({
    queryKey: ownerKey(owner, 'technical-prep'),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed('/preparation/technical', parseTechnicalExercises, { signal }),
    retry: false,
    gcTime: 0,
  });
  return (
    <PracticeSection
      kind="technical"
      titleKey="technicalPrepTitle"
      introKey="technicalPrepIntro"
      answerKey="technicalPrepAnswer"
      loadFailed={panelState([exercises]) === 'error'}
      onRetryLoad={() => void exercises.refetch()}
      reviewPath="/preparation/technical/review"
      idField="exerciseId"
      items={(exercises.data?.exercises ?? []).map((item) => ({
        id: item.id,
        heading: `${item.topic}: ${item.title}`,
        prompt: item.prompt,
        structure: item.structure,
      }))}
    />
  );
}

function BehavioralPractice({ owner }: { owner: string | undefined }) {
  const questions = useQuery({
    queryKey: ownerKey(owner, 'behavioral-prep'),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed('/preparation/behavioral', parseBehavioralQuestions, { signal }),
    retry: false,
    gcTime: 0,
  });
  return (
    <PracticeSection
      kind="behavioral"
      titleKey="behavioralPrepTitle"
      introKey="behavioralPrepIntro"
      answerKey="behavioralPrepAnswer"
      loadFailed={panelState([questions]) === 'error'}
      onRetryLoad={() => void questions.refetch()}
      reviewPath="/preparation/behavioral/review"
      idField="questionId"
      items={(questions.data?.questions ?? []).map((item) => ({
        id: item.id,
        heading: item.theme,
        prompt: item.question,
        structure: item.structure,
      }))}
    />
  );
}

function SystemDesignPractice({ owner }: { owner: string | undefined }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [exerciseId, setExerciseId] = useState('');
  const [answer, setAnswer] = useState('');
  const exercises = useQuery({
    queryKey: ownerKey(owner, 'system-design'),
    enabled: !!owner,
    queryFn: ({ signal }) =>
      apiParsed('/preparation/system-design', parseSystemDesignExercises, { signal }),
    retry: false,
    gcTime: 0,
  });
  const review = useMutation({
    mutationFn: async (input: { key: string; exerciseId: string; answer: string }) =>
      parseSystemDesignReview(
        await apiJson('/preparation/system-design/review', {
          method: 'POST',
          body: JSON.stringify({ exerciseId: input.exerciseId, answer: input.answer }),
        }),
      ),
  });
  const reviewKey = practiceInputKey([exerciseId, answer]);
  const selected = exercises.data?.exercises.find((item) => item.id === exerciseId);
  return (
    <section aria-labelledby="system-design-heading">
      <h2 id="system-design-heading">{t('systemDesignTitle')}</h2>
      <p className="muted">{t('systemDesignIntro')}</p>
      {panelState([exercises]) === 'error' && (
        <ErrorState
          variant="inline"
          what={t('preparationCatalogueError')}
          detail={t('preparationCatalogueError')}
          action={
            <button type="button" onClick={() => void exercises.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      <div>
        <label htmlFor="system-design-exercise">{t('systemDesignTitle')}</label>
        <select
          id="system-design-exercise"
          value={exerciseId}
          onChange={(event) => setExerciseId(event.target.value)}
        >
          <option value="" />
          {(exercises.data?.exercises ?? []).map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </div>
      {selected && (
        <>
          <p>{selected.prompt}</p>
          <ul>
            {selected.constraints.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <ol>
            {selected.structure.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </>
      )}
      <div>
        <label htmlFor="system-design-answer">{t('systemDesignAnswer')}</label>
        <textarea
          id="system-design-answer"
          value={answer}
          maxLength={20000}
          rows={8}
          onChange={(event) => setAnswer(event.target.value)}
        />
      </div>
      <button
        type="button"
        disabled={!exerciseId || review.isPending}
        onClick={() => review.mutate({ key: reviewKey, exerciseId, answer })}
      >
        {t('systemDesignReview')}
      </button>
      {review.isError && <NoticeState tone="alert" message={t('preparationReviewError')} />}
      {review.data && submittedResultIsCurrent(review.variables?.key, reviewKey) && (
        <>
          <h3>{t('systemDesignCovered')}</h3>
          <ul>
            {review.data.covered.map((item) => (
              <li key={item.id}>{item.label}</li>
            ))}
          </ul>
          <h3>{t('systemDesignMissing')}</h3>
          <ul>
            {review.data.missing.map((item) => (
              <li key={item.id}>
                {item.label} — {item.hint}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const answerKinds = [
  'why-this-role',
  'relevant-experience',
  'notice-period',
  'salary-expectation',
  'strengths',
] as const;

const answerKindKeys = {
  'why-this-role': 'preparationAnswerKindWhyThisRole',
  'relevant-experience': 'preparationAnswerKindRelevantExperience',
  'notice-period': 'preparationAnswerKindNoticePeriod',
  'salary-expectation': 'preparationAnswerKindSalaryExpectation',
  strengths: 'preparationAnswerKindStrengths',
} as const;

function AnswerDrafts() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [kind, setKind] = useState<string>('why-this-role');
  const [jobTitle, setJobTitle] = useState('');
  const [company, setCompany] = useState('');
  const [draft, setDraft] = useState('');
  const create = useMutation({
    mutationFn: async (input: { key: string; kind: string; jobTitle: string; company: string }) =>
      parseAnswerDraft(
        await apiJson('/application-answers/draft', {
          method: 'POST',
          body: JSON.stringify({
            kind: input.kind,
            jobTitle: input.jobTitle.trim() || undefined,
            company: input.company.trim() || undefined,
          }),
        }),
      ),
    onSuccess: (data) => setDraft(data.draft),
  });
  const draftKey = practiceInputKey([kind, jobTitle.trim(), company.trim()]);
  return (
    <section aria-labelledby="answer-drafts-heading">
      <h2 id="answer-drafts-heading">{t('answerTitle')}</h2>
      <p className="muted">{t('answerIntro')}</p>
      <div>
        <label htmlFor="answer-kind">{t('answerKind')}</label>
        <select id="answer-kind" value={kind} onChange={(event) => setKind(event.target.value)}>
          {answerKinds.map((item) => (
            <option key={item} value={item}>
              {t(answerKindKeys[item])}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="answer-job-title">{t('answerJobTitle')}</label>
        <input
          id="answer-job-title"
          value={jobTitle}
          maxLength={160}
          onChange={(event) => setJobTitle(event.target.value)}
        />
      </div>
      <div>
        <label htmlFor="answer-company">{t('answerCompany')}</label>
        <input
          id="answer-company"
          value={company}
          maxLength={160}
          onChange={(event) => setCompany(event.target.value)}
        />
      </div>
      <button
        type="button"
        disabled={create.isPending}
        onClick={() => create.mutate({ key: draftKey, kind, jobTitle, company })}
      >
        {t('answerDraft')}
      </button>
      {create.isError && <NoticeState tone="alert" message={t('answerDraftError')} />}
      {create.data && submittedResultIsCurrent(create.variables?.key, draftKey) && (
        <>
          <div>
            <label htmlFor="answer-result">{t('answerResult')}</label>
            <textarea
              id="answer-result"
              value={draft}
              rows={6}
              onChange={(event) => setDraft(event.target.value)}
            />
          </div>
          {create.data.missingFacts.length > 0 && (
            <>
              <h3>{t('answerMissing')}</h3>
              <ul>
                {create.data.missingFacts.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          )}
          <ul>
            {create.data.limitations.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

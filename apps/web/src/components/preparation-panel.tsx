import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, LoaderCircle, RefreshCw, UserRound } from 'lucide-react';
import { apiJson, apiParsed, ApiError } from '../lib/api';
import {
  parseAnswerDraft,
  parseBehavioralQuestions,
  parseJobInterviewQuestions,
  parseLeadPage,
  parsePreparationReport,
  parsePreparationReview,
  parseTechnicalExercises,
  parseSystemDesignExercises,
  parseSystemDesignReview,
  type PreparationReport,
} from '../lib/api-schemas';
import { localizedText, useInterfaceLocale } from '../lib/locale';
import { ownerKey, useSession } from '../lib/session';
import { EmptyState, ErrorState, LoadingState } from './ui-states';

export default function PreparationPanel({ onProfile }: { onProfile: () => void }) {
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
      <p className="eyebrow">Career preparation</p>
      <h1 id="preparation-heading" className="preparation-heading">
        Resume &amp; Interview Prep
      </h1>
      <div className="overview-actions">
        <button type="button" onClick={onProfile}>
          <UserRound size={17} />
          Edit profile
        </button>
        <button type="button" onClick={() => void report.refetch()} disabled={report.isFetching}>
          <RefreshCw size={17} className={report.isFetching ? 'spin' : undefined} />
          Refresh
        </button>
      </div>
      {report.isPending ? (
        <LoadingState
          variant="inline"
          message="Preparing review..."
          icon={<LoaderCircle size={18} className="spin" />}
        />
      ) : report.isError && !retainLastReport ? (
        <ErrorState
          variant="inline"
          what="Could not prepare your review."
          detail={`${report.error.message} Use Refresh above to try again.`}
        />
      ) : (
        report.data && (
          <>
            {retainLastReport && (
              <ErrorState
                variant="inline"
                what="Could not prepare your review."
                detail="Showing the last available review. Use Refresh above to try again."
              />
            )}
            <p className="muted">
              {report.data.status === 'profile-required'
                ? 'Rules-based review | No saved profile yet'
                : `Rules-based review | Saved profile revision ${report.data.profileRevision}`}
            </p>
            {report.data.status === 'profile-required' ? (
              // Not a filtered empty: this report has no filter at all, so
              // this is the "nothing yet" case and names the one action that
              // fills it (the Edit profile control above).
              <EmptyState
                variant="inline"
                announce
                reason="awaiting-input"
                message="Save a profile to prepare your review and practice questions."
              />
            ) : (
              <>
                <h2>Review Checklist</h2>
                <ul className="preparation-list">
                  {report.data.checks.map((check) => (
                    <li key={check.id}>
                      <h3>{check.title}</h3>
                      <span className="muted">
                        {check.state === 'not-assessed' ? 'Not assessed' : 'Needs your review'}
                      </span>
                      <p>{check.detail}</p>
                      <Evidence items={check.evidence} />
                    </li>
                  ))}
                </ul>
                <h2>Clarify Your Profile</h2>
                <Questions
                  items={report.data.questions.filter(
                    (question) => question.kind === 'clarification',
                  )}
                />
                <h2>Interview Practice</h2>
                <Questions
                  items={report.data.questions.filter((question) => question.kind === 'practice')}
                />
              </>
            )}
            <aside aria-label="Assessment limits" className="preparation-limits">
              <h2>Assessment Limits</h2>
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
      <TechnicalPractice owner={owner} />
      <BehavioralPractice owner={owner} />
      <SystemDesignPractice owner={owner} />
      <AnswerDrafts />
    </section>
  );
}

function Evidence({ items }: { items: PreparationReport['questions'][number]['evidence'] }) {
  if (!items.length) return null;
  return (
    <ul className="preparation-evidence" aria-label="Saved profile evidence">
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
      {questions.isError && <p role="alert">{t('jobPrepError')}</p>}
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

type PracticeItem = { id: string; heading: string; prompt: string; structure: string[] };

/** Shared technical/behavioral practice section (11.07/11.08): catalogue
 * picker, structure, answer box and rules-based coverage review. */
function PracticeSection({
  kind,
  titleKey,
  introKey,
  answerKey,
  items,
  reviewPath,
  idField,
}: {
  kind: 'technical' | 'behavioral';
  titleKey: 'technicalPrepTitle' | 'behavioralPrepTitle';
  introKey: 'technicalPrepIntro' | 'behavioralPrepIntro';
  answerKey: 'technicalPrepAnswer' | 'behavioralPrepAnswer';
  items: PracticeItem[];
  reviewPath: string;
  idField: 'exerciseId' | 'questionId';
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [itemId, setItemId] = useState('');
  const [answer, setAnswer] = useState('');
  const review = useMutation({
    mutationFn: async () =>
      parsePreparationReview(
        await apiJson(reviewPath, {
          method: 'POST',
          body: JSON.stringify({ [idField]: itemId, answer }),
        }),
      ),
  });
  const selected = items.find((item) => item.id === itemId);
  const headingId = `${kind}-prep-heading`;
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>{t(titleKey)}</h2>
      <p className="muted">{t(introKey)}</p>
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
      <button type="button" disabled={!itemId || review.isPending} onClick={() => review.mutate()}>
        {t('systemDesignReview')}
      </button>
      {review.data && (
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
    mutationFn: async () =>
      parseSystemDesignReview(
        await apiJson('/preparation/system-design/review', {
          method: 'POST',
          body: JSON.stringify({ exerciseId, answer }),
        }),
      ),
  });
  const selected = exercises.data?.exercises.find((item) => item.id === exerciseId);
  return (
    <section aria-labelledby="system-design-heading">
      <h2 id="system-design-heading">{t('systemDesignTitle')}</h2>
      <p className="muted">{t('systemDesignIntro')}</p>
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
        onClick={() => review.mutate()}
      >
        {t('systemDesignReview')}
      </button>
      {review.data && (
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

function AnswerDrafts() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [kind, setKind] = useState<string>('why-this-role');
  const [jobTitle, setJobTitle] = useState('');
  const [company, setCompany] = useState('');
  const [draft, setDraft] = useState('');
  const create = useMutation({
    mutationFn: async () =>
      parseAnswerDraft(
        await apiJson('/application-answers/draft', {
          method: 'POST',
          body: JSON.stringify({
            kind,
            jobTitle: jobTitle.trim() || undefined,
            company: company.trim() || undefined,
          }),
        }),
      ),
    onSuccess: (data) => setDraft(data.draft),
  });
  return (
    <section aria-labelledby="answer-drafts-heading">
      <h2 id="answer-drafts-heading">{t('answerTitle')}</h2>
      <p className="muted">{t('answerIntro')}</p>
      <div>
        <label htmlFor="answer-kind">{t('answerKind')}</label>
        <select id="answer-kind" value={kind} onChange={(event) => setKind(event.target.value)}>
          {answerKinds.map((item) => (
            <option key={item} value={item}>
              {item}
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
      <button type="button" disabled={create.isPending} onClick={() => create.mutate()}>
        {t('answerDraft')}
      </button>
      {create.data && (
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

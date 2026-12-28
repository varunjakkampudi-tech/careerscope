/**
 * Mock interview practice (11.10), deterministic and candidate-controlled.
 * A session plan is an ordered set of practice questions built either from
 * the candidate's own saved posting (reusing the 11.06 rules) or from the
 * generic technical/behavioral catalogue. Answer review is a rules-based
 * coverage check (structure / example / result signals), labelled practice
 * coverage only — never an employer prediction.
 *
 * Explicitly NO model call: the AI gateway stays disabled and no provider
 * is activated by this module. An AI-generated mock interview remains
 * gated behind permitted-use evidence and the approved OpenRouter
 * $1/ZDR constraints; nothing here claims otherwise. Answers are reviewed
 * in memory and never stored.
 */

import {
  BEHAVIORAL_QUESTIONS,
  TECHNICAL_EXERCISES,
  answerMentionsTerm,
} from './interview-preparation.js';
import { jobInterviewQuestions, type SavedPostingForQuestions } from './job-interview-questions.js';

export interface MockInterviewQuestion {
  id: string;
  kind: string;
  question: string;
  /** Structure the candidate can follow with their own real experience. */
  guidance: string[];
  suggestedMinutes: number;
}

export interface MockInterviewSession {
  method: 'rules-v1';
  source: 'saved-posting' | 'generic-catalogue';
  leadId: string | null;
  title: string | null;
  company: string | null;
  questions: MockInterviewQuestion[];
  totalSuggestedMinutes: number;
  limitations: string[];
}

const starGuidance = [
  'Situation: set the scene in two or three sentences',
  'Task: name your own responsibility',
  'Action: describe the steps you personally took',
  'Result: state the outcome and one lesson',
];

const sessionLimitations = [
  'Practice questions only — not the employer’s actual interview questions.',
  'Answer review checks which sections your written answer mentions; it does not predict an employer decision.',
  'Your answers are reviewed for this session only and are not stored.',
  'Answer from your own real experience; do not invent examples.',
];

/**
 * Builds one ordered practice session. With a saved posting, role/company
 * questions come first, then matched-skill evidence, then honest gap
 * questions, then the closing questions (at most 6). Without one, a fixed
 * generic catalogue session is returned so practice never needs a posting.
 */
export function buildMockInterviewSession(
  posting: SavedPostingForQuestions | null,
): MockInterviewSession {
  if (!posting) {
    const behavioral = BEHAVIORAL_QUESTIONS.slice(0, 2);
    const technical = TECHNICAL_EXERCISES.slice(0, 2);
    const questions: MockInterviewQuestion[] = [
      {
        id: 'generic-introduction',
        kind: 'role',
        question:
          'Introduce yourself for the role you want: your current work, your strongest relevant skills, and one result you are proud of.',
        guidance: starGuidance,
        suggestedMinutes: 3,
      },
      ...behavioral.map((item) => ({
        id: `generic-behavioral-${item.id}`,
        kind: 'behavioral',
        question: item.question,
        guidance: [...item.structure],
        suggestedMinutes: 4,
      })),
      ...technical.map((item) => ({
        id: `generic-technical-${item.id}`,
        kind: 'technical',
        question: item.prompt,
        guidance: [...item.structure],
        suggestedMinutes: 5,
      })),
      {
        id: 'generic-closing',
        kind: 'role',
        question:
          'What questions will you ask the interviewer about the role’s responsibilities, team and success measures?',
        guidance: ['Responsibilities', 'Team', 'Success measures', 'Next steps'],
        suggestedMinutes: 2,
      },
    ];
    return {
      method: 'rules-v1',
      source: 'generic-catalogue',
      leadId: null,
      title: null,
      company: null,
      questions,
      totalSuggestedMinutes: questions.reduce((sum, item) => sum + item.suggestedMinutes, 0),
      limitations: [...sessionLimitations],
    };
  }
  const generated = jobInterviewQuestions(posting);
  // Reserve slots per category instead of taking a blind prefix: with four
  // matched skills the first six questions were role, company and the four
  // matched-skill questions, so every honest gap question (and the closing
  // question) was truncated away for exactly the candidate who most needs
  // gap practice. Matched and missing evidence each keep two slots; the
  // remaining slots fill in generated order (experience, closing, then any
  // further matched/missing questions), and the session keeps the
  // generated category order.
  const byKind = (kind: string) => generated.questions.filter((item) => item.kind === kind);
  const selected = new Set<string>();
  const take = (items: typeof generated.questions, limit: number) => {
    for (const item of items.slice(0, limit)) selected.add(item.id);
  };
  take(byKind('role').slice(0, 1), 1);
  take(byKind('company'), 1);
  take(byKind('matched-skill'), 2);
  take(byKind('missing-skill'), 2);
  const fillOrder = [...byKind('experience'), ...byKind('role').slice(1), ...generated.questions];
  for (const item of fillOrder) {
    if (selected.size >= 6) break;
    selected.add(item.id);
  }
  const questions = generated.questions
    .filter((item) => selected.has(item.id))
    .slice(0, 6)
    .map((item) => ({
      id: item.id,
      kind: item.kind,
      question: item.question,
      guidance: starGuidance,
      suggestedMinutes: item.kind === 'role' || item.kind === 'company' ? 3 : 4,
    }));
  return {
    method: 'rules-v1',
    source: 'saved-posting',
    leadId: generated.leadId,
    title: generated.title,
    company: generated.company,
    questions,
    totalSuggestedMinutes: questions.reduce((sum, item) => sum + item.suggestedMinutes, 0),
    limitations: [...sessionLimitations],
  };
}

export interface MockInterviewAnswer {
  questionId: string;
  answer: string;
}

const signals = [
  {
    id: 'structure',
    label: 'Clear structure (situation, your task, steps in order)',
    terms: ['situation', 'task', 'first', 'then', 'finally', 'step', 'because', 'so i'],
    hint: 'Open with the situation and your responsibility, then walk through your steps in order.',
  },
  {
    id: 'example',
    label: 'Concrete example from your own work',
    terms: [
      'example',
      'for instance',
      'when i',
      'project',
      'i built',
      'i led',
      'i fixed',
      'i implement',
      'i create',
      'i design',
      'i coordinate',
      'i debug',
      'i develop',
      'i deploy',
      'i migrate',
      'i automate',
      'i resolve',
      'i launch',
      'i ship',
    ],
    hint: 'Add one real example: what you personally did, not only what the team did.',
  },
  {
    id: 'result',
    label: 'Result or lesson stated',
    terms: ['result', 'outcome', 'improve', 'reduce', 'increase', 'learn', 'deliver', '%'],
    hint: 'Close with the outcome or what you learned, with evidence where you have it.',
  },
] as const;

export interface MockInterviewReview {
  method: 'rules-v1';
  source: MockInterviewSession['source'];
  leadId: string | null;
  answeredQuestions: number;
  totalQuestions: number;
  /** Bounded practice coverage: mentioned sections only, not a score. */
  practiceCoverage: { covered: number; total: number; percent: number };
  perQuestion: {
    questionId: string;
    wordCount: number;
    covered: { id: string; label: string }[];
    missing: { id: string; label: string; hint: string }[];
  }[];
  limitations: string[];
}

/**
 * Reviews submitted answers against a freshly built session plan, so the
 * caller cannot invent questions. Unknown or duplicate question ids throw.
 * Unanswered questions count as missing every section; nothing is stored.
 */
export function reviewMockInterview(
  session: MockInterviewSession,
  answers: readonly MockInterviewAnswer[],
): MockInterviewReview {
  const known = new Set(session.questions.map((item) => item.id));
  const byId = new Map<string, string>();
  for (const entry of answers) {
    if (!known.has(entry.questionId)) throw new Error(`Unknown question: ${entry.questionId}`);
    if (byId.has(entry.questionId)) throw new Error(`Duplicate answer: ${entry.questionId}`);
    byId.set(entry.questionId, entry.answer);
  }
  let coveredTotal = 0;
  const perQuestion = session.questions.map((question) => {
    const answer = byId.get(question.id) ?? '';
    const covered: MockInterviewReview['perQuestion'][number]['covered'] = [];
    const missing: MockInterviewReview['perQuestion'][number]['missing'] = [];
    for (const signal of signals) {
      if (answer.trim() && signal.terms.some((term) => answerMentionsTerm(answer, term))) {
        covered.push({ id: signal.id, label: signal.label });
      } else {
        missing.push({ id: signal.id, label: signal.label, hint: signal.hint });
      }
    }
    coveredTotal += covered.length;
    return {
      questionId: question.id,
      wordCount: answer.trim() ? answer.trim().split(/\s+/).length : 0,
      covered,
      missing,
    };
  });
  const total = session.questions.length * signals.length;
  return {
    method: 'rules-v1',
    source: session.source,
    leadId: session.leadId,
    answeredQuestions: session.questions.filter((item) => (byId.get(item.id) ?? '').trim()).length,
    totalQuestions: session.questions.length,
    practiceCoverage: {
      covered: coveredTotal,
      total,
      percent: total === 0 ? 0 : Math.round((coveredTotal / total) * 100),
    },
    perQuestion,
    limitations: [...sessionLimitations],
  };
}

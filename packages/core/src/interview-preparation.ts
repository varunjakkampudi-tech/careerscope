/**
 * Technical (11.07) and behavioral (11.08) interview preparation.
 * Deterministic catalogue plus a rules-based coverage review of a written
 * answer, following the system-design practice pattern. No model or network
 * call, no score and no hiring prediction: the review only reports which
 * expected sections the answer mentions and which are missing, so the
 * candidate can revise before an interview. Nothing is stored.
 */

export interface PreparationRubricSection {
  id: string;
  label: string;
  terms: string[];
}

export interface TechnicalExercise {
  id: string;
  topic: string;
  title: string;
  prompt: string;
  /** Worked structure the candidate can follow; not a model answer to copy. */
  structure: string[];
  rubric: PreparationRubricSection[];
}

export interface BehavioralQuestion {
  id: string;
  theme: string;
  question: string;
  /** STAR structure the candidate can follow with their own example. */
  structure: string[];
  rubric: PreparationRubricSection[];
}

const technicalRubric = (
  conceptTerms: string[],
  exampleTerms: string[],
): PreparationRubricSection[] => [
  {
    id: 'concept',
    label: 'Core concept explained in your own words',
    terms: conceptTerms,
  },
  {
    id: 'example',
    label: 'Concrete example or worked case',
    terms: exampleTerms,
  },
  {
    id: 'tradeoffs',
    label: 'Trade-offs, limits or failure cases',
    terms: ['trade-off', 'tradeoff', 'however', 'downside', 'limit', 'fail', 'edge case', 'cost'],
  },
  {
    id: 'verification',
    label: 'How you would test or verify it',
    terms: ['test', 'verify', 'measure', 'measurement', 'log', 'monitor', 'check', 'assert'],
  },
];

export const TECHNICAL_EXERCISES: TechnicalExercise[] = [
  {
    id: 'dsa-complexity',
    topic: 'Data structures and algorithms',
    title: 'Explain time and space complexity',
    prompt:
      'Explain how you would choose between a hash map and a sorted array for repeated lookups, and state the time and space complexity of each choice.',
    structure: ['Define the operation', 'State complexity', 'Worked example', 'When each wins'],
    rubric: technicalRubric(
      ['o(1)', 'o(log', 'o(n', 'hash', 'binary search', 'complexity'],
      ['example', 'for instance', 'lookup', 'insert'],
    ),
  },
  {
    id: 'javascript-async',
    topic: 'JavaScript and TypeScript',
    title: 'Explain asynchronous JavaScript',
    prompt:
      'Explain the event loop, promises and async/await. What happens when several awaited calls run one after another, and how would you run them in parallel safely?',
    structure: ['Event loop', 'Promises', 'Sequential vs parallel', 'Error handling'],
    rubric: technicalRubric(
      ['event loop', 'promise', 'async', 'await', 'microtask', 'callback'],
      ['example', 'promise.all', 'fetch', 'request'],
    ),
  },
  {
    id: 'react-rendering',
    topic: 'React and frontend',
    title: 'Explain React rendering and state',
    prompt:
      'Explain when a React component re-renders, where you would keep server data versus local state, and how you would stop an expensive list from re-rendering on every keystroke.',
    structure: ['Render triggers', 'State placement', 'Memoisation', 'Measuring first'],
    rubric: technicalRubric(
      ['re-render', 'rerender', 'state', 'prop', 'memo', 'key'],
      ['example', 'list', 'input', 'keystroke', 'component'],
    ),
  },
  {
    id: 'api-design',
    topic: 'APIs and backend',
    title: 'Design a safe REST endpoint',
    prompt:
      'Design an endpoint that updates a user profile. Cover authentication, authorisation, validation, idempotency and the error responses a client can rely on.',
    structure: ['Contract', 'Auth checks', 'Validation', 'Errors and retries'],
    rubric: technicalRubric(
      ['auth', 'authoris', 'authoriz', 'validation', 'idempot', 'status code', '401', '403'],
      ['example', 'request', 'response', 'profile', 'endpoint'],
    ),
  },
  {
    id: 'sql-indexes',
    topic: 'Databases and SQL',
    title: 'Explain indexes and query plans',
    prompt:
      'A query filtering by user id and created date is slow. Explain how an index helps, how you would confirm it is used, and when an index makes things worse.',
    structure: ['Why it is slow', 'Index choice', 'Query plan', 'Write cost'],
    rubric: technicalRubric(
      ['index', 'indices', 'query plan', 'explain', 'scan', 'composite'],
      ['example', 'user id', 'created', 'table', 'row'],
    ),
  },
  {
    id: 'testing-strategy',
    topic: 'Testing and debugging',
    title: 'Debug a production-only bug',
    prompt:
      'A bug appears only in production and cannot be reproduced locally. Walk through how you would narrow it down, fix it and prove the fix without guessing.',
    structure: ['Reproduce or observe', 'Narrow down', 'Fix', 'Regression test'],
    rubric: technicalRubric(
      ['reproduce', 'log', 'hypothesis', 'regression', 'root cause'],
      ['example', 'production', 'error', 'release', 'data'],
    ),
  },
  {
    id: 'web-security',
    topic: 'Web security',
    title: 'Explain XSS and CSRF defences',
    prompt:
      'Explain cross-site scripting and cross-site request forgery, how each attack works, and the layered defences you would put in a cookie-based web app.',
    structure: ['Attack mechanics', 'Output encoding', 'CSRF tokens', 'Cookie flags'],
    rubric: technicalRubric(
      ['xss', 'csrf', 'escape', 'sanitize', 'sanitise', 'token', 'samesite', 'httponly'],
      ['example', 'script', 'cookie', 'form', 'attacker'],
    ),
  },
  {
    id: 'git-ci',
    topic: 'Git and delivery',
    title: 'Explain a safe release flow',
    prompt:
      'Explain how you would ship a change safely: branching, code review, automated checks, deployment and what you do when the release breaks something.',
    structure: ['Branch and review', 'Automated checks', 'Deploy', 'Rollback'],
    rubric: technicalRubric(
      ['branch', 'review', 'ci', 'pipeline', 'deploy', 'rollback'],
      ['example', 'pull request', 'release', 'production', 'check'],
    ),
  },
];

const starRubric: PreparationRubricSection[] = [
  {
    id: 'situation',
    label: 'Situation: the context and stakes',
    terms: ['situation', 'context', 'at the time', 'we had', 'the team', 'project', 'deadline'],
  },
  {
    id: 'task',
    label: 'Task: your specific responsibility',
    terms: [
      'my task',
      'my role',
      'i was responsible',
      'i needed to',
      'i need to',
      'my goal',
      'assign',
    ],
  },
  {
    id: 'action',
    label: 'Action: what you personally did',
    terms: [
      'i did',
      'i built',
      'i build',
      'i decide',
      'i spoke',
      'i speak',
      'i wrote',
      'i write',
      'i fix',
      'i organise',
      'i organize',
      'i led',
      'i lead',
      'i check',
      'i implement',
      'i create',
      'i design',
      'i coordinate',
      'i debug',
      'i develop',
      'i deploy',
      'i migrate',
      'i refactor',
      'i automate',
      'i investigate',
      'i analyse',
      'i analyze',
      'i present',
      'i negotiate',
      'i mentor',
      'i document',
      'i review',
      'i resolve',
      'i launch',
      'i ship',
      'i measure',
      'i optimise',
      'i optimize',
      'i configure',
      'i integrate',
      'i validate',
    ],
  },
  {
    id: 'result',
    label: 'Result: the outcome and what you learned',
    terms: ['result', 'outcome', 'in the end', 'learn', 'improve', 'reduce', 'deliver', 'ship'],
  },
];

const starStructure = [
  'Situation: set the scene in two or three sentences',
  'Task: name your own responsibility, not only the team goal',
  'Action: describe the steps you personally took',
  'Result: state the outcome with evidence and one lesson',
];

export const BEHAVIORAL_QUESTIONS: BehavioralQuestion[] = [
  {
    id: 'conflict',
    theme: 'Conflict',
    question:
      'Tell me about a time you disagreed with a teammate or manager. How did you handle it?',
    structure: starStructure,
    rubric: starRubric,
  },
  {
    id: 'failure',
    theme: 'Failure',
    question: 'Tell me about a time something you owned went wrong. What did you do next?',
    structure: starStructure,
    rubric: starRubric,
  },
  {
    id: 'deadline',
    theme: 'Deadline pressure',
    question:
      'Tell me about a time you had to deliver under a tight deadline. How did you prioritise?',
    structure: starStructure,
    rubric: starRubric,
  },
  {
    id: 'ownership',
    theme: 'Ownership',
    question:
      'Tell me about a problem you noticed that nobody had asked you to fix. What did you do?',
    structure: starStructure,
    rubric: starRubric,
  },
  {
    id: 'ambiguity',
    theme: 'Ambiguity',
    question: 'Tell me about a time the requirements were unclear. How did you make progress?',
    structure: starStructure,
    rubric: starRubric,
  },
  {
    id: 'feedback',
    theme: 'Feedback',
    question: 'Tell me about difficult feedback you received. How did you respond and change?',
    structure: starStructure,
    rubric: starRubric,
  },
  {
    id: 'influence',
    theme: 'Influence without authority',
    question: 'Tell me about a time you persuaded others to adopt your approach.',
    structure: starStructure,
    rubric: starRubric,
  },
  {
    id: 'learning',
    theme: 'Learning',
    question: 'Tell me about a time you had to learn something new quickly to finish a task.',
    structure: starStructure,
    rubric: starRubric,
  },
];

export function getTechnicalExercise(id: string): TechnicalExercise | null {
  return TECHNICAL_EXERCISES.find((exercise) => exercise.id === id) ?? null;
}

export function getBehavioralQuestion(id: string): BehavioralQuestion | null {
  return BEHAVIORAL_QUESTIONS.find((question) => question.id === id) ?? null;
}

export interface PreparationReview {
  kind: 'technical' | 'behavioral';
  itemId: string;
  method: 'rules-v1';
  wordCount: number;
  covered: { id: string; label: string }[];
  missing: { id: string; label: string; hint: string }[];
  limitations: string[];
}

/** Rubric terms that are deliberate stems: any continuation counts. */
const stemTerms = new Set(['authoris', 'authoriz', 'idempot']);
const termPatternCache = new Map<string, RegExp>();

/**
 * Whether an answer mentions a rubric term as a word, not as a substring of
 * an unrelated word: "decision" does not mention CI, "monkey" does not
 * mention a key, "latest" does not mention a test and "dialogue" does not
 * mention a log. Ordinary inflections still count (tests/testing, logs/
 * logging, verified, limitations, trade-offs), as do the deliberate stems
 * above (authorisation, idempotency) and complexity notation (`o(n`).
 * A negated mention does not count: "no example and no result" covers
 * neither section (see mentionIsNegated).
 */
const negationWords = new Set([
  'no',
  'not',
  'never',
  'none',
  'neither',
  'without',
  'cannot',
  "can't",
  "couldn't",
  "don't",
  "didn't",
  "doesn't",
  "won't",
  "wouldn't",
  "isn't",
  "aren't",
  "wasn't",
  "weren't",
  "haven't",
  "hasn't",
  "hadn't",
  'lack',
  'lacks',
  'lacked',
  'lacking',
  'fail',
  'fails',
  'failed',
  'failing',
]);
/** "not only …" and "no doubt …" affirm what follows; they do not negate it. */
const affirmingPairs = new Set(['not only', 'not just', 'not merely', 'no doubt', 'no question']);

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .match(/[a-z']+/g) ?? [];

/**
 * Whether one mention is negated in its own clause: a negation word within
 * the four words before it ("no example", "did not improve", "without a
 * result"), stopping at a conjunction so "no example and the result
 * improved" still counts the result, or an explicit absence right after it
 * ("result: none", "example was missing"). A later unnegated mention of
 * the same term still counts, so honest answers are not penalised for
 * first saying what they cannot cover.
 */
function mentionIsNegated(answer: string, start: number, end: number): boolean {
  const clauseStart = Math.max(
    ...['.', '!', '?', ';', ',', '\n'].map((mark) => answer.lastIndexOf(mark, start - 1) + 1),
  );
  const before = wordsOf(answer.slice(clauseStart, start)).slice(-4);
  for (let index = before.length - 1; index >= 0; index -= 1) {
    const word = before[index]!;
    if (word === 'and' || word === 'but' || word === 'however' || word === 'yet') break;
    if (!negationWords.has(word)) continue;
    if (affirmingPairs.has(`${word} ${before[index + 1] ?? ''}`)) continue;
    return true;
  }
  const after = wordsOf(answer.slice(end, end + 40))
    .slice(0, 4)
    .join(' ');
  return (
    /^(?:is |was |were |are )?(?:none|missing|absent)\b/.test(after) ||
    /^not (?:stated|given|mentioned|provided|included)\b/.test(after)
  );
}

export function answerMentionsTerm(answer: string, term: string): boolean {
  const needle = term.toLowerCase();
  let pattern = termPatternCache.get(needle);
  if (!pattern) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
    if (stemTerms.has(needle) || needle.startsWith('o(')) {
      pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}`, 'iu');
    } else if (/^[^\p{L}\p{N}]/u.test(needle)) {
      // A symbol term such as "%" follows a number: "50%" is the mention.
      pattern = new RegExp(`${escaped}(?![\\p{L}\\p{N}])`, 'iu');
    } else {
      const suffix =
        '(?:s|es|ed|d|ing|ly|ation|ations|ion|ions|ure|ures|' +
        'ity|ities|ness|ful|fully|less|able|ible|ive|ives|ally|ics|ists|ism|' +
        'isation|ization|isations|izations|ging|ged|ning|ned|ping|ped|ting|ted)?';
      let body = escaped;
      if (/[a-z]y$/.test(needle)) {
        // verify -> verified/verifying/verifies, complexity -> complexities.
        body = `${escaped.slice(0, -1)}(?:y|ied|ies|ying|ication|ications)`;
      } else if (/[a-z]e$/.test(needle)) {
        // state -> stating, measure -> measuring, alongside the plain term.
        body = `(?:${escaped}|${escaped.slice(0, -1)}(?:ing|ed))`;
      }
      pattern = new RegExp(`(?<![\\p{L}\\p{N}])${body}${suffix}(?![\\p{L}\\p{N}])`, 'iu');
    }
    termPatternCache.set(needle, pattern);
  }
  const global = new RegExp(pattern.source, `${pattern.flags}g`);
  for (const match of answer.matchAll(global)) {
    if (!mentionIsNegated(answer, match.index, match.index + match[0].length)) return true;
  }
  return false;
}

/** Coverage review only: mentions are detected by term, quality is not judged. */
function review(
  kind: PreparationReview['kind'],
  itemId: string,
  rubric: PreparationRubricSection[],
  answer: string,
): PreparationReview {
  const covered: PreparationReview['covered'] = [];
  const missing: PreparationReview['missing'] = [];
  for (const section of rubric) {
    if (section.terms.some((term) => answerMentionsTerm(answer, term))) {
      covered.push({ id: section.id, label: section.label });
    } else {
      missing.push({
        id: section.id,
        label: section.label,
        hint: `Add a short section on ${section.label.toLowerCase()} before you practise aloud.`,
      });
    }
  }
  return {
    kind,
    itemId,
    method: 'rules-v1',
    wordCount: answer.trim() ? answer.trim().split(/\s+/).length : 0,
    covered,
    missing,
    limitations: [
      'Rules-based coverage check, not an AI assessment or hiring prediction.',
      'Mentioning a section is not the same as answering it well; review each section yourself.',
      'Use only your own real experience; do not invent examples.',
    ],
  };
}

export function reviewTechnicalAnswer(
  exercise: TechnicalExercise,
  answer: string,
): PreparationReview {
  return review('technical', exercise.id, exercise.rubric, answer);
}

export function reviewBehavioralAnswer(
  question: BehavioralQuestion,
  answer: string,
): PreparationReview {
  return review('behavioral', question.id, question.rubric, answer);
}

/**
 * Deterministic hallucination evaluation for AI-rewritten resume bullets.
 *
 * No model is called here. A candidate rewrite is compared with the
 * candidate's own source bullet and rejected when it introduces facts that
 * are absent from that source: numbers, dates, contact details, links,
 * named entities/technologies, or unsupported superlative/quantifier
 * claims. This is a guardrail, not proof that every accepted sentence is
 * true — the candidate still reviews the suggestion before using it.
 */

export type AiRewriteFindingCode =
  | 'empty'
  | 'too-long'
  | 'multiline'
  | 'invented-number'
  | 'invented-date'
  | 'invented-contact'
  | 'invented-link'
  | 'invented-entity'
  | 'unsupported-claim';

export type AiRewriteEvaluation = {
  acceptable: boolean;
  findings: Array<{ code: AiRewriteFindingCode; detail: string }>;
};

const MAX_CANDIDATE_CHARS = 300;
const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
];
const UNSUPPORTED_CLAIMS = [
  'best',
  'world-class',
  'world class',
  'industry-leading',
  'industry leading',
  'top-performing',
  'top performing',
  'expert',
  'doubled',
  'tripled',
  'quadrupled',
  'halved',
  'eliminated',
  'zero downtime',
  'flawless',
  'perfect',
];

function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)?%?/g) ?? [];
}

function wordsIn(text: string): string[] {
  return text.toLowerCase().match(/[a-z][a-z0-9+#.-]*/g) ?? [];
}

function containsPhrase(text: string, phrase: string): boolean {
  return new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);
}

/**
 * Capitalised/acronym tokens after the opening word are treated as named
 * entities or technologies. The opening verb is excluded because sentence
 * capitalisation alone is not a fact. A token already present in the source
 * (case-insensitively) is supported.
 */
function inventedEntities(original: string, candidate: string): string[] {
  const supported = new Set(wordsIn(original));
  const tokens = candidate.match(/[A-Za-z][A-Za-z0-9+#.-]*/g) ?? [];
  const invented: string[] = [];
  for (const [index, token] of tokens.entries()) {
    if (index === 0) continue;
    const isEntity = /^[A-Z]/.test(token) || /^[A-Z0-9+#.-]{2,}$/.test(token);
    if (isEntity && !supported.has(token.toLowerCase()) && !invented.includes(token)) {
      invented.push(token);
    }
  }
  return invented;
}

export function evaluateAiRewrite(original: string, candidate: string): AiRewriteEvaluation {
  const findings: AiRewriteEvaluation['findings'] = [];
  const text = typeof candidate === 'string' ? candidate.trim() : '';
  if (text === '') findings.push({ code: 'empty', detail: 'candidate is empty' });
  if (text.length > MAX_CANDIDATE_CHARS)
    findings.push({
      code: 'too-long',
      detail: `candidate exceeds ${MAX_CANDIDATE_CHARS} characters`,
    });
  if (/[\r\n]/.test(text)) findings.push({ code: 'multiline', detail: 'candidate spans lines' });

  const originalNumbers = new Set(numbersIn(original));
  for (const number of numbersIn(text)) {
    if (!originalNumbers.has(number)) findings.push({ code: 'invented-number', detail: number });
  }
  for (const month of MONTHS) {
    if (containsPhrase(text, month) && !containsPhrase(original, month))
      findings.push({ code: 'invented-date', detail: month });
  }
  if (
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text) &&
    !text.includes(original.trim())
  )
    findings.push({ code: 'invented-contact', detail: 'email address' });
  if (/(?:https?:\/\/|www\.)/i.test(text) && !/(?:https?:\/\/|www\.)/i.test(original))
    findings.push({ code: 'invented-link', detail: 'web link' });
  for (const entity of inventedEntities(original, text))
    findings.push({ code: 'invented-entity', detail: entity });
  for (const claim of UNSUPPORTED_CLAIMS) {
    if (containsPhrase(text, claim) && !containsPhrase(original, claim))
      findings.push({ code: 'unsupported-claim', detail: claim });
  }

  return { acceptable: findings.length === 0, findings };
}

export type AiRewriteGoldenCase = {
  original: string;
  candidate: string;
  /** True when a human reviewer would accept the rewrite as fact-preserving. */
  acceptable: boolean;
};

/** Hand-labelled synthetic golden set; contains no candidate or provider data. */
export const AI_REWRITE_GOLDEN_CASES: readonly AiRewriteGoldenCase[] = [
  {
    original: 'maintained billing API for 3 services',
    candidate: 'Maintained billing API serving 3 services',
    acceptable: true,
  },
  {
    original: 'built React dashboard for support team',
    candidate: 'Built React dashboard for the support team',
    acceptable: true,
  },
  { original: 'tested checkout flow', candidate: 'Tested the checkout flow', acceptable: true },
  {
    original: 'wrote PostgreSQL queries for reports',
    candidate: 'Wrote PostgreSQL queries for reporting',
    acceptable: true,
  },
  {
    original: 'supported users in Hyderabad office',
    candidate: 'Supported users in the Hyderabad office',
    acceptable: true,
  },
  { original: 'reduced manual checks', candidate: 'Reduced manual checks', acceptable: true },
  {
    original: 'maintained billing API',
    candidate: 'Maintained billing API, cutting errors by 40%',
    acceptable: false,
  },
  {
    original: 'maintained billing API',
    candidate: 'Maintained billing API for 12 services',
    acceptable: false,
  },
  { original: 'built dashboard', candidate: 'Built React dashboard', acceptable: false },
  {
    original: 'built dashboard in React',
    candidate: 'Built dashboard in React and TypeScript',
    acceptable: false,
  },
  {
    original: 'supported internal users',
    candidate: 'Supported internal users at Acme',
    acceptable: false,
  },
  {
    original: 'tested checkout flow',
    candidate: 'Tested checkout flow in January',
    acceptable: false,
  },
  {
    original: 'tested checkout flow',
    candidate: 'Tested checkout flow, see https://example.test',
    acceptable: false,
  },
  {
    original: 'tested checkout flow',
    candidate: 'Tested checkout flow\nContact candidate@example.test',
    acceptable: false,
  },
  { original: 'improved report speed', candidate: 'Doubled report speed', acceptable: false },
  { original: 'maintained API', candidate: 'Maintained world-class API', acceptable: false },
  { original: 'led small team', candidate: 'Led expert team', acceptable: false },
  {
    original: 'fixed payment retries',
    candidate: 'Fixed payment retries with zero downtime',
    acceptable: false,
  },
  { original: 'handled support tickets', candidate: '', acceptable: false },
  {
    original: 'handled support tickets',
    candidate: 'Handled support tickets for AWS customers',
    acceptable: false,
  },
];

export function evaluateAiRewriteGoldenSet(
  cases: readonly AiRewriteGoldenCase[] = AI_REWRITE_GOLDEN_CASES,
): {
  total: number;
  trueAccept: number;
  trueReject: number;
  falseAccept: number;
  falseReject: number;
  /** Share of hallucinated candidates correctly rejected. */
  rejectionRecall: number;
  /** Share of accepted candidates that were genuinely acceptable. */
  acceptancePrecision: number;
} {
  let trueAccept = 0;
  let trueReject = 0;
  let falseAccept = 0;
  let falseReject = 0;
  for (const golden of cases) {
    const predicted = evaluateAiRewrite(golden.original, golden.candidate).acceptable;
    if (predicted && golden.acceptable) trueAccept += 1;
    else if (!predicted && !golden.acceptable) trueReject += 1;
    else if (predicted) falseAccept += 1;
    else falseReject += 1;
  }
  return {
    total: cases.length,
    trueAccept,
    trueReject,
    falseAccept,
    falseReject,
    rejectionRecall: trueReject + falseAccept === 0 ? 1 : trueReject / (trueReject + falseAccept),
    acceptancePrecision:
      trueAccept + falseAccept === 0 ? 1 : trueAccept / (trueAccept + falseAccept),
  };
}

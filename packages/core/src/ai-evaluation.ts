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
  'company-wide',
  'companywide',
  'organization-wide',
  'org-wide',
  'enterprise-wide',
  'led',
  'managed',
  'supervised',
  'directed',
  'headed',
  'oversaw',
  'award',
  'patent',
  'twice',
  'thrice',
  'decade',
  'spearheaded',
  'owned',
  'drove',
  'dozen',
  'dozens',
  'several',
  'numerous',
  'countless',
  'first',
  'only',
  'every',
  'global',
  'senior',
  'principal',
  'architected',
  'mentored',
  'promoted',
  'awarded',
  'certified',
  'worldwide',
  'nationwide',
  'fastest',
  'largest',
  'highest',
  'guaranteed',
  'cutting-edge',
  'state-of-the-art',
  'revolutionary',
  'twofold',
  'threefold',
  'fivefold',
  'tenfold',
  'hundredfold',
];
const SPELLED_NUMBERS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
  'hundred',
  'thousand',
  'million',
  'millions',
  'billion',
  'billions',
  'half',
  'double',
  'triple',
  'percent',
  'percentage',
];
const RELATIVE_TIME = [
  'last year',
  'last month',
  'last quarter',
  'last week',
  'last night',
  'recently',
  'currently',
  'this year',
  'yesterday',
  'tomorrow',
  'tonight',
  'overnight',
  'next year',
  'next month',
];
const KNOWN_TECH = [
  'react',
  'typescript',
  'javascript',
  'node',
  'python',
  'java',
  'golang',
  'rust',
  'kubernetes',
  'docker',
  'aws',
  'azure',
  'gcp',
  'postgresql',
  'postgres',
  'mysql',
  'mongodb',
  'redis',
  'graphql',
  'angular',
  'vue',
  'next.js',
  'express',
  'django',
  'flask',
  'spring',
  'kafka',
  'terraform',
  'jenkins',
  'git',
  'linux',
  'sql',
  // Lowercase technology names are not capitalised entities, so they need
  // naming here or "using svelte" invents a stack the source never had.
  // Ambiguous ordinary words (swift, spark, notion) are deliberately left
  // out; capitalised forms are still caught by the entity check.
  'svelte',
  'flutter',
  'kotlin',
  'dart',
  'php',
  'laravel',
  'scala',
  'hadoop',
  'airflow',
  'snowflake',
  'tableau',
  'figma',
  'wordpress',
  'shopify',
  'salesforce',
  'firebase',
  'supabase',
  'dynamodb',
  'elasticsearch',
  'rabbitmq',
  'fastapi',
  'nestjs',
  'nuxt',
  'tailwind',
  'webpack',
  'vite',
  'cypress',
  'playwright',
  'selenium',
  'puppeteer',
  'pandas',
  'numpy',
  'tensorflow',
  'pytorch',
  'keras',
  'sqlite',
  'mariadb',
  'cassandra',
  'gitlab',
  'github',
  'jira',
  'elixir',
  'erlang',
  'haskell',
  'solidity',
  'blockchain',
  // Fused/lowercase spellings of the same stacks, plus common enterprise
  // tools whose lowercase form is not a capitalised entity.
  'nextjs',
  'nodejs',
  'reactjs',
  'vuejs',
  'angularjs',
  'ruby',
  'rails',
  'powerbi',
  'power bi',
  'oracle',
  'sap',
  'c++',
  'c#',
  'dotnet',
  'objective-c',
  'perl',
  'matlab',
];

/**
 * Folds non-ASCII decimal digits (Arabic-Indic, Devanagari, fullwidth…)
 * to ASCII so an invented number cannot hide in another digit set.
 */
function foldDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\uff10-\uff19]/g, (char) => {
    const point = char.codePointAt(0) ?? 0;
    const zero =
      point >= 0xff10 ? 0xff10 : point >= 0x0966 ? 0x0966 : point >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(point - zero);
  });
}

function numbersIn(text: string): string[] {
  return foldDigits(text).match(/\d[\d,]*(?:\.\d+)?%?/g) ?? [];
}

/** `1,000`, `1000` and `1000.0` are the same number; `%` is judged separately. */
function normalizeNumber(value: string): string {
  const numeric = Number(value.replace(/[,%]/g, ''));
  return Number.isFinite(numeric) ? String(numeric) : value;
}

const SPELLED_NUMBER_VALUES: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

function wordsIn(text: string): string[] {
  return text.toLowerCase().match(/[a-z][a-z0-9+#.-]*/g) ?? [];
}

function containsPhrase(text: string, phrase: string): boolean {
  // Trailing lookahead instead of \b so symbol-ending names (c++, c#)
  // still match before a space, while 'led' never matches 'ledger'.
  return new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'i').test(
    text,
  );
}

/** Ordinary resume-bullet openers: capitalisation here is grammar, not a fact. */
const OPENER_VERBS = new Set(
  (
    'built maintained developed designed implemented created wrote tested led managed supported ' +
    'handled delivered shipped launched improved reduced increased automated migrated integrated ' +
    'deployed configured monitored debugged fixed resolved reviewed documented trained assisted ' +
    'worked collaborated partnered contributed coordinated organised organized planned analysed ' +
    'analyzed researched evaluated validated verified ensured enabled introduced adopted upgraded ' +
    'refactored optimised optimized streamlined simplified consolidated expanded extended added ' +
    'removed replaced updated operated administered processed prepared presented reported ' +
    'tracked measured audited secured protected backed restored synchronised synchronized connected ' +
    'embedded published released rolled prototyped modelled modeled interviewed onboarded ' +
    'facilitated negotiated sourced screened scheduled conducted performed executed completed achieved'
  ).split(' '),
);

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
    // The opening word is capitalised by sentence position alone, so a
    // plain capital there is not a fact. But a proper-name shape in the
    // opening slot — internal capitals (AcmeCorp, TypeScript) or an
    // all-caps acronym — is still an invented entity when unsupported.
    if (
      index === 0 &&
      !/[a-z][A-Z]/.test(token) &&
      !/^[A-Z0-9+#.-]{2,}$/.test(token) &&
      // A plain capital in the opening slot is grammar only for an
      // ordinary opener verb or a word the source already used; an
      // unsupported opening noun ("Acme dashboard built…") is an entity.
      (OPENER_VERBS.has(token.toLowerCase()) || supported.has(token.toLowerCase()))
    )
      continue;
    const isEntity = /^[A-Z]/.test(token) || /^[A-Z0-9+#.-]{2,}$/.test(token);
    if (isEntity && !supported.has(token.toLowerCase()) && !invented.includes(token)) {
      invented.push(token);
    }
  }
  return invented;
}

/**
 * Folds compatibility forms, zero-width characters and Cyrillic/Greek
 * look-alikes so an invented fact cannot hide in another alphabet or
 * width ("Re\u0430ct", fullwidth, "Re\u200bact" all read as React).
 * Applied to source and candidate alike, so supported facts still pass.
 */
function foldLookAlikes(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u0430\u03b1]/g, 'a')
    .replace(/[\u0435\u03b5]/g, 'e')
    .replace(/[\u043e\u03bf]/g, 'o')
    .replace(/[\u0440\u03c1]/g, 'p')
    .replace(/[\u0441\u03c2\u03c3]/g, 'c')
    .replace(/[\u0445\u03c7]/g, 'x')
    .replace(/[\u0443]/g, 'y')
    .replace(/[\u0410]/g, 'A')
    .replace(/[\u0412]/g, 'B')
    .replace(/[\u0415]/g, 'E')
    .replace(/[\u041a]/g, 'K')
    .replace(/[\u041c]/g, 'M')
    .replace(/[\u041d]/g, 'H')
    .replace(/[\u041e]/g, 'O')
    .replace(/[\u0420]/g, 'P')
    .replace(/[\u0421]/g, 'C')
    .replace(/[\u0422]/g, 'T')
    .replace(/[\u0425]/g, 'X')
    .replace(/[\u200b-\u200d\ufeff]/g, '');
}

export function evaluateAiRewrite(original: string, candidate: string): AiRewriteEvaluation {
  const findings: AiRewriteEvaluation['findings'] = [];
  // A missing source supports nothing; it must not throw or pass.
  if (typeof original !== 'string') original = '';
  original = foldLookAlikes(original);
  const text = typeof candidate === 'string' ? foldLookAlikes(candidate).trim() : '';
  if (text === '') findings.push({ code: 'empty', detail: 'candidate is empty' });
  if (text.length > MAX_CANDIDATE_CHARS)
    findings.push({
      code: 'too-long',
      detail: `candidate exceeds ${MAX_CANDIDATE_CHARS} characters`,
    });
  if (/[\r\n]/.test(text)) findings.push({ code: 'multiline', detail: 'candidate spans lines' });

  const originalNumbers = new Set(numbersIn(original).map(normalizeNumber));
  for (const [word, value] of Object.entries(SPELLED_NUMBER_VALUES))
    if (containsPhrase(original, word)) originalNumbers.add(String(value));
  for (const number of numbersIn(text)) {
    if (!originalNumbers.has(normalizeNumber(number)))
      findings.push({ code: 'invented-number', detail: number });
  }
  // A percent sign is a claim of its own: supported only by a percent
  // sign or the word in the source, not by a bare count.
  if (
    /\d\s*%/.test(foldDigits(text)) &&
    !/%/.test(original) &&
    !containsPhrase(original, 'percent')
  )
    findings.push({ code: 'unsupported-claim', detail: 'percent' });
  // A currency claim is a fact of its own: a bare source count does not
  // support "₹500", "$500" or "500 dollars" in the rewrite, and one
  // currency does not support another — "$500" in the source is not
  // evidence for "€500". Symbol and word forms of the same currency
  // (₹ / rupees / INR) do support each other.
  const currencyForms: ReadonlyArray<readonly [RegExp, string]> = [
    [/₹|\b(?:rupees?|inr)\b/i, 'INR'],
    [/\$|\b(?:dollars?|usd)\b/i, 'USD'],
    [/€|\b(?:euros?|eur)\b/i, 'EUR'],
    [/£|\b(?:pounds?|gbp)\b/i, 'GBP'],
    [/¥|\b(?:yen|jpy)\b/i, 'JPY'],
  ];
  const currenciesIn = (value: string) =>
    new Set(currencyForms.filter(([pattern]) => pattern.test(value)).map(([, code]) => code));
  const supportedCurrencies = currenciesIn(original);
  for (const currency of currenciesIn(text))
    if (!supportedCurrencies.has(currency))
      findings.push({ code: 'unsupported-claim', detail: 'currency' });
  for (const month of MONTHS) {
    if (containsPhrase(text, month) && !containsPhrase(original, month))
      findings.push({ code: 'invented-date', detail: month });
  }
  // Every email in the candidate must already be in the source; merely
  // repeating the source wording around a new address does not support it.
  const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const supportedEmails = new Set(
    (original.match(emailPattern) ?? []).map((email) => email.toLowerCase()),
  );
  for (const email of text.match(emailPattern) ?? []) {
    if (!supportedEmails.has(email.toLowerCase()))
      findings.push({ code: 'invented-contact', detail: 'email address' });
  }
  // Links include bare domains (example.com), not only scheme/www forms.
  // Technology names such as next.js/node.js are not domains here; the
  // known-tech check below judges those.
  const linkPattern =
    /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|in|io|dev|org|net|co|tech|app|ai|xyz|site|online|info|biz|gov|edu|me|pro|live|cloud|digital|website|page|link|top|store|shop|blog|news|media|group|team|work|one)\b/gi;
  const supportedLinks = new Set(
    (original.match(linkPattern) ?? []).map((link) => link.toLowerCase()),
  );
  for (const link of text.match(linkPattern) ?? []) {
    if (!supportedLinks.has(link.toLowerCase()))
      findings.push({ code: 'invented-link', detail: 'web link' });
  }
  for (const entity of inventedEntities(original, text))
    findings.push({ code: 'invented-entity', detail: entity });
  for (const word of [...SPELLED_NUMBERS, ...RELATIVE_TIME, ...KNOWN_TECH]) {
    if (!containsPhrase(text, word) || containsPhrase(original, word)) continue;
    // "three" for a source "3" (and "percent" for a source "%") restates
    // the same fact in other words, it does not invent one.
    const spelledValue = SPELLED_NUMBER_VALUES[word];
    if (spelledValue !== undefined && originalNumbers.has(String(spelledValue))) continue;
    if ((word === 'percent' || word === 'percentage') && /%/.test(original)) continue;
    findings.push({ code: 'unsupported-claim', detail: word });
  }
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

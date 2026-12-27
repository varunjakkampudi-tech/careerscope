/**
 * Deterministic hallucination evaluation for AI-rewritten resume bullets.
 *
 * No model is called here. A candidate rewrite is compared with the
 * candidate's own source bullet and rejected when it introduces facts that
 * are absent from that source: numbers (bound to the noun or unit they
 * count, so swapping two supported counts between nouns is still an
 * invention), dates, contact details, links,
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
// Full and abbreviated forms of one month restate the same date, so
// `Jan` in the source supports `January` in the rewrite (and the
// reverse); a different month is still an invented date.
const MONTH_FORMS: ReadonlyArray<readonly string[]> = [
  ['january', 'jan'],
  ['february', 'feb'],
  ['march', 'mar'],
  ['april', 'apr'],
  ['may'],
  ['june', 'jun'],
  ['july', 'jul'],
  ['august', 'aug'],
  ['september', 'sep', 'sept'],
  ['october', 'oct'],
  ['november', 'nov'],
  ['december', 'dec'],
];
const MONTHS = MONTH_FORMS.flat();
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
  'order of magnitude',
  'orders of magnitude',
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
  'hundreds',
  'thousand',
  'thousands',
  'lakh',
  'lakhs',
  'million',
  'millions',
  'crore',
  'crores',
  'billion',
  'billions',
  'trillion',
  'trillions',
  'half',
  'quarter',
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
  return foldDigits(text).match(/\d(?:[\d,]*\d)?(?:\.\d+)?%?/g) ?? [];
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

/**
 * Quantity-claim analysis. Comparing bare numeric values alone lets a
 * source `10` pass a candidate `10x`, `10k`, `ten times` or `a thousand`:
 * the suffix/words multiply the count while the digits stay supported.
 * So every quantity phrase is judged by its expanded value and claim
 * kind against the same kind in the source — a multiplier needs a
 * multiplier, an abbreviated/spelled magnitude needs that exact quantity
 * (in any equivalent form: `10,000`, `10k` and `ten thousand` support
 * each other), an ordinal needs an ordinal, and a bound (`more than 10`,
 * `10+`, `nearly 10`) needs the same bound. Plural magnitudes
 * (`thousands of users`) stay vague claims judged by the spelled-number
 * list: neither a bare count nor the singular supports them.
 */
const MAGNITUDE_SCALES: Record<string, number> = {
  hundred: 100,
  thousand: 1_000,
  lakh: 100_000,
  lac: 100_000,
  million: 1_000_000,
  crore: 10_000_000,
  billion: 1_000_000_000,
  trillion: 1_000_000_000_000,
};
/** Attached abbreviations only: `10k`, `10M`, `$10m`, `5bn`, `10cr`. */
const ABBREVIATED_SCALES: Record<string, number> = {
  k: 1_000,
  m: 1_000_000,
  mn: 1_000_000,
  b: 1_000_000_000,
  bn: 1_000_000_000,
  cr: 10_000_000,
};
/**
 * Abbreviations that also scale when spaced (`10 k users`): none of these
 * is an ordinary unit standing alone. Spaced `m`/`b` are left unscaled —
 * `10 m` is as likely metres — and the noun-binding check below still
 * rejects `10 m users` against a source count of users.
 */
const SPACED_ABBREVIATED_SCALES: Record<string, number> = {
  k: 1_000,
  mn: 1_000_000,
  bn: 1_000_000_000,
  cr: 10_000_000,
};
const MULTIPLIER_WORDS: Record<string, number> = {
  twice: 2,
  thrice: 3,
  doubled: 2,
  doubling: 2,
  tripled: 3,
  tripling: 3,
  quadrupled: 4,
  quadrupling: 4,
  halved: 0.5,
  halving: 0.5,
};
const ORDINAL_WORDS: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
  thirteenth: 13,
  fourteenth: 14,
  fifteenth: 15,
  sixteenth: 16,
  seventeenth: 17,
  eighteenth: 18,
  nineteenth: 19,
  twentieth: 20,
  thirtieth: 30,
  fortieth: 40,
  fiftieth: 50,
  sixtieth: 60,
  seventieth: 70,
  eightieth: 80,
  ninetieth: 90,
  hundredth: 100,
  thousandth: 1_000,
};
const BOUND_PREFIXES: ReadonlyArray<readonly [readonly string[], string]> = [
  [['more', 'than'], 'more-than'],
  [['fewer', 'than'], 'less-than'],
  [['less', 'than'], 'less-than'],
  [['at', 'least'], 'at-least'],
  [['minimum', 'of'], 'at-least'],
  [['up', 'to'], 'up-to'],
  [['maximum', 'of'], 'up-to'],
  [['nearly'], 'approx'],
  [['almost'], 'approx'],
  [['approximately'], 'approx'],
  [['approx'], 'approx'],
  [['about'], 'approx'],
  [['around'], 'approx'],
  [['over'], 'more-than'],
  [['above'], 'more-than'],
  [['exceeding'], 'more-than'],
  [['under'], 'less-than'],
  [['below'], 'less-than'],
  [['upwards', 'of'], 'more-than'],
  [['in', 'excess', 'of'], 'more-than'],
  [['north', 'of'], 'more-than'],
  [['at', 'minimum'], 'at-least'],
  [['at', 'most'], 'up-to'],
  [['roughly'], 'approx'],
  [['circa'], 'approx'],
  [['close', 'to'], 'approx'],
];

type QuantityToken = { text: string; start: number; end: number; numeric: boolean };
type QuantityPhrase = {
  kind: 'quantity' | 'multiplier' | 'ordinal' | 'bound';
  /** Expanded value; bounds encode `group:value`. */
  value: string;
  start: number;
  end: number;
  detail: string;
};
/** A plain or bounded quantity occurrence, for noun binding. */
type QuantityOccurrence = {
  value: string;
  /** Bound group (`more-than`, `at-least`, …) when the occurrence is bounded. */
  bound?: string;
  start: number;
  end: number;
  /** Token index where the occurrence begins (bound prefix included). */
  startToken: number;
  /** Index of the first token after the quantity. */
  nextToken: number;
};
/** A quantity paired with the noun/unit it counts. */
type QuantityNounPair = {
  value: string;
  /** Canonical noun/unit words, modifiers first, head noun last. */
  words: string[];
  /**
   * The counted noun/unit alone. Modifiers never support a pair:
   * `5 backend services` does not support `5 backend engineers`.
   */
  head: string;
  detail: string;
  /** Bound group when the occurrence is bounded (`nearly 100 users`). */
  bound?: string;
  /** Index of the first token after the pair, for elliptical inheritance. */
  endToken: number;
};
/**
 * A multiplier/ordinal/percent/currency claim bound to its subject(s): `API speed 2x`
 * and `dashboard speed 2x` are different claims even at the same value,
 * and one source occurrence supports only one candidate claim.
 * Coordinated subjects (`API and dashboard speed 2x`) expand to one
 * slot per subject. An empty subject is a generic claim (`ranked 1st`).
 */
type ClaimOccurrence = {
  kind: 'multiplier' | 'ordinal' | 'percent' | 'usd' | 'inr' | 'eur' | 'gbp' | 'jpy';
  value: string;
  detail: string;
  subjects: string[][];
};
type QuantityAnalysis = {
  claims: ClaimOccurrence[];
  /** Every exact quantity present, in expanded form. */
  quantities: Set<string>;
  multipliers: Set<string>;
  ordinals: Set<string>;
  bounds: Set<string>;
  /** Phrases that must be supported by the same claim kind in the source. */
  phrases: QuantityPhrase[];
  /** Quantity value -> head nouns/units that quantity counts here. */
  bindings: Map<string, Set<string>>;
  /** Every judged pair, against the source bindings. */
  pairs: QuantityNounPair[];
  /**
   * Values of actual plain/bounded quantity occurrences. A component of
   * a scaled phrase (`10` inside `10k`) is absent, so it cannot borrow
   * the unbound-value escape in the evaluation below.
   */
  occurrenceValues: Set<string>;
  /**
   * For a value the text leaves unbound, the head nouns standing in the
   * same clause segment near it — the only nouns that value may still
   * count in a rewrite (`users reached 10000` -> `10000 users`).
   */
  unboundHeads: Map<string, Set<string>>;
  /** Ordered range claims `from->to:head` (`100 to 200 users`). */
  ranges: Set<string>;
  /** `value:head:subject` tuples where a subject is stated. */
  subjectTuples: Set<string>;
  /** Value -> preceding modifier nouns (`migration of 5 services`). */
  modifierBindings: Map<string, Set<string>>;
  /**
   * Heads counted by an exact occurrence of each value, and heads
   * counted only under a bound (`nearly 100 users`): dropping the
   * bound is a stronger claim, so an exact candidate pair needs an
   * exact source occurrence of the same value and head.
   */
  exactBindings: Map<string, Set<string>>;
  boundBindings: Map<string, Set<string>>;
};
type ParsedQuantity = {
  value: number;
  /** Index of the first token after the quantity. */
  next: number;
  start: number;
  end: number;
  /** True when the form itself multiplies a bare count (10k, ten thousand…). */
  scaled: boolean;
  numeric: boolean;
};

function quantityTokens(folded: string): QuantityToken[] {
  const tokens: QuantityToken[] = [];
  for (const match of folded.matchAll(/[a-z]+|\d(?:[\d,]*\d)?(?:\.\d+)?|×/g))
    tokens.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
      numeric: /\d/.test(match[0][0]!),
    });
  return tokens;
}

function parseSpelledQuantity(tokens: QuantityToken[], index: number): ParsedQuantity | null {
  let cursor = index;
  let current = 0;
  let total = 0;
  let words = 0;
  let scaled = false;
  // `a thousand` / `a hundred` carry an implicit one; a bare `a` does not.
  if (
    (tokens[cursor]?.text === 'a' || tokens[cursor]?.text === 'an') &&
    tokens[cursor + 1] !== undefined &&
    MAGNITUDE_SCALES[tokens[cursor + 1]!.text] !== undefined
  ) {
    current = 1;
    words += 1;
    cursor += 1;
  }
  while (cursor < tokens.length) {
    const word = tokens[cursor]!.text;
    if (word === 'and' && words > 0) {
      const after = tokens[cursor + 1]?.text;
      if (
        after !== undefined &&
        (SPELLED_NUMBER_VALUES[after] !== undefined || MAGNITUDE_SCALES[after] !== undefined)
      ) {
        cursor += 1;
        continue;
      }
      break;
    }
    const spelled = SPELLED_NUMBER_VALUES[word];
    const scale = MAGNITUDE_SCALES[word];
    if (spelled !== undefined) current += spelled;
    else if (scale === 100) {
      current = (current || 1) * 100;
      scaled = true;
    } else if (scale !== undefined) {
      total += (current || 1) * scale;
      current = 0;
      scaled = true;
    } else break;
    words += 1;
    cursor += 1;
  }
  if (words === 0) return null;
  return {
    value: total + current,
    next: cursor,
    start: tokens[index]!.start,
    end: tokens[cursor - 1]!.end,
    // A compound (`twenty five`) is a quantity of its own: the source
    // supporting `twenty` and `five` separately does not support 25.
    scaled: scaled || words > 1,
    numeric: false,
  };
}

function parseNumericQuantity(
  folded: string,
  tokens: QuantityToken[],
  index: number,
): ParsedQuantity | null {
  const token = tokens[index]!;
  if (!token.numeric) return null;
  let value = Number(token.text.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  let cursor = index + 1;
  let end = token.end;
  let scaled = false;
  const attached = (next: QuantityToken | undefined) => next !== undefined && next.start === end;
  // Scientific notation (`1e6`) and fractions (`1/2`) are single quantities,
  // not the bare counts either side of the symbol.
  if (
    tokens[cursor]?.text === 'e' &&
    attached(tokens[cursor]) &&
    tokens[cursor + 1]?.numeric &&
    tokens[cursor + 1]!.start === tokens[cursor]!.end &&
    /^\d+$/.test(tokens[cursor + 1]!.text)
  ) {
    value *= 10 ** Number(tokens[cursor + 1]!.text);
    end = tokens[cursor + 1]!.end;
    cursor += 2;
    scaled = true;
  } else if (
    tokens[cursor]?.numeric &&
    folded.slice(end, tokens[cursor]!.start).trim() === '/' &&
    Number(tokens[cursor]!.text.replace(/,/g, '')) !== 0
  ) {
    value /= Number(tokens[cursor]!.text.replace(/,/g, ''));
    end = tokens[cursor]!.end;
    cursor += 1;
    scaled = true;
  } else if (
    tokens[cursor] !== undefined &&
    ABBREVIATED_SCALES[tokens[cursor]!.text] !== undefined &&
    attached(tokens[cursor])
  ) {
    // Attached only, and the abbreviation token must stand alone, so
    // `10ms`, `10min` and `10kb` are units, not magnitudes.
    value *= ABBREVIATED_SCALES[tokens[cursor]!.text]!;
    end = tokens[cursor]!.end;
    cursor += 1;
    scaled = true;
  } else if (
    tokens[cursor] !== undefined &&
    SPACED_ABBREVIATED_SCALES[tokens[cursor]!.text] !== undefined &&
    /^(\s+|-)$/.test(folded.slice(end, tokens[cursor]!.start)) &&
    // `10 k-means` names an algorithm, not ten thousand of anything.
    !/^-[a-z]/.test(folded.slice(tokens[cursor]!.end, tokens[cursor]!.end + 2))
  ) {
    value *= SPACED_ABBREVIATED_SCALES[tokens[cursor]!.text]!;
    end = tokens[cursor]!.end;
    cursor += 1;
    scaled = true;
  } else {
    // `10 thousand`, `2.5 million`, `10-thousand`, `10 hundred thousand`.
    while (
      tokens[cursor] !== undefined &&
      MAGNITUDE_SCALES[tokens[cursor]!.text] !== undefined &&
      /^[\s-]*$/.test(folded.slice(end, tokens[cursor]!.start))
    ) {
      value *= MAGNITUDE_SCALES[tokens[cursor]!.text]!;
      end = tokens[cursor]!.end;
      cursor += 1;
      scaled = true;
    }
  }
  return { value, next: cursor, start: token.start, end, scaled, numeric: true };
}

function parseQuantity(
  folded: string,
  tokens: QuantityToken[],
  index: number,
): ParsedQuantity | null {
  return tokens[index]?.numeric
    ? parseNumericQuantity(folded, tokens, index)
    : parseSpelledQuantity(tokens, index);
}

/**
 * A multiplier marker directly after a quantity: `10x`, `10 x`, `10×`,
 * `10-fold`, `ten times`. A spaced `x` must stand alone, so `10 x-axis`
 * is not a claim; an attached `x` may be hyphenated (`10x-faster`).
 */
function multiplierMarkerEnd(
  folded: string,
  tokens: QuantityToken[],
  quantity: ParsedQuantity,
): number | null {
  const marker = tokens[quantity.next];
  if (marker === undefined) return null;
  const gap = folded.slice(quantity.end, marker.start);
  if (marker.text === 'times' || marker.text === 'fold')
    return /^[\s-]*$/.test(gap) ? marker.end : null;
  if (marker.text === '×')
    return /^\s*$/.test(gap) && folded[marker.end] !== '-' ? marker.end : null;
  if (marker.text === 'x') {
    if (gap === '') return marker.end;
    return /^\s+$/.test(gap) && folded[marker.end] !== '-' ? marker.end : null;
  }
  return null;
}

/**
 * Noun binding. A supported number alone does not support every noun:
 * source `led 5 engineers, saved 20 hours` must not pass `led 20
 * engineers`. Each plain/bounded quantity is paired with the head noun
 * or unit it counts — modifiers are scanned past (`5 backend platform
 * engineers` binds engineers) but never bind themselves, so
 * `5 backend services` cannot launder support for `5 backend
 * engineers`. A candidate pair is supported only when the same value
 * counts the same head in the source, allowing plural variants and the
 * synonyms below. Percent and currency are units of their own, so
 * `40%` never binds the noun after it and `$20` never borrows support
 * from `20 hours`.
 *
 * The noun may also precede the quantity (`engineers: 5`, `team of 5`,
 * `user count: 10000`, `React to 18`, `20 $`); a candidate quantity
 * with no following noun is judged on that preceding noun instead of
 * escaping. Elliptical and range quantities inherit the head they
 * restate (`100 tickets in January, 200 in February`, `users 100 to
 * 200`). Candidate quantities are scanned through filler (`20 or more
 * engineers`, `20 of the engineers`, `(20) engineers`) that source
 * binding stays narrow about, so filler cannot manufacture support.
 *
 * False rejects are the cost to control, so one escape remains: a
 * value the source leaves unbound may still count a head noun standing
 * in the same clause segment near it, provided the value is a real
 * occurrence there and not a component of a scaled phrase.
 */
const NOUN_BINDING_STOPWORDS = new Set(
  (
    'a an the this that these those it its they them we you he she i ' +
    'of in on at by for with to from across per over under within into through during ' +
    'after before between among against without via as than then and or but if when while ' +
    'is are was were be been being has have had will would can could should ' +
    'saved reduced increased improved led managed built served handled supported maintained ' +
    'delivered shipped launched created developed designed implemented tested wrote worked ' +
    'collaborated achieved reached grew cut drove owned mentored trained assisted coordinated ' +
    'automated migrated integrated deployed monitored fixed resolved reviewed documented ' +
    'processed prepared presented reported tracked measured used using including includes ' +
    'resulting leading ensuring enabling providing covering spanning totaling totalling ' +
    'comprising consisting representing accounting making taking giving getting setting ' +
    'running handling serving supporting maintaining building creating developing designing ' +
    'implementing testing writing working delivering shipping launching reducing increasing ' +
    'improving saving cutting growing achieving reaching driving owning mentoring training ' +
    'assisting coordinating automating migrating integrating deploying monitoring fixing ' +
    'resolving reviewing documenting processing preparing presenting reporting tracking measuring ' +
    'brought taught caught sent spent kept held met won lost paid sold told found left felt ' +
    'became began chose spoke broke drew knew threw flew hid forgot froze shook stole woke ' +
    'beat bent bound dug fed fought hung laid lent lit meant rode rang rose sank sought shot ' +
    'sang sat slept slid spun stood stuck struck swam swung understood withdrew wound ' +
    'approximately approx nearly almost about around'
  ).split(' '),
);
/**
 * Verbs that may stand immediately before a quantity without being the
 * noun it counts (`onboarded 20`, `ranked 10`). Kept apart from the
 * stopwords above: a participle before a head noun (`5 trained
 * engineers`) must not end the following-noun scan either.
 */
const PRECEDING_VERBS = new Set(
  (
    'onboarded hired ranked recruited interviewed screened sourced coached supervised ' +
    'directed oversaw headed mentored promoted awarded certified organised organized ' +
    'analysed analyzed configured debugged partnered contributed planned researched ' +
    'evaluated validated verified ensured introduced adopted upgraded refactored ' +
    'optimised optimized streamlined simplified consolidated expanded extended added ' +
    'removed replaced updated operated administered audited secured protected backed ' +
    'restored synchronised synchronized connected embedded published released rolled ' +
    'prototyped modelled modeled facilitated negotiated scheduled conducted performed ' +
    'executed completed achieved served saved handled led managed built supported'
  ).split(' '),
);
/**
 * Generic measure words: the counted noun stands before them
 * (`team size 5`, `user count: 10000`, `ticket volume 200`,
 * `React version 18`), so binding looks through them.
 */
const GENERIC_MEASURES = new Set('size count volume total number version rate ratio'.split(' '));
/** Trailing qualifiers that are not the head noun (`10 users daily`). */
const TRAILING_ADVERBS = new Set(
  (
    'daily weekly monthly yearly annually hourly quarterly nightly today tonight ' +
    'each total overall combined altogether together'
  ).split(' '),
);
/** Ordinary nouns that merely end in -ly and can head a pair. */
const LY_NOUNS = new Set(
  'family assembly supply reply ally belly jelly folly monopoly anomaly'.split(' '),
);
const IRREGULAR_SINGULARS: Record<string, string> = {
  people: 'people',
  children: 'child',
  men: 'man',
  women: 'woman',
  feet: 'foot',
  teeth: 'tooth',
  geese: 'goose',
  mice: 'mouse',
  indices: 'index',
  matrices: 'matrix',
  vertices: 'vertex',
  criteria: 'criterion',
  phenomena: 'phenomenon',
  analyses: 'analysis',
  series: 'series',
  species: 'species',
  news: 'news',
  data: 'data',
};
/** Canonical form for nouns that restate the same counted thing. */
const NOUN_SYNONYMS: Record<string, string> = {
  developer: 'engineer',
  programmer: 'engineer',
  coder: 'engineer',
  person: 'people',
  member: 'people',
  individual: 'people',
  employee: 'people',
  worker: 'people',
  staff: 'people',
  personnel: 'people',
  headcount: 'people',
  hr: 'hour',
  hrs: 'hour',
  h: 'hour',
  min: 'minute',
  mins: 'minute',
  sec: 'second',
  secs: 'second',
  s: 'second',
  ms: 'millisecond',
  yr: 'year',
  yrs: 'year',
  wk: 'week',
  wks: 'week',
  app: 'application',
  site: 'website',
  webpage: 'website',
  percentage: 'percent',
  pct: 'percent',
  dollar: 'usd',
  rupee: 'inr',
  rs: 'inr',
  euro: 'eur',
  yen: 'jpy',
  kg: 'kilogram',
  kgs: 'kilogram',
  g: 'gram',
  km: 'kilometre',
  kms: 'kilometre',
  mos: 'month',
  dev: 'engineer',
  megabyte: 'megabyte',
  gigabyte: 'gb',
  terabyte: 'tb',
  kilobyte: 'kb',
  kilometer: 'kilometre',
  m: 'metre',
  meter: 'metre',
  cm: 'centimetre',
  centimeter: 'centimetre',
  mm: 'millimetre',
  millimeter: 'millimetre',
  l: 'litre',
  liter: 'litre',
};
/**
 * Units head their pair alone: in `10 m users` the `m` is the claimed
 * unit and `users` must not lend it support, and `20 hours` never binds
 * a noun that happens to follow the unit.
 */
const UNIT_NOUNS = new Set(
  (
    'hour minute second millisecond day week month year percent kilogram gram kilometre ' +
    'metre centimetre millimetre litre byte mb gb tb kb am pm usd inr eur gbp jpy'
  ).split(' '),
);
const CURRENCY_SYMBOLS: Record<string, string> = {
  '₹': 'inr',
  $: 'usd',
  '€': 'eur',
  '£': 'gbp',
  '¥': 'jpy',
};

function normalizeNoun(word: string): string {
  let singular = IRREGULAR_SINGULARS[word];
  if (singular === undefined) {
    if (word.length > 4 && word.endsWith('ies')) singular = `${word.slice(0, -3)}y`;
    else if (/(?:s|x|z|ch|sh)es$/.test(word)) singular = word.slice(0, -2);
    else if (word.length > 3 && word.endsWith('s') && !/(?:ss|us|is)$/.test(word))
      singular = word.slice(0, -1);
    else singular = word;
  }
  return NOUN_SYNONYMS[singular] ?? singular;
}

/**
 * The head noun of a following-noun window: trailing adverbs are not
 * the counted thing (`10 users daily` counts users), and a member /
 * person team counts people (`5-member team`).
 */
function headFromWindow(words: string[], rawWords: string[]): string {
  let last = words.length - 1;
  while (
    last > 0 &&
    (TRAILING_ADVERBS.has(rawWords[last]!) ||
      (rawWords[last]!.endsWith('ly') && !LY_NOUNS.has(rawWords[last]!)))
  )
    last -= 1;
  if (
    last === 1 &&
    (words[0] === 'people' || rawWords[0] === 'man' || rawWords[0] === 'woman') &&
    (rawWords[1] === 'team' || rawWords[1] === 'group')
  )
    return 'people';
  return words[last]!;
}

/** Filler a candidate may put between a quantity and its head noun. */
const CANDIDATE_FILLER: ReadonlyArray<readonly string[]> = [
  ['of', 'the'],
  ['of', 'our'],
  ['of', 'a'],
  ['of', 'an'],
  ['of'],
  ['in', 'total'],
  ['in', 'all'],
  ['or', 'more'],
  ['or', 'fewer'],
  ['or', 'less'],
];

/**
 * The noun/unit words after a quantity: modifier/head words joined by
 * spaces or hyphens, scanned far enough to reach the head of a long
 * modifier chain (`5 backend platform reliability software engineers`)
 * and through a conjunction between modifiers (`5 backend and frontend
 * engineers`). A comma, verb or preposition ends the phrase, so
 * `5 engineers, saved 20 hours` binds only engineers to 5.
 *
 * A candidate scan is broader than a source scan: filler phrases and
 * punctuation (`20 of the engineers`, `(20) engineers`, `20: engineers`,
 * `20/engineers`, `20–engineers`) still pair the quantity with its
 * head so the pair is judged, while the same filler in a source binds
 * nothing and cannot manufacture support.
 */
function nounWindow(
  folded: string,
  tokens: QuantityToken[],
  startToken: number,
  quantityEnd: number,
  broad: boolean,
): { words: string[]; rawWords: string[]; end: number; endToken: number } {
  const words: string[] = [];
  const rawWords: string[] = [];
  let previousEnd = quantityEnd;
  let end = quantityEnd;
  let index = startToken;
  if (broad) {
    const filler = CANDIDATE_FILLER.find((phrase) =>
      phrase.every(
        (word, offset) =>
          tokens[startToken + offset]?.text === word &&
          /^[\s()[\]{}]*$/.test(
            folded.slice(
              offset === 0 ? quantityEnd : tokens[startToken + offset - 1]!.end,
              tokens[startToken + offset]!.start,
            ),
          ),
      ),
    );
    if (filler !== undefined) {
      index = startToken + filler.length;
      previousEnd = tokens[index - 1]!.end;
    }
  }
  const gapPattern = broad ? /^[\s\-+–—:;,/()[\]{}'"]*$/ : /^[\s\-+]*$/;
  for (; index < tokens.length && words.length < 8; index += 1) {
    const token = tokens[index]!;
    if (token.numeric || token.text === '×') break;
    const gap = folded.slice(previousEnd, token.start);
    // A comma/semicolon may separate a candidate quantity from its
    // head (`20, engineers`), but after a head it starts a new clause.
    if (words.length > 0 && /[,;]/.test(gap)) break;
    if (!gapPattern.test(gap)) break;
    if (token.text === 'and' || token.text === 'or') {
      // A conjunction between modifiers (`backend and frontend
      // engineers`) is skipped; one after a plural head (`engineers
      // and managers`) ends the phrase at that head.
      const previousRaw = rawWords[rawWords.length - 1];
      const after = tokens[index + 1];
      if (
        previousRaw === undefined ||
        /(?:[^s]s|ies)$/.test(previousRaw) ||
        after === undefined ||
        after.numeric ||
        NOUN_BINDING_STOPWORDS.has(after.text) ||
        !/^\s+$/.test(folded.slice(previousEnd, token.start)) ||
        !/^\s+$/.test(folded.slice(token.end, after.start))
      )
        break;
      previousEnd = token.end;
      continue;
    }
    if (NOUN_BINDING_STOPWORDS.has(token.text)) break;
    // `5 am shifts` counts shifts; am/pm is a modifier when a noun
    // follows it and a unit only when it ends the phrase (`5 am`).
    if (
      words.length === 0 &&
      (token.text === 'am' || token.text === 'pm') &&
      tokens[index + 1] !== undefined &&
      !tokens[index + 1]!.numeric &&
      !NOUN_BINDING_STOPWORDS.has(tokens[index + 1]!.text)
    ) {
      previousEnd = token.end;
      continue;
    }
    const noun = normalizeNoun(token.text);
    words.push(noun);
    rawWords.push(token.text);
    end = token.end;
    previousEnd = token.end;
    // A unit heads its pair alone; a single letter (`10 b users`) is a
    // claimed unit too, unless it starts a hyphen compound (`10 k-means
    // segments`, `10 x-axis reports`), where the head noun follows.
    const hyphenCompound =
      tokens[index + 1] !== undefined && folded.slice(token.end, tokens[index + 1]!.start) === '-';
    if (
      words.length === 1 &&
      (UNIT_NOUNS.has(noun) || (token.text.length === 1 && !hyphenCompound))
    ) {
      index += 1;
      break;
    }
  }
  return { words, rawWords, end, endToken: index };
}

function quantityNounPair(
  folded: string,
  tokens: QuantityToken[],
  occurrence: QuantityOccurrence,
  broad: boolean,
): QuantityNounPair | null {
  // A currency symbol before the quantity is its unit (`$500 savings`
  // counts dollars, not savings), and so is one after it (`20 $`).
  let symbolStart = occurrence.start;
  while (symbolStart > 0 && folded[symbolStart - 1] === ' ') symbolStart -= 1;
  const currencyBefore = CURRENCY_SYMBOLS[folded[symbolStart - 1] ?? ''];
  if (currencyBefore !== undefined)
    return {
      value: occurrence.value,
      words: [currencyBefore],
      head: currencyBefore,
      detail: folded.slice(symbolStart - 1, occurrence.end),
      endToken: occurrence.nextToken,
    };
  const after = folded.slice(occurrence.end);
  const currencyAfter = /^\s*([₹$€£¥])/.exec(after);
  if (currencyAfter !== null) {
    const currency = CURRENCY_SYMBOLS[currencyAfter[1]!]!;
    return {
      value: occurrence.value,
      words: [currency],
      head: currency,
      detail: folded.slice(occurrence.start, occurrence.end + currencyAfter[0].length),
      endToken: occurrence.nextToken,
    };
  }
  // A percent sign is likewise the unit, whatever follows it — a comma,
  // a full stop or a closing bracket must not lose the binding
  // (`cut errors 40%, handled 20 tickets` still binds 40 to percent).
  const percent = /^\s*%/.exec(after);
  if (percent !== null)
    return {
      value: occurrence.value,
      words: ['percent'],
      head: 'percent',
      detail: folded.slice(occurrence.start, occurrence.end + percent[0].length),
      endToken: occurrence.nextToken,
    };
  const next = tokens[occurrence.nextToken];
  const between = folded.slice(occurrence.end, next?.start ?? folded.length);
  let window = nounWindow(folded, tokens, occurrence.nextToken, occurrence.end, broad);
  if (window.words.length === 0 && next !== undefined) {
    // A range binds both ends to its noun: `5-10 engineers` and
    // `five to ten engineers` count engineers at 5 and at 10.
    const rangeAt =
      next.text === 'to' && parseQuantity(folded, tokens, occurrence.nextToken + 1) !== null
        ? occurrence.nextToken + 1
        : /[-–—]/.test(between) && parseQuantity(folded, tokens, occurrence.nextToken) !== null
          ? occurrence.nextToken
          : null;
    if (rangeAt !== null) {
      const rangeEnd = parseQuantity(folded, tokens, rangeAt)!;
      window = nounWindow(folded, tokens, rangeEnd.next, rangeEnd.end, broad);
    }
  }
  if (window.words.length === 0) return null;
  return {
    value: occurrence.value,
    words: window.words,
    head: headFromWindow(window.words, window.rawWords),
    detail: folded.slice(occurrence.start, window.end),
    endToken: window.endToken,
  };
}

/**
 * The noun before a quantity, when it is stated that way: `engineers:
 * 5`, `Engineers led: 20`, `users 10000`, `team of 5`, `team size: 5`,
 * `user count: 10000`, `React to 18`. A team/group stated this way is
 * a team size — it counts people, and a counted group of engineers or
 * people supports it — which is kept apart from counting teams
 * (`5 teams` following the quantity is a different claim).
 */
function precedingHead(
  folded: string,
  tokens: QuantityToken[],
  occurrence: QuantityOccurrence,
): { head: string; start: number; also?: string } | null {
  const start = tokens[occurrence.startToken]!.start;
  const previous = tokens[occurrence.startToken - 1];
  if (previous === undefined || previous.numeric) return null;
  const nounLike = (token: QuantityToken | undefined): boolean =>
    token !== undefined &&
    !token.numeric &&
    !NOUN_BINDING_STOPWORDS.has(token.text) &&
    !PRECEDING_VERBS.has(token.text) &&
    SPELLED_NUMBER_VALUES[token.text] === undefined &&
    MAGNITUDE_SCALES[token.text] === undefined;
  const headOf = (token: QuantityToken) =>
    token.text === 'team' || token.text === 'group' ? 'team-size' : normalizeNoun(token.text);
  // `team of 5`, `savings of 500`, `React to 18`, `users to 200`.
  if (previous.text === 'of' || previous.text === 'to') {
    const noun = tokens[occurrence.startToken - 2];
    if (noun === undefined || !nounLike(noun)) return null;
    if (!/^\s+$/.test(folded.slice(noun.end, previous.start))) return null;
    if (!/^\s+$/.test(folded.slice(previous.end, start))) return null;
    return { head: headOf(noun), start: noun.start };
  }
  // `team size 5`, `user count: 10000`, `ticket volume 200`: look
  // through the generic measure to the noun it measures. A measure
  // with no noun before it (`version 18`) heads its pair alone.
  if (GENERIC_MEASURES.has(previous.text)) {
    const noun = tokens[occurrence.startToken - 2];
    if (
      noun !== undefined &&
      nounLike(noun) &&
      /^[\s-]*$/.test(folded.slice(noun.end, previous.start)) &&
      /^[\s:=]*$/.test(folded.slice(previous.end, start))
    )
      // The measure itself also binds, so `React version 18` supports
      // a bare `version 18` restatement.
      return previous.text === 'version'
        ? { head: headOf(noun), start: noun.start, also: previous.text }
        : { head: headOf(noun), start: noun.start };
    if (/^[\s:=]*$/.test(folded.slice(previous.end, start)))
      return { head: previous.text, start: previous.start };
    return null;
  }
  const gap = folded.slice(previous.end, start);
  if (!nounLike(previous)) {
    // `Engineers led: 20`, `Tickets handled: 200`: a colon after a verb
    // still states the noun before the verb.
    if (/[:=]/.test(gap)) {
      for (let back = occurrence.startToken - 2; back >= occurrence.startToken - 3; back -= 1) {
        const noun = tokens[back];
        if (noun !== undefined && nounLike(noun)) return { head: headOf(noun), start: noun.start };
        if (noun === undefined || noun.numeric) break;
      }
    }
    return null;
  }
  if (!/^[\s:=\-–—]*$/.test(gap) || gap.includes('\n')) return null;
  return { head: headOf(previous), start: previous.start };
}

/** Words that name the claim itself, never its subject. */
const GENERIC_CLAIM_NOUNS = new Set(
  'place ranking rank improvement faster fast increase growth reduction gain boost'.split(' '),
);
/** Verbs that may stand next to a multiplier/ordinal without being its subject. */
const CLAIM_VERBS = new Set(
  'made make makes finished finish placed came got get took take ranked ranking'.split(' '),
);

function subjectToken(word: string): string {
  const normalized = normalizeNoun(word);
  // Speed/performance restate each other; latency/reliability do not.
  if (normalized === 'performance') return 'speed';
  if (normalized === 'respons') return 'response';
  return normalized;
}

const DIRECTION_WORDS = new Set(
  'down up fell fall falls rose rise rises dropped drop drops grew grow grows declined decline increased decreased reduced'.split(
    ' ',
  ),
);
const UNIT_SUBJECT_WORDS = new Set(
  'percent percentage pct usd inr eur gbp jpy rs dollar dollars rupee rupees euro euros yen pound pounds sterling'.split(
    ' ',
  ),
);

function subjectNounLike(token: QuantityToken | undefined): boolean {
  return (
    token !== undefined &&
    !token.numeric &&
    token.text !== '×' &&
    token.text !== 'x' &&
    token.text !== 'times' &&
    token.text !== 'fold' &&
    !NOUN_BINDING_STOPWORDS.has(token.text) &&
    !PRECEDING_VERBS.has(token.text) &&
    !CLAIM_VERBS.has(token.text) &&
    !GENERIC_CLAIM_NOUNS.has(token.text) &&
    !GENERIC_MEASURES.has(token.text) &&
    !DIRECTION_WORDS.has(token.text) &&
    !UNIT_SUBJECT_WORDS.has(token.text) &&
    !TRAILING_ADVERBS.has(token.text) &&
    SPELLED_NUMBER_VALUES[token.text] === undefined &&
    MAGNITUDE_SCALES[token.text] === undefined &&
    MULTIPLIER_WORDS[token.text] === undefined &&
    ORDINAL_WORDS[token.text] === undefined &&
    !MONTHS.includes(token.text)
  );
}

/**
 * Expand coordinated subject parts into slots, distributing a shared
 * head: `API and dashboard speed` is API speed + dashboard speed,
 * while `API throughput and revenue` keeps both parts as stated.
 */
function expandCoordination(parts: string[][]): string[][] {
  const clean = parts.filter((part) => part.length > 0);
  if (clean.length <= 1) return clean.length === 1 ? clean : [[]];
  const last = clean[clean.length - 1]!;
  return clean.map((part, index) =>
    index < clean.length - 1 && part.length === 1 && last.length >= 2
      ? [...part, last[last.length - 1]!]
      : part,
  );
}

function splitCoordination(words: string[]): string[][] {
  const parts: string[][] = [[]];
  for (const word of words) {
    if (word === 'and') parts.push([]);
    else parts[parts.length - 1]!.push(word);
  }
  return expandCoordination(parts);
}

/** Subject stated before the claim: `API speed 2x`, `hackathon ranking: 1st`. */
function precedingSubject(
  folded: string,
  tokens: QuantityToken[],
  phraseStartToken: number,
): { subjects: string[][]; commaBefore: boolean } {
  let index = phraseStartToken - 1;
  // Bound/auxiliary words between subject and claim (`speed more than
  // 2x`, `speed was doubled`, `revenue to double`).
  while (
    index >= 0 &&
    ([
      'more',
      'than',
      'over',
      'above',
      'at',
      'least',
      'less',
      'fewer',
      'up',
      'to',
      'by',
      'from',
      'nearly',
      'almost',
      'is',
      'are',
      'was',
      'were',
      'been',
      'has',
      'have',
      'had',
    ].includes(tokens[index]!.text) ||
      DIRECTION_WORDS.has(tokens[index]!.text))
  )
    index -= 1;
  // A generic claim noun / measure directly before the claim is looked
  // through to the subject it names (`hackathon ranking: 1st`).
  if (
    index >= 0 &&
    (GENERIC_CLAIM_NOUNS.has(tokens[index]!.text) || GENERIC_MEASURES.has(tokens[index]!.text)) &&
    subjectNounLike(tokens[index - 1])
  )
    index -= 1;
  const collected: string[] = [];
  while (index >= 0 && collected.length < 7) {
    const token = tokens[index]!;
    if (token.text === 'and' && collected.length > 0 && subjectNounLike(tokens[index - 1])) {
      collected.unshift('and');
      index -= 1;
      continue;
    }
    if (!subjectNounLike(token)) break;
    // A comma before the first subject noun is apposition (`API speed,
    // doubling it`); a comma deeper in ends the subject phrase.
    const gap = folded.slice(token.end, tokens[index + 1]?.start ?? folded.length);
    if (collected.length > 0 && /[,;]/.test(gap)) break;
    collected.unshift(subjectToken(token.text));
    index -= 1;
    if (collected.filter((word) => word !== 'and').length >= 4) break;
  }
  const beforePhrase = tokens[phraseStartToken - 1];
  const commaBefore =
    beforePhrase !== undefined &&
    /[,;]/.test(folded.slice(beforePhrase.end, tokens[phraseStartToken]?.start ?? folded.length));
  return { subjects: splitCoordination(collected), commaBefore };
}

/** Subject stated after the claim: `doubled API throughput`, `1st in hackathon`. */
function followingSubject(
  folded: string,
  tokens: QuantityToken[],
  phraseEndToken: number,
): string[][] {
  let index = phraseEndToken;
  while (
    index < tokens.length &&
    (GENERIC_CLAIM_NOUNS.has(tokens[index]!.text) || GENERIC_MEASURES.has(tokens[index]!.text))
  )
    index += 1;
  if (
    index < tokens.length &&
    ['in', 'on', 'for', 'at', 'of'].includes(tokens[index]!.text) &&
    (subjectNounLike(tokens[index + 1]) ||
      (['the', 'a', 'an'].includes(tokens[index + 1]?.text ?? '') &&
        subjectNounLike(tokens[index + 2])))
  ) {
    index += 1;
    if (['the', 'a', 'an'].includes(tokens[index]?.text ?? '')) index += 1;
  }
  const collected: string[] = [];
  while (index < tokens.length && collected.length < 7) {
    const token = tokens[index]!;
    if (token.text === 'and' && collected.length > 0 && subjectNounLike(tokens[index + 1])) {
      collected.push('and');
      index += 1;
      continue;
    }
    if (!subjectNounLike(token)) break;
    const previous = tokens[index - 1];
    if (
      collected.length > 0 &&
      previous !== undefined &&
      /[,;]/.test(folded.slice(previous.end, token.start))
    )
      break;
    collected.push(subjectToken(token.text));
    index += 1;
    if (collected.filter((word) => word !== 'and').length >= 4) break;
  }
  return splitCoordination(collected);
}

/** Bind every multiplier/ordinal phrase to its subject slot(s). */
function claimOccurrences(
  folded: string,
  tokens: QuantityToken[],
  phrases: QuantityPhrase[],
): ClaimOccurrence[] {
  const claims: ClaimOccurrence[] = [];
  for (const phrase of phrases) {
    if (phrase.kind !== 'multiplier' && phrase.kind !== 'ordinal') continue;
    const startToken = tokens.findIndex((token) => token.start >= phrase.start);
    const endTokenRaw = tokens.findIndex((token) => token.start >= phrase.end);
    const endToken = endTokenRaw === -1 ? tokens.length : endTokenRaw;
    const preceding =
      startToken === -1
        ? { subjects: [[]] as string[][], commaBefore: false }
        : precedingSubject(folded, tokens, startToken);
    const following = followingSubject(folded, tokens, endToken);
    // A comma before the claim means the preceding nouns belong to the
    // previous clause when this claim states its own following subject
    // (`doubled API throughput, tripled report throughput`).
    const subjects =
      preceding.subjects.some((subject) => subject.length > 0) &&
      !(preceding.commaBefore && following.some((subject) => subject.length > 0))
        ? preceding.subjects
        : following;
    claims.push({ kind: phrase.kind, value: phrase.value, detail: phrase.detail, subjects });
  }
  return claims;
}

function analyzeQuantities(text: string, role: 'source' | 'candidate'): QuantityAnalysis {
  const folded = foldDigits(text).toLowerCase();
  const tokens = quantityTokens(folded);
  const analysis: QuantityAnalysis = {
    claims: [],
    quantities: new Set(numbersIn(text).map(normalizeNumber)),
    multipliers: new Set(),
    ordinals: new Set(),
    bounds: new Set(),
    phrases: [],
    bindings: new Map(),
    pairs: [],
    occurrenceValues: new Set(),
    unboundHeads: new Map(),
    ranges: new Set(),
    subjectTuples: new Set(),
    modifierBindings: new Map(),
    exactBindings: new Map(),
    boundBindings: new Map(),
  };
  const occurrences: QuantityOccurrence[] = [];
  // A spelled count supports its digit form (`three` in the source, `3`
  // in the candidate) and vice versa through the phrase values below.
  const present = new Set(tokens.map((token) => token.text));
  for (const [word, value] of Object.entries(SPELLED_NUMBER_VALUES))
    if (present.has(word)) analysis.quantities.add(String(value));
  if (present.has('half')) analysis.quantities.add('0.5');
  if (present.has('quarter')) analysis.quantities.add('0.25');

  const record = (phrase: QuantityPhrase) => {
    analysis.phrases.push(phrase);
    if (phrase.kind === 'multiplier') analysis.multipliers.add(phrase.value);
    else if (phrase.kind === 'ordinal') analysis.ordinals.add(phrase.value);
    else if (phrase.kind === 'bound') analysis.bounds.add(phrase.value);
  };

  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index]!;

    // Bound prefix (`more than ten thousand`, `nearly 10k`): the bound
    // and its expanded quantity are one claim.
    const bound = BOUND_PREFIXES.find(
      ([words]) =>
        words.every((word, offset) => tokens[index + offset]?.text === word) &&
        parseQuantity(folded, tokens, index + words.length) !== null,
    );
    if (bound !== undefined) {
      const quantity = parseQuantity(folded, tokens, index + bound[0].length)!;
      analysis.quantities.add(String(quantity.value));
      const markerEnd = multiplierMarkerEnd(folded, tokens, quantity);
      const end = markerEnd ?? quantity.end;
      if (markerEnd !== null)
        record({
          kind: 'multiplier',
          value: String(quantity.value),
          start: quantity.start,
          end,
          detail: folded.slice(quantity.start, end),
        });
      record({
        kind: 'bound',
        value: `${bound[1]}:${quantity.value}`,
        start: token.start,
        end,
        detail: folded.slice(token.start, end),
      });
      if (markerEnd === null)
        occurrences.push({
          bound: bound[1],
          value: String(quantity.value),
          start: quantity.start,
          end: quantity.end,
          startToken: index,
          nextToken: quantity.next,
        });
      index = markerEnd !== null ? quantity.next + 1 : quantity.next;
      continue;
    }

    // `to double`, `by half`, `double the revenue`: the bare
    // double/triple/half forms are multiplier claims too, bound to
    // their subject like every other form, so they cannot launder a
    // supported multiplier onto a new subject. Article-led uses
    // (`a double entry`) and hyphen compounds (`double-check`) are not.
    const bareMultiplier =
      token.text === 'double'
        ? 2
        : token.text === 'triple'
          ? 3
          : token.text === 'half'
            ? 0.5
            : undefined;
    if (bareMultiplier !== undefined) {
      const previous = tokens[index - 1]?.text;
      const hyphenCompound = folded[token.end] === '-';
      const claimForm =
        !hyphenCompound &&
        (previous === 'to' ||
          previous === 'by' ||
          (token.text === 'half' && previous === 'in') ||
          (token.text !== 'half' &&
            previous !== 'a' &&
            previous !== 'an' &&
            previous !== 'the' &&
            previous !== 'this' &&
            tokens[index + 1] !== undefined &&
            !tokens[index + 1]!.numeric &&
            !NOUN_BINDING_STOPWORDS.has(tokens[index + 1]!.text)));
      if (claimForm) {
        record({
          kind: 'multiplier',
          value: String(bareMultiplier),
          start: token.start,
          end: token.end,
          detail: token.text,
        });
        index += 1;
        continue;
      }
    }
    const multiplierWord = MULTIPLIER_WORDS[token.text];
    if (multiplierWord !== undefined) {
      record({
        kind: 'multiplier',
        value: String(multiplierWord),
        start: token.start,
        end: token.end,
        detail: token.text,
      });
      index += 1;
      continue;
    }
    // Fused fold forms (`tenfold`, `hundredfold`, `thousandfold`); an
    // ordinary word ending in -fold (`scaffold`, `manifold`) has no
    // number prefix and is not a claim.
    const fusedFold = /^([a-z]+)fold$/.exec(token.text);
    const fusedValue =
      fusedFold === null
        ? undefined
        : (SPELLED_NUMBER_VALUES[fusedFold[1]!] ?? MAGNITUDE_SCALES[fusedFold[1]!]);
    if (fusedValue !== undefined) {
      record({
        kind: 'multiplier',
        value: String(fusedValue),
        start: token.start,
        end: token.end,
        detail: token.text,
      });
      index += 1;
      continue;
    }

    // Compound ordinals (`twenty-first`) before the spelled quantity
    // parser can claim the tens word on its own.
    const ordinalUnit = tokens[index + 1] ? ORDINAL_WORDS[tokens[index + 1]!.text] : undefined;
    if (
      SPELLED_NUMBER_VALUES[token.text] !== undefined &&
      SPELLED_NUMBER_VALUES[token.text]! >= 20 &&
      ordinalUnit !== undefined &&
      ordinalUnit < 10 &&
      /^[\s-]*$/.test(folded.slice(token.end, tokens[index + 1]!.start))
    ) {
      const end = tokens[index + 1]!.end;
      record({
        kind: 'ordinal',
        value: String(SPELLED_NUMBER_VALUES[token.text]! + ordinalUnit),
        start: token.start,
        end,
        detail: folded.slice(token.start, end),
      });
      index += 2;
      continue;
    }
    const ordinalWord = ORDINAL_WORDS[token.text];
    if (ordinalWord !== undefined) {
      record({
        kind: 'ordinal',
        value: String(ordinalWord),
        start: token.start,
        end: token.end,
        detail: token.text,
      });
      index += 1;
      continue;
    }

    // Prefix multiplier (`×10`, `x10`, `× ten thousand`).
    if ((token.text === 'x' || token.text === '×') && tokens[index + 1] !== undefined) {
      const quantity = parseQuantity(folded, tokens, index + 1);
      if (
        quantity !== null &&
        /^\s*$/.test(folded.slice(token.end, quantity.start)) &&
        (index === 0 || !/[a-z0-9.]/.test(folded[token.start - 1] ?? ''))
      ) {
        analysis.quantities.add(String(quantity.value));
        record({
          kind: 'multiplier',
          value: String(quantity.value),
          start: token.start,
          end: quantity.end,
          detail: folded.slice(token.start, quantity.end),
        });
        index = quantity.next;
        continue;
      }
    }

    const quantity = parseQuantity(folded, tokens, index);
    if (quantity === null) {
      index += 1;
      continue;
    }
    analysis.quantities.add(String(quantity.value));

    const markerEnd = multiplierMarkerEnd(folded, tokens, quantity);
    if (markerEnd !== null) {
      record({
        kind: 'multiplier',
        value: String(quantity.value),
        start: quantity.start,
        end: markerEnd,
        detail: folded.slice(quantity.start, markerEnd),
      });
      index = quantity.next + 1;
      continue;
    }
    // Numeric ordinal (`10th`): a ranking claim, not a bare count.
    const suffix = tokens[quantity.next];
    if (
      quantity.numeric &&
      !quantity.scaled &&
      suffix !== undefined &&
      ['st', 'nd', 'rd', 'th'].includes(suffix.text) &&
      suffix.start === quantity.end
    ) {
      record({
        kind: 'ordinal',
        value: String(quantity.value),
        start: quantity.start,
        end: suffix.end,
        detail: folded.slice(quantity.start, suffix.end),
      });
      index = quantity.next + 1;
      continue;
    }
    // Symbol bounds (`10+`, `~10`, `>10`, `≤10`).
    const before = folded.slice(Math.max(0, quantity.start - 2), quantity.start);
    const symbolBound =
      folded[quantity.end] === '+'
        ? 'at-least'
        : /[~≈]\s*$/.test(before)
          ? 'approx'
          : />\s*$/.test(before)
            ? 'more-than'
            : /≥\s*$/.test(before)
              ? 'more-than'
              : /<\s*$/.test(before)
                ? 'less-than'
                : /≤\s*$/.test(before)
                  ? 'up-to'
                  : null;
    if (symbolBound !== null) {
      const end = folded[quantity.end] === '+' ? quantity.end + 1 : quantity.end;
      record({
        kind: 'bound',
        value: `${symbolBound}:${quantity.value}`,
        start: quantity.start,
        end,
        detail: folded.slice(quantity.start, end),
      });
      occurrences.push({
        bound: symbolBound,
        value: String(quantity.value),
        start: quantity.start,
        end: quantity.end,
        startToken: index,
        nextToken: quantity.next,
      });
      index = quantity.next;
      continue;
    }
    // Trailing bounds (`20 or more engineers`, `20-plus engineers`) are
    // bound claims like `20+`, not bare counts with filler after them.
    const trailing = tokens[quantity.next];
    const trailingSecond = tokens[quantity.next + 1];
    const trailingBound =
      trailing !== undefined &&
      /^[\s-]*$/.test(folded.slice(quantity.end, trailing.start)) &&
      ((trailing.text === 'or' &&
        trailingSecond !== undefined &&
        /^\s+$/.test(folded.slice(trailing.end, trailingSecond.start)) &&
        ['more', 'over', 'above', 'fewer', 'less'].includes(trailingSecond.text)) ||
        (trailing.text === 'and' &&
          trailingSecond?.text === 'over' &&
          /^\s+$/.test(folded.slice(trailing.end, trailingSecond.start))) ||
        trailing.text === 'plus')
        ? {
            group:
              trailingSecond !== undefined &&
              (trailingSecond.text === 'fewer' || trailingSecond.text === 'less')
                ? 'up-to'
                : 'at-least',
            end: trailing.text === 'plus' ? trailing.end : trailingSecond!.end,
            next: trailing.text === 'plus' ? quantity.next + 1 : quantity.next + 2,
          }
        : null;
    if (trailingBound !== null)
      record({
        kind: 'bound',
        value: `${trailingBound.group}:${quantity.value}`,
        start: quantity.start,
        end: trailingBound.end,
        detail: folded.slice(quantity.start, trailingBound.end),
      });
    if (quantity.scaled)
      record({
        kind: 'quantity',
        value: String(quantity.value),
        start: quantity.start,
        end: quantity.end,
        detail: folded.slice(quantity.start, quantity.end),
      });
    occurrences.push({
      bound: trailingBound?.group,
      value: String(quantity.value),
      start: quantity.start,
      end: trailingBound?.end ?? quantity.end,
      startToken: index,
      nextToken: trailingBound?.next ?? quantity.next,
    });
    index = trailingBound?.next ?? quantity.next;
  }
  // Bind each quantity to the head noun/unit it counts here. The
  // following-noun pair is judged for a candidate; when there is none,
  // the preceding noun is judged instead (`team of 20`, `20 $` is a
  // following unit). Bindings take both heads, so `team of 5 engineers`
  // supports people and engineers alike.
  type OccurrenceRecord = {
    occurrence: QuantityOccurrence;
    heads: Set<string>;
    pair: QuantityNounPair | null;
    inherited?: boolean;
  };
  const records: OccurrenceRecord[] = occurrences.map((occurrence) => {
    analysis.occurrenceValues.add(occurrence.value);
    const following = quantityNounPair(folded, tokens, occurrence, role === 'candidate');
    const preceding = precedingHead(folded, tokens, occurrence);
    // Case is the only signal separating HR/MS/5G/M/MB from the units
    // hr/ms/g/m/mb, and folding destroyed it: an uppercase token right
    // after the quantity is the department, degree, network, million
    // or megabyte claim, never the lowercase unit. `20 HRS` still
    // counts hours (the token is hrs, not hr).
    if (following !== null) {
      const unitToken = tokens[occurrence.nextToken];
      const originalUnit =
        unitToken === undefined ? '' : text.slice(unitToken.start, unitToken.end);
      const caseHead =
        unitToken?.text === 'hr' && originalUnit === 'HR'
          ? 'hr-dept'
          : unitToken?.text === 'ms' && originalUnit === 'MS'
            ? 'ms-degree'
            : unitToken?.text === 'g' && originalUnit === 'G' && unitToken.start === occurrence.end
              ? 'g-network'
              : unitToken?.text === 'm' && originalUnit === 'M'
                ? 'million'
                : unitToken?.text === 'mb'
                  ? originalUnit === 'Mb'
                    ? 'megabit'
                    : 'megabyte'
                  : null;
      if (caseHead !== null && following.words.length === 1) {
        following.head = caseHead;
        following.words = [caseHead];
      }
      // `500 pounds` is weight unless money context in the same clause
      // segment says otherwise (`saved 500 pounds`, `pounds sterling`).
      if (following.head === 'pound') {
        const segmentStart = Math.max(
          folded.lastIndexOf(',', occurrence.start),
          folded.lastIndexOf(';', occurrence.start),
        );
        const segmentEndRaw = folded.slice(occurrence.end).search(/[,;]/);
        const segment = folded.slice(
          segmentStart + 1,
          segmentEndRaw === -1 ? folded.length : occurrence.end + segmentEndRaw,
        );
        if (
          /\b(?:saved|save|saving|savings|earned|earn|cost|paid|pay|spent|spend|revenue|budget|price|salary|sterling|gbp)\b/.test(
            segment,
          )
        ) {
          following.head = 'gbp';
          following.words = ['gbp'];
        }
      }
    }
    const heads = new Set<string>();
    if (following !== null) heads.add(following.head);
    if (preceding !== null) {
      // A preceding noun with a following head of its own is a modifier
      // (`migration of 5 services` counts services, not migrations):
      // it must not lend its head to the quantity. A team size keeps
      // its people reading (`team of 5 engineers`).
      if (following === null || preceding.head === 'team-size') heads.add(preceding.head);
      if (preceding.also !== undefined) heads.add(preceding.also);
      if (preceding.head === 'team-size') heads.add('people');
    }
    const pair =
      following ??
      (preceding === null
        ? null
        : {
            value: occurrence.value,
            words: [preceding.head],
            head: preceding.head,
            detail: folded.slice(preceding.start, occurrence.end),
            endToken: occurrence.nextToken,
          });
    return { occurrence, heads, pair };
  });
  // Elliptical and range quantities inherit the head they restate:
  // `handled 100 tickets in January, 200 in February` counts tickets at
  // 200, and `increased users 100 to 200` counts users at both ends.
  // Inheritance creates a judged pair too, so a candidate cannot swap
  // an elliptical count onto another noun either.
  const inherit = (record: OccurrenceRecord, from: OccurrenceRecord) => {
    record.inherited = true;
    for (const head of from.heads) record.heads.add(head);
    record.pair = {
      value: record.occurrence.value,
      words: [from.pair!.head],
      head: from.pair!.head,
      detail: folded.slice(record.occurrence.start, record.occurrence.end),
      endToken: record.occurrence.nextToken,
    };
  };
  for (const [position, record] of records.entries()) {
    if (record.pair !== null) continue;
    const { occurrence } = record;
    const previous = records[position - 1];
    const next = records[position + 1];
    // Range ends: `users 100 to 200`, `users 100-200`, `from 100 to
    // 200 users` (the first end inherits backwards).
    if (
      previous !== undefined &&
      previous.pair !== null &&
      ((tokens[occurrence.startToken - 1]?.text === 'to' &&
        previous.occurrence.nextToken === occurrence.startToken - 1) ||
        (previous.occurrence.nextToken === occurrence.startToken &&
          /^[\s\-–—]*$/.test(folded.slice(previous.occurrence.end, occurrence.start)) &&
          /[-–—]/.test(folded.slice(previous.occurrence.end, occurrence.start))))
    ) {
      inherit(record, previous);
      continue;
    }
    if (
      next !== undefined &&
      next.pair !== null &&
      tokens[occurrence.nextToken]?.text === 'to' &&
      next.occurrence.startToken === occurrence.nextToken + 1
    ) {
      inherit(record, next);
      continue;
    }
    // Ellipsis: a quantity opening a new clause segment, followed only
    // by a preposition phrase, restates the last counted head when
    // nothing but that phrase intervenes (`100 tickets in January,
    // 200 in February`). A verb in between (`led 5 engineers, saved
    // 20`) breaks the ellipsis.
    if (previous === undefined || previous.pair === null) continue;
    const before = folded.slice(0, occurrence.start).trimEnd();
    const segmentStart =
      before.endsWith(',') ||
      before.endsWith(';') ||
      tokens[occurrence.startToken - 1]?.text === 'and' ||
      tokens[occurrence.startToken - 1]?.text === 'then';
    const following = tokens[occurrence.nextToken];
    const ellipticalTail =
      following === undefined ||
      ['in', 'on', 'during', 'for', 'by', 'at', 'per', 'from', 'over', 'across'].includes(
        following.text,
      ) ||
      MONTHS.includes(following.text) ||
      TRAILING_ADVERBS.has(following.text);
    if (!segmentStart || !ellipticalTail) continue;
    const intervening = tokens.slice(previous.pair.endToken, occurrence.startToken);
    const allowed = new Set([
      'in',
      'on',
      'during',
      'for',
      'by',
      'at',
      'per',
      'from',
      'over',
      'across',
      'and',
      'then',
      'the',
      'a',
      'an',
      ...MONTHS,
    ]);
    if (
      intervening.length <= 6 &&
      intervening.every((token) => !token.numeric && allowed.has(token.text))
    )
      inherit(record, previous);
  }
  // Ordered range claims: `users from 100 to 200` and `5-10 engineers`
  // state a direction, so the reversed restatement is a different
  // claim even though both ends bind to the same head. A unit or
  // currency symbol may sit between an end and the connector
  // (`200 ms to 100 ms`, `$100 to $200`); `between 5 and 10` names no
  // direction and records nothing.
  for (let position = 0; position + 1 < records.length; position += 1) {
    const first = records[position]!;
    const second = records[position + 1]!;
    const between = folded.slice(first.occurrence.end, second.occurrence.start);
    if (
      !/^\s*(?:%|(?!(?:to)\b)[a-z]+)?\s*(?:to|[-\u2013\u2014])\s*[\u20b9$\u20ac\u00a3\u00a5]?\s*$/.test(
        between,
      )
    )
      continue;
    const shared = [...first.heads].filter((head) => second.heads.has(head));
    // A headless directional range (`users from 100 to 200`) still
    // states a direction; record it under a quantity head.
    const head = shared[0] ?? first.pair?.head ?? second.pair?.head ?? 'quantity';
    analysis.ranges.add(`${first.occurrence.value}->${second.occurrence.value}:${head}`);
  }
  for (const record of records) {
    if (record.pair !== null) {
      record.pair.bound = record.occurrence.bound;
      analysis.pairs.push(record.pair);
    }
    const preceding = precedingHead(folded, tokens, record.occurrence);
    if (preceding !== null && record.pair !== null && preceding.head !== record.pair.head) {
      const modifiers = analysis.modifierBindings.get(record.occurrence.value) ?? new Set<string>();
      modifiers.add(preceding.head);
      analysis.modifierBindings.set(record.occurrence.value, modifiers);
    }
    // Subject of the claim, when stated: a trailing `on/for/in <noun>`
    // (`20 hours on reports`), else the noun phrase before the
    // quantity (`API errors 40%`, `users grew 100`). Only swap
    // evidence is judged from it in the evaluation, so a reworded or
    // dropped subject stays acceptable.
    let subject: string | null = null;
    const nounLike = (token: QuantityToken | undefined): boolean =>
      token !== undefined &&
      !token.numeric &&
      !NOUN_BINDING_STOPWORDS.has(token.text) &&
      !PRECEDING_VERBS.has(token.text) &&
      SPELLED_NUMBER_VALUES[token.text] === undefined &&
      MAGNITUDE_SCALES[token.text] === undefined &&
      !MONTHS.includes(token.text);
    if (record.pair !== null) {
      const prep = tokens[record.pair.endToken];
      const trailing = tokens[record.pair.endToken + 1];
      if (
        prep !== undefined &&
        ['on', 'for', 'in'].includes(prep.text) &&
        nounLike(trailing) &&
        /^\s+$/.test(folded.slice(prep.end, trailing!.start))
      )
        subject = normalizeNoun(trailing!.text);
    }
    if (subject === null) {
      let back = record.occurrence.startToken - 1;
      if (tokens[back]?.text === 'to' || tokens[back]?.text === 'by') back -= 1;
      if (
        tokens[back] !== undefined &&
        !tokens[back]!.numeric &&
        (NOUN_BINDING_STOPWORDS.has(tokens[back]!.text) ||
          PRECEDING_VERBS.has(tokens[back]!.text)) &&
        !['of', 'in', 'on', 'at', 'for', 'with', 'from', 'and', 'or'].includes(tokens[back]!.text)
      )
        back -= 1;
      const nouns: string[] = [];
      while (back >= 0 && nouns.length < 2 && nounLike(tokens[back])) {
        nouns.unshift(normalizeNoun(tokens[back]!.text));
        back -= 1;
      }
      if (nouns.length > 0) subject = nouns.join(' ');
    }
    if (subject !== null) {
      const head = record.pair?.head ?? 'quantity';
      analysis.subjectTuples.add(`${record.occurrence.value}:${head}:${subject}`);
    }
    if (record.heads.size > 0) {
      const bound = analysis.bindings.get(record.occurrence.value) ?? new Set<string>();
      for (const head of record.heads) bound.add(head);
      analysis.bindings.set(record.occurrence.value, bound);
      const scoped =
        record.occurrence.bound === undefined ? analysis.exactBindings : analysis.boundBindings;
      const scopedHeads = scoped.get(record.occurrence.value) ?? new Set<string>();
      for (const head of record.heads) scopedHeads.add(head);
      scoped.set(record.occurrence.value, scopedHeads);
    }
  }
  // Unbound-escape support: a value with no head of its own may still
  // count a head noun standing in the same clause segment near it
  // (`users reached 10000`). A noun in another segment, or one merely
  // modifying another noun (`engineer onboarding` after a comma),
  // lends no support.
  for (const record of records) {
    if (record.heads.size > 0) continue;
    const { occurrence } = record;
    // A year in date position (`handled tickets in 2023`, `since
    // 2020`, month-adjacent) is a date, not a count looking for a
    // noun: it lends no unbound-escape support (`2023 tickets`).
    if (/^(?:19|20)\d\d$/.test(occurrence.value)) {
      const before = tokens[occurrence.startToken - 1]?.text;
      const after = tokens[occurrence.nextToken]?.text;
      if (
        (before !== undefined &&
          ['in', 'by', 'since', 'from', 'to', 'until', 'during', 'before', 'after'].includes(
            before,
          )) ||
        (before !== undefined && MONTHS.includes(before)) ||
        (after !== undefined && MONTHS.includes(after))
      )
        continue;
    }
    const heads = new Set<string>();
    for (let index = Math.max(0, occurrence.startToken - 6); index < tokens.length; index += 1) {
      if (index >= occurrence.nextToken + 6) break;
      if (index >= occurrence.startToken && index < occurrence.nextToken) continue;
      const token = tokens[index]!;
      if (token.numeric || token.text === '×') continue;
      const between =
        index < occurrence.startToken
          ? folded.slice(token.end, occurrence.start)
          : folded.slice(occurrence.end, token.start);
      if (/[,;]/.test(between)) continue;
      // A head noun after the value only lends support when it stands
      // close and is not the object of a preposition: `saved 20 for
      // engineers` does not count engineers at 20.
      if (index >= occurrence.nextToken) {
        const beforeToken = tokens[index - 1]?.text;
        if (
          index - occurrence.nextToken > 3 ||
          (beforeToken !== undefined &&
            ['for', 'with', 'by', 'to', 'of', 'across', 'among'].includes(beforeToken))
        )
          continue;
      }
      if (
        NOUN_BINDING_STOPWORDS.has(token.text) ||
        PRECEDING_VERBS.has(token.text) ||
        GENERIC_MEASURES.has(token.text) ||
        SPELLED_NUMBER_VALUES[token.text] !== undefined ||
        MAGNITUDE_SCALES[token.text] !== undefined ||
        MONTHS.includes(token.text)
      )
        continue;
      // A noun immediately followed by another noun is a modifier, not
      // a head — unless what follows is a generic measure of it
      // (`ticket volume reached 200` still counts tickets).
      const after = tokens[index + 1];
      if (
        after !== undefined &&
        !after.numeric &&
        !NOUN_BINDING_STOPWORDS.has(after.text) &&
        !PRECEDING_VERBS.has(after.text) &&
        !GENERIC_MEASURES.has(after.text) &&
        !TRAILING_ADVERBS.has(after.text) &&
        !after.text.endsWith('ly') &&
        /^[\s-]*$/.test(folded.slice(token.end, after.start))
      )
        continue;
      const head = normalizeNoun(token.text);
      if (UNIT_NOUNS.has(head) || head.length <= 1) continue;
      heads.add(head);
      if (token.text === 'team' || token.text === 'group') heads.add('people');
    }
    if (heads.size > 0) analysis.unboundHeads.set(occurrence.value, heads);
  }
  analysis.claims = claimOccurrences(folded, tokens, analysis.phrases);
  // Percent/currency claims bind to subject and occurrence like
  // multiplier/ordinal claims: a supported `40%` for errors does not
  // support `40%` for costs, and one source occurrence does not support
  // two distinct-subject claims. A subjectless source claim stays
  // generic; multiplicity still binds.
  const unitKinds = new Set(['percent', 'usd', 'inr', 'eur', 'gbp', 'jpy']);
  const unitClaims: Array<ClaimOccurrence & { recordIndex: number }> = [];
  for (const [recordIndex, record] of records.entries()) {
    const { occurrence } = record;
    let kind = record.pair !== null && unitKinds.has(record.pair.head) ? record.pair.head : null;
    if (kind === null) {
      // Currency code/word before the quantity (`USD 500 hosting`): the
      // pair head is the following noun, not the currency.
      const before = tokens[occurrence.startToken - 1];
      const normalized = before === undefined ? '' : normalizeNoun(before.text);
      if (before !== undefined && unitKinds.has(normalized) && normalized !== 'percent')
        kind = normalized;
    }
    if (kind === null) continue;
    const preceding = precedingSubject(folded, tokens, occurrence.startToken);
    const following = followingSubject(
      folded,
      tokens,
      record.pair !== null && unitKinds.has(record.pair.head)
        ? record.pair.endToken
        : occurrence.nextToken,
    );
    let subjects =
      preceding.subjects.some((subject) => subject.length > 0) &&
      !(preceding.commaBefore && following.some((subject) => subject.length > 0))
        ? preceding.subjects
        : following;
    if (!subjects.some((subject) => subject.length > 0)) {
      // Elliptical/range restatement inherits the previous same-kind
      // claim's subject (`errors 40% in January, 20% in February`,
      // `cut errors from 40% to 20%`).
      const previous = [...unitClaims].reverse().find((claim) => claim.kind === kind);
      const rangeSecond =
        tokens[occurrence.startToken - 1]?.text === 'to' ||
        tokens[occurrence.startToken - 2]?.text === 'to';
      if (
        previous !== undefined &&
        (record.inherited === true || rangeSecond || preceding.commaBefore)
      )
        subjects = previous.subjects;
    }
    unitClaims.push({
      kind: kind as ClaimOccurrence['kind'],
      value:
        occurrence.bound === undefined
          ? occurrence.value
          : `${occurrence.bound}:${occurrence.value}`,
      detail: record.pair?.detail ?? folded.slice(occurrence.start, occurrence.end),
      subjects,
      recordIndex,
    });
  }
  // A range shares its subject across both ends (`$100 to $200 on
  // hosting`): the end without a stated subject inherits the other end's.
  for (let position = 0; position + 1 < unitClaims.length; position += 1) {
    const first = unitClaims[position]!;
    const second = unitClaims[position + 1]!;
    if (first.kind !== second.kind || second.recordIndex !== first.recordIndex + 1) continue;
    const between = folded.slice(
      records[first.recordIndex]!.occurrence.end,
      records[second.recordIndex]!.occurrence.start,
    );
    if (
      !/^\s*(?:%|[a-z]+)?\s*(?:to|[-\u2013\u2014])\s*[\u20b9$\u20ac\u00a3\u00a5]?\s*$/.test(between)
    )
      continue;
    const firstEmpty = !first.subjects.some((subject) => subject.length > 0);
    const secondEmpty = !second.subjects.some((subject) => subject.length > 0);
    if (firstEmpty && !secondEmpty) first.subjects = second.subjects;
    if (secondEmpty && !firstEmpty) second.subjects = first.subjects;
  }
  for (const claim of unitClaims)
    analysis.claims.push({
      kind: claim.kind,
      value: claim.value,
      detail: claim.detail,
      subjects: claim.subjects,
    });
  return analysis;
}

/** Ordinary resume-bullet openers: capitalisation here is grammar, not a fact. */
const OPENER_VERBS = new Set(
  (
    'built maintained developed designed implemented created wrote tested led managed supported ' +
    'served saved cut ' +
    'handled delivered shipped launched improved reduced increased automated migrated integrated ' +
    'deployed configured monitored debugged fixed resolved reviewed documented trained assisted ' +
    'worked collaborated partnered contributed coordinated organised organized planned analysed ' +
    'analyzed researched evaluated validated verified ensured enabled introduced adopted upgraded ' +
    'refactored optimised optimized streamlined simplified consolidated expanded extended added ' +
    'removed replaced updated operated administered processed prepared presented reported ' +
    'tracked measured audited secured protected backed restored synchronised synchronized connected ' +
    'ranked finished doubled tripled halved quadrupled ' +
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
  // Currency word/symbol forms restate each other (`₹500` supports
  // `Rs 500` and `500 INR`); the abbreviation is not a new entity.
  const currencyAliases: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
    [/₹|\b(?:rupees?|inr|rs)\b/i, ['rs', 'inr', 'rupee', 'rupees']],
    [/\$|\b(?:dollars?|usd)\b/i, ['usd', 'dollar', 'dollars']],
    [/€|\b(?:euros?|eur)\b/i, ['eur', 'euro', 'euros']],
    [/£|\b(?:gbp|sterling)\b/i, ['gbp', 'sterling']],
    [/¥|\b(?:yen|jpy)\b/i, ['jpy', 'yen']],
  ];
  for (const [pattern, aliases] of currencyAliases)
    if (pattern.test(original)) for (const alias of aliases) supported.add(alias);
  // Month forms restate each other the same way (`Jan` supports
  // `January`); the expanded name is not a new entity.
  for (const forms of MONTH_FORMS)
    if (forms.some((form) => supported.has(form))) for (const form of forms) supported.add(form);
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

  const originalQuantities = analyzeQuantities(original, 'source');
  const candidateQuantities = analyzeQuantities(text, 'candidate');
  const originalNumbers = originalQuantities.quantities;
  // Each quantity phrase is judged by claim kind: an expanded magnitude
  // against the source quantities, a multiplier/ordinal/bound against
  // the same claim in the source. Spans of supported phrases also cover
  // their component words/digits below, so `ten thousand` for a source
  // `10,000` is one supported fact, not two invented ones.
  const supportedSpans: Array<readonly [number, number]> = [];
  for (const phrase of candidateQuantities.phrases) {
    const supported =
      phrase.kind === 'quantity'
        ? originalQuantities.quantities.has(phrase.value)
        : phrase.kind === 'multiplier'
          ? originalQuantities.multipliers.has(phrase.value)
          : phrase.kind === 'ordinal'
            ? originalQuantities.ordinals.has(phrase.value)
            : originalQuantities.bounds.has(phrase.value);
    if (supported) supportedSpans.push([phrase.start, phrase.end]);
    else
      findings.push({
        code: phrase.kind === 'quantity' ? 'invented-number' : 'unsupported-claim',
        detail: phrase.detail,
      });
  }

  // Multiplier/ordinal/percent/currency subject binding + multiplicity: a supported
  // value is not a blank cheque. Each candidate claim slot (coordinated
  // subjects expanded) must consume a distinct source slot of the same
  // kind and value whose subject it restates — a dropped/generic
  // subject, a subset (`speed` for `API speed`, `API responses` for
  // `API response speed`), or the same head with modifiers added or
  // dropped (`backend API speed`). A conflicting modifier or head
  // (`dashboard speed`, `API reliability` for `API speed`), a swapped
  // pairing, and a second claim reusing one source occurrence all
  // reject. Same-subject restatement (`API speed 2x, a 2x improvement
  // in API speed`) is one claim, not two.
  type ClaimSlot = { kind: string; value: string; detail: string; subject: string[] };
  const expandClaims = (claims: ClaimOccurrence[]): ClaimSlot[] =>
    claims.flatMap((claim) =>
      claim.subjects.map((subject) => ({
        kind: claim.kind,
        value: claim.value,
        detail: claim.detail,
        subject,
      })),
    );
  const subjectMatches = (candidate: string[], source: string[]): boolean => {
    if (candidate.length === 0 || source.length === 0) return true;
    const candidateSet = new Set(candidate);
    const sourceSet = new Set(source);
    if (candidate.every((word) => sourceSet.has(word))) return true;
    return (
      candidate[candidate.length - 1] === source[source.length - 1] &&
      source.every((word) => candidateSet.has(word))
    );
  };
  const sourceSlots = expandClaims(originalQuantities.claims);
  const sourceSlotKeys = new Set(
    expandClaims(originalQuantities.claims).map((slot) => `${slot.kind}:${slot.value}`),
  );
  let candidateSlots = expandClaims(candidateQuantities.claims).filter((slot) =>
    slot.kind === 'multiplier'
      ? originalQuantities.multipliers.has(slot.value)
      : slot.kind === 'ordinal'
        ? originalQuantities.ordinals.has(slot.value)
        : // Percent/currency: invented values are already reported by
          // noun binding; judge subject/multiplicity only when a source
          // slot of the same kind and value exists. An exact candidate
          // whose only source slot is bounded (`up to 40%` -> `40%`)
          // is judged too: it matches no exact slot and rejects.
          sourceSlotKeys.has(`${slot.kind}:${slot.value}`) ||
          (!slot.value.includes(':') &&
            sourceSlots.some(
              (source) => source.kind === slot.kind && source.value.endsWith(`:${slot.value}`),
            )),
  );
  candidateSlots = candidateSlots.filter(
    (slot, index) =>
      !candidateSlots.some(
        (other, otherIndex) =>
          otherIndex !== index &&
          other.kind === slot.kind &&
          other.value === slot.value &&
          other.subject.length > slot.subject.length &&
          slot.subject.every((word) => other.subject.includes(word)),
      ) &&
      candidateSlots.findIndex(
        (other) =>
          other.kind === slot.kind &&
          other.value === slot.value &&
          other.subject.join(' ') === slot.subject.join(' '),
      ) === index,
  );
  // Specific subjects claim their slots before generic ones can steal
  // them; augmenting-path matching keeps the assignment exact.
  candidateSlots.sort((a, b) => b.subject.length - a.subject.length);
  const slotOwner = new Map<number, number>();
  const assignSlot = (candidateIndex: number, seen: Set<number>): boolean => {
    const slot = candidateSlots[candidateIndex]!;
    for (const [sourceIndex, source] of sourceSlots.entries()) {
      if (seen.has(sourceIndex)) continue;
      if (source.kind !== slot.kind || source.value !== slot.value) continue;
      if (!subjectMatches(slot.subject, source.subject)) continue;
      seen.add(sourceIndex);
      const owner = slotOwner.get(sourceIndex);
      if (owner === undefined || assignSlot(owner, seen)) {
        slotOwner.set(sourceIndex, candidateIndex);
        return true;
      }
    }
    return false;
  };
  for (const [candidateIndex, slot] of candidateSlots.entries()) {
    if (assignSlot(candidateIndex, new Set())) continue;
    const detail =
      slot.subject.length > 0 ? `${slot.detail} (${slot.subject.join(' ')})` : slot.detail;
    if (
      !findings.some((finding) => finding.code === 'unsupported-claim' && finding.detail === detail)
    )
      findings.push({ code: 'unsupported-claim', detail });
  }
  const inSpan = (start: number, spans: ReadonlyArray<readonly [number, number]>) =>
    spans.some(([from, to]) => start >= from && start < to);
  const phraseSpans = candidateQuantities.phrases.map(
    (phrase) => [phrase.start, phrase.end] as const,
  );
  // Bare digits inside a quantity phrase were judged with the phrase
  // (`10` in `10k`/`10x`/`more than 10`); the rest must be supported.
  for (const match of foldDigits(text).matchAll(/\d(?:[\d,]*\d)?(?:\.\d+)?%?/g)) {
    if (inSpan(match.index, phraseSpans)) continue;
    if (!originalNumbers.has(normalizeNumber(match[0])))
      findings.push({ code: 'invented-number', detail: match[0] });
  }
  // Noun binding: a supported value counts only the head noun/unit it
  // counted in the source — modifiers never launder support, and the
  // preceding-noun, elliptical and filler forms are judged alike.
  // Reject a pair when that value counted something else there, or
  // when its head was counted by a different value there (the swap
  // itself). The one escape: a real source occurrence the source
  // leaves unbound may count a head noun standing in the same clause
  // segment near it; a component of a scaled phrase (`10` in `10k`)
  // gets no escape.
  for (const pair of candidateQuantities.pairs) {
    if (!originalNumbers.has(pair.value)) continue;
    // Dropping a bound strengthens the claim (`nearly 100 users` ->
    // `100 users`, `up to 40%` -> `40%`): an exact pair needs an exact
    // source occurrence of the same value counting the same head.
    if (
      pair.bound === undefined &&
      originalQuantities.boundBindings.get(pair.value)?.has(pair.head) === true &&
      originalQuantities.exactBindings.get(pair.value)?.has(pair.head) !== true
    ) {
      if (
        !findings.some(
          (finding) => finding.code === 'unsupported-claim' && finding.detail === pair.detail,
        )
      )
        findings.push({ code: 'unsupported-claim', detail: pair.detail });
      continue;
    }
    const supported = originalQuantities.bindings.get(pair.value);
    if (supported !== undefined && supported.has(pair.head)) continue;
    // A team size restates a counted group of people or engineers,
    // and so does a member/person team (`Led 5-member team`).
    if (
      supported !== undefined &&
      ((pair.head === 'team-size' && (supported.has('people') || supported.has('engineer'))) ||
        (pair.head === 'people' &&
          pair.words.length === 2 &&
          (pair.words[1] === 'team' || pair.words[1] === 'group') &&
          supported.has('engineer')))
    )
      continue;
    // A compound restatement (`5-service migration` for `migration of
    // 5 services`): the modifier word is the counted head in the
    // source and the compound head was its preceding modifier there.
    if (
      pair.words.length >= 2 &&
      supported !== undefined &&
      supported.has(pair.words[0]!) &&
      originalQuantities.modifierBindings.get(pair.value)?.has(pair.head) === true
    )
      continue;
    if (
      (supported === undefined || supported.size === 0) &&
      originalQuantities.occurrenceValues.has(pair.value) &&
      originalQuantities.unboundHeads.get(pair.value)?.has(pair.head) === true
    )
      continue;
    if (
      !findings.some(
        (finding) => finding.code === 'invented-number' && finding.detail === pair.detail,
      )
    )
      findings.push({ code: 'invented-number', detail: pair.detail });
  }
  // A reversed range (`from 200 to 100` for a source `from 100 to
  // 200`) swaps the direction of the claim; both ends binding to the
  // same head does not support it.
  for (const range of candidateQuantities.ranges) {
    const match = /^(.+)->(.+):(.+)$/.exec(range);
    if (match === null) continue;
    const reversed = `${match[2]}->${match[1]}:${match[3]}`;
    if (
      match[1] !== match[2] &&
      originalQuantities.ranges.has(reversed) &&
      !originalQuantities.ranges.has(range)
    )
      findings.push({ code: 'unsupported-claim', detail: range });
  }
  // Subject swap: the same head counted for two subjects at two
  // values (`errors 40%, costs 20%`) does not support exchanging the
  // values (`errors 20%, costs 40%`). Only swap evidence rejects: a
  // subject the source counted at a different value, never a merely
  // reworded or dropped subject.
  for (const tuple of candidateQuantities.subjectTuples) {
    const [value, head, ...subjectParts] = tuple.split(':');
    if (head !== undefined && ['percent', 'usd', 'inr', 'eur', 'gbp', 'jpy'].includes(head))
      continue;
    const subject = subjectParts.join(':');
    if (
      head === 'quantity' &&
      ![...candidateQuantities.ranges].some((r) => r.startsWith(`${value}->`))
    )
      continue;
    const sourceValues = [...originalQuantities.subjectTuples]
      .map((entry) => entry.split(':'))
      .filter((parts) => parts[1] === head && parts.slice(2).join(':') === subject)
      .map((parts) => parts[0]);
    if (sourceValues.length > 0 && !sourceValues.includes(value))
      findings.push({ code: 'unsupported-claim', detail: tuple });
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
    [/₹|\b(?:rupees?|inr|rs)\b/i, 'INR'],
    [/\$|\b(?:dollars?|usd)\b/i, 'USD'],
    [/€|\b(?:euros?|eur)\b/i, 'EUR'],
    [
      /£|\b(?:gbp|sterling)\b|\b(?:saved|earned|cost|paid|spent|revenue|budget|price|salary)\b[^,;]*\bpounds?\b/i,
      'GBP',
    ],
    [/¥|\b(?:yen|jpy)\b/i, 'JPY'],
  ];
  const currenciesIn = (value: string) =>
    new Set(currencyForms.filter(([pattern]) => pattern.test(value)).map(([, code]) => code));
  const supportedCurrencies = currenciesIn(original);
  for (const currency of currenciesIn(text))
    if (!supportedCurrencies.has(currency))
      findings.push({ code: 'unsupported-claim', detail: 'currency' });
  for (const forms of MONTH_FORMS) {
    const stated = forms.find((form) => containsPhrase(text, form));
    if (stated && !forms.some((form) => containsPhrase(original, form)))
      findings.push({ code: 'invented-date', detail: stated });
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
  const foldedText = foldDigits(text).toLowerCase();
  for (const word of [...SPELLED_NUMBERS, ...RELATIVE_TIME, ...KNOWN_TECH]) {
    if (!containsPhrase(text, word) || containsPhrase(original, word)) continue;
    // "three" for a source "3" (and "percent" for a source "%") restates
    // the same fact in other words, it does not invent one.
    const spelledValue = SPELLED_NUMBER_VALUES[word];
    if (spelledValue !== undefined && originalNumbers.has(String(spelledValue))) continue;
    if ((word === 'percent' || word === 'percentage') && /%/.test(original)) continue;
    // `double`/`triple`/`half` restate a supported multiplier claim.
    if (word === 'double' && originalQuantities.multipliers.has('2')) continue;
    if (word === 'triple' && originalQuantities.multipliers.has('3')) continue;
    if (
      word === 'half' &&
      (originalQuantities.multipliers.has('0.5') || originalNumbers.has('0.5'))
    )
      continue;
    if (word === 'quarter' && originalNumbers.has('0.25')) continue;
    // A spelled word inside a supported quantity phrase (`ten` and
    // `thousand` in `ten thousand` for a source `10k`) is covered by
    // that phrase; an occurrence outside one is judged on its own, so
    // a supported phrase cannot smuggle a second invented count.
    if (SPELLED_NUMBERS.includes(word)) {
      const occurrences = foldedText.matchAll(
        new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'g'),
      );
      if ([...occurrences].every((match) => inSpan(match.index, supportedSpans))) continue;
    }
    findings.push({ code: 'unsupported-claim', detail: word });
  }
  for (const claim of UNSUPPORTED_CLAIMS) {
    if (!containsPhrase(text, claim) || containsPhrase(original, claim)) continue;
    // Multiplier and ordinal claims were already judged by value above
    // (`tenfold` for a source `10x`, `first` for a source `1st`).
    if (MULTIPLIER_WORDS[claim] !== undefined || ORDINAL_WORDS[claim] !== undefined) continue;
    const fusedFold = /^([a-z]+)fold$/.exec(claim);
    if (
      fusedFold !== null &&
      (SPELLED_NUMBER_VALUES[fusedFold[1]!] !== undefined ||
        MAGNITUDE_SCALES[fusedFold[1]!] !== undefined)
    )
      continue;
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

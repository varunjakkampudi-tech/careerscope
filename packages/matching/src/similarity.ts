/**
 * 7.14/7.15 deterministic text similarity and hybrid reranking.
 *
 * This is deliberately not an embedding model and makes no AI claim. It is a
 * local TF-IDF cosine scorer over normalized job/candidate text, with a small
 * explicit synonym map for common engineering spellings. That gives the
 * product a measurable semantic-overlap signal today without a provider,
 * paid call, stored vector, or candidate text leaving the process.
 *
 * Hybrid ranking keeps the audited nine-dimension heuristic dominant
 * (75%) and uses similarity only as a bounded rerank signal (25%). Excluded
 * listings are never revived by text overlap: callers pass `excluded` and
 * those entries stay last with their heuristic score unchanged.
 */

export const SIMILARITY_VERSION = 'tfidf-v1';
export const HYBRID_RANKING_VERSION = 'hybrid-v1';
export const HYBRID_WEIGHTS = Object.freeze({ heuristic: 0.75, similarity: 0.25 });

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'in',
  'into',
  'is',
  'it',
  'of',
  'on',
  'or',
  'our',
  'that',
  'the',
  'their',
  'this',
  'to',
  'we',
  'will',
  'with',
  'you',
  'your',
  'role',
  'work',
  'working',
  'team',
  'experience',
  'years',
  'year',
  'strong',
  'good',
  'ability',
  'skills',
]);

const SYNONYMS: Readonly<Record<string, string>> = Object.freeze({
  js: 'javascript',
  ts: 'typescript',
  nodejs: 'node',
  'node.js': 'node',
  reactjs: 'react',
  'react.js': 'react',
  nextjs: 'next',
  'next.js': 'next',
  frontend: 'front-end',
  'front-end': 'front-end',
  backend: 'back-end',
  'back-end': 'back-end',
  fullstack: 'full-stack',
  'full-stack': 'full-stack',
  apis: 'api',
  databases: 'database',
  postgres: 'postgresql',
  k8s: 'kubernetes',
  cicd: 'ci-cd',
  'ci/cd': 'ci-cd',
  ml: 'machine-learning',
  ai: 'artificial-intelligence',
});

/** Normalize text into deterministic content tokens. Unknown words stay as-is. */
export function tokenizeForSimilarity(text: string): string[] {
  const normalized = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/node\.js|react\.js|next\.js|ci\/cd/g, (match) => SYNONYMS[match] ?? match);
  const raw = normalized.match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) ?? [];
  const tokens: string[] = [];
  for (const token of raw) {
    const cleaned = token.replace(/^[.-]+|[.-]+$/g, '');
    if (cleaned.length < 2 || STOP_WORDS.has(cleaned)) continue;
    tokens.push(SYNONYMS[cleaned] ?? cleaned);
  }
  return tokens;
}

export interface SimilarityResult {
  version: typeof SIMILARITY_VERSION;
  /** Cosine similarity in [0, 1]; 0 when either side has no content tokens. */
  score: number;
  /** Highest-contributing shared terms, for explanation only. */
  sharedTerms: string[];
}

function termFrequencies(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return counts;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * TF-IDF cosine similarity of one candidate text against a corpus.
 * IDF is computed from the supplied corpus plus the candidate document, so
 * repeated boilerplate across postings contributes less than distinctive
 * shared skills. Pure and deterministic; no text is retained.
 */
export function similarityScores(candidateText: string, corpus: string[]): SimilarityResult[] {
  const candidateTokens = tokenizeForSimilarity(candidateText);
  const corpusTokens = corpus.map(tokenizeForSimilarity);
  const documents = [candidateTokens, ...corpusTokens];
  const documentFrequency = new Map<string, number>();
  for (const tokens of documents) {
    for (const term of new Set(tokens)) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }
  const idf = (term: string): number =>
    Math.log((documents.length + 1) / ((documentFrequency.get(term) ?? 0) + 1)) + 1;
  const vector = (tokens: string[]): Map<string, number> => {
    const counts = termFrequencies(tokens);
    const result = new Map<string, number>();
    for (const [term, count] of counts) {
      result.set(term, (1 + Math.log(count)) * idf(term));
    }
    return result;
  };
  const candidateVector = vector(candidateTokens);
  const candidateNorm = Math.sqrt(
    [...candidateVector.values()].reduce((sum, value) => sum + value * value, 0),
  );

  return corpusTokens.map((tokens) => {
    const jobVector = vector(tokens);
    const jobNorm = Math.sqrt(
      [...jobVector.values()].reduce((sum, value) => sum + value * value, 0),
    );
    if (candidateNorm === 0 || jobNorm === 0) {
      return { version: SIMILARITY_VERSION, score: 0, sharedTerms: [] };
    }
    const contributions: Array<{ term: string; value: number }> = [];
    let dot = 0;
    for (const [term, candidateValue] of candidateVector) {
      const jobValue = jobVector.get(term);
      if (jobValue === undefined) continue;
      const value = candidateValue * jobValue;
      dot += value;
      contributions.push({ term, value });
    }
    contributions.sort((a, b) => b.value - a.value || a.term.localeCompare(b.term));
    return {
      version: SIMILARITY_VERSION,
      score: round4(Math.min(1, Math.max(0, dot / (candidateNorm * jobNorm)))),
      sharedTerms: contributions.slice(0, 8).map((entry) => entry.term),
    };
  });
}

/** Convenience wrapper for one pair; corpus IDF still applies via a singleton corpus. */
export function textSimilarity(candidateText: string, jobText: string): SimilarityResult {
  return similarityScores(candidateText, [jobText])[0]!;
}

export interface HybridRankInput {
  id: string;
  /** Nine-dimension heuristic score in [0, 1]. */
  heuristicScore: number;
  /** Job title + description text used only for similarity. */
  text: string;
  /** Hard-gated listings stay last and are never revived by overlap. */
  excluded?: boolean;
}

export interface HybridRankResult extends HybridRankInput {
  version: typeof HYBRID_RANKING_VERSION;
  similarity: SimilarityResult;
  hybridScore: number;
}

/**
 * Rerank a result list with the bounded hybrid blend. Input order is the
 * final tie-breaker after score and id, so equal inputs always produce the
 * same output order.
 */
export function hybridRank(candidateText: string, entries: HybridRankInput[]): HybridRankResult[] {
  const similarities = similarityScores(
    candidateText,
    entries.map((entry) => entry.text),
  );
  return entries
    .map((entry, index) => {
      // NaN is unknown evidence, not a rankable score: Math.min/max would
      // propagate it into hybridScore and make the comparator inconsistent.
      const heuristic = Number.isNaN(entry.heuristicScore)
        ? 0
        : Math.min(1, Math.max(0, entry.heuristicScore));
      const similarity = similarities[index]!;
      return {
        ...entry,
        heuristicScore: heuristic,
        version: HYBRID_RANKING_VERSION as typeof HYBRID_RANKING_VERSION,
        similarity,
        hybridScore: entry.excluded
          ? heuristic
          : round4(
              HYBRID_WEIGHTS.heuristic * heuristic + HYBRID_WEIGHTS.similarity * similarity.score,
            ),
        index,
      };
    })
    .sort((a, b) => {
      if (Boolean(a.excluded) !== Boolean(b.excluded)) return a.excluded ? 1 : -1;
      return b.hybridScore - a.hybridScore || a.id.localeCompare(b.id) || a.index - b.index;
    })
    .map(({ index: _index, ...entry }) => entry);
}

/**
 * Candidate text for hybrid ordering (7.15): skills and target titles
 * only. Name, contact details, location and raw resume text never enter
 * the similarity input, so identity cannot move a listing up or down.
 */
export function candidateRankingText(candidate: {
  skills: string[];
  recentSkills?: string[];
  titles: string[];
}): string {
  return [...candidate.titles, ...candidate.skills, ...(candidate.recentSkills ?? [])].join(' ');
}

export interface HybridRankedMatch {
  score: number;
  excludedReason: string | null;
  ranking: {
    version: string;
    hybridScore: number;
    similarityScore: number;
    sharedTerms: string[];
  } | null;
}

/**
 * Order scored jobs with the hybrid blend and stamp each match with its
 * ranking evidence. The headline match score is left untouched — hybrid
 * ordering only decides position in the list — and hard-excluded
 * listings stay last with hybridScore equal to their (zero) score.
 * Entries without a match keep their relative order after scored ones.
 */
export function applyHybridRanking<
  T extends { id: string; text: string; match: HybridRankedMatch | null },
>(candidateText: string, entries: T[]): T[] {
  const scored = entries.filter(
    (entry): entry is T & { match: HybridRankedMatch } => entry.match !== null,
  );
  const unscored = entries.filter((entry) => entry.match === null);
  // Position ids (zero-padded) keep duplicate listing ids from collapsing
  // and make the final tie-break the original list order.
  const ranked = hybridRank(
    candidateText,
    scored.map((entry, index) => ({
      id: String(index).padStart(8, '0'),
      heuristicScore: entry.match.score,
      text: entry.text,
      excluded: entry.match.excludedReason !== null,
    })),
  );
  const ordered = ranked.map((result) => {
    const entry = scored[Number(result.id)]!;
    return {
      ...entry,
      match: {
        ...entry.match,
        ranking: {
          version: result.version,
          hybridScore: result.hybridScore,
          similarityScore: result.similarity.score,
          sharedTerms: result.similarity.sharedTerms,
        },
      },
    };
  });
  return [...ordered, ...unscored];
}

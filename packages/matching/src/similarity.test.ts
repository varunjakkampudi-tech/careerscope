/**
 * 7.14/7.15 evaluation: hand-labelled synthetic postings (no provider data).
 * Similarity must rank same-craft text above other-craft text, synonyms must
 * match, boilerplate must not dominate, and hybrid reranking must stay
 * bounded by the heuristic and never revive excluded listings. These are
 * regression floors, not live relevance proof while providers are gated.
 */
import { describe, expect, it } from 'vitest';
import {
  applyHybridRanking,
  candidateRankingText,
  HYBRID_WEIGHTS,
  hybridRank,
  similarityScores,
  textSimilarity,
  tokenizeForSimilarity,
  type HybridRankedMatch,
} from './similarity.js';

const CANDIDATE =
  'Front-end engineer building React and TypeScript interfaces with Redux, GraphQL, Jest and accessible CSS.';

describe('7.14 deterministic text similarity', () => {
  it('normalizes synonyms and drops stop words', () => {
    expect(tokenizeForSimilarity('JS, TS and Node.js APIs for the team')).toEqual([
      'javascript',
      'typescript',
      'node',
      'api',
    ]);
  });

  it('scores identical content highest and unrelated content near zero', () => {
    expect(textSimilarity(CANDIDATE, CANDIDATE).score).toBeGreaterThan(0.95);
    expect(
      textSimilarity(CANDIDATE, 'Warehouse forklift pallet inventory loading dispatch').score,
    ).toBe(0);
    expect(textSimilarity('', CANDIDATE)).toEqual({
      version: 'tfidf-v1',
      score: 0,
      sharedTerms: [],
    });
  });

  it('ranks labelled same-craft postings above other crafts (AUC floor)', () => {
    const relevant = [
      'React TypeScript front-end interfaces, Redux state, GraphQL data, Jest tests, accessible CSS',
      'Front-end engineer: JavaScript, React components, CSS layouts, GraphQL, testing with Jest',
      'Build TypeScript web interfaces in React with Redux and accessible design systems',
    ];
    const irrelevant = [
      'Backend Node PostgreSQL Redis Kafka Docker services and database migrations',
      'Data pipelines with Python Spark Airflow warehouses and batch orchestration',
      'Android Kotlin mobile applications, Gradle builds and Play Store releases',
    ];
    const scores = similarityScores(CANDIDATE, [...relevant, ...irrelevant]).map((r) => r.score);
    let wins = 0;
    for (const good of scores.slice(0, 3)) {
      for (const bad of scores.slice(3)) wins += good > bad ? 1 : good === bad ? 0.5 : 0;
    }
    expect(wins / 9).toBeGreaterThanOrEqual(0.9);
    expect(Math.min(...scores.slice(0, 3))).toBeGreaterThan(Math.max(...scores.slice(3)));
  });

  it('matches spelled-out compound forms to their abbreviations', () => {
    // Regression: the synonym map alone only bridged the abbreviated
    // spelling, so these pairs shared no content term at all.
    const pairs: Array<[string, string]> = [
      ['Frontend engineer', 'Front end engineer'],
      ['Fullstack developer', 'Full stack developer'],
      ['ML engineer', 'Machine learning engineer'],
      ['AI engineer', 'Artificial intelligence engineer'],
      ['CI/CD pipelines', 'CI CD pipelines'],
      ['.NET developer', 'Dotnet developer'],
      ['Golang services', 'Go services'],
      ['RESTful APIs', 'REST API'],
    ];
    for (const [left, right] of pairs) {
      expect(tokenizeForSimilarity(left), `${left} vs ${right}`).toEqual(
        tokenizeForSimilarity(right),
      );
      expect(textSimilarity(left, right).score).toBe(1);
    }
  });

  it('matches hyphenated compounds to their spaced spelling', () => {
    expect(tokenizeForSimilarity('data-engineer python')).toEqual(
      tokenizeForSimilarity('data engineer python'),
    );
    // Canonical compounds stay joined for explanation.
    expect(tokenizeForSimilarity('machine learning')).toEqual(['machine-learning']);
  });

  it('down-weights boilerplate repeated across the corpus', () => {
    const boilerplate = 'apply now equal opportunity employer benefits health insurance';
    const [relevant, boilerplateOnly] = similarityScores(`React TypeScript ${boilerplate}`, [
      `React TypeScript interfaces ${boilerplate}`,
      `Java Spring services ${boilerplate}`,
      `Python Django APIs ${boilerplate}`,
    ]);
    expect(relevant!.score).toBeGreaterThan(boilerplateOnly!.score);
    // Distinctive shared skills explain the match ahead of boilerplate.
    expect(relevant!.sharedTerms.slice(0, 2)).toEqual(
      expect.arrayContaining(['react', 'typescript']),
    );
  });

  it('explains overlap with shared terms and is deterministic', () => {
    const first = textSimilarity(CANDIDATE, 'React and GraphQL front-end role');
    expect(first.sharedTerms).toContain('react');
    expect(first.sharedTerms).toContain('graphql');
    expect(textSimilarity(CANDIDATE, 'React and GraphQL front-end role')).toEqual(first);
  });
});

describe('7.15 hybrid ranking', () => {
  it('keeps weights bounded and summing to one', () => {
    expect(HYBRID_WEIGHTS.heuristic + HYBRID_WEIGHTS.similarity).toBe(1);
    expect(HYBRID_WEIGHTS.heuristic).toBeGreaterThan(HYBRID_WEIGHTS.similarity);
  });

  it('lets similarity break near-ties but not overturn a clear heuristic gap', () => {
    const ranked = hybridRank(CANDIDATE, [
      { id: 'near-irrelevant', heuristicScore: 0.62, text: 'Node PostgreSQL Kafka backend' },
      { id: 'near-relevant', heuristicScore: 0.6, text: CANDIDATE },
      { id: 'clear-winner', heuristicScore: 0.95, text: 'Node PostgreSQL Kafka backend' },
    ]);
    expect(ranked.map((entry) => entry.id)).toEqual([
      'clear-winner',
      'near-relevant',
      'near-irrelevant',
    ]);
  });

  it('never revives excluded listings and breaks ties deterministically', () => {
    const ranked = hybridRank(CANDIDATE, [
      { id: 'excluded', heuristicScore: 0, text: CANDIDATE, excluded: true },
      { id: 'b', heuristicScore: 0.5, text: 'unrelated words here' },
      { id: 'a', heuristicScore: 0.5, text: 'unrelated words here' },
    ]);
    expect(ranked.map((entry) => entry.id)).toEqual(['a', 'b', 'excluded']);
    expect(ranked[2]!.hybridScore).toBe(0);
  });

  it('clamps out-of-range heuristic scores instead of amplifying them', () => {
    const [entry] = hybridRank(CANDIDATE, [
      { id: 'x', heuristicScore: 4, text: 'unrelated words here' },
    ]);
    expect(entry!.heuristicScore).toBe(1);
    expect(entry!.hybridScore).toBeLessThanOrEqual(1);
  });
});

describe('7.15 hybrid ordering applied to stored matches', () => {
  const match = (score: number, excludedReason: string | null = null): HybridRankedMatch => ({
    score,
    excludedReason,
    ranking: null,
  });

  it('stamps ranking evidence, keeps headline scores and puts excluded last', () => {
    const ordered = applyHybridRanking(
      candidateRankingText({
        skills: ['React', 'TypeScript'],
        recentSkills: ['GraphQL'],
        titles: ['Front-end engineer'],
      }),
      [
        {
          id: 'excluded',
          text: 'React TypeScript GraphQL front-end',
          match: match(0, 'Excluded keyword'),
        },
        { id: 'near-irrelevant', text: 'Node PostgreSQL Kafka backend', match: match(0.62) },
        {
          id: 'near-relevant',
          text: 'React TypeScript GraphQL front-end interfaces',
          match: match(0.6),
        },
        { id: 'unscored', text: 'React', match: null },
      ],
    );
    expect(ordered.map((entry) => entry.id)).toEqual([
      'near-relevant',
      'near-irrelevant',
      'excluded',
      'unscored',
    ]);
    expect(ordered[0]!.match!.score).toBe(0.6);
    expect(ordered[0]!.match!.ranking!.version).toBe('hybrid-v1');
    expect(ordered[0]!.match!.ranking!.sharedTerms).toContain('react');
    expect(ordered[2]!.match!.ranking!.hybridScore).toBe(0);
    expect(ordered[3]!.match).toBeNull();
  });

  it('candidate ranking text carries skills and titles only', () => {
    const text = candidateRankingText({
      skills: ['React'],
      titles: ['Front-end engineer'],
    });
    expect(text).toBe('Front-end engineer React');
  });
});

describe('hybrid ranking invalid scores', () => {
  it('treats NaN heuristic as zero instead of poisoning order and stored evidence', () => {
    const ranked = hybridRank(CANDIDATE, [
      { id: 'nan', heuristicScore: Number.NaN, text: CANDIDATE },
      { id: 'real', heuristicScore: 0.5, text: 'unrelated words here' },
    ]);
    expect(ranked[0]!.id).toBe('real');
    expect(ranked[1]!.heuristicScore).toBe(0);
    expect(Number.isFinite(ranked[1]!.hybridScore)).toBe(true);
  });
});

describe('stage 7 tokenizer regressions', () => {
  it('keeps single-letter languages R and C as content tokens', () => {
    expect(tokenizeForSimilarity('R')).toEqual(['r']);
    expect(tokenizeForSimilarity('C')).toEqual(['c']);
    expect(textSimilarity('R developer', 'Python developer').score).toBeLessThan(
      textSimilarity('R developer', 'R developer').score,
    );
    expect(textSimilarity('C', 'C').score).toBe(1);
  });

  it('matches C++/C#/ASP.NET spellings and underscore compounds', () => {
    const pairs: Array<[string, string]> = [
      ['C++ developer', 'cpp developer'],
      ['C++ developer', 'C plus plus developer'],
      ['C# developer', 'csharp developer'],
      ['C# developer', 'C sharp developer'],
      ['machine_learning engineer', 'machine learning engineer'],
      ['front_end engineer', 'front-end engineer'],
      ['front_end engineer', 'frontend engineer'],
    ];
    for (const [left, right] of pairs) {
      expect(tokenizeForSimilarity(left), `${left} vs ${right}`).toEqual(
        tokenizeForSimilarity(right),
      );
      expect(textSimilarity(left, right).score).toBe(1);
    }
    // ASP.NET is a .NET stack: overlap, not zero and not identity.
    expect(textSimilarity('ASP.NET developer', '.NET developer').score).toBeGreaterThan(0);
    expect(textSimilarity('ASP.NET', 'dotnet').score).toBeGreaterThan(0);
    // The undotted spelling gets the same .NET bridge.
    expect(textSimilarity('aspnet', 'dotnet').score).toBeGreaterThan(0);
    expect(textSimilarity('.NET', 'aspnet developer').score).toBeGreaterThan(0);
  });
});

describe('negated mentions are not shared terms', () => {
  it('a posting that negates a skill shares no term for it', () => {
    const result = textSimilarity(
      'React TypeScript',
      'No React required. We do not use TypeScript.',
    );
    expect(result.sharedTerms).toEqual([]);
    expect(result.score).toBe(0);
  });
  it('negation binds to its own clause only', () => {
    expect(
      tokenizeForSimilarity('React is not required, Node.js and TypeScript are essential'),
    ).toEqual(expect.arrayContaining(['node', 'typescript']));
    expect(
      tokenizeForSimilarity('React is not required, Node.js and TypeScript are essential'),
    ).not.toContain('react');
    expect(
      tokenizeForSimilarity('No React or Angular required; Python is essential'),
    ).not.toContain('angular');
    expect(tokenizeForSimilarity('No React or Angular required; Python is essential')).toContain(
      'python',
    );
  });
  it('a later unnegated mention still counts, and affirming pairs do not negate', () => {
    expect(
      textSimilarity('React', 'No React framework is mandated, but React experience helps.')
        .sharedTerms,
    ).toContain('react');
    expect(tokenizeForSimilarity('Not only React but also TypeScript')).toContain('react');
  });
});

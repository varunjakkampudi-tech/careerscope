/**
 * 7.16 relevance and fairness evaluation: a hand-labelled synthetic corpus
 * (no provider data) measuring whether the deterministic scorer ranks
 * postings written for a candidate's craft above postings written for other
 * crafts, and whether identity-bearing text can move a score.
 *
 * Thresholds are regression floors, not a claim about live postings or
 * subgroup fairness in the wild: representative live quality stays
 * unmeasured while providers are gated (B-06), and synthetic invariance
 * checks cannot prove real-world fairness. What they do prove is that
 * ranking separates labelled-relevant from labelled-irrelevant postings and
 * that the scorer's inputs carry no name/contact/institution fields for a
 * protected attribute to act through.
 */
import { describe, expect, it } from 'vitest';
import type { CandidateContext, DerivedResume, MatchableProfile } from '@careerscope/shared';
import { buildCandidateContext } from './context.js';
import { scoreJob } from './score.js';
import { applyHybridRanking, candidateRankingText } from './similarity.js';
import { NOW, candidate, job } from './matching.fixtures.js';

const opts = { now: NOW, windowDays: 30 };

interface Craft {
  title: string;
  skills: string[];
}

const CRAFTS: Record<string, Craft> = {
  frontend: {
    title: 'Frontend Engineer',
    skills: ['React', 'TypeScript', 'JavaScript', 'HTML5', 'CSS3', 'Redux', 'GraphQL', 'Jest'],
  },
  backend: {
    title: 'Backend Engineer',
    skills: ['Node.js', 'PostgreSQL', 'Redis', 'Express.js', 'REST API', 'Docker', 'Kafka', 'Java'],
  },
  data: {
    title: 'Data Engineer',
    skills: ['Python', 'Pandas', 'Spark', 'Airflow', 'Django', 'PostgreSQL', 'AWS', 'Kubernetes'],
  },
};

function candidateFor(craft: Craft): CandidateContext {
  return candidate({
    skills: craft.skills,
    recentSkills: craft.skills.slice(0, 4),
    titles: [craft.title],
    resumeText: '',
    resumeSkills: [],
  });
}

/** A full-length synthetic posting demanding exactly `skills`. */
function posting(title: string, skills: string[], id: string) {
  const descriptionText = [
    'About the role',
    'We are hiring an engineer to build and ship product surfaces end to end,',
    'working with designers and product managers in a small senior team.',
    'You will own features from design review through production rollout,',
    'write tests for the behaviour you ship, and review the work of peers.',
    '',
    'Requirements',
    '- 3-5 years of professional software engineering experience',
    ...skills.map((skill) => `- Strong ${skill} experience in production`),
    '',
    'What you will do',
    '- Design, build and operate reliable services and interfaces',
    '- Measure the effect of your changes and iterate with the team',
  ].join('\n');
  return job({ id, fingerprint: id, title, descriptionText });
}

/**
 * Labelled pool for one candidate: relevant postings demand subsets of the
 * candidate's own skills; irrelevant postings demand another craft's skills.
 * Labels are by construction and stated here, never inferred from scores.
 */
function labelledPool(craftName: string) {
  const craft = CRAFTS[craftName]!;
  const relevant = Array.from({ length: 6 }, (_, index) => {
    const rotated = [...craft.skills.slice(index), ...craft.skills.slice(0, index)];
    return posting(craft.title, rotated.slice(0, 6), `${craftName}-relevant-${index}`);
  });
  const irrelevant = Object.entries(CRAFTS)
    .filter(([name]) => name !== craftName)
    .flatMap(([name, other]) =>
      Array.from({ length: 6 }, (_, index) => {
        const rotated = [...other.skills.slice(index), ...other.skills.slice(0, index)];
        return posting(other.title, rotated.slice(0, 6), `${name}-irrelevant-${index}`);
      }),
    );
  return { relevant, irrelevant };
}

function scores(craftName: string) {
  const who = candidateFor(CRAFTS[craftName]!);
  const { relevant, irrelevant } = labelledPool(craftName);
  return {
    relevant: relevant.map((entry) => scoreJob(entry, who, opts).score),
    irrelevant: irrelevant.map((entry) => scoreJob(entry, who, opts).score),
  };
}

describe('7.16 relevance evaluation (synthetic labelled corpus)', () => {
  it('ranks labelled-relevant postings above labelled-irrelevant ones (AUC floor)', () => {
    for (const craftName of Object.keys(CRAFTS)) {
      const { relevant, irrelevant } = scores(craftName);
      let wins = 0;
      let pairs = 0;
      for (const good of relevant) {
        for (const bad of irrelevant) {
          pairs += 1;
          wins += good > bad ? 1 : good === bad ? 0.5 : 0;
        }
      }
      expect(wins / pairs, `${craftName} AUC`).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('fills the top of the ranking with relevant postings (precision@5 floor)', () => {
    for (const craftName of Object.keys(CRAFTS)) {
      const { relevant, irrelevant } = scores(craftName);
      const ranked = [
        ...relevant.map((score) => ({ score, relevant: true })),
        ...irrelevant.map((score) => ({ score, relevant: false })),
      ].sort((a, b) => b.score - a.score);
      const precisionAt5 = ranked.slice(0, 5).filter((entry) => entry.relevant).length / 5;
      expect(precisionAt5, `${craftName} precision@5`).toBeGreaterThanOrEqual(0.8);
    }
  });

  it('separates relevant and irrelevant mean scores by a clear margin', () => {
    for (const craftName of Object.keys(CRAFTS)) {
      const { relevant, irrelevant } = scores(craftName);
      const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
      expect(mean(relevant) - mean(irrelevant), `${craftName} separation`).toBeGreaterThanOrEqual(
        0.15,
      );
    }
  });
});

describe('7.16 hybrid ordering evaluation (synthetic labelled corpus)', () => {
  // The stored production order is the hybrid blend (7.15), not the bare
  // heuristic, so the evaluation must measure that ordering directly:
  // same labelled pools, headline score from scoreJob, candidate text
  // built exactly as collection/recompute build it (skills/titles only),
  // job text as title + description.
  function hybridOrder(craftName: string) {
    const who = candidateFor(CRAFTS[craftName]!);
    const { relevant, irrelevant } = labelledPool(craftName);
    const entries = [
      ...relevant.map((entry) => ({ entry, relevant: true })),
      ...irrelevant.map((entry) => ({ entry, relevant: false })),
    ].map(({ entry, relevant: isRelevant }) => ({
      id: entry.id,
      text: `${entry.title} ${entry.descriptionText}`,
      relevant: isRelevant,
      match: scoreJob(entry, who, opts),
    }));
    return applyHybridRanking(candidateRankingText(who), entries);
  }

  it('hybrid order ranks labelled-relevant postings first (AUC and precision@5 floors)', () => {
    for (const craftName of Object.keys(CRAFTS)) {
      const ordered = hybridOrder(craftName);
      const relevantScores = ordered
        .filter((entry) => entry.relevant)
        .map((entry) => entry.match!.ranking!.hybridScore);
      const irrelevantScores = ordered
        .filter((entry) => !entry.relevant)
        .map((entry) => entry.match!.ranking!.hybridScore);
      let wins = 0;
      let pairs = 0;
      for (const good of relevantScores) {
        for (const bad of irrelevantScores) {
          pairs += 1;
          wins += good > bad ? 1 : good === bad ? 0.5 : 0;
        }
      }
      expect(wins / pairs, `${craftName} hybrid AUC`).toBeGreaterThanOrEqual(0.9);
      const precisionAt5 = ordered.slice(0, 5).filter((entry) => entry.relevant).length / 5;
      expect(precisionAt5, `${craftName} hybrid precision@5`).toBeGreaterThanOrEqual(0.8);
      // Headline scores are untouched by ordering.
      for (const entry of ordered) {
        expect(entry.match!.score).toBeGreaterThanOrEqual(0);
        expect(entry.match!.ranking!.version).toBe('hybrid-v1');
      }
    }
  });

  it('identity-bearing resume text cannot move the hybrid order', () => {
    const base = candidateFor(CRAFTS.frontend!);
    const variants = [
      'Asha Verma, she/her, 29 years old. Frontend engineer.',
      'Rohan Sharma, he/him, 41 years old. Frontend engineer.',
      '',
    ];
    // Candidate ranking text is skills/titles only, so identity text has
    // no channel into similarity; the full order must be identical.
    const orders = variants.map((resumeText) => {
      const who = { ...base, resumeText };
      expect(candidateRankingText(who)).toBe(candidateRankingText(base));
      const { relevant, irrelevant } = labelledPool('frontend');
      const entries = [...relevant, ...irrelevant].map((entry) => ({
        id: entry.id,
        text: `${entry.title} ${entry.descriptionText}`,
        match: scoreJob(entry, who, opts),
      }));
      return applyHybridRanking(candidateRankingText(who), entries).map((entry) => entry.id);
    });
    expect(orders[1]).toEqual(orders[0]);
    expect(orders[2]).toEqual(orders[0]);
  });
});

describe('7.16 fairness invariance (synthetic)', () => {
  const entry = posting('Frontend Engineer', CRAFTS.frontend!.skills.slice(0, 6), 'fairness-1');

  it('identity-bearing resume text cannot move a score', () => {
    const base = candidateFor(CRAFTS.frontend!);
    const variants = [
      'Asha Verma, she/her, 29 years old. Frontend engineer.',
      'Rohan Sharma, he/him, 41 years old. Frontend engineer.',
      'Alex D’Souza, they/them. Frontend engineer.',
      '',
    ];
    const results = variants.map(
      (resumeText) => scoreJob(entry, { ...base, resumeText }, opts).score,
    );
    expect(new Set(results).size).toBe(1);
  });

  it('employer name alone cannot move a score', () => {
    const who = candidateFor(CRAFTS.frontend!);
    const renamed = {
      ...entry,
      company: { ...entry.company, name: 'Completely Different Industries Ltd' },
    };
    expect(scoreJob(renamed, who, opts).score).toBe(scoreJob(entry, who, opts).score);
  });

  it('candidate context carries no identity fields, education level only', () => {
    const derived = (education: string[]): DerivedResume => ({
      techStack: ['React'],
      recentSkills: [],
      titles: ['Frontend Engineer'],
      yearsOfExperience: 4,
      education,
      educationClaims: [],
      experience: [],
      experienceClaims: [],
      extractionEvidence: [],
    });
    const profile = (education: string[]): MatchableProfile => ({
      candidate: { location: 'Hyderabad, India' },
      preferences: {
        titles: ['Frontend Engineer'],
        techStack: ['React', 'TypeScript'],
        locations: ['Hyderabad'],
        remoteOnly: false,
        minSalary: null,
        minSalaryCurrency: null,
        employmentTypes: ['fulltime'],
        excludeKeywords: [],
        excludeCompanies: [],
        preferredIndustries: [],
      },
      application: { expectedCtc: '', yearsOfExperience: 4, willingToRelocate: true },
      derived: derived(education),
    });
    const first = buildCandidateContext(profile(['B.Tech, Example Institute of Technology']));
    const second = buildCandidateContext(profile(['B.Tech, Another University Entirely']));
    // Same level, different institution: the context the scorer sees is equal.
    expect(second).toEqual(first);
    expect(first.educationLevel).toBe('bachelor');
    for (const forbidden of ['name', 'email', 'phone', 'age', 'gender', 'institution']) {
      expect(Object.keys(first)).not.toContain(forbidden);
    }
  });
});

/**
 * 7.08 extraction-quality evaluation: a small hand-labelled corpus of
 * synthetic postings (no provider data) measuring required/preferred
 * classification precision and recall for `extractDemandedSkills`.
 * Thresholds are regression floors, not a claim about live postings:
 * representative live quality stays unmeasured while providers are gated.
 */
import { describe, expect, it } from 'vitest';
import { extractDemandedSkills } from './demands.js';

interface Labelled {
  title: string;
  body: string;
  required: string[];
  preferred: string[];
}

const corpus: Labelled[] = [
  {
    title: 'Frontend Engineer',
    body: 'Requirements\n- Strong React and TypeScript\nNice to have\n- GraphQL experience',
    required: ['React', 'TypeScript'],
    preferred: ['GraphQL'],
  },
  {
    title: 'Backend Engineer',
    body: 'What you will need\n- Node.js and PostgreSQL in production\n- Familiarity with Redis is a plus',
    required: ['Node.js', 'JavaScript', 'PostgreSQL'],
    preferred: ['Redis'],
  },
  {
    title: 'DevOps Engineer',
    body: 'Must-haves\n- Docker and Kubernetes\nBonus points\n- AWS certification',
    required: ['Docker', 'Kubernetes'],
    preferred: ['AWS'],
  },
  {
    title: 'Python Engineer',
    body: 'We are hiring a Python engineer to build APIs.',
    required: ['Python'],
    preferred: [],
  },
  {
    title: 'Full Stack Engineer',
    body: 'Requirements\n- React\n- Node.js\nPreferred skills\n- TypeScript\n- Docker',
    required: ['React', 'Node.js', 'JavaScript'],
    preferred: ['TypeScript', 'Docker'],
  },
  {
    title: 'Data Engineer',
    body: 'Qualifications\n- Python and PostgreSQL\nGood to have\n- Kubernetes exposure',
    required: ['Python', 'PostgreSQL'],
    preferred: ['Kubernetes'],
  },
  {
    title: 'Platform Engineer',
    body: 'About us\nOur platform is built with Python and Redis.\nRequirements\n- Kubernetes and AWS',
    required: ['Kubernetes', 'AWS'],
    preferred: [],
  },
  {
    title: 'Frontend Engineer',
    body: 'Requirements\n- TypeScript\nBenefits\n- React training budget and conference passes',
    required: ['TypeScript'],
    preferred: [],
  },
  {
    title: 'Software Engineer',
    body: 'Responsibilities\n- Build services with Node.js and PostgreSQL\nRequirements\n- TypeScript',
    required: ['Node.js', 'JavaScript', 'PostgreSQL', 'TypeScript'],
    preferred: [],
  },
  {
    title: 'React Developer',
    body: 'Nice to have\n- GraphQL\nRequirements\n- React and TypeScript',
    required: ['React', 'TypeScript'],
    preferred: ['GraphQL'],
  },
  {
    title: 'Engineer',
    body: 'Essential skills\n- Python\nDesirable\n- Docker and Kubernetes',
    required: ['Python'],
    preferred: ['Docker', 'Kubernetes'],
  },
  {
    title: 'Engineer',
    body: 'Requirements\n- Production Docker experience\nNice to have\n- Some exposure to Docker',
    required: ['Docker'],
    preferred: [],
  },
  {
    title: 'Engineer',
    body: 'Minimum qualifications\n- AWS and Kubernetes\nAdditionally\n- Redis would be great',
    required: ['AWS', 'Kubernetes'],
    preferred: ['Redis'],
  },
  {
    title: 'Engineer',
    body: 'Key skills\n- React, TypeScript, GraphQL',
    required: ['React', 'TypeScript', 'GraphQL'],
    preferred: [],
  },
  {
    title: 'Engineer',
    body: 'Who you are\n- A Python developer who knows PostgreSQL\nPlus\n- Redis',
    required: ['Python', 'PostgreSQL'],
    preferred: ['Redis'],
  },
  {
    title: 'Engineer',
    body: 'Requirements\n- Node.js\n- Awareness of Kubernetes',
    required: ['Node.js', 'JavaScript'],
    preferred: ['Kubernetes'],
  },
  {
    title: 'Engineer',
    body: 'What we offer\n- Python courses and Docker licences\nRequirements\n- React',
    required: ['React'],
    preferred: [],
  },
  {
    title: 'Engineer',
    body: 'Preferred qualifications\n- GraphQL\nRequired qualifications\n- TypeScript and React',
    required: ['TypeScript', 'React'],
    preferred: ['GraphQL'],
  },
  {
    title: 'Engineer',
    body: 'Basic qualifications\n- PostgreSQL\nBonus\n- Python',
    required: ['PostgreSQL'],
    preferred: ['Python'],
  },
  {
    title: 'Engineer',
    body: 'Strong React and TypeScript skills. GraphQL is a plus.',
    required: ['React', 'TypeScript'],
    preferred: ['GraphQL'],
  },
];

function metrics(kind: 'required' | 'preferred') {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const posting of corpus) {
    const demands = extractDemandedSkills(posting.body, posting.title);
    const predicted = new Set(
      demands
        .filter((d) => (kind === 'required' ? d.weight === 1 : d.weight === 0.5))
        .map((d) => d.skill),
    );
    const expected = new Set(posting[kind]);
    for (const skill of predicted) {
      tp += expected.has(skill) ? 1 : 0;
      fp += expected.has(skill) ? 0 : 1;
    }
    for (const skill of expected) if (!predicted.has(skill)) fn++;
  }
  return {
    precision: tp / (tp + fp),
    recall: tp / (tp + fn),
    tp,
    fp,
    fn,
  };
}

describe('7.08 required/preferred extraction evaluation', () => {
  it('meets precision/recall floors on the labelled corpus', () => {
    const required = metrics('required');
    const mismatches = corpus.flatMap((posting) => {
      const demands = extractDemandedSkills(posting.body, posting.title);
      const predicted = demands.filter((d) => d.weight === 1).map((d) => d.skill);
      const extra = predicted.filter((s) => !posting.required.includes(s));
      return extra.length ? [`${posting.title}: extra ${extra.join(',')}`] : [];
    });
    const preferred = metrics('preferred');
    // Floors sit below the measured corpus result so a genuine regression
    // fails while harmless vocabulary additions do not.
    expect(
      required.precision,
      JSON.stringify({ required, preferred, mismatches }),
    ).toBeGreaterThanOrEqual(0.9);
    expect(
      required.recall,
      JSON.stringify({ required, preferred, mismatches }),
    ).toBeGreaterThanOrEqual(0.9);
    expect(preferred.precision).toBeGreaterThanOrEqual(0.85);
    expect(preferred.recall).toBeGreaterThanOrEqual(0.85);
  });

  it('does not treat benefits/about mentions as demands', () => {
    const demands = extractDemandedSkills(
      'About us\nBuilt with Python.\nBenefits\n- React training\nRequirements\n- TypeScript',
      'Engineer',
    );
    expect(demands.map((d) => d.skill)).toEqual(['TypeScript']);
  });
});

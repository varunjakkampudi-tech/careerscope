import { describe, expect, it } from 'vitest';
import {
  detectEmploymentType,
  detectRemote,
  detectWorkMode,
  extractDemandedSkills,
  extractDemands,
  extractYears,
} from './demands.js';
import { JAVA_HEAVY_JD, NEAR_EXACT_JD } from './matching.fixtures.js';

function weightOf(demands: { skill: string; weight: number }[], skill: string): number | undefined {
  return demands.find((d) => d.skill === skill)?.weight;
}

describe('extractDemandedSkills', () => {
  it('weights a required skill above a nice-to-have', () => {
    const demands = extractDemandedSkills(NEAR_EXACT_JD, 'Full Stack Software Engineer');
    expect(weightOf(demands, 'React')).toBe(1);
    expect(weightOf(demands, 'TypeScript')).toBe(1);
    expect(weightOf(demands, 'GraphQL')).toBe(0.5);
    expect(weightOf(demands, 'Web3.js')).toBe(0.5);
  });

  it('demotes a skill softened inline even inside a required block', () => {
    const jd = [
      'Requirements',
      '- Strong React and TypeScript',
      '- Familiarity with Kubernetes is a plus',
    ].join('\n');
    const demands = extractDemandedSkills(jd, 'Frontend Engineer');
    expect(weightOf(demands, 'React')).toBe(1);
    expect(weightOf(demands, 'Kubernetes')).toBe(0.5);
  });

  it('keeps the higher weight when a skill is asked for twice', () => {
    const jd = [
      'Nice to have',
      '- Some exposure to Docker',
      'Requirements',
      '- Production Docker experience',
    ].join('\n');
    expect(weightOf(extractDemandedSkills(jd, 'DevOps Engineer'), 'Docker')).toBe(1);
  });

  it('treats the title as a hard requirement', () => {
    // The description never says React; the title does, and that is the firmest
    // statement of intent a posting makes.
    const demands = extractDemandedSkills('We move fast and ship often.', 'React Engineer');
    expect(weightOf(demands, 'React')).toBe(1);
  });

  it('scores an unstructured short posting at required weight', () => {
    const demands = extractDemandedSkills(
      'Looking for someone strong in Node.js and PostgreSQL to join us.',
      'Backend Engineer',
    );
    expect(weightOf(demands, 'Node.js')).toBe(1);
    expect(weightOf(demands, 'PostgreSQL')).toBe(1);
  });

  it('does not treat a benefits section as a requirement block', () => {
    const jd = [
      'Requirements',
      '- Strong Python',
      'What we offer',
      '- A Kubernetes-powered internal platform you never have to touch',
    ].join('\n');
    const demands = extractDemandedSkills(jd, 'Data Engineer');
    expect(weightOf(demands, 'Python')).toBe(1);
    // 7.08: a skill named only under What we offer describes the employer,
    // not a demand on the candidate, so it is not extracted at all.
    expect(weightOf(demands, 'Kubernetes')).toBeUndefined();
  });
});

describe('extractYears', () => {
  it('reads a range', () => {
    expect(extractYears('3-6 years of professional experience')).toEqual({ min: 3, max: 6 });
    expect(extractYears('5 to 8 years of experience required')).toEqual({ min: 5, max: 8 });
    expect(extractYears('4 – 8 yrs experience')).toEqual({ min: 4, max: 8 });
  });

  it('reads a decimal range without dropping the fractional part', () => {
    expect(extractYears('1.5-3 years of experience')).toEqual({ min: 1.5, max: 3 });
    expect(extractYears('1.5 to 3.5 years of experience')).toEqual({ min: 1.5, max: 3.5 });
  });

  it('reads "up to N years" as a ceiling, not a minimum', () => {
    expect(extractYears('Up to 5 years of experience')).toEqual({ min: null, max: 5 });
    expect(extractYears('Experience: up to 2.5 years')).toEqual({ min: null, max: 2.5 });
  });

  it('reads an open-ended minimum', () => {
    expect(extractYears('7+ years of experience')).toEqual({ min: 7, max: null });
    expect(extractYears('minimum of 5 years experience')).toEqual({ min: 5, max: null });
    expect(extractYears('at least 2 years of relevant experience')).toEqual({ min: 2, max: null });
  });

  it('prefers the range when a posting states both', () => {
    expect(extractYears('3-6 years of experience. 4+ years in React.')).toEqual({ min: 3, max: 6 });
  });

  it('returns nulls when the posting is silent', () => {
    expect(extractYears('We want someone hungry to learn.')).toEqual({ min: null, max: null });
  });

  it('rejects an implausible figure rather than believing it', () => {
    expect(extractYears('99 years of experience')).toEqual({ min: null, max: null });
  });

  it('keeps both bounds when minimum and ceiling are stated separately', () => {
    expect(extractYears('Minimum 5 years of experience, maximum 8 years of experience.')).toEqual({
      min: 5,
      max: 8,
    });
    expect(extractYears('At least 5 years and up to 8 years of experience required.')).toEqual({
      min: 5,
      max: 8,
    });
    expect(extractYears('Experience: 5+ years, up to 8 years.')).toEqual({ min: 5, max: 8 });
  });

  it('reads a transposed range in the order the author meant', () => {
    expect(extractYears('8-3 years of experience')).toEqual({ min: 3, max: 8 });
  });

  it('reads an "or more" floor in both word orders', () => {
    expect(extractYears('3 years or more of experience')).toEqual({ min: 3, max: null });
    expect(extractYears('5 or more years of experience')).toEqual({ min: 5, max: null });
  });
});

describe('extractYears — months asks (7.03)', () => {
  it('reads a months floor, range and ceiling as fractional years', () => {
    expect(extractYears('6 months of experience required')).toEqual({ min: 0.5, max: null });
    expect(extractYears('6-12 months of experience')).toEqual({ min: 0.5, max: 1 });
    expect(extractYears('Experience: 0-6 months')).toEqual({ min: 0, max: 0.5 });
    expect(extractYears('Up to 6 months of experience')).toEqual({ min: null, max: 0.5 });
    expect(extractYears('18+ months of experience')).toEqual({ min: 1.5, max: null });
    expect(extractYears('Experience: 6 months')).toEqual({ min: 0.5, max: null });
    expect(extractYears('8 months of relevant experience')).toEqual({ min: 0.67, max: null });
  });

  it('reads a mixed months-to-years band instead of claiming its upper figure as the floor', () => {
    expect(extractYears('6 months to 2 years of experience')).toEqual({ min: 0.5, max: 2 });
    expect(extractYears('Experience: 6 months - 1 year')).toEqual({ min: 0.5, max: 1 });
  });

  it('keeps both bounds when months floor and ceiling are stated separately', () => {
    expect(extractYears('minimum 6 months of experience, up to 12 months of experience')).toEqual({
      min: 0.5,
      max: 1,
    });
    expect(extractYears('minimum 1 year of experience, up to 18 months of experience')).toEqual({
      min: 1,
      max: 1.5,
    });
  });

  it('reads years-and-months as one floor, not its first figure alone', () => {
    expect(extractYears('1 year 6 months of experience required')).toEqual({
      min: 1.5,
      max: null,
    });
    expect(extractYears('Experience: 1 year 6 months')).toEqual({ min: 1.5, max: null });
  });

  it('does not read contract, notice or probation months as an experience ask', () => {
    expect(extractYears('6 months contract role. React experience needed')).toEqual({
      min: null,
      max: null,
    });
    expect(extractYears('Notice period: 3 months. Experience with React required')).toEqual({
      min: null,
      max: null,
    });
    expect(extractYears('Probation period of 6 months. Prior experience preferred')).toEqual({
      min: null,
      max: null,
    });
    expect(extractYears('6-12 months contract, experience with React required')).toEqual({
      min: null,
      max: null,
    });
    expect(extractYears('12 months fixed-term contract, 3 years of experience required')).toEqual({
      min: 3,
      max: null,
    });
  });

  it('keeps a numeric years floor over a skill-specific months mention', () => {
    expect(extractYears('3 years of experience, 6 months of React experience')).toEqual({
      min: 3,
      max: null,
    });
  });
});

describe('extractYears — spelled-out figures (7.03)', () => {
  it('reads word-figure floors, ranges and ceilings', () => {
    expect(extractYears('at least two years of experience')).toEqual({ min: 2, max: null });
    expect(extractYears('two to four years of experience')).toEqual({ min: 2, max: 4 });
    expect(extractYears('five years of experience')).toEqual({ min: 5, max: null });
    expect(extractYears('three years or more of experience')).toEqual({ min: 3, max: null });
    expect(extractYears('up to five years of experience')).toEqual({ min: null, max: 5 });
    expect(
      extractYears('at least five years and up to eight years of experience required'),
    ).toEqual({ min: 5, max: 8 });
  });

  it('does not read company history as an ask', () => {
    expect(extractYears('two years ago we launched. Experience with React required')).toEqual({
      min: null,
      max: null,
    });
  });
});

describe('extractYears — experience context', () => {
  it('ignores a years figure that is not about experience', () => {
    expect(extractYears('A company with 25+ years of history in payments.')).toEqual({
      min: null,
      max: null,
    });
    expect(extractYears('We have grown 3-5 years in a row.')).toEqual({ min: null, max: null });
  });

  it('skips a stray figure and reads the experience ask that follows it', () => {
    expect(extractYears('25+ years of history. You bring 5+ years of experience.')).toEqual({
      min: 5,
      max: null,
    });
  });

  it('accepts "experience" before the figure', () => {
    expect(extractYears('Experience: 6+ years')).toEqual({ min: 6, max: null });
  });
});

describe('detectRemote — false positives', () => {
  it('does not mark an on-site posting remote for mentioning remote teams', () => {
    const text = 'Software Engineer\nYou will collaborate with remote teams across time zones.';
    expect(detectRemote(text, false, 'Software Engineer\nPune, India')).toBe(false);
    expect(detectRemote('We support remote work for our global partners.')).toBe(false);
  });

  it('reads a bare "remote" in the title or location', () => {
    expect(detectRemote('Join us.', false, 'Backend Engineer\nRemote (India)')).toBe(true);
    expect(detectRemote('Join us.', false, 'Remote Backend Engineer\nPune')).toBe(true);
  });

  it('reads explicit phrases in the description', () => {
    expect(detectRemote('This role is remote.')).toBe(true);
    expect(detectRemote('A remote position with flexible hours.')).toBe(true);
  });

  it('flows through extractDemands using the title and location', () => {
    const base = {
      title: 'Software Engineer',
      descriptionText: 'You will collaborate with remote teams.',
    };
    expect(extractDemands({ ...base, location: 'Pune' }).isRemote).toBe(false);
    expect(extractDemands({ ...base, location: 'Remote' }).isRemote).toBe(true);
  });
});

describe('detectWorkMode — unknown stays unknown', () => {
  it('returns unknown when the posting never states a work mode', () => {
    expect(detectWorkMode('Join our platform team.', false, 'Engineer\nHyderabad')).toBe('unknown');
    expect(detectWorkMode('You will collaborate with remote teams.')).toBe('unknown');
    expect(detectWorkMode('A remote-friendly culture, based in Pune.')).toBe('unknown');
  });

  it('reads explicit denials of remote work as on-site', () => {
    expect(detectWorkMode('This is not a fully remote role.')).toBe('onsite');
    expect(detectWorkMode('Non-remote position in Pune.')).toBe('onsite');
    expect(detectWorkMode("This role isn't remote.")).toBe('onsite');
    expect(detectWorkMode('Remote work is not available for this role.')).toBe('onsite');
    expect(detectWorkMode('Work from home is not offered.')).toBe('onsite');
    expect(detectWorkMode('WFH not allowed.')).toBe('onsite');
    expect(detectWorkMode('Not fully remote — hybrid, 2 days in office.')).toBe('hybrid');
  });

  it('reads partial work-from-home as hybrid, not remote', () => {
    expect(detectWorkMode('WFH available 2 days a week.')).toBe('hybrid');
    expect(detectWorkMode('Work from home two days per week.')).toBe('hybrid');
    expect(detectWorkMode('Hybrid — 3 days in office, 2 days remote.')).toBe('hybrid');
  });

  it('does not let a denial of hybrid or on-site trigger that mode', () => {
    expect(detectWorkMode('Not hybrid: fully remote.')).toBe('remote');
    expect(detectWorkMode('No hybrid, this is on-site.')).toBe('onsite');
  });

  it('reads explicit remote wording and the board flag, text first', () => {
    expect(detectWorkMode('Work remotely from anywhere.')).toBe('remote');
    expect(detectWorkMode('Remote within India only.')).toBe('remote');
    expect(detectWorkMode('Join us.', true, 'Engineer\nHybrid - Pune')).toBe('hybrid');
    expect(detectWorkMode('Join us.', true, 'Engineer\nPune (On-site)')).toBe('onsite');
    expect(detectWorkMode('On-site parking and a remote work stipend.')).toBe('unknown');
  });

  it('flows through extractDemands as workMode beside isRemote', () => {
    const demands = extractDemands({
      title: 'Software Engineer',
      descriptionText: 'Build product surfaces with the team.',
      location: 'Hyderabad',
    });
    expect(demands.workMode).toBe('unknown');
    expect(demands.isRemote).toBe(false);
  });
});

describe('detectEmploymentType — contract', () => {
  it('does not read "smart contract" as a contract role', () => {
    expect(detectEmploymentType('Build smart contract systems in Solidity.')).toBeNull();
    expect(detectEmploymentType('Experience with smart contracts and DeFi.')).toBeNull();
  });

  it('reads explicit contract phrasing', () => {
    expect(detectEmploymentType('This is a contract position.')).toBe('contract');
    expect(detectEmploymentType('Contract basis, 12 months')).toBe('contract');
    expect(detectEmploymentType('Employment type: Contract')).toBe('contract');
    expect(detectEmploymentType('Backend Engineer (Contract)')).toBe('contract');
  });

  it('never lets a denied type become the detected type', () => {
    expect(detectEmploymentType('Full-time engineer; no internship')).toBe('fulltime');
    expect(detectEmploymentType('This is not a contract role; permanent full-time')).toBe(
      'fulltime',
    );
    expect(detectEmploymentType('Not part-time: a full-time position')).toBe('fulltime');
    expect(detectEmploymentType('Part-time is not available; full-time only')).toBe('fulltime');
    expect(detectEmploymentType('No internship or contract role is offered')).toBeNull();
  });

  it('still reads a stated type that merely sits near a denial of another type', () => {
    expect(detectEmploymentType('Full-time internship, not part-time')).toBe('internship');
    expect(detectEmploymentType('Contract role, not permanent')).toBe('contract');
  });
});

describe('detectRemote', () => {
  it('accepts an unambiguous remote posting', () => {
    expect(detectRemote('This is a fully remote position.')).toBe(true);
    expect(detectRemote('Work from home, anywhere in India.')).toBe(true);
  });

  it('refuses a hybrid posting that mentions remote days', () => {
    expect(detectRemote('Hybrid — 3 days in office, 2 days remote.')).toBe(false);
  });

  it('refuses an explicit denial', () => {
    expect(detectRemote('This is not a remote role.')).toBe(false);
  });

  it('lets an on-site description override the board flag', () => {
    // Boards mislabel constantly; the words in the description win.
    expect(detectRemote('You will work on-site in Pune.', true)).toBe(false);
  });

  it('trusts the board flag when the text says nothing', () => {
    expect(detectRemote('Join our platform team.', true)).toBe(true);
    expect(detectRemote('Join our platform team.', false)).toBe(false);
  });
});

describe('detectEmploymentType', () => {
  it('reads the common phrasings', () => {
    expect(detectEmploymentType('This is a full-time permanent role')).toBe('fulltime');
    expect(detectEmploymentType('6 month contract, extendable')).toBe('contract');
    expect(detectEmploymentType('Summer internship programme')).toBe('internship');
    expect(detectEmploymentType('Part-time, 20 hours a week')).toBe('parttime');
  });

  it('returns null when nothing indicates a type', () => {
    expect(detectEmploymentType('Join our growing team.')).toBeNull();
  });

  it('an address is not an employment type, and a permanent role beats incidental people', () => {
    expect(
      detectEmploymentType('Please share your permanent address and temporary address.'),
    ).toBeNull();
    expect(
      detectEmploymentType('Permanent role. You will work with a contractor and mentor interns.'),
    ).toBe('fulltime');
    // A contract engagement with a permanent path stays contract.
    expect(detectEmploymentType('Contract role with permanent conversion possible')).toBe(
      'contract',
    );
    expect(detectEmploymentType('Contract-to-permanent position')).toBe('contract');
  });
});

describe('extractDemands', () => {
  it('reads a full posting in one pass', () => {
    const demands = extractDemands({
      title: 'Senior Backend Engineer',
      descriptionText: JAVA_HEAVY_JD,
    });

    expect(demands.minYears).toBe(4);
    expect(demands.maxYears).toBe(8);
    expect(demands.seniority).toBe('senior');
    expect(demands.isRemote).toBe(false);
    expect(demands.skills.map((d) => d.skill)).toEqual(
      expect.arrayContaining(['Java', 'Spring Boot', 'Kafka', 'Oracle DB', 'PL/SQL']),
    );
  });

  it('prefers the provider-supplied employment type over the text', () => {
    const demands = extractDemands({
      title: 'Software Engineer',
      descriptionText: 'A full-time opportunity to consult on contract engagements.',
      employmentType: 'contract',
    });
    expect(demands.employmentType).toBe('contract');
  });

  it('falls back to the title when the description has no level', () => {
    const demands = extractDemands({
      title: 'Staff Engineer',
      descriptionText: 'Build things that matter.',
    });
    expect(demands.seniority).toBe('staff');
  });
});

describe('code-only audit regressions', () => {
  it('work mode: denials, hybrid-cloud, five-day WFH, remote sensing', () => {
    expect(detectWorkMode('Hybrid is not an option; fully remote')).toBe('remote');
    expect(detectWorkMode('On-site is not required; fully remote')).toBe('remote');
    expect(detectWorkMode('Build hybrid cloud platforms. Fully remote')).toBe('remote');
    expect(detectWorkMode('Work from home 5 days a week')).toBe('remote');
    expect(detectWorkMode('Not remote-friendly, but fully remote')).toBe('remote');
    expect(detectWorkMode('Join us.', false, 'Remote Sensing Engineer\nBengaluru')).toBe('unknown');
  });
  it('employment: explicit full-time wins over incidental intern/contractor', () => {
    expect(detectEmploymentType('Full-time role. Mentor an intern.')).toBe('fulltime');
    expect(detectEmploymentType('Full-time role. Work with a contractor.')).toBe('fulltime');
  });
  it('inline headings keep skills; negated skills are not demands', () => {
    const skills = extractDemandedSkills('Requirements: React, Node.js\nNice to have: GraphQL', '');
    expect(skills.map((s) => s.skill)).toEqual(
      expect.arrayContaining(['React', 'Node.js', 'GraphQL']),
    );
    expect(skills.find((s) => s.skill === 'GraphQL')?.weight).toBe(0.5);
    const negated = extractDemandedSkills(
      'No React experience required. We do not use Java. Python is not required.',
      '',
    );
    expect(negated).toEqual([]);
  });
  it('labelled experience, labelled remote, negated-needed skills, fixed-term/C2C', () => {
    // Label-first experience asks scored neutral before: the plain pattern
    // only read the figure before the word "experience".
    expect(extractYears('Experience: 5 years')).toEqual({ min: 5, max: null });
    expect(extractYears('Experience required - 3 years')).toEqual({ min: 3, max: null });
    expect(extractYears('Minimum experience: 5 years')).toEqual({ min: 5, max: null });
    expect(extractYears('5 years minimum experience')).toEqual({ min: 5, max: null });
    expect(extractYears("3 years' experience required")).toEqual({ min: 3, max: null });
    expect(extractYears('5 yrs exp required')).toEqual({ min: 5, max: null });
    expect(extractYears('Experience: 10 years ago we founded the company')).toEqual({
      min: null,
      max: null,
    });
    // A labelled remote mode is as explicit as labelled hybrid/on-site.
    expect(detectWorkMode('Work mode: Remote')).toBe('remote');
    expect(detectWorkMode('Location: Remote, India')).toBe('remote');
    expect(detectWorkMode('Remote work available')).toBe('remote');
    expect(detectWorkMode('Work mode: Remote not available')).toBe('onsite');
    expect(detectWorkMode('Location: Remote sensing lab, Pune')).toBe('unknown');
    expect(detectWorkMode('We support remote work for our global partners.')).toBe('unknown');
    const skills = extractDemandedSkills(
      'React required. No Angular needed. Python is not a requirement.',
      '',
    );
    expect(skills.map((s) => s.skill)).toEqual(['React']);
    expect(detectEmploymentType('Fixed-term role, 12 months')).toBe('temporary');
    expect(detectEmploymentType('C2C engagement')).toBe('contract');
    expect(detectEmploymentType('Not a fixed-term role; permanent')).toBe('fulltime');
  });
});

describe('description seniority describes this role, not other people', () => {
  it('reporting/mentoring lines state no role level', () => {
    expect(
      extractDemands({
        title: 'Backend Engineer',
        descriptionText: 'You will report to a Principal Engineer and mentor junior engineers.',
      }).seniority,
    ).toBeNull();
    expect(
      extractDemands({
        title: 'Backend Engineer',
        descriptionText: 'Work with senior stakeholders across the business.',
      }).seniority,
    ).toBeNull();
  });
  it('a role-framed level counts', () => {
    expect(
      extractDemands({
        title: 'Backend Engineer',
        descriptionText: 'We are hiring a senior backend engineer. Mentor junior engineers.',
      }).seniority,
    ).toBe('senior');
    expect(
      extractDemands({ title: 'Backend Engineer', descriptionText: 'Seniority: Staff.' }).seniority,
    ).toBe('staff');
  });
});

describe('slice B regressions — contrast clauses, labelled years, allowance', () => {
  it('a negated skill does not erase the contrasted demand in the same sentence', () => {
    const demands = extractDemandedSkills(
      'No React experience required, but strong Node.js is essential.',
      'Engineer',
    );
    expect(weightOf(demands, 'React')).toBeUndefined();
    expect(weightOf(demands, 'Node.js')).toBe(1);
    const stack = extractDemandedSkills(
      'We do not use Java, we use Kotlin and PostgreSQL.',
      'Engineer',
    );
    expect(weightOf(stack, 'Java')).toBeUndefined();
    expect(weightOf(stack, 'Kotlin')).toBe(1);
    expect(weightOf(stack, 'PostgreSQL')).toBe(1);
  });

  it('a preferred contrast clause does not demote the required skill before it', () => {
    const demands = extractDemandedSkills('React is required, but GraphQL is a plus.', 'Engineer');
    expect(weightOf(demands, 'React')).toBe(1);
    expect(weightOf(demands, 'GraphQL')).toBe(0.5);
  });

  it('negation and softeners bind to their own comma clause, not the sentence', () => {
    const essential = extractDemandedSkills(
      'React is not required, Node.js and TypeScript are essential.',
      'Engineer',
    );
    expect(weightOf(essential, 'React')).toBeUndefined();
    expect(weightOf(essential, 'Node.js')).toBe(1);
    expect(weightOf(essential, 'TypeScript')).toBe(1);
    expect(
      weightOf(
        extractDemandedSkills('No React experience required, Node.js is essential.', 'Engineer'),
        'Node.js',
      ),
    ).toBe(1);
    expect(
      weightOf(
        extractDemandedSkills('We do not use Java, Python is our stack.', 'Engineer'),
        'Python',
      ),
    ).toBe(1);
    const softened = extractDemandedSkills('React is essential, GraphQL is a plus.', 'Engineer');
    expect(weightOf(softened, 'React')).toBe(1);
    expect(weightOf(softened, 'GraphQL')).toBe(0.5);
    const reversed = extractDemandedSkills('React preferred, Node.js required.', 'Engineer');
    expect(weightOf(reversed, 'React')).toBe(0.5);
    expect(weightOf(reversed, 'Node.js')).toBe(1);
    // A plain skill list is one clause: its softener demotes every item.
    const list = extractDemandedSkills('React, Node.js, TypeScript are a plus.', 'Engineer');
    expect(weightOf(list, 'React')).toBe(0.5);
    expect(weightOf(list, 'Node.js')).toBe(0.5);
    expect(weightOf(list, 'TypeScript')).toBe(0.5);
  });

  it('optional and negated-need forms are not required demands', () => {
    expect(weightOf(extractDemandedSkills('React is optional.', 'Engineer'), 'React')).toBe(0.5);
    expect(weightOf(extractDemandedSkills('React is not essential.', 'Engineer'), 'React')).toBe(
      0.5,
    );
    expect(
      weightOf(extractDemandedSkills("You don't need React.", 'Engineer'), 'React'),
    ).toBeUndefined();
    expect(
      weightOf(extractDemandedSkills("React isn't required.", 'Engineer'), 'React'),
    ).toBeUndefined();
    expect(
      weightOf(extractDemandedSkills('No need to know React.', 'Engineer'), 'React'),
    ).toBeUndefined();
  });

  it('reads a labelled experience ask with no separator', () => {
    expect(extractYears('Minimum experience 5 years')).toEqual({ min: 5, max: null });
    expect(extractYears('Experience required 3 years')).toEqual({ min: 3, max: null });
    // Company history under the same label is still not an ask.
    expect(extractYears('Experience 10 years ago we founded the company')).toEqual({
      min: null,
      max: null,
    });
  });

  it('a work-from-home allowance is a benefit, not a remote work mode', () => {
    expect(
      detectWorkMode(
        'Benefits include work from home allowance and health insurance.',
        false,
        'Backend Engineer\nHyderabad',
      ),
    ).toBe('unknown');
    expect(detectWorkMode('WFH allowance provided. This is an on-site role.')).toBe('onsite');
    // A genuine remote statement beside the allowance still counts.
    expect(detectWorkMode('Fully remote role with a WFH allowance.')).toBe('remote');
  });
});

describe('slice B regressions — heading forms', () => {
  it('keeps skills after a dash or pipe inline heading', () => {
    expect(weightOf(extractDemandedSkills('Requirements - React', 'Engineer'), 'React')).toBe(1);
    expect(weightOf(extractDemandedSkills('Required skills | React', 'Engineer'), 'React')).toBe(1);
  });

  it('reads a long inline heading list past the short-heading limit', () => {
    const jd = [
      'About us',
      'We use React.',
      'Requirements: React, TypeScript, Node.js, PostgreSQL, Docker, Kubernetes, AWS, GraphQL',
    ].join('\n');
    const demands = extractDemandedSkills(jd, 'Engineer');
    expect(weightOf(demands, 'React')).toBe(1);
    expect(weightOf(demands, 'GraphQL')).toBe(1);
  });

  it('reads markdown headings after an ignored block', () => {
    const jd = ['Benefits', 'React training', '## Requirements', 'Node.js'].join('\n');
    expect(weightOf(extractDemandedSkills(jd, 'Engineer'), 'Node.js')).toBe(1);
    const bold = ['Benefits', 'React training', '**Requirements**', 'Node.js'].join('\n');
    expect(weightOf(extractDemandedSkills(bold, 'Engineer'), 'Node.js')).toBe(1);
  });

  it('ends an ignored block at "what you will do"', () => {
    const jd = [
      'About the company',
      'React is our stack.',
      'What you will do',
      'Build with Node.js',
    ].join('\n');
    expect(weightOf(extractDemandedSkills(jd, 'Engineer'), 'Node.js')).toBe(1);
  });
});

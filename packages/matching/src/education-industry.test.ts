import { describe, expect, it } from 'vitest';
import { extractEducationRequirement, extractIndustries } from './education-industry.js';
import { scoreEducation, scoreIndustry } from './dimensions.js';
import { candidate, job } from './matching.fixtures.js';

describe('extractEducationRequirement (7.04)', () => {
  it('reads required, preferred, equivalent and not-required', () => {
    expect(extractEducationRequirement("A bachelor's degree is required.")).toEqual({
      kind: 'required',
      level: 'bachelor',
    });
    expect(extractEducationRequirement("A master's degree is preferred.")).toEqual({
      kind: 'preferred',
      level: 'master',
    });
    expect(extractEducationRequirement("Bachelor's degree or equivalent experience.")).toEqual({
      kind: 'equivalent',
      level: 'bachelor',
    });
    expect(extractEducationRequirement('No degree required for this role.')).toEqual({
      kind: 'not-required',
      level: null,
    });
  });

  it('reads dotted degree abbreviations as requirements', () => {
    expect(extractEducationRequirement('A B.E. is required.')).toEqual({
      kind: 'required',
      level: 'bachelor',
    });
    expect(extractEducationRequirement('An M.E. is required.')).toEqual({
      kind: 'required',
      level: 'master',
    });
    expect(extractEducationRequirement('A B.A. is preferred.')).toEqual({
      kind: 'preferred',
      level: 'bachelor',
    });
    expect(extractEducationRequirement('An M.A. is preferred.')).toEqual({
      kind: 'preferred',
      level: 'master',
    });
  });

  it('ignores benefits copy and bare mentions', () => {
    expect(
      extractEducationRequirement("Benefits include tuition reimbursement for a master's degree."),
    ).toBeNull();
    expect(extractEducationRequirement('Our team holds many PhDs.')).toBeNull();
    expect(extractEducationRequirement('Build React applications.')).toBeNull();
  });

  it('required outranks preferred', () => {
    expect(
      extractEducationRequirement(
        "A master's degree is preferred. A bachelor's degree is required.",
      ),
    ).toEqual({ kind: 'required', level: 'bachelor' });
  });
});

describe('scoreEducation', () => {
  const posting = (descriptionText: string) => job({ descriptionText });
  it('unknown candidate or unstated requirement is neutral, never a gate', () => {
    expect(
      scoreEducation(
        posting("A bachelor's degree is required."),
        candidate({ educationLevel: null }),
      ).score,
    ).toBe(0.5);
    expect(scoreEducation(posting('Build things.'), candidate()).score).toBe(0.5);
  });
  it('meets, equivalent, preferred and shortfall are graded', () => {
    expect(scoreEducation(posting("A bachelor's degree is required."), candidate()).score).toBe(1);
    expect(
      scoreEducation(
        posting("A master's degree or equivalent experience is required."),
        candidate(),
      ).score,
    ).toBe(0.75);
    expect(scoreEducation(posting("A master's degree is preferred."), candidate()).score).toBe(
      0.55,
    );
    const short = scoreEducation(posting('A PhD is required.'), candidate());
    expect(short.score).toBe(0.15);
    expect(short.reason).toMatch(/never excluded/);
    expect(short.weight).toBe(0.05);
  });
});

describe('industry fit (7.06)', () => {
  it('classifies only strong phrases and excludes benefits', () => {
    expect(extractIndustries('We are a fintech company building payments.')).toEqual(['finance']);
    expect(extractIndustries('Benefits include health insurance and retail discounts.')).toEqual(
      [],
    );
    expect(extractIndustries('You will visit bank branches and hospitals.')).toEqual([]);
    expect(extractIndustries('An e-commerce platform for online retail.')).toEqual([
      'retail-ecommerce',
    ]);
  });

  it('no preference or unknown posting is neutral; match and mismatch grade', () => {
    const fintech = job({ descriptionText: 'We are a fintech company.' });
    expect(scoreIndustry(fintech, candidate()).score).toBe(0.5);
    expect(scoreIndustry(fintech, candidate({ preferredIndustries: ['finance'] })).score).toBe(1);
    expect(scoreIndustry(fintech, candidate({ preferredIndustries: ['healthcare'] })).score).toBe(
      0.25,
    );
    expect(
      scoreIndustry(
        job({ descriptionText: 'Build things.' }),
        candidate({ preferredIndustries: ['finance'] }),
      ).score,
    ).toBe(0.5);
  });
});

describe('education/industry clause regressions', () => {
  it('a benefits clause does not swallow a requirement clause', () => {
    expect(
      extractEducationRequirement('Benefits include health cover; a bachelor degree is required.'),
    ).toEqual({ kind: 'required', level: 'bachelor' });
    expect(
      extractEducationRequirement('Tuition reimbursement towards a master degree.'),
    ).toBeNull();
  });
  it('required and preferred strengths in one sentence stay separate', () => {
    expect(extractEducationRequirement("Bachelor's degree required, master's preferred.")).toEqual({
      kind: 'required',
      level: 'bachelor',
    });
  });
  it('an insurance company offering benefits is still finance', () => {
    expect(
      extractIndustries('We are an insurance company offering health insurance benefits.'),
    ).toEqual(['finance']);
    expect(extractIndustries('Benefits include a streaming platform subscription.')).toEqual([]);
  });
});

describe('industry negation scope', () => {
  it('a negated industry classifies nothing', () => {
    expect(extractIndustries('We are not a fintech company.')).toEqual([]);
    expect(extractIndustries('This is not a healthcare company.')).toEqual([]);
    expect(extractIndustries('We are a non-fintech software company.')).toEqual(['technology']);
  });
  it('a contrast clause keeps the affirmed industry only', () => {
    expect(extractIndustries('We are not a fintech, we are a healthcare company.')).toEqual([
      'healthcare',
    ]);
    expect(extractIndustries('Not a bank: a payments platform for merchants.')).toEqual([
      'finance',
    ]);
  });
});

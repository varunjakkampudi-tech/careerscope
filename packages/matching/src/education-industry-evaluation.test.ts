/**
 * 7.04/7.06 extraction/classification evaluation: hand-labelled synthetic
 * corpora (no provider data) measuring exact education-requirement
 * accuracy for `extractEducationRequirement` and label precision/recall
 * for `extractIndustries`, plus calibration floors for `scoreEducation`
 * and `scoreIndustry`.
 *
 * Thresholds are regression floors, not a claim about live postings:
 * representative live quality stays unmeasured while providers are gated
 * (same honest limit as the 7.03/7.08 evaluations). Known limits the
 * corpus deliberately does not label as solved: client-industry mentions
 * without a strong phrase ("healthcare clients") classify as unknown,
 * and eligibility wording with no level or cue stays unstated.
 */
import { describe, expect, it } from 'vitest';
import {
  EDUCATION_LEVELS,
  INDUSTRIES,
  educationLevelsInText,
  type EducationLevel,
  type Industry,
} from '@careerscope/shared';
import {
  extractEducationRequirement,
  extractIndustries,
  type EducationRequirement,
} from './education-industry.js';
import { scoreEducation, scoreIndustry } from './dimensions.js';
import { candidate, job } from './matching.fixtures.js';

interface LabelledEducation {
  body: string;
  expected: EducationRequirement | null;
}

const req = (level: EducationLevel): EducationRequirement => ({ kind: 'required', level });
const pref = (level: EducationLevel): EducationRequirement => ({ kind: 'preferred', level });

const educationCorpus: LabelledEducation[] = [
  // Required, every level, Indian and generic phrasings.
  { body: 'Minimum qualification: 12th pass', expected: req('secondary') },
  { body: 'Higher secondary certificate required', expected: req('secondary') },
  { body: '10th pass candidates can apply', expected: req('secondary') },
  { body: 'Minimum education: high school diploma', expected: req('secondary') },
  { body: 'Diploma in Mechanical Engineering required', expected: req('diploma') },
  { body: 'ITI certificate holders can apply', expected: req('diploma') },
  { body: 'Associate degree required', expected: req('diploma') },
  { body: 'Qualification: B.Tech / BE in Computer Science', expected: req('bachelor') },
  { body: 'Educational Qualification - Any Graduate', expected: req('bachelor') },
  { body: 'Graduation is mandatory', expected: req('bachelor') },
  { body: 'Graduate in any discipline', expected: req('bachelor') },
  { body: 'Candidates should be graduates', expected: req('bachelor') },
  { body: 'Engineering degree required', expected: req('bachelor') },
  { body: 'Any degree is acceptable', expected: req('bachelor') },
  { body: 'Eligibility: B.E./B.Tech graduates', expected: req('bachelor') },
  { body: "Education: Master's degree", expected: req('master') },
  { body: 'Postgraduate degree required', expected: req('master') },
  { body: "Master's in Computer Applications (MCA) required", expected: req('master') },
  { body: 'Doctoral degree required', expected: req('doctorate') },
  // Alternatives state a floor, not the highest level named.
  { body: 'B.Sc. or M.Sc. in Physics is required', expected: req('bachelor') },
  { body: "Master's or PhD required", expected: req('master') },
  { body: 'BCA or MCA required', expected: req('bachelor') },
  { body: 'BE/BTech/ME/MTech required', expected: req('bachelor') },
  { body: 'Diploma or degree required', expected: req('diploma') },
  // Preferred, equivalent, not-required.
  { body: 'MBA preferred', expected: pref('master') },
  { body: 'M.Phil. preferred', expected: pref('master') },
  { body: 'B.Com graduates preferred', expected: pref('bachelor') },
  { body: 'Diploma holders preferred', expected: pref('diploma') },
  {
    body: "Bachelor's degree or equivalent work experience required",
    expected: { kind: 'equivalent', level: 'bachelor' },
  },
  {
    body: 'Equivalent combination of education and experience',
    expected: { kind: 'equivalent', level: null },
  },
  // "or equivalent" alone means an equivalent qualification, not
  // equivalent experience, so it stays a required floor.
  { body: 'HSC or equivalent required', expected: req('secondary') },
  { body: 'No formal education required', expected: { kind: 'not-required', level: null } },
  { body: 'No education qualification required', expected: { kind: 'not-required', level: null } },
  { body: 'Degree optional; skills matter', expected: { kind: 'not-required', level: null } },
  {
    body: 'Regardless of your degree, apply',
    expected: { kind: 'not-required', level: null },
  },
  // Priority: a required floor outranks a preferred ceiling.
  { body: "PhD preferred, master's required", expected: req('master') },
  { body: "Bachelor's degree required, master's preferred.", expected: req('bachelor') },
  // Non-asks must stay silent: benefits, sponsorship, team credentials.
  { body: "Tuition support toward a bachelor's degree", expected: null },
  { body: "Scholarship for master's students on the team", expected: null },
  { body: "Learning budget for a master's programme", expected: null },
  { body: "We sponsor master's degrees for employees", expected: null },
  { body: 'Our founders hold PhDs from top universities', expected: null },
  { body: 'Build React applications with our graduate engineers', expected: null },
  { body: 'Benefits include health cover and education assistance', expected: null },
];

describe('7.04 education extraction evaluation', () => {
  it('reads the labelled requirement exactly for the whole synthetic corpus', () => {
    const misses = educationCorpus.filter(({ body, expected }) => {
      const actual = extractEducationRequirement(body);
      return JSON.stringify(actual) !== JSON.stringify(expected);
    });
    // Regression floor: every labelled case, including the non-asks.
    expect(misses).toEqual([]);
    expect(educationCorpus.length).toBeGreaterThanOrEqual(40);
  });

  it('covers every kind and level, with no false positives on non-asks', () => {
    const kinds = new Set(educationCorpus.map(({ expected }) => expected?.kind ?? 'none'));
    expect(kinds).toEqual(new Set(['required', 'preferred', 'equivalent', 'not-required', 'none']));
    const levels = new Set(educationCorpus.map(({ expected }) => expected?.level).filter(Boolean));
    expect(levels).toEqual(new Set(EDUCATION_LEVELS));
    const nonAsks = educationCorpus.filter(({ expected }) => expected === null);
    expect(nonAsks.length).toBeGreaterThanOrEqual(6);
    expect(nonAsks.every(({ body }) => extractEducationRequirement(body) === null)).toBe(true);
  });

  it('levels-in-text never double-counts postgraduate or high school diploma', () => {
    expect(educationLevelsInText('post graduate degree')).toEqual(['master']);
    expect(educationLevelsInText('high school diploma')).toEqual(['secondary']);
    expect(educationLevelsInText('B.Sc. or M.Sc.')).toEqual(['bachelor', 'master']);
  });
});

interface LabelledIndustry {
  body: string;
  expected: Industry[];
}

const industryCorpus: LabelledIndustry[] = [
  { body: 'We are a SaaS company', expected: ['technology'] },
  { body: 'An IT services firm hiring engineers', expected: ['technology'] },
  { body: 'banking domain experience', expected: ['finance'] },
  { body: 'insurance domain experience', expected: ['finance'] },
  { body: 'a payments platform for merchants', expected: ['finance'] },
  { body: 'healthcare domain knowledge', expected: ['healthcare'] },
  { body: 'a pharma industry leader', expected: ['healthcare'] },
  { body: 'hospital network operations', expected: ['healthcare'] },
  { body: 'e-learning platforms for schools', expected: ['education'] },
  { body: 'an edtech platform', expected: ['education'] },
  { body: 'retail domain experience', expected: ['retail-ecommerce'] },
  { body: 'retail companies across India', expected: ['retail-ecommerce'] },
  { body: 'an online marketplace', expected: ['retail-ecommerce'] },
  { body: 'manufacturing domain experience', expected: ['manufacturing'] },
  { body: 'automotive industry supplier', expected: ['manufacturing'] },
  { body: 'logistics domain experience', expected: ['logistics'] },
  { body: 'a supply chain platform', expected: ['logistics'] },
  { body: 'a streaming platform', expected: ['media-entertainment'] },
  { body: 'a gaming studio', expected: ['media-entertainment'] },
  { body: 'a govtech startup', expected: ['government-public'] },
  { body: 'public sector banks', expected: ['government-public'] },
  { body: 'energy domain experience', expected: ['energy-utilities'] },
  { body: 'renewable energy company', expected: ['energy-utilities'] },
  { body: 'real estate domain experience', expected: ['real-estate-construction'] },
  { body: 'construction domain experience', expected: ['real-estate-construction'] },
  { body: 'hospitality domain experience', expected: ['hospitality-travel'] },
  { body: 'a travel platform', expected: ['hospitality-travel'] },
  { body: 'agritech company', expected: ['agriculture-food'] },
  { body: 'food processing industry', expected: ['agriculture-food'] },
  { body: 'legal domain experience', expected: ['legal-professional'] },
  { body: 'a law firm', expected: ['legal-professional'] },
  { body: 'a nonprofit organization', expected: ['nonprofit-social'] },
  { body: 'telecom domain experience', expected: ['telecommunications'] },
  // Multi-label postings keep every strong identification.
  { body: 'SaaS platform for logistics companies', expected: ['technology', 'logistics'] },
  { body: 'fintech and healthtech platform', expected: ['finance', 'healthcare'] },
  // Non-identifications must stay unknown: benefits, duties, clients.
  { body: 'Benefits include health insurance and retail discounts', expected: [] },
  { body: 'bank holidays and gym membership', expected: [] },
  { body: 'You will visit bank branches and hospitals', expected: [] },
  { body: 'Benefits include a streaming platform subscription', expected: [] },
  { body: 'healthcare clients', expected: [] },
  { body: 'retail clients', expected: [] },
  { body: 'government clients', expected: [] },
  { body: 'We build software for hospitals', expected: [] },
];

describe('7.06 industry classification evaluation', () => {
  it('classifies the labelled industries exactly for the whole synthetic corpus', () => {
    const misses = industryCorpus.filter(({ body, expected }) => {
      const actual = extractIndustries(body);
      return JSON.stringify([...actual].sort()) !== JSON.stringify([...expected].sort());
    });
    expect(misses).toEqual([]);
    expect(industryCorpus.length).toBeGreaterThanOrEqual(40);
  });

  it('covers every industry with perfect labelled precision and recall', () => {
    const labelled = new Set(industryCorpus.flatMap(({ expected }) => expected));
    expect(labelled).toEqual(new Set(INDUSTRIES));
    let truePositives = 0;
    let predicted = 0;
    let actual = 0;
    for (const { body, expected } of industryCorpus) {
      const got = extractIndustries(body);
      predicted += got.length;
      actual += expected.length;
      truePositives += got.filter((industry) => expected.includes(industry)).length;
    }
    // Regression floors on the labelled corpus, not live-posting claims.
    expect(truePositives / predicted).toBe(1);
    expect(truePositives / actual).toBe(1);
    const negatives = industryCorpus.filter(({ expected }) => expected.length === 0);
    expect(negatives.length).toBeGreaterThanOrEqual(6);
  });
});

describe('7.04/7.06 score calibration', () => {
  const posting = (descriptionText: string) => job({ descriptionText });

  it('education score is monotonic in candidate level and never a gate', () => {
    const scores = EDUCATION_LEVELS.map(
      (educationLevel) =>
        scoreEducation(posting("A master's degree is required."), candidate({ educationLevel }))
          .score,
    );
    expect(scores).toEqual([0.15, 0.15, 0.35, 1, 1]);
    expect(Math.min(...scores)).toBeGreaterThan(0);
    expect(scoreEducation(posting("A master's degree is required."), candidate()).weight).toBe(
      0.05,
    );
  });

  it('preferred and equivalent shortfalls grade gentler than required', () => {
    const bachelor = candidate({ educationLevel: 'bachelor' });
    const required = scoreEducation(posting("A master's degree is required."), bachelor).score;
    const preferred = scoreEducation(posting("A master's degree is preferred."), bachelor).score;
    const equivalent = scoreEducation(
      posting("A master's degree or equivalent experience is required."),
      bachelor,
    ).score;
    expect(preferred).toBeGreaterThan(required);
    expect(equivalent).toBeGreaterThan(preferred);
    expect(scoreEducation(posting('No degree required.'), bachelor).score).toBe(0.75);
  });

  it('unknown education on either side stays neutral', () => {
    expect(
      scoreEducation(
        posting("A bachelor's degree is required."),
        candidate({ educationLevel: null }),
      ).score,
    ).toBe(0.5);
    expect(scoreEducation(posting('Build things.'), candidate()).score).toBe(0.5);
  });

  it('industry match, outside and unknown grade without gating', () => {
    const fintech = posting('We are a fintech company.');
    const match = scoreIndustry(fintech, candidate({ preferredIndustries: ['finance'] }));
    expect(match.score).toBe(1);
    expect(match.weight).toBe(0.05);
    expect(scoreIndustry(fintech, candidate({ preferredIndustries: ['healthcare'] })).score).toBe(
      0.25,
    );
    expect(scoreIndustry(fintech, candidate()).score).toBe(0.5);
    expect(
      scoreIndustry(posting('Build things.'), candidate({ preferredIndustries: ['finance'] }))
        .score,
    ).toBe(0.5);
    // One preferred industry among several posting industries still matches.
    expect(
      scoreIndustry(
        posting('SaaS platform for logistics companies'),
        candidate({
          preferredIndustries: ['logistics'],
        }),
      ).score,
    ).toBe(1);
  });
});

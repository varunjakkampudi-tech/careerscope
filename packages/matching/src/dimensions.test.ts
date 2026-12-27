import { describe, expect, it } from 'vitest';
import { isRefusedCodePoint, REFUSED_SYNTAX } from '@careerscope/shared';
import type { JobDemands } from '@careerscope/shared';
import {
  scoreCompensation,
  scoreExperience,
  scoreLocation,
  scoreRecency,
  scoreSeniority,
  scoreSkills,
  scoreTitle,
} from './dimensions.js';
import { NOW, candidate, job } from './matching.fixtures.js';

function demands(overrides: Partial<JobDemands> = {}): JobDemands {
  return {
    skills: [],
    minYears: null,
    maxYears: null,
    seniority: null,
    isRemote: false,
    workMode: 'unknown',
    employmentType: null,
    ...overrides,
  };
}

const ask = (...skills: string[]) => skills.map((skill) => ({ skill, weight: 1 }));

describe('scoreSkills', () => {
  it('gives full marks when every demanded skill is held and current', () => {
    const out = scoreSkills(
      demands({ skills: ask('React', 'TypeScript', 'REST API') }),
      candidate(),
    );
    expect(out.dimension.score).toBe(1);
    expect(out.missing).toEqual([]);
  });

  it('scores against the job, not the size of the candidate stack', () => {
    // This is the bug the old matcher had: naming 3 of a 33-skill stack used to
    // cap the score near 9%.
    const out = scoreSkills(demands({ skills: ask('React', 'Node.js', 'AWS') }), candidate());
    expect(out.dimension.score).toBeGreaterThan(0.9);
  });

  it('discounts a skill the candidate holds but has not used lately', () => {
    const recent = scoreSkills(demands({ skills: ask('React') }), candidate());
    const stale = scoreSkills(demands({ skills: ask('MongoDB') }), candidate());
    expect(recent.dimension.score).toBe(1);
    expect(stale.dimension.score).toBeCloseTo(0.9, 5);
  });

  it('gives partial credit for an adjacent skill and still calls it missing', () => {
    // Vue is in the same family as React, which the candidate knows well.
    const out = scoreSkills(demands({ skills: ask('Vue') }), candidate());
    expect(out.dimension.score).toBeGreaterThan(0);
    expect(out.dimension.score).toBeLessThan(0.6);
    expect(out.missing).toEqual(['Vue']);
    expect(out.matched).toEqual([]);
  });

  it('weights a rare demand above a common one', () => {
    const me = candidate({ skills: ['JavaScript'], recentSkills: ['JavaScript'] });
    // JavaScript (0.6) held, Temporal (1.9) not — the miss dominates.
    const rareMiss = scoreSkills(demands({ skills: ask('JavaScript', 'Temporal') }), me);
    // JavaScript (0.6) held, HTML5 (0.5) not — the miss barely registers.
    const commonMiss = scoreSkills(demands({ skills: ask('JavaScript', 'HTML5') }), me);
    expect(rareMiss.dimension.score).toBeLessThan(commonMiss.dimension.score);
  });

  it('weights a required skill above a preferred one', () => {
    const me = candidate({ skills: ['React'], recentSkills: ['React'] });
    const missPreferred = scoreSkills(
      demands({
        skills: [
          { skill: 'React', weight: 1 },
          { skill: 'Kafka', weight: 0.5 },
        ],
      }),
      me,
    );
    const missRequired = scoreSkills(
      demands({
        skills: [
          { skill: 'React', weight: 1 },
          { skill: 'Kafka', weight: 1 },
        ],
      }),
      me,
    );
    expect(missPreferred.dimension.score).toBeGreaterThan(missRequired.dimension.score);
    // 7.08/7.09: emphasis split is exposed for labelling/prioritisation.
    expect(missPreferred.matchedRequired).toEqual(['React']);
    expect(missPreferred.missingPreferred).toEqual(['Kafka']);
    expect(missPreferred.missingRequired).toEqual([]);
    expect(missRequired.missingRequired).toEqual(['Kafka']);
  });

  it('does not discount anything when the resume had no dated experience', () => {
    const undated = candidate({ recentSkills: [] });
    const out = scoreSkills(demands({ skills: ask('MongoDB', 'Redis') }), undated);
    expect(out.dimension.score).toBe(1);
  });

  it('stays neutral when the posting names no technology at all', () => {
    const out = scoreSkills(demands({ skills: [] }), candidate());
    expect(out.dimension.score).toBe(0.5);
    expect(out.dimension.reason).toMatch(/no technologies/i);
  });
});

describe('scoreTitle', () => {
  it('rewards an exact target', () => {
    expect(scoreTitle('Full Stack Software Engineer', candidate()).score).toBe(1);
  });

  it('sees past a ladder rung', () => {
    expect(scoreTitle('Senior Full Stack Engineer', candidate()).score).toBeGreaterThan(0.7);
  });

  it('recognises a role family across different words', () => {
    // No shared tokens with "Full Stack Software Engineer", same job.
    expect(scoreTitle('SDE II', candidate()).score).toBeGreaterThanOrEqual(0.6);
  });

  it('marks a different craft down', () => {
    expect(scoreTitle('Data Scientist', candidate()).score).toBeLessThan(0.35);
    expect(scoreTitle('Technical Recruiter', candidate()).score).toBeLessThan(0.35);
  });

  it('stays neutral when no target roles are set', () => {
    expect(scoreTitle('Anything At All', candidate({ titles: [] })).score).toBe(0.5);
  });
});

describe('scoreSeniority', () => {
  it('gives full marks for the same rung', () => {
    const me = candidate({ titles: ['Senior Engineer'], yearsOfExperience: 6 });
    expect(scoreSeniority('Senior Software Engineer', demands(), me).score).toBe(1);
  });

  it('caps a two-rung gap at a half', () => {
    // A mid candidate against a principal role is not a near miss.
    const out = scoreSeniority('Principal Engineer', demands(), candidate());
    expect(out.score).toBeLessThanOrEqual(0.5);
  });

  it('falls back to the level read from the description', () => {
    const out = scoreSeniority('Software Engineer', demands({ seniority: 'intern' }), candidate());
    expect(out.score).toBeLessThanOrEqual(0.5);
  });

  it('stays generous when the posting states no level', () => {
    expect(scoreSeniority('Software Engineer', demands(), candidate()).score).toBe(0.7);
  });

  it('does not infer intern seniority when both title and experience are unknown', () => {
    const out = scoreSeniority(
      'Senior Software Engineer',
      demands(),
      candidate({ titles: [], yearsOfExperience: null }),
    );
    expect(out.score).toBe(0.7);
    expect(out.reason).toMatch(/evidence is unavailable; no mismatch/i);
  });

  it('still uses title evidence when years are unknown', () => {
    expect(
      scoreSeniority(
        'Senior Software Engineer',
        demands(),
        candidate({ titles: ['Senior Engineer'], yearsOfExperience: null }),
      ).score,
    ).toBe(1);
  });
});

describe('scoreExperience', () => {
  it('gives full marks inside the band', () => {
    expect(scoreExperience(demands({ minYears: 3, maxYears: 6 }), candidate()).score).toBe(1);
  });

  it('penalises being short more than being long', () => {
    const short = scoreExperience(demands({ minYears: 6, maxYears: 9 }), candidate()).score;
    const long = scoreExperience(demands({ minYears: 1, maxYears: 2 }), candidate()).score;
    expect(short).toBeLessThan(long);
  });

  it('never drops a seasoned candidate below a half for being over the ceiling', () => {
    const veteran = candidate({ yearsOfExperience: 25 });
    expect(
      scoreExperience(demands({ minYears: 1, maxYears: 3 }), veteran).score,
    ).toBeGreaterThanOrEqual(0.5);
  });

  it('handles an open-ended minimum', () => {
    expect(scoreExperience(demands({ minYears: 2 }), candidate()).score).toBe(1);
    expect(scoreExperience(demands({ minYears: 8 }), candidate()).score).toBe(0);
  });

  it('stays neutral when the posting is silent', () => {
    expect(scoreExperience(demands(), candidate()).score).toBe(0.7);
  });

  it('does not penalize unknown candidate experience against a stated range', () => {
    const out = scoreExperience(
      demands({ minYears: 5, maxYears: 8 }),
      candidate({ yearsOfExperience: null }),
    );
    expect(out.score).toBe(0.7);
    expect(out.reason).toMatch(/experience is unknown/i);
  });

  it('scores a fractional months band from a months-stated ask (7.03)', () => {
    // "6-12 months of experience" extracts to min 0.5 / max 1.
    expect(
      scoreExperience(
        demands({ minYears: 0.5, maxYears: 1 }),
        candidate({ yearsOfExperience: 0.75 }),
      ).score,
    ).toBe(1);
    const short = scoreExperience(
      demands({ minYears: 0.5, maxYears: 1 }),
      candidate({ yearsOfExperience: 0 }),
    );
    expect(short.score).toBeCloseTo(0.875, 5);
    expect(short.reason).toMatch(/0\.5-year minimum/);
  });

  it('treats an explicit zero as known and applies the stated shortfall', () => {
    const out = scoreExperience(
      demands({ minYears: 5, maxYears: 8 }),
      candidate({ yearsOfExperience: 0 }),
    );
    expect(out.score).toBeLessThan(0.7);
    expect(out.reason).toMatch(/years short/i);
  });
});

describe('scoreLocation', () => {
  it('a blank preferred place never counts as a match', () => {
    const result = scoreLocation(
      job({ location: 'Pune' }),
      candidate({ homeLocation: '   ', locations: [] }),
    );
    expect(result.score).not.toBe(1);
    expect(result.reason).toBe('No preferred locations set');
  });
  it('gives full marks to a remote role regardless of preference', () => {
    expect(scoreLocation(job({ isRemote: true, location: 'Anywhere' }), candidate()).score).toBe(1);
  });

  it('gives full marks to a listed city', () => {
    expect(scoreLocation(job({ location: 'Hyderabad, India' }), candidate()).score).toBe(1);
  });

  it('gives near-full marks inside the same metro', () => {
    expect(scoreLocation(job({ location: 'Gachibowli' }), candidate()).score).toBe(0.85);
  });

  it('does not treat a city-name substring inside an unrelated place as the same metro', () => {
    const result = scoreLocation(
      job({ location: 'Puneet Nagar' }),
      candidate({ homeLocation: 'Mumbai, India', locations: [], willingToRelocate: false }),
    );
    expect(result.score).toBe(0.2);
    expect(result.reason).toBe('Puneet Nagar is outside your preferred locations');
  });

  it('still matches a city name within a larger location description', () => {
    expect(
      scoreLocation(
        job({ location: 'Whitefield, Bengaluru, Karnataka' }),
        candidate({ homeLocation: 'Bangalore, India', locations: [] }),
      ).score,
    ).toBe(0.85);
  });

  it('gives partial credit when the candidate can relocate', () => {
    expect(scoreLocation(job({ location: 'Pune, India' }), candidate()).score).toBe(0.6);
  });

  it('marks an unwanted city down hard when relocation is off the table', () => {
    const rooted = candidate({ willingToRelocate: false });
    expect(scoreLocation(job({ location: 'Pune, India' }), rooted).score).toBe(0.2);
  });

  it('grades by distance/commute from the nearest wanted city (7.05)', () => {
    const rooted = candidate({
      homeLocation: 'Hyderabad, India',
      locations: [],
      willingToRelocate: false,
    });
    // Warangal is roughly 140 km from Hyderabad: beyond a daily commute.
    const warangal = scoreLocation(job({ location: 'Warangal, Telangana' }), rooted);
    expect(warangal.score).toBe(0.4);
    expect(warangal.reason).toContain('km from Hyderabad');
    const relocating = scoreLocation(
      job({ location: 'Warangal, Telangana' }),
      candidate({ homeLocation: 'Hyderabad, India', locations: [], willingToRelocate: true }),
    );
    expect(relocating.score).toBe(0.65);
    // Visakhapatnam is roughly 500 km away: relocation fallback with distance.
    const visakhapatnam = scoreLocation(job({ location: 'Visakhapatnam' }), rooted);
    expect(visakhapatnam.score).toBe(0.2);
    expect(visakhapatnam.reason).toContain('km from Hyderabad');
    // A nearby town inside the daily-commute band beats the metro score.
    const nearby = scoreLocation(
      job({ location: 'Bhimavaram' }),
      candidate({ homeLocation: 'Tanuku', locations: [], willingToRelocate: false }),
    );
    expect(nearby.score).toBe(0.95);
    expect(nearby.reason).toContain('short commute');
  });

  it('zeroes a stated non-remote role for a remote-only candidate', () => {
    const remoteOnly = candidate({ remoteOnly: true });
    const onsite = job({
      location: 'Hyderabad, India',
      descriptionText: 'This is an on-site role in our Hyderabad office.',
    });
    expect(scoreLocation(onsite, remoteOnly).score).toBe(0);
    const hybrid = job({
      location: 'Hyderabad, India',
      descriptionText: 'Hybrid — 3 days in office, 2 days remote.',
    });
    const hybridScore = scoreLocation(hybrid, remoteOnly);
    expect(hybridScore.score).toBe(0);
    expect(hybridScore.reason).toContain('hybrid');
  });

  it('keeps an unstated work mode unknown for a remote-only candidate', () => {
    // A city in the location field is not proof the role is on-site, and a
    // matching city must not silently turn unknown into full credit.
    const remoteOnly = candidate({ remoteOnly: true });
    const out = scoreLocation(job({ location: 'Hyderabad, India' }), remoteOnly);
    expect(out.score).toBe(0.5);
    expect(out.reason).toContain('does not state whether');
    expect(out.reasonCode).toBe('locationWorkModeUnknown');
  });

  it('credits a genuinely remote role whose board flag was never set', () => {
    const remoteOnly = candidate({ remoteOnly: true });
    const remote = job({
      location: 'Pune, India',
      isRemote: false,
      descriptionText: 'This is a fully remote position, anywhere in India.',
    });
    expect(scoreLocation(remote, remoteOnly).score).toBe(1);
  });
});

describe('scoreCompensation', () => {
  const salary = (annualMin: number, annualMax: number) => ({
    raw: null,
    min: annualMin,
    max: annualMax,
    currency: 'INR',
    period: 'year' as const,
    annualMin,
    annualMax,
  });

  it('gives full marks when the whole range clears the expectation', () => {
    const out = scoreCompensation(job({ salary: salary(2_200_000, 2_800_000) }), candidate());
    expect(out.score).toBe(1);
  });

  it('gives near-full marks when only the top of the range clears it', () => {
    const out = scoreCompensation(job({ salary: salary(1_800_000, 2_400_000) }), candidate());
    expect(out.score).toBe(0.85);
  });

  it('tapers below the expectation and bottoms out well under it', () => {
    const close = scoreCompensation(job({ salary: salary(1_700_000, 1_800_000) }), candidate());
    const far = scoreCompensation(job({ salary: salary(900_000, 1_000_000) }), candidate());
    expect(close.score).toBeGreaterThan(far.score);
    expect(far.score).toBe(0);
  });

  it('never calls an up-to range a whole-range match', () => {
    // "Up to 22 LPA" states no floor: the top meets the 20 LPA expectation,
    // but nothing says the offer would.
    const upTo = { ...salary(0, 2_200_000), min: null, annualMin: null };
    const out = scoreCompensation(job({ salary: upTo }), candidate());
    expect(out.score).toBe(0.85);
    expect(out.reason).toContain('Top of the range');
  });

  it('never says a floor-only range tops out below the expectation', () => {
    const onwards = { ...salary(1_800_000, 0), max: null, annualMax: null };
    const out = scoreCompensation(job({ salary: onwards }), candidate());
    expect(out.score).toBeGreaterThanOrEqual(0.6);
    expect(out.reason).toContain('top is not stated');
    expect(out.reasonCode).toBe('compensationFloorOnly');
    // A floor already above the expectation is a whole-range match.
    const above = { ...salary(2_200_000, 0), max: null, annualMax: null };
    expect(scoreCompensation(job({ salary: above }), candidate()).score).toBe(1);
  });

  it('stays neutral rather than zero when the salary is undisclosed', () => {
    // Most Indian postings hide the range; zeroing them would sink good matches
    // for a reason that says nothing about fit.
    const out = scoreCompensation(job(), candidate());
    expect(out.score).toBe(0.6);
    expect(out.reason).toMatch(/not disclosed/i);
  });

  it('does not compare a USD expectation against an INR salary', () => {
    // 150,000 dollars against 2,200,000 rupees would read as "comfortably above".
    const usd = candidate({ expectedSalary: 150_000, expectedCurrency: 'USD' });
    const out = scoreCompensation(job({ salary: salary(2_200_000, 2_800_000) }), usd);
    expect(out.score).toBe(0.6);
    expect(out.reason).toContain('not converted without a dated exchange rate');
  });

  it('does not compare a structured USD salary floor against an INR range', () => {
    const usdFloor = candidate({
      expectedSalary: null,
      expectedCurrency: null,
      minSalary: 150_000,
      minSalaryCurrency: 'USD',
    });
    const out = scoreCompensation(job({ salary: salary(2_200_000, 2_800_000) }), usdFloor);
    expect(out.score).toBe(0.6);
    expect(out.reason).toContain('not converted without a dated exchange rate');
  });

  it('uses a structured salary floor when its currency matches the job', () => {
    const inrFloor = candidate({
      expectedSalary: null,
      expectedCurrency: null,
      minSalary: 2_000_000,
      minSalaryCurrency: 'INR',
    });
    expect(scoreCompensation(job({ salary: salary(2_200_000, 2_800_000) }), inrFloor).score).toBe(
      1,
    );
  });

  it('still compares when the currencies agree or one side names none', () => {
    const usd = candidate({ expectedSalary: 150_000, expectedCurrency: 'USD' });
    const usdJob = { ...salary(160_000, 180_000), currency: 'USD' };
    expect(scoreCompensation(job({ salary: usdJob }), usd).score).toBe(1);
    const unknown = candidate({ expectedCurrency: null });
    expect(scoreCompensation(job({ salary: salary(2_200_000, 2_800_000) }), unknown).score).toBe(1);
  });

  it('compares total compensation when stated components complete the picture (7.07)', () => {
    const withComponents = {
      ...salary(1_600_000, 1_800_000),
      components: [
        {
          kind: 'base' as const,
          min: 1_600_000,
          max: 1_800_000,
          currency: 'INR',
          period: 'year' as const,
        },
        {
          kind: 'bonus' as const,
          min: 400_000,
          max: 400_000,
          currency: 'INR',
          period: 'year' as const,
        },
      ],
    };
    const out = scoreCompensation(job({ salary: withComponents }), candidate());
    expect(out.score).toBe(1);
    expect(out.reason).toContain('including stated bonus/equity components');
    // An unquantified component invents no total: base range alone is scored.
    const incomplete = {
      ...salary(1_600_000, 1_800_000),
      components: [
        {
          kind: 'base' as const,
          min: 1_600_000,
          max: 1_800_000,
          currency: 'INR',
          period: 'year' as const,
        },
        {
          kind: 'equity' as const,
          min: null,
          max: null,
          currency: 'INR',
          period: null,
          raw: 'ESOPs',
        },
      ],
    };
    const partial = scoreCompensation(job({ salary: incomplete }), candidate());
    expect(partial.score).toBeLessThan(1);
    expect(partial.reason).not.toContain('including stated');
  });

  it('names stated benefits without valuing them (7.07)', () => {
    const out = scoreCompensation(
      job({
        salary: salary(1_700_000, 1_800_000),
        descriptionText: 'Health insurance, provident fund and paid leave included.',
      }),
      candidate(),
    );
    expect(out.reason).toContain('benefits stated: health insurance, provident fund, paid leave');
    expect(out.reason).toContain('(not valued)');
    const undisclosed = scoreCompensation(
      job({ descriptionText: 'Gratuity and a learning budget are offered.' }),
      candidate(),
    );
    expect(undisclosed.score).toBe(0.6);
    expect(undisclosed.reason).toContain('Salary not disclosed');
    expect(undisclosed.reason).toContain('gratuity');
  });

  it('stays neutral when the candidate set no expectation', () => {
    const noTarget = candidate({ expectedSalary: null, minSalary: null });
    expect(scoreCompensation(job({ salary: salary(500_000, 600_000) }), noTarget).score).toBe(0.7);
  });
});

describe('scoreRecency', () => {
  const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

  it('gives full marks inside the first week', () => {
    expect(scoreRecency(job({ postedAt: daysAgo(0) }), 30, NOW).score).toBe(1);
    expect(scoreRecency(job({ postedAt: daysAgo(6) }), 30, NOW).score).toBe(1);
  });

  it('decays across the search window', () => {
    const fresh = scoreRecency(job({ postedAt: daysAgo(10) }), 30, NOW).score;
    const stale = scoreRecency(job({ postedAt: daysAgo(28) }), 30, NOW).score;
    expect(fresh).toBeGreaterThan(stale);
    expect(stale).toBeGreaterThanOrEqual(0.3);
  });

  it('stays neutral when the date is unknown', () => {
    expect(scoreRecency(job({ postedAt: null }), 30, NOW).score).toBe(0.6);
    expect(scoreRecency(job({ postedAt: 'not a date' }), 30, NOW).score).toBe(0.6);
  });
});

describe('CS-66: reason is constrained at the boundary both inlets converge on', () => {
  // candidate.titles is the union of preferences.titles - validated by
  // packages/shared/src/schemas.ts as trim + non-empty only, with NO character
  // constraint - and resume-derived titles, which CS-56 constrained at
  // extraction. scoreTitle interpolates the best match verbatim into `reason`,
  // which becomes stored, renderable match evidence.
  const hostile = [
    ['bidirectional override', 'Senior \u202eEngineer'],
    ['zero-width space', 'Senior\u200bEngineer'],
    ['variation selector', 'Senior Engineer\ufe0f'],
    ['C0 control', 'Senior\u0007Engineer'],
    ['zero-width no-break space', 'Senior Engineer\ufeff'],
  ] as const;

  for (const [label, title] of hostile) {
    it(`strips a ${label} typed into a target role`, () => {
      const { reason } = scoreTitle('Senior Engineer', candidate({ titles: [title] }));
      for (const character of reason) {
        const point = character.codePointAt(0) ?? 0;
        expect(isRefusedCodePoint(point)).toBe(false);
      }
      // Paired positive on the same surface: the reason must still NAME the
      // role, or an assertion that "no hostile character survives" would pass
      // just as well against an empty string.
      expect(reason).toMatch(/Engineer/);
    });
  }

  it('leaves a legitimate accented title untouched', () => {
    const { reason } = scoreTitle(
      'Software Engineer',
      candidate({ titles: ['Ingénieur Software Engineer'] }),
    );
    expect(reason).toContain('Ingénieur Software Engineer');
  });

  it('preserves an orthographic Devanagari ZWNJ but strips a script-boundary joiner', () => {
    const orthographic = 'क\u200cष Engineer';
    const { reason } = scoreTitle('Engineer', candidate({ titles: [orthographic] }));
    expect(reason).toContain(orthographic);

    const boundary = scoreTitle('Engineer', candidate({ titles: ['क\u200cEngineer'] })).reason;
    expect(boundary).not.toContain('\u200c');
    expect(boundary).toContain('कEngineer');
  });

  it('never returns an empty reason, because a score nobody can audit is the failure it prevents', () => {
    const { reason } = scoreTitle('Senior Engineer', candidate({ titles: ['\u202e\u200b\ufeff'] }));
    expect(reason.length).toBeGreaterThan(0);
  });

  // AC2 names FIVE hostile classes and the five cases above are all invisible
  // ones. Markup and template syntax were named too, and until this block
  // existed they were neither refused nor neutralised: `constrainEvidenceText`
  // dropped only invisible code points, so `<` and `${` reached stored evidence
  // verbatim through the owner-typed inlet, which has no character constraint.
  const hostileSyntax = [
    ['an HTML element', '<img src=x onerror=alert(1)> Engineer', ['<img', 'onerror=']],
    ['a script tag', '<script>alert(1)</script> Engineer', ['<script', '</script']],
    ['template interpolation', 'Engineer ${constructor.constructor(1)}', ['${']],
    ['handlebars interpolation', 'Engineer {{7*7}}', ['{{']],
    ['an attribute break-out', 'Engineer" onmouseover="alert(1)', ['="', '"']],
    ['a backtick template', 'Engineer `${x}`', ['`']],
  ] as const;

  for (const [label, title, forbidden] of hostileSyntax) {
    it(`neutralises ${label} typed into a target role`, () => {
      const { reason } = scoreTitle('Engineer', candidate({ titles: [title] }));

      // Paired positive FIRST and on the same surface. Every assertion below is
      // an absence, and an absence passes trivially against an empty string or
      // a reason that stopped naming the role at all.
      expect(reason).toMatch(/Engineer/);

      for (const character of REFUSED_SYNTAX)
        expect(
          reason.includes(character),
          `refused syntax ${JSON.stringify(character)} survived into stored evidence: ${reason}`,
        ).toBe(false);
      // Named explicitly as well as by set membership, so the test still says
      // out loud which attack it is about if the set is ever edited.
      for (const fragment of forbidden) expect(reason).not.toContain(fragment);
    });
  }

  it('keeps `$`, which is deliberately NOT refused, so the constraint is not over-strict', () => {
    // The counterpart to the block above, and the reason it must be a separate
    // set from the invisible one: `$` was removed from the refusal set on
    // purpose (CS-56 F-4) because "Engineer, $1B Platform segment" is a real
    // title. `${` is still defused, because `{` is refused.
    const { reason } = scoreTitle(
      'Engineer',
      candidate({ titles: ['Engineer, $1B Platform segment'] }),
    );
    expect(reason).toContain('$1B Platform segment');
  });

  it('keeps the quotes that delimit the owner’s own text', () => {
    // scoreTitle wraps the title in typographic quotes precisely because the
    // ASCII ones are refused syntax; if someone changes them back, the
    // delimiter silently vanishes and the sentence reads as though the title
    // were part of it. This is that regression, asserted.
    const { reason } = scoreTitle('Engineer', candidate({ titles: ['Staff Engineer'] }));
    expect(reason).toContain('“Staff Engineer”');
  });
});

describe('reason codes for localisation', () => {
  it('every scorer emits a stable code, with params for templated reasons', () => {
    const skills = scoreSkills(demands({ skills: ask('React', 'Go') }), candidate()).dimension;
    expect(skills.reasonCode).toBe('skillsCoverage');
    expect(skills.reasonParams).toEqual({ matched: 1, total: 2 });

    const title = scoreTitle('Senior React Engineer', candidate());
    expect(title.reasonCode).toMatch(/^title(Close|Partial|Different)$/);
    expect(typeof title.reasonParams?.title).toBe('string');

    const location = scoreLocation(job({ location: 'Hyderabad', isRemote: false }), candidate());
    expect(location.reasonCode).toBe('locationIn');
    expect(location.reasonParams).toEqual({ place: 'Hyderabad' });

    const compensation = scoreCompensation(job(), candidate());
    expect(compensation.reasonCode).toMatch(/^compensation/);
    expect(compensation.reasonParams).toHaveProperty('benefits');

    const recency = scoreRecency(job({ postedAt: new Date(NOW).toISOString() }), 30, NOW);
    expect(recency.reasonCode).toBe('recencyToday');
  });

  it('constrains param text like the reason itself', () => {
    const title = scoreTitle('Engineer', candidate({ titles: ['<script>alert(1)</script>'] }));
    expect(String(title.reasonParams?.title)).not.toContain('<');
    expect(String(title.reasonParams?.title).length).toBeLessThanOrEqual(160);
  });
});

describe('code-only audit regressions', () => {
  it('component-only pay is disclosed; duplicate base never sums', () => {
    const comp = (kind: string, amount: number) => ({
      kind: kind as never,
      min: amount,
      max: amount,
      currency: 'INR',
      period: 'year' as const,
    });
    const disclosed = scoreCompensation(
      job({
        salary: {
          raw: null,
          min: null,
          max: null,
          currency: null,
          period: null,
          annualMin: null,
          annualMax: null,
          components: [comp('base', 2_000_000), comp('bonus', 200_000)],
        },
      }),
      candidate(),
    );
    expect(disclosed.reason).not.toContain('not disclosed');
    expect(disclosed.score).toBe(1);
    const dup = scoreCompensation(
      job({
        salary: {
          raw: null,
          min: null,
          max: null,
          currency: 'INR',
          period: 'year',
          annualMin: 1_200_000,
          annualMax: 1_200_000,
          components: [comp('base', 1_200_000), comp('base', 1_100_000)],
        },
      }),
      candidate({ expectedSalary: 1_800_000 }),
    );
    expect(dup.score).toBeLessThan(1);
  });
  it('location substring is token-safe', () => {
    expect(
      scoreLocation(
        job({ location: 'Puneet Nagar' }),
        candidate({ homeLocation: 'Pune', locations: [] }),
      ).score,
    ).toBeLessThan(1);
    expect(scoreLocation(job({ location: 'A' }), candidate()).score).toBeLessThan(1);
  });
  it('a trailing word of a multi-word wanted city is not that city', () => {
    // York (England) is not New York; the reverse containment that lets
    // "Bangalore" satisfy "Bangalore, Karnataka" must not promote a
    // partial city name to a full-credit local match.
    const york = scoreLocation(
      job({ location: 'York' }),
      candidate({ homeLocation: 'New York', locations: [], willingToRelocate: false }),
    );
    expect(york.score).toBeLessThan(1);
    expect(
      scoreLocation(
        job({ location: 'New York' }),
        candidate({ homeLocation: 'York', locations: [], willingToRelocate: false }),
      ).score,
    ).toBeLessThan(1);
    // A state-only location is likewise not the wanted city inside it.
    expect(
      scoreLocation(
        job({ location: 'Karnataka' }),
        candidate({
          homeLocation: 'Bangalore, Karnataka',
          locations: [],
          willingToRelocate: false,
        }),
      ).score,
    ).toBeLessThan(1);
    expect(
      scoreLocation(
        job({ location: 'Bangalore' }),
        candidate({ homeLocation: 'Bangalore, Karnataka', locations: [] }),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        job({ location: 'New York, NY' }),
        candidate({ homeLocation: 'New York', locations: [] }),
      ).score,
    ).toBe(1);
  });
});

describe('invalid numeric evidence stays unknown, never a fabricated mismatch', () => {
  it('deduplicates demanded skills and ignores invalid ask weights', () => {
    const out = scoreSkills(
      demands({
        skills: [
          { skill: 'React', weight: 0.5 },
          { skill: 'react', weight: 1 },
          { skill: 'Kafka', weight: Number.NaN },
          { skill: ' ', weight: 1 },
        ],
      }),
      candidate(),
    );
    expect(out.dimension.score).toBe(1);
    expect(out.matched).toEqual(['react']);
    expect(out.dimension.reason).toContain('1 of 1');
  });

  it('reads a transposed experience band in order and invalid years as unknown', () => {
    expect(scoreExperience(demands({ minYears: 6, maxYears: 3 }), candidate()).score).toBe(1);
    const unknown = scoreExperience(
      demands({ minYears: 3, maxYears: 6 }),
      candidate({ yearsOfExperience: Number.NaN }),
    );
    expect(unknown.score).toBe(0.7);
    expect(unknown.reason).not.toContain('NaN');
    expect(
      scoreExperience(demands({ minYears: Number.NaN, maxYears: -2 }), candidate()).score,
    ).toBe(0.7);
  });

  it('ignores invalid salary bounds and expectations instead of NaN percentages', () => {
    const out = scoreCompensation(
      job({
        salary: {
          raw: null,
          min: null,
          max: null,
          currency: 'INR',
          period: 'year',
          annualMin: Number.NaN,
          annualMax: -5,
        },
      }),
      candidate({ expectedSalary: Number.POSITIVE_INFINITY, minSalary: -1 }),
    );
    expect(Number.isFinite(out.score)).toBe(true);
    expect(out.reason).not.toMatch(/NaN|Infinity/);
  });

  it('recency survives an invalid window and clock', () => {
    const out = scoreRecency(
      job({ postedAt: new Date(NOW - 20 * 86_400_000).toISOString() }),
      Number.NaN,
      Number.NaN,
    );
    expect(Number.isFinite(out.score)).toBe(true);
    expect(out.reason).not.toContain('NaN');
  });
});

describe('slice B regressions — stated pay without a period, country locations', () => {
  it('a stated figure with no pay period is disclosed, not undisclosed', () => {
    const out = scoreCompensation(
      job({
        salary: {
          raw: 'Salary: 50000',
          min: 50_000,
          max: 50_000,
          currency: null,
          period: null,
          annualMin: null,
          annualMax: null,
        },
      }),
      candidate(),
    );
    expect(out.score).toBe(0.6);
    expect(out.reason).toContain('Pay stated without a comparable annual total');
    expect(out.reason).not.toContain('not disclosed');
  });

  it('a country preference matches a city posting in that country', () => {
    const india = candidate({ homeLocation: 'India', locations: [] });
    expect(scoreLocation(job({ location: 'Hyderabad' }), india).score).toBe(1);
    expect(scoreLocation(job({ location: 'New York' }), india).score).toBeLessThan(1);
  });

  it('a country-only posting has an unknown city, not an outside location', () => {
    const out = scoreLocation(job({ location: 'India' }), candidate());
    expect(out.score).toBe(0.5);
    expect(out.reason).toContain('country but not a city');
  });
});

describe('slice B regressions — family credit order', () => {
  it('earns recent-relative credit whichever order relatives are listed', () => {
    const askReact = demands({ skills: ask('React') });
    const olderFirst = scoreSkills(
      askReact,
      candidate({ skills: ['Vue', 'Angular'], recentSkills: ['Angular'] }),
    );
    const recentFirst = scoreSkills(
      askReact,
      candidate({ skills: ['Angular', 'Vue'], recentSkills: ['Angular'] }),
    );
    expect(olderFirst.dimension.score).toBe(recentFirst.dimension.score);
    expect(olderFirst.dimension.score).toBeCloseTo(0.5);
  });
});

describe('stage 7 dimension regressions', () => {
  it('credits demanded skills held under an alias spelling', () => {
    const out = scoreSkills(
      demands({ skills: ask('C++', 'C#', '.NET', 'Machine Learning') }),
      candidate({
        skills: ['cpp', 'csharp', 'ASP.NET', 'machine_learning'],
        recentSkills: ['cpp', 'csharp', 'ASP.NET', 'machine_learning'],
      }),
    );
    expect(out.dimension.score).toBe(1);
    expect(out.missing).toEqual([]);
  });

  it('title tokens keep R/C and match language spellings', () => {
    const rDev = candidate({ titles: ['R Developer'] });
    expect(scoreTitle('R Developer', rDev).score).toBeGreaterThan(
      scoreTitle('Python Developer', rDev).score,
    );
    expect(scoreTitle('C++ Developer', candidate({ titles: ['cpp Developer'] })).score).toBe(
      scoreTitle('C++ Developer', candidate({ titles: ['C++ Developer'] })).score,
    );
    expect(
      scoreTitle('ASP.NET Developer', candidate({ titles: ['.NET Developer'] })).score,
    ).toBeGreaterThan(0);
  });

  it('grades a multi-city posting by its nearest city, not the longest name', () => {
    const rooted = candidate({
      homeLocation: 'Warangal',
      locations: [],
      willingToRelocate: false,
    });
    // Hyderabad is far closer to Warangal than Visakhapatnam; the longest
    // city name in the string must not decide the grade.
    const out = scoreLocation(job({ location: 'Visakhapatnam / Hyderabad' }), rooted);
    expect(out.reason).toContain('km from Warangal');
    expect(out.score).toBeGreaterThan(
      scoreLocation(job({ location: 'Visakhapatnam' }), rooted).score,
    );
  });

  it('a country-restricted remote role is not full credit from another country', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    const restricted = scoreLocation(job({ isRemote: true, location: 'Remote - US only' }), india);
    expect(restricted.score).toBeLessThan(1);
    const us = candidate({ homeLocation: 'New York, US', locations: ['New York'] });
    expect(scoreLocation(job({ isRemote: true, location: 'Remote - US only' }), us).score).toBe(1);
    expect(
      scoreLocation(job({ isRemote: true, location: 'Remote - India only' }), india).score,
    ).toBe(1);
  });

  it('detects remote restrictions beyond India/US/UK (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    // Headline country restriction the old India/US/UK table never saw.
    const canadaOnly = scoreLocation(
      job({ isRemote: true, location: 'Remote (Canada only)' }),
      india,
    );
    expect(canadaOnly.score).toBe(0.2);
    expect(canadaOnly.reasonCode).toBe('locationOutside');
    // Matching region keeps full credit, by country name or by known city.
    expect(
      scoreLocation(
        job({ isRemote: true, location: 'Remote (Canada only)' }),
        candidate({ homeLocation: 'Toronto, Canada', locations: [] }),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        job({ isRemote: true, location: 'Remote (Canada only)' }),
        candidate({ homeLocation: 'Toronto', locations: [] }),
      ).score,
    ).toBe(1);
    // A preferred location inside the allowed region also satisfies it.
    expect(
      scoreLocation(
        job({ isRemote: true, location: 'Remote (Canada only)' }),
        candidate({ homeLocation: 'Hyderabad, India', locations: ['Canada'] }),
      ).score,
    ).toBe(1);
    // Unknown candidate country stays unknown, never a fabricated mismatch.
    const unknown = scoreLocation(
      job({ isRemote: true, location: 'Remote (Canada only)' }),
      candidate({ homeLocation: 'Springfield', locations: [] }),
    );
    expect(unknown.score).toBe(0.5);
    expect(unknown.reasonCode).toBe('locationUnstated');
  });

  it('detects region restrictions stated in the description (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    const euOnly = job({
      isRemote: true,
      location: 'Remote',
      descriptionText: 'Fully remote role. EU residents only.',
    });
    expect(scoreLocation(euOnly, india).score).toBe(0.2);
    expect(
      scoreLocation(euOnly, candidate({ homeLocation: 'Berlin, Germany', locations: [] })).score,
    ).toBe(1);
    expect(scoreLocation(euOnly, candidate({ homeLocation: 'Berlin', locations: [] })).score).toBe(
      1,
    );
    // The UK is in Europe but not in the EU.
    expect(
      scoreLocation(euOnly, candidate({ homeLocation: 'London, UK', locations: [] })).score,
    ).toBe(0.2);
    // A generic European candidate may or may not be inside a Germany-only
    // restriction: unknown, not a mismatch.
    const germanyOnly = job({
      isRemote: true,
      location: 'Remote (Germany only)',
    });
    expect(
      scoreLocation(germanyOnly, candidate({ homeLocation: 'Europe', locations: [] })).score,
    ).toBe(0.5);
  });

  it('detects must-be-based and anywhere-within restrictions (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    for (const descriptionText of [
      'Fully remote. You must be based in Canada.',
      'Fully remote. Candidates must reside in Canada.',
      'Fully remote. Applicants are required to be located in Canada.',
      'Work from anywhere in Canada.',
      'Fully remote, open only to residents of Canada.',
    ]) {
      const out = scoreLocation(
        job({ isRemote: true, location: 'Remote', descriptionText }),
        india,
      );
      expect(out.score, descriptionText).toBe(0.2);
    }
    expect(
      scoreLocation(job({ isRemote: true, location: 'Remote within Canada' }), india).score,
    ).toBe(0.2);
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must be based in Canada.',
        }),
        candidate({ homeLocation: 'Vancouver, Canada', locations: [] }),
      ).score,
    ).toBe(1);
  });

  it('allows any one of several named regions (7.05)', () => {
    const posting = job({ isRemote: true, location: 'Remote (US or Canada only)' });
    expect(
      scoreLocation(posting, candidate({ homeLocation: 'Toronto, Canada', locations: [] })).score,
    ).toBe(1);
    expect(
      scoreLocation(posting, candidate({ homeLocation: 'New York, US', locations: [] })).score,
    ).toBe(1);
    expect(
      scoreLocation(posting, candidate({ homeLocation: 'Hyderabad, India', locations: [] })).score,
    ).toBe(0.2);
  });

  it('a preferred remote location is a soft restriction, not unrestricted (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    for (const descriptionText of [
      'Fully remote. Preferred location: Canada.',
      'Fully remote. Preference will be given to candidates based in Canada.',
      'Fully remote. Candidates based in Canada are preferred.',
    ]) {
      const out = scoreLocation(
        job({ isRemote: true, location: 'Remote', descriptionText }),
        india,
      );
      expect(out.score, descriptionText).toBeGreaterThan(0.2);
      expect(out.score, descriptionText).toBeLessThan(1);
    }
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. Preferred location: Canada.',
        }),
        candidate({ homeLocation: 'Toronto, Canada', locations: [] }),
      ).score,
    ).toBe(1);
  });

  it('unrestricted remote and a bare employer country stay full credit (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. Work from anywhere in the world.',
        }),
        india,
      ).score,
    ).toBe(1);
    // A bare country is where the employer sits, not an eligibility rule.
    expect(scoreLocation(job({ isRemote: true, location: 'Remote - Canada' }), india).score).toBe(
      1,
    );
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText:
            'We are a company based in Canada. Fully remote, work from anywhere in the world.',
        }),
        india,
      ).score,
    ).toBe(1);
  });

  it('work-authorisation requirements cap location fit (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    for (const descriptionText of [
      'Fully remote. Applicants must be authorized to work in the United States.',
      'Fully remote. You must have the right to work in the UK.',
      'Fully remote. US work authorization is required.',
      'Fully remote. Candidates must be legally eligible to work in Canada.',
    ]) {
      const out = scoreLocation(
        job({ isRemote: true, location: 'Remote', descriptionText }),
        india,
      );
      expect(out.score, descriptionText).toBe(0.2);
      expect(out.reasonCode, descriptionText).toBe('locationOutside');
    }
    // Authorisation for the home country is a fit, not a cap.
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must be authorized to work in India.',
        }),
        india,
      ).score,
    ).toBe(1);
    // A preferred location is intent, not authorisation: home in India
    // with Canada preferred still cannot meet a Canada requirement.
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must be authorized to work in Canada.',
        }),
        candidate({ homeLocation: 'Hyderabad, India', locations: ['Canada'] }),
      ).score,
    ).toBe(0.2);
    // Unknown or broader-than-required home region stays unknown.
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must be authorized to work in Canada.',
        }),
        candidate({ homeLocation: 'Springfield', locations: [] }),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must be authorized to work in Germany.',
        }),
        candidate({ homeLocation: 'Europe', locations: [] }),
      ).score,
    ).toBe(0.5);
    // The cap also applies outside remote roles: a matching preferred
    // city must not turn an ineligible posting into a fit.
    expect(
      scoreLocation(
        job({
          location: 'Toronto, Canada',
          descriptionText: 'Hybrid role. Candidates must be legally eligible to work in Canada.',
        }),
        candidate({ homeLocation: 'Hyderabad, India', locations: ['Toronto'] }),
      ).score,
    ).toBe(0.2);
  });

  it('no-sponsorship wording needs a stated country to cap (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote - Canada',
          descriptionText: 'Fully remote. No visa sponsorship is available for this role.',
        }),
        india,
      ).score,
    ).toBe(0.2);
    // Sponsorship on offer never caps, and no stated country means there
    // is nothing deterministic to judge.
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote - Canada',
          descriptionText: 'Fully remote. Visa sponsorship is available.',
        }),
        india,
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. No visa sponsorship is available for this role.',
        }),
        india,
      ).score,
    ).toBe(1);
  });

  it('excluded regions are not read as allowed regions (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    for (const descriptionText of [
      'Fully remote, worldwide except India and Pakistan.',
      'Fully remote. We cannot hire candidates based in India at this time.',
      'Fully remote. This role is not open to candidates in India.',
      'Fully remote. India residents are not eligible for this role.',
    ]) {
      const out = scoreLocation(
        job({ isRemote: true, location: 'Remote', descriptionText }),
        india,
      );
      expect(out.score, descriptionText).toBe(0.2);
    }
    // Outside the excluded region keeps full credit (never inverted).
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote, worldwide except India and Pakistan.',
        }),
        candidate({ homeLocation: 'Toronto, Canada', locations: [] }),
      ).score,
    ).toBe(1);
    // Excluding a containing region excludes its members; excluding one
    // member leaves a broader home region unknown.
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote, worldwide except the EU.',
        }),
        candidate({ homeLocation: 'Berlin, Germany', locations: [] }),
      ).score,
    ).toBe(0.2);
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote, worldwide except Germany.',
        }),
        candidate({ homeLocation: 'Europe', locations: [] }),
      ).score,
    ).toBe(0.5);
  });

  it('timezone overlap requirements grade against the home timezone (7.05)', () => {
    const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
    // No standard-hours overlap with US Eastern from India: hard floor.
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must overlap at least 4 hours with US Eastern Time.',
        }),
        india,
      ).score,
    ).toBe(0.2);
    // A small shortfall against CET is partial credit, not the floor and
    // not unrestricted: shifted hours can bridge it.
    const nearMiss = scoreLocation(
      job({
        isRemote: true,
        location: 'Remote',
        descriptionText: 'Fully remote. At least 4 hours of overlap with CET is required.',
      }),
      india,
    );
    expect(nearMiss.score).toBeGreaterThan(0.2);
    expect(nearMiss.score).toBeLessThan(1);
    // Overlap with the home timezone itself is a fit.
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must overlap at least 4 hours with IST.',
        }),
        india,
      ).score,
    ).toBe(1);
    // Proximity wording grades the same way.
    const proximity = scoreLocation(
      job({
        isRemote: true,
        location: 'Remote',
        descriptionText: 'Fully remote. You must be in a timezone within 3 hours of CET.',
      }),
      india,
    );
    expect(proximity.score).toBeGreaterThan(0.2);
    expect(proximity.score).toBeLessThan(1);
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must be in a timezone within 3 hours of CET.',
        }),
        candidate({ homeLocation: 'Berlin, Germany', locations: [] }),
      ).score,
    ).toBe(1);
    // Unknown home timezone stays unknown, never a fabricated mismatch.
    expect(
      scoreLocation(
        job({
          isRemote: true,
          location: 'Remote',
          descriptionText: 'Fully remote. You must overlap at least 4 hours with EST.',
        }),
        candidate({ homeLocation: 'Springfield', locations: [] }),
      ).score,
    ).toBe(0.5);
  });

  it('a known home city narrows timezone grading to that city (7.05)', () => {
    const remote = (descriptionText: string) =>
      job({ isRemote: true, location: 'Remote', descriptionText });
    const home = (homeLocation: string) => candidate({ homeLocation, locations: [] });
    // A multi-zone country range must not let a known city claim the
    // far end of its country: Los Angeles cannot keep seven hours of
    // Eastern overlap, Perth is not within an hour of AEDT.
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 7 hours with EST.'),
        home('Los Angeles, US'),
      ).score,
    ).toBe(0.514);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of EST.'),
        home('San Francisco, US'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 7 hours with PST.'),
        home('New York, US'),
      ).score,
    ).toBe(0.429);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of AEDT.'),
        home('Perth, Australia'),
      ).score,
    ).toBe(0.4);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of PST.'),
        home('Toronto, Canada'),
      ).score,
    ).toBe(0.4);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of JST.'),
        home('Jakarta, Indonesia'),
      ).score,
    ).toBe(0.5);
    // A bare known city narrows the same way as city plus country.
    expect(
      scoreLocation(remote('Fully remote. You must be within 1 hour of AEDT.'), home('Perth'))
        .score,
    ).toBe(0.4);
    // Controls: country-only homes keep the benefit of the doubt, a
    // city that genuinely meets the rule stays a fit, and a same-name
    // city in a stated different country inherits no offsets.
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 7 hours with EST.'),
        home('United States'),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 7 hours with EST.'),
        home('Austin, US'),
      ).score,
    ).toBe(1);
    // London in Canada is graded on the Canada range (closest offset
    // -2.5), not on UK offsets: inheriting them would read as a fit.
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of GMT.'),
        home('London, Canada'),
      ).score,
    ).toBe(0.45);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with IST.'),
        home('Hyderabad, India'),
      ).score,
    ).toBe(1);
  });

  it('a known home state/province narrows timezone grading (7.05)', () => {
    const remote = (descriptionText: string) =>
      job({ isRemote: true, location: 'Remote', descriptionText });
    const home = (homeLocation: string) => candidate({ homeLocation, locations: [] });
    // State/province plus country, no city: graded on the subdivision,
    // not the whole multi-zone country.
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of EST.'),
        home('California, US'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(remote('Fully remote. You must be within 1 hour of HST.'), home('Texas, US'))
        .score,
    ).toBe(0.4);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of PST.'),
        home('Ontario, Canada'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of UTC+8.'),
        home('Queensland, Australia'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of AEDT.'),
        home('Western Australia, Australia'),
      ).score,
    ).toBe(0.4);
    // Victoria narrows when Australia is stated, even though the bare
    // name never implies Australia (it is also a Canadian city).
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of UTC+8.'),
        home('Victoria, Australia'),
      ).score,
    ).toBe(0.5);
    // A bare state/province resolves its country and fits its own zone,
    // instead of staying timezone-unknown.
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with EST.'),
        home('Texas'),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with PST.'),
        home('California'),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with EST.'),
        home('Ontario'),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with AEST.'),
        home('Queensland'),
      ).score,
    ).toBe(1);
    // City takes precedence over its subdivision: Austin is not widened
    // back out to the Texas union.
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of PST.'),
        home('Austin, Texas, US'),
      ).score,
    ).toBe(0.5);
    // Region keying: Ontario in the US inherits no Canadian offsets, and
    // New Mexico is graded as the US state, not as Mexico.
    expect(
      scoreLocation(remote('Fully remote. You must be within 1 hour of PST.'), home('Ontario, US'))
        .score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of HST.'),
        home('New Mexico, US'),
      ).score,
    ).toBe(0.4);
    // Country-only homes keep the benefit of the doubt.
    expect(
      scoreLocation(remote('Fully remote. You must be within 1 hour of EST.'), home('Canada'))
        .score,
    ).toBe(1);
    // Mexico, Brazil and Indonesia subdivisions narrow the same way.
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of PST.'),
        home('Quintana Roo, Mexico'),
      ).score,
    ).toBe(0.4);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of EST.'),
        home('Baja California, Mexico'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with EST.'),
        home('Quintana Roo'),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with PST.'),
        home('Jalisco'),
      ).score,
    ).toBe(1);
    // City precedence: Monterrey is not widened to the Nuevo Leon union.
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 8 hours with EST.'),
        home('Monterrey, Nuevo Leon, Mexico'),
      ).score,
    ).toBe(0.525);
    // Region keying: Distrito Federal differs by stated country.
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of EST.'),
        home('Distrito Federal, Mexico'),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of EST.'),
        home('Distrito Federal, Brazil'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of UTC-3.'),
        home('Acre, Brazil'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of UTC-5.'),
        home('Bahia, Brazil'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with UTC-3.'),
        home('Ceara'),
      ).score,
    ).toBe(1);
    // Excluded bare names stay timezone-unknown, never a mismatch.
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with UTC-5.'),
        home('Acre'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(remote('Fully remote. You must be within 1 hour of UTC-3.'), home('Brazil'))
        .score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of UTC+7.'),
        home('Papua, Indonesia'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must be within 1 hour of JST.'),
        home('Aceh, Indonesia'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with JST.'),
        home('West Papua'),
      ).score,
    ).toBe(1);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 8 hours with UTC+7.'),
        home('Bali'),
      ).score,
    ).toBe(0.525);
    expect(
      scoreLocation(
        remote('Fully remote. You must overlap at least 4 hours with JST.'),
        home('Papua'),
      ).score,
    ).toBe(0.5);
    expect(
      scoreLocation(remote('Fully remote. You must be within 1 hour of UTC+7.'), home('Indonesia'))
        .score,
    ).toBe(1);
  });

  it('same city name in a stated different country is a different place (7.05)', () => {
    const rootedIndia = candidate({
      homeLocation: 'Hyderabad, India',
      locations: ['Hyderabad, India'],
      willingToRelocate: false,
    });
    // Bare and full wanted forms alike: Hyderabad in Pakistan inherits
    // neither the segment match, the metro, nor the zero distance.
    for (const me of [
      rootedIndia,
      candidate({
        homeLocation: 'Hyderabad, India',
        locations: ['Hyderabad'],
        willingToRelocate: false,
      }),
    ]) {
      const out = scoreLocation(job({ location: 'Hyderabad, Pakistan' }), me);
      expect(out.score).toBe(0.2);
      expect(out.reasonCode).toBe('locationOutside');
    }
    // A country-level preference follows the stated country too.
    expect(
      scoreLocation(
        job({ location: 'Hyderabad, Pakistan' }),
        candidate({
          homeLocation: 'Chennai, India',
          locations: ['India'],
          willingToRelocate: false,
        }),
      ).score,
    ).toBe(0.2);
    expect(
      scoreLocation(
        job({ location: 'Hyderabad, Pakistan' }),
        candidate({
          homeLocation: 'Karachi, Pakistan',
          locations: ['Pakistan'],
          willingToRelocate: false,
        }),
      ).score,
    ).toBe(1);
    // San Jose in Costa Rica is not the San Jose in the coordinate table.
    expect(
      scoreLocation(
        job({ location: 'San Jose, Costa Rica' }),
        candidate({
          homeLocation: 'San Jose, US',
          locations: ['San Jose'],
          willingToRelocate: false,
        }),
      ).score,
    ).toBe(0.2);
    // The genuine same-country forms still match at full credit.
    expect(scoreLocation(job({ location: 'Hyderabad, India' }), rootedIndia).score).toBe(1);
    expect(scoreLocation(job({ location: 'Hyderabad' }), rootedIndia).score).toBe(1);
  });

  it('uses a one-sided component total instead of discarding it', () => {
    const floorOnly = {
      raw: null,
      min: null,
      max: null,
      currency: 'INR',
      period: 'year' as const,
      annualMin: null,
      annualMax: null,
      components: [
        {
          kind: 'base' as const,
          min: 1_800_000,
          max: null,
          currency: 'INR',
          period: 'year' as const,
        },
        {
          kind: 'bonus' as const,
          min: 400_000,
          max: 600_000,
          currency: 'INR',
          period: 'year' as const,
        },
      ],
    };
    // Known floor total 2.2M clears the 2M expectation; top is unstated.
    expect(scoreCompensation(job({ salary: floorOnly }), candidate()).score).toBe(1);
  });

  it('zero components are unknown pay, not a zero score', () => {
    const zero = {
      raw: null,
      min: null,
      max: null,
      currency: 'INR',
      period: 'year' as const,
      annualMin: null,
      annualMax: null,
      components: [
        { kind: 'base' as const, min: 0, max: 0, currency: 'INR', period: 'year' as const },
      ],
    };
    expect(scoreCompensation(job({ salary: zero }), candidate()).score).toBe(0.6);
  });
});

describe('7.05 eligibility review regressions', () => {
  const india = candidate({ homeLocation: 'Hyderabad, India', locations: ['Hyderabad'] });
  const remote = (descriptionText: string, location = 'Remote') =>
    job({ isRemote: true, location, descriptionText: `Fully remote. ${descriptionText}` });
  const score = (descriptionText: string, me = india, location = 'Remote') =>
    scoreLocation(remote(descriptionText, location), me).score;

  it('negated or sponsorship-available authorisation never caps (P1-1)', () => {
    for (const descriptionText of [
      'You do not need to be authorized to work in the United States; we sponsor visas.',
      'Work authorization in Canada is not required.',
      'We offer US work visa sponsorship.',
      'Are you legally authorized to work in the United States? Visa sponsorship is available.',
      'Visa sponsorship is available for candidates not yet authorized to work in the United States.',
      'You must be authorized to work in Canada, but visa sponsorship is provided.',
      'Are you authorized to work in Canada?',
      'No need to overlap 4 hours with EST; async-first.',
    ]) {
      expect(score(descriptionText), descriptionText).toBe(1);
    }
    // A negated region does not cancel a separate hard rule.
    expect(
      score(
        'Work authorization in Canada is not required, but you must be authorized to work in the United States.',
      ),
    ).toBe(0.2);
    expect(score('You do not need to be authorized to work in the US and Canada.')).toBe(1);
  });

  it('every authorisation/exclusion alternative is reachable (P1-2)', () => {
    for (const descriptionText of [
      'You must be able to work in Canada.',
      'You must be permitted to work in Canada.',
      'You must be entitled to work in Canada.',
      'You need permission to work in the UK.',
      'Eligibility to work in Canada is required.',
      'Canada work visa required.',
      'We do not hire candidates in India.',
      "We can't hire candidates in India.",
      'We will not hire candidates in India.',
      'We cannot employ anyone in India.',
      'India candidates are not considered.',
      'No candidates based in India.',
    ]) {
      expect(score(descriptionText), descriptionText).toBe(0.2);
    }
    // Proximity wording needs no word "timezone" to count.
    expect(score('Within 3 hours of CET.')).toBeLessThan(1);
    expect(score('You must be within 3 hours of CET.')).toBeLessThan(1);
  });

  it('UTC/GMT numeric offsets parse as offsets, not bare UTC (P1-3)', () => {
    expect(score('You must overlap 4h with UTC+5:30.')).toBe(1);
    const berlin = candidate({ homeLocation: 'Berlin, Germany', locations: [] });
    expect(score('You must overlap 4 hours with UTC-5.', berlin)).toBe(0.3);
    expect(score('You must overlap 4 hours with GMT+1.', berlin)).toBe(1);
  });

  it('a stated home country suppresses same-name-city regions (P1-4)', () => {
    const hyderabadPakistan = candidate({ homeLocation: 'Hyderabad, Pakistan', locations: [] });
    expect(score('You must be authorized to work in India.', hyderabadPakistan)).toBe(0.2);
    expect(score('Worldwide except India.', hyderabadPakistan)).toBe(1);
    expect(
      score(
        'You must be authorized to work in the United States.',
        candidate({ homeLocation: 'San Jose, Costa Rica', locations: [] }),
      ),
    ).toBe(0.2);
    expect(
      score(
        'You must have the right to work in the UK.',
        candidate({ homeLocation: 'London, Canada', locations: [] }),
      ),
    ).toBe(0.2);
    const parisTexas = candidate({ homeLocation: 'Paris, Texas, US', locations: [] });
    expect(score('You must be authorized to work in France.', parisTexas)).toBe(0.2);
    expect(score('You must be authorized to work in the United States.', parisTexas)).toBe(1);
    // A compatible stated region keeps the city implication.
    expect(
      scoreLocation(
        job({ isRemote: true, location: 'Remote (Germany only)' }),
        candidate({ homeLocation: 'Berlin, Europe', locations: [] }),
      ).score,
    ).toBe(1);
  });

  it('exclusion and descriptive overlap need eligibility context (P2-5)', () => {
    // The hybrid work mode still grades the base score, but the
    // work-mode exception is not an exclusion cap.
    expect(score('Remote except in India, where it is hybrid.')).toBeGreaterThan(0.2);
    expect(score('Benefits vary by country, excluding India where separate plan applies.')).toBe(1);
    expect(score('The team currently has 4 hours of overlap with CET.')).toBe(1);
    expect(score('We do not exclude candidates in India.')).toBe(1);
    // Genuine exclusions still cap.
    expect(score('Worldwide except India.')).toBe(0.2);
  });

  it('a country word in a qualifier is not the stated country (P2-6)', () => {
    const chennai = candidate({
      homeLocation: 'Chennai, India',
      locations: ['Chennai, India'],
      willingToRelocate: false,
    });
    expect(scoreLocation(job({ location: 'Chennai (US shift)' }), chennai).score).toBe(0.85);
    expect(scoreLocation(job({ location: 'Chennai (England client)' }), chennai).score).toBe(0.85);
    // A standalone stated country still counts.
    const rootedIndia = candidate({
      homeLocation: 'Hyderabad, India',
      locations: ['Hyderabad, India'],
      willingToRelocate: false,
    });
    expect(scoreLocation(job({ location: 'Hyderabad, Pakistan' }), rootedIndia).score).toBe(0.2);
  });

  it('no-sponsorship and generic authorisation anchor to the posting place (P2-7)', () => {
    expect(
      scoreLocation(job({ location: 'Toronto', descriptionText: 'No visa sponsorship.' }), india)
        .score,
    ).toBe(0.2);
    expect(
      scoreLocation(job({ location: 'Berlin', descriptionText: 'No visa sponsorship.' }), india)
        .score,
    ).toBe(0.2);
    expect(score('No visa sponsorship.', india, 'Remote - Canada, US')).toBe(0.2);
    expect(score('No visa sponsorship available.', india, 'Remote - Canada')).toBe(0.2);
    expect(
      scoreLocation(
        job({
          location: 'Toronto, Canada',
          descriptionText: 'You must have valid work authorization.',
        }),
        india,
      ).score,
    ).toBe(0.2);
    // The same generic rule is satisfied from the posting's country.
    expect(
      scoreLocation(
        job({
          location: 'Toronto, Canada',
          descriptionText: 'You must have valid work authorization.',
        }),
        candidate({ homeLocation: 'Toronto, Canada', locations: [] }),
      ).score,
    ).toBe(1);
  });

  it('a preference clause never swallows a hard rule in its sentence (P2-8)', () => {
    expect(
      score('You must be authorized to work in Canada and French speakers are preferred.'),
    ).toBe(0.2);
    expect(score('You must be authorized to work in Canada, ideally starting immediately.')).toBe(
      0.2,
    );
    expect(score('You must be based in Canada and French speakers are preferred.')).toBe(0.2);
    // A preference governing the rule itself stays soft.
    expect(score('Authorized to work in Canada preferred.')).toBe(1);
    expect(score('Preference given to candidates authorized to work in Canada.')).toBe(1);
  });

  it('wording variants and same-zone overlap cap (P3)', () => {
    expect(score('Worldwide except for India.')).toBe(0.2);
    expect(score('Candidates based in India are not eligible.')).toBe(0.2);
    expect(score('You must have right-to-work in the UK.')).toBe(0.2);
    expect(score('Minimum 4-hour overlap with EST.')).toBe(0.2);
    expect(score('You must overlap 4 hours with the EST timezone.')).toBe(0.2);
    expect(score('You must overlap 4 hours with Eastern-Time.')).toBe(0.2);
    // More overlap than a working day holds never penalises the home zone.
    expect(score('You must overlap 9 hours with IST.')).toBe(1);
    expect(score('You must overlap at least 12 hours with IST.')).toBe(1);
    // An Indian state name puts the home base in India.
    expect(
      score(
        'Worldwide except India.',
        candidate({ homeLocation: 'Kakinada, Andhra Pradesh', locations: [] }),
      ),
    ).toBe(0.2);
  });
});

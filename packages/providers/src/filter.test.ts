import { describe, expect, it } from 'vitest';
import type { ProviderQuery, RawJob } from '@careerscope/shared';
import {
  employmentTypeAllowed,
  hasExcludedKeyword,
  locationAllowed,
  locationTokens,
  matchesQuery,
  titleAllowed,
  titleRelevance,
  titleTokens,
  withinWindow,
} from './filter.js';
import { describeFailure, postedTime, rankByRelevance } from './rank.js';

const NOW = Date.parse('2026-09-05T00:00:00Z');
const DAY = 86_400_000;

function query(overrides: Partial<ProviderQuery> = {}): ProviderQuery {
  return {
    titles: [],
    locations: [],
    excludeKeywords: [],
    remoteOnly: false,
    employmentTypes: [],
    postedWithinDays: 30,
    maxResults: 100,
    ...overrides,
  };
}

function job(overrides: Partial<RawJob> = {}): RawJob {
  return {
    source: 'greenhouse',
    sourceJobId: '1',
    title: 'Senior Backend Engineer',
    companyName: 'Acme',
    hasFullDescription: true,
    sourceUrl: 'https://example.com/1',
    ...overrides,
  };
}

describe('titleTokens', () => {
  it('drops seniority and filler, which say nothing about the role itself', () => {
    expect([...titleTokens('Senior Software Engineer II')].sort()).toEqual(
      ['software', 'engineer'].sort(),
    );
  });

  it('folds the abbreviations Indian boards actually use', () => {
    expect(titleTokens('SDE III')).toEqual(new Set(['engineer']));
    expect(titleTokens('Backend Developer')).toEqual(new Set(['back-end', 'engineer']));
  });

  it('keeps the punctuation that is part of a technology name', () => {
    expect(titleTokens('C++ / C# Engineer')).toEqual(new Set(['c++', 'c#', 'engineer']));
  });
});

describe('titleRelevance', () => {
  it('measures against the target, so a decorated job title still scores 1', () => {
    const score = titleRelevance('Senior Backend Engineer, Payments Platform — Bangalore', [
      'Backend Engineer',
    ]);
    expect(score).toBe(1);
  });

  it('scores partial overlap proportionally', () => {
    // "Machine Learning" folds to one token, so one shared token
    // ("engineer") out of the target's two.
    expect(titleRelevance('Data Engineer', ['Machine Learning Engineer'])).toBeCloseTo(1 / 2, 5);
  });

  it('folds compound spellings to the same token', () => {
    expect(titleAllowed('Front-End Engineer', ['Frontend'])).toBe(true);
    expect(titleAllowed('Front End Developer', ['Frontend Engineer'])).toBe(true);
    expect(titleAllowed('Full Stack Developer', ['Fullstack'])).toBe(true);
    expect(titleAllowed('ML Engineer', ['Machine Learning Engineer'])).toBe(true);
    expect(titleAllowed('Golang Engineer', ['Go Engineer'])).toBe(true);
    expect(titleAllowed('ReactJS Developer', ['React Developer'])).toBe(true);
  });

  it('takes the best of several targets', () => {
    expect(titleRelevance('Product Designer', ['Backend Engineer', 'Product Designer'])).toBe(1);
  });

  it('is 0 for an unrelated title', () => {
    expect(titleRelevance('Warehouse Associate', ['Backend Engineer'])).toBe(0);
  });

  it('is 0 rather than NaN when the title is all stopwords', () => {
    expect(titleRelevance('Senior', ['Backend Engineer'])).toBe(0);
  });
});

describe('titleAllowed', () => {
  it('passes everything when the user has stated no preference', () => {
    expect(titleAllowed('Warehouse Associate', [])).toBe(true);
  });

  it('keeps a half-overlap, because scoring decides what it is worth', () => {
    expect(titleAllowed('Software Engineer', ['Backend Software Engineer'])).toBe(true);
  });

  it('rejects a title with nothing in common', () => {
    expect(titleAllowed('Regional Sales Manager', ['Backend Engineer'])).toBe(false);
  });

  it('matches a synonym family: SDE is an engineer', () => {
    expect(titleAllowed('SDE 2', ['Software Engineer'])).toBe(true);
  });
});

describe('locationTokens / locationAllowed', () => {
  it('treats Bengaluru and Bangalore as one city', () => {
    expect(locationTokens('Bengaluru, KA')).toContain('bangalore');
    expect(locationAllowed({ location: 'Bengaluru, Karnataka' }, ['Bangalore'])).toBe(true);
  });

  it('ignores administrative filler so Milan matches its metropolitan city', () => {
    expect(locationAllowed({ location: 'Metropolitan City of Milan' }, ['Milan'])).toBe(true);
  });

  it('does not match two unrelated cities on a shared filler word', () => {
    expect(locationAllowed({ location: 'Greater Boston Area' }, ['Greater Noida Area'])).toBe(
      false,
    );
  });

  it('passes a posting whose location could not be read — absence is not evidence', () => {
    expect(locationAllowed({ location: undefined }, ['Bangalore'])).toBe(true);
    expect(locationAllowed({ location: '—' }, ['Bangalore'])).toBe(true);
  });

  it('always passes a remote role', () => {
    expect(locationAllowed({ location: 'Berlin', isRemote: true }, ['Bangalore'])).toBe(true);
    expect(locationAllowed({ location: 'Remote (India)' }, ['Bangalore'])).toBe(true);
  });

  it('fires short aliases that the length filter used to drop', () => {
    expect(locationAllowed({ location: 'London, UK' }, ['UK'])).toBe(true);
    expect(locationAllowed({ location: 'London, United Kingdom' }, ['UK'])).toBe(true);
    expect(locationAllowed({ location: 'Austin, USA' }, ['United States'])).toBe(true);
    expect(locationAllowed({ location: 'Berlin, Germany' }, ['UK'])).toBe(false);
  });

  it('matches multi-word and abbreviated metro names', () => {
    expect(locationAllowed({ location: 'New York' }, ['NYC'])).toBe(true);
    expect(locationAllowed({ location: 'NYC' }, ['New York, NY'])).toBe(true);
    expect(locationTokens('New York, NY')).toContain('new york');
    expect(locationAllowed({ location: 'Boston, MA' }, ['NYC'])).toBe(false);
  });

  it('rejects a definite elsewhere', () => {
    expect(locationAllowed({ location: 'Berlin, Germany' }, ['Bangalore', 'Hyderabad'])).toBe(
      false,
    );
  });
});

describe('withinWindow', () => {
  it('keeps a posting inside the window', () => {
    expect(withinWindow(new Date(NOW - 5 * DAY).toISOString(), 30, NOW)).toBe(true);
  });

  it('drops one past it', () => {
    expect(withinWindow(new Date(NOW - 40 * DAY).toISOString(), 30, NOW)).toBe(false);
  });

  it('keeps a posting with no date — many boards only list current openings', () => {
    expect(withinWindow(undefined, 30, NOW)).toBe(true);
  });

  it('keeps a posting with an unparseable date rather than guessing', () => {
    expect(withinWindow('last Tuesday', 30, NOW)).toBe(true);
  });

  it("keeps a future date: that is a board's timezone bug, not a stale posting", () => {
    expect(withinWindow(new Date(NOW + 2 * DAY).toISOString(), 30, NOW)).toBe(true);
  });
});

describe('employmentTypeAllowed', () => {
  it('passes an unstated type', () => {
    expect(employmentTypeAllowed(null, ['fulltime'])).toBe(true);
  });

  it('passes anything when the user has no preference', () => {
    expect(employmentTypeAllowed('internship', [])).toBe(true);
  });

  it('rejects a stated mismatch', () => {
    expect(employmentTypeAllowed('internship', ['fulltime'])).toBe(false);
  });
});

describe('hasExcludedKeyword', () => {
  it('matches on the title', () => {
    expect(hasExcludedKeyword({ title: 'Sales Engineer', companyName: 'Acme' }, ['sales'])).toBe(
      true,
    );
  });

  it('matches on the company', () => {
    expect(hasExcludedKeyword({ title: 'Engineer', companyName: 'Infosys' }, ['infosys'])).toBe(
      true,
    );
  });

  it('matches whole words only, so "intern" does not exclude Internal or International roles', () => {
    expect(
      hasExcludedKeyword({ title: 'Internal Tools Engineer', companyName: 'Acme' }, ['intern']),
    ).toBe(false);
    expect(
      hasExcludedKeyword({ title: 'International Payments Engineer', companyName: 'Acme' }, [
        'intern',
      ]),
    ).toBe(false);
    expect(hasExcludedKeyword({ title: 'Backend Intern', companyName: 'Acme' }, ['intern'])).toBe(
      true,
    );
  });

  it('ignores an empty or whitespace keyword rather than excluding everything', () => {
    expect(hasExcludedKeyword({ title: 'Engineer', companyName: 'Acme' }, ['', '   '])).toBe(false);
  });
});

describe('matchesQuery', () => {
  it('keeps a plainly relevant posting', () => {
    const q = query({ titles: ['Backend Engineer'], locations: ['Bangalore'] });
    expect(matchesQuery(job({ location: 'Bengaluru, India' }), q, { now: NOW })).toBe(true);
  });

  it('enforces remote-only as a hard gate', () => {
    const q = query({ remoteOnly: true });
    expect(matchesQuery(job({ location: 'Bangalore' }), q, { now: NOW })).toBe(false);
    expect(matchesQuery(job({ isRemote: true }), q, { now: NOW })).toBe(true);
  });

  it('reads remote out of the text when the board has no flag for it', () => {
    const q = query({ remoteOnly: true });
    expect(matchesQuery(job({ location: 'Remote - India' }), q, { now: NOW })).toBe(true);
    expect(matchesQuery(job({ title: 'Backend Engineer (Work From Home)' }), q, { now: NOW })).toBe(
      true,
    );
  });

  it('applies the exclude list to the title, not the description', () => {
    const q = query({ excludeKeywords: ['sales'] });
    expect(matchesQuery(job({ title: 'Sales Engineer' }), q, { now: NOW })).toBe(false);
    expect(
      matchesQuery(job({ description: 'You will partner with sales.' }), q, { now: NOW }),
    ).toBe(true);
  });

  it('passes everything when the query states no preferences at all', () => {
    expect(matchesQuery(job({ title: 'Warehouse Associate' }), query(), { now: NOW })).toBe(true);
  });
});

describe('unicode and invalid-input pre-filter honesty', () => {
  it('folds diacritics in titles and locations instead of dropping the posting', () => {
    expect(titleAllowed('Ingénieur Logiciel', ['Ingenieur Logiciel'])).toBe(true);
    expect(locationAllowed({ location: 'Zürich, Switzerland' }, ['Zurich'])).toBe(true);
    expect(locationAllowed({ location: 'São Paulo, Brazil' }, ['Sao Paulo'])).toBe(true);
    expect(locationAllowed({ location: '北京' }, ['北京'])).toBe(true);
    expect(locationAllowed({ location: '上海' }, ['北京'])).toBe(false);
  });

  it('keeps dated postings when the window or clock is unreadable', () => {
    const old = new Date(NOW - 400 * DAY).toISOString();
    expect(withinWindow(old, Number.NaN, NOW)).toBe(true);
    expect(withinWindow(old, 30, Number.NaN)).toBe(true);
    expect(withinWindow(old, -1, NOW)).toBe(true);
  });

  it('caps a far-future board date at now for ranking', () => {
    const future = job({ postedAt: '2099-01-01T00:00:00Z' });
    const fresh = job({ sourceJobId: '2', postedAt: new Date(NOW).toISOString() });
    expect(postedTime(future, NOW)).toBe(NOW);
    const jobs = [future, fresh];
    rankByRelevance(jobs, [], NOW);
    expect(jobs.map((entry) => entry.sourceJobId)).toEqual(['1', '2']);
  });

  it('never leaks a credential-bearing URL through a failure message', () => {
    const message = describeFailure(
      new Error(
        'GET https://api.example.test/search?app_key=sekrit123&x=1 failed\napi_key=sekrit123',
      ),
    );
    expect(message).not.toContain('sekrit123');
    expect(message).not.toContain('api.example.test');
    expect(message).toContain('[url]');
    expect(message).not.toContain('\n');
  });

  it('never leaks bearer or quoted credential values through a failure message', () => {
    for (const [text, secret] of [
      ['request failed Authorization: Bearer sekrit-token-123 retry', 'sekrit-token-123'],
      ['upstream {"api_key": "sekrit-json-456"} rejected', 'sekrit-json-456'],
      ["headers: {'x-api-key': 'sekrit-hdr-789'}", 'sekrit-hdr-789'],
      ['auth token="sekrit-quoted-000" expired', 'sekrit-quoted-000'],
    ] as const) {
      expect(describeFailure(new Error(text))).not.toContain(secret);
    }
  });
});

describe('slice B regressions — remote-only gate and country locations', () => {
  it('does not read negated, hybrid or allowance wording as remote', () => {
    const q = query({ remoteOnly: true });
    expect(
      matchesQuery(job({ title: 'Backend Engineer (Not Remote)', location: 'Hyderabad' }), q, {
        now: NOW,
      }),
    ).toBe(false);
    expect(
      matchesQuery(
        job({
          location: 'Hyderabad',
          description: 'Hybrid role, 3 days in office. Fully remote teams collaborate with us.',
        }),
        q,
        { now: NOW },
      ),
    ).toBe(false);
    expect(
      matchesQuery(
        job({
          location: 'Hyderabad',
          description: 'Work from home allowance provided. Office in Hyderabad.',
        }),
        q,
        { now: NOW },
      ),
    ).toBe(false);
    // Genuine remote wording still passes without a board flag.
    expect(
      matchesQuery(job({ location: 'Pune', description: 'This is a fully remote position.' }), q, {
        now: NOW,
      }),
    ).toBe(true);
  });

  it('matches country-level locations in both directions', () => {
    expect(locationAllowed({ location: 'Hyderabad' }, ['India'])).toBe(true);
    expect(locationAllowed({ location: 'India' }, ['Hyderabad'])).toBe(true);
    expect(locationAllowed({ location: 'New York' }, ['India'])).toBe(false);
    expect(locationAllowed({ location: 'Pune' }, ['Hyderabad'])).toBe(false);
  });
});

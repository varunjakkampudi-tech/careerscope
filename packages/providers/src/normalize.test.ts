import { describe, expect, it } from 'vitest';
import type { RawJob } from '@careerscope/shared';
import { formatSalary, jobSchema } from '@careerscope/shared';
import {
  canonicalCompany,
  canonicalLocation,
  canonicalTitle,
  companySlug,
  dedupeJobs,
  jobFingerprint,
  mergeDuplicates,
  normalizeDate,
  normalizeJob,
  normalizeLocation,
  normalizeSalary,
  normalizeUrl,
} from './normalize.js';

const NOW = Date.parse('2026-03-01T00:00:00.000Z');

function rawJob(overrides: Partial<RawJob> = {}): RawJob {
  return {
    source: 'greenhouse',
    sourceJobId: '4001',
    title: 'Senior Backend Engineer',
    companyName: 'Acme Technologies Pvt Ltd',
    location: 'Bengaluru, Karnataka, India',
    hasFullDescription: true,
    sourceUrl: 'https://boards.greenhouse.io/acme/jobs/4001',
    ...overrides,
  };
}

const FULL_JD = [
  'About the role',
  'We are hiring a Senior Backend Engineer to own our payments platform.',
  'Requirements',
  '- 6+ years of professional experience with Node.js and TypeScript',
  '- Strong PostgreSQL and Redis background',
  '- Experience running services on AWS with Kubernetes',
  'Nice to have',
  '- GraphQL',
].join('\n');

describe('normalizeJob', () => {
  it('produces a canonical job from an HTTPS source and a source-only fallback', () => {
    const job = normalizeJob(
      rawJob({
        sourceUrl: 'http://boards.greenhouse.io/acme/jobs/4001',
        applyUrl: '/not-an-absolute-url',
      }),
      { now: NOW },
    );

    expect(job.sourceUrl).toBe('https://boards.greenhouse.io/acme/jobs/4001');
    expect(job.applyUrl).toBe(job.sourceUrl);
    expect(jobSchema.parse(job)).toEqual(job);
  });

  it('rejects a missing or non-absolute provider source even when the apply URL is valid', () => {
    for (const sourceUrl of [
      '',
      '   ',
      'not-a-url',
      '/listings/4001',
      'mailto:jobs@example.test',
    ]) {
      expect(() =>
        normalizeJob(rawJob({ sourceUrl, applyUrl: 'https://example.test/apply' }), { now: NOW }),
      ).toThrow('Provider listing has no valid source URL');
    }
  });

  it('keeps credential-bearing fixture links out of the emitted record', () => {
    const supplied = new URL('https://example.test/application');
    supplied.username = 'fixture-user';
    const job = normalizeJob(rawJob({ applyUrl: supplied.href }), { now: NOW });
    expect(job.applyUrl).toBe(job.sourceUrl);
    expect(() => normalizeJob(rawJob({ sourceUrl: supplied.href }), { now: NOW })).toThrow(
      'Provider listing has no valid source URL',
    );
  });

  it('produces a complete job from a full ATS payload', () => {
    const job = normalizeJob(
      rawJob({
        description: `<p>About the role</p><ul><li>6+ years of experience with Node.js and TypeScript</li><li>PostgreSQL</li></ul>`,
        descriptionIsHtml: true,
        salaryRaw: '₹28,00,000 - ₹42,00,000 per year',
        postedAt: '2026-02-20T10:00:00.000Z',
        applyUrl: 'https://boards.greenhouse.io/acme/jobs/4001#app',
        companyWebsite: 'https://acme.example',
      }),
      { now: NOW },
    );

    expect(job.title).toBe('Senior Backend Engineer');
    expect(job.company.name).toBe('Acme Technologies Pvt Ltd');
    expect(job.company.id).toBe('acme');
    expect(job.company.website).toBe('https://acme.example/');
    expect(job.location).toBe('Bengaluru, Karnataka, India');
    expect(job.descriptionText).toContain('- 6+ years of experience with Node.js and TypeScript');
    expect(job.techStack).toEqual(expect.arrayContaining(['Node.js', 'TypeScript', 'PostgreSQL']));
    expect(job.requiredYears).toEqual({ min: 6, max: null });
    expect(job.salary.annualMin).toBe(2_800_000);
    expect(job.salary.annualMax).toBe(4_200_000);
    expect(job.postedAt).toBe('2026-02-20T10:00:00.000Z');
    expect(job.applyUrl).toBe('https://boards.greenhouse.io/acme/jobs/4001#app');
    expect(job.hasFullDescription).toBe(true);
    expect(job.firstSeenAt).toBe('2026-03-01T00:00:00.000Z');
    expect(job.lastSeenAt).toBe('2026-03-01T00:00:00.000Z');
  });

  it('reads skills out of the title as well as the body', () => {
    // A thin listing may never repeat in prose what its title already says.
    const job = normalizeJob(
      rawJob({ title: 'Senior React Native Engineer', description: 'Join our mobile team.' }),
      { now: NOW },
    );

    expect(job.techStack).toContain('React Native');
  });

  it('marks a description-less listing as not full, whatever the board claims', () => {
    const job = normalizeJob(rawJob({ hasFullDescription: true, description: '' }), { now: NOW });

    expect(job.hasFullDescription).toBe(false);
  });

  it('keeps hasFullDescription false when the provider only had a teaser', () => {
    const job = normalizeJob(
      rawJob({ hasFullDescription: false, description: 'Great opportunity for a backend dev.' }),
      { now: NOW },
    );

    expect(job.hasFullDescription).toBe(false);
    expect(job.descriptionText).toBe('Great opportunity for a backend dev.');
  });

  it('falls back to the source url when there is no apply url', () => {
    const job = normalizeJob(rawJob({ applyUrl: undefined }), { now: NOW });

    expect(job.applyUrl).toBe('https://boards.greenhouse.io/acme/jobs/4001');
  });

  it('ignores a relative apply url rather than storing a broken link', () => {
    const job = normalizeJob(rawJob({ applyUrl: '/jobs/4001/apply' }), { now: NOW });

    expect(job.applyUrl).toBe('https://boards.greenhouse.io/acme/jobs/4001');
  });

  it('detects remote from the description when the board does not flag it', () => {
    const job = normalizeJob(
      rawJob({ location: undefined, description: 'This is a fully remote position.' }),
      { now: NOW },
    );

    expect(job.isRemote).toBe(true);
    expect(job.location).toBe('Remote');
  });

  it('says so plainly when the location is unknown and the role is not remote', () => {
    const job = normalizeJob(rawJob({ location: undefined, description: FULL_JD }), { now: NOW });

    expect(job.location).toBe('Location not stated');
  });

  it('uses a title experience requirement when the description omits one', () => {
    const job = normalizeJob(
      rawJob({
        title: 'Senior Backend Engineer — 6+ years of experience',
        description: '',
        hasFullDescription: false,
      }),
      { now: NOW },
    );

    expect(job.requiredYears).toEqual({ min: 6, max: null });
  });

  it('prefers the description experience requirement over title decoration', () => {
    const job = normalizeJob(
      rawJob({
        title: 'Senior Backend Engineer — 6+ years of experience',
        description: 'Requirements: 3-5 years of relevant experience.',
      }),
      { now: NOW },
    );

    expect(job.requiredYears).toEqual({ min: 3, max: 5 });
  });

  it('infers the employment type from the text when unset', () => {
    const job = normalizeJob(
      rawJob({ employmentType: undefined, description: 'This is a 6 month contract engagement.' }),
      { now: NOW },
    );

    expect(job.employmentType).toBe('contract');
  });

  it('prefers the employment type the board stated', () => {
    const job = normalizeJob(
      rawJob({ employmentType: 'fulltime', description: 'Previously a contract role.' }),
      { now: NOW },
    );

    expect(job.employmentType).toBe('fulltime');
  });

  it('survives an empty payload without inventing values', () => {
    const job = normalizeJob(
      {
        source: 'remoteok',
        sourceJobId: '1',
        title: '',
        companyName: '',
        hasFullDescription: false,
        sourceUrl: 'https://remoteok.com/l/1',
      },
      { now: NOW },
    );

    expect(job.title).toBe('Untitled role');
    expect(job.company.name).toBe('Unknown company');
    expect(job.salary).toEqual({
      raw: null,
      min: null,
      max: null,
      currency: null,
      period: null,
      annualMin: null,
      annualMax: null,
    });
    expect(job.postedAt).toBeNull();
    expect(job.requiredYears).toEqual({ min: null, max: null });
    expect(job.techStack).toEqual([]);
  });
});

describe('jobFingerprint', () => {
  it('matches the same role posted through two different boards', () => {
    const a = jobFingerprint('Senior Backend Engineer', 'Acme Technologies Pvt Ltd', 'Bengaluru');
    const b = jobFingerprint('Senior Backend Engineer (Remote-friendly)', 'Acme', 'Bangalore, KA');

    expect(a).toBe(b);
  });

  it('separates the same title in two cities', () => {
    // Merging these would silently hide one of two jobs the candidate would
    // answer differently.
    const blr = jobFingerprint('Software Engineer', 'Acme', 'Bangalore');
    const hyd = jobFingerprint('Software Engineer', 'Acme', 'Hyderabad');

    expect(blr).not.toBe(hyd);
  });

  it('keys remote roles on "remote" rather than the office city they are listed under', () => {
    const a = jobFingerprint('Platform Engineer', 'Acme', 'Bangalore', true);
    const b = jobFingerprint('Platform Engineer', 'Acme', 'Pune', true);

    expect(a).toBe(b);
  });

  it('separates different companies', () => {
    expect(jobFingerprint('SDE II', 'Acme', 'Pune')).not.toBe(
      jobFingerprint('SDE II', 'Globex', 'Pune'),
    );
  });

  it('is stable across calls', () => {
    expect(jobFingerprint('SDE II', 'Acme', 'Pune')).toBe(jobFingerprint('SDE II', 'Acme', 'Pune'));
  });
});

describe('canonicalTitle', () => {
  it('drops bracketed decoration', () => {
    expect(canonicalTitle('Backend Engineer (Remote) [India]')).toBe('backend engineer');
  });

  it('drops requisition ids', () => {
    expect(canonicalTitle('Data Engineer - JR-2291')).toBe('data engineer');
    expect(canonicalTitle('Data Engineer Req #88213')).toBe('data engineer');
  });

  it('drops gendered suffixes used on European boards', () => {
    expect(canonicalTitle('Software Engineer (m/f/d)')).toBe('software engineer');
  });

  it('keeps the characters that distinguish real technologies', () => {
    expect(canonicalTitle('C++ / C# Developer')).toBe('c++ c# developer');
  });
});

describe('canonicalCompany', () => {
  it('strips legal and generic suffixes', () => {
    expect(canonicalCompany('Acme Technologies Pvt. Ltd.')).toBe('acme');
    expect(canonicalCompany('Acme Solutions India Private Limited')).toBe('acme');
  });

  it('keeps a distinguishing word that is not a suffix', () => {
    expect(canonicalCompany('Acme Health Inc')).toBe('acme health');
  });
});

describe('canonicalLocation', () => {
  it('reduces a full address to its city', () => {
    expect(canonicalLocation('Bengaluru, Karnataka, India')).toBe('bangalore');
  });

  it('applies city aliases in both directions of common usage', () => {
    expect(canonicalLocation('Gurugram')).toBe('gurgaon');
    expect(canonicalLocation('New Delhi, India')).toBe('delhi');
  });

  it('strips work-arrangement words that are not part of the place', () => {
    expect(canonicalLocation('Pune (Hybrid)')).toBe('pune');
    expect(canonicalLocation('Chennai - Remote')).toBe('chennai');
  });
});

describe('companySlug', () => {
  it('is url-safe and stable', () => {
    expect(companySlug('Acme Health Inc')).toBe('acme-health');
  });

  it('hashes rather than colliding when a name is entirely suffixes', () => {
    const a = companySlug('Pvt Ltd');
    const b = companySlug('Private Limited');

    expect(a).toMatch(/^c-[0-9a-f]{10}$/);
    expect(a).not.toBe(b);
  });
});

describe('normalizeSalary', () => {
  it('prefers structured numbers over prose', () => {
    const salary = normalizeSalary(
      rawJob({
        salaryMin: 120_000,
        salaryMax: 150_000,
        salaryCurrency: 'USD',
        salaryPeriod: 'year',
        salaryRaw: 'Competitive, $120k-$150k plus equity',
      }),
    );

    expect(salary.annualMin).toBe(120_000);
    expect(salary.annualMax).toBe(150_000);
    expect(salary.currency).toBe('USD');
    expect(salary.raw).toBe('Competitive, $120k-$150k plus equity');
  });

  it('uses raw salary wording for missing structured currency and period metadata', () => {
    const salary = normalizeSalary(
      rawJob({
        salaryMin: 80_000,
        salaryMax: 100_000,
        salaryRaw: '$80,000-$100,000 per month',
      }),
    );

    expect(salary).toMatchObject({
      min: 80_000,
      max: 100_000,
      currency: 'USD',
      period: 'month',
      annualMin: 960_000,
      annualMax: 1_200_000,
    });
  });

  it('does not annualise structured amounts when the pay period is unknown', () => {
    const salary = normalizeSalary(
      rawJob({
        salaryMin: 80_000,
        salaryMax: 100_000,
        salaryCurrency: 'USD',
      }),
    );

    expect(salary).toMatchObject({ period: null, annualMin: null, annualMax: null });
    expect(formatSalary(salary)).toBe('USD 80000–100000 (pay period not stated)');
  });

  it('keeps unstructured amounts without an explicit pay period out of annual values', () => {
    const salary = normalizeSalary(rawJob({ salaryRaw: '$80,000 - $100,000' }));

    expect(salary).toMatchObject({
      period: null,
      min: 80_000,
      max: 100_000,
      annualMin: null,
      annualMax: null,
    });
    expect(formatSalary(salary)).toBe('$80,000 - $100,000 (pay period not stated)');
  });

  it('normalizes structured currency codes and keeps structured metadata authoritative', () => {
    const salary = normalizeSalary(
      rawJob({
        salaryMin: 80_000,
        salaryMax: 100_000,
        salaryCurrency: ' eur ',
        salaryPeriod: 'year',
        salaryRaw: '$80,000-$100,000 per month',
      }),
    );

    expect(salary).toMatchObject({
      currency: 'EUR',
      period: 'year',
      annualMin: 80_000,
      annualMax: 100_000,
    });
  });

  it('annualises a monthly figure', () => {
    const salary = normalizeSalary(
      rawJob({ salaryMin: 100_000, salaryCurrency: 'INR', salaryPeriod: 'month' }),
    );

    expect(salary.annualMin).toBe(1_200_000);
  });

  it('swaps a min and max sent the wrong way round', () => {
    const salary = normalizeSalary(rawJob({ salaryMin: 150_000, salaryMax: 120_000 }));

    expect(salary.min).toBe(120_000);
    expect(salary.max).toBe(150_000);
  });

  it('parses Indian prose when there are no numeric fields', () => {
    const salary = normalizeSalary(rawJob({ salaryRaw: '18-24 LPA' }));

    expect(salary.annualMin).toBe(1_800_000);
    expect(salary.annualMax).toBe(2_400_000);
  });

  it('stays null for an undisclosed salary rather than reporting zero', () => {
    const salary = normalizeSalary(rawJob({ salaryRaw: 'Not disclosed' }));

    expect(salary.annualMin).toBeNull();
    expect(salary.annualMax).toBeNull();
    expect(salary.raw).toBe('Not disclosed');
  });

  it('ignores a zero sent in place of a missing number', () => {
    const salary = normalizeSalary(rawJob({ salaryMin: 0, salaryMax: 0 }));

    expect(salary.min).toBeNull();
    expect(salary.max).toBeNull();
  });
});

describe('normalizeSalary compensation components', () => {
  it('normalises components at the boundary without inventing figures', () => {
    const salary = normalizeSalary(
      rawJob({
        salaryMin: 100,
        salaryMax: 120,
        salaryCurrency: 'usd',
        salaryPeriod: 'year',
        compensationComponents: [
          { kind: 'base', min: 120, max: 100, currency: 'usd', period: 'year' },
          {
            kind: 'equity',
            min: 0.1,
            max: 0.2,
            currency: 'USD',
            period: 'year',
            unit: 'percent',
          },
          { kind: 'bonus', min: -5, max: Number.NaN, currency: 'not-a-code', period: 'year' },
        ],
      }),
    );
    expect(salary.components).toEqual([
      { kind: 'base', min: 100, max: 120, currency: 'USD', period: 'year' },
      { kind: 'equity', min: 0.1, max: 0.2, currency: null, period: null, unit: 'percent' },
      { kind: 'bonus', min: null, max: null, currency: null, period: 'year' },
    ]);
  });

  it('caps the component list at the schema maximum', () => {
    const salary = normalizeSalary(
      rawJob({
        compensationComponents: Array.from({ length: 25 }, () => ({
          kind: 'other' as const,
          min: 1,
          max: 1,
          currency: 'USD',
          period: 'year' as const,
        })),
      }),
    );
    expect(salary.components).toHaveLength(20);
  });
});

describe('normalizeLocation', () => {
  it('tidies separators', () => {
    expect(normalizeLocation('Pune|Maharashtra', false)).toBe('Pune, Maharashtra');
  });

  it('re-cases a shouted location', () => {
    expect(normalizeLocation('BENGALURU, INDIA', false)).toBe('Bengaluru, India');
  });

  it('leaves a correctly cased location alone, including state codes', () => {
    expect(normalizeLocation('Bengaluru, KA', false)).toBe('Bengaluru, KA');
  });

  it('canonicalizes spaced hyphen, en dash, and em dash work-arrangement suffixes', () => {
    expect(canonicalLocation('Pune - Hybrid')).toBe('pune');
    expect(canonicalLocation('Pune – Hybrid')).toBe('pune');
    expect(canonicalLocation('Pune — Hybrid')).toBe('pune');
  });
});

describe('normalizeDate', () => {
  it('does not turn an impossible source calendar day into a valid posting date', () => {
    const job = normalizeJob(rawJob({ postedAt: '2026-02-30' }), { now: NOW });
    expect(job.postedAt).toBeNull();
    expect(normalizeDate('2026-04-31T12:30:00+05:30', NOW)).toBeNull();
    expect(normalizeDate('2024-02-29T00:30:00+05:30', NOW)).toBe('2024-02-28T19:00:00.000Z');
  });

  it('accepts ISO strings', () => {
    expect(normalizeDate('2026-02-20T10:00:00Z', NOW)).toBe('2026-02-20T10:00:00.000Z');
  });

  it('accepts epoch seconds and milliseconds', () => {
    expect(normalizeDate(1_771_286_400, NOW)).toBe('2026-02-17T00:00:00.000Z');
    expect(normalizeDate(1_771_286_400_000, NOW)).toBe('2026-02-17T00:00:00.000Z');
  });

  it('accepts numeric strings', () => {
    expect(normalizeDate('1771286400', NOW)).toBe('2026-02-17T00:00:00.000Z');
  });

  it('clamps a future date to now instead of dropping the listing', () => {
    expect(normalizeDate('2027-01-01T00:00:00Z', NOW)).toBe('2026-03-01T00:00:00.000Z');
  });

  it('returns null for unparseable and absent values', () => {
    expect(normalizeDate('last Tuesday', NOW)).toBeNull();
    expect(normalizeDate('', NOW)).toBeNull();
    expect(normalizeDate(undefined, NOW)).toBeNull();
    expect(normalizeDate(null, NOW)).toBeNull();
  });

  it('rejects an epoch-zero artefact', () => {
    expect(normalizeDate(0, NOW)).toBeNull();
    expect(normalizeDate('1970-01-01T00:00:00Z', NOW)).toBeNull();
  });
});

describe('normalizeUrl', () => {
  it('accepts https and upgrades http, which downstream link schemas would refuse', () => {
    expect(normalizeUrl('https://example.com/jobs/1')).toBe('https://example.com/jobs/1');
    expect(normalizeUrl('http://example.com/jobs/1')).toBe('https://example.com/jobs/1');
  });

  it('upgrades an http source url and falls back to it for the apply link', () => {
    const job = normalizeJob(
      rawJob({ sourceUrl: 'http://example.com/jobs/1', applyUrl: undefined }),
      { now: NOW },
    );
    expect(job.sourceUrl).toBe('https://example.com/jobs/1');
    expect(job.applyUrl).toBe('https://example.com/jobs/1');
  });

  it('rejects relative, empty and non-http urls', () => {
    expect(normalizeUrl('/jobs/1')).toBeNull();
    expect(normalizeUrl('  ')).toBeNull();
    expect(normalizeUrl(undefined)).toBeNull();
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('mailto:careers@example.com')).toBeNull();
  });
});

describe('dedupeJobs', () => {
  const atsFull = normalizeJob(
    rawJob({ source: 'greenhouse', description: FULL_JD, postedAt: '2026-02-20T00:00:00Z' }),
    { now: NOW },
  );
  const scrapedThin = normalizeJob(
    rawJob({
      source: 'naukri',
      sourceJobId: 'n-77',
      companyName: 'Acme',
      location: 'Bangalore',
      hasFullDescription: false,
      description: 'Senior Backend Engineer at Acme.',
      salaryRaw: '28-42 LPA',
      sourceUrl: 'https://naukri.com/job/77',
    }),
    { now: NOW },
  );

  it('collapses the same opening seen through two sources', () => {
    expect(dedupeJobs([atsFull, scrapedThin])).toHaveLength(1);
  });

  it('keeps the copy with the full description', () => {
    const [merged] = dedupeJobs([scrapedThin, atsFull]);

    expect(merged?.source).toBe('greenhouse');
    expect(merged?.hasFullDescription).toBe(true);
  });

  it('backfills the salary the winning copy was missing', () => {
    const [merged] = dedupeJobs([atsFull, scrapedThin]);

    expect(merged?.salary.annualMin).toBe(2_800_000);
  });

  it('collapses an exact source record after its title or location changes', () => {
    const revised = normalizeJob(
      rawJob({
        source: atsFull.source,
        sourceJobId: atsFull.sourceJobId,
        sourceUrl: atsFull.sourceUrl,
        title: 'Staff Backend Engineer',
        location: 'Hyderabad',
        description: FULL_JD,
      }),
      { now: NOW + 1000 },
    );
    expect(revised.fingerprint).not.toBe(atsFull.fingerprint);

    expect(dedupeJobs([atsFull, revised])).toEqual(dedupeJobs([revised, atsFull]));
    const [current, ...extra] = dedupeJobs([atsFull, revised]);
    expect(extra).toHaveLength(0);
    expect(current).toMatchObject({
      title: revised.title,
      location: revised.location,
      fingerprint: revised.fingerprint,
      firstSeenAt: atsFull.firstSeenAt,
      lastSeenAt: revised.lastSeenAt,
    });
  });

  it('chooses a richer copy without assuming recency when observations share the same time', () => {
    const revised = normalizeJob(
      rawJob({
        source: atsFull.source,
        sourceJobId: atsFull.sourceJobId,
        sourceUrl: atsFull.sourceUrl,
        title: 'Staff Backend Engineer',
        description: FULL_JD + '\n' + 'Additional role responsibilities. '.repeat(20),
      }),
      { now: NOW },
    );
    const forward = dedupeJobs([atsFull, revised]);
    expect(forward).toHaveLength(1);
    expect(forward[0]?.title).toBe(revised.title);
    expect(forward).toEqual(dedupeJobs([revised, atsFull]));
  });

  it('still reconciles a compatible cross-source copy against the selected revision', () => {
    const revised = {
      ...atsFull,
      title: 'Staff Engineer',
      fingerprint: 'revised',
      lastSeenAt: '2026-03-02T00:00:00.000Z',
    };
    const syndicated = { ...scrapedThin, fingerprint: revised.fingerprint };
    const result = dedupeJobs([atsFull, syndicated, revised]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      title: revised.title,
      fingerprint: revised.fingerprint,
      salary: syndicated.salary,
    });
  });

  it('retains conflicting roles even when a provider reuses the same ID and URL', () => {
    const contract = {
      ...atsFull,
      title: 'Consulting Architect',
      fingerprint: 'different-role',
      employmentType: 'contract' as const,
    };
    const permanent = { ...atsFull, employmentType: 'fulltime' as const };
    expect(dedupeJobs([permanent, contract])).toHaveLength(2);
    expect(
      dedupeJobs([atsFull, { ...contract, company: { ...atsFull.company, id: 'other' } }]),
    ).toHaveLength(2);
  });

  it('keeps a reused source ID on a different posting URL distinct', () => {
    const other = normalizeJob(
      rawJob({
        source: atsFull.source,
        sourceJobId: atsFull.sourceJobId,
        title: 'Other role',
        sourceUrl: 'https://boards.greenhouse.io/another-employer/jobs/42',
      }),
      { now: NOW },
    );
    expect(dedupeJobs([atsFull, other])).toHaveLength(2);
  });

  it('keeps genuinely different jobs apart', () => {
    const other = normalizeJob(
      rawJob({
        title: 'Frontend Engineer',
        sourceJobId: '4002',
        sourceUrl: 'https://boards.greenhouse.io/acme/jobs/4002',
      }),
      { now: NOW },
    );

    expect(dedupeJobs([atsFull, other])).toHaveLength(2);
  });

  it('returns an empty array for no input', () => {
    expect(dedupeJobs([])).toEqual([]);
  });

  it('keeps two distinct reqs from the same source apart, even with an identical title, company and city', () => {
    const reqOne = normalizeJob(
      rawJob({ sourceJobId: '9001', description: 'Owns the payments platform.' }),
      { now: NOW },
    );
    const reqTwo = normalizeJob(
      rawJob({ sourceJobId: '9002', description: 'Owns the fraud-detection platform.' }),
      { now: NOW },
    );

    const result = dedupeJobs([reqOne, reqTwo]);

    expect(result).toHaveLength(2);
    expect(result[0]?.fingerprint).not.toBe(result[1]?.fingerprint);
    // Distinct from the raw content fingerprint too: a genuinely different req
    // must not silently keep the identity a *merged* posting would have used.
    expect(result.map((job) => job.fingerprint)).not.toContain(reqOne.fingerprint);
  });

  it('gives a split posting a fingerprint that is the same on every call, not run-dependent', () => {
    const reqOne = normalizeJob(rawJob({ sourceJobId: '9001' }), { now: NOW });
    const reqTwo = normalizeJob(rawJob({ sourceJobId: '9002' }), { now: NOW });

    const first = dedupeJobs([reqOne, reqTwo]);
    const second = dedupeJobs([reqTwo, reqOne]);

    expect(new Set(first.map((job) => job.fingerprint))).toEqual(
      new Set(second.map((job) => job.fingerprint)),
    );
  });

  it('does not guess which of two same-source reqs an unrelated source belongs to', () => {
    const reqOne = normalizeJob(rawJob({ sourceJobId: '9001' }), { now: NOW });
    const reqTwo = normalizeJob(rawJob({ sourceJobId: '9002' }), { now: NOW });
    const viaAnotherBoard = normalizeJob(
      rawJob({
        source: 'naukri',
        sourceJobId: 'n-1',
        companyName: 'Acme',
        location: 'Bangalore',
        sourceUrl: 'https://naukri.com/job/1',
      }),
      { now: NOW },
    );

    const result = dedupeJobs([reqOne, reqTwo, viaAnotherBoard]);

    expect(result).toHaveLength(3);
    expect(new Set(result.map((job) => job.fingerprint)).size).toBe(3);
  });

  it('still collapses a genuine cross-source duplicate when no source reports a split', () => {
    // Confirms the split logic did not regress the ordinary multi-board case
    // above: greenhouse + naukri here contribute one id each.
    expect(dedupeJobs([atsFull, scrapedThin])).toHaveLength(1);
  });

  it('keeps same-fingerprint jobs apart when their explicit employment types conflict', () => {
    const fullTime = normalizeJob(
      rawJob({ source: 'greenhouse', sourceJobId: 'fulltime-1', employmentType: 'fulltime' }),
      { now: NOW },
    );
    const contract = normalizeJob(
      rawJob({ source: 'naukri', sourceJobId: 'contract-1', employmentType: 'contract' }),
      { now: NOW },
    );

    const result = dedupeJobs([fullTime, contract]);

    expect(result).toHaveLength(2);
    expect(new Set(result.map((job) => job.fingerprint)).size).toBe(2);
  });

  it('keeps same-fingerprint jobs apart when their explicit experience ranges do not overlap', () => {
    const earlyCareer = normalizeJob(
      rawJob({
        source: 'greenhouse',
        sourceJobId: 'early-1',
        description: 'Requirements: 2-4 years of relevant experience.',
      }),
      { now: NOW },
    );
    const experienced = normalizeJob(
      rawJob({
        source: 'naukri',
        sourceJobId: 'experienced-1',
        description: 'Requirements: 8+ years of relevant experience.',
      }),
      { now: NOW },
    );

    const result = dedupeJobs([earlyCareer, experienced]);

    expect(result).toHaveLength(2);
    expect(new Set(result.map((job) => job.fingerprint)).size).toBe(2);
  });

  it('merges compatible members of a conflicting three-source group deterministically', () => {
    const greenhouse = normalizeJob(
      rawJob({ source: 'greenhouse', sourceJobId: 'greenhouse-1', employmentType: 'fulltime' }),
      { now: NOW },
    );
    const lever = normalizeJob(
      rawJob({ source: 'lever', sourceJobId: 'lever-1', employmentType: 'fulltime' }),
      { now: NOW },
    );
    const naukri = normalizeJob(
      rawJob({ source: 'naukri', sourceJobId: 'naukri-1', employmentType: 'contract' }),
      { now: NOW },
    );

    const forward = dedupeJobs([greenhouse, lever, naukri]);
    const reversed = dedupeJobs([naukri, lever, greenhouse]);

    expect(forward).toHaveLength(2);
    expect(forward.find((job) => job.employmentType === 'fulltime')?.fingerprint).toBe(
      greenhouse.fingerprint,
    );
    expect(forward.find((job) => job.employmentType === 'contract')?.fingerprint).not.toBe(
      naukri.fingerprint,
    );
    expect(forward.map((job) => [job.employmentType, job.fingerprint]).sort()).toEqual(
      reversed.map((job) => [job.employmentType, job.fingerprint]).sort(),
    );
  });

  it('still merges compatible details and treats missing details as unknown', () => {
    const fivePlus = normalizeJob(
      rawJob({
        source: 'greenhouse',
        sourceJobId: 'five-plus-1',
        description: 'Requires 5+ years.',
      }),
      { now: NOW },
    );
    const sixPlus = normalizeJob(
      rawJob({ source: 'naukri', sourceJobId: 'six-plus-1', description: 'Requires 6+ years.' }),
      { now: NOW },
    );
    const unknown = normalizeJob(
      rawJob({ source: 'lever', sourceJobId: 'unknown-years-1', description: 'Apply today.' }),
      { now: NOW },
    );

    expect(dedupeJobs([fivePlus, sixPlus])).toHaveLength(1);
    expect(dedupeJobs([fivePlus, unknown])).toHaveLength(1);
  });
});

describe('mergeDuplicates', () => {
  it('unions tech stacks and widens the seen-at window', () => {
    const a = normalizeJob(rawJob({ description: 'We use Node.js and PostgreSQL.' }), {
      now: Date.parse('2026-02-01T00:00:00Z'),
    });
    const b = normalizeJob(
      rawJob({ source: 'linkedin', description: 'We use Node.js and Redis and Kubernetes.' }),
      { now: NOW },
    );

    const merged = mergeDuplicates(a, b);

    expect(merged.techStack).toEqual(expect.arrayContaining(['PostgreSQL', 'Redis']));
    expect(merged.firstSeenAt).toBe('2026-02-01T00:00:00.000Z');
    expect(merged.lastSeenAt).toBe('2026-03-01T00:00:00.000Z');
  });

  it('treats a role as remote if either copy said so', () => {
    const onsite = normalizeJob(rawJob({ description: FULL_JD }), { now: NOW });
    const remote = normalizeJob(
      rawJob({ source: 'remotive', description: `${FULL_JD}\nFully remote.` }),
      { now: NOW },
    );

    expect(mergeDuplicates(onsite, remote).isRemote).toBe(true);
  });

  it('keeps bonus/equity components from the copy without an annual range', () => {
    const withRange = normalizeJob(
      rawJob({
        description: FULL_JD,
        salaryMin: 2_800_000,
        salaryMax: 4_200_000,
        salaryCurrency: 'INR',
        salaryPeriod: 'year',
      }),
      { now: NOW },
    );
    const withComponents = normalizeJob(
      rawJob({
        source: 'jsearch',
        description: 'Short copy.',
        compensationComponents: [
          { kind: 'equity', min: 0.1, max: 0.2, currency: null, period: null, unit: 'percent' },
          { kind: 'bonus', min: 200_000, max: 300_000, currency: 'INR', period: 'year' },
        ],
      }),
      { now: NOW },
    );

    const merged = mergeDuplicates(withRange, withComponents);
    expect(merged.salary.annualMin).toBe(2_800_000);
    expect(merged.salary.annualMax).toBe(4_200_000);
    expect(merged.salary.components).toEqual([
      { kind: 'equity', min: 0.1, max: 0.2, currency: null, period: null, unit: 'percent' },
      { kind: 'bonus', min: 200_000, max: 300_000, currency: 'INR', period: 'year' },
    ]);
    // Order must not matter for the stated facts that survive.
    expect(mergeDuplicates(withComponents, withRange).salary).toEqual(merged.salary);
  });

  it('keeps stated-only pay instead of an empty salary from the richer copy', () => {
    const rich = normalizeJob(rawJob({ description: FULL_JD }), { now: NOW });
    const statedOnly = normalizeJob(
      rawJob({
        source: 'jsearch',
        description: 'Short copy.',
        compensationComponents: [
          { kind: 'equity', min: 0.5, max: null, currency: null, period: null, unit: 'percent' },
        ],
      }),
      { now: NOW },
    );

    const merged = mergeDuplicates(rich, statedOnly);
    expect(merged.salary.annualMin).toBeNull();
    expect(merged.salary.components).toHaveLength(1);
    expect(merged.salary.components?.[0]?.kind).toBe('equity');
  });

  it('never combines bounds across copies into a range neither stated', () => {
    const floorOnly = normalizeJob(
      rawJob({
        description: FULL_JD,
        salaryMin: 2_800_000,
        salaryCurrency: 'INR',
        salaryPeriod: 'year',
      }),
      { now: NOW },
    );
    const ceilingOnly = normalizeJob(
      rawJob({
        source: 'jsearch',
        description: 'Short copy.',
        salaryMax: 4_200_000,
        salaryCurrency: 'INR',
        salaryPeriod: 'year',
      }),
      { now: NOW },
    );

    const merged = mergeDuplicates(floorOnly, ceilingOnly);
    expect(merged.salary.annualMin).toBe(2_800_000);
    expect(merged.salary.annualMax).toBeNull();
  });

  it('prefers an ATS copy over an aggregator copy of equal richness', () => {
    const ats = normalizeJob(rawJob({ source: 'lever', description: FULL_JD }), { now: NOW });
    const aggregator = normalizeJob(rawJob({ source: 'jsearch', description: FULL_JD }), {
      now: NOW,
    });

    expect(mergeDuplicates(aggregator, ats).source).toBe('lever');
  });
});

describe('canonicalisers on hostile input (S1-F024)', () => {
  it('finishes in bounded time on long runs of unclosed brackets', () => {
    const started = performance.now();
    canonicalTitle('('.repeat(120_000));
    canonicalCompany('('.repeat(120_000));
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it('still strips realistic board decoration from titles and companies', () => {
    expect(canonicalTitle('Senior Engineer (m/f/d) [Berlin] (Remote)')).toBe(
      canonicalTitle('Senior Engineer'),
    );
    expect(canonicalCompany('Acme Technologies Pvt Ltd (India)')).toBe(canonicalCompany('Acme'));
  });
});

describe('location normalisation on hostile whitespace (S1-F025)', () => {
  it('finishes in bounded time on long runs of spaces, tabs and dashes', () => {
    const started = performance.now();
    normalizeLocation(' '.repeat(60_000), false);
    normalizeLocation('\t'.repeat(60_000), false);
    canonicalLocation(' '.repeat(60_000));
    canonicalTitle('-'.repeat(60_000));
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it('keeps the separators and the city the same as before the change', () => {
    expect(normalizeLocation('Bengaluru , Karnataka|India', false)).toBe(
      'Bengaluru, Karnataka, India',
    );
    expect(normalizeLocation('  Pune   /  Hybrid ', false)).toBe('Pune, Hybrid');
    expect(canonicalLocation('Bengaluru, Karnataka, India')).toBe('bangalore');
    expect(canonicalLocation('Pune  -  Hybrid')).toBe('pune');
  });
});

describe('salary plausibility (S1-F026)', () => {
  it('leaves an absurd annualised figure unknown and keeps the board wording', () => {
    const salary = normalizeSalary({
      salaryMin: 1e300,
      salaryMax: 1e300,
      salaryPeriod: 'hour',
      salaryRaw: 'huge',
    } as never);
    expect(salary.annualMin).toBeNull();
    expect(salary.annualMax).toBeNull();
    expect(salary.raw).toBe('huge');
  });

  it('still annualises an ordinary hourly rate', () => {
    const salary = normalizeSalary({ salaryMin: 50, salaryMax: 60, salaryPeriod: 'hour' } as never);
    expect(salary.annualMin).toBe(104_000);
    expect(salary.annualMax).toBe(124_800);
  });
});

describe('per-source normalization acceptance (5.08)', () => {
  it('normalizes a minimal listing from every registered source to the canonical job shape', async () => {
    const { createProviders, missingProviders } = await import('./registry.js');
    const providers = createProviders();
    // The matrix is complete by construction: every built provider is
    // exercised, and the two vocabulary-only sources stay explicit.
    expect(missingProviders(providers)).toEqual(['foundit', 'cutshort']);
    expect(providers.length).toBeGreaterThan(0);
    for (const provider of providers) {
      const job = normalizeJob(
        rawJob({
          source: provider.id,
          sourceJobId: `acceptance-${provider.id}`,
          description: undefined,
          hasFullDescription: false,
          salaryMin: undefined,
          salaryMax: undefined,
          postedAt: undefined,
          applyUrl: undefined,
        }),
        { now: NOW },
      );
      // Canonical shape validates, provenance is preserved, and nothing
      // the source did not state is invented: no salary, no posting date,
      // no full-description claim, apply falls back to the source link.
      expect(jobSchema.parse(job), provider.id).toEqual(job);
      expect(job.source, provider.id).toBe(provider.id);
      expect(job.sourceJobId, provider.id).toBe(`acceptance-${provider.id}`);
      expect(job.fingerprint, provider.id).toMatch(/^[0-9a-f]{16}$/);
      expect(job.id, provider.id).toBe(job.fingerprint);
      expect(job.salary.annualMin, provider.id).toBeNull();
      expect(job.salary.annualMax, provider.id).toBeNull();
      expect(job.postedAt, provider.id).toBeNull();
      expect(job.hasFullDescription, provider.id).toBe(false);
      expect(job.applyUrl, provider.id).toBe(job.sourceUrl);
      expect(job.firstSeenAt, provider.id).toBe(new Date(NOW).toISOString());
      expect(job.lastSeenAt, provider.id).toBe(job.firstSeenAt);
    }
  });

  it('gives the same posting from two sources one fingerprint for deduplication', () => {
    const fromAts = normalizeJob(rawJob({ source: 'greenhouse' }), { now: NOW });
    const fromFeed = normalizeJob(
      rawJob({
        source: 'remotive',
        sourceJobId: 'feed-9',
        sourceUrl: 'https://remotive.com/remote-jobs/9',
      }),
      { now: NOW },
    );
    expect(fromFeed.fingerprint).toBe(fromAts.fingerprint);
    expect(fromFeed.source).not.toBe(fromAts.source);
  });
});

describe('dedupeJobs salary conflicts and provenance stability', () => {
  const paid = (source: 'greenhouse' | 'naukri' | 'lever', id: string, salaryRaw: string) =>
    normalizeJob(
      rawJob({
        source,
        sourceJobId: id,
        description: FULL_JD,
        salaryRaw,
        sourceUrl: `https://example.test/${source}/${id}`,
      }),
      { now: NOW },
    );

  it('keeps strongly disjoint salary ranges apart as different requisitions', () => {
    const juniorBand = paid('greenhouse', 's-1', '8-12 LPA');
    const seniorBand = paid('naukri', 's-2', '40-55 LPA');
    expect(juniorBand.fingerprint).toBe(seniorBand.fingerprint);
    const result = dedupeJobs([juniorBand, seniorBand]);
    expect(result).toHaveLength(2);
    expect(new Set(result.map((job) => job.fingerprint)).size).toBe(2);
  });

  it('still merges merely disjoint ranges that reporting variance explains', () => {
    const base = paid('greenhouse', 's-3', '28-32 LPA');
    const total = paid('naukri', 's-4', '36-42 LPA');
    expect(dedupeJobs([base, total])).toHaveLength(1);
  });

  it('never compares salary ranges across currencies', () => {
    const inr = paid('greenhouse', 's-5', '8-12 LPA');
    const usd = {
      ...paid('naukri', 's-6', '40-55 LPA'),
      salary: {
        raw: '$150k-$200k',
        min: 150_000,
        max: 200_000,
        currency: 'USD',
        period: 'year' as const,
        annualMin: 150_000,
        annualMax: 200_000,
      },
    };
    expect(dedupeJobs([inr, usd])).toHaveLength(1);
  });

  it('keeps the merged fingerprint stable when provider coverage shrinks', () => {
    const a = paid('greenhouse', 's-7', '28-42 LPA');
    const b = paid('naukri', 's-8', '30-44 LPA');
    const c = paid('lever', 's-9', '29-43 LPA');
    const full = dedupeJobs([a, b, c]);
    const subset = dedupeJobs([a, b]);
    expect(full).toHaveLength(1);
    expect(subset).toHaveLength(1);
    expect(subset[0]?.fingerprint).toBe(full[0]?.fingerprint);
    // Provenance members shrink with coverage; identity does not move.
    const members: string[] = [];
    dedupeJobs([a, b], (_job, group) => members.push(...group.map((job) => job.source)));
    expect(members.sort()).toEqual(['greenhouse', 'naukri']);
  });
});

describe('normalize boundary regressions', () => {
  it('drops over-long links instead of failing downstream validation', () => {
    expect(normalizeUrl(`https://example.com/${'a'.repeat(5000)}`)).toBeNull();
    const job = normalizeJob(
      rawJob({
        applyUrl: `https://example.com/apply/${'a'.repeat(5000)}`,
        companyWebsite: `https://example.com/${'b'.repeat(5000)}`,
      }),
      { now: NOW },
    );
    expect(job.applyUrl).toBe(job.sourceUrl);
    expect(job.company.website).toBeNull();
  });

  it('survives an invalid injected clock', () => {
    expect(normalizeDate('2026-02-20T10:00:00Z', Number.NaN)).toBe('2026-02-20T10:00:00.000Z');
  });

  it('merge never fabricates an experience band and keeps the freshest posted date', () => {
    const rich = normalizeJob(
      rawJob({
        description: `${FULL_JD}\nRequires 5+ years of experience.`,
        postedAt: '2026-01-01T00:00:00Z',
      }),
      { now: NOW },
    );
    const fresh = normalizeJob(
      rawJob({
        source: 'jsearch',
        description: 'Up to 3 years of experience.',
        postedAt: '2026-02-25T00:00:00Z',
      }),
      { now: NOW },
    );
    const merged = mergeDuplicates(rich, fresh);
    expect(merged.requiredYears).toEqual(rich.requiredYears);
    expect(merged.requiredYears.min).not.toBeNull();
    expect(merged.postedAt).toBe('2026-02-25T00:00:00.000Z');
  });
});

describe('companySlug non-ASCII identity', () => {
  it('hashes a non-ASCII name instead of colliding on its ASCII part', () => {
    const mixed = companySlug('Acme తెలుగు');
    expect(mixed).toMatch(/^c-[0-9a-f]{10}$/);
    expect(mixed).not.toBe(companySlug('Acme'));
    expect(companySlug('Acme Health Inc')).toBe('acme-health');
  });
});

describe('slice B regressions — bounded fields and dedupe currency case', () => {
  it('bounds over-long board fields instead of losing the posting at storage validation', () => {
    const job = normalizeJob(
      rawJob({
        title: `Backend Engineer ${'x'.repeat(600)}`,
        companyName: 'y'.repeat(600),
        location: 'z'.repeat(600),
        description: 'd'.repeat(150_000),
        sourcePublisher: 'p'.repeat(300),
        salaryRaw: 's'.repeat(5_000),
      }),
      { now: NOW },
    );
    expect(job.title.length).toBeLessThanOrEqual(500);
    expect(job.company.name.length).toBeLessThanOrEqual(500);
    expect(job.location.length).toBeLessThanOrEqual(500);
    expect(job.descriptionText.length).toBeLessThanOrEqual(100_000);
    expect(job.sourcePublisher?.length).toBeLessThanOrEqual(200);
    expect(job.salary.raw?.length).toBeLessThanOrEqual(1_000);
  });

  it('keeps over-long source ids distinct and fills an empty id from the fingerprint', () => {
    const prefix = 'a'.repeat(300);
    const one = normalizeJob(rawJob({ sourceJobId: `${prefix}1` }), { now: NOW });
    const two = normalizeJob(rawJob({ sourceJobId: `${prefix}2` }), { now: NOW });
    expect(one.sourceJobId.length).toBeLessThanOrEqual(256);
    expect(one.sourceJobId).not.toBe(two.sourceJobId);
    const empty = normalizeJob(rawJob({ sourceJobId: '  ' }), { now: NOW });
    expect(empty.sourceJobId).toBe(empty.fingerprint);
  });

  it('a lowercase currency still conflicts with an uppercase range in dedupe', () => {
    const low = normalizeJob(
      rawJob({
        salaryMin: 500_000,
        salaryMax: 600_000,
        salaryCurrency: 'INR',
        salaryPeriod: 'year',
      }),
      { now: NOW },
    );
    const high = normalizeJob(
      rawJob({
        source: 'lever',
        sourceJobId: '9',
        sourceUrl: 'https://jobs.lever.co/acme/9',
        salaryMin: 2_000_000,
        salaryMax: 2_200_000,
        salaryCurrency: 'INR',
        salaryPeriod: 'year',
      }),
      { now: NOW },
    );
    const legacy = { ...high, salary: { ...high.salary, currency: 'inr' } };
    expect(dedupeJobs([low, high])).toHaveLength(2);
    expect(dedupeJobs([low, legacy])).toHaveLength(2);
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { leadTrustEvidence, type LeadTrustInput } from './lead-trust.js';

function lead(overrides: Partial<LeadTrustInput> = {}): LeadTrustInput {
  return {
    applyUrl: 'https://jobs.lever.co/acme/1',
    sourceUrl: 'https://jobs.lever.co/acme/1',
    source: 'lever',
    title: 'Frontend Engineer',
    description: 'Build React apps with our platform team.',
    ...overrides,
  };
}

const codes = (input: LeadTrustInput) => leadTrustEvidence(input).observations.map((o) => o.code);

test('saved lead shows the same employer-domain evidence as search (9.03)', () => {
  const evidence = leadTrustEvidence(lead());
  assert.equal(evidence.level, 'evidence');
  assert.ok(codes(lead()).includes('apply-on-ats'));
  assert.ok(codes(lead()).includes('source-employer-board'));

  const mismatch = leadTrustEvidence(
    lead({
      applyUrl: 'https://acme-jobs.example.net/apply',
      sourceUrl: 'https://aggregator.example/jobs/1',
      source: 'remoteok',
      companyWebsite: 'https://acme.example',
    }),
  );
  assert.equal(mismatch.level, 'review');
  assert.ok(mismatch.observations.some((o) => o.code === 'apply-domain-differs'));
});

test('manual save-from-URL lead reads as added by the candidate, not aggregator', () => {
  const manual = leadTrustEvidence(
    lead({
      applyUrl: 'https://careers.acme.example/jobs/1',
      sourceUrl: 'https://careers.acme.example/jobs/1',
      source: 'manual',
      sourceLinks: [{ source: 'manual', url: 'https://careers.acme.example/jobs/1' }],
      companyWebsite: null,
    }),
  );
  assert.ok(manual.observations.some((o) => o.code === 'source-manual'));
  assert.ok(!manual.observations.some((o) => o.code === 'source-aggregator'));
  // No recorded company website stays unknown, never a mismatch.
  assert.ok(manual.observations.some((o) => o.code === 'employer-domain-unknown'));
  assert.equal(manual.level, 'unknown');
});

test('a suspicious extra recorded source link cautions behind clean primary links', () => {
  const result = leadTrustEvidence(
    lead({
      sourceLinks: [
        { source: 'lever', url: 'https://jobs.lever.co/acme/1' },
        { source: 'remoteok', url: 'http://bit.ly/acme-job' },
        { source: 'himalayas', url: 'https://185.10.10.10/login' },
      ],
    }),
  );
  assert.equal(result.level, 'review');
  const resultCodes = result.observations.map((o) => o.code);
  assert.ok(resultCodes.includes('source-link-url-non-https-scheme'));
  assert.ok(resultCodes.includes('source-link-url-url-shortener-host'));
  assert.ok(resultCodes.includes('source-link-url-ip-literal-host'));
  // Observation codes stay unique for list rendering.
  assert.equal(new Set(resultCodes).size, resultCodes.length);
});

test('extra links already assessed or merely long are never double-counted', () => {
  const result = leadTrustEvidence(
    lead({
      applyUrl: 'http://bit.ly/abc',
      sourceUrl: 'https://jobs.lever.co/acme/1',
      sourceLinks: [
        { source: 'remoteok', url: 'http://bit.ly/abc' },
        { source: 'himalayas', url: `https://aggregator.example/jobs/1?${'t=abc&'.repeat(120)}` },
        { source: 'himalayas', url: 'http://bit.ly/other' },
        { source: 'remoteok', url: 'http://tinyurl.com/other' },
      ],
    }),
  );
  // The apply link's shortener is reported once; two further shortener
  // source links collapse to one source-link observation per code.
  assert.equal(result.observations.filter((o) => o.code === 'url-url-shortener-host').length, 1);
  assert.equal(
    result.observations.filter((o) => o.code === 'source-link-url-url-shortener-host').length,
    1,
  );
  assert.ok(!result.observations.some((o) => o.code.includes('very-long-url')));
});

import { describe, expect, it } from 'vitest';
import {
  assessJobTrust,
  employerDomainCheck,
  scamIndicators,
  sourceVerification,
} from './job-trust.js';

describe('employerDomainCheck (6.03)', () => {
  it('supports ATS and same-domain apply links', () => {
    expect(
      employerDomainCheck({ applyUrl: 'https://boards.greenhouse.io/acme/jobs/1' })[0]?.code,
    ).toBe('apply-on-ats');
    expect(
      employerDomainCheck({
        companyWebsite: 'https://www.acme.co.in',
        applyUrl: 'https://careers.acme.co.in/j/1',
      })[0]?.code,
    ).toBe('apply-on-employer-domain');
  });
  it('cautions on domain mismatch and free-email careers contact; unknown stays unknown', () => {
    const codes = employerDomainCheck({
      companyWebsite: 'https://acme.com',
      careersEmail: 'hr@gmail.com',
      applyUrl: 'https://acme-jobs.example.net/apply',
    }).map((o) => o.code);
    expect(codes).toContain('apply-domain-differs');
    expect(codes).toContain('careers-email-free-host');
    expect(employerDomainCheck({ applyUrl: 'https://example.com/j' })[0]?.kind).toBe('unknown');
  });
});

describe('sourceVerification (6.04) and scamIndicators (6.08)', () => {
  it('distinguishes employer board from aggregator without claiming safety', () => {
    expect(sourceVerification('greenhouse').kind).toBe('supporting');
    expect(sourceVerification('adzuna', 'LinkedIn').message).toContain('LinkedIn');
    expect(sourceVerification('adzuna').kind).toBe('unknown');
  });
  it('flags fee, OTP, chat-only and guaranteed-job text; clean text is silent', () => {
    const codes = scamIndicators(
      'Pay a refundable registration fee. Share OTP now. Contact on WhatsApp only. Guaranteed job, no interview.',
    ).map((o) => o.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'asks-for-fee',
        'bank-details-upfront',
        'chat-only-contact',
        'no-interview',
      ]),
    );
    expect(
      scamIndicators('Build React apps with our platform team. Interview process: two rounds.'),
    ).toEqual([]);
  });
});

describe('assessJobTrust (6.09)', () => {
  it('review level when any caution exists, evidence only from supporting observations', () => {
    const review = assessJobTrust({
      applyUrl: 'http://bit.ly/abc',
      source: 'adzuna',
      description: 'Pay processing fee via UPI.',
    });
    expect(review.level).toBe('review');
    const evidence = assessJobTrust({
      applyUrl: 'https://jobs.lever.co/acme/1',
      source: 'lever',
      description: 'Real role.',
    });
    expect(evidence.level).toBe('evidence');
    expect(JSON.stringify(evidence)).not.toMatch(/\bsafe\b/i);
  });
});

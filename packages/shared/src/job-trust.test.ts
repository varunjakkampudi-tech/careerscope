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
  it('a candidate-entered manual lead is unknown, never an aggregator copy (9.03)', () => {
    const manual = sourceVerification('manual');
    expect(manual.code).toBe('source-manual');
    expect(manual.kind).toBe('unknown');
    expect(manual.message).toContain('Added by you');
    expect(manual.message).not.toMatch(/aggregator|board listing/i);
    // Case/whitespace variants are the same source, and a publisher string
    // never reframes a manual lead as aggregator-attributed.
    expect(sourceVerification(' Manual ').code).toBe('source-manual');
    expect(sourceVerification('manual', 'LinkedIn').code).toBe('source-manual');
    const assessed = assessJobTrust({
      applyUrl: 'https://careers.acme.example/jobs/1',
      sourceUrl: 'https://careers.acme.example/jobs/1',
      source: 'manual',
      companyWebsite: 'https://acme.example',
    });
    expect(assessed.observations.map((o) => o.code)).toContain('source-manual');
    expect(assessed.observations.map((o) => o.code)).not.toContain('source-aggregator');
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
  it('a suspicious source link cautions even behind a clean ATS apply link', () => {
    const result = assessJobTrust({
      applyUrl: 'https://jobs.lever.co/acme/1',
      sourceUrl: 'http://185.10.10.10/login',
      source: 'lever',
      description: 'Real role.',
    });
    expect(result.level).toBe('review');
    expect(result.observations.map((o) => o.code)).toEqual(
      expect.arrayContaining(['source-url-non-https-scheme', 'source-url-ip-literal-host']),
    );
    // A long aggregator source URL is not, by itself, a caution, and the
    // same URL as the apply link is never double-counted.
    const aggregator = assessJobTrust({
      applyUrl: 'https://jobs.lever.co/acme/1',
      sourceUrl: `https://aggregator.example/jobs/1?${'tracking=abc&'.repeat(60)}`,
      source: 'lever',
    });
    expect(aggregator.level).toBe('evidence');
    const same = assessJobTrust({
      applyUrl: 'http://bit.ly/abc',
      sourceUrl: 'http://bit.ly/abc',
      source: 'adzuna',
    });
    expect(same.observations.filter((o) => o.code.includes('shortener'))).toHaveLength(1);
  });
});

describe('trust domain identity regressions', () => {
  it('a different tenant on shared hosting is a different domain', () => {
    expect(
      employerDomainCheck({
        companyWebsite: 'https://acme.github.io',
        applyUrl: 'https://evil.github.io/apply',
      })[0]?.code,
    ).toBe('apply-domain-differs');
    expect(
      employerDomainCheck({
        companyWebsite: 'https://acme.github.io',
        applyUrl: 'https://acme.github.io/apply',
      })[0]?.code,
    ).toBe('apply-on-employer-domain');
  });
  it('trailing dots are the same host; the email domain follows the last @', () => {
    const codes = employerDomainCheck({
      companyWebsite: 'https://acme.com.',
      careersEmail: 'hr@gmail.com.',
      applyUrl: 'https://careers.acme.com/j',
    }).map((o) => o.code);
    expect(codes).toEqual(['apply-on-employer-domain', 'careers-email-free-host']);
    expect(
      employerDomainCheck({
        companyWebsite: 'https://acme.com',
        careersEmail: 'x@acme.example@evil.example',
        applyUrl: 'https://acme.com/j',
      }).map((o) => o.code),
    ).toEqual(['apply-on-employer-domain']);
  });
  it('warnings and legitimate crypto/gift-card mentions are not scam signals', () => {
    expect(
      scamIndicators(
        'We never charge a fee. Do not pay anyone. Build a cryptocurrency platform; gift card benefits for employees.',
      ),
    ).toEqual([]);
    expect(
      scamIndicators(
        'Never share your OTP. Do not contact us on WhatsApp. Provide bank account details after joining for payroll.',
      ),
    ).toEqual([]);
    // A warning does not launder a real demand in the next sentence.
    expect(
      scamIndicators('We never charge a fee. Pay a registration fee via UPI. Send gift cards.').map(
        (o) => o.code,
      ),
    ).toEqual(expect.arrayContaining(['asks-for-fee', 'gift-card-or-crypto']));
  });
  it('publisher text is bounded, single-line and never a URL', () => {
    expect(sourceVerification(' Greenhouse ').kind).toBe('supporting');
    expect(sourceVerification('adzuna', 'https://evil.example/x').message).not.toContain('evil');
    const long = sourceVerification('adzuna', `Board\n${'A'.repeat(300)}`);
    expect(long.message).not.toContain('\n');
    expect(long.message.length).toBeLessThan(220);
  });
});

describe('slice B regressions — verb-first demands and clause negation', () => {
  it('flags verb-first bank/identity demands', () => {
    expect(scamIndicators('Please share your OTP to verify.').map((o) => o.code)).toContain(
      'bank-details-upfront',
    );
    expect(
      scamIndicators('Send us your bank account details to proceed.').map((o) => o.code),
    ).toContain('bank-details-upfront');
    // The warning form of the same sentence stays clean.
    expect(scamIndicators('Never share your OTP with anyone.')).toEqual([]);
    expect(scamIndicators('Do not send bank account details to anyone.')).toEqual([]);
  });

  it('flags a fee stated as payable, not a fee stated as not payable', () => {
    expect(
      scamIndicators('Registration fee of Rs 5000 is payable before joining.').map((o) => o.code),
    ).toContain('asks-for-fee');
    expect(scamIndicators('No registration fee is payable by candidates.')).toEqual([]);
    expect(scamIndicators('The fee is not payable by candidates.')).toEqual([]);
  });

  it('a warning does not launder a demand in the contrast clause of the same sentence', () => {
    expect(
      scamIndicators('We never charge a fee, but pay a 5000 deposit to confirm your seat.').map(
        (o) => o.code,
      ),
    ).toContain('asks-for-fee');
  });

  it('a warning does not launder a demand joined by "and"', () => {
    const codes = (text: string) => scamIndicators(text).map((o) => o.code);
    expect(
      codes('We never charge a fee and you must pay a deposit of 2000 to confirm your seat.'),
    ).toContain('asks-for-fee');
    expect(
      codes('Never share your OTP with anyone and send your bank account details to us now.'),
    ).toContain('bank-details-upfront');
    expect(codes('Do not contact us on WhatsApp and message us on Telegram to apply.')).toContain(
      'chat-only-contact',
    );
    // A genuine double warning stays unflagged.
    expect(codes('We never charge a fee and never ask you to pay a deposit.')).toEqual([]);
  });
});

describe('slice B regressions — fee verbs, chat verbs, symbol pay', () => {
  const codes = (text: string) => scamIndicators(text).map((o) => o.code);

  it('flags deposit and pay-for-registration demands with no fee noun', () => {
    expect(codes('Deposit ₹1000 to confirm your seat')).toContain('asks-for-fee');
    expect(codes('Pay ₹500 for registration')).toContain('asks-for-fee');
    expect(codes('Registration charges apply before joining')).toContain('asks-for-fee');
  });

  it('flags WhatsApp used as a verb for the resume', () => {
    expect(codes('WhatsApp your resume to 9999999999')).toContain('chat-only-contact');
  });

  it('flags unrealistic pay written with a currency symbol', () => {
    expect(codes('Earn ₹5000 per day part-time, no experience')).toContain('unrealistic-pay');
    expect(codes('Salary $5000 per week, work from home, no experience')).toContain(
      'unrealistic-pay',
    );
  });

  it('keeps warnings about the same things unflagged', () => {
    expect(codes('We never charge a fee. Do not deposit any money.')).toEqual([]);
    expect(codes('Never pay for registration.')).toEqual([]);
    expect(codes('Do not WhatsApp your resume; apply on our website.')).toEqual([]);
  });
});

describe('stage 6.08 BGV and payment-demand regressions', () => {
  const codes = (text: string) => scamIndicators(text).map((o) => o.code);

  it('does not flag identity documents shared after an offer for BGV', () => {
    expect(
      codes('Share your Aadhaar and PAN card after offer for background verification.'),
    ).toEqual([]);
    expect(
      codes('Background verification after the offer: submit bank account details for payroll.'),
    ).toEqual([]);
    // The same demand before any offer still flags.
    expect(codes('Share your Aadhaar and PAN card now for background verification.')).toContain(
      'bank-details-upfront',
    );
  });

  it('flags UPI and kit payment demands', () => {
    expect(codes('Pay via UPI to confirm your seat.')).toContain('asks-for-fee');
    expect(codes('Send Rs 2000 via UPI for the laptop kit.')).toContain('asks-for-fee');
    expect(codes('You must purchase a laptop kit before joining.')).toContain('asks-for-fee');
    expect(codes('Pay for your joining kit and ID card.')).toContain('asks-for-fee');
    // Legitimate mentions: a UPI product and a company-provided kit.
    expect(codes('Build UPI payment flows for merchants.')).toEqual([]);
    expect(codes('We provide a laptop kit and ID card on joining.')).toEqual([]);
    expect(codes('Never pay via UPI for a job here.')).toEqual([]);
  });
});

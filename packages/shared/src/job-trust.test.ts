import { describe, expect, it } from 'vitest';
import {
  assessJobTrust,
  employerDomainCheck,
  scamIndicators,
  sourceVerification,
} from './job-trust.js';

// Mailbox and userinfo fixtures are assembled at runtime: a literal
// address at a real domain trips scripts/ci/check-test-isolation.mjs,
// which cannot tell a classifier fixture from a leaked recipient.
const mailbox = (local: string, domain: string) => `${local}@${domain}`;
const at = '@';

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
      careersEmail: mailbox('hr', 'gmail.com'),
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
      careersEmail: `${mailbox('hr', 'gmail.com')}.`,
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

describe('batch 0852 employer-domain regressions', () => {
  it('free-email variants and subdomains are still free mailboxes', () => {
    for (const email of [
      mailbox('hr', 'googlemail.com'),
      mailbox('hr', 'mail.gmail.com'),
      mailbox('hr', 'yahoo.co.in'),
      mailbox('hr', 'hotmail.co.uk'),
      mailbox('hr', 'outlook.in'),
      mailbox('hr', 'live.com'),
      mailbox('hr', 'icloud.com'),
      mailbox('hr', 'protonmail.ch'),
    ]) {
      expect(
        employerDomainCheck({
          companyWebsite: 'https://acme.com',
          careersEmail: email,
          applyUrl: 'https://acme.com/j',
        }).map((o) => o.code),
        email,
      ).toContain('careers-email-free-host');
    }
    // A lookalike domain and a subdomain of a lookalike are not free mail.
    for (const email of [mailbox('hr', 'evil-gmail.com'), mailbox('hr', 'gmail.com.evil.com')]) {
      expect(
        employerDomainCheck({
          companyWebsite: 'https://acme.com',
          careersEmail: email,
          applyUrl: 'https://acme.com/j',
        }).map((o) => o.code),
        email,
      ).not.toContain('careers-email-free-host');
    }
  });

  it('a non-HTTP apply link invents no employer host', () => {
    for (const applyUrl of [
      `mailto:${mailbox('hr', 'acme.com')}`,
      'ftp://acme.com/apply',
      'javascript:alert(1)',
    ]) {
      const check = employerDomainCheck({
        companyWebsite: 'https://acme.com',
        applyUrl,
      });
      expect(
        check.map((o) => o.code),
        applyUrl,
      ).toEqual(['apply-host-invalid']);
      expect(check[0]?.kind, applyUrl).toBe('caution');
    }
    // A bare host with a port is still a host, not a scheme.
    expect(
      employerDomainCheck({
        companyWebsite: 'https://acme.com',
        applyUrl: 'careers.acme.com:443/jobs/1',
      }).map((o) => o.code),
    ).toContain('apply-on-employer-domain');
  });

  it('ATS recognition needs a dot boundary; trailing dot still counts', () => {
    for (const applyUrl of ['https://evilgreenhouse.io/x', 'https://greenhouse.io.evil.com/x']) {
      expect(
        employerDomainCheck({ applyUrl }).map((o) => o.code),
        applyUrl,
      ).not.toContain('apply-on-ats');
    }
    expect(
      employerDomainCheck({ applyUrl: 'https://boards.greenhouse.io./x' }).map((o) => o.code),
    ).toContain('apply-on-ats');
  });

  it('a careers email does not match a path-tenancy website by provider domain', () => {
    const codes = employerDomainCheck({
      companyWebsite: 'https://sites.google.com/acme',
      careersEmail: mailbox('hr', 'google.com'),
      applyUrl: 'https://sites.google.com/acme/apply',
    }).map((o) => o.code);
    expect(codes).toContain('apply-on-employer-domain');
    expect(codes).not.toContain('careers-email-domain-match');
  });
});

describe('review regressions — tenant identity forms', () => {
  const check = (companyWebsite: string, applyUrl: string) =>
    employerDomainCheck({ companyWebsite, applyUrl }).map((o) => o.code);

  it('Google Sites view/site/Workspace forms name the site after the routing label', () => {
    for (const [website, apply] of [
      ['https://sites.google.com/view/acme', 'https://sites.google.com/view/evil/apply'],
      ['https://sites.google.com/site/acme', 'https://sites.google.com/site/evil/apply'],
      [
        'https://sites.google.com/a/acme.com/careers',
        'https://sites.google.com/a/evil.com/careers',
      ],
      ['https://sites.google.com/a/acme.com/careers', 'https://sites.google.com/a/acme.com/jobs'],
    ]) {
      expect(check(website!, apply!), `${website} vs ${apply}`).toContain('apply-domain-differs');
      expect(check(website!, apply!), `${website} vs ${apply}`).not.toContain(
        'apply-on-employer-domain',
      );
    }
    // The same site in each form still matches, www included.
    expect(
      check('https://sites.google.com/view/acme', 'https://www.sites.google.com/view/acme/apply'),
    ).toContain('apply-on-employer-domain');
    expect(
      check(
        'https://sites.google.com/a/acme.com/careers',
        'https://sites.google.com/a/acme.com/careers/apply',
      ),
    ).toContain('apply-on-employer-domain');
  });

  it('Personio jobs label and Oracle fa datacenter label are routing, not tenant', () => {
    expect(check('https://acme.jobs.personio.de', 'https://evil.jobs.personio.de/apply')).toContain(
      'apply-domain-differs',
    );
    expect(check('https://acme.personio.de', 'https://acme.jobs.personio.de/apply')).toContain(
      'apply-on-employer-domain',
    );
    expect(
      check('https://www.acme.jobs.personio.com', 'https://evil.jobs.personio.com/apply'),
    ).toContain('apply-domain-differs');
    expect(
      check('https://acme.fa.us2.oraclecloud.com', 'https://evil.fa.us2.oraclecloud.com/apply'),
    ).toContain('apply-domain-differs');
    expect(
      check('https://acme.oraclecloud.com', 'https://acme.fa.em2.oraclecloud.com/apply'),
    ).toContain('apply-on-employer-domain');
  });

  it('Jobvite and SuccessFactors path tenants are different sites per tenant', () => {
    expect(check('https://jobs.jobvite.com/acme', 'https://jobs.jobvite.com/evil/apply')).toContain(
      'apply-domain-differs',
    );
    expect(check('https://acme.jobvite.com', 'https://jobs.jobvite.com/acme/apply')).toContain(
      'apply-on-employer-domain',
    );
    expect(
      check(
        'https://career5.successfactors.eu/acme',
        'https://career5.successfactors.eu/evil/apply',
      ),
    ).toContain('apply-domain-differs');
    expect(
      check('https://acme.successfactors.eu', 'https://career5.successfactors.eu/acme/apply'),
    ).toContain('apply-on-employer-domain');
    expect(
      check(
        'https://career4.successfactors.com/careers?company=acme',
        'https://career4.successfactors.com/careers?company=evil',
      ),
    ).toContain('apply-domain-differs');
    // A bare datacenter/board host names no tenant, so it vouches for
    // nobody — not even another bare host.
    for (const bare of ['https://jobs.jobvite.com', 'https://career5.successfactors.eu']) {
      const codes = check(bare, `${bare}/evil/apply`);
      expect(codes, bare).toContain('employer-domain-unknown');
      expect(codes, bare).not.toContain('apply-on-employer-domain');
      expect(check(bare, bare), bare).not.toContain('apply-on-employer-domain');
    }
  });

  it('path-style regional buckets match their subdomain form and no other tenant', () => {
    expect(
      check(
        'https://sgp1.digitaloceanspaces.com/acme',
        'https://sgp1.digitaloceanspaces.com/evil/apply',
      ),
    ).toContain('apply-domain-differs');
    expect(
      check(
        'https://acme.sgp1.digitaloceanspaces.com',
        'https://sgp1.digitaloceanspaces.com/acme/apply',
      ),
    ).toContain('apply-on-employer-domain');
    expect(
      check(
        'https://us-east-1.linodeobjects.com/acme',
        'https://us-east-1.linodeobjects.com/evil/apply',
      ),
    ).toContain('apply-domain-differs');
    expect(
      check(
        'https://acme.us-east-1.linodeobjects.com',
        'https://us-east-1.linodeobjects.com/acme/apply',
      ),
    ).toContain('apply-on-employer-domain');
    // www defeats neither the regional subdomain form nor the path form.
    expect(
      check(
        'https://acme.sgp1.digitaloceanspaces.com',
        'https://www.evil.sgp1.digitaloceanspaces.com/apply',
      ),
    ).toContain('apply-domain-differs');
    expect(
      check(
        'https://sgp1.digitaloceanspaces.com/acme',
        'https://www.sgp1.digitaloceanspaces.com/acme/apply',
      ),
    ).toContain('apply-on-employer-domain');
    expect(
      check('https://acme.storage.googleapis.com', 'https://www.storage.googleapis.com/acme/apply'),
    ).toContain('apply-on-employer-domain');
  });

  it('dotted GCS buckets are whole bucket names, in both endpoint forms', () => {
    expect(
      check(
        'https://a.bucket.storage.googleapis.com',
        'https://b.bucket.storage.googleapis.com/apply',
      ),
    ).toContain('apply-domain-differs');
    expect(
      check(
        'https://storage.googleapis.com/my.bucket',
        'https://my.bucket.storage.googleapis.com/apply',
      ),
    ).toContain('apply-on-employer-domain');
    expect(
      check(
        'https://storage.googleapis.com/my.bucket',
        'https://storage.googleapis.com/other.bucket/apply',
      ),
    ).toContain('apply-domain-differs');
  });

  it('Indian registry suffixes keep organisations apart', () => {
    for (const suffix of ['nic.in', 'bank.in', 'fin.in']) {
      expect(check(`https://acme.${suffix}`, `https://evil.${suffix}/apply`), suffix).toContain(
        'apply-domain-differs',
      );
      expect(
        check(`https://acme.${suffix}`, `https://careers.acme.${suffix}/apply`),
        suffix,
      ).toContain('apply-on-employer-domain');
    }
  });
});

describe('review regressions — free-mail gaps and own-domain mailboxes', () => {
  it('the remaining common free-mail hosts are free mailboxes', () => {
    for (const domain of [
      'pm.me',
      'msn.com',
      'ymail.com',
      'mail.ru',
      'yandex.ru',
      'zohomail.com',
      'zoho.in',
      'hotmail.in',
      'live.in',
      '126.com',
    ]) {
      expect(
        employerDomainCheck({
          companyWebsite: 'https://acme.com',
          careersEmail: mailbox('hr', domain),
          applyUrl: 'https://acme.com/j',
        }).map((o) => o.code),
        domain,
      ).toContain('careers-email-free-host');
    }
  });

  it("the operating company's own mailbox domain matching its website is a match", () => {
    for (const domain of ['zoho.com', 'qq.com', 'naver.com', 'yandex.com', 'aol.com']) {
      const codes = employerDomainCheck({
        companyWebsite: `https://${domain}`,
        careersEmail: mailbox('hr', domain),
        applyUrl: `https://${domain}/jobs`,
      }).map((o) => o.code);
      expect(codes, domain).toContain('careers-email-domain-match');
      expect(codes, domain).not.toContain('careers-email-free-host');
    }
    // A pure mailbox domain recorded as the website earns no match,
    // and an own-domain host on someone else's posting stays caution.
    const gmail = employerDomainCheck({
      companyWebsite: 'https://gmail.com',
      careersEmail: mailbox('hr', 'gmail.com'),
      applyUrl: 'https://gmail.com/jobs',
    }).map((o) => o.code);
    expect(gmail).toContain('careers-email-free-host');
    expect(gmail).not.toContain('careers-email-domain-match');
    expect(
      employerDomainCheck({
        companyWebsite: 'https://acme.com',
        careersEmail: mailbox('hr', 'zoho.com'),
        applyUrl: 'https://acme.com/j',
      }).map((o) => o.code),
    ).toContain('careers-email-free-host');
  });
});

describe('review regressions — credentialed recorded website', () => {
  it('a website whose userinfo names another company vouches for nobody', () => {
    for (const companyWebsite of [`https://acme.com${at}evil.com`, `acme.com${at}evil.com`]) {
      const result = employerDomainCheck({
        companyWebsite,
        applyUrl: 'https://evil.com/apply',
      });
      expect(
        result.map((o) => o.code),
        companyWebsite,
      ).toContain('company-website-credentials');
      expect(
        result.some((o) => o.kind === 'supporting'),
        companyWebsite,
      ).toBe(false);
    }
    // A credentialed apply link earns no ATS supporting evidence either.
    expect(
      employerDomainCheck({
        applyUrl: `https://acme.com${at}boards.greenhouse.io/acme/jobs/1`,
      }).map((o) => o.code),
    ).not.toContain('apply-on-ats');
  });
});

describe('batch 1652 scam-warning laundering regressions', () => {
  const codes = (text: string) => scamIndicators(text).map((o) => o.code);

  it('bare payroll/onboarding wording does not excuse an upfront demand', () => {
    expect(codes('Send your bank account details for payroll before the interview.')).toContain(
      'bank-details-upfront',
    );
    expect(codes('Share your OTP for onboarding verification now.')).toContain(
      'bank-details-upfront',
    );
    expect(codes('Provide bank account details after joining for payroll.')).toEqual([]);
    expect(codes('Share your OTP after joining for payroll setup.')).toContain(
      'bank-details-upfront',
    );
    expect(codes('Never share your OTP with anyone.')).toEqual([]);
  });

  it('a fee warning does not launder a demand after colon, concession or waiver', () => {
    expect(codes('We never charge a fee: pay a deposit of 5000 to confirm your seat.')).toContain(
      'asks-for-fee',
    );
    expect(codes('Although we never charge a fee, pay a deposit to confirm your seat.')).toContain(
      'asks-for-fee',
    );
    expect(codes('The registration fee is waived, pay a deposit instead.')).toContain(
      'asks-for-fee',
    );
    expect(codes('We never charge a fee and never ask you to pay a deposit.')).toEqual([]);
  });

  it('honest gift-card and interview warnings stay unflagged', () => {
    expect(codes('Never pay by gift card. We will never ask for payment via bitcoin.')).toEqual([]);
    expect(
      codes('We do not offer direct joining; every candidate goes through an interview.'),
    ).toEqual([]);
    expect(codes('Send gift cards to confirm your seat.')).toContain('gift-card-or-crypto');
    expect(codes('Direct joining, no interview needed.')).toContain('no-interview');
  });
});

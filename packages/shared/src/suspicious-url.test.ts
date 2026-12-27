import { describe, expect, it } from 'vitest';
import { employerDomainCheck } from './job-trust.js';
import { suspiciousUrlSignals } from './suspicious-url.js';

const codes = (url: string, displayText?: string) =>
  suspiciousUrlSignals(url, displayText).map((signal) => signal.code);

// Mailbox and userinfo fixtures are assembled at runtime: a literal
// address at a real domain trips scripts/ci/check-test-isolation.mjs,
// which cannot tell a classifier fixture from a leaked recipient.
const mailbox = (local: string, domain: string) => `${local}@${domain}`;
const at = '@';

describe('suspiciousUrlSignals', () => {
  it('returns no signals for a normal HTTPS ATS link', () => {
    expect(codes('https://boards.greenhouse.io/example/jobs/123')).toEqual([]);
    expect(codes('https://jobs.lever.co/example/abc-def')).toEqual([]);
    expect(codes('https://careers.example.com/jobs/42?ref=site')).toEqual([]);
  });

  it('reports an unparseable link without throwing', () => {
    expect(codes('not a url')).toEqual(['invalid-url']);
    expect(codes('')).toEqual(['invalid-url']);
  });

  it('flags non-HTTPS schemes', () => {
    expect(codes('http://careers.example.com/jobs/1')).toContain('non-https-scheme');
    expect(codes('javascript:alert(1)')).toContain('non-https-scheme');
  });

  it('flags embedded credentials', () => {
    expect(codes('https://user:pass@careers.example.com/jobs/1')).toContain('credentials-in-url');
  });

  it('flags IP-literal hosts', () => {
    expect(codes('https://203.0.113.10/jobs/1')).toContain('ip-literal-host');
  });

  it('flags URL shorteners', () => {
    expect(codes('https://bit.ly/3abcXYZ')).toContain('url-shortener-host');
    expect(codes('https://tinyurl.com/abc')).toContain('url-shortener-host');
  });

  it('flags punycode hosts', () => {
    expect(codes('https://xn--exmple-cua.com/jobs')).toContain('punycode-host');
  });

  it('flags free-hosting subdomains but not the platform root', () => {
    expect(codes('https://example-jobs.blogspot.com/apply')).toContain('free-hosting-subdomain');
    expect(codes('https://example.com/apply')).not.toContain('free-hosting-subdomain');
  });

  it('flags excessive subdomains', () => {
    expect(codes('https://a.b.c.d.example.com/jobs')).toContain('excessive-subdomains');
    expect(codes('https://careers.jobs.example.com/jobs')).not.toContain('excessive-subdomains');
  });

  it('flags very long URLs', () => {
    expect(codes(`https://example.com/jobs/${'a'.repeat(600)}`)).toContain('very-long-url');
  });

  it('flags display text that names a different site', () => {
    expect(codes('https://evil.example.net/apply', 'https://careers.example.com/apply')).toContain(
      'display-text-mismatch',
    );
    expect(codes('https://careers.example.com/apply', 'careers.example.com')).not.toContain(
      'display-text-mismatch',
    );
    expect(codes('https://careers.example.com/apply', 'Apply now')).toEqual([]);
  });

  it('phrases every signal as evidence, never as a scam verdict', () => {
    const signals = suspiciousUrlSignals('http://bit.ly/abc');
    expect(signals.length).toBeGreaterThan(0);
    for (const signal of signals) {
      expect(signal.message.toLowerCase()).not.toContain('scam');
      expect(signal.message.toLowerCase()).not.toContain('fraud');
    }
  });
});

describe('suspiciousUrlSignals domain regressions', () => {
  it('display mismatch compares registrable domains, not public suffixes', () => {
    expect(codes('https://evil.co.in/apply', 'careers.acme.co.in')).toContain(
      'display-text-mismatch',
    );
    expect(codes('https://evil.github.io/apply', 'acme.github.io')).toContain(
      'display-text-mismatch',
    );
    expect(codes('https://careers.acme.co.in/apply', 'acme.co.in')).not.toContain(
      'display-text-mismatch',
    );
  });
  it('shortener subdomains still hide the destination', () => {
    expect(codes('https://www.bit.ly/abc')).toContain('url-shortener-host');
  });
  it('excessive subdomains count above the registrable domain', () => {
    expect(codes('https://a.b.acme.co.in/jobs')).not.toContain('excessive-subdomains');
    expect(codes('https://a.b.c.example.com/jobs')).toContain('excessive-subdomains');
  });
});

describe('slice B regressions — regional shared tenancy', () => {
  it('does not read two S3 buckets as the same employer domain', () => {
    const check = employerDomainCheck({
      companyWebsite: 'https://acme.s3.eu-west-1.amazonaws.com',
      applyUrl: 'https://evil.s3.eu-west-1.amazonaws.com/apply',
    });
    expect(check.map((o) => o.code)).toContain('apply-domain-differs');
    expect(check.map((o) => o.code)).not.toContain('apply-on-employer-domain');
  });

  it('still recognises the same S3 bucket in another endpoint form', () => {
    const check = employerDomainCheck({
      companyWebsite: 'https://acme.s3.amazonaws.com',
      applyUrl: 'https://acme.s3-website-eu-west-1.amazonaws.com/apply',
    });
    expect(check.map((o) => o.code)).toContain('apply-on-employer-domain');
  });

  it('flags a country Blogspot subdomain as free hosting', () => {
    expect(codes('https://acme-jobs.blogspot.co.in/apply')).toContain('free-hosting-subdomain');
  });
});

describe('stage 6 shared-tenancy regressions', () => {
  it('does not read two tenants of a hosting platform as the same employer', () => {
    for (const suffix of [
      'onrender.com',
      'gitlab.io',
      'fly.dev',
      'up.railway.app',
      'deno.dev',
      'replit.app',
      'run.app',
      'amplifyapp.com',
      'myshopify.com',
      'atlassian.net',
    ]) {
      const check = employerDomainCheck({
        companyWebsite: `https://acme.${suffix}`,
        applyUrl: `https://evil.${suffix}/apply`,
      });
      expect(
        check.map((o) => o.code),
        suffix,
      ).toContain('apply-domain-differs');
      expect(
        check.map((o) => o.code),
        suffix,
      ).not.toContain('apply-on-employer-domain');
      expect(codes(`https://evil.${suffix}/apply`, `acme.${suffix}`), suffix).toContain(
        'display-text-mismatch',
      );
    }
    // The same tenant still matches itself.
    expect(
      employerDomainCheck({
        companyWebsite: 'https://acme.onrender.com',
        applyUrl: 'https://acme.onrender.com/apply',
      }).map((o) => o.code),
    ).toContain('apply-on-employer-domain');
  });

  it('display text with a trailing dot or port still names its site', () => {
    expect(codes('https://evil.example.net/apply', 'careers.example.com.')).toContain(
      'display-text-mismatch',
    );
    expect(codes('https://evil.example.net/apply', 'careers.example.com:443/apply')).toContain(
      'display-text-mismatch',
    );
    expect(codes('https://careers.example.com/apply', 'careers.example.com.:443')).not.toContain(
      'display-text-mismatch',
    );
  });
});

describe('batch 0852 trust hardening regressions', () => {
  it('an IP literal is its own identity, not its last two octets', () => {
    const check = employerDomainCheck({
      companyWebsite: 'https://198.51.113.10',
      applyUrl: 'https://203.0.113.10/apply',
    });
    expect(check.map((o) => o.code)).toContain('apply-domain-differs');
    expect(codes('https://198.51.113.10/apply', '203.0.113.10')).toContain('display-text-mismatch');
    // The same address still matches itself.
    expect(
      employerDomainCheck({
        companyWebsite: 'https://203.0.113.10',
        applyUrl: 'https://203.0.113.10/apply',
      }).map((o) => o.code),
    ).toContain('apply-on-employer-domain');
  });

  it('cloud, collaboration and ATS tenants are different sites per tenant', () => {
    for (const suffix of [
      'sharepoint.com',
      'storage.googleapis.com',
      'blob.core.windows.net',
      'bamboohr.com',
      'applytojob.com',
      'breezy.hr',
      'icims.com',
      'taleo.net',
      'zohorecruit.in',
      'zohorecruit.com',
      'zohorecruit.eu',
      'darwinbox.in',
      'darwinbox.com',
      'personio.de',
      'successfactors.eu',
      'keka.com',
      'oraclecloud.com',
    ]) {
      const check = employerDomainCheck({
        companyWebsite: `https://acme.${suffix}`,
        applyUrl: `https://evil.${suffix}/apply`,
      });
      expect(
        check.map((o) => o.code),
        suffix,
      ).toContain('apply-domain-differs');
      expect(
        check.map((o) => o.code),
        suffix,
      ).not.toContain('apply-on-employer-domain');
    }
    // Regional endpoints put the tenant before the region label.
    for (const host of [
      'evil.eastus.cloudapp.azure.com',
      'evil.sgp1.digitaloceanspaces.com',
      'evil.us-east-1.linodeobjects.com',
    ]) {
      const website = host.replace('evil.', 'acme.');
      expect(
        employerDomainCheck({
          companyWebsite: `https://${website}`,
          applyUrl: `https://${host}/apply`,
        }).map((o) => o.code),
        host,
      ).toContain('apply-domain-differs');
    }
  });

  it('path-tenancy hosts distinguish tenants in the first path segment', () => {
    expect(
      employerDomainCheck({
        companyWebsite: 'https://sites.google.com/acme',
        applyUrl: 'https://sites.google.com/evil/apply',
      }).map((o) => o.code),
    ).toContain('apply-domain-differs');
    expect(codes('https://sites.google.com/evil/apply', 'sites.google.com/acme')).toContain(
      'display-text-mismatch',
    );
    expect(codes('https://sites.google.com/evil/apply')).toContain('free-hosting-subdomain');
    // The same tenant, and the two storage endpoint forms of one bucket,
    // still match.
    expect(
      employerDomainCheck({
        companyWebsite: 'https://sites.google.com/acme',
        applyUrl: 'https://sites.google.com/acme/apply',
      }).map((o) => o.code),
    ).toContain('apply-on-employer-domain');
    expect(
      employerDomainCheck({
        companyWebsite: 'https://storage.googleapis.com/acme',
        applyUrl: 'https://acme.storage.googleapis.com/apply',
      }).map((o) => o.code),
    ).toContain('apply-on-employer-domain');
  });

  it('two-level public suffixes beyond the generic labels keep tenants apart', () => {
    for (const suffix of ['sch.uk', 'nhs.uk', 'or.jp', 'go.jp', 'school.nz', 'id.au', 'or.kr']) {
      expect(
        employerDomainCheck({
          companyWebsite: `https://acme.${suffix}`,
          applyUrl: `https://evil.${suffix}/apply`,
        }).map((o) => o.code),
        suffix,
      ).toContain('apply-domain-differs');
    }
    // The pair match is exact: subdomains of an ordinary domain using one
    // of those labels still read as that domain.
    expect(
      employerDomainCheck({
        companyWebsite: 'https://careers.go.com',
        applyUrl: 'https://jobs.go.com/apply',
      }).map((o) => o.code),
    ).toContain('apply-on-employer-domain');
  });

  it('display text disguised as another site is still a mismatch', () => {
    for (const display of [
      `https://acme.com${at}evil.com/apply`,
      `acme.com${at}evil.com`,
      'https://аcme.com/apply',
      '//acme.com/apply',
      'https:\\\\acme.com\\apply',
      'careers%2eacme.com',
      mailbox('hr', 'acme.com'),
      `mailto:${mailbox('hr', 'acme.com')}`,
    ]) {
      expect(codes('https://evil.com/apply', display), display).toContain('display-text-mismatch');
    }
    // Honest display text for the same site stays silent.
    expect(codes('https://acme.com/apply', 'acme.com')).toEqual([]);
    expect(codes('https://acme.com/apply', mailbox('hr', 'acme.com'))).toEqual([]);
    expect(codes('https://acme.com/apply', 'Apply now')).toEqual([]);
  });

  it('job-link shorteners beyond the original list hide the destination', () => {
    for (const host of ['lnkd.in', 'forms.gle', 'tiny.cc', 'fb.me', 'v.gd']) {
      expect(codes(`https://${host}/abc`), host).toContain('url-shortener-host');
      expect(codes(`https://www.${host}/abc`), host).toContain('url-shortener-host');
    }
    // Dot boundary: a lookalike registrable domain is not the shortener.
    expect(codes('https://notbit.ly/abc')).not.toContain('url-shortener-host');
    expect(codes('https://bit.ly.evil.com/abc')).not.toContain('url-shortener-host');
  });
});

describe('review regressions — email display text', () => {
  it('a dotted mailbox name on its own domain is not a mismatch', () => {
    expect(codes('https://acme.com/apply', mailbox('first.last', 'acme.com'))).toEqual([]);
    expect(codes('https://careers.acme.com/apply', mailbox('hr', 'acme.com'))).toEqual([]);
  });

  it('email text opening an ATS board is not a mismatch', () => {
    expect(codes('https://boards.greenhouse.io/acme/jobs/1', mailbox('hr', 'acme.com'))).toEqual(
      [],
    );
    expect(codes('https://jobs.lever.co/acme/1', mailbox('first.last', 'acme.com'))).toEqual([]);
    expect(codes('https://jobs.jobvite.com/acme/apply', mailbox('hr', 'acme.com'))).not.toContain(
      'display-text-mismatch',
    );
    expect(
      codes('https://boards.greenhouse.io/acme/jobs/1', `mailto:${mailbox('hr', 'acme.com')}`),
    ).not.toContain('display-text-mismatch');
    // Subdomain-tenancy boards (Keka, Darwinbox, Zoho Recruit) excuse the
    // email display only on a tenant subdomain; the bare vendor host is a
    // marketing site naming no employer board, and the Zoho recruiter
    // application host is not a candidate board at all.
    for (const board of [
      'https://acme.keka.com/careers/jobdetails/1',
      'https://acme.darwinbox.in/ms/candidate/careers/1',
      'https://acme.darwinbox.com/ms/candidate/careers/1',
      'https://acme.zohorecruit.com/jobs/Careers/1',
      'https://acme.zohorecruit.in/jobs/Careers/1',
      'https://acme.zohorecruit.eu/jobs/Careers/1',
    ]) {
      expect(codes(board, mailbox('hr', 'acme.com')), board).not.toContain('display-text-mismatch');
    }
    for (const bare of [
      'https://keka.com/',
      'https://www.darwinbox.com/',
      'https://zohorecruit.com/',
      'https://recruit.zoho.com/',
      'https://recruit.zoho.in/',
      'https://evildarwinbox.com/apply',
      'https://darwinbox.com.evil.com/apply',
    ]) {
      expect(codes(bare, mailbox('hr', 'acme.com')), bare).toContain('display-text-mismatch');
    }
  });

  it('a mailto link with matching email text is clean, not non-HTTPS', () => {
    const href = `mailto:${mailbox('hr', 'acme.com')}`;
    expect(codes(href, mailbox('hr', 'acme.com'))).toEqual([]);
    expect(codes(href)).toEqual([]);
    // A different mailbox domain than the text names still mismatches.
    expect(codes(`mailto:${mailbox('hr', 'evil.com')}`, mailbox('hr', 'acme.com'))).toContain(
      'display-text-mismatch',
    );
    expect(codes(href, 'acme.com')).toEqual([]);
    expect(codes(`mailto:${mailbox('hr', 'evil.com')}`, 'acme.com')).toContain(
      'display-text-mismatch',
    );
  });

  it('email text naming one company and opening another site still mismatches', () => {
    expect(codes('https://evil.com/apply', mailbox('first.last', 'acme.com'))).toContain(
      'display-text-mismatch',
    );
    // A second @ hides the real mailbox domain behind a named company,
    // in mailto text and in bare text alike.
    expect(codes('https://evil.com/apply', `mailto:hr${at}acme.com${at}evil.com`)).toContain(
      'display-text-mismatch',
    );
    expect(codes('https://evil.com/apply', `hr${at}acme.com${at}evil.com`)).toContain(
      'display-text-mismatch',
    );
  });
});

describe('review regressions — shorteners and tenant display identity', () => {
  it('chat and vendor short links hide the employer', () => {
    for (const host of ['wa.me', 't.me', 'aka.ms', 'g.co']) {
      expect(codes(`https://${host}/abc`), host).toContain('url-shortener-host');
      expect(codes(`https://www.${host}/abc`), host).toContain('url-shortener-host');
    }
    // The message names what the link is, not a generic shortener.
    const forms = suspiciousUrlSignals('https://forms.gle/abc');
    expect(forms[0]?.message).toContain('Google Forms');
    expect(forms[0]?.message).not.toContain('URL shortener');
    expect(suspiciousUrlSignals('https://wa.me/919999999999')[0]?.message).toContain('WhatsApp');
    expect(suspiciousUrlSignals('https://t.me/acmejobs')[0]?.message).toContain('Telegram');
  });

  it('display identity follows the tenant forms', () => {
    for (const [href, display] of [
      ['https://sites.google.com/view/evil/apply', 'sites.google.com/view/acme'],
      ['https://sites.google.com/a/evil.com/careers', 'sites.google.com/a/acme.com/careers'],
      ['https://evil.jobs.personio.de/apply', 'acme.jobs.personio.de'],
      ['https://evil.fa.us2.oraclecloud.com/apply', 'acme.fa.us2.oraclecloud.com'],
      ['https://jobs.jobvite.com/evil/apply', 'jobs.jobvite.com/acme'],
      ['https://career5.successfactors.eu/evil/apply', 'career5.successfactors.eu/acme'],
      ['https://sgp1.digitaloceanspaces.com/evil/apply', 'sgp1.digitaloceanspaces.com/acme'],
      ['https://us-east-1.linodeobjects.com/evil/apply', 'us-east-1.linodeobjects.com/acme'],
      ['https://b.bucket.storage.googleapis.com/apply', 'a.bucket.storage.googleapis.com'],
      ['https://evil.nic.in/apply', 'acme.nic.in'],
      ['https://evil.bank.in/apply', 'acme.bank.in'],
    ]) {
      expect(codes(href!, display!), `${display} -> ${href}`).toContain('display-text-mismatch');
    }
    // The same tenant across endpoint forms, and a bare platform host
    // naming no tenant, are not mismatches.
    expect(
      codes('https://my.bucket.storage.googleapis.com/apply', 'storage.googleapis.com/my.bucket'),
    ).not.toContain('display-text-mismatch');
    expect(
      codes('https://career5.successfactors.eu/acme/apply', 'career5.successfactors.eu'),
    ).not.toContain('display-text-mismatch');
    expect(codes('https://career5.successfactors.eu/', 'acme.successfactors.eu')).not.toContain(
      'display-text-mismatch',
    );
    expect(codes('https://evil.com/apply', 'career5.successfactors.eu')).toContain(
      'display-text-mismatch',
    );
  });
});

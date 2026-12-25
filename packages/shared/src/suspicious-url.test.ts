import { describe, expect, it } from 'vitest';
import { employerDomainCheck } from './job-trust.js';
import { suspiciousUrlSignals } from './suspicious-url.js';

const codes = (url: string, displayText?: string) =>
  suspiciousUrlSignals(url, displayText).map((signal) => signal.code);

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

import { describe, expect, it } from 'vitest';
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

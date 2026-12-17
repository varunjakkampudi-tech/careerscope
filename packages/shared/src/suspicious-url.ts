/**
 * Suspicious-URL evidence for job postings (checklist item 6.07).
 *
 * This is a pure, offline classifier: it never fetches the URL, follows a
 * redirect, or resolves DNS. It returns evidence signals a candidate can
 * read ("the link uses a URL shortener"), never a verdict that a posting is
 * a scam. Callers combine these signals with other trust evidence (6.09)
 * and phrase them as observations, consistent with the market-signals
 * philosophy in `packages/core/src/market.ts`.
 */

export type SuspiciousUrlSignalCode =
  | 'invalid-url'
  | 'non-https-scheme'
  | 'credentials-in-url'
  | 'ip-literal-host'
  | 'url-shortener-host'
  | 'punycode-host'
  | 'free-hosting-subdomain'
  | 'excessive-subdomains'
  | 'very-long-url'
  | 'display-text-mismatch';

export interface SuspiciousUrlSignal {
  code: SuspiciousUrlSignalCode;
  /** Plain-language observation. Evidence, not a verdict. */
  message: string;
}

const SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'shorturl.at',
  'rb.gy',
  's.id',
]);

const FREE_HOSTING_SUFFIXES = [
  '.blogspot.com',
  '.wordpress.com',
  '.weebly.com',
  '.wixsite.com',
  '.github.io',
  '.netlify.app',
  '.vercel.app',
  '.firebaseapp.com',
  '.web.app',
  '.000webhostapp.com',
  '.infinityfreeapp.com',
];

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

function registrableHost(hostname: string): string {
  const labels = hostname.split('.').filter(Boolean);
  return labels.length <= 2 ? hostname : labels.slice(-2).join('.');
}

/**
 * Classify one posting URL. `displayText` is optional link text shown to the
 * candidate; when it itself looks like a URL for a different host, that
 * mismatch is reported.
 */
export function suspiciousUrlSignals(rawUrl: string, displayText?: string): SuspiciousUrlSignal[] {
  const signals: SuspiciousUrlSignal[] = [];
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return [{ code: 'invalid-url', message: 'The link is not a valid URL.' }];
  }

  if (url.protocol !== 'https:') {
    signals.push({
      code: 'non-https-scheme',
      message: `The link does not use HTTPS (it uses ${url.protocol.replace(':', '')}).`,
    });
  }
  if (url.username || url.password) {
    signals.push({
      code: 'credentials-in-url',
      message: 'The link embeds a username or password, which legitimate job links do not need.',
    });
  }

  const host = url.hostname.toLowerCase();
  if (IPV4.test(host) || host.startsWith('[') || host.includes(':')) {
    signals.push({
      code: 'ip-literal-host',
      message: 'The link points to a raw IP address instead of a company domain.',
    });
  }
  if (SHORTENER_HOSTS.has(host)) {
    signals.push({
      code: 'url-shortener-host',
      message: 'The link uses a URL shortener, so the real destination is hidden.',
    });
  }
  if (host.split('.').some((label) => label.startsWith('xn--'))) {
    signals.push({
      code: 'punycode-host',
      message: 'The domain uses punycode encoding, which can imitate a well-known company domain.',
    });
  }
  if (FREE_HOSTING_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    signals.push({
      code: 'free-hosting-subdomain',
      message: 'The link is hosted on a free website-builder subdomain, not a company domain.',
    });
  }
  const labels = host.split('.').filter(Boolean);
  if (labels.length >= 5) {
    signals.push({
      code: 'excessive-subdomains',
      message: 'The domain has an unusual number of subdomains, which can disguise the real site.',
    });
  }
  if (rawUrl.trim().length > 500) {
    signals.push({
      code: 'very-long-url',
      message: 'The link is unusually long, which can hide its real destination.',
    });
  }

  if (displayText) {
    const text = displayText.trim();
    const looksLikeUrl = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(text);
    if (looksLikeUrl) {
      try {
        const shown = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
        if (registrableHost(shown.hostname.toLowerCase()) !== registrableHost(host)) {
          signals.push({
            code: 'display-text-mismatch',
            message: 'The visible link text names a different site than the link actually opens.',
          });
        }
      } catch {
        // Display text that does not parse is not evidence either way.
      }
    }
  }

  return signals;
}

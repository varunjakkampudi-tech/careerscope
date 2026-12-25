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

/**
 * Shared-tenancy suffixes: the tenant label under one of these is the
 * registrable identity, not the suffix itself. Without this,
 * `evil.github.io` and `acme.github.io` read as the same domain, and a
 * display-text check compares `co.in` with `co.in`. This is a bounded
 * list of the suffixes job links actually use, not the full public
 * suffix list.
 */
const SHARED_TENANT_SUFFIXES = [
  ...FREE_HOSTING_SUFFIXES.map((suffix) => suffix.slice(1)),
  'appspot.com',
  'azurewebsites.net',
  'cloudfront.net',
  'herokuapp.com',
  'pages.dev',
  'workers.dev',
  'tumblr.com',
  'notion.site',
  'webflow.io',
  's3.amazonaws.com',
  // Deployment/page platforms whose tenant label is the site identity:
  // without these, any tenant of the platform read as the employer's own
  // domain (acme.onrender.com vs evil.onrender.com both -> onrender.com).
  'onrender.com',
  'gitlab.io',
  'bitbucket.io',
  'gitbook.io',
  'readthedocs.io',
  'fly.dev',
  'deno.dev',
  'replit.app',
  'repl.co',
  'glitch.me',
  'surge.sh',
  'pythonanywhere.com',
  'streamlit.app',
  'hf.space',
  'up.railway.app',
  'railway.app',
  'koyeb.app',
  'cyclic.app',
  'zeabur.app',
  'lovable.app',
  'run.app',
  'amplifyapp.com',
  'r2.dev',
  'supabase.co',
  // Hosted storefront/site/support tenants, same reasoning.
  'myshopify.com',
  'squarespace.com',
  'framer.website',
  'carrd.co',
  'bubbleapps.io',
  'softr.app',
  'atlassian.net',
  'zendesk.com',
  'freshdesk.com',
  'hs-sites.com',
].sort((a, b) => b.length - a.length);

/** Second-level labels that form a two-level public suffix (co.in, gov.uk…). */
const TWO_LEVEL_SUFFIX_LABELS = new Set([
  'co',
  'com',
  'net',
  'org',
  'ac',
  'gov',
  'edu',
  'firm',
  'gen',
  'ind',
  'res',
  'mil',
]);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * The domain that identifies the site owner: `careers.acme.co.in` ->
 * `acme.co.in`, `acme.github.io` -> `acme.github.io` (a different tenant
 * is a different site), `careers.acme.com.` -> `acme.com`.
 */
export function registrableHost(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  const labels = host.split('.').filter(Boolean);
  if (labels.length <= 2) return labels.join('.');
  // Regional S3 endpoints put the bucket before a region label
  // ("acme.s3.eu-west-1.amazonaws.com", "acme.s3-website-eu-west-1.…"), so
  // the plain suffix list read every bucket as "amazonaws.com" — two
  // different tenants compared as the same employer domain. Canonicalise
  // to the path-style tenant identity.
  const s3 = /^([^.]+)\.s3(?:-website)?(?:[-.][a-z0-9-]+)?\.amazonaws\.com$/.exec(host);
  if (s3) return `${s3[1]}.s3.amazonaws.com`;
  // Country Blogspot domains ("acme.blogspot.co.in") are the same shared
  // tenancy as blogspot.com; without this every tenant read as one site.
  const blogspot = /^([^.]+)\.blogspot\.(?:[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.exec(host);
  if (blogspot) return `${blogspot[1]}.blogspot.com`;
  for (const suffix of SHARED_TENANT_SUFFIXES) {
    if (host === suffix) return host;
    if (host.endsWith(`.${suffix}`)) {
      return labels.slice(-(suffix.split('.').length + 1)).join('.');
    }
  }
  if (TWO_LEVEL_SUFFIX_LABELS.has(labels[labels.length - 2]!)) {
    return labels.slice(-3).join('.');
  }
  return labels.slice(-2).join('.');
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

  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  if (IPV4.test(host) || host.startsWith('[') || host.includes(':')) {
    signals.push({
      code: 'ip-literal-host',
      message: 'The link points to a raw IP address instead of a company domain.',
    });
  }
  // www.bit.ly and any other subdomain of a shortener still hide the
  // destination behind the shortener.
  if ([...SHORTENER_HOSTS].some((short) => host === short || host.endsWith(`.${short}`))) {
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
  if (
    FREE_HOSTING_SUFFIXES.some((suffix) => host.endsWith(suffix)) ||
    /\.blogspot\.(?:[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host)
  ) {
    signals.push({
      code: 'free-hosting-subdomain',
      message: 'The link is hosted on a free website-builder subdomain, not a company domain.',
    });
  }
  const labels = host.split('.').filter(Boolean);
  // Count subdomains above the registrable domain, so a.b.acme.co.in
  // (two subdomains over a three-label registrable domain) is not read
  // as excessive merely because its public suffix has two levels.
  if (labels.length - registrableHost(host).split('.').length >= 3) {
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
    // A trailing dot (careers.example.com.) and an explicit port
    // (careers.example.com:443/apply) still name a site; requiring the
    // bare host form let both spellings slip the mismatch check.
    const looksLikeUrl = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+\.?(:\d{1,5})?([/?#]\S*)?$/i.test(
      text,
    );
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

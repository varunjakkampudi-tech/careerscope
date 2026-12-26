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
  // Job links also hide behind these: a LinkedIn short link, a Google
  // Forms short link (the form owner is invisible), and other common
  // shorteners that were missing from the list.
  'lnkd.in',
  'forms.gle',
  'tiny.cc',
  'fb.me',
  'v.gd',
  'trib.al',
  'dlvr.it',
  'ift.tt',
  // Chat and vendor short links job postings hide behind: a WhatsApp or
  // Telegram chat link names no employer, and aka.ms / g.co are the
  // Microsoft and Google shorteners.
  'wa.me',
  't.me',
  'aka.ms',
  'g.co',
]);

/**
 * Applicant-tracking hosts for the display-text check only: a careers
 * email shown as link text legitimately opens the employer's board on
 * one of these, so the email domain differing from the board domain is
 * not a mismatch. This list is deliberately broader than the recognised
 * ATS list that earns supporting evidence in job-trust.ts — excusing a
 * display mismatch is weaker than vouching for a board.
 */
const ATS_DISPLAY_HOSTS = [
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workable.com',
  'smartrecruiters.com',
  'recruitee.com',
  'workdayjobs.com',
  'myworkdayjobs.com',
  'jobvite.com',
  'personio.com',
  'personio.de',
  'successfactors.com',
  'successfactors.eu',
  'icims.com',
  'taleo.net',
  'bamboohr.com',
  'applytojob.com',
  'breezy.hr',
  'teamtailor.com',
  'zohorecruit.com',
  'zohorecruit.in',
  'zohorecruit.eu',
  'pinpointhq.com',
  'freshteam.com',
  'keka.com',
  'darwinbox.in',
  'darwinbox.com',
  'oraclecloud.com',
];

/**
 * Subdomain-tenancy ATS vendors: the tenant label is the board, and the
 * bare host is the vendor's marketing site. A careers email shown as
 * link text is excused only when the link opens a tenant subdomain;
 * opening the bare marketing host names no employer board. The
 * recruiter application hosts (recruit.zoho.*) are deliberately absent:
 * they are not candidate boards.
 */
const ATS_TENANT_ONLY_HOSTS = [
  'keka.com',
  'darwinbox.in',
  'darwinbox.com',
  'zohorecruit.com',
  'zohorecruit.in',
  'zohorecruit.eu',
];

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
  // Cloud storage / collaboration tenants: acme.sharepoint.com and
  // evil.sharepoint.com are different organisations, and a bucket label
  // under a storage suffix is the owner identity, not the provider.
  'sharepoint.com',
  'storage.googleapis.com',
  'blob.core.windows.net',
  'r2.cloudflarestorage.com',
  'firebaseio.com',
  'cloudfunctions.net',
  'cloudapp.azure.com',
  'digitaloceanspaces.com',
  'linodeobjects.com',
  'oraclecloud.com',
  // Applicant-tracking tenants that are not on the recognised-ATS list in
  // job-trust.ts: two tenants must not read as the same employer domain
  // (or as a matching careers-email domain) merely for sharing a vendor.
  'bamboohr.com',
  'applytojob.com',
  'breezy.hr',
  'teamtailor.com',
  'icims.com',
  'jobvite.com',
  'taleo.net',
  'zohorecruit.com',
  'zohorecruit.in',
  'zohorecruit.eu',
  'personio.com',
  'personio.de',
  'successfactors.com',
  'successfactors.eu',
  'pinpointhq.com',
  'freshteam.com',
  'keka.com',
  'darwinbox.in',
  'darwinbox.com',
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

/**
 * Two-level public suffixes whose second label is not in the generic set
 * above. Matched as an exact (label, TLD) pair, not by label alone, so
 * `acme.sch.uk` and `evil.sch.uk` are different sites while subdomains of
 * an ordinary domain that happens to use one of these labels
 * (`careers.go.com`) still read as that domain.
 */
const TWO_LEVEL_SUFFIX_PAIRS = new Set([
  'sch.uk',
  'nhs.uk',
  'police.uk',
  'me.uk',
  'ltd.uk',
  'plc.uk',
  'or.jp',
  'ne.jp',
  'go.jp',
  'ed.jp',
  'gr.jp',
  'lg.jp',
  'ad.jp',
  'school.nz',
  'geek.nz',
  'kiwi.nz',
  'gen.nz',
  'govt.nz',
  'cri.nz',
  'iwi.nz',
  'id.au',
  'asn.au',
  'or.kr',
  'ne.kr',
  'go.kr',
  're.kr',
  'pe.kr',
  'hs.kr',
  'ms.kr',
  'es.kr',
  'sc.kr',
  // Indian registry suffixes: acme.nic.in and evil.nic.in are different
  // organisations, as are two banks under bank.in or firms under fin.in.
  'nic.in',
  'bank.in',
  'fin.in',
]);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Drop a leading "www." label, which never identifies a different site.
 * Without this it defeated every anchored tenant pattern below:
 * www.evil.sgp1.digitaloceanspaces.com read as the whole region, and
 * www.storage.googleapis.com/acme named no bucket. A host that is only
 * "www" plus a public suffix (www.co.in) keeps it — there the label is
 * the registrable name itself.
 */
function stripWww(host: string): string {
  const labels = host.split('.').filter(Boolean);
  if (labels.length <= 2 || labels[0] !== 'www') return host;
  if (
    labels.length === 3 &&
    (TWO_LEVEL_SUFFIX_LABELS.has(labels[1]!) ||
      TWO_LEVEL_SUFFIX_PAIRS.has(labels.slice(1).join('.')))
  ) {
    return host;
  }
  return labels.slice(1).join('.');
}

/**
 * The domain that identifies the site owner: `careers.acme.co.in` ->
 * `acme.co.in`, `acme.github.io` -> `acme.github.io` (a different tenant
 * is a different site), `careers.acme.com.` -> `acme.com`.
 */
export function registrableHost(hostname: string): string {
  const rawHost = hostname.toLowerCase().replace(/\.+$/, '');
  // An IP literal is its own identity. Taking the last two labels read
  // 198.51.113.10 and 203.0.113.10 as the same "113.10" domain, so an
  // apply link on a stranger's address matched the company website.
  if (IPV4.test(rawHost) || rawHost.startsWith('[') || rawHost.includes(':')) return rawHost;
  // A GCS bucket name may itself contain dots: a.bucket and b.bucket
  // under storage.googleapis.com are different buckets, so everything
  // before the suffix is the bucket, not just the label next to it.
  // www.storage.googleapis.com is the path-style endpoint host (the
  // bucket is in the path), not a bucket named "www".
  if (rawHost.endsWith('.storage.googleapis.com')) {
    const bucket = rawHost.slice(0, -'.storage.googleapis.com'.length);
    return bucket === 'www' ? 'storage.googleapis.com' : rawHost;
  }
  const host = stripWww(rawHost);
  const labels = host.split('.').filter(Boolean);
  if (labels.length <= 2) return labels.join('.');
  // Regional bucket/VM endpoints put the tenant before a region label
  // ("acme.eastus.cloudapp.azure.com", "acme.sgp1.digitaloceanspaces.com"),
  // so the plain suffix list read every tenant in a region as one site.
  // The tenant may contain dots (a dotted bucket name).
  const regional =
    /^(.+)\.[a-z0-9-]+\.(cloudapp\.azure\.com|digitaloceanspaces\.com|linodeobjects\.com)$/.exec(
      host,
    );
  if (regional) return `${regional[1]}.${regional[2]}`;
  // Personio boards sit under a fixed "jobs" label
  // (acme.jobs.personio.de); the plain suffix list read every company
  // as "jobs.personio.de". Strip the label so the board also matches
  // the company's acme.personio.de form.
  const personio = /^([^.]+)\.jobs\.personio\.(de|com)$/.exec(host);
  if (personio) return `${personio[1]}.personio.${personio[2]}`;
  // Oracle HCM tenants sit before a fixed "fa" label and a datacenter
  // label (acme.fa.us2.oraclecloud.com); the suffix list read every
  // tenant in a datacenter as that datacenter.
  const oracle = /^([^.]+)\.fa(?:\.[a-z0-9-]+)?\.oraclecloud\.com$/.exec(host);
  if (oracle) return `${oracle[1]}.oraclecloud.com`;
  // Regional S3 endpoints put the bucket before a region label
  // ("acme.s3.eu-west-1.amazonaws.com", "acme.s3-website-eu-west-1.…"), so
  // the plain suffix list read every bucket as "amazonaws.com" — two
  // different tenants compared as the same employer domain. Canonicalise
  // to the path-style tenant identity. The bucket may contain dots; a
  // bare regional endpoint host (s3.eu-west-1.amazonaws.com, bucket in
  // the path) canonicalises to the path-style host.
  const s3 = /^(.+)\.s3(?:-website)?(?:[-.][a-z0-9-]+)?\.amazonaws\.com$/.exec(host);
  if (s3) return `${s3[1]}.s3.amazonaws.com`;
  if (/^s3(?:-website)?(?:[-.][a-z0-9-]+)?\.amazonaws\.com$/.test(host)) {
    return 's3.amazonaws.com';
  }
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
  if (
    TWO_LEVEL_SUFFIX_LABELS.has(labels[labels.length - 2]!) ||
    TWO_LEVEL_SUFFIX_PAIRS.has(labels.slice(-2).join('.'))
  ) {
    return labels.slice(-3).join('.');
  }
  return labels.slice(-2).join('.');
}

/**
 * A shared-tenancy host with no tenant named (the bare platform or
 * datacenter host) identifies nobody: its identity carries this marker
 * instead of a tenant, so two bare hosts never read as the same
 * employer. Callers comparing for supporting evidence must treat a
 * marked identity as non-identifying (see isBareTenantIdentity).
 */
const BARE_TENANT_MARKER = '/*';
export function isBareTenantIdentity(identity: string): boolean {
  return identity.endsWith(BARE_TENANT_MARKER);
}

/**
 * The site identity of a parsed URL, including path-tenancy hosts where
 * the tenant is a path segment, not a subdomain:
 * `sites.google.com/acme` and `sites.google.com/evil` are different
 * sites, and `storage.googleapis.com/acme` is the same bucket as
 * `acme.storage.googleapis.com`. Comparing hostnames alone read every
 * tenant of those hosts as the employer's own domain.
 */
export function urlSiteIdentity(url: URL): string {
  const rawHost = url.hostname.toLowerCase().replace(/\.+$/, '');
  // A dotted GCS bucket keeps its leading label (www.bucket is a bucket
  // name there); every other host drops a leading www.
  const host =
    rawHost.endsWith('.storage.googleapis.com') &&
    rawHost.slice(0, -'.storage.googleapis.com'.length) !== 'www'
      ? rawHost
      : stripWww(rawHost);
  const segments = url.pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment).toLowerCase();
      } catch {
        // Keep the raw segment; it still distinguishes tenants.
        return segment.toLowerCase();
      }
    });
  const [first, second, third] = segments;
  if (host === 'sites.google.com') {
    // Google Sites forms: /<site>, /view/<site>, /site/<site> and the
    // Workspace form /a/<domain>/<site>. The leading view/site/a label
    // is routing, not the tenant — reading it as the tenant made every
    // /view/<site> the same site. For /a/ the tenant is the domain and
    // site together.
    let tenant: string | undefined;
    if (first === 'view' || first === 'site') tenant = second;
    else if (first === 'a') tenant = second && third ? `${second}/${third}` : second;
    else tenant = first;
    return tenant ? `sites.google.com/${tenant}` : `sites.google.com${BARE_TENANT_MARKER}`;
  }
  if (host === 'storage.googleapis.com') {
    // Path-style bucket, possibly dotted: storage.googleapis.com/my.bucket
    // is the same bucket as my.bucket.storage.googleapis.com.
    return first
      ? `${first}.storage.googleapis.com`
      : `storage.googleapis.com${BARE_TENANT_MARKER}`;
  }
  if (host === 'jobs.jobvite.com') {
    return first ? `${first}.jobvite.com` : `jobvite.com${BARE_TENANT_MARKER}`;
  }
  const successFactors = /^career\d*\.successfactors\.(eu|com)$/.exec(host);
  if (successFactors) {
    // Datacenter host: the tenant is the first path segment, or the
    // company parameter on the generic career paths. A bare datacenter
    // host names no tenant at all.
    const generic = first === 'career' || first === 'careers' || first === 'sfcareer';
    const tenant = generic
      ? (url.searchParams.get('company')?.trim().toLowerCase() ?? undefined)
      : first;
    return tenant
      ? `${tenant}.successfactors.${successFactors[1]}`
      : `successfactors.${successFactors[1]}${BARE_TENANT_MARKER}`;
  }
  // Path-style buckets on a regional endpoint host:
  // sgp1.digitaloceanspaces.com/<tenant> is the same bucket as
  // <tenant>.sgp1.digitaloceanspaces.com. Only region-shaped labels
  // count, so a tenant subdomain (acme.digitaloceanspaces.com/<object>)
  // keeps its subdomain identity.
  if (/^[a-z]{3}\d\.digitaloceanspaces\.com$/.test(host)) {
    return first
      ? `${first}.digitaloceanspaces.com`
      : `digitaloceanspaces.com${BARE_TENANT_MARKER}`;
  }
  if (/^[a-z]{2}-[a-z]+-\d+\.linodeobjects\.com$/.test(host)) {
    return first ? `${first}.linodeobjects.com` : `linodeobjects.com${BARE_TENANT_MARKER}`;
  }
  if (/^s3(?:-website)?(?:[-.][a-z0-9-]+)?\.amazonaws\.com$/.test(host)) {
    return first ? `${first}.s3.amazonaws.com` : `s3.amazonaws.com${BARE_TENANT_MARKER}`;
  }
  // The bare platform host (github.io, personio.de, …) is nobody's site.
  if (SHARED_TENANT_SUFFIXES.includes(host)) return `${host}${BARE_TENANT_MARKER}`;
  return registrableHost(host);
}

/**
 * Whether two site identities can name the same site. Equal identities
 * can; a bare-tenant identity (platform named, tenant not) is
 * compatible with any tenant of that platform but with nothing else.
 */
function identitiesCompatible(a: string, b: string): boolean {
  if (a === b) return true;
  for (const [bare, other] of [
    [a, b],
    [b, a],
  ] as const) {
    if (isBareTenantIdentity(bare)) {
      const platform = bare.slice(0, -BARE_TENANT_MARKER.length);
      if (
        other === platform ||
        other.endsWith(`.${platform}`) ||
        other.startsWith(`${platform}/`)
      ) {
        return true;
      }
    }
  }
  return false;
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

  // A mailto/tel link is a contact link, not a web link that failed to
  // use HTTPS: flagging it non-HTTPS (and comparing its empty hostname
  // against the display text) made every honest "email us" link read
  // as suspicious. Only the display-text check below applies to them.
  const isMailto = url.protocol === 'mailto:';
  const isTel = url.protocol === 'tel:';
  if (!isMailto && !isTel && url.protocol !== 'https:') {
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

  const host = stripWww(url.hostname.toLowerCase().replace(/\.+$/, ''));
  if (IPV4.test(host) || host.startsWith('[') || host.includes(':')) {
    signals.push({
      code: 'ip-literal-host',
      message: 'The link points to a raw IP address instead of a company domain.',
    });
  }
  // www.bit.ly and any other subdomain of a shortener still hide the
  // destination behind the shortener. A few of these are not generic
  // shorteners, and the message says what the link actually is: a
  // forms.gle link hides the form owner, a wa.me/t.me link opens a chat
  // and names no employer website at all.
  const shortener = [...SHORTENER_HOSTS].find(
    (short) => host === short || host.endsWith(`.${short}`),
  );
  if (shortener) {
    signals.push({
      code: 'url-shortener-host',
      message:
        shortener === 'forms.gle'
          ? 'The link is a Google Forms short link, so who owns the form is not visible from the link.'
          : shortener === 'wa.me'
            ? 'The link opens a WhatsApp chat, so it names no employer website.'
            : shortener === 't.me'
              ? 'The link opens a Telegram chat, so it names no employer website.'
              : 'The link uses a URL shortener, so the real destination is hidden.',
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
    /\.blogspot\.(?:[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host) ||
    // Path-tenancy free hosting: the tenant is in the path, so there is
    // no subdomain suffix to match.
    host === 'sites.google.com'
  ) {
    signals.push({
      code: 'free-hosting-subdomain',
      message: 'The link is hosted on a free website builder, not a company domain.',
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
    // Single-token display text is parsed the way a browser would read
    // it, not matched against an ASCII host pattern. The pattern form
    // let every disguised spelling slip the mismatch check: userinfo
    // (userinfo form, with or without scheme), a
    // homograph host, a scheme-relative "//acme.com/apply", backslash
    // separators, and percent-encoded dots all name a site to the
    // reader while failing the pattern. Text with whitespace is prose,
    // not a link, and stays unchecked.
    if (text && !/\s/.test(text)) {
      // A dotted token ending in a common TLD reads as a domain to the
      // candidate (acme.com in a userinfo or mailbox local part); a
      // dotted mailbox name (first.last) does not, and must not be read
      // as a spoofed site.
      const domainLike =
        /^(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|in|edu|gov|info|biz|me|app|dev|ai|eu|uk|de|au|ca|us|xyz|site|online|tech)$/i;
      // Email display text — a bare address or a mailto: address — is
      // contact information, not a claim about where the link opens.
      // Compare its domain only, and appropriately: against a mailto
      // link's own domain, never against an ATS board (the employer's
      // email domain legitimately differs from the board domain).
      // Reading a bare address as a URL instead turned its local part
      // into userinfo and flagged honest first.last-style addresses.
      let emailDomain: string | null = null;
      let spoofDomain: string | null = null;
      const mailtoDisplay = /^mailto:([^?]+)/i.exec(text);
      const address = mailtoDisplay
        ? mailtoDisplay[1]!
        : /^[^\s@/:[\]]+@[^\s@/:[\]]+$/.test(text)
          ? text
          : null;
      if (address) {
        let decoded = address;
        try {
          decoded = decodeURIComponent(address);
        } catch {
          // Keep the raw address.
        }
        const at = decoded.lastIndexOf('@');
        const domain =
          at > 0
            ? decoded
                .slice(at + 1)
                .toLowerCase()
                .replace(/\.+$/, '')
            : '';
        if (domain.includes('.')) {
          emailDomain = registrableHost(domain);
          const local = decoded.slice(0, at);
          // A domain-like local part is what the reader sees first:
          // an address whose local part names acme.com but whose
          // mailbox is at evil.com (with or without a second @) reads
          // as acme.com even when the link also opens evil.com.
          const localDomain = local.includes('@') ? local.slice(local.lastIndexOf('@') + 1) : local;
          if (domainLike.test(localDomain)) spoofDomain = registrableHost(localDomain);
        }
      }
      let shownIdentity: string | null = null;
      let userinfoDomain: string | null = null;
      if (!emailDomain) {
        // A bare "host:port" is not a scheme: the part before the colon
        // contains a dot, or the part after it is a port number.
        const scheme = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(text);
        const isBareHost =
          !scheme || scheme[1]!.includes('.') || /^\d+(?:[/?#]|$)/.test(scheme[2]!);
        try {
          const shown = new URL(isBareHost ? `https://${text.replace(/^\/\//, '')}` : text);
          const shownHost = shown.hostname.toLowerCase().replace(/\.+$/, '');
          if (shownHost.includes('.') || shownHost.startsWith('[')) {
            shownIdentity = urlSiteIdentity(shown);
            // Domain-like userinfo is what the reader sees first:
            // a userinfo-spoofed URL reads as acme.com but opens
            // evil.com, even when the real link also opens evil.com.
            let userinfo = shown.username;
            try {
              userinfo = decodeURIComponent(userinfo);
            } catch {
              // Keep the raw userinfo.
            }
            userinfo = userinfo.replace(/[\p{Cc}\s]+/gu, '');
            const userinfoSite = userinfo.includes('@')
              ? userinfo.slice(userinfo.lastIndexOf('@') + 1)
              : userinfo;
            if (domainLike.test(userinfoSite)) userinfoDomain = registrableHost(userinfoSite);
          }
        } catch {
          // Display text that does not parse is not evidence either way.
        }
      }
      // The identity the link itself opens: a mailto link opens the
      // mailbox domain, a tel link opens no site.
      let hrefIdentity: string | null = null;
      if (isMailto) {
        let mailbox = url.pathname;
        try {
          mailbox = decodeURIComponent(mailbox);
        } catch {
          // Keep the raw mailbox.
        }
        const at = mailbox.lastIndexOf('@');
        if (at > 0) hrefIdentity = registrableHost(mailbox.slice(at + 1).toLowerCase());
      } else if (!isTel) {
        hrefIdentity = urlSiteIdentity(url);
      }
      const hrefOnAts = ATS_DISPLAY_HOSTS.some((ats) =>
        ATS_TENANT_ONLY_HOSTS.includes(ats)
          ? host.endsWith(`.${ats}`)
          : host === ats || host.endsWith(`.${ats}`),
      );
      let mismatch = false;
      if (emailDomain) {
        if (spoofDomain !== null && spoofDomain !== emailDomain) mismatch = true;
        else if (isMailto) mismatch = hrefIdentity !== null && emailDomain !== hrefIdentity;
        else if (!isTel && !hrefOnAts) {
          mismatch = hrefIdentity !== null && !identitiesCompatible(emailDomain, hrefIdentity);
        }
      } else if (shownIdentity) {
        if (userinfoDomain !== null && !identitiesCompatible(userinfoDomain, shownIdentity)) {
          mismatch = true;
        } else if (isTel) mismatch = true;
        else if (hrefIdentity !== null && !identitiesCompatible(shownIdentity, hrefIdentity)) {
          mismatch = true;
        }
      }
      if (mismatch) {
        signals.push({
          code: 'display-text-mismatch',
          message: 'The visible link text names a different site than the link actually opens.',
        });
      }
    }
  }

  return signals;
}

/**
 * Job-trust evidence (Stage 6: 6.03, 6.04, 6.08, 6.09).
 *
 * Pure and offline: never fetches a URL, resolves DNS, or calls a provider.
 * Every result is an observation a candidate can read, never a verdict that a
 * posting is safe or a scam. Unknown stays unknown — a missing company
 * website is "not recorded", not a mismatch.
 */
import {
  isBareTenantIdentity,
  registrableHost,
  suspiciousUrlSignals,
  urlSiteIdentity,
  type SuspiciousUrlSignal,
} from './suspicious-url.js';

export type TrustObservationKind = 'supporting' | 'caution' | 'unknown';
export interface TrustObservation {
  code: string;
  kind: TrustObservationKind;
  message: string;
}

const ATS_HOSTS = [
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workable.com',
  'smartrecruiters.com',
  'recruitee.com',
  'workdayjobs.com',
  'myworkdayjobs.com',
];
const FREE_EMAIL_HOSTS = new Set([
  'gmail.com',
  // Gmail's other mailbox domain; a careers contact there is still a
  // free mailbox, not a company domain.
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.in',
  'yahoo.co.uk',
  'yahoo.com.au',
  'yahoo.ca',
  'outlook.com',
  'outlook.in',
  'outlook.co.uk',
  'outlook.com.au',
  'hotmail.com',
  'hotmail.co.in',
  'hotmail.co.uk',
  'hotmail.in',
  'live.com',
  'live.in',
  'msn.com',
  'icloud.com',
  'aol.com',
  'gmx.com',
  'mail.com',
  'mail.ru',
  'ymail.com',
  'zoho.com',
  'zoho.in',
  'zohomail.com',
  'yandex.com',
  'yandex.ru',
  'qq.com',
  '163.com',
  '126.com',
  'naver.com',
  'proton.me',
  'protonmail.com',
  'protonmail.ch',
  'pm.me',
  'rediffmail.com',
]);

/**
 * Free-mail hosts that are also the operating company's own domain: a
 * mailbox at zoho.com on a posting whose company website is zoho.com
 * is that company's own contact, not a free mailbox, so the domain
 * match wins over the free-host caution. Pure mailbox domains
 * (gmail.com and the like) stay caution even if recorded as the
 * "website" — nobody's company website is gmail.com.
 */
const OWN_DOMAIN_FREE_HOSTS = new Set([
  'zoho.com',
  'zoho.in',
  'qq.com',
  'naver.com',
  'yandex.com',
  'yandex.ru',
  'aol.com',
]);

/**
 * Parse a recorded link or website value. A bare domain
 * ("careers.acme.example/jobs") is read as an HTTPS host, but a value
 * with a non-HTTP scheme is not a web link at all: prepending
 * "https://" to a mailto link at acme.example invented an acme.example host
 * (the address became userinfo) and read as supporting evidence.
 */
function parseLink(value: string | null | undefined): URL | null {
  const text = value?.trim();
  if (!text) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(text);
  // A bare "host:port" is not a scheme: the part before the colon
  // contains a dot, or the part after it is a port number.
  const isBareHost = !scheme || scheme[1]!.includes('.') || /^\d+(?:[/?#]|$)/.test(scheme[2]!);
  if (!isBareHost && !/^https?$/i.test(scheme[1]!)) return null;
  try {
    return new URL(isBareHost ? `https://${text}` : text);
  } catch {
    return null;
  }
}

function hostOf(value: string | null | undefined): string | null {
  const host = parseLink(value)
    ?.hostname.toLowerCase()
    .replace(/\.+$/, '')
    .replace(/^www\./, '');
  return host || null;
}

/**
 * Site identity for domain comparison: the registrable domain, plus the
 * tenant segment for path-tenancy hosts (sites.google.com/acme is not
 * sites.google.com/evil). See urlSiteIdentity.
 *
 * Two values identify nobody and return null: a credentialed URL,
 * whose visible name is the userinfo rather than the host it opens
 * (a recorded website naming acme.com in its userinfo but opening
 * evil.com must not vouch for an evil.com apply link), and a bare
 * shared-tenancy host with no tenant named, which every tenant of the
 * platform shares.
 */
function identityOf(value: string | null | undefined): string | null {
  const url = parseLink(value);
  if (!url?.hostname || url.username || url.password) return null;
  const identity = urlSiteIdentity(url);
  return isBareTenantIdentity(identity) ? null : identity;
}

function hasCredentials(value: string | null | undefined): boolean {
  const url = parseLink(value);
  return Boolean(url && (url.username || url.password));
}
const registrable = registrableHost;
const isAtsHost = (host: string) =>
  ATS_HOSTS.some((ats) => host === ats || host.endsWith(`.${ats}`));

/** 6.03 — does the apply/source link sit on the employer's own domain or a known ATS? */
export function employerDomainCheck(input: {
  companyWebsite?: string | null;
  careersEmail?: string | null;
  applyUrl: string;
  sourceUrl?: string | null;
}): TrustObservation[] {
  const out: TrustObservation[] = [];
  const applyHost = hostOf(input.applyUrl);
  const applyIdentity = identityOf(input.applyUrl);
  const websiteIdentity = identityOf(input.companyWebsite);
  if (!applyHost) {
    out.push({
      code: 'apply-host-invalid',
      kind: 'caution',
      message: 'The apply link is not a valid URL.',
    });
    return out;
  }
  if (isAtsHost(applyHost) && !hasCredentials(input.applyUrl)) {
    out.push({
      code: 'apply-on-ats',
      kind: 'supporting',
      message: `The apply link is on a recognised applicant-tracking domain (${registrable(applyHost)}).`,
    });
  } else if (websiteIdentity && applyIdentity === websiteIdentity) {
    out.push({
      code: 'apply-on-employer-domain',
      kind: 'supporting',
      message: 'The apply link is on the same domain as the company website.',
    });
  } else if (websiteIdentity) {
    out.push({
      code: 'apply-domain-differs',
      kind: 'caution',
      // applyIdentity is null for a credentialed or bare-tenant apply
      // link; name its host rather than printing null.
      message: `The apply link domain (${applyIdentity ?? applyHost}) differs from the company website domain (${websiteIdentity}). Check it is the employer's real careers site before sharing documents.`,
    });
  } else {
    out.push({
      code: 'employer-domain-unknown',
      kind: 'unknown',
      // A recorded website can still identify nobody (a bare platform
      // or datacenter host, a credentialed URL); say which it is
      // rather than claiming nothing was recorded.
      message: parseLink(input.companyWebsite)?.hostname
        ? 'The recorded company website does not identify a single employer domain, so the apply-link domain cannot be checked against it.'
        : 'The company website is not recorded, so the apply-link domain cannot be checked against it.',
    });
  }
  if (hasCredentials(input.companyWebsite)) {
    out.push({
      code: 'company-website-credentials',
      kind: 'caution',
      message:
        'The recorded company website embeds a username or password, so the name it shows may not be the site it opens; it cannot vouch for the apply link.',
    });
  }
  // The domain is after the LAST '@': "x@acme.example@evil.example" is an
  // evil.com mailbox with a quoted-looking local part, not acme.com.
  // A trailing dot is the same host; a malformed host is no evidence.
  const rawEmail = input.careersEmail
    ?.trim()
    .replace(/^[^<>]*<([^<>]*)>$/, '$1')
    .trim();
  const at = rawEmail?.lastIndexOf('@') ?? -1;
  const emailCandidate =
    at > 0
      ? rawEmail!
          .slice(at + 1)
          .toLowerCase()
          .replace(/\.+$/, '')
          .replace(/^www\./, '')
      : null;
  const emailHost =
    emailCandidate &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(emailCandidate)
      ? emailCandidate
      : null;
  if (emailHost) {
    // A subdomain of a free-mail host is still that free service's
    // namespace, not a company domain (a mailbox under mail.gmail.com slipped the
    // exact-host check); the dot boundary keeps "evil-gmail.com" out.
    const isFreeEmailHost = [...FREE_EMAIL_HOSTS].some(
      (free) => emailHost === free || emailHost.endsWith(`.${free}`),
    );
    const domainMatches = Boolean(websiteIdentity && registrable(emailHost) === websiteIdentity);
    // The operating company's own mailbox domain matching its website
    // is supporting evidence, not a free-mail caution (see
    // OWN_DOMAIN_FREE_HOSTS); every other free host stays caution
    // even when it matches a recorded "website".
    const ownDomainFreeHost = [...OWN_DOMAIN_FREE_HOSTS].some(
      (own) => emailHost === own || emailHost.endsWith(`.${own}`),
    );
    if (domainMatches && (!isFreeEmailHost || ownDomainFreeHost)) {
      out.push({
        code: 'careers-email-domain-match',
        kind: 'supporting',
        message: 'The careers email domain matches the company website domain.',
      });
    } else if (isFreeEmailHost) {
      out.push({
        code: 'careers-email-free-host',
        kind: 'caution',
        message: 'The careers contact uses a free email service, not a company domain.',
      });
    }
  }
  return out;
}

/** 6.04 — how directly the source represents the employer. Never "verified safe". */
export function sourceVerification(
  source: string,
  sourcePublisher?: string | null,
): TrustObservation {
  // 'manual' is a candidate-entered save-from-URL lead: no provider
  // collected it and saving did not fetch the page, so it is neither an
  // employer board nor an aggregator copy — unknown, stated plainly.
  if (source.trim().toLowerCase() === 'manual') {
    return {
      code: 'source-manual',
      kind: 'unknown',
      message:
        'Added by you from a link you entered; it was not collected from the employer or a board, and the employer has not independently confirmed this posting here.',
    };
  }
  const ats = new Set(['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee']);
  if (ats.has(source.trim().toLowerCase())) {
    return {
      code: 'source-employer-board',
      kind: 'supporting',
      message:
        'Collected from the employer’s own applicant-tracking board, not an aggregator copy.',
    };
  }
  // Publisher is provider-supplied text shown to the candidate: collapse
  // control characters/whitespace, bound it, and drop anything that is
  // really a URL or address rather than a publisher name.
  const publisher = sourcePublisher
    ?.replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (publisher && !publisher.includes('://') && !publisher.includes('@')) {
    return {
      code: 'source-aggregator-via',
      kind: 'unknown',
      message: `Collected via an aggregator that attributes the listing to ${publisher}; the original posting was not independently confirmed.`,
    };
  }
  return {
    code: 'source-aggregator',
    kind: 'unknown',
    message:
      'Collected from an aggregator/board listing; the employer has not independently confirmed this posting here.',
  };
}

const SCAM_PATTERNS: { code: string; pattern: RegExp; message: string }[] = [
  {
    code: 'asks-for-fee',
    pattern:
      // The verb forms too: "deposit ₹1000 to confirm your seat" and
      // "pay ₹500 for registration" name no fee noun, and were missed.
      /\b(registration|processing|training|security|refundable)?\s*(fee|deposit|charge)s?\b[^.]{0,60}\b(pay|paid|payable|payment|deposit|transfer|upi|bank|apply|applies|required)\b|\bpay\b[^.]{0,40}\b(fee|deposit)\b|\bpay\b[^.]{0,40}\bfor\s+(registration|training|joining|processing)\b|\bdeposit\b\s*(?:₹|rs\.?|inr|\$)?\s*[\d,]{3,}\b|\b(pay|send|transfer|deposit)\b[^.]{0,50}\b(?:via|through|on)\s+upi\b|\b(pay|purchase|buy|paid|payment)\b[^.]{0,40}\b(?:laptop|joining|welcome|training|starter|work|id card)?\s*kit\b|\bkit\b[^.]{0,30}\b(?:pay|purchase|charge|fee)\b/i,
    message:
      'The text mentions paying a fee or deposit. Legitimate employers do not charge candidates to apply or join.',
  },
  {
    code: 'gift-card-or-crypto',
    // Payment context required: a cryptocurrency platform or a gift-card
    // benefit is a legitimate employer, not a scam signal. Asking the
    // candidate to pay/send by these routes is the signal.
    pattern:
      /\b(pay|paid|payment|send|transfer|deposit|fee|charge|salary|earn)\b[^.]{0,50}\b(gift\s*cards?|cryptocurrency|crypto|bitcoin|usdt|wire transfer|western union|moneygram)\b|\b(gift\s*cards?|cryptocurrency|crypto|bitcoin|usdt|wire transfer|western union|moneygram)\b[^.]{0,50}\b(pay|payment|send|transfer|deposit|only|accepted|required)\b/i,
    message:
      'The text asks for payment by gift cards, crypto or wire transfer — common recruitment-scam payment routes.',
  },
  {
    code: 'bank-details-upfront',
    // Both word orders: "bank account details, share before joining" and
    // the verb-first "share your OTP" / "send us your bank account
    // details", which the noun-first pattern alone never flagged.
    pattern:
      /\b(bank account|account number|ifsc|otp|one[- ]time password|aadhaar|pan card)\b[^.]{0,60}\b(share|send|submit|provide|before|now)\b|\b(share|send|submit|provide|upload)\b[^.]{0,40}\b(bank account|account number|ifsc|otp|one[- ]time password|aadhaar|pan card)\b/i,
    message:
      'The text asks for bank/identity details or an OTP early. Never share an OTP; share documents only after verifying the employer.',
  },
  {
    code: 'chat-only-contact',
    pattern:
      // Including the verb form: "WhatsApp your resume to …" directs
      // contact to chat just as surely as "contact on WhatsApp".
      /\b(whatsapp|telegram)\b[^.]{0,50}\b(only|directly|message|contact|apply)\b|\b(contact|apply|message|send|share)\b[^.]{0,30}\b(whatsapp|telegram)\b|\b(whatsapp|telegram)\s+(your|us|me)\b[^.]{0,30}\b(resume|cv|details|profile)\b/i,
    message:
      'Contact is directed to WhatsApp/Telegram. Verify the employer through its official website before continuing.',
  },
  {
    code: 'no-interview',
    pattern:
      /\b(no interview|without (any )?interview|direct (joining|selection)|guaranteed (job|selection|placement))\b/i,
    message:
      'The text promises selection without an interview or a guaranteed job — a common scam claim.',
  },
  {
    code: 'unrealistic-pay',
    pattern:
      // No \b before the currency group: ₹ and $ are non-word characters,
      // so a boundary before them never fires after a space and the
      // symbol forms of this pattern could never match at all.
      /\b(earn|salary|income)\b[^.]{0,40}(?:₹|\$|(?<![a-z])(?:rs\.?|inr))\s?[\d,]{4,}\s*(per|\/)\s*(day|week)\b[^.]{0,40}\b(part[- ]time|no experience|work from home|mobile)\b/i,
    message:
      'The advertised pay for part-time/no-experience work looks unrealistic; verify before engaging.',
  },
];

/**
 * A warning sentence is not the thing it warns about: "We never charge a
 * fee", "Do not contact us on WhatsApp", "Never share your OTP" must not
 * flag the honest posting that prints them. The guard is per clause,
 * so a warning followed by an actual fee demand still flags the demand.
 */
const NEGATED_WARNING: Record<string, RegExp> = {
  'asks-for-fee':
    /\b(?:never|do not|don't|will not|won't|not)\s+(?:charge|ask|pay|collect|require|deposit|send|transfer)\b|\bno\s+(?:registration\s+|processing\s+|training\s+|security\s+)?(?:fee|charge|deposit|payment)\b|\b(?:fee|charge|deposit)\b[^.]{0,30}\b(?:not (?:required|payable)|never|waived|free)\b/i,
  'bank-details-upfront':
    // Documents shared after an offer for background verification (BGV)
    // or payroll are the normal hiring flow, not an upfront demand; the
    // same demand with no after-offer timing still flags. A bare
    // "payroll"/"onboarding" mention is not timing: "bank details for
    // payroll before the interview" and "OTP for onboarding" still flag.
    /\b(?:never|do not|don't|not)\b[^.]{0,30}\b(?:share|send|provide|submit)\b|\b(?:after\s+(?:joining|the\s+offer|offer|selection|onboarding)|post[-\s]offer)\b/i,
  'chat-only-contact':
    /\b(?:never|do not|don't|not)\s+(?:contact|apply|message|whatsapp|telegram|send|share)\b|\bno\s+(?:whatsapp|telegram)\b/i,
  // Honest warnings about the remaining signals get the same protection:
  // "Never pay by gift card", "We do not offer direct joining".
  'gift-card-or-crypto':
    /\b(?:never|do not|don't|will not|won't|not)\b[^.]{0,40}\b(?:pay|ask|send|accept|payment|gift cards?|bitcoin|crypto)\b/i,
  'no-interview':
    /\b(?:never|do not|don't|will not|won't|not|no)\b[^.]{0,30}\b(?:direct (?:joining|selection)|guaranteed|without (?:any )?interview|no interview)\b|\bevery candidate\b[^.]{0,40}\binterview\b/i,
  'unrealistic-pay':
    /\b(?:never|do not|don't|will not|won't|not|no)\b[^.]{0,40}\b(?:guarantee|promise|earn|salary|income)\b/i,
};

/** 6.08 — recruitment-scam indicators in posting text. Observations only. */
export function scamIndicators(text: string): TrustObservation[] {
  if (!text?.trim()) return [];
  // Clause-level, not just sentence-level: "We never charge a fee, but pay
  // a deposit to confirm your seat" puts the warning and the demand in one
  // sentence, and a sentence-wide negation guard suppressed the demand.
  // The same laundering works with "and": "We never charge a fee and you
  // must pay a deposit…" — so an "and" before a demand verb also starts a
  // new clause, while "never charge a fee and never ask…" stays one
  // negated warning per clause.
  const clauses = text
    .split(/(?<=[.!?])\s+|\n+/)
    .flatMap((sentence) =>
      sentence.split(
        /;|\s*,\s*(?:but|however)\b\s*|\s+\b(?:but|however)\b\s+|\s+\band\s+(?=(?:you\s+|please\s+)?(?:must\s+|should\s+|need\s+to\s+)?(?:pay|send|share|submit|provide|upload|transfer|deposit|message|contact|apply)\b)/i,
      ),
    )
    .filter((part) => part.trim());
  // A fee warning must not launder a demand after a colon, dash or a
  // comma before the demand verb either: "We never charge a fee: pay a
  // deposit…", "Although we never charge a fee, pay a deposit…", "The
  // registration fee is waived, pay a deposit instead." Fee checks run
  // on those sub-clauses too; other codes keep whole clauses so an
  // after-offer timing phrase before a colon still excuses documents.
  const feeClauses = clauses.flatMap((clause) =>
    clause.split(
      /[:\u2014]|\s*,\s*(?=(?:you\s+|please\s+)?(?:must\s+|should\s+|need\s+to\s+)?(?:pay|send|transfer|deposit)\b)/i,
    ),
  );
  return SCAM_PATTERNS.filter(({ code, pattern }) => {
    const units = code === 'asks-for-fee' ? feeClauses : clauses;
    return units.some((clause) => {
      if (!pattern.test(clause)) return false;
      // After-offer timing never excuses an OTP demand; only a genuine
      // "never share your OTP" warning stays silent.
      if (code === 'bank-details-upfront' && /\b(?:otp|one[- ]time password)\b/i.test(clause)) {
        return !/\b(?:never|do not|don't|not)\b[^.]{0,30}\b(?:share|send|provide|submit)\b/i.test(
          clause,
        );
      }
      return !NEGATED_WARNING[code]?.test(clause);
    });
  }).map(({ code, message }) => ({
    code,
    kind: 'caution' as const,
    message,
  }));
}

export interface JobTrustEvidence {
  /** review = caution present; evidence = supporting only; unknown = nothing checkable. Never "safe". */
  level: 'review' | 'evidence' | 'unknown';
  observations: TrustObservation[];
  urlSignals: SuspiciousUrlSignal[];
}

/**
 * Source-link signals worth a caution. The source URL is where the listing
 * was collected, so a shortener/IP-literal/credentialed/non-HTTPS/punycode
 * source is evidence about the listing itself — it used to be accepted as
 * an input and never read, so an IP-hosted source behind a clean ATS apply
 * link read as supporting evidence only. Length, subdomain count and
 * free-hosting are excluded here: aggregator tracking URLs are legitimately
 * long and small employers legitimately sit on hosted subdomains.
 * Exported so callers checking additional recorded source links (a saved
 * lead's extra `sourceLinks`) apply the same caution set, not a copy.
 */
export const SOURCE_URL_CAUTION_CODES: ReadonlySet<string> = new Set([
  'invalid-url',
  'non-https-scheme',
  'credentials-in-url',
  'ip-literal-host',
  'url-shortener-host',
  'punycode-host',
]);

/** 6.09 — combine URL, domain, source and text evidence for one posting. */
export function assessJobTrust(input: {
  applyUrl: string;
  sourceUrl?: string | null;
  source: string;
  sourcePublisher?: string | null;
  companyWebsite?: string | null;
  careersEmail?: string | null;
  title?: string;
  description?: string;
}): JobTrustEvidence {
  const applySignals = suspiciousUrlSignals(input.applyUrl);
  const sourceSignals =
    input.sourceUrl && input.sourceUrl !== input.applyUrl
      ? suspiciousUrlSignals(input.sourceUrl).filter((s) => SOURCE_URL_CAUTION_CODES.has(s.code))
      : [];
  const urlSignals = [...applySignals, ...sourceSignals];
  const observations: TrustObservation[] = [
    ...employerDomainCheck(input),
    sourceVerification(input.source, input.sourcePublisher),
    ...scamIndicators(`${input.title ?? ''}\n${input.description ?? ''}`),
    ...applySignals.map((s) => ({
      code: `url-${s.code}`,
      kind: 'caution' as const,
      message: s.message,
    })),
    ...sourceSignals.map((s) => ({
      code: `source-url-${s.code}`,
      kind: 'caution' as const,
      message: s.message
        .replace(/^The link/, 'The source link')
        .replace(/^The domain/, 'The source-link domain'),
    })),
  ];
  const level = observations.some((o) => o.kind === 'caution')
    ? 'review'
    : observations.some((o) => o.kind === 'supporting')
      ? 'evidence'
      : 'unknown';
  return { level, observations, urlSignals };
}

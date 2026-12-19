/**
 * Job-trust evidence (Stage 6: 6.03, 6.04, 6.08, 6.09).
 *
 * Pure and offline: never fetches a URL, resolves DNS, or calls a provider.
 * Every result is an observation a candidate can read, never a verdict that a
 * posting is safe or a scam. Unknown stays unknown — a missing company
 * website is "not recorded", not a mismatch.
 */
import { suspiciousUrlSignals, type SuspiciousUrlSignal } from './suspicious-url.js';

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
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'proton.me',
  'protonmail.com',
  'rediffmail.com',
]);

function hostOf(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    return new URL(value.includes('://') ? value : `https://${value}`).hostname
      .toLowerCase()
      .replace(/^www\./, '');
  } catch {
    return null;
  }
}
function registrable(host: string): string {
  const labels = host.split('.').filter(Boolean);
  // Common two-level public suffixes (co.in, com.au, …) keep three labels.
  if (labels.length >= 3 && /^(co|com|net|org|ac|gov)$/.test(labels[labels.length - 2]!)) {
    return labels.slice(-3).join('.');
  }
  return labels.length <= 2 ? host : labels.slice(-2).join('.');
}
const sameDomain = (a: string, b: string) => registrable(a) === registrable(b);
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
  const websiteHost = hostOf(input.companyWebsite);
  if (!applyHost) {
    out.push({
      code: 'apply-host-invalid',
      kind: 'caution',
      message: 'The apply link is not a valid URL.',
    });
    return out;
  }
  if (isAtsHost(applyHost)) {
    out.push({
      code: 'apply-on-ats',
      kind: 'supporting',
      message: `The apply link is on a recognised applicant-tracking domain (${registrable(applyHost)}).`,
    });
  } else if (websiteHost && sameDomain(applyHost, websiteHost)) {
    out.push({
      code: 'apply-on-employer-domain',
      kind: 'supporting',
      message: 'The apply link is on the same domain as the company website.',
    });
  } else if (websiteHost) {
    out.push({
      code: 'apply-domain-differs',
      kind: 'caution',
      message: `The apply link domain (${registrable(applyHost)}) differs from the company website domain (${registrable(websiteHost)}). Check it is the employer's real careers site before sharing documents.`,
    });
  } else {
    out.push({
      code: 'employer-domain-unknown',
      kind: 'unknown',
      message:
        'The company website is not recorded, so the apply-link domain cannot be checked against it.',
    });
  }
  const emailHost = input.careersEmail
    ?.split('@')[1]
    ?.toLowerCase()
    .replace(/^www\./, '');
  if (emailHost) {
    if (FREE_EMAIL_HOSTS.has(emailHost)) {
      out.push({
        code: 'careers-email-free-host',
        kind: 'caution',
        message: 'The careers contact uses a free email service, not a company domain.',
      });
    } else if (websiteHost && sameDomain(emailHost, websiteHost)) {
      out.push({
        code: 'careers-email-domain-match',
        kind: 'supporting',
        message: 'The careers email domain matches the company website domain.',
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
  const ats = new Set(['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee']);
  if (ats.has(source)) {
    return {
      code: 'source-employer-board',
      kind: 'supporting',
      message:
        'Collected from the employer’s own applicant-tracking board, not an aggregator copy.',
    };
  }
  if (sourcePublisher?.trim()) {
    return {
      code: 'source-aggregator-via',
      kind: 'unknown',
      message: `Collected via an aggregator that attributes the listing to ${sourcePublisher.trim()}; the original posting was not independently confirmed.`,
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
      /\b(registration|processing|training|security|refundable)?\s*(fee|deposit|charge)s?\b[^.]{0,60}\b(pay|paid|payment|deposit|transfer|upi|bank)\b|\bpay\b[^.]{0,40}\b(fee|deposit)\b/i,
    message:
      'The text mentions paying a fee or deposit. Legitimate employers do not charge candidates to apply or join.',
  },
  {
    code: 'gift-card-or-crypto',
    pattern:
      /\b(gift\s*cards?|cryptocurrency|bitcoin|usdt|wire transfer|western union|moneygram)\b/i,
    message:
      'The text mentions gift cards, crypto or wire transfer — common recruitment-scam payment routes.',
  },
  {
    code: 'bank-details-upfront',
    pattern:
      /\b(bank account|account number|ifsc|otp|one[- ]time password|aadhaar|pan card)\b[^.]{0,60}\b(share|send|submit|provide|before|now)\b/i,
    message:
      'The text asks for bank/identity details or an OTP early. Never share an OTP; share documents only after verifying the employer.',
  },
  {
    code: 'chat-only-contact',
    pattern:
      /\b(whatsapp|telegram)\b[^.]{0,50}\b(only|directly|message|contact|apply)\b|\b(contact|apply|message)\b[^.]{0,30}\b(whatsapp|telegram)\b/i,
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
      /\b(earn|salary|income)\b[^.]{0,40}\b(₹|rs\.?|inr|\$)\s?[\d,]{4,}\s*(per|\/)\s*(day|week)\b[^.]{0,40}\b(part[- ]time|no experience|work from home|mobile)\b/i,
    message:
      'The advertised pay for part-time/no-experience work looks unrealistic; verify before engaging.',
  },
];

/** 6.08 — recruitment-scam indicators in posting text. Observations only. */
export function scamIndicators(text: string): TrustObservation[] {
  if (!text?.trim()) return [];
  return SCAM_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(({ code, message }) => ({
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
  const urlSignals = suspiciousUrlSignals(input.applyUrl);
  const observations: TrustObservation[] = [
    ...employerDomainCheck(input),
    sourceVerification(input.source, input.sourcePublisher),
    ...scamIndicators(`${input.title ?? ''}\n${input.description ?? ''}`),
    ...urlSignals.map((s) => ({
      code: `url-${s.code}`,
      kind: 'caution' as const,
      message: s.message,
    })),
  ];
  const level = observations.some((o) => o.kind === 'caution')
    ? 'review'
    : observations.some((o) => o.kind === 'supporting')
      ? 'evidence'
      : 'unknown';
  return { level, observations, urlSignals };
}

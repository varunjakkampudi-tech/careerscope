/**
 * Verified referrals and warm introductions domain logic (Stage 14), feature-flagged off.
 *
 * The API routes using this module refuse every request unless the operator explicitly
 * enables referrals, and registration stays disabled pending owner self-approved legal text
 * (B-03). Privacy floor encoded here:
 *
 * - a referrer must have a verified identity and a verified company association before
 *   they can signal availability or accept a request;
 * - an introduction happens only with consent from both sides, and either side can
 *   revoke at any time, which deletes the shared details;
 * - paid referrals are abuse: messages asking for money are rejected outright;
 * - outcomes are tracked only as coarse states the candidate confirms.
 */

/** Referrer identity verification lifecycle, mirroring employer verification. */
export const referrerVerificationStatuses = [
  'unverified',
  'pending',
  'verified',
  'rejected',
  'suspended',
] as const;
export type ReferrerVerificationStatus = (typeof referrerVerificationStatuses)[number];

const referrerTransitions: Record<
  ReferrerVerificationStatus,
  readonly ReferrerVerificationStatus[]
> = {
  unverified: ['pending'],
  pending: ['verified', 'rejected'],
  verified: ['suspended'],
  rejected: ['pending'],
  suspended: ['pending'],
};

export function referrerVerificationTransition(
  from: ReferrerVerificationStatus,
  to: ReferrerVerificationStatus,
): boolean {
  return referrerTransitions[from].includes(to);
}

/** A company association counts only when the work-email domain matches the company. */
export function companyAssociationVerified(input: {
  workEmailDomain: string;
  companyDomain: string;
  domainConfirmed: boolean;
}): boolean {
  const normalize = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/^www\./, '');
  return (
    input.domainConfirmed &&
    normalize(input.workEmailDomain) === normalize(input.companyDomain) &&
    normalize(input.companyDomain).includes('.')
  );
}

/** Normalise a claimed company/work-email domain; null when it is not a bare domain. */
export function normalizeCompanyDomain(value: string): string | null {
  const domain = value
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  if (domain.length < 3 || domain.length > 253 || !domain.includes('.')) return null;
  if (/[\s/@:?#_[\]\\]/.test(domain)) return null;
  const labels = domain.split('.');
  if (labels.some((l) => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l))) return null;
  if (!/^[a-z]{2,}$/.test(labels[labels.length - 1]!)) return null;
  return domain;
}

/** Availability signalling: verified referrers only, with a bounded open-request cap. */
export const maxOpenReferralRequests = 5;

export function canSignalAvailability(input: {
  verification: ReferrerVerificationStatus;
  associationVerified: boolean;
  openRequests: number;
}): boolean {
  return (
    input.verification === 'verified' &&
    input.associationVerified &&
    input.openRequests < maxOpenReferralRequests
  );
}

/** Referral request lifecycle. Revocation is possible from every non-terminal state. */
export const referralRequestStatuses = [
  'pending',
  'accepted',
  'declined',
  'introduced',
  'completed',
  'withdrawn',
  'revoked',
  'expired',
] as const;
export type ReferralRequestStatus = (typeof referralRequestStatuses)[number];

const referralTransitions: Record<ReferralRequestStatus, readonly ReferralRequestStatus[]> = {
  pending: ['accepted', 'declined', 'withdrawn', 'revoked', 'expired'],
  accepted: ['introduced', 'withdrawn', 'revoked'],
  declined: [],
  introduced: ['completed', 'revoked'],
  completed: ['revoked'],
  withdrawn: [],
  revoked: [],
  expired: [],
};

export function referralTransition(
  from: ReferralRequestStatus,
  to: ReferralRequestStatus,
): boolean {
  return referralTransitions[from].includes(to);
}

/**
 * Consent-based introduction: both sides must have consented to sharing their details
 * for this request, and neither may have revoked. One-sided consent shares nothing.
 */
export function canIntroduce(input: {
  status: ReferralRequestStatus;
  candidateConsented: boolean;
  referrerConsented: boolean;
  revoked: boolean;
}): boolean {
  return (
    input.status === 'accepted' &&
    input.candidateConsented &&
    input.referrerConsented &&
    !input.revoked
  );
}

/** Messaging opens only after acceptance, and closes permanently on revocation. */
export function canMessageReferral(status: ReferralRequestStatus): boolean {
  return status === 'accepted' || status === 'introduced';
}

/**
 * Abuse protection: paid-referral solicitation is rejected. Detection is deliberately
 * narrow (explicit payment language) so ordinary messages are never blocked silently;
 * a match rejects the message with a clear reason instead of shadow-filtering.
 */
const paidReferralPatterns = [
  /\bpay(?:ment|ing|s)?\b[\s\S]{0,40}\b(?:referral|refer|introduction|introduce)\b/i,
  /\b(?:referral|refer|introduction)\b[\s\S]{0,40}\b(?:fee|charge|price|cost|paid|payment|money|cash|₹|rs\.?|inr|upi)\b/i,
  /\b(?:fee|charge|price)\b[\s\S]{0,40}\b(?:referral|refer|introduction)\b/i,
  /₹\s?\d[\d,]*\s*(?:for|to)\s*(?:refer|referral)/i,
  /\bpaid\s+(?:referral|introduction)\b/i,
  /\b(?:buy|sell|selling|purchase)\b[\s\S]{0,30}\b(?:referral|introduction)\b/i,
  // Direct money solicitation in a referral thread needs no word "referral":
  // "pay me 500", "send money", "transfer to my UPI", "cash please".
  /\bpay\s+(?:me\s+)?(?:₹|rs\.?|inr|money|cash|\d)/i,
  /\b(?:send|transfer|give)\s+(?:me\s+)?(?:₹|rs\.?|inr|money|cash|\d[\d,]*\s*(?:₹|rs\.?|inr|rupees?)\b)/i,
  /\b(?:send|transfer)\b[\s\S]{0,30}\bupi\b/i,
  /\b(?:money|cash|payment|upi)\b[\s\S]{0,30}\b(?:please|first|upfront|advance|before)\b/i,
  /\b(?:charge|charging|fee|price)\s+(?:is\s+)?(?:₹|rs\.?|inr)?\s*\d/i,
  /\bfor\s+(?:money|cash|a\s+fee|payment)\b/i,
];

/**
 * Normalise before matching so trivial obfuscation cannot bypass the check:
 * unicode compatibility forms, zero-width characters, spaced-out letters
 * ("p a y"), dotted letters ("p.a.y") and repeated separators all collapse
 * to the plain wording. Newlines are preserved as spaces, so a solicitation
 * split across lines still matches.
 */
function normalizePaidReferralText(message: string): string {
  const collapsed = message
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ');
  return collapsed.replace(/\b(?:[a-z][\s.\-_]){2,}[a-z]\b/gi, (word) =>
    word.replace(/[\s.\-_]/g, ''),
  );
}

export function isPaidReferralSolicitation(message: string): boolean {
  const text = normalizePaidReferralText(message);
  return paidReferralPatterns.some((pattern) => pattern.test(text));
}

/** Per-candidate request rate cap, so referral spam cannot flood referrers. */
export const maxReferralRequestsPerDay = 3;

export function referralRequestAllowed(input: {
  requestsToday: number;
  message: string;
  referrerAvailable: boolean;
}): { allowed: boolean; reason: 'rate_limit' | 'paid_referral' | 'unavailable' | null } {
  if (isPaidReferralSolicitation(input.message)) return { allowed: false, reason: 'paid_referral' };
  if (!input.referrerAvailable) return { allowed: false, reason: 'unavailable' };
  if (input.requestsToday >= maxReferralRequestsPerDay)
    return { allowed: false, reason: 'rate_limit' };
  return { allowed: true, reason: null };
}

/** Coarse outcomes, confirmed by the candidate; never inferred from silence. */
export const referralOutcomes = [
  'unknown',
  'applied',
  'interviewing',
  'offer',
  'hired',
  'not_progressed',
] as const;
export type ReferralOutcome = (typeof referralOutcomes)[number];

export function referralOutcomeTransition(from: ReferralOutcome, to: ReferralOutcome): boolean {
  if (from === to) return false;
  if (from === 'hired' || from === 'not_progressed') return false;
  return referralOutcomes.indexOf(to) > referralOutcomes.indexOf(from) || to === 'not_progressed';
}

/**
 * Revocation/deletion: revoking a request erases the shared introduction details and
 * message thread, keeping only an anonymised audit stub (ids and timestamps).
 */
export function referralRevocationPlan(_status: ReferralRequestStatus): {
  deleteMessages: boolean;
  deleteSharedDetails: boolean;
  keepAuditStub: boolean;
} {
  return {
    deleteMessages: true,
    deleteSharedDetails: true,
    keepAuditStub: true,
  };
}

/**
 * Consenting-referrer directory (14.04): a referrer appears only while
 * they signal availability, which itself requires verified identity and a
 * verified company association and stays under the open-request cap.
 * Turning availability off removes them immediately. Directory entries
 * carry the request reference and claimed company only — never a name,
 * photo or contact detail.
 */
export function referrerDirectoryEligible(input: {
  verification: ReferrerVerificationStatus;
  associationVerified: boolean;
  available: boolean;
  openRequests: number;
  isSelf: boolean;
}): boolean {
  return input.available && !input.isSelf && canSignalAvailability(input);
}

/** Bounded directory search text; null means list without a company filter. */
export function normalizeReferrerDirectoryQuery(value: string | undefined): string | null {
  if (value === undefined) return null;
  const query = value.trim().replace(/\s+/g, ' ');
  if (query.length === 0) return null;
  return query.slice(0, 100);
}

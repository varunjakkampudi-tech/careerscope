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
  if (!referrerVerificationStatuses.includes(from)) return false;
  return referrerTransitions[from].includes(to);
}

/**
 * Public mailbox providers: an address there proves nothing about a
 * company, so claiming the provider itself as the company domain can
 * never verify an association.
 */
const publicMailboxDomains = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.in',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
  'rediffmail.com',
  'mail.com',
  'yandex.com',
  'qq.com',
  '163.com',
] as const;

/** A company association counts only when the work-email domain matches the company. */
export function companyAssociationVerified(input: {
  workEmailDomain: string;
  companyDomain: string;
  domainConfirmed: boolean;
}): boolean {
  // Both sides must be bare domains (the same normaliser the claim route
  // uses): two equally malformed strings matching each other — a scheme,
  // a path, inner spaces — never verify anything.
  const workEmailDomain = normalizeCompanyDomain(input.workEmailDomain);
  const companyDomain = normalizeCompanyDomain(input.companyDomain);
  if (input.domainConfirmed !== true || !workEmailDomain || !companyDomain) return false;
  if (workEmailDomain !== companyDomain) return false;
  return !publicMailboxDomains.some(
    (domain) => companyDomain === domain || companyDomain.endsWith(`.${domain}`),
  );
}

/**
 * Normalise a claimed company/work-email/employer domain; null when it is
 * not a bare domain. Surrounding spaces, case, one leading `www.` and one
 * trailing dot are normalised away (` www.Example.com. ` -> `example.com`);
 * anything else that is not a bare host — a scheme, path, port, userinfo,
 * inner spaces, empty or over-long labels — is refused, never repaired.
 */
export function normalizeCompanyDomain(value: string): string | null {
  if (typeof value !== 'string') return null;
  const domain = value
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  if (domain.length < 3 || domain.length > 253 || !domain.includes('.')) return null;
  if (/[\s/@:?#_[\]\\]/.test(domain)) return null;
  const labels = domain.split('.');
  if (labels.some((l) => l.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l)))
    return null;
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
    input.associationVerified === true &&
    Number.isInteger(input.openRequests) &&
    input.openRequests >= 0 &&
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
  if (!referralRequestStatuses.includes(from)) return false;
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
  // Strict booleans only: truthy non-booleans are not consent, and
  // anything but an explicit `revoked: false` blocks introduction.
  return (
    input.status === 'accepted' &&
    input.candidateConsented === true &&
    input.referrerConsented === true &&
    input.revoked === false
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
  // Amount-first and amount-after wording without a currency word:
  // "referral for 500 rupees", "$50 for a referral", "500/- for referral".
  /\b(?:referral|refer|introduction)\b[\s\S]{0,30}\b\d[\d,]*\s*(?:rupees?|rs\.?|inr|₹|\/-)/i,
  /(?:\$|₹|rs\.?|inr)\s?\d[\d,]*[\s\S]{0,30}\b(?:referral|refer|introduction)\b/i,
  /\b\d[\d,]*\s*\/-\s*(?:for|to)\s*(?:refer|referral)/i,
  // A UPI handle or "UPI id" shared in a referral thread is a payment
  // destination; there is no legitimate reason to exchange one here.
  /\bupi\s*(?:id)?\s*[:-]/i,
  /\b[a-z0-9._-]{2,}@(?:okhdfcbank|okicici|okaxis|oksbi|okbizaxis|paytm|ybl|upi|axl|ibl|ptyes|ptsbi)\b/i,
  // Bare amounts and punctuated price wording, still no "referral" needed:
  // "send 500", "transfer 2000 please", "price: 500", "cost is 500",
  // "payment required". The amount needs three digits so ordinary
  // "give me 5 minutes" stays allowed.
  /\b(?:(?:pay|send|transfer)\s+(?:me\s+)?|give\s+me\s+)\d[\d,]{2,}\b/i,
  /\b(?:price|fee|charge|charges|cost|amount)\s*(?:is\s*)?[:-]?\s*(?:₹|rs\.?|inr|\$)?\s*\d/i,
  /\b(?:payment|money|cash)\s+(?:is\s+)?(?:required|needed|mandatory|expected)\b/i,
  /\bcharges?\s+(?:apply|applicable)\b/i,
  // Joined and spelled-out amounts: "payme500", "pay five hundred rupees",
  // "transfer two thousand". The verb anchors these, so ordinary wording
  // about roles or effort stays allowed.
  /\bpayme\s*(?:₹|rs\.?|inr)?\s*\d/i,
  /\b(?:pay|send|transfer|give)\s+(?:me\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:\s+(?:hundred|thousand|lakh))?(?:\s+(?:rupees?|rs\.?|inr|₹))?\b/i,
  // Dollar/bucks amounts and non-cash payment rails: "referral $50",
  // "500 bucks and I will refer you", "venmo/paypal/zelle/cashapp me",
  // "pay me in crypto", "send bitcoin", "send me a gift card". The
  // payment-rail verbs anchor these, so naming a rail as an employer or
  // a skill ("I work at PayPal") stays allowed.
  /\b(?:referral|refer|introduction)\b[\s\S]{0,30}(?:\$\s?\d|\b\d[\d,]*\s*(?:dollars?|bucks?|usd)\b)/i,
  /(?:\$\s?\d[\d,]*|\b\d[\d,]*\s*(?:dollars?|bucks?|usd)\b)[\s\S]{0,30}\b(?:referral|refer|introduction)\b/i,
  /\b(?:venmo|paypal|zelle|cashapp|cash\s*app)\s+(?:me\b|\$|₹|rs\.?|inr|\d)/i,
  /\b(?:pay|send|transfer|give)\b[\s\S]{0,30}\b(?:crypto|bitcoin|btc|ethereum|usdt|gift\s*card)\b/i,
  /\bgift\s*card\b[\s\S]{0,30}\b(?:referral|refer|introduction)\b/i,
  // "charge you 500", "my fee is five hundred", "payment of 500": the
  // charge/fee/payment noun anchors these without the word "referral".
  /\bcharge\s+(?:you\s+)?(?:₹|rs\.?|inr|\$)?\s*\d/i,
  /\b(?:fee|charge|price|payment)\s+(?:is\s+|of\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:\s+(?:hundred|thousand|lakh))?\b/i,
  /\bpayment\s+of\s+(?:₹|rs\.?|inr|\$)?\s*\d/i,
  // Indian payment rails used as verbs, like venmo/paypal above:
  // "gpay me", "phonepe me please", "paytm me 500", "upi me 500". Naming
  // a rail as an employer or skill ("I work at Paytm", "UPI integration")
  // stays allowed because the "me"/amount anchor is required.
  /\b(?:gpay|google\s*pay|phonepe|paytm|bhim|upi)\s+(?:me\b|₹|rs\.?|inr|\d)/i,
  // Bare amount plus urgency, no verb or "referral" needed in a referral
  // thread: "₹500 please", "500 rupees first".
  /(?:₹|rs\.?|inr|\$)\s?\d[\d,]*\s*(?:please|first|upfront|advance|before)\b/i,
  /\b\d[\d,]*\s*(?:rupees?|rs\.?|inr|₹|dollars?|bucks?)\s+(?:please|first|upfront|advance|before)\b/i,
  // Spelled-out amount next to referral wording, either order:
  // "five hundred rupees then referral", "referral for five hundred rupees".
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:\s+(?:hundred|thousand|lakh))?\s+(?:rupees?|rs\.?|inr|₹|dollars?|bucks?)\b[\s\S]{0,30}\b(?:referral|refer|introduction)\b/i,
  /\b(?:referral|refer|introduction)\b[\s\S]{0,30}\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:\s+(?:hundred|thousand|lakh))?\s+(?:rupees?|rs\.?|inr|₹|dollars?|bucks?)\b/i,
];

/**
 * Normalise before matching so trivial obfuscation cannot bypass the check:
 * unicode compatibility forms, zero-width characters, spaced-out letters
 * ("p a y"), dotted letters ("p.a.y") and repeated separators all collapse
 * to the plain wording. Newlines are preserved as spaces, so a solicitation
 * split across lines still matches.
 */
function normalizePaidReferralText(message: string): string {
  if (typeof message !== 'string') return '';
  const collapsed = message
    .normalize('NFKC')
    // Cyrillic/Greek look-alikes for the solicitation letters (pаy, cаsh).
    .replace(/[\u0430\u03b1]/g, 'a')
    .replace(/[\u0435\u03b5]/g, 'e')
    .replace(/[\u043e\u03bf]/g, 'o')
    .replace(/[\u0440\u03c1]/g, 'p')
    .replace(/[\u0441]/g, 'c')
    .replace(/[\u0445\u03c7]/g, 'x')
    .replace(/[\u0443]/g, 'y')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    // "pay-me-500" and "paid_referral" are the same words spaced out;
    // letter-anchored so amount forms like "500/-" stay intact.
    .replace(/(?<=[a-z])[-_]+(?=[a-z0-9])/gi, ' ')
    // Leetspeak for the solicitation verbs only: p@y / p4y / c@sh.
    .replace(/\bp[@4]y\b/gi, 'pay')
    .replace(/\bc[@4]sh\b/gi, 'cash')
    .replace(/\s+/g, ' ');
  // Spaced-out digits after a payment verb ("send 5 0 0") collapse to the
  // amount; spaced digits elsewhere are left alone.
  const digitsCollapsed = collapsed.replace(
    /\b(pay|send|transfer|give)(\s+me)?\s+((?:\d\s+){2,}\d)\b/gi,
    (_match, verb: string, me: string | undefined, digits: string) =>
      `${verb}${me ?? ''} ${digits.replace(/\s+/g, '')}`,
  );
  return digitsCollapsed.replace(/\b(?:[a-z][\s.\-_]){2,}[a-z]\b/gi, (word) =>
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
  if (input.referrerAvailable !== true) return { allowed: false, reason: 'unavailable' };
  // A malformed count (NaN, negative, fractional) fails closed as the cap
  // already reached, never as zero requests made.
  if (
    !Number.isInteger(input.requestsToday) ||
    input.requestsToday < 0 ||
    input.requestsToday >= maxReferralRequestsPerDay
  )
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
  if (!referralOutcomes.includes(from) || !referralOutcomes.includes(to)) return false;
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
  return input.available === true && input.isSelf === false && canSignalAvailability(input);
}

/** Bounded directory search text; null means list without a company filter. */
export function normalizeReferrerDirectoryQuery(value: string | undefined): string | null {
  // A non-string query (a repeated parameter parsed as an array, a
  // number from a miswired caller) is no filter, never a throw.
  if (typeof value !== 'string') return null;
  const query = [...value]
    .map((char) => {
      const point = char.codePointAt(0) ?? 0;
      return point < 0x20 || point === 0x7f ? ' ' : char;
    })
    .join('')
    .trim()
    .replace(/\s+/g, ' ');
  if (query.length === 0) return null;
  // Bound the length without splitting a surrogate pair into a lone half
  // that cannot be stored or matched.
  const bounded = query.slice(0, 100);
  const last = bounded.charCodeAt(bounded.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? bounded.slice(0, -1) : bounded;
}

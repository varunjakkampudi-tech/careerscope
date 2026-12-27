/**
 * Application email classification and event detection (12.14/12.15).
 *
 * The candidate pastes the text of an application email they received.
 * CareerScope never reads a mailbox: there is no Gmail/Outlook connection
 * behind this, and the pasted text is classified in memory and never
 * stored or logged. Classification is a deterministic phrase table (no
 * model call, no provider), building on the pasted-status classifier from
 * 12.16 and adding assessment, outreach and job-alert categories plus
 * structured hints (dates, times, link hosts, action/deadline phrases).
 *
 * Detection never changes anything: a suggested lead status is only a
 * suggestion the candidate confirms through the existing candidate-
 * approved proposal flow on a lead. Unclear or tied wording classifies as
 * `other` and needs candidate review rather than a guess.
 */

import { z } from 'zod';
import {
  classifyPastedStatusText,
  pastedStatusTextMaxLength,
  signalMatchesWithNegation,
  type ProposedLeadStatus,
  type StatusProposalConfidence,
} from './leads.js';

export const emailCategories = [
  'application_received',
  'assessment',
  'interview_invitation',
  'offer',
  'rejection',
  'recruiter_outreach',
  'job_alert',
  'other',
] as const;
export type EmailCategory = (typeof emailCategories)[number];

export const detectedEventTypes = [
  'interview',
  'offer',
  'rejection',
  'assessment',
  'deadline',
] as const;
export type DetectedEventType = (typeof detectedEventTypes)[number];

export type DetectedEmailEvent = {
  type: DetectedEventType;
  confidence: StatusProposalConfidence;
  signals: string[];
};

export type EmailClassification = {
  category: EmailCategory;
  confidence: StatusProposalConfidence;
  /** Matched phrase ids for the winning category; never the pasted wording. */
  signals: string[];
  scores: Record<Exclude<EmailCategory, 'other'>, number>;
  detectedEvents: DetectedEmailEvent[];
  /** Explicit calendar dates found in the text, ISO `yyyy-mm-dd`, at most five. */
  dates: string[];
  /** Explicit clock times found in the text, at most five. */
  times: string[];
  /** Host names of links in the text only; paths and query tokens are dropped. */
  linkHosts: string[];
  actionRequired: boolean;
  deadlineMentioned: boolean;
  /**
   * Lead status this email suggests, or null. A suggestion only: nothing
   * changes until the candidate approves it on the lead (12.16).
   */
  suggestedLeadStatus: ProposedLeadStatus | null;
  requiresCandidateConfirmation: boolean;
  needsReview: boolean;
  textStored: false;
};

/** Same bound as the pasted-status proposal (12.16); the text is never stored. */
export const classifyEmailSchema = z
  .object({ text: z.string().trim().min(10).max(pastedStatusTextMaxLength) })
  .strict();

type CategorySignal = {
  id: string;
  category: Exclude<EmailCategory, 'other'>;
  weight: 1 | 2 | 3;
  pattern: RegExp;
};

// Supplementary phrases beyond the 12.16 status table: the categories that
// table does not cover, plus common wordings it misses. Signal ids are
// what is shown back; the pasted wording never is.
const categorySignals: readonly CategorySignal[] = [
  {
    id: 'assessment:online-assessment',
    category: 'assessment',
    weight: 3,
    pattern: /\bonline (?:assessment|test)\b/i,
  },
  {
    id: 'assessment:coding-challenge',
    category: 'assessment',
    weight: 3,
    pattern: /\bcoding (?:challenge|test|assessment)\b/i,
  },
  {
    id: 'assessment:complete-assessment',
    category: 'assessment',
    weight: 3,
    pattern: /\bcomplete (?:the|your) (?:assessment|test|assignment)\b/i,
  },
  {
    id: 'assessment:aptitude-test',
    category: 'assessment',
    weight: 2,
    pattern: /\baptitude test\b/i,
  },
  {
    id: 'assessment:take-home',
    category: 'assessment',
    weight: 2,
    pattern: /\btake[- ]home (?:assignment|exercise|task)\b/i,
  },
  {
    id: 'outreach:came-across-profile',
    category: 'recruiter_outreach',
    weight: 3,
    pattern: /\bcame across your profile\b/i,
  },
  {
    id: 'outreach:profile-matches',
    category: 'recruiter_outreach',
    weight: 2,
    pattern: /\byour profile (?:matches|stood out|caught)\b/i,
  },
  {
    id: 'outreach:would-you-be-interested',
    category: 'recruiter_outreach',
    weight: 2,
    pattern: /\bwould you be interested\b/i,
  },
  {
    id: 'outreach:reaching-out',
    category: 'recruiter_outreach',
    weight: 2,
    pattern: /\breaching out (?:regarding|about|for)\b/i,
  },
  {
    id: 'alert:job-alert',
    category: 'job_alert',
    weight: 3,
    pattern: /\bjob alert\b/i,
  },
  {
    id: 'alert:new-jobs-matching',
    category: 'job_alert',
    weight: 3,
    pattern: /\bnew jobs? matching\b/i,
  },
  {
    id: 'alert:jobs-for-you',
    category: 'job_alert',
    weight: 2,
    pattern: /\bjobs? (?:you may be interested in|recommended for you|for you)\b/i,
  },
  {
    id: 'interview:is-scheduled',
    category: 'interview_invitation',
    weight: 3,
    pattern: /\binterview (?:is |has been )?scheduled\b/i,
  },
  {
    id: 'interview:confirm-availability',
    category: 'interview_invitation',
    weight: 2,
    pattern: /\bconfirm your availability\b/i,
  },
  {
    id: 'offer:accept-offer',
    category: 'offer',
    weight: 2,
    pattern: /\baccept (?:the|this|your) offer\b/i,
  },
  {
    id: 'rejection:not-shortlisted',
    category: 'rejection',
    weight: 3,
    pattern: /\bnot (?:been )?shortlisted\b/i,
  },
  {
    id: 'applied:application-under-review',
    category: 'application_received',
    weight: 2,
    pattern: /\bapplication is (?:now )?under review\b/i,
  },
];

const categoryToStatus: Partial<Record<EmailCategory, ProposedLeadStatus>> = {
  application_received: 'applied',
  interview_invitation: 'interviewing',
  offer: 'offer',
  rejection: 'rejected',
};
const categoryToEvent: Partial<Record<EmailCategory, DetectedEventType>> = {
  interview_invitation: 'interview',
  offer: 'offer',
  rejection: 'rejection',
  assessment: 'assessment',
};

const monthNumbers: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Explicit dates only, in unambiguous forms: ISO, day/month/year (the
 * Indian convention this product uses), and month-name forms. Anything
 * that is not a real calendar date is dropped, never corrected by
 * guessing a different reading.
 */
function extractDates(text: string): string[] {
  const found = new Set<string>();
  const add = (value: string | null) => {
    if (value) found.add(value);
  };
  for (const match of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g))
    add(isoDate(Number(match[1]), Number(match[2]), Number(match[3])));
  for (const match of text.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/g))
    add(isoDate(Number(match[3]), Number(match[2]), Number(match[1])));
  // Abbreviation or full month name only: a loose `[a-z]*` tail read
  // "5 marathon 2027" as 5 March and "5 mayonnaise 2027" as 5 May,
  // inventing a date the email never stated.
  const monthName =
    '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|' +
    'aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  for (const match of text.matchAll(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${monthName}\\.?\\s+(20\\d{2})\\b`, 'gi'),
  ))
    add(
      isoDate(
        Number(match[3]),
        monthNumbers[match[2]!.toLowerCase().slice(0, 3)]!,
        Number(match[1]),
      ),
    );
  for (const match of text.matchAll(
    new RegExp(`\\b${monthName}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`, 'gi'),
  ))
    add(
      isoDate(
        Number(match[3]),
        monthNumbers[match[1]!.toLowerCase().slice(0, 3)]!,
        Number(match[2]),
      ),
    );
  return [...found].sort().slice(0, 5);
}

function extractTimes(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (value: string) => {
    if (!seen.has(value) && found.length < 5) {
      seen.add(value);
      found.push(value);
    }
  };
  for (const match of text.matchAll(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/gi)) {
    const hour = Number(match[1]);
    add(`${hour}:${match[2] ?? '00'} ${match[3]!.toUpperCase()}`);
  }
  for (const match of text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*(?:am|pm)\b)/gi)) {
    // A 12-hour time already captured above is not repeated as 24-hour.
    const hour = Number(match[1]);
    if (hour >= 1 && hour <= 12 && seen.has(`${hour}:${match[2]} AM`)) continue;
    if (hour >= 1 && hour <= 12 && seen.has(`${hour}:${match[2]} PM`)) continue;
    add(`${String(hour).padStart(2, '0')}:${match[2]}`);
  }
  return found;
}

function extractLinkHosts(text: string): string[] {
  const hosts: string[] = [];
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    // Parse the URL instead of regexing the authority: in
    // `https://meet.example.com@evil.example.net/` the first dotted label
    // is userinfo, not the host, and reporting it would vouch for the
    // wrong site. Credentials, ports, paths and query tokens never leave
    // this function; only the parsed hostname does.
    let host: string;
    try {
      host = new URL(match[0].replace(/[.,;:!?)\]}]+$/, '')).hostname
        .toLowerCase()
        .replace(/\.$/, '');
    } catch {
      continue;
    }
    if (host.includes('.') && !hosts.includes(host) && hosts.length < 3) hosts.push(host);
  }
  return hosts;
}

const actionPattern =
  /\bplease (?:confirm|respond|reply|complete|submit|accept|schedule|book|choose|select|upload|sign)\b|\baction required\b|\bconfirm your availability\b/i;
const deadlinePattern =
  /\b(?:deadline|expires on|valid until|last date)\b|\b(?:respond|complete|submit|accept|reply)(?:\s+[a-z]+){0,3}?\s+by\b/i;

function confidenceFor(score: number, margin: number): StatusProposalConfidence {
  return score >= 3 && margin >= 2 ? 'high' : score >= 2 && margin >= 1 ? 'medium' : 'low';
}

/**
 * Classify pasted application email text (12.14) and detect interview,
 * offer, rejection and assessment events in it (12.15). Pure and
 * deterministic: same text, same result, nothing stored, nothing changed.
 */
export function classifyApplicationEmail(text: string): EmailClassification {
  const base = classifyPastedStatusText(text);
  const scores: Record<Exclude<EmailCategory, 'other'>, number> = {
    application_received: base.scores.applied,
    assessment: 0,
    interview_invitation: base.scores.interviewing,
    offer: base.scores.offer,
    rejection: base.scores.rejected,
    recruiter_outreach: 0,
    job_alert: 0,
  };
  const matched: CategorySignal[] = [];
  for (const signal of categorySignals) {
    // Same negation rule as the status table: a negated phrase ("no
    // online assessment", "do not accept the offer", "no interview is
    // scheduled") never counts toward the category it names, so it can
    // neither win the category nor raise a detected event. Terminal
    // negations ("not shortlisted", "not inviting you") already score
    // as rejection through the base classification.
    if (signalMatchesWithNegation(signal.pattern, text).unnegated) {
      scores[signal.category] += signal.weight;
      matched.push(signal);
    }
  }
  const ranked = (Object.keys(scores) as Array<Exclude<EmailCategory, 'other'>>).sort(
    (a, b) => scores[b] - scores[a],
  );
  const top = ranked[0]!;
  const runnerUp = ranked[1]!;
  const tied = scores[top] === 0 || scores[top] === scores[runnerUp];
  const category: EmailCategory = tied ? 'other' : top;
  const confidence: StatusProposalConfidence = tied
    ? 'low'
    : confidenceFor(scores[top], scores[top] - scores[runnerUp]);

  const signalsFor = (value: Exclude<EmailCategory, 'other'>): string[] => {
    const own = matched.filter((signal) => signal.category === value).map((signal) => signal.id);
    // Every category score includes the 12.16 table's score for the
    // matching status, so its signals for that status belong here too —
    // not only when that status won the base classification. Otherwise a
    // runner-up detected event, or a winner lifted above the base winner
    // (or out of a base tie) by a supplementary phrase, reports empty or
    // partial signals for a score the base table produced. A phrase both
    // tables score ("not shortlisted") is reported once.
    const status = categoryToStatus[value];
    const fromBase = status ? base.signalsByStatus[status] : [];
    return [...new Set([...fromBase, ...own])];
  };

  const dates = extractDates(text);
  // Same negation rule as the category signals: "no action required" and
  // "there is no deadline" are the commonest application-email wordings,
  // and reporting them as an action/deadline (and raising a deadline
  // event off any date in the text) states the opposite of the email.
  const deadlineMentioned = signalMatchesWithNegation(deadlinePattern, text).unnegated;
  const detectedEvents: DetectedEmailEvent[] = [];
  for (const value of ranked) {
    const eventType = categoryToEvent[value];
    // A single weak phrase (score 1) never raises an event on its own.
    if (!eventType || scores[value] < 2) continue;
    const otherBest = Math.max(
      ...ranked.filter((entry) => entry !== value).map((entry) => scores[entry]),
    );
    detectedEvents.push({
      type: eventType,
      confidence: confidenceFor(scores[value], scores[value] - otherBest),
      signals: signalsFor(value),
    });
  }
  if (deadlineMentioned && dates.length > 0)
    detectedEvents.push({ type: 'deadline', confidence: 'medium', signals: ['deadline:phrase'] });

  const suggestedLeadStatus = tied ? null : (categoryToStatus[category] ?? null);
  return {
    category,
    confidence,
    signals: tied ? [] : signalsFor(top),
    scores,
    detectedEvents,
    dates,
    times: extractTimes(text),
    linkHosts: extractLinkHosts(text),
    actionRequired: signalMatchesWithNegation(actionPattern, text).unnegated,
    deadlineMentioned,
    suggestedLeadStatus,
    requiresCandidateConfirmation: suggestedLeadStatus !== null,
    needsReview: tied || confidence === 'low',
    textStored: false,
  };
}

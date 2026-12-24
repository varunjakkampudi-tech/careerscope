/**
 * Trust evidence for a saved lead at click-through (9.03).
 *
 * Pure and offline, like the shared assessment it wraps: it never fetches a
 * URL or resolves DNS. The search view already shows `assessJobTrust()`
 * evidence for a posting; a saved lead carries the same recorded fields
 * (apply/source links, source, company website), so the lead detail shows
 * the same observations beside its "Open posting" link instead of leaving
 * the candidate to click through with no employer-domain evidence.
 *
 * A lead can also record extra per-source links (`sourceLinks`) beyond the
 * primary source URL. Those links are rendered as click-throughs too, so
 * each distinct extra link gets the same source-link caution signals the
 * shared assessment applies to the primary source URL — a shortener or
 * IP-literal extra link must not hide behind a clean primary link.
 */
import './zod-config';
import {
  SOURCE_URL_CAUTION_CODES,
  assessJobTrust,
  suspiciousUrlSignals,
  type JobTrustEvidence,
  type SuspiciousUrlSignal,
  type TrustObservation,
} from '@careerscope/shared';

/** The recorded lead fields trust evidence is derived from. */
export interface LeadTrustInput {
  applyUrl: string;
  sourceUrl: string;
  source: string;
  sourceLinks?: readonly { source: string; url: string }[] | undefined;
  companyWebsite?: string | null | undefined;
  title?: string | undefined;
  description?: string | undefined;
}

export function leadTrustEvidence(lead: LeadTrustInput): JobTrustEvidence {
  const base = assessJobTrust({
    applyUrl: lead.applyUrl,
    sourceUrl: lead.sourceUrl,
    source: lead.source,
    companyWebsite: lead.companyWebsite ?? null,
    title: lead.title,
    description: lead.description,
  });

  // Extra recorded source links: skip the apply and primary source URLs
  // (already assessed, never double-counted) and repeat URLs. One
  // observation per caution code — the message is about the kind of link,
  // and duplicate codes would also collide as list keys in the UI.
  const seenUrls = new Set([lead.applyUrl, lead.sourceUrl]);
  const extraSignals: SuspiciousUrlSignal[] = [];
  const seenCodes = new Set<string>();
  for (const link of lead.sourceLinks ?? []) {
    if (seenUrls.has(link.url)) continue;
    seenUrls.add(link.url);
    for (const signal of suspiciousUrlSignals(link.url)) {
      if (!SOURCE_URL_CAUTION_CODES.has(signal.code) || seenCodes.has(signal.code)) continue;
      seenCodes.add(signal.code);
      extraSignals.push(signal);
    }
  }
  if (extraSignals.length === 0) return base;

  const observations: TrustObservation[] = [
    ...base.observations,
    ...extraSignals.map((signal) => ({
      code: `source-link-url-${signal.code}`,
      kind: 'caution' as const,
      message: signal.message
        .replace(/^The link/, 'A recorded source link')
        .replace(/^The domain/, 'A recorded source-link domain'),
    })),
  ];
  return {
    // Every extra signal here is a caution, so the level is review even
    // when the primary links read as supporting evidence only.
    level: 'review',
    observations,
    urlSignals: [...base.urlSignals, ...extraSignals],
  };
}

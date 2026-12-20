import '../lib/zod-config';
import {
  MATCH_DIMENSION_LABELS,
  type CollectedJob,
  type MatchDimension,
} from '@careerscope/shared';
import Link from 'next/link';
import { localizedText, useInterfaceLocale } from '@/lib/locale';

export default function MatchEvidence({ match }: { match: NonNullable<CollectedJob['match']> }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <section className="match-evidence" aria-label="Match evidence">
      {/* A visually-styled label, not a heading: this widget is embedded at
          different heading depths across the app (a job-list accordion vs a
          saved-lead detail panel), and a fixed <h#> here would be correct in
          one context and skip a level in the other. The section already has
          its own accessible name via aria-label. */}
      <p className="match-evidence-title">Match Breakdown</p>
      {/* CS-18: a hard exclusion must say which rule excluded the listing,
          never just present a low-looking number with no explanation. */}
      {match.excludedReason && (
        <p className="match-excluded" role="alert">
          Excluded: {match.excludedReason}
        </p>
      )}
      <div className="match-flags">
        {match.confidence === 'low' && (
          <span>Limited description — score capped, treat as low-confidence</span>
        )}
        {match.flaggedCompany && <span>Do Not Apply</span>}
      </div>
      <dl className="match-dimensions">
        {Object.entries(match.dimensions).map(([name, dimension]) => (
          <div key={name}>
            <dt>
              {MATCH_DIMENSION_LABELS[name as MatchDimension] ?? name}
              <strong>{Math.round(dimension.score * 100)}%</strong>
            </dt>
            <dd>
              <span
                className="match-bar"
                role="meter"
                aria-label={MATCH_DIMENSION_LABELS[name as MatchDimension] ?? name}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(dimension.score * 100)}
              >
                <span style={{ width: `${Math.min(100, Math.max(0, dimension.score * 100))}%` }} />
              </span>
              {dimension.reason}
            </dd>
          </div>
        ))}
      </dl>
      <dl className="match-skills">
        <div>
          <dt>Matched Skills</dt>
          <dd>
            {match.matchedRequiredSkills.length > 0 && (
              <>
                {t('matchRequiredLabel')}: {match.matchedRequiredSkills.join(', ')}.{' '}
              </>
            )}
            {match.matchedPreferredSkills.length > 0 && (
              <>
                {t('matchPreferredLabel')}: {match.matchedPreferredSkills.join(', ')}.{' '}
              </>
            )}
            {match.matchedRequiredSkills.length === 0 &&
              match.matchedPreferredSkills.length === 0 &&
              (match.matchedSkills.join(', ') || 'None identified')}
          </dd>
        </div>
        <div>
          <dt>Missing Skills</dt>
          <dd>
            {match.missingRequiredSkills.length > 0 && (
              <>
                {t('matchRequiredLabel')}: {match.missingRequiredSkills.join(', ')}.{' '}
              </>
            )}
            {match.missingPreferredSkills.length > 0 && (
              <>
                {t('matchPreferredLabel')}: {match.missingPreferredSkills.join(', ')}.{' '}
              </>
            )}
            {match.missingRequiredSkills.length === 0 &&
              match.missingPreferredSkills.length === 0 &&
              (match.missingSkills.join(', ') || 'None identified')}
            {match.missingRequiredSkills.length > 0 && <> {t('matchMissingGuidance')}</>}
          </dd>
        </div>
        <div>
          <dt>Resume</dt>
          {/* resumeConsidered=false must read as "no resume on file", never as
              "resume matched nothing" - a candidate with no resume and one
              whose resume simply didn't match this listing look different. */}
          <dd>
            {!match.resumeConsidered
              ? 'No resume on file — scored from your saved profile only'
              : match.resumeSkills.length > 0
                ? `Resume contributed: ${match.resumeSkills.join(', ')}`
                : 'Resume on file — none of its skills matched this listing'}
          </dd>
        </div>
      </dl>
      <Link className="match-transparency-link" href="/matching">
        How matching works
      </Link>
    </section>
  );
}

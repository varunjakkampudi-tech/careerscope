import '../lib/zod-config';
import type { CollectedJob, MatchDimension } from '@careerscope/shared';
import Link from 'next/link';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
import { localizedMatchReason } from '@/lib/match-reason';
import { NoticeState } from './ui-states';

// Dimension labels are keyed by the stable dimension id the matching
// engine returns, so they follow the interface language. Per-job reasons
// carry a stable template code and render in the interface language too;
// a breakdown stored before codes existed falls back to its English audit
// text, marked language-undetermined. The exclusion text still arrives as
// English engine data and is marked the same way.
const dimensionLabelKeys: Record<MatchDimension, InterfaceMessage> = {
  skills: 'matchDimension_skills',
  title: 'matchDimension_title',
  seniority: 'matchDimension_seniority',
  experience: 'matchDimension_experience',
  education: 'matchDimension_education',
  location: 'matchDimension_location',
  industry: 'matchDimension_industry',
  compensation: 'matchDimension_compensation',
  recency: 'matchDimension_recency',
};

export default function MatchEvidence({ match }: { match: NonNullable<CollectedJob['match']> }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <section className="match-evidence" aria-label={t('matchEvidenceLabel')} lang={locale}>
      {/* A visually-styled label, not a heading: this widget is embedded at
          different heading depths across the app (a job-list accordion vs a
          saved-lead detail panel), and a fixed <h#> here would be correct in
          one context and skip a level in the other. The section already has
          its own accessible name via aria-label. */}
      <p className="match-evidence-title">{t('matchBreakdown')}</p>
      {/* CS-18: a hard exclusion must say which rule excluded the listing,
          never just present a low-looking number with no explanation. */}
      {match.excludedReason && (
        <NoticeState tone="alert" className="match-excluded">
          {t('matchExcludedPrefix')}: <span lang="und">{match.excludedReason}</span>
        </NoticeState>
      )}
      <div className="match-flags">
        {match.confidence === 'low' && <span>{t('matchLimitedDescription')}</span>}
        {match.flaggedCompany && <span>{t('matchDoNotApply')}</span>}
      </div>
      <dl className="match-dimensions">
        {Object.entries(match.dimensions).map(([name, dimension]) => {
          const labelKey = dimensionLabelKeys[name as MatchDimension];
          const label = labelKey ? t(labelKey) : name;
          return (
            <div key={name}>
              <dt>
                {labelKey ? label : <span lang="und">{label}</span>}
                <strong>{Math.round(dimension.score * 100)}%</strong>
              </dt>
              <dd>
                <span
                  className="match-bar"
                  role="meter"
                  aria-label={label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(dimension.score * 100)}
                >
                  <span
                    style={{ width: `${Math.min(100, Math.max(0, dimension.score * 100))}%` }}
                  />
                </span>
                {localizedMatchReason(locale, dimension) ?? (
                  <span lang="und">{dimension.reason}</span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      <dl className="match-skills">
        <div>
          <dt>{t('matchMatchedSkills')}</dt>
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
              (match.matchedSkills.join(', ') || t('matchNoneIdentified'))}
          </dd>
        </div>
        <div>
          <dt>{t('matchMissingSkills')}</dt>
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
              (match.missingSkills.join(', ') || t('matchNoneIdentified'))}
            {match.missingRequiredSkills.length > 0 && <> {t('matchMissingGuidance')}</>}
          </dd>
        </div>
        <div>
          <dt>{t('resume')}</dt>
          {/* resumeConsidered=false must read as "no resume on file", never as
              "resume matched nothing" - a candidate with no resume and one
              whose resume simply didn't match this listing look different. */}
          <dd>
            {!match.resumeConsidered
              ? t('matchNoResumeOnFile')
              : match.resumeSkills.length > 0
                ? `${t('matchResumeContributed')}: ${match.resumeSkills.join(', ')}`
                : t('matchResumeNoSkillMatch')}
          </dd>
        </div>
      </dl>
      {match.ranking && (
        <dl className="match-skills">
          <div>
            <dt>{t('matchRankingLabel')}</dt>
            <dd>
              {t('matchRankingNote')}
              {match.ranking.sharedTerms.length > 0 && (
                <>
                  {' '}
                  {t('matchRankingSharedTerms')}: {match.ranking.sharedTerms.join(', ')}
                </>
              )}
            </dd>
          </div>
        </dl>
      )}
      <Link className="match-transparency-link" href="/matching">
        {t('matchHowMatchingWorks')}
      </Link>
    </section>
  );
}

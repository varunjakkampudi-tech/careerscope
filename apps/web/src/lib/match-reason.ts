/** Localised match-dimension explanations (en/te/hi) from engine reason codes. */

import type { MatchDimensionScore } from '@careerscope/shared';
import { localizedText, type InterfaceLocale, type InterfaceMessage } from './locale';

// Every reason code the matching engine emits maps to one catalogue
// template. A code with no entry (a newer engine, or a breakdown stored
// before codes existed) falls back to the English audit text, which the
// caller marks language-undetermined rather than presenting as localised.
const reasonKeys: Record<string, InterfaceMessage> = {
  skillsNoneNamed: 'matchReason_skillsNoneNamed',
  skillsCoverage: 'matchReason_skillsCoverage',
  titleNoTarget: 'matchReason_titleNoTarget',
  titleClose: 'matchReason_titleClose',
  titlePartial: 'matchReason_titlePartial',
  titleDifferent: 'matchReason_titleDifferent',
  seniorityUnstated: 'matchReason_seniorityUnstated',
  seniorityUnknown: 'matchReason_seniorityUnknown',
  senioritySame: 'matchReason_senioritySame',
  seniorityGap: 'matchReason_seniorityGap',
  experienceUnstated: 'matchReason_experienceUnstated',
  experienceUnknown: 'matchReason_experienceUnknown',
  experienceInside: 'matchReason_experienceInside',
  experienceShort: 'matchReason_experienceShort',
  experienceAbove: 'matchReason_experienceAbove',
  educationUnstated: 'matchReason_educationUnstated',
  educationNotRequired: 'matchReason_educationNotRequired',
  educationUnknown: 'matchReason_educationUnknown',
  educationMeetsPreference: 'matchReason_educationMeetsPreference',
  educationMeetsRequirement: 'matchReason_educationMeetsRequirement',
  educationEquivalentAccepted: 'matchReason_educationEquivalentAccepted',
  educationEquivalent: 'matchReason_educationEquivalent',
  educationPreferred: 'matchReason_educationPreferred',
  educationRequired: 'matchReason_educationRequired',
  industryNoPreference: 'matchReason_industryNoPreference',
  industryUnstated: 'matchReason_industryUnstated',
  industryPreferred: 'matchReason_industryPreferred',
  industryOutside: 'matchReason_industryOutside',
  locationRemote: 'matchReason_locationRemote',
  locationRemoteOnly: 'matchReason_locationRemoteOnly',
  locationNoPreference: 'matchReason_locationNoPreference',
  locationUnstated: 'matchReason_locationUnstated',
  locationIn: 'matchReason_locationIn',
  locationMetro: 'matchReason_locationMetro',
  locationShortCommute: 'matchReason_locationShortCommute',
  locationDailyCommute: 'matchReason_locationDailyCommute',
  locationLongCommute: 'matchReason_locationLongCommute',
  locationRelocateNear: 'matchReason_locationRelocateNear',
  locationBeyondCommute: 'matchReason_locationBeyondCommute',
  locationRelocateFar: 'matchReason_locationRelocateFar',
  locationOutsideFar: 'matchReason_locationOutsideFar',
  locationRelocateOutside: 'matchReason_locationRelocateOutside',
  locationOutside: 'matchReason_locationOutside',
  compensationUndisclosed: 'matchReason_compensationUndisclosed',
  compensationComponentsOnly: 'matchReason_compensationComponentsOnly',
  compensationNoExpectation: 'matchReason_compensationNoExpectation',
  compensationCurrency: 'matchReason_compensationCurrency',
  compensationMeetsWhole: 'matchReason_compensationMeetsWhole',
  compensationMeetsTop: 'matchReason_compensationMeetsTop',
  compensationTopsOut: 'matchReason_compensationTopsOut',
  recencyUnknown: 'matchReason_recencyUnknown',
  recencyUnreadable: 'matchReason_recencyUnreadable',
  recencyToday: 'matchReason_recencyToday',
  recencyDaysAgo: 'matchReason_recencyDaysAgo',
  notScoredExcluded: 'matchReason_notScoredExcluded',
};

function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{([a-z][a-zA-Z0-9]*)\}/g, (slot, name: string) =>
    name in params ? String(params[name]) : slot,
  );
}

/**
 * The dimension explanation in the interface language, or null when the
 * breakdown carries no known code and the caller must show the English
 * audit text as language-undetermined. Compensation suffixes (stated
 * bonus/equity total, named benefits) are appended from their own
 * templates so no English fragment leaks into a localised sentence;
 * benefit names themselves stay as the posting stated them.
 */
export function localizedMatchReason(
  locale: InterfaceLocale,
  dimension: Pick<MatchDimensionScore, 'reasonCode' | 'reasonParams'>,
): string | null {
  const key = dimension.reasonCode ? reasonKeys[dimension.reasonCode] : undefined;
  if (!key) return null;
  const params = dimension.reasonParams ?? {};
  let text = fill(localizedText(locale, key), params);
  if (params.includesTotal === 1) {
    text += ` ${localizedText(locale, 'matchReason_compensationIncludesTotal')}`;
  }
  if (typeof params.benefits === 'string' && params.benefits.length > 0) {
    text += `; ${fill(localizedText(locale, 'matchReason_compensationBenefits'), params)}`;
  }
  return text;
}

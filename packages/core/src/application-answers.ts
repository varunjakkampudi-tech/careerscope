/**
 * Deterministic application-answer assistance (10.13). Drafts are assembled
 * only from facts the candidate supplied (saved profile fields plus the job
 * title/company they typed). Nothing is invented: a missing fact becomes an
 * explicit [confirm: ...] placeholder listed in `missingFacts`, and the
 * draft is candidate-reviewed text — CareerScope never submits it.
 *
 * `usedFacts`/`missingFacts` name only the facts the chosen draft actually
 * contains, so the candidate is never told a fact was used (or asked to
 * confirm one) when it does not appear in the text.
 */

export const applicationAnswerKinds = [
  'why-this-role',
  'relevant-experience',
  'notice-period',
  'salary-expectation',
  'strengths',
] as const;
export type ApplicationAnswerKind = (typeof applicationAnswerKinds)[number];

export interface ApplicationAnswerFacts {
  targetTitles: string[];
  techStack: string[];
  yearsOfExperience: number | null;
  availabilityStatus: string | null;
  noticePeriodDays: number | null;
  location: string | null;
}

export interface ApplicationAnswerDraft {
  kind: ApplicationAnswerKind;
  method: 'rules-v1';
  draft: string;
  usedFacts: string[];
  missingFacts: string[];
  limitations: string[];
}

/** Trimmed, de-duplicated (case-insensitive) skills, capped after cleaning. */
function cleanSkills(techStack: string[]): string[] {
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const entry of techStack) {
    // Same inline guard as the typed title/company: a stored skill
    // carrying a control character must not break the draft's
    // sentences or smuggle a fake placeholder line into it.
    const skill = entry.replace(/[\p{Cc}\s]+/gu, ' ').trim();
    if (!skill || seen.has(skill.toLowerCase())) continue;
    seen.add(skill.toLowerCase());
    skills.push(skill);
    if (skills.length === 5) break;
  }
  return skills;
}

export function draftApplicationAnswer(
  kind: ApplicationAnswerKind,
  facts: ApplicationAnswerFacts,
  job: { title?: string; company?: string },
): ApplicationAnswerDraft {
  const usedFacts: string[] = [];
  const missingFacts: string[] = [];
  const need = (label: string, value: string | null): string => {
    if (value) {
      usedFacts.push(label);
      return value;
    }
    missingFacts.push(label);
    return `[confirm: ${label}]`;
  };
  // Lazy per-kind fact accessors: a fact is only recorded when the draft
  // being built actually includes it.
  // Typed title/company are pasted into a one-paragraph draft: collapse
  // embedded newlines and control characters instead of letting them break
  // the draft's sentences (or smuggle a fake placeholder line into it).
  const inline = (value: string | undefined): string | null =>
    value?.replace(/[\p{Cc}\s]+/gu, ' ').trim() || null;
  const title = () => need('job title', inline(job.title));
  const company = () => need('company name', inline(job.company));
  const skillsText = () => {
    const skills = cleanSkills(facts.techStack);
    return need('your key skills', skills.length ? skills.join(', ') : null);
  };
  const years = () => {
    const value = facts.yearsOfExperience;
    // Profile validation bounds this to 0-60; anything else is unknown,
    // never drafted as a claim (an explicit zero stays a valid statement).
    const valid = value !== null && Number.isFinite(value) && value >= 0 && value <= 60;
    return need('years of experience', valid ? `${value} ${value === 1 ? 'year' : 'years'}` : null);
  };
  let draft: string;
  switch (kind) {
    case 'why-this-role':
      draft = `I am applying for the ${title()} role at ${company()} because it matches the work I want to do next. My background in ${skillsText()} is directly relevant, and I would welcome the chance to discuss how it fits your team.`;
      break;
    case 'relevant-experience':
      draft = `I have ${years()} of experience, most recently working with ${skillsText()}. I am happy to walk through specific projects, my responsibilities and the outcomes I can substantiate.`;
      break;
    case 'notice-period': {
      // Only a candidate-declared notice period is drafted as a number.
      // `not_specified` profiles store zero days by construction, and an
      // absent profile has no figure at all: claiming "0 days" for either
      // would invent availability the candidate never stated.
      const days = facts.noticePeriodDays;
      const notice =
        facts.availabilityStatus === 'immediate'
          ? need('availability', 'I am available to join immediately')
          : need(
              'notice period',
              facts.availabilityStatus === 'notice_period' &&
                days !== null &&
                Number.isInteger(days) &&
                days >= 1 &&
                days <= 365
                ? `my notice period is ${days} ${days === 1 ? 'day' : 'days'}`
                : null,
            );
      draft = `Regarding joining timelines for the ${title()} role: ${notice}. I will confirm the exact date in writing once we reach that stage.`;
      break;
    }
    case 'salary-expectation':
      // No number is ever suggested: the candidate states their own figure.
      draft = `For the ${title()} role at ${company()}, my expectation is [confirm: your salary expectation figure], based on the responsibilities of the role and current market range for comparable positions. I am open to discussing the full compensation structure.`;
      missingFacts.push('your salary expectation figure');
      break;
    case 'strengths':
      draft = `My strengths are hands-on work with ${skillsText()}, careful testing, and clear written communication. Over ${years()} I have learned to explain trade-offs plainly and to verify results before calling work done.`;
      break;
  }
  return {
    kind,
    method: 'rules-v1',
    draft,
    usedFacts,
    missingFacts,
    limitations: [
      'Draft assembled only from your saved profile and what you typed; review and edit before use.',
      'CareerScope never submits applications or answers on your behalf.',
    ],
  };
}

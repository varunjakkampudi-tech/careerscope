/**
 * Deterministic application-answer assistance (10.13). Drafts are assembled
 * only from facts the candidate supplied (saved profile fields plus the job
 * title/company they typed). Nothing is invented: a missing fact becomes an
 * explicit [confirm: ...] placeholder listed in `missingFacts`, and the
 * draft is candidate-reviewed text — CareerScope never submits it.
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
  const title = need('job title', job.title?.trim() || null);
  const company = need('company name', job.company?.trim() || null);
  const skills = facts.techStack.slice(0, 5);
  const skillsText = need('your key skills', skills.length ? skills.join(', ') : null);
  const years = need(
    'years of experience',
    facts.yearsOfExperience === null ? null : `${facts.yearsOfExperience} years`,
  );
  let draft: string;
  switch (kind) {
    case 'why-this-role':
      draft = `I am applying for the ${title} role at ${company} because it matches the work I want to do next. My background in ${skillsText} is directly relevant, and I would welcome the chance to discuss how it fits your team.`;
      break;
    case 'relevant-experience':
      draft = `I have ${years} of experience, most recently working with ${skillsText}. I am happy to walk through specific projects, my responsibilities and the outcomes I can substantiate.`;
      break;
    case 'notice-period': {
      const notice =
        facts.availabilityStatus === 'immediate'
          ? need('availability', 'I am available to join immediately')
          : need(
              'notice period',
              facts.noticePeriodDays === null
                ? null
                : `my notice period is ${facts.noticePeriodDays} days`,
            );
      draft = `Regarding joining timelines for the ${title} role: ${notice}. I will confirm the exact date in writing once we reach that stage.`;
      break;
    }
    case 'salary-expectation':
      // No number is ever suggested: the candidate states their own figure.
      missingFacts.push('your salary expectation figure');
      draft = `For the ${title} role at ${company}, my expectation is [confirm: your salary expectation figure], based on the responsibilities of the role and current market range for comparable positions. I am open to discussing the full compensation structure.`;
      break;
    case 'strengths':
      draft = `My strengths are hands-on work with ${skillsText}, careful testing, and clear written communication. Over ${years} I have learned to explain trade-offs plainly and to verify results before calling work done.`;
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

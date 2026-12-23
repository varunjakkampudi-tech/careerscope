/**
 * Job-specific interview practice questions (11.06), deterministic and
 * rules-based. Questions are built only from the candidate's own saved
 * posting snapshot — its title, company and the matched/missing skills the
 * match breakdown recorded for that posting. No model or network call, and
 * no employer fact is invented: the company is named only as it appears in
 * the saved posting, and every question carries the saved field it is based
 * on so the candidate can see the source. These are practice questions, not
 * the employer's actual interview questions. Nothing is stored.
 */

import { z } from 'zod';

/** The saved-posting fields question generation may read; nothing else. */
export interface SavedPostingForQuestions {
  leadId: string;
  title: string;
  company: string;
  /** False when the saved posting has no match breakdown (skills unknown). */
  skillsAvailable: boolean;
  matchedSkills: readonly string[];
  missingSkills: readonly string[];
  missingRequiredSkills: readonly string[];
  missingPreferredSkills: readonly string[];
}

const basisSchema = z
  .object({
    field: z.enum([
      'title',
      'company',
      'matchedSkills',
      'missingSkills',
      'missingRequiredSkills',
      'missingPreferredSkills',
    ]),
    value: z.string().max(160),
  })
  .strict();

export const jobInterviewQuestionsSchema = z
  .object({
    method: z.literal('rules-v1'),
    /** Always the candidate's saved posting; never a live employer source. */
    generatedFrom: z.literal('saved-posting'),
    leadId: z.string().max(64),
    title: z.string().max(160),
    company: z.string().max(160),
    sourceLabel: z.string().max(360),
    skillsAvailable: z.boolean(),
    limitations: z.array(z.string().max(300)).max(5),
    questions: z
      .array(
        z
          .object({
            id: z.string().max(60),
            kind: z.enum(['role', 'company', 'matched-skill', 'missing-skill', 'experience']),
            question: z.string().max(500),
            basis: z.array(basisSchema).max(3),
          })
          .strict(),
      )
      .max(12),
  })
  .strict();

export type JobInterviewQuestions = z.infer<typeof jobInterviewQuestionsSchema>;

/**
 * Trimmed, single-line and bounded without splitting a character. Slicing by UTF-16 units
 * could split a surrogate pair at the bound and emit a lone surrogate into
 * the question text; embedded newlines/control characters from a saved
 * posting snapshot are collapsed to spaces so a question stays one line.
 */
const clean = (value: string, max: number): string => {
  let result = '';
  for (const char of value.replace(/[\p{Cc}\s]+/gu, ' ').trim()) {
    if (result.length + char.length > max) break;
    result += char;
  }
  return result;
};

/** Trimmed, de-duplicated (case-insensitive) skill names in saved order. */
function skills(values: readonly string[], limit: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const skill = clean(value, 80);
    const key = skill.toLowerCase();
    if (!skill || seen.has(key)) continue;
    seen.add(key);
    result.push(skill);
    if (result.length >= limit) break;
  }
  return result;
}

/**
 * Builds the practice set for one saved posting. Matched skills ask for the
 * candidate's own evidence; missing skills ask how they would close or
 * honestly explain the gap — required gaps first, mirroring the match
 * evidence order. Without a match breakdown only title/company questions
 * are generated and the missing skill basis is stated, never guessed.
 */
export function jobInterviewQuestions(posting: SavedPostingForQuestions): JobInterviewQuestions {
  const title = clean(posting.title, 160) || 'the saved role';
  const company = clean(posting.company, 160) || 'the saved company';
  const matched = skills(posting.matchedSkills, 4);
  const missingRequired = skills(posting.missingRequiredSkills, 3);
  const missingPreferred = skills(
    posting.missingPreferredSkills.filter(
      (skill) =>
        !missingRequired.some((required) => required.toLowerCase() === skill.trim().toLowerCase()),
    ),
    2,
  );
  // Older breakdowns have no required/preferred split; fall back to the flat
  // missing list only when the split recorded nothing.
  const missingFlat =
    missingRequired.length === 0 && missingPreferred.length === 0
      ? skills(posting.missingSkills, 3)
      : [];

  const questions: JobInterviewQuestions['questions'] = [
    {
      id: 'role-fit',
      kind: 'role',
      question: `Why are you applying for the ${title} role, and which parts of your own experience best match what this saved posting asks for?`,
      basis: [{ field: 'title', value: title }],
    },
    {
      id: 'company',
      kind: 'company',
      question: `What do you know about ${company} from the saved posting itself, and what would you verify about the company and team before the interview?`,
      basis: [{ field: 'company', value: company }],
    },
    ...matched.map((skill, index) => ({
      id: `matched-skill-${index + 1}`,
      kind: 'matched-skill' as const,
      question: `This posting lists ${skill} and your profile matched it. Describe a real example where you used ${skill}: what was your responsibility, how did you test or verify your work, and what was the outcome?`,
      basis: [{ field: 'matchedSkills' as const, value: skill }],
    })),
    ...missingRequired.map((skill, index) => ({
      id: `missing-required-skill-${index + 1}`,
      kind: 'missing-skill' as const,
      question: `This posting requires ${skill}, which your saved profile did not show. How would you explain your current level honestly, and what is your concrete plan to close this gap?`,
      basis: [{ field: 'missingRequiredSkills' as const, value: skill }],
    })),
    ...missingPreferred.map((skill, index) => ({
      id: `missing-preferred-skill-${index + 1}`,
      kind: 'missing-skill' as const,
      question: `This posting prefers ${skill}, which your saved profile did not show. What related experience could you point to, and how would you get productive with ${skill} if hired?`,
      basis: [{ field: 'missingPreferredSkills' as const, value: skill }],
    })),
    ...missingFlat.map((skill, index) => ({
      id: `missing-skill-${index + 1}`,
      kind: 'missing-skill' as const,
      question: `This posting lists ${skill}, which your saved profile did not show. How would you explain your current level honestly, and what is your concrete plan to close this gap?`,
      basis: [{ field: 'missingSkills' as const, value: skill }],
    })),
    {
      id: 'experience-tradeoff',
      kind: 'experience',
      question: `Tell me about a difficult decision in work similar to this ${title} role. What alternatives did you consider, what did you choose, and what would you change now?`,
      basis: [{ field: 'title', value: title }],
    },
    {
      id: 'questions-for-employer',
      kind: 'role',
      question: `What questions will you ask the interviewer about the ${title} role's responsibilities, team and success measures, based only on what the saved posting states?`,
      basis: [
        { field: 'title', value: title },
        { field: 'company', value: company },
      ],
    },
  ];

  return jobInterviewQuestionsSchema.parse({
    method: 'rules-v1',
    generatedFrom: 'saved-posting',
    leadId: clean(posting.leadId, 64),
    title,
    company,
    sourceLabel: `Generated from your saved posting: ${title} at ${company}`,
    skillsAvailable: posting.skillsAvailable,
    limitations: [
      'Practice questions generated by rules from your saved posting only — not the employer’s actual interview questions and not an AI assessment.',
      'Only the saved title, company and recorded matched/missing skills are used; no employer facts beyond your saved posting are claimed.',
      ...(posting.skillsAvailable
        ? []
        : [
            'This saved posting has no match breakdown, so no skill questions could be generated for it.',
          ]),
      'The saved posting may be out of date; verify the role details before your interview and answer from your own real experience.',
    ],
    questions,
  });
}

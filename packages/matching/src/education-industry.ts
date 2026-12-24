/**
 * Education-requirement and industry extraction for dimensions 7.04/7.06.
 * Pure text rules with explicit exclusions: benefits copy (tuition help,
 * health insurance, retail discounts) is never read as a requirement or as
 * the employer's industry. Unknown stays unknown and scores neutral.
 */
import { educationLevelInText, type EducationLevel, type Industry } from '@careerscope/shared';

export type EducationRequirementKind = 'required' | 'preferred' | 'equivalent' | 'not-required';

export interface EducationRequirement {
  kind: EducationRequirementKind;
  /** Level named by the posting; null for a bare equivalent-experience clause. */
  level: EducationLevel | null;
}

const BENEFITS_CUE =
  /\b(tuition|reimbursement|education assistance|learning (?:budget|allowance|stipend)|student loan|scholarship|professional development (?:budget|allowance)|benefits?|perks?)\b/i;

const DEGREE_ABBREVIATION =
  /\b(?:ph\.d|m\.tech|b\.tech|m\.sc|b\.sc|m\.com|b\.com|m\.phil|m\.e|b\.e|m\.a|b\.a)\.?/gi;

function sentences(text: string): string[] {
  // Protect degree abbreviations ("A B.E. is required.") so their dots are
  // not read as sentence ends, separating the level from its requirement cue.
  // Private-use sentinel; strip any pre-existing one so restore is exact.
  const protectedText = text
    .replace(/\uE000/g, '')
    .replace(DEGREE_ABBREVIATION, (match) => match.replace(/\./g, '\uE000'));
  // Semicolons separate clauses too: "Benefits include health cover; a
  // bachelor's degree is required" must not let the benefits clause
  // swallow the requirement clause in the same sentence.
  return protectedText
    .split(/(?<=[.!?])\s+|\n+|;\s*/)
    .map((part) => part.replace(/\uE000/g, '.').trim())
    .filter(Boolean);
}

/**
 * Extract the posting's education requirement, if it states one. Priority:
 * required > equivalent > preferred > not-required, highest level within a
 * kind. A bare degree mention with no requirement cue is not a requirement.
 */
export function extractEducationRequirement(text: string): EducationRequirement | null {
  const found: EducationRequirement[] = [];
  // "Bachelor's required, master's preferred" states two requirements at
  // two strengths in one sentence; read as a whole, the preferred cue
  // demoted the required bachelor's. Split such a sentence into its
  // comma clauses and judge each on its own cues.
  const clauses = sentences(text).flatMap((sentence) =>
    /\b(preferred|nice to have|a plus|ideally|desired|advantage)\b/i.test(sentence) &&
    /\b(required|must|minimum|eligib\w*)\b/i.test(sentence)
      ? sentence.split(/,\s*/).filter(Boolean)
      : [sentence],
  );
  for (const clause of clauses) {
    // A benefits cue discards only what follows it: "a bachelor's degree
    // is required, with benefits" states a requirement before the cue,
    // while "tuition reimbursement towards a master's" states none
    // before it.
    const benefitsAt = clause.search(BENEFITS_CUE);
    const sentence = benefitsAt >= 0 ? clause.slice(0, benefitsAt) : clause;
    if (!sentence.trim()) continue;
    const level = educationLevelInText(sentence);
    const mentionsEducation =
      level !== null || /\b(degree|education|qualification|graduate|diploma)\b/i.test(sentence);
    if (!mentionsEducation) continue;
    if (
      /\b(no (?:formal )?(?:degree|education|qualification)(?: is)? (?:required|needed|necessary)|degree (?:is )?not required|education (?:is )?not required|regardless of (?:your )?(?:degree|education)|degree optional)\b/i.test(
        sentence,
      )
    ) {
      found.push({ kind: 'not-required', level });
      continue;
    }
    if (
      /\bequivalent\b[^.]{0,60}\b(experience|combination)\b|\bcombination of education and experience\b/i.test(
        sentence,
      )
    ) {
      found.push({ kind: 'equivalent', level });
      continue;
    }
    if (level === null) continue;
    if (/\b(preferred|nice to have|a plus|ideally|desired|advantage)\b/i.test(sentence)) {
      found.push({ kind: 'preferred', level });
      continue;
    }
    if (
      /\b(required|must|minimum|eligib\w*|qualification|you (?:have|hold|bring)|candidates? (?:with|should|must)|degree in|graduate in)\b/i.test(
        sentence,
      )
    ) {
      found.push({ kind: 'required', level });
    }
  }
  const rank: Record<EducationLevel, number> = {
    secondary: 1,
    diploma: 2,
    bachelor: 3,
    master: 4,
    doctorate: 5,
  };
  for (const kind of ['required', 'equivalent', 'preferred', 'not-required'] as const) {
    const ofKind = found.filter((entry) => entry.kind === kind);
    if (ofKind.length === 0) continue;
    return ofKind.sort((a, b) => (b.level ? rank[b.level] : 0) - (a.level ? rank[a.level] : 0))[0]!;
  }
  return null;
}

/**
 * Strong industry phrases only: an inherent term (fintech, edtech) or an
 * industry noun with sector/company/platform context. A lone mention of
 * "bank", "health" or "retail" in duties/benefits copy classifies nothing.
 */
const INDUSTRY_PATTERNS: { industry: Industry; pattern: RegExp }[] = [
  {
    industry: 'technology',
    pattern:
      /\b(saas|software (?:industry|company|platform|products?)|information technology|it services|technology (?:industry|sector|company)|tech (?:company|platform|industry))\b/i,
  },
  {
    industry: 'finance',
    pattern:
      /\b(fintech|banking (?:industry|sector|domain)|financial services|insurance (?:industry|sector|company)|payments (?:platform|company|industry)|capital markets|wealth management (?:firm|company|platform))\b/i,
  },
  {
    industry: 'healthcare',
    pattern:
      /\b(healthtech|healthcare (?:industry|sector|company|platform|domain)|health care (?:industry|sector|company)|hospital (?:group|network|system)|pharmaceutical (?:industry|company)|medical devices? (?:industry|company)|clinical (?:platform|software|systems?))\b/i,
  },
  {
    industry: 'education',
    pattern:
      /\b(edtech|education (?:industry|sector|platform|company)|e-?learning (?:platform|company|industry)|learning management system)\b/i,
  },
  {
    industry: 'retail-ecommerce',
    pattern:
      /\b(e-?commerce|retail (?:industry|sector|company|brand|chain)|online (?:retail|marketplace|store)|d2c brand)\b/i,
  },
  {
    industry: 'manufacturing',
    pattern:
      /\b(manufacturing (?:industry|sector|company|plant)|industrial manufacturing|factory automation)\b/i,
  },
  {
    industry: 'logistics',
    pattern:
      /\b(logistics (?:industry|sector|company|platform)|supply chain (?:platform|company|industry)|freight (?:company|industry|platform)|shipping (?:industry|company))\b/i,
  },
  {
    industry: 'media-entertainment',
    pattern:
      /\b(media (?:industry|sector|company)|entertainment (?:industry|company)|streaming (?:platform|service|company)|publishing (?:company|industry)|gaming (?:industry|company|studio))\b/i,
  },
  {
    industry: 'government-public',
    pattern: /\b(govtech|government (?:sector|agency|department)|public sector)\b/i,
  },
  {
    industry: 'energy-utilities',
    pattern:
      /\b(energy (?:industry|sector|company)|renewable energy|utilities (?:sector|industry|company)|oil and gas (?:industry|sector|company))\b/i,
  },
  {
    industry: 'real-estate-construction',
    pattern:
      /\b(proptech|real estate (?:industry|sector|platform|company)|construction (?:industry|sector|company))\b/i,
  },
  {
    industry: 'hospitality-travel',
    pattern:
      /\b(hospitality (?:industry|sector|company)|travel (?:industry|platform|company|sector)|hotel (?:group|chain|industry)|traveltech)\b/i,
  },
  {
    industry: 'agriculture-food',
    pattern:
      /\b(agritech|agriculture (?:industry|sector|company)|food (?:industry|company|sector)|foodtech)\b/i,
  },
  {
    industry: 'legal-professional',
    pattern:
      /\b(legaltech|legal (?:industry|sector|services firm)|law firm|professional services firm)\b/i,
  },
  {
    industry: 'nonprofit-social',
    pattern:
      /\b(nonprofit (?:organization|organisation|sector)|non-profit (?:organization|organisation|sector)|social impact (?:organization|organisation|sector)|ngo sector)\b/i,
  },
  {
    industry: 'telecommunications',
    pattern:
      /\b(telecommunications (?:industry|sector|company|operator)|telecom (?:industry|sector|operator|company))\b/i,
  },
];

// 'insurance' is deliberately absent: "we are an insurance company
// offering health insurance benefits" is a finance employer, and the
// industry patterns already require sector/company context, so a lone
// benefits mention ("health insurance") classifies nothing on its own.
const INDUSTRY_BENEFITS_CUE =
  /\b(benefits?|perks?|discounts?|allowance|reimbursement|holidays?|leave|wellness|gym|meals?)\b/i;

/** Industries the posting strongly identifies with; empty means unknown. */
export function extractIndustries(text: string): Industry[] {
  const out: Industry[] = [];
  for (const clause of sentences(text)) {
    // As above: "an insurance company offering health insurance
    // benefits" identifies its industry before the benefits cue;
    // "benefits include a streaming platform" identifies nothing.
    const benefitsAt = clause.search(INDUSTRY_BENEFITS_CUE);
    const sentence = benefitsAt >= 0 ? clause.slice(0, benefitsAt) : clause;
    for (const { industry, pattern } of INDUSTRY_PATTERNS) {
      if (pattern.test(sentence) && !out.includes(industry)) out.push(industry);
    }
  }
  return out;
}

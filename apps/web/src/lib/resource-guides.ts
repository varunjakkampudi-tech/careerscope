/** Public resource guides (18.06): real, static, truthful articles.
 *
 * Titles and summaries live in the en/te/hi interface catalogue
 * (locale.ts); the article bodies below are English only for now, and the
 * guide page says so in the reader's interface language. No author, date,
 * statistic or testimonial is claimed for any guide — the content is
 * practical guidance that describes how CareerScope actually behaves and
 * general job-search practice a reader can verify for themselves.
 */
import type { InterfaceMessage } from './locale';

export interface ResourceGuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface ResourceGuide {
  slug: string;
  /** Editorial status (16.11): only published guides are served. */
  status: 'draft' | 'in_review' | 'published' | 'archived';
  /** Content version, bumped on every reviewed edit. */
  version: number;
  titleKey: InterfaceMessage;
  summaryKey: InterfaceMessage;
  /** English metadata title/description for search/social cards. */
  metaTitle: string;
  metaDescription: string;
  sections: ResourceGuideSection[];
}

export const resourceGuides: ResourceGuide[] = [
  {
    slug: 'how-matching-works',
    status: 'published',
    version: 1,
    metaTitle: 'How CareerScope matching works',
    titleKey: 'publicGuideMatchingTitle',
    summaryKey: 'publicGuideMatchingSummary',
    metaDescription:
      'How CareerScope matching works: inspectable signals, unknown details staying unknown, and why it never applies on your behalf.',
    sections: [
      {
        heading: 'A match is evidence, not a verdict',
        paragraphs: [
          'A CareerScope match compares what a job listing actually states with the profile you chose to save: skills, experience, preferred titles, location and similar signals. The result is shown with its reasons, so you can see which signals agree, which disagree, and which could not be checked at all.',
          'That last category matters. If a listing does not state a salary, a work location or a required skill, CareerScope treats it as unknown. It does not fill the gap with a guess and present the guess as a fact, and a high score never means a job is guaranteed to suit you — it means the stated evidence lines up with your stated preferences.',
        ],
      },
      {
        heading: 'What you control',
        paragraphs: [
          'Matching only works on information you provided. Your profile is private by default, and you decide which roles to save, which to ignore, and which to pursue. Changing your preferences changes future matches; nothing is shared with an employer because a score was high.',
        ],
        bullets: [
          'Review the reasons behind a score before trusting the number.',
          'Treat missing details in a listing as questions to verify, not as negatives or positives.',
          'Update your profile when your goals change — old preferences produce old matches.',
        ],
      },
      {
        heading: 'Why CareerScope never applies for you',
        paragraphs: [
          'Applying is a commitment made in your name, with your documents, to a specific employer. CareerScope deliberately stops before that step: it helps you find and compare roles, prepare your materials, and track each application stage, but you submit every application yourself on the employer’s own site or channel.',
          'This keeps you in control of what is sent, to whom, and when — and it means no application exists that you did not personally choose to make.',
        ],
      },
      {
        heading: 'Using matches well',
        paragraphs: [
          'Start from the evidence, not the ranking. A slightly lower score with clear, verifiable details is often a better use of your time than a perfect score built on a vague listing. Save roles worth a closer look, check the original listing for anything the summary could not confirm, and track what you applied to so follow-ups stay organised.',
        ],
      },
    ],
  },
  {
    slug: 'tailoring-a-resume-honestly',
    status: 'published',
    version: 1,
    metaTitle: 'Tailoring a resume without inventing facts',
    titleKey: 'publicGuideResumeTitle',
    summaryKey: 'publicGuideResumeSummary',
    metaDescription:
      'Tailor a resume to a specific role by reordering and emphasising real experience — without inventing skills, dates or results.',
    sections: [
      {
        heading: 'Tailoring means emphasis, not invention',
        paragraphs: [
          'A tailored resume answers one question well: why does your real experience fit this specific role? You achieve that by choosing what to lead with, what to describe in more detail, and what to leave brief — not by adding skills you do not have, stretching dates, or claiming results you cannot explain in an interview.',
          'Everything on the page should be something you can talk about honestly when asked. If a line would make you uncomfortable under a follow-up question, it does not belong on the resume.',
        ],
      },
      {
        heading: 'A practical method',
        paragraphs: [
          'Read the job description and note the skills and responsibilities it repeats. Then look at your own experience and find where you genuinely did that work. Move the most relevant skills and roles earlier, describe the matching achievements with the same plain words the employer uses where they truthfully apply, and shorten sections that do not help this application.',
        ],
        bullets: [
          'Mirror the employer’s wording only for work you actually did.',
          'Quantify results only when you know the number and how it was measured.',
          'Keep one honest master resume; derive each tailored version from it.',
          'Check names, dates and titles for consistency across every version.',
        ],
      },
      {
        heading: 'Keywords without stuffing',
        paragraphs: [
          'Many employers screen resumes for the terms in their job description, so using the standard name for a skill you have is sensible. Repeating a keyword unnaturally, hiding text, or listing tools you have only read about is not: it misleads the reader and usually collapses at the first technical conversation.',
          'A useful test is coverage with evidence. For each important keyword in the listing, either your resume shows where you used it, or it honestly does not — and that gap is information for your learning plan, not something to paper over.',
        ],
      },
      {
        heading: 'How CareerScope helps',
        paragraphs: [
          'The resume builder works from facts you enter. Its job-specific version reorders your existing skills and experience toward a job description and shows you exactly what changed; it does not write new experience for you. Review the diff, keep what is accurate, and export only when the document still reads like you.',
        ],
      },
    ],
  },
  {
    slug: 'interview-preparation',
    status: 'published',
    version: 1,
    metaTitle: 'Preparing for an interview, step by step',
    titleKey: 'publicGuideInterviewTitle',
    summaryKey: 'publicGuideInterviewSummary',
    metaDescription:
      'Prepare for an interview step by step: study the role, prepare real examples, plan questions to ask, and organise the day.',
    sections: [
      {
        heading: 'Start from the role, not from generic questions',
        paragraphs: [
          'Re-read the job description and list what the employer is really hiring for: the core skills, the kind of problems the role solves, and the experience level expected. Your preparation is strongest when every example you plan to give speaks to one of those needs.',
          'Learn what the organisation does from its own public pages — its products, customers and stated values — so your answers and questions show informed interest rather than memorised lines.',
        ],
      },
      {
        heading: 'Prepare examples you can defend',
        paragraphs: [
          'Most interview questions ask, in different forms, for evidence: a problem you faced, what you personally did, and what happened. Prepare a small set of real examples from your work or studies and practise telling each one clearly — situation, your action, and the result, including what you learned when something went wrong.',
        ],
        bullets: [
          'Choose examples that match the skills the listing emphasises.',
          'Be precise about your own contribution; do not claim a team’s work as only yours.',
          'Practise out loud, briefly. Clear and honest beats long and polished.',
          'Prepare an honest answer for gaps: what you know, what you are learning, and how.',
        ],
      },
      {
        heading: 'Questions worth asking',
        paragraphs: [
          'An interview is also your chance to judge the role. Ask what success looks like in the first months, how the team works, who you would learn from, and what the next steps and timeline are. Questions about growth, feedback and day-to-day work tell you more than questions whose answers are already on the company website.',
        ],
      },
      {
        heading: 'The day itself',
        paragraphs: [
          'Confirm the time, place or meeting link, and who you are meeting. Keep your resume, the job description and your notes within reach, join or arrive a little early, and have water nearby. If you do not know an answer, say so plainly and explain how you would find out — interviewers trust that more than a confident guess.',
          'Afterwards, note what was asked and what you would improve while it is fresh, record the stage in your application tracker, and send a short thank-you if you have a suitable contact. Then keep other applications moving; one interview is a step, not a verdict on your worth.',
        ],
      },
    ],
  },
  {
    slug: 'spotting-suspicious-job-listings',
    status: 'published',
    version: 1,
    metaTitle: 'Spotting a suspicious job listing',
    titleKey: 'publicGuideSuspiciousTitle',
    summaryKey: 'publicGuideSuspiciousSummary',
    metaDescription:
      'Warning signs of suspicious job listings and job scams, and how to verify an employer before sharing documents or money.',
    sections: [
      {
        heading: 'The clearest warning sign: being asked to pay',
        paragraphs: [
          'A genuine employer does not charge you to apply, to attend an interview, or to receive an offer letter. Requests for a registration fee, training deposit, equipment payment or refundable security amount — however small or urgent — are a hallmark of job scams. Stop, do not pay, and verify the organisation through channels you find yourself.',
        ],
      },
      {
        heading: 'Other signs to take seriously',
        paragraphs: [
          'No single sign proves a listing is fraudulent, but several together should slow you down:',
        ],
        bullets: [
          'An offer or interview invitation arrives without you ever applying, or without any real assessment.',
          'Contact happens only through personal messaging accounts, and the sender avoids the company’s official email domain or careers page.',
          'The salary is far above similar roles while the requirements are vague and the hiring process is rushed.',
          'You are pressured to decide immediately, keep the opportunity secret, or share identity documents, bank details or one-time codes early.',
          'The company name, address or website cannot be found independently, or small details keep changing between messages.',
        ],
      },
      {
        heading: 'Verify before you share',
        paragraphs: [
          'Find the organisation’s official website yourself — not through links in the suspicious message — and check whether the role is listed there. Contact the company through its published channels to confirm the opening and the recruiter’s identity. Genuine processes survive this check easily; scams usually cannot.',
          'Share documents in stages. A resume is normal early on; identity proofs, bank details and signed forms belong to a verified offer stage with a real employer, through official channels. Never share one-time codes or passwords with anyone claiming to be a recruiter.',
        ],
      },
      {
        heading: 'If something feels wrong',
        paragraphs: [
          'Trust the discomfort enough to pause. Save the messages and listing details, report the listing where you found it, and warn others through the platform’s reporting route if one exists. If you already sent money or documents, contact your bank promptly and consider reporting the fraud through your local cybercrime reporting channel.',
          'In CareerScope, trust signals and source information are shown so you can judge a listing before acting — but no signal replaces your own verification before you apply, pay, or share personal documents.',
        ],
      },
    ],
  },
];

export function resourceGuideBySlug(slug: string): ResourceGuide | undefined {
  return resourceGuides.find((guide) => guide.slug === slug && guide.status === 'published');
}

export function resourceGuideRoute(guide: ResourceGuide): string {
  return `/resources/${guide.slug}`;
}

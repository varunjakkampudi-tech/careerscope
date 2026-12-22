/**
 * Deterministic resume builder (Stage 10): structured document, template
 * catalogue, escaped HTML / plain-text rendering, ATS formatting analysis,
 * job keyword comparison, a job-specific variant, a before/after diff, a
 * cover letter and a minimal PDF export.
 *
 * Everything here is pure and rules-only — no AI call, no network, no stored
 * state. The variant and cover letter only reorder, highlight or quote facts
 * already present in the candidate's document; they never invent employers,
 * metrics, skills or outcomes. Same input always produces the same output,
 * including the PDF bytes (no timestamps or random identifiers).
 */

import { z } from 'zod';

import { RESUME_PDF_FONTS } from './resume-pdf-fonts.js';

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export const resumeTemplateIdSchema = z.enum([
  'classic',
  'modern',
  'compact',
  'minimal',
  'executive',
]);
export type ResumeTemplateId = z.infer<typeof resumeTemplateIdSchema>;

export interface ResumeTemplate {
  id: ResumeTemplateId;
  name: string;
  description: string;
  /** Accent colour used by the HTML rendering; the layout stays single-column. */
  accent: string;
}

/**
 * The builder templates. All are single-column with standard section
 * headings so applicant-tracking systems can parse them; they differ only in
 * typography, alignment and density.
 */
export const RESUME_TEMPLATES: readonly ResumeTemplate[] = [
  {
    id: 'classic',
    name: 'Classic',
    description: 'Serif, centred header, traditional section rules.',
    accent: '#0a1f44',
  },
  {
    id: 'modern',
    name: 'Modern',
    description: 'Sans-serif, left-aligned, navy accent headings.',
    accent: '#0b5ce6',
  },
  {
    id: 'compact',
    name: 'Compact',
    description: 'Dense sans-serif for longer histories on fewer pages.',
    accent: '#334155',
  },
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'Quiet sans-serif, generous spacing, no rules or colour blocks.',
    accent: '#111827',
  },
  {
    id: 'executive',
    name: 'Executive',
    description: 'Serif headings with a deep-green accent for senior roles.',
    accent: '#14532d',
  },
];

// ---------------------------------------------------------------------------
// Structured document
// ---------------------------------------------------------------------------

const shortText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();
const bulletList = z.array(shortText(400)).max(20).default([]);

export const resumeLinkSchema = z.object({ label: shortText(60), url: shortText(300) }).strict();

export const resumeExperienceSchema = z
  .object({
    role: shortText(120),
    organization: shortText(160),
    location: optionalText(120),
    /** Free-form as the candidate wrote it, e.g. "Jan 2022" or "2022-01". */
    startDate: optionalText(32),
    endDate: optionalText(32),
    current: z.boolean().default(false),
    bullets: bulletList,
  })
  .strict();

export const resumeEducationSchema = z
  .object({
    qualification: shortText(160),
    institution: shortText(200),
    location: optionalText(120),
    startDate: optionalText(32),
    endDate: optionalText(32),
    details: optionalText(400),
  })
  .strict();

export const resumeProjectSchema = z
  .object({
    name: shortText(160),
    link: optionalText(300),
    description: optionalText(600),
    bullets: bulletList,
  })
  .strict();

/**
 * The structured resume document. Unknown fields are rejected and every
 * string is bounded, so a document is always safe to render and export.
 * Only the candidate's name is required; every section may be empty and the
 * ATS analysis reports what is missing instead of blocking the render.
 */
export const resumeDocumentSchema = z
  .object({
    fullName: shortText(120),
    headline: optionalText(160),
    email: z.string().trim().email().max(254).optional(),
    phone: optionalText(40),
    location: optionalText(120),
    links: z.array(resumeLinkSchema).max(6).default([]),
    summary: z.string().trim().max(2000).default(''),
    skills: z.array(shortText(80)).max(60).default([]),
    experience: z.array(resumeExperienceSchema).max(20).default([]),
    education: z.array(resumeEducationSchema).max(10).default([]),
    projects: z.array(resumeProjectSchema).max(20).default([]),
  })
  .strict();

export type ResumeDocument = z.infer<typeof resumeDocumentSchema>;
export type ResumeExperience = z.infer<typeof resumeExperienceSchema>;

/** Parses untrusted input into a resume document, throwing `ZodError` on bad shape. */
export function parseResumeDocument(input: unknown): ResumeDocument {
  return resumeDocumentSchema.parse(input);
}

// ---------------------------------------------------------------------------
// Rendering (escaped HTML + plain text)
// ---------------------------------------------------------------------------

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Only web/mail links become anchors; anything else renders as plain text. */
function safeHref(url: string): string | null {
  const trimmed = url.trim();
  return /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : null;
}

function dateRange(entry: { startDate?: string; endDate?: string; current?: boolean }): string {
  const end = entry.current ? 'Present' : entry.endDate;
  if (entry.startDate && end) return `${entry.startDate} – ${end}`;
  return entry.startDate ?? end ?? '';
}

function contactLine(document: ResumeDocument): string[] {
  return [
    document.email,
    document.phone,
    document.location,
    ...document.links.map((link) => link.url),
  ].filter((value): value is string => Boolean(value));
}

interface Section {
  heading: string;
  /** Plain-text lines for the section body (bullets already prefixed). */
  lines: string[];
}

/** Section bodies shared by the text, HTML and PDF renderers so they cannot drift. */
function sections(document: ResumeDocument): Section[] {
  const result: Section[] = [];
  if (document.summary) result.push({ heading: 'Summary', lines: [document.summary] });
  if (document.skills.length)
    result.push({ heading: 'Skills', lines: [document.skills.join(', ')] });
  if (document.experience.length) {
    const lines: string[] = [];
    for (const job of document.experience) {
      const meta = [job.location, dateRange(job)].filter(Boolean).join(' | ');
      lines.push(`${job.role}, ${job.organization}${meta ? ` (${meta})` : ''}`);
      for (const bullet of job.bullets) lines.push(`- ${bullet}`);
    }
    result.push({ heading: 'Experience', lines });
  }
  if (document.projects.length) {
    const lines: string[] = [];
    for (const project of document.projects) {
      lines.push(project.link ? `${project.name} (${project.link})` : project.name);
      if (project.description) lines.push(project.description);
      for (const bullet of project.bullets) lines.push(`- ${bullet}`);
    }
    result.push({ heading: 'Projects', lines });
  }
  if (document.education.length) {
    const lines: string[] = [];
    for (const entry of document.education) {
      const meta = [entry.location, dateRange(entry)].filter(Boolean).join(' | ');
      lines.push(`${entry.qualification}, ${entry.institution}${meta ? ` (${meta})` : ''}`);
      if (entry.details) lines.push(entry.details);
    }
    result.push({ heading: 'Education', lines });
  }
  return result;
}

/** Plain-text rendering: the most ATS-safe form, and the PDF's text source. */
export function renderResumeText(document: ResumeDocument): string {
  const lines: string[] = [document.fullName];
  if (document.headline) lines.push(document.headline);
  const contact = contactLine(document);
  if (contact.length) lines.push(contact.join(' | '));
  for (const section of sections(document)) {
    lines.push('', section.heading.toUpperCase(), ...section.lines);
  }
  return lines.join('\n') + '\n';
}

const TEMPLATE_CSS: Record<ResumeTemplateId, string> = {
  classic:
    "body{font-family:Georgia,'Times New Roman',serif;color:#111;max-width:760px;margin:32px auto;padding:0 24px;line-height:1.5}" +
    'header{text-align:center}h1{margin:0;font-size:28px}.headline{font-style:italic;margin:4px 0}' +
    '.contact{font-size:13px;color:#333}h2{font-size:15px;letter-spacing:.08em;text-transform:uppercase;' +
    'border-bottom:1px solid #0a1f44;padding-bottom:2px;margin:22px 0 8px}ul{margin:4px 0 10px;padding-left:20px}' +
    'p{margin:4px 0}.entry{font-weight:bold;margin-top:10px}a{color:#0a1f44}',
  modern:
    "body{font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#0a1f44;max-width:760px;margin:32px auto;padding:0 24px;line-height:1.55}" +
    'h1{margin:0;font-size:30px}.headline{color:#0b5ce6;font-weight:600;margin:4px 0}' +
    '.contact{font-size:13px;color:#4d607c}h2{font-size:14px;letter-spacing:.1em;text-transform:uppercase;' +
    'color:#0b5ce6;border-bottom:2px solid #e3eaf4;padding-bottom:4px;margin:24px 0 8px}' +
    'ul{margin:4px 0 10px;padding-left:20px}p{margin:4px 0}.entry{font-weight:700;margin-top:10px}a{color:#0b5ce6}',
  compact:
    'body{font-family:Helvetica,Arial,sans-serif;color:#1e293b;max-width:760px;margin:20px auto;padding:0 20px;line-height:1.35;font-size:13px}' +
    'h1{margin:0;font-size:22px}.headline{color:#334155;font-weight:600;margin:2px 0}' +
    '.contact{font-size:12px;color:#475569}h2{font-size:12px;letter-spacing:.1em;text-transform:uppercase;' +
    'border-bottom:1px solid #cbd5e1;padding-bottom:2px;margin:14px 0 6px}ul{margin:2px 0 6px;padding-left:18px}' +
    'p{margin:2px 0}.entry{font-weight:700;margin-top:8px}a{color:#334155}',
  minimal:
    "body{font-family:Inter,'Segoe UI',Helvetica,Arial,sans-serif;color:#111827;max-width:720px;margin:48px auto;padding:0 24px;line-height:1.65}" +
    'h1{margin:0;font-size:26px;font-weight:650}.headline{color:#4b5563;margin:4px 0}' +
    '.contact{font-size:13px;color:#6b7280}h2{font-size:13px;letter-spacing:.12em;text-transform:uppercase;' +
    'color:#111827;margin:28px 0 8px}ul{margin:4px 0 10px;padding-left:20px}' +
    'p{margin:4px 0}.entry{font-weight:650;margin-top:12px}a{color:#111827}',
  executive:
    "body{font-family:Georgia,'Times New Roman',serif;color:#1c2420;max-width:760px;margin:36px auto;padding:0 24px;line-height:1.55}" +
    'header{border-bottom:3px solid #14532d;padding-bottom:12px}h1{margin:0;font-size:30px}' +
    '.headline{color:#14532d;font-weight:600;margin:4px 0}.contact{font-size:13px;color:#44554c}' +
    'h2{font-size:15px;letter-spacing:.08em;text-transform:uppercase;color:#14532d;margin:24px 0 8px}' +
    'ul{margin:4px 0 10px;padding-left:20px}p{margin:4px 0}.entry{font-weight:bold;margin-top:10px}a{color:#14532d}',
};

/**
 * Standalone HTML rendering. Every candidate-supplied value is escaped, the
 * stylesheet is a fixed per-template constant (no user input reaches CSS),
 * and only http(s)/mailto links become anchors.
 */
export function renderResumeHtml(
  document: ResumeDocument,
  templateId: ResumeTemplateId = 'classic',
): string {
  const contact = contactLine(document)
    .map((value) => {
      const href = safeHref(
        value.includes('@') && !value.includes('://') ? `mailto:${value}` : value,
      );
      return href ? `<a href="${escapeHtml(href)}">${escapeHtml(value)}</a>` : escapeHtml(value);
    })
    .join(' | ');
  const body = sections(document)
    .map((section) => {
      const items: string[] = [];
      let bullets: string[] = [];
      const flush = () => {
        if (bullets.length) items.push(`<ul>${bullets.join('')}</ul>`);
        bullets = [];
      };
      for (const line of section.lines) {
        if (line.startsWith('- ')) {
          bullets.push(`<li>${escapeHtml(line.slice(2))}</li>`);
        } else {
          flush();
          const isEntry =
            (section.heading === 'Experience' || section.heading === 'Education') &&
            line.includes(', ');
          items.push(
            isEntry ? `<p class="entry">${escapeHtml(line)}</p>` : `<p>${escapeHtml(line)}</p>`,
          );
        }
      }
      flush();
      return `<section><h2>${escapeHtml(section.heading)}</h2>${items.join('')}</section>`;
    })
    .join('');
  return (
    '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
    `<title>${escapeHtml(document.fullName)} — Resume</title>` +
    `<style>${TEMPLATE_CSS[templateId]}</style></head><body>` +
    `<header><h1>${escapeHtml(document.fullName)}</h1>` +
    (document.headline ? `<p class="headline">${escapeHtml(document.headline)}</p>` : '') +
    (contact ? `<p class="contact">${contact}</p>` : '') +
    `</header>${body}</body></html>\n`
  );
}

// ---------------------------------------------------------------------------
// ATS formatting analysis
// ---------------------------------------------------------------------------

export type AtsCheckStatus = 'pass' | 'warn' | 'fail';

export interface AtsCheck {
  id: string;
  label: string;
  status: AtsCheckStatus;
  detail: string;
}

export interface AtsAnalysis {
  /** 0–100; a warning earns half the check's weight. */
  score: number;
  checks: AtsCheck[];
  wordCount: number;
  bulletCount: number;
  sectionsPresent: string[];
  sectionsMissing: string[];
}

function allBullets(document: ResumeDocument): string[] {
  return [
    ...document.experience.flatMap((job) => job.bullets),
    ...document.projects.flatMap((project) => project.bullets),
  ];
}

/**
 * Deterministic formatting checks an ATS or recruiter scan cares about:
 * contact details, standard sections, length and bullet quality. It judges
 * form only — never whether the underlying claims are true.
 */
export function analyzeResumeAts(document: ResumeDocument): AtsAnalysis {
  const text = renderResumeText(document);
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const bullets = allBullets(document);
  const present: string[] = [];
  const missing: string[] = [];
  const sectionState: [string, boolean][] = [
    ['Summary', Boolean(document.summary)],
    ['Skills', document.skills.length > 0],
    ['Experience', document.experience.length > 0],
    ['Projects', document.projects.length > 0],
    ['Education', document.education.length > 0],
  ];
  for (const [name, has] of sectionState) (has ? present : missing).push(name);

  const longBullets = bullets.filter((bullet) => bullet.length > 240).length;
  const quantified = bullets.filter((bullet) => /\d/.test(bullet)).length;
  const datedJobs = document.experience.filter((job) => job.startDate).length;

  const checks: AtsCheck[] = [
    {
      id: 'contact-email',
      label: 'Email address present',
      status: document.email ? 'pass' : 'fail',
      detail: document.email
        ? 'An email address is listed.'
        : 'Add an email address so recruiters and ATS parsers can contact you.',
    },
    {
      id: 'contact-phone',
      label: 'Phone number present',
      status: document.phone ? 'pass' : 'warn',
      detail: document.phone
        ? 'A phone number is listed.'
        : 'No phone number is listed; some employers require one.',
    },
    {
      id: 'summary',
      label: 'Summary section',
      status: document.summary ? (document.summary.length >= 80 ? 'pass' : 'warn') : 'fail',
      detail: document.summary
        ? document.summary.length >= 80
          ? 'A summary introduces the resume.'
          : 'The summary is very short; two or three sentences work better.'
        : 'Add a short summary naming your role and strongest evidence.',
    },
    {
      id: 'skills',
      label: 'Skills section',
      status: document.skills.length >= 5 ? 'pass' : document.skills.length ? 'warn' : 'fail',
      detail: `${document.skills.length} skill(s) listed; five or more specific skills parse best.`,
    },
    {
      id: 'experience',
      label: 'Experience section',
      status: document.experience.length ? 'pass' : 'fail',
      detail: document.experience.length
        ? `${document.experience.length} role(s) listed.`
        : 'No experience entries; add roles, internships or freelance work you have done.',
    },
    {
      id: 'education',
      label: 'Education section',
      status: document.education.length ? 'pass' : 'warn',
      detail: document.education.length
        ? `${document.education.length} education entry(ies) listed.`
        : 'No education entries; most ATS templates expect the section.',
    },
    {
      id: 'projects',
      label: 'Projects section',
      status: document.projects.length ? 'pass' : 'warn',
      detail: document.projects.length
        ? `${document.projects.length} project(s) listed.`
        : 'No projects listed; projects are useful evidence, especially early-career.',
    },
    {
      id: 'length',
      label: 'Overall length',
      status:
        wordCount >= 250 && wordCount <= 1000
          ? 'pass'
          : wordCount >= 150 && wordCount <= 1400
            ? 'warn'
            : 'fail',
      detail: `${wordCount} words; roughly 250–1000 words (one to two pages) is the usual target.`,
    },
    {
      id: 'bullets',
      label: 'Achievement bullets',
      status: bullets.length >= 3 ? 'pass' : bullets.length ? 'warn' : 'fail',
      detail: `${bullets.length} bullet(s) across experience and projects; three or more read as evidence.`,
    },
    {
      id: 'bullet-length',
      label: 'Bullet length',
      status: bullets.length === 0 ? 'warn' : longBullets === 0 ? 'pass' : 'warn',
      detail:
        bullets.length === 0
          ? 'No bullets to assess yet.'
          : longBullets === 0
            ? 'No bullet is longer than 240 characters.'
            : `${longBullets} bullet(s) exceed 240 characters; split or shorten them.`,
    },
    {
      id: 'quantified',
      label: 'Quantified results',
      status: quantified > 0 ? 'pass' : 'warn',
      detail:
        quantified > 0
          ? `${quantified} bullet(s) include a number.`
          : 'No bullet includes a number; add real figures only where you have them.',
    },
    {
      id: 'dates',
      label: 'Experience dates',
      status:
        document.experience.length === 0
          ? 'warn'
          : datedJobs === document.experience.length
            ? 'pass'
            : 'warn',
      detail:
        document.experience.length === 0
          ? 'No experience entries to date yet.'
          : `${datedJobs} of ${document.experience.length} role(s) have a start date.`,
    },
    {
      id: 'headline',
      label: 'Headline present',
      status: document.headline ? 'pass' : 'warn',
      detail: document.headline
        ? 'A headline names the role you want.'
        : 'Add a headline naming the role you are applying for.',
    },
    {
      id: 'location',
      label: 'Location present',
      status: document.location ? 'pass' : 'warn',
      detail: document.location
        ? 'A location is listed.'
        : 'Add your city and country; many ATS filters use location.',
    },
    {
      id: 'profile-links',
      label: 'Profile links are https',
      status:
        document.links.length === 0
          ? 'warn'
          : document.links.every((link) => /^https:\/\//i.test(link.url.trim()))
            ? 'pass'
            : 'warn',
      detail:
        document.links.length === 0
          ? 'No profile or portfolio link is listed.'
          : document.links.every((link) => /^https:\/\//i.test(link.url.trim()))
            ? 'Every listed link is an https link.'
            : 'Use full https links so parsers and recruiters can open them.',
    },
    {
      id: 'duplicate-skills',
      label: 'No duplicate skills',
      status:
        new Set(document.skills.map((skill) => skill.trim().toLowerCase())).size ===
        document.skills.length
          ? 'pass'
          : 'warn',
      detail:
        new Set(document.skills.map((skill) => skill.trim().toLowerCase())).size ===
        document.skills.length
          ? 'Each skill is listed once.'
          : 'The same skill is listed more than once; keep one entry each.',
    },
    {
      id: 'date-format',
      label: 'Consistent date format',
      status: (() => {
        const dates = document.experience
          .flatMap((job) => [job.startDate, job.endDate])
          .filter((value): value is string => Boolean(value));
        if (dates.length === 0) return 'warn';
        const kinds = new Set(
          dates.map((value) =>
            /^\d{4}-\d{2}$/.test(value)
              ? 'iso'
              : /^\d{4}$/.test(value)
                ? 'year'
                : /^[A-Za-z]{3,9} \d{4}$/.test(value)
                  ? 'month-year'
                  : 'other',
          ),
        );
        return kinds.size === 1 && !kinds.has('other') ? 'pass' : 'warn';
      })(),
      detail:
        'Use one date style everywhere (for example Jan 2022 or 2022-01) so parsers read the timeline correctly.',
    },
    {
      id: 'action-verbs',
      label: 'Bullets start with action verbs',
      status: (() => {
        if (bullets.length === 0) return 'warn';
        const verbs =
          /^(built|led|designed|developed|delivered|improved|reduced|increased|automated|launched|migrated|implemented|created|managed|owned|shipped|cut|maintained|wrote|tested|deployed|mentored|analysed|analyzed|resolved|introduced|scaled|optimised|optimized)\b/i;
        const strong = bullets.filter((bullet) => verbs.test(bullet.trim())).length;
        return strong * 2 >= bullets.length ? 'pass' : 'warn';
      })(),
      detail:
        'Start most bullets with a strong verb (Built, Led, Reduced) instead of duties or responsibilities.',
    },
    {
      id: 'first-person',
      label: 'No first-person pronouns',
      status: /\b(I|me|my|we|our)\b/.test(`${document.summary} ${bullets.join(' ')}`)
        ? 'warn'
        : 'pass',
      detail: /\b(I|me|my|we|our)\b/.test(`${document.summary} ${bullets.join(' ')}`)
        ? 'Remove I/my/we wording; resumes read in implied first person.'
        : 'No first-person pronouns in the summary or bullets.',
    },
  ];

  const earned = checks.reduce(
    (sum, check) => sum + (check.status === 'pass' ? 1 : check.status === 'warn' ? 0.5 : 0),
    0,
  );
  return {
    score: Math.round((earned / checks.length) * 100),
    checks,
    wordCount,
    bulletCount: bullets.length,
    sectionsPresent: present,
    sectionsMissing: missing,
  };
}

// ---------------------------------------------------------------------------
// Job keyword comparison
// ---------------------------------------------------------------------------

/** Common job-ad words that carry no matching signal. */
const STOPWORDS = new Set(
  (
    'the and for with you your our are will have has from this that who can all any per etc ' +
    'job role work working team teams experience years year required requirements skills skill ' +
    'ability able strong good great excellent including include includes join help build building ' +
    'using use used day days looking seek seeking candidate candidates opportunity company business ' +
    'responsibilities qualifications preferred plus must should would about into across within ' +
    'their they them then than more most other others such well also both each own out over under ' +
    'new now one two first ensure support develop development design implement maintain deliver ' +
    'knowledge understanding familiar proficiency proficient hands-on environment related field degree'
  ).split(' '),
);

const MAX_KEYWORDS = 60;

/** Lowercase word tokens, keeping forms like `node.js`, `c++` and `c#`. */
function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z0-9+#]*(?:\.[a-z0-9]+)?/g) ?? []).map((token) =>
    token.replace(/\.+$/, ''),
  );
}

/**
 * Keywords of a job description: distinct non-stopword tokens of length 3+
 * (plus short technical tokens containing `+`, `#` or `.`), ranked by
 * frequency then alphabetically, capped so the comparison stays readable.
 */
function rankedJobKeywords(jobText: string): string[] {
  const frequency = new Map<string, number>();
  for (const token of tokens(jobText)) {
    if (STOPWORDS.has(token)) continue;
    if (token.length < 3 && !/[+#.]/.test(token)) continue;
    frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }
  return [...frequency.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([token]) => token);
}

export function extractJobKeywords(jobText: string): string[] {
  return rankedJobKeywords(jobText).slice(0, MAX_KEYWORDS);
}

export interface KeywordComparison {
  matched: string[];
  missing: string[];
  /** Keywords actually compared (the ranked top set, bounded for readability). */
  totalKeywords: number;
  /** Distinct keywords found in the job text before that bound. */
  distinctKeywords: number;
  /** Distinct keywords left out of the comparison by the bound; 0 when complete. */
  omittedKeywords: number;
  truncated: boolean;
  /** Percentage of the compared keywords already present in the resume, 0–100. */
  coveragePercent: number;
}

/**
 * Which job keywords the resume already contains. `missing` is information
 * for the candidate to act on honestly — nothing here adds them to the
 * document.
 */
export function compareResumeKeywords(
  document: ResumeDocument,
  jobText: string,
): KeywordComparison {
  const resumeTokens = new Set(tokens(renderResumeText(document)));
  const ranked = rankedJobKeywords(jobText);
  const keywords = ranked.slice(0, MAX_KEYWORDS);
  const matched = keywords.filter((keyword) => resumeTokens.has(keyword));
  const missing = keywords.filter((keyword) => !resumeTokens.has(keyword));
  return {
    matched,
    missing,
    totalKeywords: keywords.length,
    // Coverage is over the compared top set only; a long posting's remaining
    // keywords are disclosed as omitted, never silently dropped from the
    // denominator as if the comparison covered the whole text.
    distinctKeywords: ranked.length,
    omittedKeywords: ranked.length - keywords.length,
    truncated: ranked.length > keywords.length,
    coveragePercent: keywords.length ? Math.round((matched.length / keywords.length) * 100) : 0,
  };
}

// ---------------------------------------------------------------------------
// Job-specific variant + before/after diff
// ---------------------------------------------------------------------------

export interface ResumeDiffEntry {
  field: string;
  kind: 'reordered' | 'changed' | 'added' | 'removed';
  detail: string;
}

function sameMultiset(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const counts = new Map<string, number>();
  for (const value of a) counts.set(value, (counts.get(value) ?? 0) + 1);
  for (const value of b) {
    const left = (counts.get(value) ?? 0) - 1;
    if (left < 0) return false;
    counts.set(value, left);
  }
  return true;
}

/**
 * Before/after diff between two documents: section-level changes plus
 * reorderings of skills, bullets and projects. A variant built by
 * `buildJobResumeVariant` only ever produces `reordered` entries.
 */
export function diffResumeDocuments(
  before: ResumeDocument,
  after: ResumeDocument,
): ResumeDiffEntry[] {
  const diff: ResumeDiffEntry[] = [];
  // Identity/contact fields first, so the comparison is complete: a variant
  // never changes these, and the empty diff entries prove that.
  const scalarFields = [
    ['fullName', 'Name'],
    ['headline', 'Headline'],
    ['email', 'Email'],
    ['phone', 'Phone'],
    ['location', 'Location'],
  ] as const;
  for (const [field, label] of scalarFields) {
    if ((before[field] ?? '') !== (after[field] ?? ''))
      diff.push({ field, kind: 'changed', detail: `${label} changed.` });
  }
  const linkText = (links: ResumeDocument['links']) =>
    links.map((link) => `${link.label}|${link.url}`);
  if (linkText(before.links).join('\n') !== linkText(after.links).join('\n'))
    diff.push({
      field: 'links',
      kind: sameMultiset(linkText(before.links), linkText(after.links)) ? 'reordered' : 'changed',
      detail: sameMultiset(linkText(before.links), linkText(after.links))
        ? 'Links reordered; none added or removed.'
        : 'Links changed.',
    });
  const educationText = (entries: ResumeDocument['education']) =>
    entries.map((entry) => `${entry.qualification}|${entry.institution}`);
  if (educationText(before.education).join('\n') !== educationText(after.education).join('\n'))
    diff.push({
      field: 'education',
      kind: sameMultiset(educationText(before.education), educationText(after.education))
        ? 'reordered'
        : 'changed',
      detail: sameMultiset(educationText(before.education), educationText(after.education))
        ? 'Education reordered; none added or removed.'
        : 'Education changed.',
    });
  if (before.summary !== after.summary)
    diff.push({ field: 'summary', kind: 'changed', detail: 'Summary text changed.' });
  if (before.skills.join('\n') !== after.skills.join('\n'))
    diff.push({
      field: 'skills',
      kind: sameMultiset(before.skills, after.skills) ? 'reordered' : 'changed',
      detail: sameMultiset(before.skills, after.skills)
        ? 'Skills reordered; none added or removed.'
        : 'Skills changed.',
    });
  const beforeProjects = before.projects.map((project) => project.name);
  const afterProjects = after.projects.map((project) => project.name);
  if (beforeProjects.join('\n') !== afterProjects.join('\n'))
    diff.push({
      field: 'projects',
      kind: sameMultiset(beforeProjects, afterProjects) ? 'reordered' : 'changed',
      detail: sameMultiset(beforeProjects, afterProjects)
        ? 'Projects reordered; none added or removed.'
        : 'Projects changed.',
    });
  before.experience.forEach((job, index) => {
    const next = after.experience[index];
    if (!next) {
      diff.push({
        field: `experience[${index}]`,
        kind: 'removed',
        detail: `Role removed: ${job.role}, ${job.organization}.`,
      });
      return;
    }
    if (
      job.role !== next.role ||
      job.organization !== next.organization ||
      (job.location ?? '') !== (next.location ?? '') ||
      (job.startDate ?? '') !== (next.startDate ?? '') ||
      (job.endDate ?? '') !== (next.endDate ?? '') ||
      job.current !== next.current
    )
      diff.push({
        field: `experience[${index}]`,
        kind: 'changed',
        detail: `Role details changed: ${next.role}, ${next.organization}.`,
      });
    if (job.bullets.join('\n') !== next.bullets.join('\n'))
      diff.push({
        field: `experience[${index}].bullets`,
        kind: sameMultiset(job.bullets, next.bullets) ? 'reordered' : 'changed',
        detail: sameMultiset(job.bullets, next.bullets)
          ? `Bullets reordered for ${job.role}, ${job.organization}; none added or removed.`
          : `Bullets changed for ${job.role}, ${job.organization}.`,
      });
  });
  for (let index = before.experience.length; index < after.experience.length; index += 1) {
    const job = after.experience[index]!;
    diff.push({
      field: `experience[${index}]`,
      kind: 'added',
      detail: `Role added: ${job.role}, ${job.organization}.`,
    });
  }
  return diff;
}

export interface JobResumeVariant {
  document: ResumeDocument;
  /** Existing skills that match the job, in their new leading order. */
  highlightedSkills: string[];
  keywords: KeywordComparison;
  diff: ResumeDiffEntry[];
}

/** Stable sort by descending job-keyword hits; ties keep the original order. */
function byRelevance<T>(
  items: readonly T[],
  text: (item: T) => string,
  keywords: Set<string>,
): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      hits: tokens(text(item)).filter((token) => keywords.has(token)).length,
    }))
    .sort((a, b) => b.hits - a.hits || a.index - b.index)
    .map(({ item }) => item);
}

/**
 * Job-specific variant: matching existing skills move first (and are reported
 * as highlighted), bullets and projects are reordered by keyword relevance.
 * Nothing is added, removed or reworded — the diff proves it.
 */
export function buildJobResumeVariant(document: ResumeDocument, jobText: string): JobResumeVariant {
  const keywords = compareResumeKeywords(document, jobText);
  const keywordSet = new Set(extractJobKeywords(jobText));
  const skills = byRelevance(document.skills, (skill) => skill, keywordSet);
  const highlightedSkills = skills.filter((skill) =>
    tokens(skill).some((token) => keywordSet.has(token)),
  );
  const variant: ResumeDocument = {
    ...document,
    skills,
    experience: document.experience.map((job) => ({
      ...job,
      bullets: byRelevance(job.bullets, (bullet) => bullet, keywordSet),
    })),
    projects: byRelevance(
      document.projects.map((project) => ({
        ...project,
        bullets: byRelevance(project.bullets, (bullet) => bullet, keywordSet),
      })),
      (project) => [project.name, project.description ?? '', ...project.bullets].join(' '),
      keywordSet,
    ),
  };
  return {
    document: variant,
    highlightedSkills,
    keywords,
    diff: diffResumeDocuments(document, variant),
  };
}

// ---------------------------------------------------------------------------
// Cover letter (candidate facts only)
// ---------------------------------------------------------------------------

export const coverLetterRequestSchema = z
  .object({
    role: shortText(160),
    organization: optionalText(160),
    jobText: z.string().trim().max(20000).optional(),
  })
  .strict();
export type CoverLetterRequest = z.infer<typeof coverLetterRequestSchema>;

export interface CoverLetter {
  text: string;
  /** The document facts the letter quoted, so the candidate can verify them. */
  usedFacts: string[];
}

/**
 * Deterministic cover letter assembled only from the document: headline,
 * job-matching existing skills, the most recent role, a project and the
 * first education entry. A fact that is absent omits its sentence — the
 * letter never claims experience, years or results the document lacks.
 */
export function buildCoverLetter(
  document: ResumeDocument,
  request: CoverLetterRequest,
): CoverLetter {
  const usedFacts: string[] = [];
  const paragraphs: string[] = [];
  const target = request.organization
    ? `the ${request.role} role at ${request.organization}`
    : `the ${request.role} role`;
  paragraphs.push(`Dear Hiring Team,`);
  const intro = document.headline
    ? `I am applying for ${target}. I currently work as ${document.headline}.`
    : `I am applying for ${target}.`;
  if (document.headline) usedFacts.push(`Headline: ${document.headline}`);
  paragraphs.push(intro);

  const keywordSet = new Set(request.jobText ? extractJobKeywords(request.jobText) : []);
  const matchingSkills = document.skills.filter((skill) =>
    tokens(skill).some((token) => keywordSet.has(token)),
  );
  const namedSkills = (matchingSkills.length ? matchingSkills : document.skills).slice(0, 5);
  if (namedSkills.length) {
    paragraphs.push(
      `My relevant skills include ${namedSkills.join(', ')}, as listed in my resume.`,
    );
    usedFacts.push(`Skills: ${namedSkills.join(', ')}`);
  }

  const latest = document.experience[0];
  if (latest) {
    const bullet = latest.bullets[0];
    paragraphs.push(
      `Most recently, I have worked as ${latest.role} at ${latest.organization}` +
        (bullet ? `, where I ${lowercaseFirst(stripTrailingStop(bullet))}.` : '.'),
    );
    usedFacts.push(`Experience: ${latest.role}, ${latest.organization}`);
    if (bullet) usedFacts.push(`Bullet: ${bullet}`);
  }

  const project = document.projects[0];
  if (project) {
    paragraphs.push(
      `I have also built ${project.name}` +
        (project.description ? `: ${stripTrailingStop(project.description)}.` : '.'),
    );
    usedFacts.push(`Project: ${project.name}`);
  }

  const education = document.education[0];
  if (education) {
    paragraphs.push(
      `My education includes ${education.qualification} from ${education.institution}.`,
    );
    usedFacts.push(`Education: ${education.qualification}, ${education.institution}`);
  }

  paragraphs.push(
    'I would welcome the opportunity to discuss how my experience fits this role. ' +
      'Thank you for your time and consideration.',
  );
  const signOff = ['Sincerely,', document.fullName];
  const contact = [document.email, document.phone].filter(Boolean);
  if (contact.length) signOff.push(contact.join(' | '));
  paragraphs.push(signOff.join('\n'));
  return { text: paragraphs.join('\n\n') + '\n', usedFacts };
}

function stripTrailingStop(text: string): string {
  return text.trim().replace(/\.$/, '');
}

function lowercaseFirst(text: string): string {
  return text ? text[0]!.toLowerCase() + text.slice(1) : text;
}

// ---------------------------------------------------------------------------
// Minimal PDF export
// ---------------------------------------------------------------------------

const PDF_PAGE_WIDTH = 595; // A4 points
const PDF_PAGE_HEIGHT = 842;
const PDF_MARGIN = 48;
const PDF_LINES_PER_PAGE = 46;
const PDF_WRAP_CHARS = 96;

function wrapLine(line: string): string[] {
  if (line.length <= PDF_WRAP_CHARS) return [line];
  const indent = line.startsWith('- ') ? '  ' : '';
  const wrapped: string[] = [];
  let current = '';
  for (const word of line.split(' ')) {
    if (current && current.length + 1 + word.length > PDF_WRAP_CHARS) {
      wrapped.push(current);
      current = indent + word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) wrapped.push(current);
  return wrapped;
}

interface PdfGlyph {
  gid: number;
  width: number;
}

interface PdfFontState {
  key: string;
  resource: string;
  baseFont: string;
  glyphs: Map<number, PdfGlyph>;
  /** Code point -> sequential CID assigned in first-use order. */
  cids: Map<number, number>;
  /** CID -> code point (ToUnicode) and glyph/width actually rendered. */
  rendered: Map<number, { codePoint: number; gid: number; width: number }>;
}

const PDF_FONT_DEFS: readonly { key: string; baseFont: string }[] = [
  { key: 'latin', baseFont: 'NotoSans' },
  { key: 'latinBold', baseFont: 'NotoSans-Bold' },
  { key: 'telugu', baseFont: 'NotoSansTelugu' },
  { key: 'teluguBold', baseFont: 'NotoSansTelugu-Bold' },
  { key: 'devanagari', baseFont: 'NotoSansDevanagari' },
  { key: 'devanagariBold', baseFont: 'NotoSansDevanagari-Bold' },
];

const pdfGlyphCache = new Map<string, Map<number, PdfGlyph>>();

function pdfGlyphs(key: string): Map<number, PdfGlyph> {
  const cached = pdfGlyphCache.get(key);
  if (cached) return cached;
  const glyphs = new Map<number, PdfGlyph>();
  for (const entry of RESUME_PDF_FONTS[key]!.glyphs.split(',')) {
    const [codePoint, gid, width] = entry.split(':').map(Number);
    glyphs.set(codePoint!, { gid: gid!, width: width! });
  }
  pdfGlyphCache.set(key, glyphs);
  return glyphs;
}

function pdfFontKey(codePoint: number, bold: boolean): string {
  if (codePoint >= 0x0900 && codePoint <= 0x097f) return bold ? 'devanagariBold' : 'devanagari';
  if (codePoint >= 0x0c00 && codePoint <= 0x0c7f) return bold ? 'teluguBold' : 'telugu';
  return bold ? 'latinBold' : 'latin';
}

interface PdfRun {
  font: PdfFontState;
  size: number;
  x: number;
  y: number;
  hex: string;
}

/**
 * Minimal valid PDF 1.4 export of the plain-text rendering (A4, paginated,
 * correct cross-reference offsets) with embedded subset fonts.
 *
 * Latin, Telugu (U+0C00-0C7F) and Devanagari (U+0900-097F) text renders
 * with embedded Noto subsets (see resume-pdf-fonts.ts) as composite
 * Type0/CIDFontType2 fonts with Identity-H encoding and a ToUnicode map,
 * so names and summaries in the product's en/te/hi scripts are never
 * degraded to `?`. A character outside the embedded coverage renders as
 * `?` but keeps its true code point in the ToUnicode map, so text
 * extraction and copy still return the original character. Indic shaping
 * (conjunct formation, matra reordering) is not performed: glyphs are
 * placed per code point, which extraction preserves exactly.
 *
 * Deterministic: no creation date or document ID, CIDs assigned in
 * first-use order, so identical documents export identical bytes. The
 * template only changes the heading accent colour.
 */
export function renderResumePdf(
  document: ResumeDocument,
  templateId: ResumeTemplateId = 'classic',
): Uint8Array {
  const accent =
    RESUME_TEMPLATES.find((template) => template.id === templateId)?.accent ?? '#0a1f44';
  const [red, green, blue] = [1, 3, 5].map((index) =>
    (parseInt(accent.slice(index, index + 2), 16) / 255).toFixed(3),
  );
  const lines = renderResumeText(document)
    .split('\n')
    .flatMap((line) => (line === '' ? [''] : wrapLine(line)));
  const pages: string[][] = [];
  for (let start = 0; start < lines.length; start += PDF_LINES_PER_PAGE)
    pages.push(lines.slice(start, start + PDF_LINES_PER_PAGE));
  if (pages.length === 0) pages.push([]);

  const fonts = new Map<string, PdfFontState>();
  const fontFor = (key: string): PdfFontState => {
    let font = fonts.get(key);
    if (!font) {
      font = {
        key,
        resource: `F${fonts.size + 1}`,
        baseFont: PDF_FONT_DEFS.find((def) => def.key === key)!.baseFont,
        glyphs: pdfGlyphs(key),
        cids: new Map(),
        rendered: new Map(),
      };
      fonts.set(key, font);
    }
    return font;
  };
  const cidFor = (font: PdfFontState, codePoint: number): { cid: number; width: number } => {
    const existing = font.cids.get(codePoint);
    if (existing !== undefined) return { cid: existing, width: font.rendered.get(existing)!.width };
    const glyph = font.glyphs.get(codePoint) ?? font.glyphs.get(0x3f)!;
    const cid = font.cids.size + 1;
    font.cids.set(codePoint, cid);
    font.rendered.set(cid, { codePoint, gid: glyph.gid, width: glyph.width });
    return { cid, width: glyph.width };
  };

  // Lay out runs of same-font text with exact advance widths.
  const pageRuns: { runs: PdfRun[]; headings: Set<PdfRun> }[] = pages.map(
    (pageLines, pageIndex) => {
      const runs: PdfRun[] = [];
      const headings = new Set<PdfRun>();
      pageLines.forEach((line, lineIndex) => {
        if (line === '') return;
        const isName = pageIndex === 0 && lineIndex === 0;
        const isHeading = /^[A-Z][A-Z ]+$/.test(line) && line.length <= 20;
        const bold = isName || isHeading;
        const size = isName ? 17 : isHeading ? 11 : 10.5;
        const y = PDF_PAGE_HEIGHT - PDF_MARGIN - lineIndex * 15;
        let x = PDF_MARGIN;
        let current: { font: PdfFontState; hex: string; width: number } | undefined;
        const flush = () => {
          if (!current) return;
          const run: PdfRun = { font: current.font, size, x, y, hex: current.hex };
          runs.push(run);
          if (isHeading) headings.add(run);
          x += (current.width * size) / 1000;
          current = undefined;
        };
        for (const character of line) {
          const codePoint = character.codePointAt(0)!;
          let key = pdfFontKey(codePoint, bold);
          if (!pdfGlyphs(key).has(codePoint)) {
            // Fall back across the embedded subsets before giving up on a glyph.
            const fallback = PDF_FONT_DEFS.map((def) => def.key)
              .filter((candidate) => candidate.endsWith('Bold') === bold)
              .find((candidate) => pdfGlyphs(candidate).has(codePoint));
            if (fallback) key = fallback;
          }
          const font = fontFor(key);
          if (current && current.font !== font) flush();
          const { cid, width } = cidFor(font, codePoint);
          if (!current) current = { font, hex: '', width: 0 };
          current.hex += cid.toString(16).padStart(4, '0');
          current.width += width;
        }
        flush();
      });
      return { runs, headings };
    },
  );

  // Object assembly is byte based: font streams are binary.
  const encoder = new TextEncoder();
  const objects: Uint8Array[] = [];
  const addObject = (body: string | Uint8Array): number => {
    objects.push(typeof body === 'string' ? encoder.encode(body) : body);
    return objects.length;
  };
  const streamObject = (dictionary: string, stream: Uint8Array): number => {
    const head = encoder.encode(`<< ${dictionary} /Length ${stream.length} >>\nstream\n`);
    const tail = encoder.encode('\nendstream');
    const body = new Uint8Array(head.length + stream.length + tail.length);
    body.set(head);
    body.set(stream, head.length);
    body.set(tail, head.length + stream.length);
    return addObject(body);
  };

  // 1: catalog, 2: pages (filled in once page objects exist).
  addObject('<< /Type /Catalog /Pages 2 0 R >>');
  addObject('');

  const fontObjectIds = new Map<string, number>();
  for (const font of fonts.values()) {
    const embedded = RESUME_PDF_FONTS[font.key]!;
    const fontFileId = streamObject(
      `/Filter /FlateDecode /Length1 ${embedded.length1}`,
      Buffer.from(embedded.base64, 'base64'),
    );
    const descriptorId = addObject(
      `<< /Type /FontDescriptor /FontName /${font.baseFont} /Flags 4 ` +
        '/FontBBox [-100 -300 1100 900] /ItalicAngle 0 /Ascent 900 /Descent -300 ' +
        `/CapHeight 700 /StemV 80 /FontFile2 ${fontFileId} 0 R >>`,
    );
    const maxCid = font.rendered.size;
    const cidToGid = new Uint8Array((maxCid + 1) * 2);
    for (const [cid, entry] of font.rendered) {
      cidToGid[cid * 2] = (entry.gid >> 8) & 0xff;
      cidToGid[cid * 2 + 1] = entry.gid & 0xff;
    }
    const cidToGidId = streamObject('', cidToGid);
    const widths = [...font.rendered.entries()]
      .sort(([a], [b]) => a - b)
      .map(([cid, entry]) => `${cid} [${entry.width}]`)
      .join(' ');
    const descendantId = addObject(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${font.baseFont} ` +
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ' +
        `/FontDescriptor ${descriptorId} 0 R /DW 600 /W [${widths}] ` +
        `/CIDToGIDMap ${cidToGidId} 0 R >>`,
    );
    const bfchar = [...font.rendered.entries()]
      .sort(([a], [b]) => a - b)
      .map(([cid, entry]) => {
        // ToUnicode values are UTF-16BE, so astral code points become a
        // surrogate pair.
        const value = String.fromCodePoint(entry.codePoint);
        let hex = '';
        for (let index = 0; index < value.length; index += 1)
          hex += value.charCodeAt(index).toString(16).padStart(4, '0');
        return `<${cid.toString(16).padStart(4, '0')}> <${hex}>`;
      });
    const bfcharBlocks: string[] = [];
    for (let start = 0; start < bfchar.length; start += 100) {
      const block = bfchar.slice(start, start + 100);
      bfcharBlocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar`);
    }
    const toUnicodeId = streamObject(
      '',
      encoder.encode(
        '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
          '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
          '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
          '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
          `${bfcharBlocks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`,
      ),
    );
    fontObjectIds.set(
      font.key,
      addObject(
        `<< /Type /Font /Subtype /Type0 /BaseFont /${font.baseFont} /Encoding /Identity-H ` +
          `/DescendantFonts [${descendantId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`,
      ),
    );
  }

  const pageObjectIds: number[] = [];
  for (const { runs, headings } of pageRuns) {
    const content = runs
      .map((run) => {
        const colour = headings.has(run) ? `${red} ${green} ${blue} rg` : '0 0 0 rg';
        return (
          `BT ${colour} /${run.font.resource} ${run.size} Tf ` +
          `1 0 0 1 ${run.x.toFixed(2)} ${run.y} Tm <${run.hex}> Tj ET`
        );
      })
      .join('\n');
    const contentId = streamObject('', encoder.encode(content));
    const resources = [...fonts.values()]
      .map((font) => `/${font.resource} ${fontObjectIds.get(font.key)} 0 R`)
      .join(' ');
    pageObjectIds.push(
      addObject(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_WIDTH} ${PDF_PAGE_HEIGHT}] ` +
          `/Resources << /Font << ${resources} >> >> /Contents ${contentId} 0 R >>`,
      ),
    );
  }
  objects[1] = encoder.encode(
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjectIds.length} >>`,
  );

  const chunks: Uint8Array[] = [encoder.encode('%PDF-1.4\n')];
  let length = chunks[0]!.length;
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(length);
    const head = encoder.encode(`${index + 1} 0 obj\n`);
    const tail = encoder.encode('\nendobj\n');
    chunks.push(head, body, tail);
    length += head.length + body.length + tail.length;
  });
  const xref =
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
  chunks.push(encoder.encode(xref));
  const pdf = new Uint8Array(length + xref.length);
  let position = 0;
  for (const chunk of chunks) {
    pdf.set(chunk, position);
    position += chunk.length;
  }
  return pdf;
}

// ---------------------------------------------------------------------------
// Personal portfolio export + LinkedIn profile review checklist (Batch 130)
// ---------------------------------------------------------------------------

export interface LinkedInChecklistItem {
  id: string;
  label: string;
  status: 'done' | 'todo';
  detail: string;
}

/**
 * A LinkedIn profile review checklist derived only from the candidate's own
 * resume document. CareerScope does not access, scrape or connect to
 * LinkedIn; the candidate compares their profile against this list and
 * makes any change themselves. Nothing is inferred beyond the document.
 */
export function linkedinProfileChecklist(document: ResumeDocument): LinkedInChecklistItem[] {
  const bullets = allBullets(document);
  const hasLinkedInLink = document.links.some((link) => /linkedin\.com/i.test(link.url));
  const item = (
    id: string,
    label: string,
    done: boolean,
    doneDetail: string,
    todoDetail: string,
  ): LinkedInChecklistItem => ({
    id,
    label,
    status: done ? 'done' : 'todo',
    detail: done ? doneDetail : todoDetail,
  });
  return [
    item(
      'headline',
      'Headline names your role and strongest skills',
      Boolean(document.headline && document.headline.length >= 20),
      'Your resume headline is specific enough to reuse as a profile headline.',
      'Write a headline with your role and two or three strongest skills, not only a job title.',
    ),
    item(
      'about',
      'About section tells your story in your own words',
      document.summary.length >= 200,
      'Your summary is long enough to adapt into an About section.',
      'Expand your summary to a short paragraph: what you do, proof, and what you want next.',
    ),
    item(
      'experience',
      'Experience entries match your resume',
      document.experience.length > 0 && bullets.length >= 3,
      'Your resume has experience entries with achievement bullets to mirror.',
      'Add experience entries with achievement bullets before mirroring them on your profile.',
    ),
    item(
      'quantified',
      'Achievements include real numbers',
      bullets.some((bullet) => /\d/.test(bullet)),
      'At least one bullet includes a number you can also show on your profile.',
      'Add real figures only where you have them; never invent metrics.',
    ),
    item(
      'skills',
      'At least five specific skills listed',
      document.skills.length >= 5,
      `${document.skills.length} skills are listed; pin the most relevant ones on your profile.`,
      'List at least five specific skills so recruiters can find you by skill.',
    ),
    item(
      'projects',
      'Projects or featured work shown',
      document.projects.length > 0,
      'Your projects can go in the Featured or Projects section.',
      'Add a project or featured link as proof of work.',
    ),
    item(
      'education',
      'Education listed',
      document.education.length > 0,
      'Your education entry is ready to mirror.',
      'Add your education so alumni and recruiters can find you.',
    ),
    item(
      'location',
      'Location set',
      Boolean(document.location),
      'Your location is set in the resume document.',
      'Set your city and country; location is a common recruiter filter.',
    ),
    item(
      'profile-link',
      'LinkedIn link recorded on your resume',
      hasLinkedInLink,
      'Your LinkedIn link is recorded with your resume links.',
      'Add your LinkedIn profile link to your resume links once it is updated.',
    ),
    item(
      'contact',
      'Contact email present',
      Boolean(document.email),
      'A contact email is present.',
      'Add a contact email you check regularly.',
    ),
  ];
}

/**
 * Standalone personal portfolio page (single HTML file, no external assets,
 * no scripts, no tracking) rendered only from the candidate's own document.
 * The candidate downloads it and hosts or shares it themselves; CareerScope
 * does not publish it anywhere. Every value is escaped and only http(s) or
 * mailto links become anchors, exactly like the resume HTML rendering.
 */
export function renderPortfolioHtml(document: ResumeDocument): string {
  const title = document.headline
    ? `${document.fullName} — ${document.headline}`
    : document.fullName;
  const description = (document.summary || document.headline || title).slice(0, 200);
  const contact = contactLine(document)
    .map((value) => {
      const href = safeHref(
        value.includes('@') && !value.includes('://') ? `mailto:${value}` : value,
      );
      return href ? `<a href="${escapeHtml(href)}">${escapeHtml(value)}</a>` : escapeHtml(value);
    })
    .join(' · ');
  const linkList = document.links
    .map((link) => {
      const href = safeHref(link.url);
      return href
        ? `<li><a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(link.label)}</a></li>`
        : `<li>${escapeHtml(link.label)}</li>`;
    })
    .join('');
  const skillChips = document.skills.map((skill) => `<li>${escapeHtml(skill)}</li>`).join('');
  const projectCards = document.projects
    .map((project) => {
      const href = project.link ? safeHref(project.link) : null;
      const heading = href
        ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(project.name)}</a>`
        : escapeHtml(project.name);
      const bullets = project.bullets.map((bullet) => `<li>${escapeHtml(bullet)}</li>`).join('');
      return (
        `<article><h3>${heading}</h3>` +
        (project.description ? `<p>${escapeHtml(project.description)}</p>` : '') +
        (bullets ? `<ul>${bullets}</ul>` : '') +
        '</article>'
      );
    })
    .join('');
  const experience = document.experience
    .map((job) => {
      const meta = [job.location, dateRange(job)].filter(Boolean).join(' | ');
      const bullets = job.bullets.map((bullet) => `<li>${escapeHtml(bullet)}</li>`).join('');
      return (
        `<article><h3>${escapeHtml(job.role)}, ${escapeHtml(job.organization)}</h3>` +
        (meta ? `<p class="meta">${escapeHtml(meta)}</p>` : '') +
        (bullets ? `<ul>${bullets}</ul>` : '') +
        '</article>'
      );
    })
    .join('');
  const education = document.education
    .map((entry) => {
      const meta = [entry.location, dateRange(entry)].filter(Boolean).join(' | ');
      return (
        `<article><h3>${escapeHtml(entry.qualification)}, ${escapeHtml(entry.institution)}</h3>` +
        (meta ? `<p class="meta">${escapeHtml(meta)}</p>` : '') +
        (entry.details ? `<p>${escapeHtml(entry.details)}</p>` : '') +
        '</article>'
      );
    })
    .join('');
  const section = (heading: string, body: string) =>
    body ? `<section><h2>${heading}</h2>${body}</section>` : '';
  return (
    '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${escapeHtml(title)}</title>` +
    `<meta name="description" content="${escapeHtml(description)}">` +
    `<meta property="og:title" content="${escapeHtml(title)}">` +
    `<meta property="og:description" content="${escapeHtml(description)}">` +
    '<meta property="og:type" content="profile">' +
    '<style>' +
    "body{font-family:Inter,'Segoe UI',Helvetica,Arial,sans-serif;color:#0a1f44;max-width:820px;margin:0 auto;padding:40px 24px;line-height:1.6}" +
    'h1{margin:0;font-size:34px}.headline{color:#0b5ce6;font-weight:600;font-size:18px;margin:6px 0}' +
    '.contact{font-size:14px;color:#4d607c}a{color:#0b5ce6}' +
    'h2{font-size:15px;letter-spacing:.1em;text-transform:uppercase;border-bottom:2px solid #e3eaf4;padding-bottom:4px;margin:32px 0 12px}' +
    'h3{margin:16px 0 4px;font-size:17px}.meta{color:#4d607c;font-size:13px;margin:2px 0}' +
    'ul{margin:6px 0 12px;padding-left:20px}p{margin:6px 0}' +
    '.skills{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:8px}' +
    '.skills li{border:1px solid #c9d8ee;border-radius:999px;padding:4px 12px;font-size:13px}' +
    '.links{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:16px}' +
    '@media (prefers-color-scheme:dark){body{background:#0b1220;color:#e6edf7}.headline{color:#7db3ff}' +
    '.contact,.meta{color:#9db2cc}a{color:#7db3ff}h2{border-color:#24344d}.skills li{border-color:#334a6b}}' +
    '</style></head><body>' +
    `<header><h1>${escapeHtml(document.fullName)}</h1>` +
    (document.headline ? `<p class="headline">${escapeHtml(document.headline)}</p>` : '') +
    (contact ? `<p class="contact">${contact}</p>` : '') +
    (linkList ? `<ul class="links">${linkList}</ul>` : '') +
    '</header>' +
    section('About', document.summary ? `<p>${escapeHtml(document.summary)}</p>` : '') +
    section('Skills', skillChips ? `<ul class="skills">${skillChips}</ul>` : '') +
    section('Projects', projectCards) +
    section('Experience', experience) +
    section('Education', education) +
    '</body></html>\n'
  );
}

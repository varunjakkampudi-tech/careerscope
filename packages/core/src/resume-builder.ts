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

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export const resumeTemplateIdSchema = z.enum(['classic', 'modern', 'compact']);
export type ResumeTemplateId = z.infer<typeof resumeTemplateIdSchema>;

export interface ResumeTemplate {
  id: ResumeTemplateId;
  name: string;
  description: string;
  /** Accent colour used by the HTML rendering; the layout stays single-column. */
  accent: string;
}

/**
 * The three builder templates. All are single-column with standard section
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
export function extractJobKeywords(jobText: string): string[] {
  const frequency = new Map<string, number>();
  for (const token of tokens(jobText)) {
    if (STOPWORDS.has(token)) continue;
    if (token.length < 3 && !/[+#.]/.test(token)) continue;
    frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }
  return [...frequency.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_KEYWORDS)
    .map(([token]) => token);
}

export interface KeywordComparison {
  matched: string[];
  missing: string[];
  totalKeywords: number;
  /** Percentage of job keywords already present in the resume, 0–100. */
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
  const keywords = extractJobKeywords(jobText);
  const matched = keywords.filter((keyword) => resumeTokens.has(keyword));
  const missing = keywords.filter((keyword) => !resumeTokens.has(keyword));
  return {
    matched,
    missing,
    totalKeywords: keywords.length,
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

/** PDF literal-string escaping; non-Latin-1 characters degrade to `?`. */
function pdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '?')
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)');
}

/**
 * Minimal valid PDF 1.4 export of the plain-text rendering (Helvetica,
 * A4, paginated, correct cross-reference offsets). Deterministic: no
 * creation date or document ID, so identical documents export identical
 * bytes. The template only changes the heading accent colour.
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

  const objects: string[] = [];
  // 1: catalog, 2: pages, 3/4: fonts; page/content pairs follow.
  const pageObjectIds = pages.map((_, index) => 5 + index * 2);
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  );
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  );
  pages.forEach((pageLines, pageIndex) => {
    const contentId = pageObjectIds[pageIndex]! + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_WIDTH} ${PDF_PAGE_HEIGHT}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    const stream: string[] = [];
    pageLines.forEach((line, lineIndex) => {
      if (line === '') return;
      const isName = pageIndex === 0 && lineIndex === 0;
      const isHeading = /^[A-Z][A-Z ]+$/.test(line) && line.length <= 20;
      const y = PDF_PAGE_HEIGHT - PDF_MARGIN - lineIndex * 15;
      const font = isName ? '/F2 17' : isHeading ? '/F2 11' : '/F1 10.5';
      const colour = isHeading ? `${red} ${green} ${blue} rg ` : '0 0 0 rg ';
      stream.push(`BT ${colour}${font} Tf ${PDF_MARGIN} ${y} Td (${pdfText(line)}) Tj ET`);
    });
    const content = stream.join('\n');
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  // Latin-1 bytes: every character above is <= 0xff by construction.
  return Uint8Array.from(pdf, (character) => character.charCodeAt(0) & 0xff);
}

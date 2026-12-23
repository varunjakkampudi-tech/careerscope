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

/**
 * True when text cannot be stored in the saved-document JSONB (or a text
 * column such as the saved title) at all: Postgres rejects a NUL, and the
 * lone-surrogate escape `JSON.stringify` emits for an unpaired surrogate.
 * Refusing both at parse time answers 400 instead of failing the insert as
 * a server fault when a saved version is written.
 */
export const hasUnstorableResumeText = (value: string) =>
  value.includes('\0') ||
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);

/** Recursive form of `hasUnstorableResumeText` over a parsed document. */
function containsUnstorableText(value: unknown): boolean {
  if (typeof value === 'string') return hasUnstorableResumeText(value);
  if (Array.isArray(value)) return value.some(containsUnstorableText);
  if (value !== null && typeof value === 'object')
    return Object.values(value).some(containsUnstorableText);
  return false;
}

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
  .strict()
  .superRefine((document, context) => {
    if (containsUnstorableText(document))
      context.addIssue({
        code: 'custom',
        message: 'Resume text contains characters that cannot be stored',
      });
  });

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

/**
 * Only web/mail links become anchors; anything else renders as plain text.
 * The URL must parse, carry a host (web) or an address (mail), and hold no
 * credentials or whitespace/control characters — a credential-bearing link in
 * an exported resume would hand the password to every recipient, and the
 * browser URL parser silently strips tabs/newlines, so the stored text must
 * be the URL that actually opens.
 */
function safeHref(url: string): string | null {
  const trimmed = url.trim();
  if (
    !trimmed ||
    /\s/.test(trimmed) ||
    Array.from(trimmed).some((character) => {
      const code = character.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  )
    return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol === 'mailto:')
    // A colon in the address ("mailto:user:secret@example.test") is a credential
    // pasted into the link, not an address; never anchor it.
    return /^[^@\s:]+@[^@\s:]+$/.test(parsed.pathname) && !parsed.username && !parsed.password
      ? trimmed
      : null;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  return parsed.hostname && !parsed.username && !parsed.password ? trimmed : null;
}

function dateRange(entry: { startDate?: string; endDate?: string; current?: boolean }): string {
  // Optional text fields may hold '' (the schema trims but does not drop
  // empties), so an empty start must not hide a real end date, or vice versa.
  const start = entry.startDate?.trim() || undefined;
  const end = entry.current ? 'Present' : entry.endDate?.trim() || undefined;
  if (start && end) return `${start} – ${end}`;
  return start ?? end ?? '';
}

/**
 * A link as printed text. Credentials embedded in a URL are stripped even
 * when the link is not rendered as an anchor: the exported document goes to
 * recipients, and "https://user:pass@example.test" in the contact line hands them
 * the password just as surely as a clickable href would.
 */
function displayUrl(url: string): string {
  try {
    const parsed = new URL(url.trim().replace(/[\t\r\n]/g, ''));
    if (parsed.protocol === 'mailto:') {
      // "mailto:user:secret@example.test" carries a password in the address; print
      // only the address it was pasted into, never the secret.
      const credential = /^([^:@\s]+):[^@\s]+@(.+)$/.exec(parsed.pathname);
      if (credential) return `mailto:${credential[1]}@${credential[2]}`;
    }
    if (
      parsed.protocol !== 'http:' &&
      parsed.protocol !== 'https:' &&
      parsed.protocol !== 'mailto:' &&
      parsed.pathname.includes('@')
    ) {
      // Bare "user:secret@host" (parsed as scheme "user:") is the same
      // pasted credential without the mailto: prefix; print the address only.
      // An empty host ("user:secret@") still carries the secret, so it is
      // stripped too rather than falling through to the raw text.
      const host = parsed.pathname.split('@').pop() ?? '';
      return `${parsed.protocol.slice(0, -1)}@${host}`;
    }
    if (parsed.username || parsed.password) {
      parsed.username = '';
      parsed.password = '';
      return parsed.toString();
    }
  } catch {
    // Not a URL on its own. A protocol-relative spelling
    // ("//user:secret@host", and the backslash forms browsers resolve the
    // same way) carries the same pasted credential with no scheme for the
    // parser to read, so strip the password before printing.
    const relative = /^([/\\]{2})([^/@\s:]+):[^@\s]*@(.*)$/.exec(
      url.trim().replace(/[\t\r\n]/g, ''),
    );
    if (relative) return `${relative[1]}${relative[2]}@${relative[3]}`;
  }
  return url;
}

interface ContactEntry {
  text: string;
  href: string | null;
}

/**
 * Contact entries with their link kind kept: only the email field (and a
 * listed link) may become an anchor. A phone or location that merely
 * contains "@" is plain text, never a mailto the candidate did not write.
 */
function contactEntries(document: ResumeDocument): ContactEntry[] {
  const entries: ContactEntry[] = [];
  if (document.email)
    entries.push({ text: document.email, href: safeHref(`mailto:${document.email}`) });
  if (document.phone) entries.push({ text: document.phone, href: null });
  if (document.location) entries.push({ text: document.location, href: null });
  for (const link of document.links) {
    const text = displayUrl(link.url);
    entries.push({
      text,
      href: safeHref(
        text.includes('@') && !text.includes('://') && !/^mailto:/i.test(text)
          ? `mailto:${text}`
          : text,
      ),
    });
  }
  return entries;
}

function contactLine(document: ResumeDocument): string[] {
  return contactEntries(document).map((entry) => entry.text);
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
      lines.push(project.link ? `${project.name} (${displayUrl(project.link)})` : project.name);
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
  const contact = contactEntries(document)
    .map((entry) =>
      entry.href
        ? `<a href="${escapeHtml(entry.href)}">${escapeHtml(entry.text)}</a>`
        : escapeHtml(entry.text),
    )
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
      // safeHref, not a prefix test: an https link carrying credentials or
      // whitespace is not rendered as an anchor (and its password would be
      // handed to recipients), so it must not earn a pass here either.
      status:
        document.links.length === 0
          ? 'warn'
          : document.links.every((link) => /^https:\/\//i.test(safeHref(link.url) ?? ''))
            ? 'pass'
            : 'warn',
      detail:
        document.links.length === 0
          ? 'No profile or portfolio link is listed.'
          : document.links.every((link) => /^https:\/\//i.test(safeHref(link.url) ?? ''))
            ? 'Every listed link is an https link.'
            : 'Use full https links without credentials so parsers and recruiters can open them.',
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
      status: /\b(i|me|my|we|our)\b/i.test(`${document.summary} ${bullets.join(' ')}`)
        ? 'warn'
        : 'pass',
      detail: /\b(i|me|my|we|our)\b/i.test(`${document.summary} ${bullets.join(' ')}`)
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
    // Short technical tokens (Go, AI, ML, JS, C) are real keywords.
    if (
      token.length < 3 &&
      !/[+#.]/.test(token) &&
      !['go', 'ai', 'ml', 'js', 'ts', 'c', 'r', 'qa', 'ui', 'ux', 'db', 'os'].includes(token)
    )
      continue;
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
 * Diff for a list of nested entries (education, projects): every field of
 * every entry is compared, not just its identity, so a change to an
 * education entry's dates or details, or a project's link, description or
 * bullets, is always reported. Entries are matched across the two lists —
 * exact matches first, then matches on the non-bullet fields, then on
 * identity alone, then by position in a same-length list — so a pure
 * reorder (including reordered project bullets) reports `reordered`, never
 * a phantom change, and an edited identity field diffs like any other.
 */
function diffNestedEntries<T extends object>(
  diff: ResumeDiffEntry[],
  field: string,
  label: string,
  before: readonly T[],
  after: readonly T[],
  identity: (entry: T) => string,
  fields: readonly (readonly [keyof T & string, string])[],
): void {
  const value = (entry: T, key: keyof T & string) => String(entry[key] ?? '');
  const bulletsOf = (entry: T): string[] => (entry as { bullets?: string[] }).bullets ?? [];
  // JSON, not a separator join: field text may itself contain newlines or
  // control characters, and a join would let different documents serialise
  // identically (["a\nb"] vs ["a", "b"]), hiding the change from the diff.
  const serialize = (entry: T, includeBullets: boolean) =>
    JSON.stringify([
      ...fields.map(([key]) => value(entry, key)),
      ...(includeBullets ? [bulletsOf(entry)] : []),
    ]);
  const beforeIds = before.map(identity);
  const afterIds = after.map(identity);
  if (JSON.stringify(beforeIds) !== JSON.stringify(afterIds) && sameMultiset(beforeIds, afterIds))
    diff.push({
      field,
      kind: 'reordered',
      detail: `${label} reordered; none added or removed.`,
    });
  const matchedAfter = new Array<number>(before.length).fill(-1);
  const usedAfter = new Set<number>();
  const matchPass = (key: (entry: T) => string) => {
    before.forEach((entry, index) => {
      if (matchedAfter[index] !== -1) return;
      const candidate = after.findIndex(
        (other, otherIndex) => !usedAfter.has(otherIndex) && key(other) === key(entry),
      );
      if (candidate !== -1) {
        matchedAfter[index] = candidate;
        usedAfter.add(candidate);
      }
    });
  };
  matchPass((entry) => serialize(entry, true));
  matchPass((entry) => serialize(entry, false));
  matchPass(identity);
  // An unmatched entry at the same position in a same-length list is the
  // same entry with its identity fields edited (a corrected institution or
  // project name), so it diffs field by field instead of removed plus added.
  if (before.length === after.length)
    for (let index = 0; index < before.length; index += 1)
      if (matchedAfter[index] === -1 && !usedAfter.has(index)) {
        matchedAfter[index] = index;
        usedAfter.add(index);
      }
  before.forEach((entry, index) => {
    const nextIndex = matchedAfter[index]!;
    if (nextIndex === -1) {
      diff.push({
        field: `${field}[${index}]`,
        kind: 'removed',
        detail: `${label} removed: ${identity(entry)}.`,
      });
      return;
    }
    const next = after[nextIndex]!;
    for (const [key, fieldLabel] of fields) {
      if (value(entry, key) !== value(next, key))
        diff.push({
          field: `${field}[${index}].${key}`,
          kind: 'changed',
          detail: `${label} ${fieldLabel} changed for ${identity(next)}.`,
        });
    }
    const beforeBullets = bulletsOf(entry);
    const afterBullets = bulletsOf(next);
    if (JSON.stringify(beforeBullets) !== JSON.stringify(afterBullets))
      diff.push({
        field: `${field}[${index}].bullets`,
        kind: sameMultiset(beforeBullets, afterBullets) ? 'reordered' : 'changed',
        detail: sameMultiset(beforeBullets, afterBullets)
          ? `Bullets reordered for ${identity(entry)}; none added or removed.`
          : `Bullets changed for ${identity(entry)}.`,
      });
  });
  after.forEach((entry, index) => {
    if (!usedAfter.has(index))
      diff.push({
        field: `${field}[${index}]`,
        kind: 'added',
        detail: `${label} added: ${identity(entry)}.`,
      });
  });
}

/**
 * Before/after diff between two documents: every scalar, link, skill and
 * nested education/project/experience field, plus reorderings. A variant
 * built by `buildJobResumeVariant` only ever produces `reordered` entries.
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
    links.map((link) => JSON.stringify([link.label, link.url]));
  if (JSON.stringify(linkText(before.links)) !== JSON.stringify(linkText(after.links)))
    diff.push({
      field: 'links',
      kind: sameMultiset(linkText(before.links), linkText(after.links)) ? 'reordered' : 'changed',
      detail: sameMultiset(linkText(before.links), linkText(after.links))
        ? 'Links reordered; none added or removed.'
        : 'Links changed.',
    });
  diffNestedEntries(
    diff,
    'education',
    'Education',
    before.education,
    after.education,
    (entry) => `${entry.qualification}, ${entry.institution}`,
    [
      ['qualification', 'qualification'],
      ['institution', 'institution'],
      ['location', 'location'],
      ['startDate', 'start date'],
      ['endDate', 'end date'],
      ['details', 'details'],
    ],
  );
  if (before.summary !== after.summary)
    diff.push({ field: 'summary', kind: 'changed', detail: 'Summary text changed.' });
  if (JSON.stringify(before.skills) !== JSON.stringify(after.skills))
    diff.push({
      field: 'skills',
      kind: sameMultiset(before.skills, after.skills) ? 'reordered' : 'changed',
      detail: sameMultiset(before.skills, after.skills)
        ? 'Skills reordered; none added or removed.'
        : 'Skills changed.',
    });
  diffNestedEntries(
    diff,
    'projects',
    'Project',
    before.projects,
    after.projects,
    (project) => project.name,
    [
      ['name', 'name'],
      ['link', 'link'],
      ['description', 'description'],
    ],
  );
  // Experience uses the same reorder-aware nested diff as education and
  // projects: comparing by position alone reported a pure reorder of roles
  // (and of their bullets) as changed role details at every position.
  diffNestedEntries(
    diff,
    'experience',
    'Role',
    before.experience,
    after.experience,
    (job) => `${job.role}, ${job.organization}`,
    [
      ['role', 'role'],
      ['organization', 'organization'],
      ['location', 'location'],
      ['startDate', 'start date'],
      ['endDate', 'end date'],
      ['current', 'current-role flag'],
    ],
  );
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
      // Distinct keyword hits: repeating one keyword must not outrank an
      // entry that evidences several different job keywords.
      hits: new Set(tokens(text(item)).filter((token) => keywords.has(token))).size,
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

// Full names and standard abbreviations only. Matching on the first three
// letters would read "Janitor 2022" or "Marathon 2024" as dates and could
// then claim a role is the most recent on evidence that is not a date.
const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

/**
 * A resume date as a comparable year-month number, or null when the free-form
 * text does not parse. Accepts "Jan 2022", "January 2022", "2022-01",
 * "01/2022" and a bare year (January for a start, December for an end, so a
 * year-only range still orders correctly). "Present" and friends parse as
 * the far future for an end date.
 */
function parseResumeDate(value: string | undefined, kind: 'start' | 'end'): number | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (kind === 'end' && /^(present|current|now|till date|to date|ongoing)$/.test(text))
    return Number.POSITIVE_INFINITY;
  const monthYear = /^([a-z]{3,9})\.?\s+(\d{4})$/.exec(text);
  if (monthYear) {
    const month = MONTH_INDEX[monthYear[1]!];
    return month === undefined ? null : Number(monthYear[2]) * 12 + month;
  }
  const iso = /^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/.exec(text);
  if (iso) {
    const month = Number(iso[2]);
    if (month < 1 || month > 12) return null;
    if (iso[3] !== undefined) {
      // A stated day must exist in that month (2022-02-31 is not a date).
      const day = Number(iso[3]);
      const daysInMonth = new Date(Date.UTC(Number(iso[1]), month, 0)).getUTCDate();
      if (day < 1 || day > daysInMonth) return null;
    }
    return Number(iso[1]) * 12 + month - 1;
  }
  const monthFirst = /^(\d{1,2})[-/](\d{4})$/.exec(text);
  if (monthFirst) {
    const month = Number(monthFirst[1]);
    return month >= 1 && month <= 12 ? Number(monthFirst[2]) * 12 + month - 1 : null;
  }
  if (/^\d{4}$/.test(text)) return Number(text) * 12 + (kind === 'end' ? 11 : 0);
  return null;
}

type ExperienceClaim = 'current' | 'most-recent' | 'neutral';

/**
 * Which role the cover letter may talk about, and how strongly. "Currently"
 * requires the entry's current flag (or a Present end date); "most recently"
 * requires dates that parse for every entry and put one strictly last. List
 * order alone proves neither — a document may list oldest first — so
 * anything else is phrased neutrally about a listed role.
 */
function coverLetterExperience(
  document: ResumeDocument,
): { job: ResumeExperience; claim: ExperienceClaim } | null {
  const experience = document.experience;
  if (experience.length === 0) return null;
  const current = experience.filter(
    (job) => job.current || parseResumeDate(job.endDate, 'end') === Number.POSITIVE_INFINITY,
  );
  if (current.length > 0) {
    const job = current.reduce((best, candidate) =>
      (parseResumeDate(candidate.startDate, 'start') ?? Number.NEGATIVE_INFINITY) >
      (parseResumeDate(best.startDate, 'start') ?? Number.NEGATIVE_INFINITY)
        ? candidate
        : best,
    );
    return { job, claim: 'current' };
  }
  const recency = experience.map(
    (job) => parseResumeDate(job.endDate, 'end') ?? parseResumeDate(job.startDate, 'start'),
  );
  const latestIndex = recency.reduce<number>(
    (best, value, index) => (value !== null && value > (recency[best] ?? -Infinity) ? index : best),
    0,
  );
  const latest = recency[latestIndex] ?? null;
  const provenMostRecent =
    latest !== null &&
    recency.every((value, index) => value !== null && (index === latestIndex || value < latest));
  return provenMostRecent
    ? { job: experience[latestIndex]!, claim: 'most-recent' }
    : { job: experience[0]!, claim: 'neutral' };
}

/**
 * Deterministic cover letter assembled only from the document: headline
 * (quoted neutrally — a headline is not evidence of current employment),
 * job-matching existing skills, one experience entry claimed only as
 * strongly as its current flag and dates allow, a project and the first
 * education entry. A fact that is absent omits its sentence — the letter
 * never claims experience, years or results the document lacks.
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
    ? `I am applying for ${target}. My professional headline is ${stripTrailingStop(document.headline)}.`
    : `I am applying for ${target}.`;
  if (document.headline) usedFacts.push(`Headline: ${document.headline}`);
  paragraphs.push(intro);

  const keywordSet = new Set(request.jobText ? extractJobKeywords(request.jobText) : []);
  const matchingSkills = document.skills.filter((skill) =>
    tokens(skill).some((token) => keywordSet.has(token)),
  );
  const namedSkills = (matchingSkills.length ? matchingSkills : document.skills).slice(0, 5);
  if (namedSkills.length) {
    // "Relevant" is only claimed for skills that actually match the job
    // text; with no job text, or no match, the letter just lists what the
    // resume lists instead of asserting a fit it has not established.
    paragraphs.push(
      matchingSkills.length
        ? `My relevant skills include ${namedSkills.join(', ')}, as listed in my resume.`
        : `My resume lists skills including ${namedSkills.join(', ')}.`,
    );
    usedFacts.push(`Skills: ${namedSkills.join(', ')}`);
  }

  const experience = coverLetterExperience(document);
  if (experience) {
    const { job, claim } = experience;
    const bullet = job.bullets[0];
    const opening =
      claim === 'current'
        ? `I currently work as ${job.role} at ${job.organization}`
        : claim === 'most-recent'
          ? `Most recently, I have worked as ${job.role} at ${job.organization}`
          : `My experience includes working as ${job.role} at ${job.organization}`;
    // A bullet already written in the first person ("I built…", "We
    // shipped…") stands as its own clause; prefixing it with "where I"
    // would double the subject. Other bullets keep the "where I" form.
    const bulletText = bullet ? stripTrailingStop(bullet) : '';
    paragraphs.push(
      opening +
        (bullet
          ? /^(i|we|my|our)\b/i.test(bulletText)
            ? `; ${bulletText}.`
            : `, where I ${lowercaseFirst(bulletText)}.`
          : '.'),
    );
    usedFacts.push(`Experience: ${job.role}, ${job.organization}`);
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
  // Keep acronyms intact: "API latency reduced" must not become "aPI ...".
  if (!text || /^[A-Z]{2,}\b/.test(text)) return text;
  return text[0]!.toLowerCase() + text.slice(1);
}

// ---------------------------------------------------------------------------
// Minimal PDF export
// ---------------------------------------------------------------------------

const PDF_PAGE_WIDTH = 595; // A4 points
const PDF_PAGE_HEIGHT = 842;
const PDF_MARGIN = 48;
const PDF_LINES_PER_PAGE = 46;
const PDF_TEXT_WIDTH = PDF_PAGE_WIDTH - 2 * PDF_MARGIN;

/** Advance width of one code point at `size`, from the embedded glyph tables. */
function pdfCharWidth(codePoint: number, bold: boolean, size: number): number {
  const key = pdfFontKey(codePoint, bold);
  let glyph = pdfGlyphs(key).get(codePoint);
  if (!glyph) {
    // Mirror the renderer's cross-subset fallback, then its `?` substitute.
    const fallback = PDF_FONT_DEFS.map((def) => def.key)
      .filter((candidate) => candidate.endsWith('Bold') === bold)
      .find((candidate) => pdfGlyphs(candidate).has(codePoint));
    glyph = fallback ? pdfGlyphs(fallback).get(codePoint) : pdfGlyphs(key).get(0x3f);
  }
  return ((glyph?.width ?? 600) * size) / 1000;
}

function pdfTextWidth(text: string, bold: boolean, size: number): number {
  let width = 0;
  for (const character of text) width += pdfCharWidth(character.codePointAt(0)!, bold, size);
  return width;
}

/**
 * Wraps one rendered line to the page's text width using real glyph widths.
 * Counting characters instead overflowed the right margin on ordinary lines
 * (96 characters at body size is wider than the page) and left a long URL or
 * email — a single word — clipped off the page entirely, so such words are
 * hard-split across lines. Combining marks and joiners stay with the
 * character they modify rather than starting a line.
 */
function wrapLine(line: string, size: number, bold: boolean): string[] {
  if (pdfTextWidth(line, bold, size) <= PDF_TEXT_WIDTH) return [line];
  const indent = line.startsWith('- ') ? '  ' : '';
  const wrapped: string[] = [];
  let current = '';
  const placeWord = (word: string) => {
    // The first line keeps its own prefix (`- ` for a bullet); continuation
    // lines carry the hanging indent.
    let prefix = wrapped.length === 0 ? '' : indent;
    // Hard-split a word that cannot fit on a line of its own.
    while (pdfTextWidth(prefix + word, bold, size) > PDF_TEXT_WIDTH) {
      let chunk = prefix;
      let rest = '';
      for (const character of word) {
        if (
          rest === '' &&
          chunk.length > prefix.length &&
          pdfTextWidth(chunk + character, bold, size) > PDF_TEXT_WIDTH &&
          !/[\p{M}\u200d]/u.test(character)
        ) {
          rest = character;
        } else if (rest === '') {
          chunk += character;
        } else {
          rest += character;
        }
      }
      if (rest === '') break; // One unbreakable cluster wider than the page.
      wrapped.push(chunk);
      word = rest;
      prefix = indent;
    }
    current = prefix + word;
  };
  for (const word of line.split(' ')) {
    if (!current) {
      placeWord(word);
    } else if (pdfTextWidth(`${current} ${word}`, bold, size) <= PDF_TEXT_WIDTH) {
      current = `${current} ${word}`;
    } else {
      wrapped.push(current);
      current = '';
      placeWord(word);
    }
  }
  if (current) wrapped.push(current);
  return wrapped.length ? wrapped : [line];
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
    .flatMap((line, index) => {
      if (line === '') return [''];
      // Measure at the size/weight the layout below will render this line
      // with: the name larger and bold, section headings bold, body regular.
      const isName = index === 0;
      const isHeading = /^[A-Z][A-Z ]+$/.test(line) && line.length <= 20;
      return wrapLine(line, isName ? 17 : isHeading ? 11 : 10.5, isName || isHeading);
    });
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
  // Host-checked, not substring-matched: linkedin.com.evil.example and
  // evil.example/linkedin.com are not a LinkedIn profile link.
  const hasLinkedInLink = document.links.some((link) => {
    const candidate = link.url.trim();
    try {
      // Scheme and credentials count, not only the host:
      // "javascript://linkedin.com/…" and "https://user:pass@<linkedin-host>/…"
      // are not a recorded profile link. A bare host is read as https, and
      // backslash separators parse as the https URL a browser would open.
      const parsed = new URL(
        /^[a-z][a-z0-9+.-]*:/i.test(candidate) ? candidate : `https://${candidate}`,
      );
      const host = parsed.hostname.toLowerCase();
      return (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        !parsed.username &&
        !parsed.password &&
        (host === 'linkedin.com' || host.endsWith('.linkedin.com'))
      );
    } catch {
      return false;
    }
  });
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
  // Slice by code point so a summary ending near the bound cannot leave a
  // lone surrogate half of an astral character in the meta tags.
  const description = [...(document.summary || document.headline || title)].slice(0, 200).join('');
  const contact = contactEntries(document)
    .map((entry) =>
      entry.href
        ? `<a href="${escapeHtml(entry.href)}">${escapeHtml(entry.text)}</a>`
        : escapeHtml(entry.text),
    )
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

/**
 * Editor-state <-> structured resume document conversion for the resume
 * builder panel. The editor uses plain structured fields plus line-based
 * blocks for experience, education and projects (documented in the panel
 * hints); this module is the only place that knows that text format, and it
 * round-trips with `documentToEditorState` so a job-specific variant can be
 * loaded back into the editor without losing facts.
 */

export interface BuilderExperience {
  role: string;
  organization: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  current: boolean;
  bullets: string[];
}

export interface BuilderEducation {
  qualification: string;
  institution: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  details?: string;
}

export interface BuilderProject {
  name: string;
  link?: string;
  description?: string;
  bullets: string[];
}

/** The structured document the builder API accepts (mirrors the core schema). */
export interface BuilderDocument {
  fullName: string;
  headline?: string;
  email?: string;
  phone?: string;
  location?: string;
  links: { label: string; url: string }[];
  summary: string;
  skills: string[];
  experience: BuilderExperience[];
  education: BuilderEducation[];
  projects: BuilderProject[];
}

export interface BuilderEditorState {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  links: string;
  summary: string;
  skills: string;
  experience: string;
  education: string;
  projects: string;
}

export const emptyBuilderEditorState: BuilderEditorState = {
  fullName: '',
  headline: '',
  email: '',
  phone: '',
  location: '',
  links: '',
  summary: '',
  skills: '',
  experience: '',
  education: '',
  projects: '',
};

function blocks(text: string): string[][] {
  return text
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    )
    .filter((lines) => lines.length > 0);
}

function splitDates(value: string | undefined): {
  startDate?: string;
  endDate?: string;
  current: boolean;
} {
  if (!value) return { current: false };
  const [start, end] = value.split(/\s+[-–—]\s+/).map((part) => part.trim());
  if (end && /^(present|current|now)$/i.test(end))
    return { startDate: start || undefined, current: true };
  return { startDate: start || undefined, endDate: end || undefined, current: false };
}

function parseExperience(text: string): BuilderExperience[] {
  return blocks(text).flatMap((lines) => {
    const [role, organization, dates] = (lines[0] ?? '').split('|').map((part) => part.trim());
    if (!role || !organization) return [];
    return [
      {
        role,
        organization,
        ...splitDates(dates),
        bullets: lines
          .slice(1)
          .map((line) => line.replace(/^[-•*]\s*/, '').trim())
          .filter(Boolean),
      },
    ];
  });
}

function parseEducation(text: string): BuilderEducation[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      const [qualification, institution, dates] = line.split('|').map((part) => part.trim());
      if (!qualification || !institution) return [];
      const { startDate, endDate } = splitDates(dates);
      return [{ qualification, institution, startDate, endDate }];
    });
}

function parseProjects(text: string): BuilderProject[] {
  return blocks(text).map((lines) => {
    const bullets: string[] = [];
    const description: string[] = [];
    for (const line of lines.slice(1)) {
      if (/^[-•*]\s*/.test(line)) bullets.push(line.replace(/^[-•*]\s*/, '').trim());
      else description.push(line);
    }
    return {
      name: lines[0] ?? '',
      description: description.join(' ') || undefined,
      bullets: bullets.filter(Boolean),
    };
  });
}

const optional = (value: string) => value.trim() || undefined;

/** Builds the API document from editor fields; empty optional fields are omitted. */
export function editorStateToDocument(state: BuilderEditorState): BuilderDocument {
  return {
    fullName: state.fullName.trim(),
    headline: optional(state.headline),
    email: optional(state.email),
    phone: optional(state.phone),
    location: optional(state.location),
    links: state.links
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .flatMap((line) => {
        const [label, url] = line.split('|').map((part) => part.trim());
        return label && url && /^https?:\/\//i.test(url) ? [{ label, url }] : [];
      })
      .slice(0, 10),
    summary: state.summary.trim(),
    skills: state.skills
      .split(',')
      .map((skill) => skill.trim())
      .filter(Boolean),
    experience: parseExperience(state.experience),
    education: parseEducation(state.education),
    projects: parseProjects(state.projects),
  };
}

function formatDates(entry: { startDate?: string; endDate?: string; current?: boolean }): string {
  const end = entry.current ? 'Present' : entry.endDate;
  if (entry.startDate && end) return `${entry.startDate} - ${end}`;
  return entry.startDate ?? end ?? '';
}

/**
 * A computed builder result (ATS analysis, cover letter, job variant,
 * LinkedIn checklist, bullet suggestion) together with the
 * key of the exact inputs it was computed from. Editing any of those inputs
 * changes the current key, so the stored result stops being current and is
 * no longer shown as if it described the edited inputs; reverting to the
 * exact same inputs makes it current again, because it does describe them.
 */
export interface KeyedBuilderResult<T> {
  inputKey: string;
  result: T;
}

/** The stored result only while `inputKey` still matches what produced it. */
export function currentBuilderResult<T>(
  stored: KeyedBuilderResult<T> | null,
  inputKey: string,
): T | null {
  return stored?.inputKey === inputKey ? stored.result : null;
}

/**
 * Key of the inputs the ATS/keyword analysis is computed from: the document
 * and the job text, normalised exactly as the analyze request sends them
 * (job text trimmed, empty sent as absent), so edits that do not change the
 * request do not discard a still-valid analysis.
 */
export function builderAnalysisInputKey(document: BuilderDocument, jobText: string): string {
  return JSON.stringify({ document, jobText: jobText.trim() || undefined });
}

/**
 * Key of the inputs the cover letter is computed from: the document, role,
 * organization and job text, normalised exactly as the cover-letter request
 * sends them (each trimmed, empty organization/job text sent as absent).
 */
export function builderCoverLetterInputKey(
  document: BuilderDocument,
  inputs: { role: string; organization: string; jobText: string },
): string {
  return JSON.stringify({
    document,
    role: inputs.role.trim(),
    organization: inputs.organization.trim() || undefined,
    jobText: inputs.jobText.trim() || undefined,
  });
}

/**
 * Key of the inputs a job-specific variant is computed from: the document,
 * the job text and the template it is rendered with. Keying only to the
 * document left the previous job's highlighted/missing keywords, diff and
 * rendered HTML (and its Apply/PDF actions) on screen after the job text or
 * template changed. Job text is trimmed exactly as the variant request and
 * the API schema trim it.
 */
export function builderVariantInputKey(
  document: BuilderDocument,
  jobText: string,
  templateId: string,
): string {
  return JSON.stringify({ document, jobText: jobText.trim(), templateId });
}

/**
 * Key of the inputs the LinkedIn profile checklist is computed from: the
 * document alone. Without it, editing the resume after running the
 * checklist left ready/to-do items describing the previous document.
 */
export function builderLinkedinChecklistInputKey(document: BuilderDocument): string {
  return JSON.stringify({ document });
}

/**
 * Key of the bullet a wording suggestion was computed from, trimmed exactly
 * as the bullet-rewrite request sends it. Clearing the suggestion on edit
 * was not enough: editing while a request was in flight cleared nothing,
 * and the arriving suggestion then described the previous bullet.
 */
export function builderBulletRewriteInputKey(bullet: string): string {
  return JSON.stringify({ bullet: bullet.trim() });
}

/**
 * Key of the inputs the live preview is rendered from: the document and the
 * template. A failed render for the current key means the preview still on
 * screen may not match the latest edits, which the panel must say instead
 * of silently presenting the last good render as current.
 */
export function builderPreviewInputKey(document: BuilderDocument, templateId: string): string {
  return JSON.stringify({ document, templateId });
}

/** Serialises a document (e.g. a job-specific variant) back into editor fields. */
export function documentToEditorState(document: BuilderDocument): BuilderEditorState {
  return {
    fullName: document.fullName,
    headline: document.headline ?? '',
    email: document.email ?? '',
    phone: document.phone ?? '',
    location: document.location ?? '',
    links: document.links.map((link) => `${link.label} | ${link.url}`).join('\n'),
    summary: document.summary,
    skills: document.skills.join(', '),
    experience: document.experience
      .map((job) =>
        [
          [job.role, job.organization, formatDates(job)].filter(Boolean).join(' | '),
          ...job.bullets.map((bullet) => `- ${bullet}`),
        ].join('\n'),
      )
      .join('\n\n'),
    education: document.education
      .map((entry) =>
        [entry.qualification, entry.institution, formatDates(entry)].filter(Boolean).join(' | '),
      )
      .join('\n'),
    projects: document.projects
      .map((project) =>
        [
          project.name,
          ...(project.description ? [project.description] : []),
          ...project.bullets.map((bullet) => `- ${bullet}`),
        ].join('\n'),
      )
      .join('\n\n'),
  };
}

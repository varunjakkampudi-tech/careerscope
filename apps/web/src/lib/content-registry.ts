/**
 * Content registry and editorial workflow (16.11).
 *
 * Public content is code-reviewed today; this registry is the content model
 * an editor-facing CMS would sit on: every entry carries a slug, a version
 * and an editorial status, and only `published` entries are ever served.
 * Transitions are explicit (draft -> in_review -> published -> archived,
 * with a return to draft for rework) so nothing reaches readers by accident.
 * Validation refuses placeholder copy, duplicate slugs and missing metadata
 * before an entry can be published. These built-in guides stay
 * code-reviewed, and no author or date is claimed for any of them;
 * guides written in the database-backed editor (16.11) live beside this
 * registry, may not reuse these slugs, and reach readers only through
 * their published snapshot.
 */
import { resourceGuides, type ResourceGuide } from './resource-guides';

export const contentStatuses = ['draft', 'in_review', 'published', 'archived'] as const;
export type ContentStatus = (typeof contentStatuses)[number];

const contentTransitions: Record<ContentStatus, readonly ContentStatus[]> = {
  draft: ['in_review', 'archived'],
  in_review: ['published', 'draft'],
  published: ['archived', 'draft'],
  archived: ['draft'],
};

export function contentTransition(from: ContentStatus, to: ContentStatus): boolean {
  return contentTransitions[from].includes(to);
}

export interface ContentEntry {
  slug: string;
  status: ContentStatus;
  version: number;
  route: string;
}

const placeholderPattern = /\b(todo|tbd|lorem ipsum|placeholder|coming soon)\b/i;

export function validateContentEntry(
  entry: Pick<
    ResourceGuide,
    'slug' | 'metaTitle' | 'metaDescription' | 'sections' | 'status' | 'version'
  >,
): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.slug)) problems.push('slug must be kebab-case');
  if (!Number.isInteger(entry.version) || entry.version < 1)
    problems.push('version must be a positive integer');
  if (entry.metaTitle.trim().length < 10 || entry.metaTitle.trim().length > 70)
    problems.push('metaTitle must be 10-70 characters');
  if (entry.metaDescription.trim().length < 40 || entry.metaDescription.trim().length > 200)
    problems.push('metaDescription must be 40-200 characters');
  if (entry.sections.length === 0) problems.push('at least one section is required');
  for (const section of entry.sections) {
    if (!section.heading.trim()) problems.push('section heading must not be empty');
    if (section.paragraphs.length === 0 || section.paragraphs.some((text) => !text.trim()))
      problems.push('section paragraphs must not be empty');
  }
  const copy = [
    entry.metaTitle,
    entry.metaDescription,
    ...entry.sections.flatMap((section) => [section.heading, ...section.paragraphs]),
  ].join('\n');
  if (placeholderPattern.test(copy)) problems.push('placeholder copy must not be published');
  return problems;
}

export function contentRegistry(guides: readonly ResourceGuide[] = resourceGuides): ContentEntry[] {
  const slugs = new Set<string>();
  return guides.map((guide) => {
    if (slugs.has(guide.slug)) throw new Error(`Duplicate content slug: ${guide.slug}`);
    slugs.add(guide.slug);
    const problems = validateContentEntry(guide);
    if (guide.status === 'published' && problems.length > 0)
      throw new Error(`Published content ${guide.slug} is invalid: ${problems.join('; ')}`);
    return {
      slug: guide.slug,
      status: guide.status,
      version: guide.version,
      route: `/resources/${guide.slug}`,
    };
  });
}

export function publishedGuides(
  guides: readonly ResourceGuide[] = resourceGuides,
): ResourceGuide[] {
  contentRegistry(guides);
  return guides.filter((guide) => guide.status === 'published');
}

export interface ContentAdminSummaryEntry extends ContentEntry {
  /** Editorial states this entry may move to next, in transition order. */
  nextTransitions: readonly ContentStatus[];
  /** Validation problems for this entry; empty means it may be published. */
  problems: string[];
}

/**
 * Admin summary of the built-in registry (16.11): each entry with the
 * transitions allowed from its current status and its validation
 * problems, shown beside the database-backed editor. Duplicate slugs
 * and invalid published entries still throw,
 * exactly as `contentRegistry` does, so the view never lists content
 * the public routes would refuse to serve.
 */
export function contentAdminSummary(
  guides: readonly ResourceGuide[] = resourceGuides,
): ContentAdminSummaryEntry[] {
  const entries = contentRegistry(guides);
  return guides.map((guide, index) => ({
    ...entries[index]!,
    nextTransitions: contentTransitions[guide.status],
    problems: validateContentEntry(guide),
  }));
}

/** One editable section in the database-backed content editor (16.11). */
export interface ContentEditorSectionDraft {
  heading: string;
  body: string;
}

/** The full in-progress state of the content editor form (16.11). */
export interface ContentEditorFormDraft {
  slug: string;
  title: string;
  summary: string;
  metaTitle: string;
  metaDescription: string;
  sections: ContentEditorSectionDraft[];
}

/**
 * Unsaved editor forms keyed by target: an entry id for an existing
 * guide, or {@link NEW_CONTENT_DRAFT_KEY} for a guide being composed.
 * Switching targets stashes the form being left instead of discarding
 * it, so selecting another guide never wipes in-progress edits.
 */
export type ContentEditorDrafts = Readonly<Record<string, ContentEditorFormDraft>>;

/** Draft key for the not-yet-created guide; entry ids are never empty. */
export const NEW_CONTENT_DRAFT_KEY = '';

export function emptyContentEditorForm(): ContentEditorFormDraft {
  return {
    slug: '',
    title: '',
    summary: '',
    metaTitle: '',
    metaDescription: '',
    sections: [{ heading: '', body: '' }],
  };
}

function cloneContentEditorForm(form: ContentEditorFormDraft): ContentEditorFormDraft {
  return { ...form, sections: form.sections.map((section) => ({ ...section })) };
}

/**
 * Move the editor from one target to another without losing work.
 * The current form is stashed under its key (unless `stashCurrent` is
 * false, for an explicit cancel or a confirmed save, which discards
 * it), and the next form is the stashed draft for the next key when
 * one exists, otherwise `nextForm` (the stored entry, or a blank
 * form). Re-selecting the current target keeps the form untouched.
 */
export function switchContentEditorForm(args: {
  drafts: ContentEditorDrafts;
  currentKey: string;
  currentForm: ContentEditorFormDraft;
  nextKey: string;
  nextForm: ContentEditorFormDraft;
  stashCurrent?: boolean;
}): { drafts: ContentEditorDrafts; form: ContentEditorFormDraft } {
  const { drafts, currentKey, currentForm, nextKey, nextForm } = args;
  if (nextKey === currentKey) {
    if (args.stashCurrent !== false) return { drafts, form: currentForm };
    const next: Record<string, ContentEditorFormDraft> = { ...drafts };
    delete next[currentKey];
    return { drafts: next, form: cloneContentEditorForm(nextForm) };
  }
  const next: Record<string, ContentEditorFormDraft> = { ...drafts };
  if (args.stashCurrent === false) delete next[currentKey];
  else next[currentKey] = cloneContentEditorForm(currentForm);
  const restored = next[nextKey];
  if (restored) {
    delete next[nextKey];
    return { drafts: next, form: cloneContentEditorForm(restored) };
  }
  return { drafts: next, form: cloneContentEditorForm(nextForm) };
}

function contentEditorSectionsEqual(
  left: readonly ContentEditorSectionDraft[],
  right: readonly ContentEditorSectionDraft[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (section, index) =>
        section.heading === right[index]!.heading && section.body === right[index]!.body,
    )
  );
}

function contentEditorFormsEqual(
  left: ContentEditorFormDraft,
  right: ContentEditorFormDraft,
): boolean {
  return (
    left.slug === right.slug &&
    left.title === right.title &&
    left.summary === right.summary &&
    left.metaTitle === right.metaTitle &&
    left.metaDescription === right.metaDescription &&
    contentEditorSectionsEqual(left.sections, right.sections)
  );
}

/**
 * Settle the editor after the server confirms a save or create.
 * `submittedForm` is the snapshot taken when the save started and
 * `currentForm` is the live form, so keystrokes typed while the save
 * was in flight are never cleared by the success reset:
 *
 * - No edits since submit: the usual reset to the new-guide form,
 *   restoring a stashed composing draft when one exists.
 * - Editing an entry with edits since submit: stay on that entry with
 *   the live form untouched; those edits are still unsaved and the
 *   next save persists them. Clearing only the unchanged fields would
 *   corrupt the entry form they belong to.
 * - Creating with edits since submit: keep only the fields changed
 *   since submit (per section heading/body) and clear the rest, so
 *   the saved guide is not composed again by accident while the new
 *   typing survives.
 */
export function settleContentEditorFormAfterSave(args: {
  drafts: ContentEditorDrafts;
  currentKey: string;
  submittedForm: ContentEditorFormDraft;
  currentForm: ContentEditorFormDraft;
}): {
  drafts: ContentEditorDrafts;
  form: ContentEditorFormDraft;
  key: string;
  preservedEdits: boolean;
} {
  const { drafts, currentKey, submittedForm, currentForm } = args;
  if (contentEditorFormsEqual(submittedForm, currentForm)) {
    const switched = switchContentEditorForm({
      drafts,
      currentKey,
      currentForm,
      nextKey: NEW_CONTENT_DRAFT_KEY,
      nextForm: emptyContentEditorForm(),
      stashCurrent: false,
    });
    return {
      drafts: switched.drafts,
      form: switched.form,
      key: NEW_CONTENT_DRAFT_KEY,
      preservedEdits: false,
    };
  }
  if (currentKey !== NEW_CONTENT_DRAFT_KEY)
    return {
      drafts,
      form: cloneContentEditorForm(currentForm),
      key: currentKey,
      preservedEdits: true,
    };
  const cleared = emptyContentEditorForm();
  const keepChanged = (submitted: string, current: string) =>
    current === submitted ? '' : current;
  const sections = contentEditorSectionsEqual(submittedForm.sections, currentForm.sections)
    ? cleared.sections
    : currentForm.sections.map((section, index) => ({
        heading: keepChanged(submittedForm.sections[index]?.heading ?? '', section.heading),
        body: keepChanged(submittedForm.sections[index]?.body ?? '', section.body),
      }));
  return {
    drafts,
    form: {
      slug: keepChanged(submittedForm.slug, currentForm.slug),
      title: keepChanged(submittedForm.title, currentForm.title),
      summary: keepChanged(submittedForm.summary, currentForm.summary),
      metaTitle: keepChanged(submittedForm.metaTitle, currentForm.metaTitle),
      metaDescription: keepChanged(submittedForm.metaDescription, currentForm.metaDescription),
      sections: sections.length > 0 ? sections : cleared.sections,
    },
    key: NEW_CONTENT_DRAFT_KEY,
    preservedEdits: true,
  };
}

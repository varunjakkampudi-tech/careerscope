/**
 * Database-backed content management (16.11).
 *
 * An administrator writes a guide as a draft, sends it for review, and
 * publishes it. The working copy (title, summary, metadata, sections) is
 * never served publicly: publishing copies it into a separate published
 * snapshot, and only that snapshot is readable without signing in. Editing
 * a published guide therefore changes nothing a reader sees until the
 * revision is reviewed and published again, and archiving withdraws the
 * snapshot from public reads. Every create, edit and transition is audited
 * by the API in the same transaction; audit metadata carries slug and
 * state only, never the article text.
 *
 * The four built-in resource guides stay code-reviewed static pages with
 * their own canonical routes, so their slugs are reserved here: a CMS
 * entry can never shadow or duplicate a static guide.
 */

/** Editorial lifecycle of the working copy. */
export const contentEntryStatuses = ['draft', 'in_review', 'published', 'archived'] as const;
export type ContentEntryStatus = (typeof contentEntryStatuses)[number];

/**
 * Legal editorial transitions. A draft goes to review or is archived;
 * review either publishes or returns the entry to draft for rework; a
 * published entry may start a new revision (back to draft, while the
 * published snapshot stays live) or be archived (snapshot withdrawn);
 * an archived entry may return to draft.
 */
const contentEntryTransitions: Record<ContentEntryStatus, readonly ContentEntryStatus[]> = {
  draft: ['in_review', 'archived'],
  in_review: ['published', 'draft'],
  published: ['draft', 'archived'],
  archived: ['draft'],
};

/** Whether an entry may move from `from` to `to`. */
export function contentEntryTransition(from: ContentEntryStatus, to: ContentEntryStatus): boolean {
  return contentEntryTransitions[from].includes(to);
}

/** States an entry may move to next, in transition order. */
export function contentEntryNextStatuses(from: ContentEntryStatus): readonly ContentEntryStatus[] {
  return contentEntryTransitions[from];
}

/** Only a draft working copy may be edited; review and published copies are frozen. */
export function canEditContentEntry(status: ContentEntryStatus): boolean {
  return status === 'draft';
}

/** Slugs of the built-in static guides; CMS entries may not reuse them. */
export const reservedContentSlugs = [
  'how-matching-works',
  'tailoring-a-resume-honestly',
  'interview-preparation',
  'spotting-suspicious-job-listings',
] as const;

/** One article section: a heading, plain paragraphs and optional bullets. */
export interface ContentSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

/** The editable fields of a CMS guide (the working copy). */
export interface ContentEntryDraft {
  slug: string;
  title: string;
  summary: string;
  metaTitle: string;
  metaDescription: string;
  sections: ContentSection[];
}

/** Bounds mirrored by the database checks in `schema.ts`. */
export const contentEntryLimits = {
  slugMaxLength: 80,
  titleMaxLength: 160,
  summaryMaxLength: 400,
  metaTitleMinLength: 10,
  metaTitleMaxLength: 70,
  metaDescriptionMinLength: 40,
  metaDescriptionMaxLength: 200,
  maxSections: 20,
  headingMaxLength: 160,
  maxParagraphsPerSection: 20,
  paragraphMaxLength: 4000,
  maxBulletsPerSection: 20,
  bulletMaxLength: 500,
  /** Whole working copy, so one entry can never become an unbounded blob. */
  maxTotalCharacters: 60000,
} as const;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const placeholderPattern = /\b(todo|tbd|lorem ipsum|placeholder|coming soon)\b/i;

/**
 * Validation problems for a working copy; an empty list means it may be
 * sent for review and published. Drafts may be saved with problems so an
 * editor can keep unfinished work, but the review transition refuses
 * until this list is empty, so placeholder or incomplete copy can never
 * reach readers.
 */
export function validateContentEntryDraft(draft: ContentEntryDraft): string[] {
  const problems: string[] = [];
  if (!slugPattern.test(draft.slug) || draft.slug.length > contentEntryLimits.slugMaxLength)
    problems.push('slug must be kebab-case');
  if ((reservedContentSlugs as readonly string[]).includes(draft.slug))
    problems.push('slug is reserved for a built-in guide');
  const title = draft.title.trim();
  if (title.length < 3 || title.length > contentEntryLimits.titleMaxLength)
    problems.push('title must be 3-160 characters');
  const summary = draft.summary.trim();
  if (summary.length < 10 || summary.length > contentEntryLimits.summaryMaxLength)
    problems.push('summary must be 10-400 characters');
  if (
    draft.metaTitle.trim().length < contentEntryLimits.metaTitleMinLength ||
    draft.metaTitle.trim().length > contentEntryLimits.metaTitleMaxLength
  )
    problems.push('metaTitle must be 10-70 characters');
  if (
    draft.metaDescription.trim().length < contentEntryLimits.metaDescriptionMinLength ||
    draft.metaDescription.trim().length > contentEntryLimits.metaDescriptionMaxLength
  )
    problems.push('metaDescription must be 40-200 characters');
  if (draft.sections.length === 0 || draft.sections.length > contentEntryLimits.maxSections)
    problems.push('between 1 and 20 sections are required');
  let total = title.length + summary.length;
  for (const section of draft.sections) {
    const heading = section.heading.trim();
    if (!heading || heading.length > contentEntryLimits.headingMaxLength)
      problems.push('section heading must be 1-160 characters');
    if (
      section.paragraphs.length === 0 ||
      section.paragraphs.length > contentEntryLimits.maxParagraphsPerSection ||
      section.paragraphs.some(
        (text) => !text.trim() || text.trim().length > contentEntryLimits.paragraphMaxLength,
      )
    )
      problems.push('section paragraphs must be 1-20 non-empty paragraphs');
    if (
      section.bullets !== undefined &&
      (section.bullets.length > contentEntryLimits.maxBulletsPerSection ||
        section.bullets.some(
          (text) => !text.trim() || text.trim().length > contentEntryLimits.bulletMaxLength,
        ))
    )
      problems.push('section bullets must be at most 20 non-empty items');
    total +=
      heading.length +
      section.paragraphs.reduce((sum, text) => sum + text.length, 0) +
      (section.bullets ?? []).reduce((sum, text) => sum + text.length, 0);
  }
  if (total > contentEntryLimits.maxTotalCharacters) problems.push('entry is too long');
  const copy = [
    draft.title,
    draft.summary,
    draft.metaTitle,
    draft.metaDescription,
    ...draft.sections.flatMap((section) => [
      section.heading,
      ...section.paragraphs,
      ...(section.bullets ?? []),
    ]),
  ].join('\n');
  if (placeholderPattern.test(copy)) problems.push('placeholder copy must not be published');
  return [...new Set(problems)];
}

/**
 * Whether the published snapshot of an entry is publicly readable: a
 * snapshot must exist and the entry must not be archived. A draft or
 * in-review revision of a previously published guide keeps serving the
 * last published snapshot, so readers never see unfinished work.
 */
export function isContentSnapshotPublic(
  status: ContentEntryStatus,
  hasPublishedSnapshot: boolean,
): boolean {
  return hasPublishedSnapshot && status !== 'archived';
}

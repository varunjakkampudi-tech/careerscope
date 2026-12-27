import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  contentAdminSummary,
  contentRegistry,
  contentTransition,
  emptyContentEditorForm,
  NEW_CONTENT_DRAFT_KEY,
  publishedGuides,
  settleContentEditorFormAfterSave,
  switchContentEditorForm,
  validateContentEntry,
  type ContentEditorFormDraft,
} from './content-registry';
import { resourceGuides, type ResourceGuide } from './resource-guides';

describe('content registry (16.11)', () => {
  it('registers every guide as published, versioned and valid', () => {
    const entries = contentRegistry();
    assert.equal(entries.length, resourceGuides.length);
    for (const entry of entries) {
      assert.equal(entry.status, 'published');
      assert.ok(entry.version >= 1);
      assert.equal(entry.route, `/resources/${entry.slug}`);
    }
    assert.equal(publishedGuides().length, resourceGuides.length);
  });

  it('only serves published entries', () => {
    const draft: ResourceGuide = { ...resourceGuides[0]!, slug: 'draft-guide', status: 'draft' };
    assert.deepEqual(
      publishedGuides([draft, ...resourceGuides]).map((guide) => guide.slug),
      resourceGuides.map((guide) => guide.slug),
    );
  });

  it('enforces the editorial transition order', () => {
    assert.equal(contentTransition('draft', 'published'), false);
    assert.equal(contentTransition('draft', 'in_review'), true);
    assert.equal(contentTransition('in_review', 'published'), true);
    assert.equal(contentTransition('published', 'archived'), true);
    assert.equal(contentTransition('archived', 'published'), false);
  });

  it('summarises entries for the read-only admin registry view', () => {
    const summary = contentAdminSummary();
    assert.deepEqual(
      summary.map((entry) => entry.slug),
      contentRegistry().map((entry) => entry.slug),
    );
    for (const entry of summary) {
      assert.equal(entry.route, `/resources/${entry.slug}`);
      assert.deepEqual(entry.nextTransitions, ['archived', 'draft']);
      assert.deepEqual(entry.problems, []);
    }
  });

  it('shows allowed transitions and validation problems for unpublished entries', () => {
    const draft: ResourceGuide = {
      ...resourceGuides[0]!,
      slug: 'draft-guide',
      status: 'draft',
      metaDescription: 'TODO: write this description before publishing the guide page.',
    };
    const [entry] = contentAdminSummary([draft]);
    assert.equal(entry!.status, 'draft');
    assert.deepEqual(entry!.nextTransitions, ['in_review', 'archived']);
    assert.ok(entry!.problems.some((problem) => problem.includes('placeholder')));
    assert.throws(
      () => contentAdminSummary([{ ...draft, status: 'published' }]),
      /Published content draft-guide is invalid/,
    );
    assert.throws(() => contentAdminSummary([draft, draft]), /Duplicate/);
  });

  it('refuses placeholder copy and duplicate slugs', () => {
    const bad: ResourceGuide = {
      ...resourceGuides[0]!,
      metaDescription: 'TODO: write this description before publishing the guide page.',
    };
    assert.ok(validateContentEntry(bad).some((problem) => problem.includes('placeholder')));
    assert.throws(() => contentRegistry([resourceGuides[0]!, resourceGuides[0]!]), /Duplicate/);
    assert.throws(
      () => contentRegistry([{ ...bad, slug: 'bad-guide' }]),
      /Published content bad-guide is invalid/,
    );
  });
});

describe('content editor form drafts (16.11)', () => {
  const form = (title: string): ContentEditorFormDraft => ({
    ...emptyContentEditorForm(),
    slug: title.toLowerCase().replaceAll(' ', '-'),
    title,
    sections: [{ heading: 'Start', body: `Body of ${title}` }],
  });

  it('selecting another guide stashes in-progress edits and restores them on return', () => {
    const composing = form('New Guide');
    const toEntry = switchContentEditorForm({
      drafts: {},
      currentKey: NEW_CONTENT_DRAFT_KEY,
      currentForm: composing,
      nextKey: 'entry-1',
      nextForm: form('Stored Guide'),
    });
    assert.equal(toEntry.form.title, 'Stored Guide');
    // Editing the entry, then cancelling back, restores the new guide intact.
    const edited = { ...toEntry.form, title: 'Stored Guide Edited' };
    const back = switchContentEditorForm({
      drafts: toEntry.drafts,
      currentKey: 'entry-1',
      currentForm: edited,
      nextKey: NEW_CONTENT_DRAFT_KEY,
      nextForm: emptyContentEditorForm(),
      stashCurrent: false,
    });
    assert.deepEqual(back.form, composing);
    assert.deepEqual(back.drafts, {});
  });

  it('switching between guides keeps each unsaved draft separate', () => {
    const first = switchContentEditorForm({
      drafts: {},
      currentKey: 'entry-1',
      currentForm: form('First Edited'),
      nextKey: 'entry-2',
      nextForm: form('Second Stored'),
    });
    const second = switchContentEditorForm({
      drafts: first.drafts,
      currentKey: 'entry-2',
      currentForm: form('Second Edited'),
      nextKey: 'entry-1',
      nextForm: form('First Stored'),
    });
    assert.equal(second.form.title, 'First Edited');
    assert.equal(second.drafts['entry-2']!.title, 'Second Edited');
  });

  it('re-selecting the guide being edited does not reload over its edits', () => {
    const editing = form('Edited Title');
    const again = switchContentEditorForm({
      drafts: {},
      currentKey: 'entry-1',
      currentForm: editing,
      nextKey: 'entry-1',
      nextForm: form('Stored Title'),
    });
    assert.deepEqual(again.form, editing);
  });

  it('a confirmed save or create clears the form; discarding never resurrects it', () => {
    // Save of an edited entry returns to a blank new-guide form.
    const saved = switchContentEditorForm({
      drafts: {},
      currentKey: 'entry-1',
      currentForm: form('Saved Guide'),
      nextKey: NEW_CONTENT_DRAFT_KEY,
      nextForm: emptyContentEditorForm(),
      stashCurrent: false,
    });
    assert.deepEqual(saved.form, emptyContentEditorForm());
    assert.deepEqual(saved.drafts, {});
    // Create clears the composing form even though the key is unchanged.
    const created = switchContentEditorForm({
      drafts: {},
      currentKey: NEW_CONTENT_DRAFT_KEY,
      currentForm: form('Created Guide'),
      nextKey: NEW_CONTENT_DRAFT_KEY,
      nextForm: emptyContentEditorForm(),
      stashCurrent: false,
    });
    assert.deepEqual(created.form, emptyContentEditorForm());
  });

  it('stashed drafts are copies, not aliases of the live form', () => {
    const live = form('Live Guide');
    const switched = switchContentEditorForm({
      drafts: {},
      currentKey: NEW_CONTENT_DRAFT_KEY,
      currentForm: live,
      nextKey: 'entry-1',
      nextForm: form('Stored Guide'),
    });
    live.sections[0]!.body = 'mutated after stashing';
    assert.equal(switched.drafts[NEW_CONTENT_DRAFT_KEY]!.sections[0]!.body, 'Body of Live Guide');
  });
});

describe('content editor save settling (16.11)', () => {
  const form = (title: string): ContentEditorFormDraft => ({
    ...emptyContentEditorForm(),
    slug: title.toLowerCase().replaceAll(' ', '-'),
    title,
    summary: `Summary of ${title}`,
    sections: [{ heading: 'Start', body: `Body of ${title}` }],
  });

  it('a save with no edits since submit resets and restores a stashed composing draft', () => {
    const submitted = form('Saved Guide');
    const settled = settleContentEditorFormAfterSave({
      drafts: { [NEW_CONTENT_DRAFT_KEY]: form('Composing Guide') },
      currentKey: 'entry-1',
      submittedForm: submitted,
      currentForm: form('Saved Guide'),
    });
    assert.equal(settled.preservedEdits, false);
    assert.equal(settled.key, NEW_CONTENT_DRAFT_KEY);
    assert.equal(settled.form.title, 'Composing Guide');
    assert.deepEqual(settled.drafts, {});
  });

  it('keystrokes during an entry save stay on that entry, untouched', () => {
    const submitted = form('Saved Guide');
    const current = {
      ...form('Saved Guide'),
      title: 'Saved Guide, revised while saving',
      sections: [{ heading: 'Start', body: 'Body of Saved Guide, plus a new sentence.' }],
    };
    const settled = settleContentEditorFormAfterSave({
      drafts: { [NEW_CONTENT_DRAFT_KEY]: form('Composing Guide') },
      currentKey: 'entry-1',
      submittedForm: submitted,
      currentForm: current,
    });
    assert.equal(settled.preservedEdits, true);
    assert.equal(settled.key, 'entry-1');
    assert.deepEqual(settled.form, current);
    // The stashed composing draft is neither shown nor discarded.
    assert.equal(settled.drafts[NEW_CONTENT_DRAFT_KEY]!.title, 'Composing Guide');
    // The settled form is a copy, not an alias of the live form.
    current.sections[0]!.body = 'mutated after settling';
    assert.notEqual(settled.form.sections[0]!.body, 'mutated after settling');
  });

  it('keystrokes during a create keep only the fields changed since submit', () => {
    const submitted = form('Created Guide');
    const current: ContentEditorFormDraft = {
      ...form('Created Guide'),
      slug: 'next-guide',
      title: 'Created Guide',
      summary: 'Summary typed while creating',
      sections: [
        { heading: 'Start', body: 'Body typed while creating' },
        { heading: 'Added while creating', body: '' },
      ],
    };
    const settled = settleContentEditorFormAfterSave({
      drafts: {},
      currentKey: NEW_CONTENT_DRAFT_KEY,
      submittedForm: submitted,
      currentForm: current,
    });
    assert.equal(settled.preservedEdits, true);
    assert.equal(settled.key, NEW_CONTENT_DRAFT_KEY);
    assert.deepEqual(settled.form, {
      slug: 'next-guide',
      title: '',
      summary: 'Summary typed while creating',
      metaTitle: '',
      metaDescription: '',
      sections: [
        { heading: '', body: 'Body typed while creating' },
        { heading: 'Added while creating', body: '' },
      ],
    });
  });

  it('a create with no edits since submit clears the composing form', () => {
    const settled = settleContentEditorFormAfterSave({
      drafts: {},
      currentKey: NEW_CONTENT_DRAFT_KEY,
      submittedForm: form('Created Guide'),
      currentForm: form('Created Guide'),
    });
    assert.equal(settled.preservedEdits, false);
    assert.deepEqual(settled.form, emptyContentEditorForm());
  });

  it('edits typed and reverted during a save still reset', () => {
    const settled = settleContentEditorFormAfterSave({
      drafts: {},
      currentKey: 'entry-1',
      submittedForm: form('Saved Guide'),
      currentForm: form('Saved Guide'),
    });
    assert.equal(settled.preservedEdits, false);
    assert.deepEqual(settled.form, emptyContentEditorForm());
  });
});

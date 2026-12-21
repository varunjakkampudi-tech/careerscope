import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canEditContentEntry,
  contentEntryNextStatuses,
  contentEntryTransition,
  isContentSnapshotPublic,
  validateContentEntryDraft,
  type ContentEntryDraft,
} from './content-cms.js';

const valid: ContentEntryDraft = {
  slug: 'reading-a-job-description',
  title: 'Reading a job description',
  summary: 'How to read a job description and separate requirements from preferences.',
  metaTitle: 'Reading a job description well',
  metaDescription:
    'Read a job description carefully: separate real requirements from preferences and prepare honest evidence for each one.',
  sections: [
    {
      heading: 'Start with the responsibilities',
      paragraphs: ['The responsibilities describe the work you would actually do each week.'],
      bullets: ['Note repeated skills.', 'Check the experience level stated.'],
    },
  ],
};

test('editorial transitions follow draft, review, publish, archive', () => {
  assert.equal(contentEntryTransition('draft', 'in_review'), true);
  assert.equal(contentEntryTransition('draft', 'published'), false);
  assert.equal(contentEntryTransition('in_review', 'published'), true);
  assert.equal(contentEntryTransition('in_review', 'draft'), true);
  assert.equal(contentEntryTransition('published', 'draft'), true);
  assert.equal(contentEntryTransition('published', 'archived'), true);
  assert.equal(contentEntryTransition('archived', 'draft'), true);
  assert.equal(contentEntryTransition('archived', 'published'), false);
  assert.deepEqual(contentEntryNextStatuses('draft'), ['in_review', 'archived']);
  assert.equal(canEditContentEntry('draft'), true);
  assert.equal(canEditContentEntry('in_review'), false);
  assert.equal(canEditContentEntry('published'), false);
  assert.equal(canEditContentEntry('archived'), false);
});

test('a complete draft validates clean', () => {
  assert.deepEqual(validateContentEntryDraft(valid), []);
});

test('validation refuses reserved slugs, placeholder copy and missing metadata', () => {
  assert.ok(
    validateContentEntryDraft({ ...valid, slug: 'how-matching-works' }).some((problem) =>
      problem.includes('reserved'),
    ),
  );
  assert.ok(
    validateContentEntryDraft({ ...valid, slug: 'Not Kebab' }).some((problem) =>
      problem.includes('kebab'),
    ),
  );
  assert.ok(
    validateContentEntryDraft({
      ...valid,
      sections: [{ heading: 'Soon', paragraphs: ['Coming soon.'] }],
    }).some((problem) => problem.includes('placeholder')),
  );
  assert.ok(validateContentEntryDraft({ ...valid, metaTitle: 'Short' }).length > 0);
  assert.ok(validateContentEntryDraft({ ...valid, sections: [] }).length > 0);
  assert.ok(
    validateContentEntryDraft({
      ...valid,
      sections: [{ heading: '', paragraphs: ['Text.'] }],
    }).length > 0,
  );
});

test('only a non-archived published snapshot is public', () => {
  assert.equal(isContentSnapshotPublic('published', true), true);
  // A revision in draft or review keeps serving the last published snapshot.
  assert.equal(isContentSnapshotPublic('draft', true), true);
  assert.equal(isContentSnapshotPublic('in_review', true), true);
  assert.equal(isContentSnapshotPublic('archived', true), false);
  assert.equal(isContentSnapshotPublic('draft', false), false);
  assert.equal(isContentSnapshotPublic('published', false), false);
});

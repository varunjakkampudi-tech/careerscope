import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canEditContentEntry,
  contentEntryNextStatuses,
  contentEntryTransition,
  isContentSnapshotPublic,
  isScheduledContentDue,
  validateContentEntryDraft,
  validateContentSchedule,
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
  assert.equal(contentEntryTransition('in_review', 'scheduled'), true);
  assert.equal(contentEntryTransition('draft', 'scheduled'), false);
  assert.equal(contentEntryTransition('scheduled', 'published'), true);
  assert.equal(contentEntryTransition('scheduled', 'in_review'), true);
  assert.equal(contentEntryTransition('scheduled', 'archived'), true);
  assert.equal(contentEntryTransition('scheduled', 'draft'), false);
  assert.deepEqual(contentEntryNextStatuses('draft'), ['in_review', 'archived']);
  assert.deepEqual(contentEntryNextStatuses('in_review'), ['published', 'scheduled', 'draft']);
  assert.equal(canEditContentEntry('draft'), true);
  assert.equal(canEditContentEntry('in_review'), false);
  assert.equal(canEditContentEntry('scheduled'), false);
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

test('a schedule must be in the future and within 366 days', () => {
  const now = new Date('2026-12-24T00:00:00Z');
  assert.equal(validateContentSchedule(new Date('2026-12-25T00:00:00Z'), now), null);
  assert.ok(validateContentSchedule(now, now)?.includes('future'));
  assert.ok(validateContentSchedule(new Date('2026-12-23T00:00:00Z'), now)?.includes('future'));
  assert.ok(validateContentSchedule(new Date('2028-01-01T00:00:00Z'), now)?.includes('366'));
  assert.ok(validateContentSchedule(new Date('not a date'), now)?.includes('valid'));
  assert.equal(isScheduledContentDue(new Date('2026-12-24T00:00:00Z'), now), true);
  assert.equal(isScheduledContentDue(new Date('2026-12-24T00:00:01Z'), now), false);
  assert.equal(isScheduledContentDue(null, now), false);
});

test('only a non-archived published snapshot is public', () => {
  assert.equal(isContentSnapshotPublic('published', true, false), true);
  // A revision in draft or review keeps serving the last published snapshot.
  assert.equal(isContentSnapshotPublic('draft', true, false), true);
  assert.equal(isContentSnapshotPublic('in_review', true, false), true);
  // Scheduling a revision keeps the live snapshot public until due.
  assert.equal(isContentSnapshotPublic('scheduled', true, false), true);
  assert.equal(isContentSnapshotPublic('archived', true, true), false);
  assert.equal(isContentSnapshotPublic('draft', false, false), false);
  assert.equal(isContentSnapshotPublic('published', false, false), false);
});

test('a withdrawn snapshot stays private until explicitly republished', () => {
  // Archiving withdraws the snapshot; returning the archived entry to
  // draft (and on through review or a pending schedule) must not make
  // the previously published snapshot public again.
  assert.equal(isContentSnapshotPublic('draft', true, true), false);
  assert.equal(isContentSnapshotPublic('in_review', true, true), false);
  assert.equal(isContentSnapshotPublic('scheduled', true, true), false);
  assert.equal(isContentSnapshotPublic('archived', true, true), false);
  // Explicit republication clears the withdrawal.
  assert.equal(isContentSnapshotPublic('published', true, false), true);
});

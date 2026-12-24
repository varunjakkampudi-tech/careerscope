import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  contentAdminSummary,
  contentRegistry,
  contentTransition,
  publishedGuides,
  validateContentEntry,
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

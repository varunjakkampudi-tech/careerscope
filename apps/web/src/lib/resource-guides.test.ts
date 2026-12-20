import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { publicRoutes } from './public-routes';
import { resourceGuideBySlug, resourceGuideRoute, resourceGuides } from './resource-guides';

describe('resource guides (18.06)', () => {
  it('publishes four real guides, each a canonical public route', () => {
    assert.equal(resourceGuides.length, 4);
    assert.equal(new Set(resourceGuides.map((guide) => guide.slug)).size, 4);
    for (const guide of resourceGuides) {
      assert.ok(
        (publicRoutes as readonly string[]).includes(resourceGuideRoute(guide)),
        resourceGuideRoute(guide),
      );
      assert.equal(resourceGuideBySlug(guide.slug), guide);
      assert.ok(guide.metaTitle.length > 0);
      assert.ok(guide.metaDescription.length > 40);
    }
    assert.equal(resourceGuideBySlug('does-not-exist'), undefined);
  });

  it('every guide has substantive sections and claims no author or date', () => {
    for (const guide of resourceGuides) {
      assert.ok(guide.sections.length >= 3, guide.slug);
      const words = guide.sections
        .flatMap((section) => [section.heading, ...section.paragraphs, ...(section.bullets ?? [])])
        .join(' ')
        .split(/\s+/).length;
      assert.ok(words >= 250, `${guide.slug}: ${words} words`);
      const text = JSON.stringify(guide);
      assert.doesNotMatch(text, /\b(author|published on|updated on)\b/i, guide.slug);
      assert.doesNotMatch(text, /\b\d+(\.\d+)?%\s+of\b/i, guide.slug);
    }
  });

  it('states the product rules truthfully', () => {
    const matching = resourceGuideBySlug('how-matching-works');
    assert.match(JSON.stringify(matching), /never applies/);
    const resume = resourceGuideBySlug('tailoring-a-resume-honestly');
    assert.match(JSON.stringify(resume), /does not write new experience/);
    const suspicious = resourceGuideBySlug('spotting-suspicious-job-listings');
    assert.match(JSON.stringify(suspicious), /does not charge you to apply/);
  });
});

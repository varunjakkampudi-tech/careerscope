import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { publicOgImage, publicRoutes, publicSocialMetadata, publicUrl } from './public-routes';

describe('public routes', () => {
  it('are unique, absolute-path and canonical on the product domain', () => {
    assert.equal(new Set(publicRoutes).size, publicRoutes.length);
    for (const route of publicRoutes) {
      assert.match(route, /^\/[a-z-]+(\/[a-z-]+)?$/);
      assert.equal(publicUrl(route), `https://careerscope.tech${route}`);
    }
  });
  it('never expose workspace or legal-draft routes publicly', () => {
    for (const route of publicRoutes) {
      assert.doesNotMatch(route, /dashboard|jobs|settings|terms|privacy/);
    }
  });
  it('syncs Open Graph and Twitter cards with the same claim and image', () => {
    assert.equal(publicOgImage.url, 'https://careerscope.tech/brand/logo-full.png');
    const social = publicSocialMetadata('Features | CareerScope', 'Truthful summary.', '/features');
    assert.equal(social.openGraph.title, social.twitter.title);
    assert.equal(social.openGraph.description, social.twitter.description);
    assert.equal(social.openGraph.url, 'https://careerscope.tech/features');
    assert.equal(social.openGraph.images[0]?.url, social.twitter.images[0]);
    assert.equal(social.twitter.card, 'summary_large_image');
    const article = publicSocialMetadata(
      'Guide | CareerScope',
      'Truthful summary.',
      '/resources/interview-preparation',
      'article',
    );
    assert.equal(article.openGraph.type, 'article');
  });
});

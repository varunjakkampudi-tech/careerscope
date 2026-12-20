import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { publicRoutes, publicUrl } from './public-routes';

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
});

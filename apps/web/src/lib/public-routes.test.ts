import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  publicLogoImage,
  publicOgImage,
  publicPageMetadata,
  publicRoutes,
  publicSocialMetadata,
  publicUrl,
} from './public-routes';
import robots from '../app/robots';
import sitemap from '../app/sitemap';

describe('public routes', () => {
  it('are unique, absolute-path and canonical on the product domain', () => {
    assert.equal(new Set(publicRoutes).size, publicRoutes.length);
    for (const route of publicRoutes) {
      assert.match(route, /^(\/|\/[a-z-]+(\/[a-z-]+)?)$/);
      assert.equal(publicUrl(route), `https://careerscope.tech${route}`);
    }
  });
  it('never expose workspace or legal-draft routes publicly', () => {
    for (const route of publicRoutes) {
      assert.doesNotMatch(route, /dashboard|jobs|settings|terms|privacy/);
    }
  });
  it('syncs Open Graph and Twitter cards with the same claim and image', () => {
    assert.equal(publicOgImage.url, 'https://careerscope.tech/brand/og-image.png');
    assert.equal(publicOgImage.width, 1200);
    assert.equal(publicOgImage.height, 630);
    const social = publicSocialMetadata('Features | CareerScope', 'Truthful summary.', '/features');
    assert.equal(social.openGraph.title, social.twitter.title);
    assert.equal(social.openGraph.description, social.twitter.description);
    assert.equal(social.openGraph.url, 'https://careerscope.tech/features');
    assert.equal(social.openGraph.images[0]?.url, social.twitter.images[0]?.url);
    assert.equal(social.twitter.images[0]?.alt, publicOgImage.alt);
    assert.ok(publicOgImage.alt.length > 'CareerScope'.length);
    assert.equal(social.openGraph.locale, 'en_IN');
    assert.equal(social.twitter.card, 'summary_large_image');
    const article = publicSocialMetadata(
      'Guide | CareerScope',
      'Truthful summary.',
      '/resources/interview-preparation',
      'article',
    );
    assert.equal(article.openGraph.type, 'article');
  });
  it('keeps the workspace disallowed while brand assets and the favicon stay crawlable', () => {
    const rules = robots().rules;
    const rule = Array.isArray(rules) ? rules[0] : rules;
    assert.equal(rule?.disallow, '/');
    assert.ok(Array.isArray(rule?.allow));
    for (const route of publicRoutes)
      assert.ok(rule.allow.includes(route === '/' ? '/$' : route), route);
    // Exact-root allow only: sign-in and the workspace stay disallowed.
    assert.ok(!rule.allow.includes('/'));
    assert.ok(!rule.allow.includes('/sign-in'));
    assert.equal(publicUrl('/'), 'https://careerscope.tech/');
    assert.ok(rule.allow.includes('/brand/'));
    assert.ok(rule.allow.includes('/icon.svg'));
    assert.ok(rule.allow.includes('/sitemap.xml'));
    assert.ok(rule.allow.includes('/robots.txt'));
    assert.equal(robots().sitemap, 'https://careerscope.tech/sitemap.xml');
  });
  it('lists only public routes in the sitemap, guides below the main pages', () => {
    const entries = sitemap();
    assert.deepEqual(
      entries.map((entry) => entry.url),
      publicRoutes.map((route) => publicUrl(route)),
    );
    const priority = (suffix: string) =>
      entries.find((entry) => entry.url.endsWith(suffix))?.priority ?? 0;
    assert.equal(entries[0]?.url, 'https://careerscope.tech/');
    assert.equal(entries[0]?.priority, 1.0);
    assert.ok(priority('/features') > priority('/resources/interview-preparation'));
    assert.ok(priority('/resources') > priority('/contact'));
    for (const entry of entries) assert.equal(entry.lastModified, undefined);
    // Static guides/trust pages claim no monthly freshness; the landing
    // page alone carries the brand image entry.
    const frequency = (suffix: string) =>
      entries.find((entry) => entry.url.endsWith(suffix))?.changeFrequency;
    assert.equal(frequency('/resources/interview-preparation'), 'yearly');
    assert.equal(frequency('/contact'), 'yearly');
    assert.equal(entries[0]?.changeFrequency, 'monthly');
    assert.deepEqual(entries[0]?.images, [publicOgImage.url]);
    assert.ok(entries.slice(1).every((entry) => entry.images === undefined));
  });
  it('builds complete page metadata from one title/description pair', () => {
    const metadata = publicPageMetadata(
      'Features | CareerScope',
      'Truthful summary. Registration is not open yet.',
      '/features',
    );
    assert.equal(metadata.alternates.canonical, 'https://careerscope.tech/features');
    assert.equal(metadata.openGraph.title, metadata.title);
    assert.equal(metadata.twitter.description, metadata.description);
    assert.deepEqual(metadata.robots, { index: true, follow: true });
  });
  it('every public page uses the shared metadata helper with unique, honest copy', () => {
    // Source-level contract: importing the page modules would pull the
    // client shell into a unit test, so the metadata call is checked in
    // the file that declares it.
    const pageFiles: Record<string, string> = {
      '/': '../app/page.tsx',
      '/features': '../app/features/page.tsx',
      '/how-it-works': '../app/how-it-works/page.tsx',
      '/about': '../app/about/page.tsx',
      '/contact': '../app/contact/page.tsx',
      '/grievance': '../app/grievance/page.tsx',
      '/resources': '../app/resources/page.tsx',
    };
    const titles = new Set<string>();
    for (const [route, file] of Object.entries(pageFiles)) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      const call = source.match(
        /publicPageMetadata\(\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',?\s*\)/,
      );
      assert.ok(call, `${route}: metadata must come from publicPageMetadata`);
      const [, title, description, declaredRoute] = call;
      assert.equal(declaredRoute, route);
      assert.ok(title && !titles.has(title), `${route}: duplicate title`);
      titles.add(title as string);
      assert.ok((description as string).length >= 70, `${route}: description too thin`);
      assert.ok((description as string).length <= 200, `${route}: description too long`);
      // No ranking, placement, pricing or sign-up claim in search copy.
      assert.doesNotMatch(
        `${title} ${description}`,
        /#1|best|guarantee|sign up|get started free|free forever/i,
        route,
      );
    }
    // Product pages state registration is closed; trust/resource pages
    // describe their own content instead of repeating the claim.
    for (const route of ['/', '/features', '/how-it-works', '/about']) {
      const source = readFileSync(new URL(pageFiles[route] as string, import.meta.url), 'utf8');
      assert.match(source, /Registration is not open yet\./, route);
    }
  });
  it('pins the publisher logo and header mark to the shipped brand assets', () => {
    // Structured-data logo: one exported source, dimensions matching the PNG.
    assert.equal(publicLogoImage.url, 'https://careerscope.tech/brand/logo-full.png');
    assert.equal(publicLogoImage.width, 1096);
    assert.equal(publicLogoImage.height, 256);
    const logo = Buffer.from(
      readFileSync(
        new URL('../../public/brand/logo-full.png.b64', import.meta.url),
        'utf8',
      ).replace(/\s+/g, ''),
      'base64',
    );
    assert.equal(logo.readUInt32BE(16), publicLogoImage.width);
    assert.equal(logo.readUInt32BE(20), publicLogoImage.height);
    // Every structured-data publisher reads the same export, never a
    // hand-copied filename that can drift from the asset on disk.
    for (const file of [
      '../components/public-page.tsx',
      '../components/public-landing.tsx',
      '../components/resource-guides.tsx',
    ]) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      assert.match(source, /logo: publicLogoImage\.url/, file);
      assert.doesNotMatch(source, /brand\/logo-/, file);
    }
    // Header/sidebar mark: the transparent icon beside the text wordmark,
    // decorative (empty alt) because the name is real text next to it.
    const mark = Buffer.from(
      readFileSync(
        new URL('../../public/brand/logo-icon-transparent.png.b64', import.meta.url),
        'utf8',
      ).replace(/\s+/g, ''),
      'base64',
    );
    assert.equal(mark.readUInt32BE(16), 512);
    assert.equal(mark.readUInt32BE(20), 512);
    const brandLogo = readFileSync(
      new URL('../components/brand-logo.tsx', import.meta.url),
      'utf8',
    );
    assert.match(brandLogo, /cs-brand-icon/);
    assert.match(brandLogo, /aria-hidden="true"/);
    // Root metadata reuses the shared OG image instead of a second copy.
    const layout = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
    assert.match(layout, /images: \[publicOgImage\]/);
    assert.doesNotMatch(layout, /brand\/og-image\.png/);
  });
  it('labels every public chrome nav landmark for assistive tech', () => {
    // Source-level contract, as above: the header nav and each footer
    // column nav are sibling landmarks, so each needs its own
    // catalogue-backed aria-label to be distinguishable.
    const chrome = readFileSync(
      new URL('../components/public-chrome.tsx', import.meta.url),
      'utf8',
    );
    const navs = chrome.match(/<nav\b[^>]*>/g) ?? [];
    assert.equal(navs.length, 2, 'header nav plus footer column nav template');
    for (const nav of navs) assert.match(nav, /aria-label=\{t\(/, nav);
    assert.match(chrome, /<nav aria-label=\{t\('publicPrimaryNav'\)\}>/);
  });
  it('ships a real 1200x630 OG asset and caches brand assets for crawlers', () => {
    const png = Buffer.from(
      readFileSync(new URL('../../public/brand/og-image.png.b64', import.meta.url), 'utf8').replace(
        /\s+/g,
        '',
      ),
      'base64',
    );
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
    const config = readFileSync(new URL('../../next.config.ts', import.meta.url), 'utf8');
    const brandRule = config.indexOf("source: '/brand/:path*'");
    assert.ok(brandRule > config.indexOf("'no-store'"), 'brand cache rule must follow no-store');
    assert.match(config, /max-age=86400/);
  });
});

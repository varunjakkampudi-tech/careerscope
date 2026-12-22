import type { MetadataRoute } from 'next';
import { PUBLIC_ORIGIN, publicRoutes } from '../lib/public-routes';

export const dynamic = 'force-static';

/** Public pages may be indexed; every workspace/auth route stays disallowed (18.10/18.11). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        // Brand assets and the favicon stay crawlable so search results
        // and shared links can show them; everything else outside the
        // public pages (sign-in and the whole workspace) is disallowed.
        // The root landing is allowed as '/$' (exact root only) so the
        // workspace below it stays disallowed; '/sign-in' is never allowed.
        allow: [
          ...publicRoutes.map((route) => (route === '/' ? '/$' : route)),
          '/brand/',
          '/icon.svg',
          '/sitemap.xml',
          '/robots.txt',
        ],
        disallow: '/',
      },
    ],
    sitemap: `${PUBLIC_ORIGIN}/sitemap.xml`,
  };
}

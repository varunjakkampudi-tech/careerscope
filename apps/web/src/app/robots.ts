import type { MetadataRoute } from 'next';
import { PUBLIC_ORIGIN, publicRoutes } from '@/lib/public-routes';

export const dynamic = 'force-static';

/** Public pages may be indexed; every workspace/auth route stays disallowed (18.10/18.11). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: [...publicRoutes], disallow: '/' }],
    sitemap: `${PUBLIC_ORIGIN}/sitemap.xml`,
  };
}

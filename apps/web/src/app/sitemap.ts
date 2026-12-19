import type { MetadataRoute } from 'next';
import { publicRoutes, publicUrl } from '@/lib/public-routes';

export const dynamic = 'force-static';

/** Only public pages are listed; the private workspace is never in the sitemap (18.11). */
export default function sitemap(): MetadataRoute.Sitemap {
  return publicRoutes.map((route) => ({
    url: publicUrl(route),
    changeFrequency: 'monthly',
    priority: route === '/features' ? 0.9 : 0.7,
  }));
}

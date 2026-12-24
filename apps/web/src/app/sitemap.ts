import type { MetadataRoute } from 'next';
import { publicOgImage, publicRoutes, publicUrl } from '../lib/public-routes';

export const dynamic = 'force-static';

/** Only public pages are listed; the private workspace is never in the sitemap (18.11). */
export default function sitemap(): MetadataRoute.Sitemap {
  return publicRoutes.map((route) => ({
    url: publicUrl(route),
    // Static guides and trust pages change rarely; claiming a monthly
    // cadence for them would be a freshness claim nothing backs.
    changeFrequency:
      route.startsWith('/resources/') || route === '/contact' || route === '/grievance'
        ? 'yearly'
        : 'monthly',
    priority:
      route === '/'
        ? 1.0
        : route === '/features' || route === '/how-it-works'
          ? 0.9
          : route === '/contact' || route === '/grievance'
            ? 0.5
            : route.startsWith('/resources/')
              ? 0.6
              : route === '/resources'
                ? 0.8
                : 0.7,
    // The one real brand image, on the landing page only: repeating the
    // same image entry on every route adds no image-search information.
    ...(route === '/' ? { images: [publicOgImage.url] } : {}),
  }));
}

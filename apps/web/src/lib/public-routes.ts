/** Public, indexable CareerScope pages (Stage 18). Workspace routes stay private/noindex. */
export const PUBLIC_ORIGIN = 'https://careerscope.tech';
export const publicRoutes = [
  '/',
  '/features',
  '/how-it-works',
  '/about',
  '/contact',
  '/grievance',
  '/resources',
  '/resources/how-matching-works',
  '/resources/tailoring-a-resume-honestly',
  '/resources/interview-preparation',
  '/resources/spotting-suspicious-job-listings',
] as const;
export type PublicRoute = (typeof publicRoutes)[number];
export function publicUrl(route: PublicRoute): string {
  return `${PUBLIC_ORIGIN}${route}`;
}

/** Brand image shared by every public page's Open Graph / Twitter card. */
export const publicOgImage = {
  url: `${PUBLIC_ORIGIN}/brand/og-image.png`,
  width: 1200,
  height: 630,
  alt: 'CareerScope — your private workspace for a calmer job search',
} as const;

/**
 * Publisher logo for structured data (WebSite/Article schema). Single
 * source for the filename so schema, metadata and the brand asset on
 * disk can never drift apart; dimensions match the shipped PNG.
 */
export const publicLogoImage = {
  url: `${PUBLIC_ORIGIN}/brand/logo-full.png`,
  width: 1096,
  height: 256,
  alt: 'CareerScope',
} as const;

/**
 * Synced Open Graph + Twitter metadata for a public page: same title,
 * description, canonical URL and brand image on both cards, so a shared
 * link never renders a different claim per platform.
 */
export function publicSocialMetadata(
  title: string,
  description: string,
  route: PublicRoute,
  type: 'website' | 'article' = 'website',
) {
  return {
    openGraph: {
      title,
      description,
      url: publicUrl(route),
      siteName: 'CareerScope',
      // The metadata copy is English (India) even though the interface
      // also offers Telugu and Hindi at the same URL, so no alternate
      // language URLs are claimed.
      locale: 'en_IN',
      type,
      images: [publicOgImage],
    },
    twitter: {
      card: 'summary_large_image' as const,
      title,
      description,
      images: [{ url: publicOgImage.url, alt: publicOgImage.alt }],
    },
  };
}

/**
 * Complete metadata for one public page from a single title/description
 * pair: canonical, synced Open Graph/Twitter cards and index/follow can
 * never drift apart because a page repeated the copy in three places.
 * Product pages must keep the registration-closed sentence in their
 * description while registration is closed; the public-routes test
 * enforces that against every page file.
 */
export function publicPageMetadata(
  title: string,
  description: string,
  route: PublicRoute,
  type: 'website' | 'article' = 'website',
) {
  return {
    title,
    description,
    alternates: { canonical: publicUrl(route) },
    ...publicSocialMetadata(title, description, route, type),
    robots: { index: true, follow: true },
  };
}

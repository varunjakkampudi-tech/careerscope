/** Public, indexable CareerScope pages (Stage 18). Workspace routes stay private/noindex. */
export const PUBLIC_ORIGIN = 'https://careerscope.tech';
export const publicRoutes = [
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
  url: `${PUBLIC_ORIGIN}/brand/logo-full.png`,
  width: 480,
  height: 480,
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
      type,
      images: [publicOgImage],
    },
    twitter: {
      card: 'summary_large_image' as const,
      title,
      description,
      images: [publicOgImage.url],
    },
  };
}

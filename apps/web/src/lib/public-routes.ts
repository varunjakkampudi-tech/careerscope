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

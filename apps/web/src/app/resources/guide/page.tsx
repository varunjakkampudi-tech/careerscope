import type { Metadata } from 'next';
import { PublishedGuideView } from '@/components/resource-guides';
import { publicUrl } from '@/lib/public-routes';

/**
 * Shell for guides published from the content editor. The guide text is
 * read from the published-snapshot endpoint, so this page itself carries
 * no article copy and stays out of search indexes; the built-in guides
 * keep their own canonical article routes.
 */
export const metadata: Metadata = {
  title: 'Resources | CareerScope',
  description: 'CareerScope guides on resumes, matching and interview preparation.',
  alternates: { canonical: publicUrl('/resources') },
  robots: { index: false, follow: true },
};

export default function Page() {
  return <PublishedGuideView />;
}

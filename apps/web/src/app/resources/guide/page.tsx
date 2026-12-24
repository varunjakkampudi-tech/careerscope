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
  title: 'Job search resources: resume, interview and matching guides | CareerScope',
  description:
    'Practical CareerScope guides on resume tailoring and ATS keywords, interview preparation, how job matching works, and spotting suspicious job listings and job scams.',
  alternates: { canonical: publicUrl('/resources') },
  robots: { index: false, follow: true },
};

export default function Page() {
  return <PublishedGuideView />;
}

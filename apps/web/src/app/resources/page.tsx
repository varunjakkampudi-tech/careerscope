import type { Metadata } from 'next';
import { ResourcesIndex } from '@/components/resource-guides';
import { publicSocialMetadata, publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'Resources | CareerScope',
  description: 'CareerScope guides on resumes, matching and interview preparation.',
  alternates: { canonical: publicUrl('/resources') },
  ...publicSocialMetadata(
    'Resources | CareerScope',
    'CareerScope guides on resumes, matching and interview preparation.',
    '/resources',
  ),
  robots: { index: true, follow: true },
};

export default function Page() {
  return <ResourcesIndex />;
}

import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'Resources | CareerScope',
  description: 'CareerScope guides on resumes, matching and interview preparation.',
  alternates: { canonical: publicUrl('/resources') },
  openGraph: {
    title: 'Resources | CareerScope',
    description: 'CareerScope guides on resumes, matching and interview preparation.',
    url: publicUrl('/resources'),
    type: 'website',
  },
  robots: { index: true, follow: true },
};

export default function Page() {
  return <PublicPage titleKey="publicResources" bodyKey="publicResourcesBody" />;
}

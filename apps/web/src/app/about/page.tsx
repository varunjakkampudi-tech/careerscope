import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'About | CareerScope',
  description:
    'CareerScope is a candidate-controlled job discovery and application-tracking product.',
  alternates: { canonical: publicUrl('/about') },
  openGraph: {
    title: 'About | CareerScope',
    description:
      'CareerScope is a candidate-controlled job discovery and application-tracking product.',
    url: publicUrl('/about'),
    type: 'website',
  },
  robots: { index: true, follow: true },
};

export default function Page() {
  return <PublicPage titleKey="publicAbout" bodyKey="publicAboutBody" />;
}

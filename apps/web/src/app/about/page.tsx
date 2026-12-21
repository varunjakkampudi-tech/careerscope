import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicSocialMetadata, publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'About | CareerScope',
  description:
    'CareerScope is a candidate-controlled job discovery and application-tracking product.',
  alternates: { canonical: publicUrl('/about') },
  ...publicSocialMetadata(
    'About | CareerScope',
    'CareerScope is a candidate-controlled job discovery and application-tracking product.',
    '/about',
  ),
  robots: { index: true, follow: true },
};

export default function Page() {
  return <PublicPage titleKey="publicAbout" bodyKey="publicAboutBody" />;
}

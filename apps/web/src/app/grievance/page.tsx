import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'Grievance process | CareerScope',
  description: 'How to raise a problem with CareerScope and what happens next.',
  alternates: { canonical: publicUrl('/grievance') },
  openGraph: {
    title: 'Grievance process | CareerScope',
    description: 'How to raise a problem with CareerScope and what happens next.',
    url: publicUrl('/grievance'),
    type: 'website',
  },
  robots: { index: true, follow: true },
};

export default function Page() {
  return <PublicPage titleKey="publicGrievance" bodyKey="publicGrievanceBody" showContact />;
}

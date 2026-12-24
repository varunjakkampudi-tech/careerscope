import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicPageMetadata } from '@/lib/public-routes';

export const metadata: Metadata = publicPageMetadata(
  'Grievance process | CareerScope',
  'How to raise a problem with CareerScope by email, what acknowledgement and reference you receive, and what happens next.',
  '/grievance',
);

export default function Page() {
  return <PublicPage titleKey="publicGrievance" bodyKey="publicGrievanceBody" showContact />;
}

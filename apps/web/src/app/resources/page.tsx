import type { Metadata } from 'next';
import { ResourcesIndex } from '@/components/resource-guides';
import { publicPageMetadata } from '@/lib/public-routes';

export const metadata: Metadata = publicPageMetadata(
  'Job search resources: resume, interview and matching guides | CareerScope',
  'Practical CareerScope guides on resume tailoring and ATS keywords, interview preparation, how job matching works, and spotting suspicious job listings and job scams.',
  '/resources',
);

export default function Page() {
  return <ResourcesIndex />;
}

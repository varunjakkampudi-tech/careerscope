import type { Metadata } from 'next';
import { ClipboardList, FileText, ScanSearch } from 'lucide-react';
import PublicPage from '@/components/public-page';
import { publicPageMetadata } from '@/lib/public-routes';

export const metadata: Metadata = publicPageMetadata(
  'Job matching, application tracker and resume tools | CareerScope',
  'Inspectable job matching, a candidate-controlled application tracker, a resume builder with ATS checks, interview preparation and skill-gap planning. Registration is not open yet.',
  '/features',
);

export default function Page() {
  return (
    <PublicPage
      currentPath="/features"
      titleKey="publicFeatures"
      bodyKey="publicHeroBody"
      cards={[
        {
          titleKey: 'publicFeature1Title',
          bodyKey: 'publicFeature1Body',
          icon: <ScanSearch size={20} />,
        },
        {
          titleKey: 'publicFeature2Title',
          bodyKey: 'publicFeature2Body',
          icon: <ClipboardList size={20} />,
        },
        {
          titleKey: 'publicFeature3Title',
          bodyKey: 'publicFeature3Body',
          icon: <FileText size={20} />,
        },
      ]}
    />
  );
}

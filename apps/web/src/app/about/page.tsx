import type { Metadata } from 'next';
import { ClipboardList, FileText, ScanSearch } from 'lucide-react';
import PublicPage from '@/components/public-page';
import { publicPageMetadata } from '@/lib/public-routes';

export const metadata: Metadata = publicPageMetadata(
  'About CareerScope | Candidate-controlled job search',
  'CareerScope is a candidate-controlled job discovery and application-tracking product: inspectable matching, resume tools without invention, and no auto-apply. Registration is not open yet.',
  '/about',
);

export default function Page() {
  return (
    <PublicPage
      titleKey="publicAbout"
      bodyKey="publicAboutBody"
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

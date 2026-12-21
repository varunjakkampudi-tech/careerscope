import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicSocialMetadata, publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'Features | CareerScope',
  description:
    'What CareerScope does for candidates — inspectable matching, candidate-controlled applications, networking contacts, a career map, ATS checks, resume templates, a LinkedIn checklist, a portfolio page and salary/equity shown only where the source discloses it — without invention.',
  alternates: { canonical: publicUrl('/features') },
  ...publicSocialMetadata(
    'Features | CareerScope',
    'What CareerScope does for candidates — inspectable matching, candidate-controlled applications, networking contacts, a career map, ATS checks, resume templates, a LinkedIn checklist, a portfolio page and salary/equity shown only where the source discloses it — without invention.',
    '/features',
  ),
  robots: { index: true, follow: true },
};

export default function Page() {
  return (
    <PublicPage
      titleKey="publicFeatures"
      bodyKey="publicHeroBody"
      cards={[
        { titleKey: 'publicFeature1Title', bodyKey: 'publicFeature1Body' },
        { titleKey: 'publicFeature2Title', bodyKey: 'publicFeature2Body' },
        { titleKey: 'publicFeature3Title', bodyKey: 'publicFeature3Body' },
      ]}
    />
  );
}

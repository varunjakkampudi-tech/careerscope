import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'Features | CareerScope',
  description:
    'What CareerScope does for candidates — inspectable matching, candidate-controlled applications and resume tools without invention.',
  alternates: { canonical: publicUrl('/features') },
  openGraph: {
    title: 'Features | CareerScope',
    description:
      'What CareerScope does for candidates — inspectable matching, candidate-controlled applications and resume tools without invention.',
    url: publicUrl('/features'),
    type: 'website',
  },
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

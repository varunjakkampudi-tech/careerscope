import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'How it works | CareerScope',
  description:
    'Create a private profile, review roles with evidence, then apply and track yourself. CareerScope never applies on your behalf.',
  alternates: { canonical: publicUrl('/how-it-works') },
  openGraph: {
    title: 'How it works | CareerScope',
    description:
      'Create a private profile, review roles with evidence, then apply and track yourself. CareerScope never applies on your behalf.',
    url: publicUrl('/how-it-works'),
    type: 'website',
  },
  robots: { index: true, follow: true },
};

export default function Page() {
  return (
    <PublicPage
      titleKey="publicHow"
      bodyKey="publicHeroBody"
      cards={[
        { titleKey: 'publicHow1Title', bodyKey: 'publicHow1Body' },
        { titleKey: 'publicHow2Title', bodyKey: 'publicHow2Body' },
        { titleKey: 'publicHow3Title', bodyKey: 'publicHow3Body' },
      ]}
    />
  );
}

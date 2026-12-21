import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import { publicSocialMetadata, publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'How it works | CareerScope',
  description:
    'Create a private profile, review roles with evidence, then apply and track yourself. CareerScope never applies on your behalf.',
  alternates: { canonical: publicUrl('/how-it-works') },
  ...publicSocialMetadata(
    'How it works | CareerScope',
    'Create a private profile, review roles with evidence, then apply and track yourself. CareerScope never applies on your behalf.',
    '/how-it-works',
  ),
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

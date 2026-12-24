import type { Metadata } from 'next';
import { ListChecks, ScanSearch, UserRound } from 'lucide-react';
import PublicPage from '@/components/public-page';
import { publicPageMetadata } from '@/lib/public-routes';

export const metadata: Metadata = publicPageMetadata(
  'How CareerScope works: profile, job matching and tracking',
  'How CareerScope works: a private profile, job matches reviewed with evidence, and applications you send and track yourself. It never applies for you. Registration is not open yet.',
  '/how-it-works',
);

export default function Page() {
  return (
    <PublicPage
      titleKey="publicHow"
      bodyKey="publicHeroBody"
      cards={[
        { titleKey: 'publicHow1Title', bodyKey: 'publicHow1Body', icon: <UserRound size={20} /> },
        { titleKey: 'publicHow2Title', bodyKey: 'publicHow2Body', icon: <ScanSearch size={20} /> },
        { titleKey: 'publicHow3Title', bodyKey: 'publicHow3Body', icon: <ListChecks size={20} /> },
      ]}
    />
  );
}

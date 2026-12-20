import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import ContactFeedbackForm from '@/components/contact-feedback-form';
import { publicUrl } from '@/lib/public-routes';

export const metadata: Metadata = {
  title: 'Contact | CareerScope',
  description: 'Contact CareerScope by email. Never send passwords or one-time codes.',
  alternates: { canonical: publicUrl('/contact') },
  openGraph: {
    title: 'Contact | CareerScope',
    description: 'Contact CareerScope by email. Never send passwords or one-time codes.',
    url: publicUrl('/contact'),
    type: 'website',
  },
  robots: { index: true, follow: true },
};

export default function Page() {
  return (
    <PublicPage titleKey="publicContact" bodyKey="publicContactBody" showContact>
      <ContactFeedbackForm />
    </PublicPage>
  );
}

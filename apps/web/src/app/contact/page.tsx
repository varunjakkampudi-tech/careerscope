import type { Metadata } from 'next';
import PublicPage from '@/components/public-page';
import ContactFeedbackForm from '@/components/contact-feedback-form';
import { publicPageMetadata } from '@/lib/public-routes';

export const metadata: Metadata = publicPageMetadata(
  'Contact | CareerScope',
  'Contact CareerScope by email about the job matching, application tracking and resume tools, or report a problem. Never send passwords or one-time codes.',
  '/contact',
);

export default function Page() {
  return (
    <PublicPage titleKey="publicContact" bodyKey="publicContactBody" showContact>
      <ContactFeedbackForm />
    </PublicPage>
  );
}

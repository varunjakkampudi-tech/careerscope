import type { Metadata } from 'next';
import PublicLanding from '@/components/public-landing';
import { publicPageMetadata } from '@/lib/public-routes';

export const metadata: Metadata = publicPageMetadata(
  'CareerScope | Job matching, application tracking and resume tools',
  'Candidate-controlled job search workspace: inspectable job matching, application tracking, resume ATS checks, interview preparation and skill-gap planning. Registration is not open yet.',
  '/',
);

/** Intentional public landing at the root: explains the product honestly
 * while registration is closed; sign-in lives at /sign-in. */
export default function Page() {
  return <PublicLanding />;
}

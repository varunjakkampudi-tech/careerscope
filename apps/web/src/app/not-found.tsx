import Link from 'next/link';
import BrandLogo from '@/components/brand-logo';

/** Not-found page in the same Mobile 1 style as every other route. */
export default function NotFound() {
  return (
    <main className="route-state">
      <div className="route-state-card">
        <BrandLogo />
        <h1>Page not found</h1>
        <p>The page you are looking for does not exist or has moved.</p>
        <div className="route-state-actions">
          <Link href="/dashboard" className="route-state-primary">
            Go to dashboard
          </Link>
          <Link href="/jobs" className="route-state-secondary">
            Find jobs
          </Link>
        </div>
      </div>
    </main>
  );
}

'use client';

import Link from 'next/link';
import { RotateCcw } from 'lucide-react';
import BrandLogo from '@/components/brand-logo';

/** Route error boundary: plain-language recovery, never a raw error dump. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="route-state">
      <div className="route-state-card" role="alert">
        <BrandLogo />
        <h1>This page couldn&apos;t load</h1>
        <p>Something went wrong on our side. Your saved jobs and profile are safe.</p>
        <div className="route-state-actions">
          <button type="button" className="route-state-primary" onClick={() => reset()}>
            <RotateCcw size={16} aria-hidden="true" /> Try again
          </button>
          <Link href="/dashboard" className="route-state-secondary">
            Go to dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}

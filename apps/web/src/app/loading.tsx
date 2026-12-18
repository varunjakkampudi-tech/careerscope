import BrandLogo from '@/components/brand-logo';

/** Route loader shown while a screen's code/data loads (Mobile 1 style). */
export default function Loading() {
  return (
    <main className="route-state">
      <div className="route-state-card" role="status" aria-label="Loading CareerScope">
        <BrandLogo />
        <span className="route-loader-ring" aria-hidden="true" />
        <p>Loading your workspace…</p>
        <div className="route-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    </main>
  );
}

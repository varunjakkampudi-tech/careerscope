/** In-shell skeleton while an authenticated route loads. */
export default function AppLoading() {
  return (
    <div
      className="route-state-card"
      role="status"
      aria-label="Loading"
      style={{ margin: '8px auto' }}
    >
      <span className="route-loader-ring" aria-hidden="true" />
      <p>Loading…</p>
      <div className="route-skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

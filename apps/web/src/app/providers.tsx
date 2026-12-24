'use client';

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { localizedText, useInterfaceLocale } from '@/lib/locale';

/** Preview-mode banner (GitHub Pages frontend); copy follows the interface language. */
export function PreviewBanner() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <div
      role="note"
      style={{
        background: '#061a3d',
        color: '#fff',
        padding: '10px 16px',
        textAlign: 'center',
        fontSize: 14,
        lineHeight: 1.5,
      }}
    >
      <strong>{t('previewOnly')}</strong> {t('previewBannerBody')}
    </div>
  );
}

// One QueryClient for the whole app (previously each route created its own,
// so navigating between the sign-in page, Dashboard and every other route
// silently discarded and re-fetched everything). Elevating it here means the
// `useSession()` cache — and every other query — now genuinely survives
// client-side navigation between routes, which is also what makes a single
// shared auth boundary (CS-6) possible instead of one session fetch per page.
export default function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 1000 } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

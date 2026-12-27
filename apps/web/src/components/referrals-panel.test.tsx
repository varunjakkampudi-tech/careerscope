/**
 * Referral directory render states (14.04): server-rendered markup from a
 * seeded React Query cache. Click-level behaviour (retry refetch, debounce
 * commit) is not exercised here; the debounce logic has its own unit tests.
 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ReferralsPanel from './referrals-panel';
import { localizedText } from '../lib/locale';

const owner = 'a'.repeat(64);
const directoryKey = ['referral-directory', owner, ''];
const items = [{ reference: 'ref-1', companyName: 'Example Co', companyDomain: 'example.com' }];

function seededClient(withDirectory = true) {
  // retryOnMount/staleTime keep React Query from rewriting seeded states
  // to pending/fetching during server rendering.
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, retryOnMount: false, refetchOnMount: false },
    },
  });
  qc.setQueryData(['session'], { authenticated: true, owner });
  qc.setQueryData(['referral-requests', owner], { items: [] });
  qc.setQueryData(['referrer-profile', owner], { profile: null });
  if (withDirectory) qc.setQueryData(directoryKey, { items });
  return qc;
}

const render = (qc: QueryClient) =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client: qc }, createElement(ReferralsPanel)),
  );

const failDirectory = (qc: QueryClient) =>
  qc
    .fetchQuery({
      queryKey: directoryKey,
      queryFn: () => Promise.reject(new Error('unavailable')),
      retry: false,
      staleTime: 0,
    })
    .catch(() => undefined);

describe('referrals panel directory states (14.04)', () => {
  it('renders available referrers with an enabled use action', () => {
    const html = render(seededClient());
    expect(html).toContain('Example Co');
    expect(html).toContain('aria-busy="false"');
    expect(html).not.toContain(localizedText('en', 'referralsDirectoryUpdating'));
    expect(html).toContain(
      `<button type="button">${localizedText('en', 'referralsDirectoryUse')}</button>`,
    );
  });

  it('keeps previous results with refresh wording and a retry after a failed refetch', async () => {
    const qc = seededClient();
    await failDirectory(qc);
    const html = render(qc);
    expect(html).toContain(localizedText('en', 'referralsDirectoryRefreshError'));
    expect(html).toContain('Example Co');
    expect(html).toContain(`>${localizedText('en', 'retry')}</button>`);
  });

  it('shows updating state and disables actions while retrying', async () => {
    const qc = seededClient();
    await failDirectory(qc);
    void qc
      .fetchQuery({
        queryKey: directoryKey,
        queryFn: () => new Promise<never>(() => undefined),
        retry: false,
        staleTime: 0,
      })
      .catch(() => undefined);
    const html = render(qc);
    expect(html).toContain(localizedText('en', 'referralsDirectoryUpdating'));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain(
      `<button type="button" disabled="" aria-busy="true">${localizedText('en', 'retrying')}</button>`,
    );
  });

  it('shows load-error wording with a retry when no results were loaded', async () => {
    const qc = seededClient(false);
    await failDirectory(qc);
    const html = render(qc);
    expect(html).toContain(localizedText('en', 'referralsDirectoryLoadError'));
    expect(html).not.toContain('Example Co');
    expect(html).toContain(`>${localizedText('en', 'retry')}</button>`);
  });

  it('marks the empty message busy while fetching', () => {
    const qc = seededClient(false);
    qc.setQueryData(directoryKey, { items: [] });
    void qc
      .fetchQuery({
        queryKey: directoryKey,
        queryFn: () => new Promise<never>(() => undefined),
        retry: false,
        staleTime: 0,
      })
      .catch(() => undefined);
    const html = render(qc);
    expect(html).toContain(localizedText('en', 'referralsDirectoryEmpty'));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain(localizedText('en', 'referralsDirectoryUpdating'));
  });
});

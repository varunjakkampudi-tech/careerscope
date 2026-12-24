import type { MetadataRoute } from 'next';

// Static so the GitHub Pages preview export (output: export) can collect it.
export const dynamic = 'force-static';

// Fresh Path v2 install metadata. Registration is closed, so the manifest
// describes the private workspace only and claims no public sign-up.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CareerScope',
    short_name: 'CareerScope',
    description: 'Your private workspace for a calmer job search. Registration is not open yet.',
    start_url: '/',
    display: 'standalone',
    background_color: '#fffcf7',
    theme_color: '#0b6b5b',
    icons: [
      { src: '/brand/logo-icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/brand/logo-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}

import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import Providers, { PreviewBanner } from './providers';
import { publicOgImage } from '../lib/public-routes';

// One real, embedded web font for the entire app (CS-13/design-parity work,
// 2026-09-23): the previous `font-family: 'Avenir Next', 'Segoe UI', sans-serif`
// rule named a font CareerScope never actually ships, so every OS silently
// substituted a different local font (San Francisco on macOS, Segoe UI on
// Windows, Arial elsewhere) — not a single inconsistent bug, but every
// machine rendering a different typeface by design. `next/font/google` embeds
// the font file itself, so it is now pixel-identical everywhere.
const inter = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL('https://careerscope.tech'),
  applicationName: 'CareerScope',
  title: 'CareerScope | Search Workspace',
  // Fallback copy for routes without their own metadata: same
  // registration-closed wording as the public product pages, with no
  // claim that registration is open.
  description: 'Private CareerScope search workspace. Registration is not open yet.',
  openGraph: {
    title: 'CareerScope',
    description: 'Your private workspace for a calmer job search. Registration is not open yet.',
    siteName: 'CareerScope',
    locale: 'en_IN',
    type: 'website',
    images: [publicOgImage],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CareerScope',
    description: 'Your private workspace for a calmer job search. Registration is not open yet.',
    images: [{ url: publicOgImage.url, alt: publicOgImage.alt }],
  },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        {process.env.NEXT_PUBLIC_PREVIEW_MODE === '1' ? <PreviewBanner /> : null}
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

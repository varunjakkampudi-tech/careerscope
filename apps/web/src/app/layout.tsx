import type { Metadata, Viewport } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import Providers, { PreviewBanner } from './providers';
import { publicOgImage } from '../lib/public-routes';

// Fresh Path v2 type: Plus Jakarta Sans for headings, Inter for body.
// `next/font/google` downloads at build time and self-hosts the files, so
// no font CDN is contacted at runtime and the CSP `font-src 'self'` holds.
const inter = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fffcf7' },
    { media: '(prefers-color-scheme: dark)', color: '#0c1714' },
  ],
};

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
    <html lang="en" className={`${inter.variable} ${jakarta.variable}`}>
      <body>
        {process.env.NEXT_PUBLIC_PREVIEW_MODE === '1' ? <PreviewBanner /> : null}
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

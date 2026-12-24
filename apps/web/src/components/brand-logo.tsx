'use client';

import { localizedText, useInterfaceLocale } from '../lib/locale';

/*
 * Fresh Path v2 mark: a deep-teal rounded square carrying a white C arc
 * and an amber upward path ending in a dot. Inline SVG so it stays crisp
 * at 16px with no image request; the same artwork ships as
 * /brand/logo-icon.svg, /brand/logo-full.svg and the favicon
 * (src/app/icon.svg). The wordmark is one ink colour (white on dark
 * surfaces) in the heading face.
 */
const brandLogoStyles = `
.brand-logo .cs-brand-name {
  background: none;
  -webkit-background-clip: border-box;
  background-clip: border-box;
  color: #101828;
}
[data-theme='dark'] .brand-logo .cs-brand-name { color: #f4f7f5; }
`;

export default function BrandLogo({ compact = false }: { compact?: boolean }) {
  const locale = useInterfaceLocale();
  /* The brand name is a proper noun and stays in its Latin form in
     every interface language; it still comes from the catalogue so
     no user-visible copy lives outside it. */
  const name = localizedText(locale, 'brandName');
  const size = compact ? 34 : 38;
  return (
    <span className={compact ? 'brand-logo brand-logo-compact' : 'brand-logo'}>
      <style href="cs-brand-logo" precedence="default">
        {brandLogoStyles}
      </style>
      <svg
        className="cs-brand-icon"
        width={size}
        height={size}
        viewBox="0 0 64 64"
        aria-hidden="true"
        focusable="false"
      >
        <rect width="64" height="64" rx="15" fill="#0b6b5b" />
        <path
          d="M45.5 21.5 A15.5 15.5 0 1 0 45.5 42.5"
          fill="none"
          stroke="#ffffff"
          strokeWidth={6.5}
          strokeLinecap="round"
        />
        <path
          d="M25 41 L39.5 24.5"
          fill="none"
          stroke="#f2a93b"
          strokeWidth={5.5}
          strokeLinecap="round"
        />
        <circle cx={43.5} cy={20.5} r={4} fill="#f2a93b" />
      </svg>
      <span className="brand-logo-name cs-brand-name" lang="en">
        {name}
      </span>
    </span>
  );
}

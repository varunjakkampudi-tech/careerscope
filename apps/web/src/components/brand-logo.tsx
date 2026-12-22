'use client';

import { localizedText, useInterfaceLocale } from '../lib/locale';

/*
 * Logo 2: navy open C ring with a blue/navy compass needle pointing NE and a
 * white centre dot, beside the two-tone wordmark (Career navy, Scope blue).
 * The mark is inline SVG so it stays crisp at every size with no image
 * request; the same artwork ships as /brand/logo-icon.svg, /brand/logo-full.svg
 * and the favicon (src/app/icon.svg).
 *
 * The navy artwork would disappear on the deep navy dashboard sidebar and on
 * dark-theme surfaces, so those contexts get the light variant (white ring,
 * brighter blue needle, white/light-blue wordmark) — the same treatment the
 * wordmark gradient in globals.css already applied there. The sidebar class
 * is a hashed CSS-module name, hence the substring match. React hoists and
 * de-duplicates this style block by href, so it is emitted once per page.
 */
const brandLogoStyles = `
.cs-brand-icon { flex: none; margin-right: -5px; }
@media (max-width: 600px) {
  .brand-logo .cs-brand-icon { width: 32px; height: 32px; }
}
.brand-logo .brand-logo-name.cs-brand-name {
  background: none;
  -webkit-background-clip: border-box;
  background-clip: border-box;
  color: inherit;
}
.cs-brand-ring { stroke: #0a1f44; }
.cs-brand-needle-ne { fill: #0b5ce6; }
.cs-brand-needle-sw { fill: #0a1f44; }
.cs-brand-career { color: #0a1f44; }
.cs-brand-scope { color: #0b5ce6; }
[data-theme='dark'] .cs-brand-ring,
[class*='sidebar'] .cs-brand-ring { stroke: #ffffff; }
[data-theme='dark'] .cs-brand-needle-ne,
[class*='sidebar'] .cs-brand-needle-ne { fill: #2f7bff; }
[data-theme='dark'] .cs-brand-needle-sw,
[class*='sidebar'] .cs-brand-needle-sw { fill: #17457f; }
[data-theme='dark'] .cs-brand-career,
[class*='sidebar'] .cs-brand-career { color: #ffffff; }
[data-theme='dark'] .cs-brand-scope,
[class*='sidebar'] .cs-brand-scope { color: #8ab6ff; }
`;

export default function BrandLogo({ compact = false }: { compact?: boolean }) {
  const locale = useInterfaceLocale();
  /* The brand name is a proper noun and stays in its Latin form in
     every interface language; it still comes from the catalogue so
     no user-visible copy lives outside it. It is split only so
     "Career" and "Scope" can carry their two wordmark colours. */
  const name = localizedText(locale, 'brandName');
  const scopeStart = name.indexOf('Scope');
  const career = scopeStart > 0 ? name.slice(0, scopeStart) : name;
  const scope = scopeStart > 0 ? name.slice(scopeStart) : '';
  const size = compact ? 32 : 38;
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
        <path
          className="cs-brand-ring"
          d="M51.3 14 A23.5 23.5 0 1 0 51.3 50"
          fill="none"
          strokeWidth={9.5}
          strokeLinecap="round"
        />
        <path className="cs-brand-needle-ne" d="M47.87 20.33 L40.87 36.67 L31.53 27.33 Z" />
        <path className="cs-brand-needle-sw" d="M24.53 43.67 L31.53 27.33 L40.87 36.67 Z" />
        <circle cx={36.2} cy={32} r={2.7} fill="#ffffff" />
      </svg>
      <span className="brand-logo-name cs-brand-name" lang="en">
        <span className="cs-brand-career">{career}</span>
        {scope ? <span className="cs-brand-scope">{scope}</span> : null}
      </span>
    </span>
  );
}

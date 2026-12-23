# Design system

The web app uses the **Fresh Path v2** theme (approved 2026-12-23) across
desktop, tablet and mobile: a warm white (`#fffcf7`) canvas, white 16px cards
with warm hairline (`#e7e2d9`) borders and soft shadows, ink (`#101828`)
headings in Plus Jakarta Sans, Inter body text, one deep teal (`#0b6b5b`)
primary, amber (`#f2a93b`) used sparingly for dots and progress accents, and
soft mint (`#e6f4ef`) active/badge surfaces. Buttons and inputs use a 12px
radius and 44px minimum targets. The logo is an inline SVG teal rounded
square with a white C arc and an amber upward path and dot, readable at
16px; the same artwork ships as the favicon, brand SVGs/PNGs, manifest icons
and the Open Graph card. The signed-in shell is a white sidebar (mint active
item, deep-teal text) with a hairline topbar; tablet (768–1024px) collapses
the sidebar to an icon rail (768px is tablet, not mobile; the bottom tab bar
is below 768px) and small screens get a five-tab bottom bar (icon over
label, remaining destinations in the More sheet, every destination
reachable). The topbar ends bell, avatar, generic name/role and a chevron;
theme and sign-out are labelled rows in the account menu that chevron opens
(no location selector is faked), and below 768px the topbar is brand, search,
bell and avatar with the same actions also in the More sheet. The sidebar
ends with Help & Support (the real contact page; same row in the More sheet)
and the signed-in identity sits in the account menu header. The public
header is brand, nav and a teal Sign in action — registration is closed, so
no Request access / Get started action is offered anywhere; public pages end
with a footer carrying the registration-closed note and contact address.
Block error and empty states are white 16px cards with a mint icon tile, and
inline error states render identical what/detail halves once instead of
repeating the sentence. Job result cards read title-first with a mint match
pill and mint skill chips. No fake streaks, scores, names or premium upsell
from any concept image are reproduced; every value shown is the candidate's
real data. Route loader, in-shell skeleton, error and not-found pages use
the same card style; entrance motion is transform-only and animations
respect `prefers-reduced-motion` and the in-app reduced-motion setting.
This document records the tokens and shared pieces that exist today so new
screens reuse them.

Source files, all under `apps/web/src`:

- `app/globals.css` and `styles/reset.css` define the base tokens and page-level rules.
- `components/dashboard-shell.module.css` defines the `--dash-*` tokens and the shell layout.
- `styles/surface.module.css` is the shared panel surface.
- `styles/button.module.css` and `styles/pill.module.css` are the shared button and status-pill systems.
- `components/ui-states.tsx` and `ui-states.module.css` hold the shared loading, empty and error states.

## Tokens

Tokens are CSS custom properties. Use a token instead of a literal colour or spacing value.

### Dashboard tokens (`--dash-*`)

Defined on `.shell` in `dashboard-shell.module.css`, which wraps every signed-in route. The dark
values apply under `.shell[data-theme='dark']`. These are the primary tokens for new work.

| Group           | Tokens                                                                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surfaces        | `--dash-canvas` (`#fffcf7`), `--dash-surface` (`#ffffff`), `--dash-surface-subtle` (`#e6f4ef`)                                                                        |
| Text            | `--dash-ink` (`#101828`), `--dash-muted` (`#475467`), `--dash-link` (`#0b6b5b`), `--dash-on-accent` (`#ffffff`)                                                       |
| Lines and focus | `--dash-border` (`#e7e2d9`), `--dash-control-border` (`#857a68`), `--dash-focus` (`#0b6b5b`)                                                                          |
| Accent          | `--dash-accent` (`#0b6b5b`), `--dash-accent-hover` (`#08594c`), `--dash-accent-tint` (`#e6f4ef`), `--dash-accent-tint-border` (`#bfe0d4`), `--dash-amber` (`#f2a93b`) |
| Sidebar         | `--dash-sidebar` (`#ffffff`), `--dash-sidebar-ink` (`#101828`), `--dash-sidebar-muted` (`#475467`), `--dash-sidebar-active` (`#e6f4ef`, mint)                         |
| Shape           | `--dash-card-radius` (16px)                                                                                                                                           |
| Spacing         | `--dash-space-1` 4px, `-2` 8px, `-3` 12px, `-4` 16px, `-5` 20px, `-6` 24px, `-8` 32px, `-10` 40px, `-12` 48px                                                         |
| Lead status     | `--dash-status-<status>-bg` and `-fg` for `saved`, `applied`, `interviewing`, `offer`, `rejected`, `archived`, `withdrawn`                                            |

### Base and semantic tokens (`:root` in `globals.css`)

| Token                  | Light value                                                   | Dark value                     | Use                                                                  |
| ---------------------- | ------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------- |
| `--canvas`             | `#fffcf7`                                                     | `#0c1714`                      | Warm page background                                                 |
| `--surface`            | `#fff`                                                        | `#13211c`                      | Card background                                                      |
| `--surface-subtle`     | `#e6f4ef`                                                     | `#1a2e26`                      | Mint fills (chips, counts, callouts)                                 |
| `--ink`                | `#101828`                                                     | `#f4f7f5`                      | Body and heading text                                                |
| `--muted`              | `#475467`                                                     | `#bccdc5`                      | Secondary text (7.5:1 on the warm canvas)                            |
| `--border`             | `#e7e2d9`                                                     | `#2a4036`                      | Warm hairlines                                                       |
| `--accent`             | `#0b6b5b`                                                     | `#63d6ba`                      | Accent text/links; light 6.28:1 on canvas, dark mint-teal past AA    |
| `--accent-hover`       | `#08594c`                                                     | `#8ae6cf`                      | Accent hover (text/links)                                            |
| `--accent-solid`       | `#0b6b5b`                                                     | same                           | Solid accent fills (primary buttons); white text on it 6.43:1        |
| `--accent-solid-hover` | `#08594c`                                                     | same                           | Solid accent fill hover                                              |
| `--accent-tint`        | `#e6f4ef`                                                     | `#17362c`                      | Mint selected-item and badge backgrounds                             |
| `--accent-tint-border` | `#bfe0d4`                                                     | `#2f5a4b`                      | Border on mint fills                                                 |
| `--teal`               | `#0b6b5b`                                                     | `#63d6ba`                      | Named Fresh Path teal for new work                                   |
| `--teal-hover`         | `#08594c`                                                     | `#8ae6cf`                      | Named teal hover                                                     |
| `--amber`              | `#f2a93b`                                                     | same                           | Dots/progress accents only — never body text (fails AA as text)      |
| `--mint`               | `#e6f4ef`                                                     | `#17362c`                      | Named mint surface                                                   |
| `--hairline`           | `#e7e2d9`                                                     | `#2a4036`                      | Named hairline border                                                |
| `--control-border`     | `#857a68`                                                     | `#7d9489`                      | Input/select boundary (3:1+ non-text contrast)                       |
| `--good`               | `#0b6b5b`                                                     | `#63d6ba`                      | Success text and borders                                             |
| `--danger-text`        | `#b3261e`                                                     | `#f6b3bf`                      | Error text and icons                                                 |
| `--warning-text`       | `#8a4b00`                                                     | `#f2c14e`                      | Warning / partial-status text                                        |
| `--flag-text`          | `#8a4b00`                                                     | `#f2c14e`                      | Match-flag text                                                      |
| `--excluded-text`      | `#9c2b22`                                                     | `#f6b3bf`                      | Excluded-match text on `--excluded-surface`                          |
| `--excluded-surface`   | `#fde8e6`                                                     | `#3a1d20`                      | Excluded-match fill                                                  |
| `--failed-text`        | `#a62424`                                                     | `#f6b3bf`                      | Failed-status and alert text                                         |
| `--danger-solid`       | `#b42318`                                                     | same                           | Solid destructive fills such as the unread badge                     |
| `--on-solid`           | `#fff`                                                        | same                           | Text on a solid accent, danger or dark fill                          |
| `--shadow-card`        | `0 1px 2px rgb(16 24 40 / 4%), 0 8px 24px rgb(16 24 40 / 5%)` | `none`                         | Resting card elevation                                               |
| `--shadow-popover`     | `0 12px 32px rgb(16 24 40 / 16%)`                             | `0 12px 32px rgb(0 0 0 / 45%)` | Floating panels                                                      |
| `--card-radius`        | `16px`                                                        | same                           | Card corner radius (matches `--dash-card-radius`)                    |
| `--control-radius`     | `12px`                                                        | same                           | Button/input/select/textarea corner radius                           |
| `--focus`              | `#0b6b5b`                                                     | `#63d6ba`                      | Focus ring outside the shell                                         |
| `--font-sans`          | Inter, set by `next/font`                                     | same                           | Body font; defined by `app/layout.tsx`, read in `styles/reset.css`   |
| `--font-display`       | Plus Jakarta Sans, set by `next/font`                         | same                           | Heading font; defined by `app/layout.tsx`, read in `app/globals.css` |

The older screens (`globals.css`) use `--canvas`, `--surface`, `--ink`, `--muted` and `--border`.
Since Batch 145 the base tokens carry their own dark values (above), identical to the shell's
dark `--dash-*` palette, so public, sign-in and route-state screens honour the stored theme;
inside the shell the more specific `--dash-*` mapping still wins. Prefer the `--dash-*` tokens
in new CSS modules.

Dark theme stays deep green-tinted rather than grey: canvas `#0c1714`, surface `#13211c`, ink
`#f4f7f5`, muted `#bccdc5`, border `#2a4036`, link, focus and accent text `#63d6ba` (deep teal
is too dark as text on dark surfaces and fails WCAG AA; solid fills keep `#0b6b5b` via
`--accent-solid`/`--dash-accent`), sidebar `#0f1e18` with the same mint active item. Both
fonts are self-hosted by `next/font` at build time, so the CSP `font-src 'self'` holds with
no runtime font CDN.

## Shared components

| Component               | File                             | Purpose                                                                                                                                                                                                                                                                                              |
| ----------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LoadingState`          | `components/ui-states.tsx`       | Block or inline loading text with `role="status"`.                                                                                                                                                                                                                                                   |
| `ErrorState`            | `components/ui-states.tsx`       | Block or inline error with `role="alert"`. `title` (block) or `what` (inline) is required, so an error always names what failed. `onRetry` or `action` offers the next step.                                                                                                                         |
| `EmptyState`            | `components/ui-states.tsx`       | Block or inline empty state. `reason` (`nothing-yet`, `filtered`, `awaiting-input`) is required and rendered as `data-empty-reason`.                                                                                                                                                                 |
| `NoticeState`           | `components/ui-states.tsx`       | One-line or multiline notice (`tone` status/alert) rendering a `<p>` by default, or a `span`/`div` via `as` for inline badges and regions containing controls; optional `ariaLive`, `ariaAtomic`, `ariaLabel`, `lang` and `style` pass through so a notice keeps its declared live-region behaviour. |
| `.panel` surface        | `styles/surface.module.css`      | Background, border, radius and text colour for a card. Modules add layout with `composes: panel from '../styles/surface.module.css'`. Used by account security, language preference, notification preferences, matching and interview organizer panels.                                              |
| `.pill` / `.pillStatus` | `styles/pill.module.css`         | Status pill base (spacing from `--dash-space-*`, subtle surface) composed by badge/status rules in insights-admin, interview schedules, invitations, recruiter dashboard, referrals, saved leads and interview organizer.                                                                            |
| `BrandLogo`             | `components/brand-logo.tsx`      | Logo and wordmark (default export).                                                                                                                                                                                                                                                                  |
| `MatchEvidence`         | `components/match-evidence.tsx`  | Match score explanation shared by search results and saved leads.                                                                                                                                                                                                                                    |
| Dashboard shell parts   | `components/dashboard-shell.tsx` | `DashboardSidebar`, `DashboardMobileNav`, `DashboardTopbar` and the `navKeyForPath` helper.                                                                                                                                                                                                          |

`AuthenticatedShell` (`components/authenticated-shell.tsx`, default export) wraps every signed-in route from
`app/(app)/layout.tsx`. `HeroIllustration` (`components/hero-illustration.tsx`, default export) is the dashboard
and search hero artwork. Every other file in `components/` is a screen-specific view, not a shared component.

A guard, `scripts/tests/design-system-doc.test.ts`, fails when a token or component named in this document no
longer exists, when CSS reads a token that nothing defines (apart from the exceptions listed under
"Found and left as is"), or when a shared component file is missing from the table.

Rules for new screens:

1. Loading, empty and error conditions use `LoadingState`, `EmptyState` and `ErrorState`. Do not
   write a new one-off block.
2. A card or panel composes `.panel` from `surface.module.css` instead of repeating its four
   declarations.
3. Colours come from tokens. A new colour that is used twice becomes a token here first.
4. Status colours for leads come from `--dash-status-*`; render them through `data-status`.
5. Primary buttons use `--dash-accent` with `--on-solid` text. Never reference a token that is not
   defined above: an undefined `var()` without a fallback silently resolves to nothing.
6. Motion is transform/colour only, never opacity on text — entrance animations are
   transform-only (an opacity fade drops text below WCAG AA contrast mid-flight and axe flags
   it) and are declared under `@media (prefers-reduced-motion: no-preference)`. Both the operating-system preference
   and the in-app reduced-motion setting collapse every animation and transition globally in
   `globals.css` (Batch 75: the OS preference previously stopped only the animations individual
   stylesheets named, so plain transitions kept running); do not rely on a per-component
   reduced-motion block as the only guard.

## Logo, landing and social image

Brand assets live in `apps/web/public/brand/` with descriptive filenames, served under
`/brand/` (robots allows `/brand/` and `/icon.svg`; the brand cache rule in
`next.config.ts` follows the `no-store` rule). The filename and dimensions of each
asset that metadata or structured data references are exported once from
`apps/web/src/lib/public-routes.ts` and pinned against the file on disk in
`apps/web/src/lib/public-routes.test.ts`, so a renamed or resized asset fails a test
instead of silently breaking a shared link or a search result.

| Asset                       | Size     | Used as                                                                                                                                                                                                                                       |
| --------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `logo-icon-transparent.png` | 512×512  | Fresh Path mark (teal rounded square, white C arc, amber path and dot); header/sidebar/footer render the same artwork as inline SVG in `BrandLogo`, decorative beside the text wordmark, which stays Latin-script in every interface language |
| `logo-full.png`             | 1096×256 | Publisher logo in WebSite/Article structured data, via the `publicLogoImage` export                                                                                                                                                           |
| `logo-full-transparent.png` | 1096×256 | Logo in sign-in code email, when a public HTTPS origin is configured                                                                                                                                                                          |
| `og-image.png`              | 1200×630 | Open Graph and Twitter card image on every public page and the root metadata fallback, via the `publicOgImage` export; also the landing sitemap image entry                                                                                   |
| `landing-team.jpg`          | 837×486  | Landing hero photograph, decorative                                                                                                                                                                                                           |
| `landing-resume.jpg`        | 504×220  | Landing card photograph (resume guide), decorative                                                                                                                                                                                            |
| `landing-interview.jpg`     | 501×220  | Landing card photograph (interview guide), decorative                                                                                                                                                                                         |
| `landing-focus.jpg`         | 502×220  | Landing card photograph (features), decorative                                                                                                                                                                                                |
| `hero-mountains.jpg`        | 1600×688 | Dashboard hero photograph (CC0; see `docs/ASSET-CREDITS.md`), decoded at build time from its tracked `.b64` twin against a pinned digest                                                                                                      |

The favicon is `apps/web/src/app/icon.svg` and the install manifest is `apps/web/src/app/manifest.ts` (warm background, teal theme colour, the 512px mark and the SVG mark as icons). No screen hand-copies a brand filename
that has an export: structured data reads `publicLogoImage.url`, social metadata
reads `publicOgImage`, and the root layout fallback reuses the same export, so
schema, metadata and the asset on disk cannot drift apart. Each landing photograph
sits beside a `.b64` twin of the same bytes, so text-only snapshot pushes carry
them exactly; only the dashboard hero is decoded from its twin at build time.

The public landing at `/` is a warm Fresh Path, photo-led hero: pill, one
headline, one
subline, Sign in as the primary action with Explore features secondary, the
registration-opening-soon note, the hero photograph, and three photo cards linking
to the resume guide, the interview guide and features. It carries its own header,
footer, theme and WebSite structured data in `components/public-landing.tsx`
because the shared public shell renders its heading above its children, which
cannot sit above this hero; the nav, sign-in and footer registration-closed note
reuse the same en/te/hi catalogue keys as the shared shell. Nothing on the landing
collects details or offers account creation while registration is closed; that is
pinned in `apps/api/src/registration-disabled.test.ts`. The hero and card copy has
no catalogue keys yet and renders in English in every interface language; it is
gathered in one `copy` block in the component for the locale pass, and until that
lands the Telugu/Hindi landing baselines honestly show English hero copy inside
localized chrome.

Visual baselines: the landing is the `public-home` screen set — 18 baselines
(mobile, tablet and desktop × light and dark × English, Telugu and Hindi) in
`scripts/tests/visual-baselines/`, each with a `.png.b64` twin. The mark appears in
the public header/footer, the sign-in screen and the signed-in shell, so a logo
change moves nearly all 1,020 baselines, while a landing-only change moves the 18
`public-home` baselines. Recapture on the CI Linux image (font rasterisation
differs by operating system) with the production web server running on port 5280
(`npm run build`, then `npm run start:web`):

```sh
# Landing only:
node scripts/ci/ensure-visual-fonts.mjs
VISUAL_UPDATE=1 VISUAL_FILTER=public-home \
  CAREERSCOPE_VISUAL_BASE=http://127.0.0.1:5280 \
  node --import tsx scripts/tests/visual-regression.ts

# Logo or theme change (every baseline):
VISUAL_UPDATE=1 npm run test:visual
```

`VISUAL_UPDATE=1` rewrites both the PNG and its `.b64` twin. A recapture is only
evidence once a compare run without `VISUAL_UPDATE` passes on the same image; the
English `public-home` capture must prove the current headline rendered, and the
Telugu/Hindi captures must prove the localized registration-closed note.

## Audit result

Clean Light Navy pass: every token above moved to the confirmed theme values in one token-first
change (`globals.css` `:root`, `.shell` in `dashboard-shell.module.css`, and the hardcoded indigo
fallbacks in the CSS modules), the sidebar active item became solid blue with white text, card
radius went to 16px (superseded by the Mobile 1 20px `--card-radius`/`--dash-card-radius`)
with the subtle navy shadow, content padding and max-width opened up, and the
dashboard hero became a white card with the blue mountain strip from `hero-illustration.tsx`.
`--surface-subtle` is now a defined token instead of a fallback-only reference. No copy, data or
behaviour changed. The sign-in visual baselines change deliberately with the new tokens and must be
regenerated with `VISUAL_UPDATE=1` on the CI Linux image before the visual test passes again.

What the earlier audit of `apps/web/src` found and what was changed in that pass.

Changed, behaviour preserving unless noted:

- Added the semantic tokens above and replaced their repeated literals: the error colour with its
  dark override (3 places, the dark rule pairs removed), the destructive badge fill, the success green
  (4 places), white text on solid fills (6 places), the card shadow (3 places) and the popover shadow.
- Replaced five copies of the panel surface with the shared `.panel` composition. Two of them used the
  older base tokens, so their border and text colours move by one unit of one channel in light theme
  (for example border `#e2e5ec` to `#e1e5ee`).
- Mapped the older base tokens to the `--dash-*` values inside the dark shell. Before, the settings
  panels used `--surface` and `--border`, which have no dark value, so they stayed light inside the
  dark shell. This is a dark-theme fix; light theme is unchanged.
- Replaced two references to `--dash-primary`, a token that is defined nowhere. In
  `interview-organizer.module.css` the primary button had no background at all (white text on a
  transparent button), which is a defect fixed by using `--dash-accent`. In `ui-states.module.css`
  the fallback `#2563eb` always applied, a blue that is not the brand accent; it now uses
  `--dash-accent`, so the spinner and the empty-state action link change from `#2563eb` to the brand
  accent. These are the only intentional visible changes.
- Replaced `color: var(--text)` on `.discovery-mode select` in `globals.css`. `--text` is defined nowhere, so
  the declaration was invalid at computed-value time and already resolved to `unset`, which for `color`
  means `inherit`. `color: inherit` states that outcome directly; the rendered colour is unchanged.

Found and left as is, with the reason:

- Bare `role="alert"` and `role="status"` sites: none remain outside `ui-states.tsx`. Batch 37
  migrated 36 one-line notices to the shared `NoticeState`, Batch 74 added a `children` form and
  migrated 32 more multiline/children notices, Batch 75 added `ariaLive`/`ariaAtomic`/`lang`
  passthrough, migrated the four notices declaring those attributes and moved two what-failed +
  detail errors to `ErrorState` inline, and Batch 86 added an `as` element choice (`p`/`span`/`div`)
  plus `ariaLabel`/`style` passthrough and migrated the last nine sites (route-level cards, live
  regions containing retry/refresh controls, inline span badges), markup, copy and live-region
  behaviour unchanged throughout; the zero baseline is pinned in design-system-doc.test.ts.
- Buttons: one shared system in `styles/button.module.css` (`btn`/`btnPrimary`/`btnSecondary`,
  44px targets, token colours, AA disabled states) composed by saved-leads and the interview
  organizer since Batch 90; other screens still style some controls locally.
- Status pills: one shared system in `styles/pill.module.css` (`pill`/`pillStatus`, spacing from
  `--dash-space-*`) composed by the five former `.badge` copies (insights-admin, interview
  schedules, invitations, recruiter dashboard, referrals), saved-leads `.statusBadge` and the
  interview organizer `.status` since Batch 93; the `.status`, `.count` and chip rules in
  `globals.css` (public/auth surfaces, outside the dashboard shell tokens) remain local.
- Literal colours for the non-blue stat icon tones and the hero gradient stops in
  `dashboard-shell.module.css`, and the SVG colours in `hero-illustration.tsx`. Each is used once;
  they become tokens when a second use appears. (Batch 88 tokenised the match/run status text
  colours as `--warning-text`, `--flag-text`, `--excluded-text`/`--excluded-surface` and
  `--failed-text` with dark-theme values, and replaced the dashboard Lucide `color` prop with a
  `goodIcon` class following `--good` in both themes.)
- Batch 165 breakpoint/radius alignment: one regime everywhere (mobile below
  768px, tablet 768–1024px — the four insight/invitation/recruiter/referral
  panels no longer switch at exactly 768px, the legacy globals surfaces no
  longer switch at 760px, and the public header and resume builder no longer
  leave the tablet regime at 1023px); those four panels' cards use
  `--dash-card-radius` at every width instead of 16px on desktop, their
  fields, the shared button system and the other form controls (language,
  interview organizer/schedules, network contacts, notification preferences,
  resume builder, shared error/empty actions — the last also raised from a
  36px to the 44px target) use `--control-radius` instead of 8px,
  the command palette, account menu and journey card use the card radius,
  and the interview drawer entrance is opt-in under
  `prefers-reduced-motion: no-preference` like the other entrances. Guarded
  in `scripts/tests/design-system-doc.test.ts`.
- Disabled controls everywhere use explicit AA colours (muted on subtle for
  secondary, white on `#41597a` for primary, matching the shared button
  system), never `opacity` dimming; panel buttons/selects and the public
  sign-in/contact controls use `--control-radius`, public cards
  `--card-radius`, inner cards (interview rounds, resume-builder results)
  the one-step-down 14px, and the small-phone boundary is 600px everywhere
  (the resume surfaces no longer switch at 599px). The public landing reads
  greeting, subline, registration note and explore actions before its
  feature and guide cards, matching the selected hero rhythm. Guarded in
  `scripts/tests/design-system-doc.test.ts`.
- Spacing inside the dashboard shell reads from `--dash-space-*`: Batch 93 converted the five
  pill modules (77 values) and Batch 109 converted every remaining in-shell module (230 values
  across 24 files, including the shell itself), each token holding the same pixel value it
  replaced, so nothing moves. The literal spacing that remains is off-scale values (for example
  6px, 10px, 14px, 18px, 22px) and the public/auth surfaces in `globals.css` and
  `public-page.module.css`, which sit outside the shell tokens.

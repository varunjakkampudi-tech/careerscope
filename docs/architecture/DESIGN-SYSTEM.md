# Design system

The web app uses the confirmed **Clean Light Navy** theme ("Muse 5") with the selected
**Mobile 1** mobile dashboard (2026-12-19) applied as one theme, one Lucide icon set and Inter
across desktop, tablet and mobile: a pale blue-white gradient canvas, white 20px cards with soft
navy shadows, deep navy headings, one blue accent, circular bell/avatar controls, a greeting-first
dashboard, green match pills, a full-width hero with the glass career-journey card inside it,
a full-width stat row, Recommended jobs and the Application Pipeline beside Upcoming
Deadlines (real pipeline counts and saved offer decision deadlines only), a topbar search
with the ⌘K chip opening the command palette and a generic name/role beside the avatar, and
a five-tab bottom bar on small screens (icon-over-label, remaining destinations in the More
sheet, every destination reachable). Tablet (768–1024px) collapses the sidebar to an
icon rail (768px is tablet, not mobile; the bottom tab bar is below 768px), with
tooltips naming each destination and no promo card or tagline in the rail. The
hero artwork is a CC0 snow-mountain photograph (see `docs/ASSET-CREDITS.md`)
fading into the white card on its left edge. Signed-in non-dashboard routes share
the shell content measure and left edge; form routes (settings) use one
left-aligned 960px measure for heading and panels alike, and block empty states
are dashed cards with a tinted icon tile. The sidebar brand block is mark and
name only (no tagline row) and its twelve real destinations fit a 900px
viewport at 44px rows. The topbar ends bell, avatar, generic name/role and a chevron;
theme and sign-out are labelled rows in the account menu that chevron
opens (no location selector is faked), and below 768px the topbar is
brand, search, bell and avatar with the same actions also in the More
sheet. The sidebar ends with Help & Support (the real contact page;
same row in the More sheet) and the signed-in identity sits in the
account menu header. The public mobile header is brand and Sign in over one
scrollable nav row, public pages end with a footer carrying the
registration-closed note and contact address, block error states are white 20px cards with a
tinted icon tile, like the empty states, and inline error states render
identical what/detail halves once instead of repeating the sentence. Job
source choices are two wide cards per row (one on a phone) and result cards
read title-first with a green match pill and tinted skill chips. No fake streaks, scores or premium upsell from the concept image are reproduced; every
value shown is the candidate's real data. Route loader, in-shell skeleton, error and not-found
pages use the same card style; animations respect `prefers-reduced-motion`. This document records
the tokens and shared pieces that exist today so new screens reuse them.

Source files, all under `apps/web/src`:

- `app/globals.css` and `styles/reset.css` define the base tokens and page-level rules.
- `components/dashboard-shell.module.css` defines the `--dash-*` tokens and the shell layout.
- `styles/surface.module.css` is the shared panel surface.
- `components/ui-states.tsx` and `ui-states.module.css` hold the shared loading, empty and error states.

## Tokens

Tokens are CSS custom properties. Use a token instead of a literal colour or spacing value.

### Dashboard tokens (`--dash-*`)

Defined on `.shell` in `dashboard-shell.module.css`, which wraps every signed-in route. The dark
values apply under `.shell[data-theme='dark']`. These are the primary tokens for new work.

| Group           | Tokens                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surfaces        | `--dash-canvas` (`#eef4fe`), `--dash-surface` (`#ffffff`), `--dash-surface-subtle` (`#f2f6fc`)                                                      |
| Text            | `--dash-ink` (`#0a1f44`), `--dash-muted` (`#4d607c`), `--dash-link` (`#0b5ce6`), `--dash-on-accent` (`#ffffff`)                                     |
| Lines and focus | `--dash-border` (`#e3eaf4`), `--dash-control-border` (`#7186a3`), `--dash-focus` (`#0b5ce6`)                                                        |
| Accent          | `--dash-accent` (`#0b5ce6`), `--dash-accent-hover` (`#0952c9`), `--dash-accent-tint` (`#e8f1fe`), `--dash-accent-tint-border` (`#c3d9fb`)           |
| Sidebar         | `--dash-sidebar` (`#061a3d`), `--dash-sidebar-ink` (`#e8eef9`), `--dash-sidebar-muted` (`#a9bcda`), `--dash-sidebar-active` (`#0b5ce6`, solid blue) |
| Shape           | `--dash-card-radius` (20px)                                                                                                                         |
| Spacing         | `--dash-space-1` 4px, `-2` 8px, `-3` 12px, `-4` 16px, `-5` 20px, `-6` 24px, `-8` 32px, `-10` 40px, `-12` 48px                                       |
| Lead status     | `--dash-status-<status>-bg` and `-fg` for `saved`, `applied`, `interviewing`, `offer`, `rejected`, `archived`, `withdrawn`                          |

### Base and semantic tokens (`:root` in `globals.css`)

| Token                  | Light value                                                   | Dark value                                        | Use                                                                     |
| ---------------------- | ------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------- |
| `--canvas`             | `#eef4fe`                                                     | follows `--dash-canvas` in the dark shell         | Page background (older screens)                                         |
| `--surface`            | `#fff`                                                        | follows `--dash-surface` in the dark shell        | Card background (older screens)                                         |
| `--surface-subtle`     | `#f2f6fc`                                                     | follows `--dash-surface-subtle` in the dark shell | Subtle fills (AI note, chips, counts)                                   |
| `--ink`                | `#0a1f44`                                                     | follows `--dash-ink` in the dark shell            | Body text (older screens)                                               |
| `--muted`              | `#4d607c`                                                     | follows `--dash-muted` in the dark shell          | Secondary text (older screens)                                          |
| `--border`             | `#e3eaf4`                                                     | follows `--dash-border` in the dark shell         | Hairlines (older screens)                                               |
| `--accent`             | `#0b5ce6`                                                     | `#8ab6ff`                                         | Accent text/links; light 5.69:1 on white, dark 6.27:1+ on dark surfaces |
| `--accent-hover`       | `#0952c9`                                                     | `#a8c8ff`                                         | Accent hover (text/links)                                               |
| `--accent-solid`       | `#0b5ce6`                                                     | same                                              | Solid accent fills (primary buttons); white text on it 5.69:1           |
| `--accent-solid-hover` | `#0952c9`                                                     | same                                              | Solid accent fill hover                                                 |
| `--accent-tint`        | `#e8f1fe`                                                     | follows `--dash-surface-subtle` in the dark shell | Selected-item and chip backgrounds                                      |
| `--accent-tint-border` | `#c3d9fb`                                                     | follows `--dash-border` in the dark shell         | Border on accent-tint fills                                             |
| `--good`               | `#157539`                                                     | `#5fd68f`                                         | Success text and borders                                                |
| `--danger-text`        | `#b3261e`                                                     | `#f6b3bf`                                         | Error text and icons                                                    |
| `--danger-solid`       | `#b42318`                                                     | same                                              | Solid destructive fills such as the unread badge                        |
| `--on-solid`           | `#fff`                                                        | same                                              | Text on a solid accent, danger or dark fill                             |
| `--shadow-card`        | `0 1px 2px rgb(10 31 68 / 4%), 0 8px 24px rgb(10 31 68 / 4%)` | `none`                                            | Resting card elevation                                                  |
| `--shadow-popover`     | `0 12px 32px rgb(10 31 68 / 16%)`                             | `0 12px 32px rgb(0 0 0 / 45%)`                    | Floating panels                                                         |
| `--font-sans`          | Inter, set by `next/font`                                     | same                                              | Body font; defined by `app/layout.tsx`, read in `styles/reset.css`      |

The older screens (`globals.css`) use `--canvas`, `--surface`, `--ink`, `--muted` and `--border`.
Inside the dark shell these (and `--surface-subtle`, `--accent-tint`, `--accent-tint-border`) are
mapped to the `--dash-*` values, because they have no dark values of their own. Prefer the
`--dash-*` tokens in new CSS modules.

Dark theme stays navy-tinted rather than grey: canvas `#061226`, surface `#0a1e42`, ink `#e8eef9`,
muted `#a9bcda`, border `#1d335c`, link, focus and accent text `#8ab6ff` (the deep blue is
2.26-2.89:1 as text on dark surfaces and fails WCAG AA; solid fills keep `#0b5ce6` via
`--accent-solid`/`--dash-accent`), sidebar `#04122c` with the same solid blue active item.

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
6. Motion is transform/colour only, never opacity on text, and entrance animations are declared
   under `@media (prefers-reduced-motion: no-preference)`. Both the operating-system preference
   and the in-app reduced-motion setting collapse every animation and transition globally in
   `globals.css` (Batch 75: the OS preference previously stopped only the animations individual
   stylesheets named, so plain transitions kept running); do not rely on a per-component
   reduced-motion block as the only guard.

## Audit result

Clean Light Navy pass: every token above moved to the confirmed theme values in one token-first
change (`globals.css` `:root`, `.shell` in `dashboard-shell.module.css`, and the hardcoded indigo
fallbacks in the CSS modules), the sidebar active item became solid blue with white text, card
radius went to 16px with the subtle navy shadow, content padding and max-width opened up, and the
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
- Spacing inside the dashboard shell reads from `--dash-space-*`: Batch 93 converted the five
  pill modules (77 values) and Batch 109 converted every remaining in-shell module (230 values
  across 24 files, including the shell itself), each token holding the same pixel value it
  replaced, so nothing moves. The literal spacing that remains is off-scale values (for example
  6px, 10px, 14px, 18px, 22px) and the public/auth surfaces in `globals.css` and
  `public-page.module.css`, which sit outside the shell tokens.

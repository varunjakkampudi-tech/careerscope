# UI Verification

The application keeps its existing light/dark design tokens and dense workspace
layout. Shared improvements include a predictable responsive header, footer,
keyboard skip link, 40px header icon targets, safe-area gutters, reduced-motion
support, and matching browser-chrome colors when a theme is explicitly chosen.
The mobile/tablet header occupies two rows; sticky tables and drawers use the
same responsive height token.

Pages are loaded on demand with React lazy/Suspense. Login does not fetch the
private page chunks. The shell stays mounted while a destination loads, and the
existing error boundary offers recovery if a chunk fails. The leads list remains
virtualized. This change reduces the main app chunk from about 384KB to 212KB
uncompressed (113KB to 68KB gzip); shared vendor and destination chunks are
additional downloads, so these figures are not total page transfer sizes.

## Browser Check

Install the browser engines once:

```sh
npx playwright install chromium firefox webkit
```

Build the web app and start it first. `npm run test:ui` does not build or start it:

```sh
npm run build
npm run start:web          # production server on http://localhost:5280, keep it running
npm run test:ui            # in a second terminal, from the repository root
```

`test:ui` runs `scripts/tests/check-ui.ts` against disposable PostgreSQL and
Redis services (it creates and drops its own `test_<uuid>` database and starts its own API). Each browser receives a synthetic owner account and
bounded fixture data. The check does not use personal credentials, saved leads or
provider APIs. Service and browser processes are cleaned up, including on failure.

Coverage includes:

- Chromium, Firefox and WebKit navigation and JavaScript errors.
- Leads at 320, 390, 768, 1024 and 1440px viewport widths.
- Profile, Search, Settings and Applications at 320px.
- Page overflow, header overlap, sticky offsets and minimum profile target size.
- Deferred route downloads, light/dark screenshots and persisted theme selection.
- Native color scheme and browser chrome matching the selected theme.
- Keyboard skip navigation. WebKit uses Option+Tab, matching Safari's default
  macOS behavior when full keyboard link navigation is not enabled.

The static API server does not upgrade HTTP assets in development/test mode:
WebKit otherwise tries to load local JavaScript over nonexistent HTTPS. Production
retains the CSP upgrade directive and still requires HTTPS for login.

## Chromium acceptance run

Run on 2026-10-27 against a production build of the web app, Node 24.22.1, the project's local
PostgreSQL and Redis containers (the suite creates and drops its own `test_<uuid>` database) and
Playwright Chromium. The result is a pass for Chromium. Firefox and WebKit were not run in that pass; see the 2026-10-28 section below.

Commands, from the repository root:

```sh
npx playwright install chromium            # browsers were already present; nothing to download
npm run build                              # clean-dist, tsc -b, then the CSP wrapper (3 next builds)
npm run start:web                          # preview on http://localhost:5280
CAREERSCOPE_UI_BROWSER=chromium npm run test:ui
# focused reproduction used while diagnosing the settlement failure:
CAREERSCOPE_UI_SCENARIO=notification-panel-close-before-mutation CAREERSCOPE_UI_BROWSER=chromium   NODE_ENV=test DEPLOYMENT_ENVIRONMENT=development npm run test:ui
```

`test:ui` starts its own API on 127.0.0.1:5390, so that port must be free (a stale API from an
earlier session was holding it and was stopped). Final result: the suite printed
`chromium: search/export/cancellation, saved leads/notes/archive/conflicts, profile, logout, required
responsive-width checks passed` and `chromium: real two-account selector, session switching, keyboard,
eight-width reflow and axe passed` and exited 0. The focused scenario also passes.
`npm run test:visual` is a manual pixel-diff tool that needs a reference image per page; no
baselines are stored in the repository, so it was not run. The light and dark screenshots the
acceptance suite writes to `test-results/` are its visual output.

### Failures found and how each was resolved

Each run stopped at the first failure, so these were found one after another.

| #   | Failure                                                                                                                        | Kind                          | Cause and fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `getByRole('heading', { level: 1, name: 'Account security' })` never visible on `/settings` (three call sites)                 | Test defect                   | The page's only level 1 heading is "Settings"; "Account security" is a level 2 section heading. The axe helper waits for the level 1 heading, so the three calls now name "Settings".                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2   | `.source-options` locator never found on `/jobs`                                                                               | Test defect                   | The class moved into a CSS module, so its name is hashed. The test now selects `fieldset[aria-describedby="source-availability"]`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 3   | Expected "Resume storage capacity reached." after a 507                                                                        | Test defect                   | The resume panel shows the localized copy "Resume storage is full." The expected text was the old client message.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 4   | Settings page failed axe colour contrast in the dark theme (new check added in this pass)                                      | Product defect                | The settings panels used `--surface`, `--ink` and `--border`, which have no dark values, so they stayed white with light text. The dark shell now maps those tokens to the `--dash-*` values. The check, which toggles the dark theme on `/settings` and runs axe, now passes.                                                                                                                                                                                                                                                                                                                                                          |
| 5   | "Back to search" not disabled while "Sign out other sessions" is in flight                                                     | Product defect                | When the back button moved from the account security component into the settings page header, the guard was lost. `AccountSecurity` now reports `onBusyChange` and the page disables the button while a sign-out is pending.                                                                                                                                                                                                                                                                                                                                                                                                            |
| 6   | "notification panel close before mutation race never stopped issuing requests" (the long-standing Chromium settlement failure) | Test defect (instrumentation) | The zombie requests were reads the app had aborted when the document was replaced (the API log shows the abort 45 ms after the request). Chromium reports neither a failure nor a finish for those, so Playwright kept them in flight and the barrier waited out its 15 second deadline. Measured with the existing lifecycle probe: the request id had Playwright and CDP "started" only and the server "abort". `staleEarlierRouteRead` drops a GET fetch or script from an earlier route from the barrier. Current-route reads, writes, documents and images still count. It has a unit test in `scripts/tests/ui-requests.test.ts`. |
| 7   | Expected "No leads with status “Saved” yet. Save a job from Search to add one here." on `/saved`                               | Test defect                   | The saved scope says "jobs"; "leads" is the applications scope wording. The expected strings now match the saved scope.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 8   | Intermittent timeout on `#job-source-lever-reason`                                                                             | Product and test defect       | While the source catalog loads, each source checkbox had `aria-describedby` pointing at a reason element that is not rendered until the catalog answers (a dangling reference). The product now sets the reference only once the entry is known, and the test waits for it.                                                                                                                                                                                                                                                                                                                                                             |
| 9   | No "Mark as read" button in the notification panel after the fixture reset                                                     | Test defect                   | Earlier steps edit and complete the interview round, and the list only shows a reminder for a still-scheduled round with a matching reminder time (completing a round retires its reminder by design). The fixture now restores the round to scheduled and re-arms the reminder.                                                                                                                                                                                                                                                                                                                                                        |
| 10  | `/settings` after sign-out waited for "Account security"                                                                       | Test defect                   | Owner A has signed out, so an anonymous visit correctly shows account selection. The test now expects "Select test account" and asserts account security is not shown.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

Transient: one run stopped at start-up with a PostgreSQL `statement timeout` while creating the
test database; the rerun was unaffected.

### Firefox and WebKit run (2026-10-28)

The settlement allowance `staleEarlierRouteRead` is now gated to `engine === 'chromium'`, because the
cancelled-fetch behaviour behind it was measured only in Chromium. Firefox and WebKit keep every
request in the barrier. Same setup as above (production build, `next start` on 5280, Node 24.22.1,
throwaway PostgreSQL and Redis containers), run with `CAREERSCOPE_UI_BROWSER` set to each engine:

| Engine   | Result                                                                |
| -------- | --------------------------------------------------------------------- |
| Chromium | Pass after the gating change (both result lines printed, exit 0).     |
| WebKit   | Pass with the allowance disabled (both result lines printed, exit 0). |
| Firefox  | Failed at that point; fixed, see the next section.                    |

### Settlement allowances and hosted status

One Chromium-only allowance, `staleEarlierRouteRead` in `scripts/tests/ui-requests.ts`, keeps the
request-settlement barrier from waiting on requests the browser never reports as finished. It drops a GET
from an earlier route that is a fetch or a script, or an image whose pathname is exactly `/_next/image`
(the Next image optimiser request behind the brand logo, cancelled when navigation starts). The caller
passes the request pathname; an omitted or empty pathname disables the image case, which a unit test pins.
Every other image, write, document and current-route read still counts, and Firefox and WebKit keep every
request.

Commit 91bdb45 added the `/_next/image` case. Its hosted result is no longer pending: the Services,
integration, and browser suites job passed three times on a300856 with the browser suite only (dispatched
runs 41185733604, 41186037765 and 41186340898), and the push run for a300856 also passed; see
[FOUNDATIONS](FOUNDATIONS.md) item 1.05. The flake rate across repeated hosted runs is not measured, so three
passes are a small sample.

Commit da62f86 also made the two `waitForResponse` predicates that read a JSON body
(`waitForSearchStatusResponse` and the search-list wait for the cancelled run) tolerate a body that
Chromium evicts before it is read on a loaded runner. A response whose body cannot be read does not match,
and the wait continues for the next poll response instead of failing.

### Firefox CSP eval finding and fix (2026-10-28)

Reproduced against the production build (`npm run build`, which reaches
`apps/web/scripts/build-with-csp.mjs` through the web workspace build and the same `RUN npm run build` step the Dockerfile uses), served with `npm run start:web`. A
Playwright Firefox page listening to `console` and to `securitypolicyviolation` reported on every
page load, including `/`, `/dashboard`, `/settings` and `/jobs`:

```text
Content-Security-Policy: The page's settings blocked a JavaScript eval (script-src) ...
  (Missing 'unsafe-eval')   file: /_next/static/chunks/30bhl6h79whkg.js  line 1, column 25223
securitypolicyviolation: violatedDirective=script-src, blockedURI=eval, sourceFile=same chunk, column 25223
```

Column 25223 of that chunk is zod 4.6.7's `allowsEval` probe, `try { Function(""); return true } catch {
return false }`. zod runs it while building its first object schema, to decide whether it may
compile a faster parser with `new Function`. The throw is caught, so nothing breaks, but Firefox
logs each blocked eval as a console error. Chromium and WebKit did not fail on it in earlier runs, which is why only
Firefox failed. The other `Function(...)` strings in the bundles (core-js's `Function("return this")`
fallback and zod's `doc.compile()`) are never reached when the probe is skipped or returns false.

Fix at the source: `apps/web/src/lib/zod-config.ts` calls `z.config({ jitless: true })`, which makes
zod skip the probe and use its interpreted parser (same validation, no code generation). It is
imported first by the two browser modules that build zod schemas, `lib/api-schemas.ts` and
`components/job-search-view.tsx` (through `@careerscope/shared`). The CSP is unchanged: no
`'unsafe-eval'` was added. After the change the same probe reports no console message and no
violation on those four routes.

The check's console classifier now also matches the hyphenated "Content-Security-Policy" that
Firefox writes, so a future CSP violation is reported as `CSP violation` instead of an unclassified error.

One test change was needed for a timing race that the fix exposed. With zod's probe removed, page
timing shifted by milliseconds and WebKit (twice) and, under load, Chromium began to fail the
authenticated journey with `resource HTTP 401 at /api/searches`. That is the Jobs page's 5-second
poll landing just after the export-expiry step deletes the owner's session rows on purpose; it gets
the same real 401 as the export request. Proof it is a race and not a product regression: with the
zod change disabled, WebKit passed; with it enabled, WebKit failed twice with that single error. The
error is now in `expectedAuthenticatedJourneyConsoleErrors` with the same rationale as the existing
`/api/leads` and `/api/profile/accessibility` entries; the assertions after it (the shell reaches
account selection) are unchanged.

Final acceptance, production build, `next start` on 5280, Node 24.22.1, throwaway PostgreSQL and Redis
containers, one engine at a time with nothing else running (`CAREERSCOPE_UI_BROWSER` set per engine):

| Engine   | Result                                   |
| -------- | ---------------------------------------- |
| Firefox  | Pass: both result lines printed, exit 0. |
| Chromium | Pass: both result lines printed, exit 0. |
| WebKit   | Pass: both result lines printed, exit 0. |

### Current hosted cross-browser acceptance (2026-11-06)

The pull-request workflow for PR #24 passed its full browser, accessibility, keyboard and responsive
step on exact head `faaff952a43bd7f23db6caaf545d704a994a8e50` (run `42250586504`). For every
pull-request event, `.github/workflows/ci.yml` sets `CAREERSCOPE_UI_BROWSER=all`; the successful
`npm run test:ui` step therefore covers Chromium, Firefox and WebKit. The quality-gates and
production-image jobs also passed on that SHA. Optional performance, soak and recovery jobs were
skipped and are not counted as browser evidence.

This verifies the owner roadmap's Stage 01 item 1.08 for the current code. Final Stage 01 browser, accessibility, keyboard, responsive, integration and quality-gate acceptance passed on closing merge
commit `397025bdd43ae293a081e2728fadc67dafb62df1` in hosted run `42310969989`.

### Environment limits

- All three engines pass. They were run only on the one Windows host.
- Pixel comparison runs against one thousand and twenty tracked baselines at 320px (narrow core screens and loading skeletons), 390px, 768px (tablet) and 1280px (mocked authenticated session, frozen clock): the public sign-in screen and every public route (home, features, how-it-works, about, contact, grievance, resources, the four built-in guides and the published-guide shell) in light and dark themes, every signed-in route's empty or restricted state in both themes, and populated states in both themes for every route that can hold owner data (dashboard, saved, applications, insights, jobs, resume, skills, settings, preparation) with synthetic, labelled sample data, plus every route/state/theme/width combination in Telugu and Hindi (three hundred and forty screens per language, derived from the English set), with the stored interface language seeded and each capture proving its localized chrome, document language and registration-closed note, plus the open overlay states (account menu, notifications panel and command palette at every width, the mobile More sheet at 390px, both themes and all three languages, opened over the populated dashboard by clicking their real triggers and proving the overlay opened in its own language inside the viewport with no horizontal overflow), plus the auth-notice and route-failure states (expired-session and rate-limited sign-in notices, not-found, and workspace unavailable on both sides of the session boundary with the session read failing, both themes at every width and in all three languages, each capture proving its failure text in its own language and either the registration-closed note or the absence of any sign-up claim), plus the published-guide states (the resources-index card, the populated guide from a synthetic labelled sample snapshot, its held-open loading note and its missing-slug state) and the route error boundary recovery card (reached by a deterministic render error forced in the capture harness only, proving its localized Try again and Go to dashboard actions inside the viewport with no sign-up claim), both themes at every width and in all three languages, plus the modal dialog states (the blocking legal-acceptance dialog over the populated dashboard with acceptance required, checkbox unticked and accept disabled, and the interview drawer over the deep-linked interviewing sample lead opened by its real trigger with an honestly empty organizer, both themes at every width and in all three languages, each capture proving its dialog opened in its own language, stayed inside the viewport and caused no horizontal overflow or unmocked API read), plus the loading skeleton states (the public route loader and the in-shell workspace skeleton, each held open by delaying the target route's script chunk during a real navigation, both themes at every width including 320px and in all three languages, each capture proving its skeleton bars and localized loading text in the named theme inside the viewport with no horizontal overflow or unmocked API read, the public loader offering no sign-up claim), plus the 320px narrow regime for the core settled screens (sign-in and the populated dashboard, saved, applications and jobs routes, both themes and all three languages, each capture proving every bottom-tab label fits its column). The static catalogue/status routes and the flagged-off or candidate-restricted routes have no distinct populated state; their empty/restricted baselines are the honest screens.
- The suite takes about seven minutes after a build and needs the Docker services in `.env`.

## Limits

These are automated checks against current Playwright browser engines, not a
guarantee for every browser version or physical device. Actual iOS/Android devices,
browser extensions, assistive technology and production TLS/proxy behavior need
separate deployment/device testing. The script expects a same-origin build, not a
build configured with an external `VITE_API_BASE_URL`.

## Stitch v2 visual regression (1440/768/390 + design diff)

The standard suite above baselines every route/state/theme/language at
1280/768/390/320 against itself. The Stitch regime extends the same
harness (`scripts/tests/visual-regression.ts`, matrix in
`scripts/tests/visual-stitch-matrix.ts`) for the v2 "Fresh Path" design
implementation:

```sh
npm run build && npm run start:web   # production server on 5280
npm run test:visual:stitch:core      # landing, dashboard, sign-in x 1440/768/390
npm run test:visual:stitch           # full matrix: 26 routes + 14 states x 3 widths (120 screens)
```

- Every app route (design route map `/app/<route>` = app `/<route>`) is
  captured settled/populated at desktop 1440x900, tablet 768x1024 and
  mobile 390x844, plus the states the harness can force through its
  existing mocks: loading (route + workspace + guide), empty
  (dashboard, saved, missing guide), error (route boundary, workspace
  unavailable, expired session, rate-limited sign-in), 404, sign-in
  validation (invalid email refused by the form), OTP success
  (check-your-inbox code step) and the legal-acceptance modal. Dark
  theme and Telugu/Hindi stay covered by the standard suite.
- Self-regression baselines live in `scripts/tests/visual-baselines-stitch/`
  as tracked `.png.b64` twins, like the main baselines. Landing,
  dashboard and sign-in baselines are committed; the remaining matrix
  rows report `missing-baseline` (never a pass) until they are written
  with `VISUAL_REGIME=stitch VISUAL_UPDATE=1` on the CI image after the
  design lands, after which `VISUAL_REQUIRE_BASELINES=1` makes a missing
  baseline fail.
- Landing and dashboard are also compared with the downloaded Stitch v2
  screenshots in `scripts/tests/visual-design-reference/` (landing
  desktop, dashboard desktop + mobile; tablet and landing-mobile
  screenshots were not downloaded and report `missing-reference`).
  Dummy data in the design (greeting name, target role, hero photograph
  and preview cards, activity chart, avatar initials, and the broken
  logo image inside the Stitch export) is masked with recorded reasons;
  the masked share and the height delta are reported beside the diff,
  and everything outside the masks is compared honestly. The design
  diff is report-only until `VISUAL_DESIGN_MAX_DIFF_PCT` sets a gate.
- Every run writes `test-results/visual-report-<regime>.json` and `.md`
  (diff % per route and viewport; `VISUAL_REPORT_JSON`/`VISUAL_REPORT_MD`
  override, `none` disables) and prints the summary. The self-regression
  gate defaults are unchanged (channel tolerance 8, max diff 0.05%) and
  can be overridden explicitly with `VISUAL_CHANNEL_TOLERANCE` /
  `VISUAL_MAX_DIFF_PCT`; effective values are recorded in the report.
  A run collects every screen's result, then exits non-zero on any
  gated failure.
- CI runs the core scope on pull requests and pushes to
  main/develop and the full matrix on the nightly schedule, appending
  the Markdown summary to the step summary.
- Recorded gaps: onboarding, offline and maintenance design screens
  have no app route yet; no Stitch screenshot is downloaded for
  sign-in, tablet dashboard or mobile landing. Closing a gap means
  adding the route/screenshot and its matrix row, never faking a pass.

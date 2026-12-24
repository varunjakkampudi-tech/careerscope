# Production checklist

## Current status (2026-12-22, Batch 167 checklist audit)

**176/328 verified (53.7%), 139 partial, 12 gated, 1 not-started**
(5.06 Workday, de-scoped). **Stages 1–4 are 50/57**; the seven remaining
items are external gates only — 2.05 registration (legal B-03),
2.06/2.10/2.12/4.11 (native Telugu/Hindi review), 4.06 (native
assistive-technology check) and 4.02 (deploy-time backfill + host-volume
encryption proof). Complete stages: 01 (15/15) and 03 (16/16).
Registration stays closed, no provider is activated, recruiter/referral
surfaces stay flagged off, and no release candidate has been cut. The
isolated VM deployment live-verified 2026-12-22 runs an earlier revision;
the current head still needs exact-head CI. Next promotable items and
their evidence requirements are in
[PROMOTION-EVIDENCE-PACK](readiness/PROMOTION-EVIDENCE-PACK.md):
18.01 and 20.12 on exact-head CI plus owner acceptance (18.01 also needs
the recorded legal-launch condition), 20.05 on exact-head CI plus owner
acceptance now that its exact-candidate browser journey exists locally
(save → candidate-confirmed apply → interview organizer → outcome → CSV
export, no auto-apply; local presence is not CI evidence),
19.18 after an observed green hosted scheduled run. Nothing is promoted
without that evidence.

Per-stage counts recomputed from
[OWNER-ROADMAP-TRACEABILITY.json](requirements/OWNER-ROADMAP-TRACEABILITY.json)
(the source of truth; never hand-count):

| Stage | Name                                                 | Verified | Partial | Gated | Not started |
| ----- | ---------------------------------------------------- | -------- | ------- | ----- | ----------- |
| 01    | Engineering foundations, architecture and governance | 15/15    | 0       | 0     | 0           |
| 02    | Authentication, registration and account security    | 10/14    | 3       | 1     | 0           |
| 03    | Candidate onboarding and professional profile        | 16/16    | 0       | 0     | 0           |
| 04    | Resume management and parsing                        | 9/12     | 3       | 0     | 0           |
| 05    | Multi-provider job discovery                         | 2/15     | 12      | 0     | 1           |
| 06    | Ghost-job, spam and fraud detection                  | 3/13     | 10      | 0     | 0           |
| 07    | Advanced matching and eligibility                    | 6/16     | 10      | 0     | 0           |
| 08    | Real-time job search and discovery                   | 9/12     | 3       | 0     | 0           |
| 09    | Saved jobs and application lifecycle                 | 10/14    | 4       | 0     | 0           |
| 10    | AI resume builder and dynamic tailoring              | 12/15    | 3       | 0     | 0           |
| 11    | Interview preparation and management                 | 12/14    | 2       | 0     | 0           |
| 12    | Notifications and workflow automation                | 11/17    | 6       | 0     | 0           |
| 13    | Recruiter and employer portal                        | 0/16     | 16      | 0     | 0           |
| 14    | Verified referrals and warm introductions            | 0/10     | 10      | 0     | 0           |
| 15    | Compensation and career insights                     | 7/13     | 6       | 0     | 0           |
| 16    | Admin, super-admin and moderation                    | 13/18    | 5       | 0     | 0           |
| 17    | Premium UI/UX and localization                       | 14/20    | 6       | 0     | 0           |
| 18    | Public website, SEO, legal and trust                 | 8/15     | 3       | 4     | 0           |
| 19    | Complete engineering, testing and automation         | 13/20    | 6       | 1     | 0           |
| 20    | Full application end-to-end acceptance               | 0/14     | 11      | 3     | 0           |
| 21    | Release automation and versioning                    | 4/14     | 8       | 2     | 0           |
| 22    | Final 100% completion audit and handoff              | 0/15     | 14      | 1     | 0           |

Everything below this header is the historical batch log; counts,
screen totals and server/landing statements in older entries describe
their own checkpoint and are superseded by this header where they
conflict. The visual baseline set is now 1,020 screens (see
[SCREENSHOT-COVERAGE-AND-NEXT-PROMOTABLE](readiness/SCREENSHOT-COVERAGE-AND-NEXT-PROMOTABLE.md));
older 912/930 figures are history, not current coverage.

- Batch 152 (local only, push queued for owner): 17.19 visual baselines grow eight hundred and thirty-four to nine hundred and twelve screens — the loading skeleton states (public route loader and in-shell workspace skeleton, each held open by delaying the target route's script chunk during a real navigation from a settled start screen) at 320px/390px/768px/1280px and the 320px narrow regime for the core settled screens (sign-in and populated dashboard, saved, applications and jobs), both themes, twenty-six English screens derived again in Telugu and Hindi, seventy-eight new baselines, all eight hundred and thirty-four prior baselines byte-unchanged, captures must prove skeleton bars and localized loading text in the named theme inside the viewport with no horizontal overflow or unmocked API read, the public loader offers no sign-up claim and its start screen carries the registration-closed note, narrow captures prove every bottom-tab label fits its column; screenshot audit found and fixed bottom-tab Dashboard/Applications labels clipping inside their 48px columns at 320px (narrow regime tightens the bar and widens the longest labels' columns, capture now refuses a clipped tab label, 390px rendering unchanged, no prior baseline moved); local compare pass on all seventy-eight new screens, seventy-four at zero changed pixels and four with nine antialiasing-noise pixels, full nine hundred and twelve screen compare in exact-head CI, registration closed. Exact-head CI and owner acceptance open. No promotion; 167/328 unchanged.
- Batch 151 (local only, push queued for owner): 17.19 visual baselines grow seven hundred and ninety-eight to eight hundred and thirty-four screens — the modal dialog states (blocking legal-acceptance dialog over the populated dashboard with acceptance required, checkbox unticked and accept disabled, nothing accepted by the capture; interview drawer over the deep-linked interviewing sample lead opened by its real trigger with an honestly empty organizer; both themes at 390px/768px/1280px, twelve English screens derived again in Telugu and Hindi, thirty-six new baselines, all seven hundred and ninety-eight prior baselines byte-unchanged, captures must prove the dialog opened in its own language, is modal, stayed inside the viewport, caused no horizontal overflow or unmocked API read, legal checkbox unticked with accept disabled, drawer focus on its localized close button); screenshot audit found and fixed the legal consent checkbox inheriting global text-field geometry (roughly 48px box) to the standard 18px checkbox box (legal baselines regenerated after the fix, no prior baseline moved); compare pass on all eight hundred and thirty-four screens, seven hundred and seventeen at zero changed pixels and one hundred and seventeen with one to eleven antialiasing-noise pixels, registration closed. Exact-head CI and owner acceptance open. No promotion; 167/328 unchanged.
- Batch 150 (local only, push queued for owner): 17.19 visual baselines grow seven hundred and eight to seven hundred and ninety-eight screens — the auth-notice and route-failure states (expired-session and rate-limited sign-in notices, not-found, workspace unavailable on both sides of the session boundary with the session read failing 500; both themes at 390px/768px/1280px, thirty English screens derived again in Telugu and Hindi, ninety new baselines, all seven hundred and eight prior baselines byte-unchanged, captures must prove their failure text in their own language, theme and document language, expired/rate-limited keep the registration-closed note and not-found/workspace-unavailable prove no sign-up claim); screenshot audit found and fixed the rate-limited notice silently dropped in the sign-in-unavailable branch, the signed-in pending/error shell ignoring the stored dark theme and lacking any heading, that card squeezed into the 76px tablet icon-rail column (capture now refuses a squeezed heading), and the unsigned workspace-unavailable screen as bare text (thirty-six workspace-unavailable baselines regenerated after the fixes, no prior baseline moved); compare pass on all seven hundred and ninety-eight screens, six hundred and eighty-one at zero changed pixels and one hundred and seventeen with two to eleven antialiasing-noise pixels, registration closed. Exact-head CI and owner acceptance open. No promotion; 167/328 unchanged.
- Batch 149 (local only, push queued for owner): 17.19 visual baselines grow six hundred and forty-eight to seven hundred and eight screens — the open overlays (account menu, notifications panel, command palette at 390px/768px/1280px and the Mobile 1 More sheet at 390px, both themes, opened over the populated dashboard by clicking their real triggers; twenty English screens derived again in Telugu and Hindi, sixty new baselines, all six hundred and forty-eight prior baselines byte-unchanged, captures must prove the overlay opened in its own language, stayed inside the viewport and caused no horizontal overflow); screenshot audit found and fixed command-palette rows centred by the global button flex rule (palette baselines regenerated after the fix, no prior baseline moved), notifications baseline their honest empty state; compare pass on all seven hundred and eight screens, six hundred and ninety-three at zero changed pixels and fifteen with four to nine antialiasing-noise pixels, registration closed. Exact-head CI and owner acceptance open. No promotion; 167/328 unchanged.
- Batch 148 (local only, push queued for owner): 17.19 visual baselines grow three hundred and sixty-two to six hundred and forty-eight screens — every Muse 5 desktop (1280px) and tablet (768px) route/state/theme combination derived in Telugu and Hindi (seventy-two desktop and seventy-two tablet screens per language; two hundred and eighty-six new baselines, all three hundred and sixty-two prior baselines byte-unchanged, captures prove localized chrome, document language, no horizontal overflow and the registration-closed note in te/hi on every unsigned screen, flagged-off routes keep their honest 403 cards), completing te/hi parity at mobile, tablet and desktop widths; contact-sheet audit found no new layout defect and no UI code changed (guide bodies remain English below localized title/summary with the limit stated on-page in te/hi, sample fixture data stays English as data); compare pass on all six hundred and forty-eight screens, six hundred and twenty-five at zero changed pixels and twenty-three with four to nine antialiasing-noise pixels, registration closed. Exact-head CI and owner acceptance open. No promotion; 167/328 unchanged.
- Batch 147 (local only, push queued for owner): 17.19 visual baselines grow two hundred and thirty-two to three hundred and sixty-two screens — every Mobile 1 (390px) route/state/theme combination derived in Telugu and Hindi (seventy-two screens per language: sign-in and ten public routes light/dark, sixteen signed-in empty/restricted routes both themes, nine populated routes both themes; one hundred and thirty new baselines, all two hundred and thirty-two prior baselines byte-unchanged, captures prove localized chrome, document language, no horizontal overflow and the registration-closed note in te/hi on every unsigned screen, flagged-off routes keep their honest 403 cards); contact-sheet audit found no new layout defect and no UI code changed (guide bodies remain English below localized title/summary with the limit stated on-page in te/hi, sample fixture data stays English as data); compare pass on all one hundred and forty-four te/hi mobile screens at zero changed pixels, registration closed. Remaining desktop/tablet te/hi combinations, exact-head CI and owner acceptance open. No promotion; 167/328 unchanged.
- Batch 146 (local only, push queued for owner): 17.19 visual baselines grow one hundred and forty-four to two hundred and thirty-two screens — the 768px tablet regime baselined for every route/state/theme combination covered at desktop width (seventy-two screens derived from the desktop entries) plus eight Telugu and eight Hindi core screens (sign-in, populated dashboard mobile/desktop, saved, applications, jobs, settings, public features; stored interface language seeded, captures must prove localized chrome, document language and the registration-closed note in their own language, `VISUAL_FILTER` runs one regime without regenerating the rest); screenshot audit found and fixed public-header Sign in wrapping under the brand at tablet widths, preparation selects/textareas rendering as white native boxes on the dark surface, and the applications analytics funnel printing raw English status names in te/hi (nine prior baselines regenerated deliberately, other one hundred and thirty-five byte-unchanged); compare pass on all two hundred and thirty-two (two hundred and twenty-four zero changed pixels, eight antialiasing-noise), registration closed. No promotion; 167/328 unchanged.
- Batch 136 (local only, push queued for owner): CI #1312 root cause reproduced locally — Chromium browser suite passes, visual regression fails on saved-mobile (32.707% changed) because Batch 128's manual clipper changed Saved without regenerating baselines; baselines regenerated deliberately, no check weakened. DNS/HTTPS correction: careerscope.tech live-verified 2026-12-22 (apex 200 via Caddy + HSTS, /api/health ok, www 301 to apex), superseding Batch 127-134 'cutover open / still preview' statements; deployed revision predates Batches 128-136, registration closed. UI fidelity audit vs selected Muse 5 + Mobile 1 (24 routes × desktop/tablet/mobile): tokens match, layout does not yet; first CSS fidelity steps applied, UI not claimed premium/pixel-faithful. No promotion; 167/328 unchanged.
- Batch 142 (local only, push queued for owner): 17.19 visual baselines grow sixteen to forty screens — every remaining signed-in route's settled empty/restricted state at 390px/1280px as base64 twins (flagged-off invitations/referrals/recruiter 403 unavailable cards, admin candidate state, stuck-loading capture refused, compare 0 changed, prior sixteen byte-unchanged); screenshot audit found and fixed blank tablet icon-rail destinations (nav SVG flex-shrank to 0px at 768px; icons flex-none 20px, browser suite asserts rail icon width); public footer now sits at viewport bottom on short pages; preview consent registry returns honest not_recorded entries instead of a Settings load error (unit-tested); 24 routes × desktop/tablet/mobile captured, registration closed. No promotion; 167/328 unchanged.
- Batch 143 (local only, push queued for owner): 17.19 visual baselines grow forty to seventy-four screens — dark empty/restricted variants for the thirteen signed-in routes that only had light baselines (all sixteen signed-in routes now carry both themes at 390px/1280px; flagged-off invitations/referrals/recruiter still 403 unavailable cards) plus populated light baselines for the core dashboard, saved, applications and insights routes with a synthetic, labelled fixture owner whose five sample leads are the single source for the pipeline, analytics and insights counts (status-filtered lead reads, populated capture must render its fixture text with no unmocked API read, compare 0 changed, prior forty byte-unchanged); populated audit found and fixed saved/applications lead cards floating mid-card under the global button centring rule; 24 routes × desktop/tablet/mobile captured, registration closed. No promotion; 167/328 unchanged.
- Batch 145 (local only, push queued for owner): public pages, sign-in and route-state screens honour the stored Muse 5 theme instead of always rendering light (base tokens carry the shell's exact dark values, page/wordmark gradients flip, signed-in screens unchanged); 17.19 visual baselines grow one hundred and two to one hundred and forty-four screens — sign-in dark plus every public route (ten sitemap routes) full-page in light and dark at 390px/1280px as base64 twins, unsigned captures must prove route/theme/h1/fixture text/registration-closed note/no overflow, guides list answers empty, sign-in light gains base64 twins, compare pass on all one hundred and forty-four (one screen three antialiasing-noise pixels, rest zero), prior one hundred and two byte-unchanged, registration closed. No promotion; 167/328 unchanged.
- Batch 144 (local only, push queued for owner): 17.19 visual baselines grow seventy-four to one hundred and two screens — populated light baselines for the remaining owner-data routes (jobs, resume, skills, settings, preparation) plus populated dark baselines for all nine populated routes at 390px/1280px, same synthetic labelled sample owner throughout (full search-detail shape, study plan covering the reported skill gaps, claims claimed-unverified/pending, consents not_recorded, marketing off; static and flagged-off/restricted routes have no distinct populated state and keep their honest empty/restricted baselines); captures refuse horizontal overflow and the populated resume capture waits for the debounced builder preview; insights populated baselines regenerated deliberately for the now-populated study-plan section, other seventy-two prior baselines byte-unchanged, compare 0 changed; screenshot audit fixed jobs source-outcome incoherence and unmocked profile claims/visibility reads, registration closed. No promotion; 167/328 unchanged.
- Batch 141 (local only, push queued for owner): Muse 5/Mobile 1 fidelity continued — sidebar ends with Help & Support (real contact page; More-sheet row too) instead of an email block, identity moves into the account menu header, stat cards carry truthful sublabels, inline error states render identical what/detail halves once (twelve duplicated-sentence call sites fixed at the shared component), public pages gain a footer and the sign-in-unavailable card states registration closed with real links; 17.19 visual baselines grow ten to sixteen screens (saved/jobs dark + applications empty state, base64 twins, compare 0 changed); 24 routes × desktop/tablet/mobile captured with account-menu proof and side-by-side, registration closed. No promotion; 167/328 unchanged.
- Batch 140 (local only, push queued for owner): Muse 5/Mobile 1 fidelity continued — topbar ends bell/avatar/name-role/chevron with theme and sign-out as labelled account-menu rows (no faked location; browser suite opens the menu first), public mobile header is brand + visible Sign in over one scrollable nav row, block error states are white 20px cards with icon tile and no duplicated title/message; 24 routes × desktop/tablet/mobile captured with account-menu proof and side-by-side, visual baselines regenerated deliberately (compare 0 changed), registration closed. No promotion; 167/328 unchanged.
- Batch 139 (local only, push queued for owner): Muse 5/Mobile 1 fidelity continued — sidebar brand-only block with concept nav rhythm (all 12 destinations fit 900px, none hidden), mobile topbar reduced to brand/search/bell/avatar with theme and sign-out as labelled More-sheet rows (browser assertions added), jobs source cards two-wide with one-line unavailable reason, result cards title-first with green match pill and tinted skill chips, dashboard job-card proportions; 24 routes × desktop/tablet/mobile captured with More-sheet proof and side-by-side, visual baselines regenerated deliberately (compare 0 changed), registration closed. No promotion; 167/328 unchanged.
- Batch 138 (local only, push queued for owner): Muse 5/Mobile 1 fidelity continued — CC0 photographic hero with exact left fade (docs/ASSET-CREDITS.md), 768px tablet icon-rail regime (mobile below 768px, browser assertions updated), non-dashboard routes on the shell content measure/left edge with one 960px settings form measure, dashed-card empty states with icon tile, mobile tab label fix; 24 routes × desktop/tablet/mobile captured with side-by-side, visual baselines regenerated deliberately (compare 0 changed), registration closed. No promotion; 167/328 unchanged.
- Batch 137 (local only, push queued for owner): structural UI fidelity to selected Muse 5 + Mobile 1 — full-width hero with journey card inside, full-width stats, Application Pipeline (/api/pipeline) and Upcoming Deadlines (saved offer deadlines) from real data, topbar ⌘K chip opening the command palette with generic User/Job Seeker, five-tab mobile bar + More sheet, denser public pages; 24 routes × desktop/tablet/mobile captured, visual baselines regenerated deliberately (compare 0 changed), registration closed. No promotion; 167/328 unchanged.
- Batches 129-132 (local, pending exact-head CI): networking contacts tracker (migration 0035, owner-scoped CRUD, cap 200, DSAR export/erasure, en/te/hi, never discovered/messaged/shared); LinkedIn profile checklist from the resume document only (no LinkedIn access) and downloadable standalone portfolio HTML (not published by CareerScope); career map Now/Next/Later/Done from saved-job gaps + study plan; seven deeper ATS checks, Minimal/Executive templates (migration 0036), truthful Features SEO copy/metadata and command-palette keywords. Gates: Batch 128 `063017e` CI #1306 waiting behind #1304 at writing, #1305 cancelled by concurrency; no promotion, 167/328 unchanged. Registration closed; Oracle backend health loopback-proven only, DNS/HTTPS cutover open.
- Batch 128 (local, pending exact-head CI): manual save-from-URL clipper on Saved (candidate-entered title/company/HTTPS link, en/te/hi, source `manual`, unscored, idempotent, saving fetches no page); Features SEO copy mentions it truthfully; duplicated-Batch audit wording fixed. Gates: CI #1303 green on Batch 126 `8d04139`; Batch 127 exact head `ba92243` CI #1305 pending at writing, no promotion; 167/328 unchanged. Registration closed; Oracle backend health loopback-proven only, DNS/HTTPS cutover open.
- Batch 127: Oracle shared-VM deployment live on loopback upstream 18100 behind shared Caddy (80/443), registration closed, health ok, daily backup timer + off-VM pull verified; DNS/HTTPS cutover, exact-head CI, owner acceptance, volume encryption and pen test/DAST still open; 167/328 unchanged.

Source of truth: [OWNER-ROADMAP-TRACEABILITY.json](requirements/OWNER-ROADMAP-TRACEABILITY.json)
(328 items, 22 stages). An item is **verified** only with real evidence:
tests run on the exact revision, file paths, and recorded results. Partial,
gated and not-started items are never rounded up.

**100% means ready for deployment** — every checklist feature implemented and
verified, checks green, deployment artifacts proven locally. It does not mean
"code exists". External gates (legal approval, provider permitted use, fresh
hosting, real env values) are listed in [BLOCKERS](BLOCKERS.md) and stay
separate from the percentage.

## Status at 2026-12-21 (develop, Batch 120 local pending CI; Batches 114-119 pushed `318f5de`, CI #1291 Quality gates failed (audit), fix in Batch 120)

- Verified: **167/328 (50.9%)** · Partial: 148 · Gated: 12 · Not started: 1
- Batches 34-85 are pushed to remote `develop`; exact-head CI #1226
  green on remote head `2dfc5a0` (Quality gates + Services,
  integration, browser, axe and visual suites). A rigorous
  item-by-item audit of every Batch 34-85 partial item promoted
  three more items whose only remaining gap was that CI evidence
  plus owner acceptance (outstanding, recorded as a limit): 19.13
  provider mock testing, 17.11 smooth motion and 17.13 English.
  Every other candidate stays partial or gated for the recorded
  external reasons (B-03/B-05/B-06/B-08, native/AT sign-off, live
  or paid activation, real moderator loop, release candidate).
- Batch 126 (local, pending exact-head CI): browser-suite fix — email-template text wraps instead of widening saved-lead detail; shared button style. Quality passed on #1301; Services browser step is the remaining exact-head proof.
- Batch 125 (local, pending exact-head CI): hosted Quality root-cause fix — 17.19 evidence now references tracked baseline base64 twins (git-ignored PNGs failed fresh-checkout traceability); email-template test wired into unit script.
- Batch 124 (local, pending exact-head CI): stage email templates on saved-lead detail (saved/applied/interviewing/offer), copy-only, candidate sends themselves, en/te/hi chrome; competitor gaps queued (manual clipper, contacts, LinkedIn checklist, portfolio export, career map, ATS depth, templates, salary/equity transparency). No auto-apply or employer email.
- Batch 123 (local, pending exact-head CI): synced Open Graph/Twitter cards with brand image on every public page, truthful WebSite/Article JSON-LD, canonical/sitemap/robots unchanged public-only; 1200x630 OG asset, landing at `/`, role keyword pages and Search Console remain owner/legal-gated, no ranking guarantee (18.10 evidence strengthened, 18.01 stays partial).
- Batch 122 (local, pending exact-head CI): signed-in saved-leads and jobs empty-state visual baselines at 390px/1280px light theme as base64 twins, jobs sources honestly unavailable; local compare 0 changed pixels on all ten baselines (17.19 stays partial).
- Batch 121 (local, pending exact-head CI): fastify lockfile entry hoisted to root so `@fastify/cookie` types resolve (fixes CI #1293 Quality/Services type failure on `093df47`); signed-in mutation-failure journey (mark-as-read 503 names failure, stays unread, retry recovers); stale 20.14/22.13 gap figures corrected to 167/328 (19.07/20.12 stay partial).
- Batch 120 (pushed `093df47`, CI #1293 Quality gates + Services type failure): fastify 5.12.8 to 5.12.10 security bump, lockfile regenerated; CI #1291 Quality gates audit step (19.07 stays partial).
- Batch 119 (pushed `318f5de`, CI #1291 Quality gates failed): `*.b64 text eol=lf` for baseline twins; fixes CI #1289 Quality gates eol failure (17.19 stays partial).
- Batch 118 (pushed `0da648c`, CI #1289 Quality gates failed): dashboard baselines tracked as base64 twins only; decoded PNGs git-ignored, audit manifest matches pushed tree (17.19 stays partial).
- Batch 117 (pushed `0da648c`, CI #1289 Quality gates failed): signed-in error journey extended to 429 rate-limited reads and dropped connection; named failure, never false empty, Retry recovers (20.12 stays partial).
- Batch 116 (pushed `59269db`, CI #1287 pending): dashboard visual baselines also stored as base64 text twins for text-only snapshot pushes; suite decodes the twin when the PNG is absent, update mode rewrites both (17.19 stays partial).
- Batch 115 (pushed `59269db`, CI #1287 pending): signed-in error journey — failed dashboard reads name the failure with working Retry, recovery clears into the honest empty state, mid-journey session expiry lands on sign-in (20.12 stays partial).
- Batch 114 (pushed `59269db`, CI #1287 pending): signed-in dashboard visual baselines at 390px/1280px in light and dark themes (mocked authenticated empty state, frozen clock, viewport capture) beside the sign-in baselines, dark hero contrast fix; local compare 0 changed pixels on all six (17.19/17.03 stay partial).
- Batch 113 (pushed `1d2fdba`, CI #1283 green): error-journey alert locator scoped by text; Next route announcer is also role=alert in Firefox (20.12 stays partial).
- Batch 112 (pushed `0294345`, CI #1280 browser-step failure): downloadable consent evidence receipt and possibly-closed notice for postings not observed in over 45 days, en/te/hi (12.17/18.13 stay partial).
- Batch 111 (pushed `0294345`, CI #1280 browser-step failure): strongly disjoint same-currency salary ranges keep postings apart in dedupe; merged fingerprint stable as provider coverage shrinks (5.09/5.11 stay partial).
- Batch 110 (pushed `0294345`, CI #1280 browser-step failure): rollback checker derives migration classes from SQL (`--migrations-dir`) and blocks operator misclassification (21.14 stays partial).
- Batch 109 (pushed `0294345`, CI #1280 browser-step failure): all in-shell spacing tokenised to `--dash-space-*` (230 values, 24 files, no visible change; 17.02 stays partial).
- Batch 108 (pushed `0294345`, CI #1280 browser-step failure): match dimension reasons localised via stable reason codes + bounded params rendered en/te/hi, legacy breakdowns fall back to English audit text (17.14/17.15 stay partial).
- Batch 107 (pushed `0294345`, CI #1280 browser-step failure): every-route working-flow browser journey (16 signed-in routes incl. direct-only invitations/recruiter/referrals, public routes, sidebar click navigation, registration-closed sign-in, 390/768/1440px, no overflow/rejections) and published-guide missing-slug loading-forever fix (20.12 stays partial).
- Batch 106 (pushed `3f19f39`, CI #1276 browser-step failure): error-journey session-retry fix for CI #1274 browser failure (20.12 stays partial).
- Batch 105 (pushed `989d7c1`, pending exact-head CI): total-compensation/benefits/currency policy in compensation fit (7.07 stays partial); promotes 8.09 on CI #1272 green, owner acceptance outstanding as recorded limit.
- Batch 104 (pushed `745e40e`, CI #1274 failed in browser step only): registration flip-readiness configuration matrix, exact legal flip pack, browser error/failure journey; registration stays closed (2.05 gated, 20.12 stays partial).
- Batch 103 (pushed `a1998bb`, CI #1273 green): distance/commute location grading from a deterministic city-coordinate table, approximate distance in match reasons, no geocoding (7.05 stays partial).
- Batch 102 (pushed `27d395f`, CI #1272 green): per-skill exclude/rename corrections for parsed skills (migration 0034); matching snapshots, recompute and settle comparison read the corrected view; correction saves enqueue recompute (7.02 stays partial).
- Batch 101 (pushed `e3c1c01`, CI #1271 pending): candidate cancellation polls run status and aborts in-flight provider requests, settles nothing, no retry (8.09 stays partial).
- Batch 100 (pushed `307fb59`, CI #1268 green): per-user daily AI quota (50,000 micro-USD/UTC day, migration 0033, owner-scoped counter, deterministic `budget-exhausted` fallback, gateway stays disabled; 10.07/10.14 stay partial).
- Batch 99 (pushed `12f86a4`, CI #1263 green): invite action from candidate search results and employer audit CSV export, en/te/hi (13.09/13.16 stay partial); promotes 8.08 on CI #1250 green, owner acceptance outstanding as recorded limit.
- Batch 98 (pushed `2eee548`, CI #1257 cancelled by newer heads; included in CI #1263 green tree): database-backed content editor, draft/review/publish with published-snapshot-only public reads, audited, admin editor en/te/hi (16.11 stays partial).
- Batch 97 (pushed, CI #1250 green): owner-downloadable privacy-request evidence receipts (12.17 stays partial).
- Batch 96 (local, pending exact-head CI): snapshot replay beyond the retained SSE window with validated client parsing (8.08 stays partial).
- Batch 95 (local, pending exact-head CI): custom application stages over built-in statuses (migration 0031), assign/delete, editor en/te/hi (9.05 stays partial).
- Batch 94 (local, pending exact-head CI): consenting-referrer directory behind the referrals flag, company-only entries, screen en/te/hi (14.04 stays partial).
- Batch 93 (local, pending exact-head CI): shared status pill system composed by five badge copies, statusBadge and organizer status; 77 literal spacing values tokenised (17.02 stays partial).
- Batch 92 (local, pending exact-head CI): durable AI usage ledger (migration 0030) for settled attempts, admin durable totals en/te/hi; gateway stays disabled (10.14/16.17 stay partial).
- Batch 91 (local, pending exact-head CI): member invitation flow behind the portal flag — invite/accept/decline/revoke/expire, in-app only, audited, dashboard en/te/hi (13.15 stays partial).
- Batch 90 (local, pending exact-head CI): one shared button
  system composed by saved-leads and interview organizer, plus
  stale-gap corrections (17.02 stays partial).
- Batch 89 (pushed c91c94d, CI #1232 pending): employer audit history
  cursor paging with load-older control (13.16 stays partial).
- Batch 88 (pushed 8d9759a, CI #1231 pending): status-colour design
  tokens with dark values and administrator reinstatement of a
  suspended candidate claim to pending review (17.02/16.05 stay
  partial).
- Batch 87 (pushed bb2a28b, CI #1230 pending): release-gate workflow ready pack at
  infra/ (dispatch only; copy to .github/workflows via web UI,
  the push App lacks workflows permission) and
  RELEASE-READINESS counts synced and test-pinned (21.10/22.12 stay
  partial). Batch 86 pushed, CI #1227 green, 17.12 promoted.
- Batch 86: the last nine bare
  alert/status role sites migrate to the shared `NoticeState`
  (new `as` element choice plus aria-label/style passthrough),
  markup and live-region behaviour unchanged, zero bare sites
  pinned by test (17.12/17.02 stay partial); existing test
  evidence mapped for 17.19/18.01, so 315/328 items carry CI-run
  test evidence (22.03 stays partial).
- Batch 85: compensation breakdown correctness (15.03/5.04/5.05 —
  Ashby equity-percentage components keep their percent unit and are
  never annualised or totalled as cash; Lever and Recruitee stated
  salary ranges are recorded as the base component with no bonus or
  equity inferred; components are normalised and capped at the
  provider boundary; job cards show full ranges, stated percentages
  and a total only when every component sums in one currency, with
  en/te/hi labels). Items stay partial, no promotion: offline
  fixture evidence only, no live provider data (B-06), and te/hi
  copy is not native-reviewed.
- Batch 84: candidate reporting reaches moderators (6.10 — a
  suspicious-posting feedback reason opens one moderation case per
  reporter and posting in the same transaction as the feedback
  write, subject is the posting fingerprint, no free-text details;
  other reasons stay personal signals; a report alone never hides
  the posting, only a moderator decision can; en/te/hi
  confirmation copy, `reportedForReview` in the response) and
  per-source normalization acceptance (5.08 — a minimal synthetic
  listing from every registered source normalizes to the canonical
  Job shape with nothing invented, vocabulary-only sources
  explicit, cross-source fingerprint equality pinned). Both items
  stay partial, no promotion: no real report has been moderated,
  no live provider data exists (B-06), and te/hi copy is not
  native-reviewed.
- Batch 83: Skills and AI Assistant routes replace the last two
  disabled "Soon" navigation items (15.11/17.02/17.12 — `/skills`
  shows the candidate's own missing skills and study plan through
  one shared component with Career insights, no fabricated courses;
  `/ai-assistant` honestly reports the session AI state, off by
  default, and links the existing bullet-wording, preparation,
  email-check and matching-transparency tools, with no chat, model
  claim, provider call or auto-apply; 23 new en/te/hi keys,
  hard-coded baseline stays 0; sidebar, mobile nav and command
  palette link all twelve items). 15.11, 17.02 and 17.12 stay
  partial and 19.14 stays gated, no promotion: learning-path
  content does not exist, no AI feature is enabled, and te/hi copy
  is not native-reviewed.
- Batch 82: remaining localization debt cleared (17.13/17.14/17.15
  — job search, resume field corrections, matching transparency,
  dashboard shell and brand logo moved from hard-coded English into
  the en/te/hi catalogue, 88 new keys, English byte-identical except
  the interface-language help text, whose "many screens remain in
  English" claim stopped being true; match dimension labels
  localized by stable dimension id in the transparency page and the
  per-job breakdown, known run statuses and source outcomes
  localized by stable id with unknown values rendered as received;
  hard-coded-string baseline 27 to 0, debt list empty, checker and
  its test pin zero). All three items stay partial, no promotion:
  match reasons, salary and trust detail still arrive as English
  engine/source data, and te/hi copy is not native-reviewed.
- Batch 81: resume panel and profile privacy claims localization
  (17.13/17.14/17.15 — both sections moved from hard-coded English
  into the en/te/hi catalogue, 100 new keys, English byte-identical,
  known resume statuses localized with unknown statuses rendered as
  received, multi-slot labels filled in one pass so substituted
  text cannot fill the wrong slot, claim delete now sends its CSRF
  token header; hard-coded-string baseline 71 to 27, both
  components leave the debt list). All three items stay partial, no
  promotion: 27 hard-coded strings remain elsewhere, match
  dimension labels/reasons are still English engine data, and te/hi
  copy is not native-reviewed.
- Batch 80: profile editor localization (17.13/17.14/17.15 — the
  whole candidate profile screen moved from hard-coded English into
  the en/te/hi catalogue, 85 new keys, English byte-identical,
  three-slot step progress filled in one pass so substituted text
  cannot fill the wrong slot; hard-coded-string baseline 130 to 71,
  profile editor leaves the debt list). All three items stay
  partial, no promotion: 71 hard-coded strings remain elsewhere
  (including the resume panel and privacy-claims sections embedded
  in this screen), match dimension labels/reasons are still English
  engine data, and te/hi copy is not native-reviewed.
- Batch 79: saved-leads and applications localization
  (17.13/17.14/17.15 — the whole saved-leads screen moved from
  hard-coded English into the en/te/hi catalogue, 147 new keys,
  English byte-identical including lowercase confidence values,
  two-slot messages filled in one pass so substituted text cannot
  fill the wrong slot; hard-coded-string baseline 210 to 130,
  saved-leads leaves the debt list). All three items stay partial,
  no promotion: 130 hard-coded strings remain elsewhere, match
  dimension labels/reasons are still English engine data, and te/hi
  copy is not native-reviewed.
- Batch 78: interview-organizer and preparation localization
  (17.13/17.14/17.15 — both screens moved from hard-coded English
  into the en/te/hi catalogue, 87 new keys, English byte-identical
  including lowercase format/status values and answer-kind slugs,
  user-entered titles/labels filled through functions so typed text
  cannot fill the wrong slot; hard-coded-string baseline 254 to 210,
  both files leave the debt list). All three items stay partial, no
  promotion: 210 hard-coded strings remain elsewhere, preparation
  check/question/limitation content is still English engine data,
  and te/hi copy is not native-reviewed.
- Batch 77: dashboard localization (17.13/17.14/17.15 — the whole
  dashboard moved from hard-coded English into the en/te/hi
  catalogue, 74 new keys, English byte-identical, activity slots
  filled through functions/count-first so user-entered text cannot
  fill the wrong slot; hard-coded-string baseline 290 to 254,
  dashboard leaves the debt list). All three items stay partial, no
  promotion: 254 hard-coded strings remain elsewhere, match
  dimension labels/reasons are still English engine data, and
  te/hi copy is not native-reviewed.
- Batch 76: career-links and resume-preview localization
  (17.13/17.14/17.15/4.06 — the career-resources screen and both
  resume previews moved from hard-coded English into the en/te/hi
  catalogue, 23 new keys, English byte-identical, resource filter
  matches the category in the interface language and in English,
  two-slot messages fill the count before the user-typed filter;
  hard-coded-string baseline 299 to 290, three files leave the debt
  list). All four items stay partial, no promotion: 290 hard-coded
  strings remain elsewhere, match dimension labels/reasons are still
  English engine data, and te/hi copy is not native-reviewed.
- Batch 75: operating-system reduced-motion guard and NoticeState
  live-region passthrough (17.11/17.12/17.02 — the OS
  `prefers-reduced-motion: reduce` preference now gets the same
  universal animation/transition guard in `globals.css` as the
  in-app setting, where before it stopped only the animations
  individual stylesheets named and plain transitions kept running;
  `NoticeState` passes optional `ariaLive`/`ariaAtomic`/`lang`
  through to the same `<p>`, four notices declaring those
  attributes migrated to it and two what-failed + detail errors
  moved to `ErrorState` inline with identical text, shrink-only
  baseline 15 to 9, reduced-motion guard test added). All three
  items stay partial, no promotion: motion is guarded but not
  visually re-accepted, no browser/visual-baseline run was done
  locally, and 9 bare role sites remain (route-level, live regions
  containing controls, span badges).
- Batch 74: CMS admin registry view and NoticeState children
  migration (16.11/17.12 — read-only admin content registry
  section gated on `analytics:read` like the other read-only
  admin sections, listing slug, route, status, version, allowed
  next transitions and validation problems from the new pure
  `contentAdminSummary` helper, with English/Telugu/Hindi copy
  stating publishing still means a reviewed code change and no
  editor, scheduling or per-entry author exists; Telugu/Hindi
  not native-reviewed; `NoticeState` accepts `children` as an
  exclusive alternative to `message` with identical rendered
  markup, and 32 bare multiline/children role sites migrated,
  shrink-only baseline 47 to 15). Both items stay partial, no
  promotion: no CMS editor exists and 15 bare role sites remain
  (route-level, controls, extra live-region attributes, span
  badges, what-failed + detail errors for `ErrorState`).
- Batch 73: offline Outlook job-alert parser and provider mock
  coverage (12.13/19.13 — Microsoft Graph message shape parsed
  through card extraction shared with Gmail: allowlisted alert
  sender domains, actual sender wins over on-behalf identity,
  spoofing and look-alike domains yield nothing, bounded HTML
  bodies only, attachments never read, canonical board links,
  low-confidence snippets under the new `outlook` source id,
  snippet-only and denied by the permission policy; registered
  provider always unavailable with an explicit reason, no
  credentials accepted, no network request; synthetic fixture
  suite in `test:domain` plus registry assertion, Gmail suite
  unchanged). 12.13 moves not-started to partial on offline
  evidence only and 19.13 stays partial, no promotion: no mailbox
  is connected and activation still needs Microsoft publisher
  verification, approved legal pages (B-03), consent/token
  lifecycle, read-only sync and permitted-use evidence (B-06).
- Batch 72: final engineering review and independent quality review
  report generator (22.13/20.14 —
  `npm run release:engineering-review`, deterministic JSON by default
  or `--format markdown`, `--report final-engineering`,
  `--report independent-quality` or `--report all`, from the
  traceability inventory only: 14 final-engineering review areas
  currently 9/14 verified (64.3%) and 12 independent-quality areas
  currently 0/12 verified, each mapped to one traceability item with
  code/test evidence paths, plus the whole-inventory summary —
  156/328 verified (47.6%, no partial credit), partial 158, gated 12,
  not-started 2, per-stage verified/total/percentage, complete stages
  1 and 3, Stages 1-4 50/57, gated/not-started ids, evidence coverage
  code 328/328 and test 311/328 with the 17 items lacking test
  evidence listed; READY only when every area and item is verified,
  the evidence mapping is complete and no manual gap remains,
  otherwise NOT READY with sorted reasons, registration closed;
  declared manual gaps carried in the reports — no final engineering
  or independent quality review at a release candidate, no RC cut, no
  exact-head CI with batches 34-72 unpushed; stale unpushed range in
  the assurance/final-readiness generators corrected to 34-72;
  fail-closed on malformed inventory/definitions or a review area
  referencing a missing item, nothing written on CLI failure).
  22.13/20.14 stay partial, no promotion: the generator reads no
  source code, runs no test or browser session, claims no exact-head
  CI, registration closed (B-03).
- Batch 71: final release-readiness report generator (22.11/22.14/22.15
  — `npm run release:final-report`, deterministic JSON by default or
  `--format markdown`, from explicit `--version`/`--commit`/`--date`
  inputs validated as the evidence manifest validates them, repeatable
  `--artifact <path>` hashed with SHA-256 and size, optional
  `--ci-run-id`/`--ci-run-url`, the traceability inventory and the
  `docs/BLOCKERS.md` active-blocker table: release candidate artifact
  report (zero artifacts reported honestly as none retained, none
  invented), completion percentage recomputed from the inventory only
  (156/328 verified, 47.6%, verified/total with no partial credit,
  per-stage verified/total/percentage, Stages 1-4 50/57), and the final
  conclusion — READY only when every item is verified, zero active
  blockers remain, at least one artifact is retained and a CI reference
  is supplied, otherwise NOT READY with every sorted reason listed
  (unverified by status, 12 gated ids, active blockers
  B-03/B-05/B-06/B-07/B-08, no retained artifacts, no CI evidence),
  registration closed, declared manual gaps carried in the report (no RC
  cut/tag/GitHub Release, no exact-head CI on the current local head
  with batches 34-71 unpushed, B-03/B-06/B-05 gates open, owner approval
  required for tag/release/main sync); fail-closed on malformed
  inventory/blockers, duplicate ids, unknown status, invalid
  version/commit/date/CI inputs or missing/empty artifacts, nothing
  written on CLI failure). 22.11/22.14/22.15 stay partial, no promotion:
  no release candidate cut, no artifact retained by the generator
  itself, no exact-head CI claimed, registration closed (B-03).
- Batch 70: performance and CI validation evidence reports added
  to the assurance report generator (22.09/22.10 —
  `npm run release:assurance`, deterministic JSON by default or
  `--format markdown`,
  `--report security|accessibility|performance|ci|all`, built
  from the traceability inventory only: each report is an
  explicit ordered control list mapping to traceability item ids
  with mapped code/test evidence paths — performance 7 controls
  (performance/load testing, SSE/concurrency, SSE progress,
  scheduled workflow processing, cross-browser compatibility,
  failure injection, error/failure journeys), currently 4/7
  verified (57.1%), 3 partial; CI validation evidence 12
  controls (GitHub Actions CI, static checks, unit/domain,
  API/integration, database/migration, Redis/worker/outbox, API
  contract and cross-browser E2E tests, scheduled checks, test
  artifacts, test isolation, failed-release blocking), currently
  9/12 verified (75%), 3 partial — both NOT READY, unverified
  controls listed as blockers, declared manual gaps carried in
  the report (no production-like load test, no
  release-candidate performance report, no server running,
  isolated scripts workflow_dispatch only with regression limits
  rather than production targets, no exact-candidate final CI
  evidence, batches 34-70 unpushed so no exact-head CI on the
  current head, hosted scheduled-run evidence pending, workflow
  files not edited), registration closed, recruiter/referral
  surfaces flagged off and uncovered; READY only when every
  selected control is verified and no manual gap remains;
  fail-closed on a malformed inventory, duplicate ids, unknown
  status or a control referencing a missing item, nothing
  written on CLI failure). 22.09/22.10 stay partial, no
  promotion: living reports from the inventory only, not a final
  performance report or CI validation evidence, no load-test or
  exact-head CI evidence claimed, registration closed (B-03).
- Batch 69: security audit and accessibility report generator
  (22.07/22.08 — `npm run release:assurance`, deterministic JSON
  by default or `--format markdown`,
  `--report security|accessibility|all`, built from the
  traceability inventory only: each report is an explicit ordered
  control list mapping to traceability item ids with mapped
  code/test evidence paths — security 14 controls (OTP, rate
  limiting, sessions, unauthorized access, profile privacy,
  encrypted storage, admin MFA/RBAC, audit logs, security/privacy
  tests, dependency/secret scanning, scheduled checks,
  authorization/privacy), currently 9/14 verified (64.3%), 5
  partial; accessibility 12 controls (keyboard search/shortcuts,
  localization, responsive/mobile layouts, reduced motion,
  loading/error/empty states, WCAG 2.2 AA, screen-reader and
  accessibility testing, device checks), currently 5/12 verified
  (41.7%), 7 partial — both NOT READY, unverified controls listed
  as blockers, declared manual gaps carried in the report (no
  penetration test/DAST or release-candidate security audit, no
  screen-reader session evidence, automated axe is not full WCAG
  conformance, no real-device acceptance), registration closed,
  recruiter/referral surfaces flagged off and uncovered; READY
  only when every selected control is verified and no manual gap
  remains; fail-closed on a malformed inventory, duplicate ids,
  unknown status or a control referencing a missing item, nothing
  written on CLI failure). 22.07/22.08 stay partial, no
  promotion: a living report from the inventory only, not a final
  security audit or accessibility conformance report, no
  penetration-test, browser, screen-reader or exact-head CI
  evidence claimed, registration closed (B-03).
- Batch 68: candidate and admin journey report generator
  (22.04/22.06 — `npm run release:journeys`, deterministic JSON by
  default or `--format markdown`, `--journey candidate|admin|all`,
  built from the traceability inventory only: each journey is an
  explicit ordered step list mapping to traceability item ids —
  candidate 16 steps (registration/onboarding, profile/resume,
  discovery/matching, tailoring, application/interview/outcome,
  notifications, privacy/consent/export), currently 6/16 verified
  (37.5%), 6 partial, 4 gated; admin 13 steps (authentication/MFA,
  RBAC, dashboard, candidate/employer verification, company
  associations, moderation, complaints/appeals, privacy requests,
  authorization/privacy, audit logs, release status), currently
  7/13 verified (53.8%), 6 partial — both NOT READY, unverified
  steps listed as blockers, registration closed, recruiter journey
  22.05 gated and uncovered while recruiter surfaces stay flagged
  off; READY only when every selected step is verified;
  fail-closed on a malformed inventory, duplicate ids, unknown
  status or a step referencing a missing item, nothing written on
  CLI failure). 22.04/22.06 stay partial, no promotion: a living
  report from the inventory only, not final release-candidate
  journey evidence, no browser or exact-head CI evidence claimed,
  registration closed (B-03).
- Batch 67: blocker and gated-feature report generator (22.12 —
  `npm run release:blockers`, deterministic JSON or Markdown from
  the traceability inventory plus the `docs/BLOCKERS.md`
  active-blocker table: counts by status, verified percentage,
  gated and not-started items with id/title/stage, active
  blockers with id/blocker/affects/owner action — currently NOT
  READY, 12 gated, 2 not-started, 5 active blockers
  B-03/B-05/B-06/B-07/B-08, registration closed; READY only when
  nothing gated/unverified and no active blockers; fail-closed on
  malformed inventory or missing/malformed/duplicate blocker
  table) and rollback/version-compatibility checker (21.14 —
  `npm run release:rollback-check` from explicit from/to version
  and migration plus repeatable `--migration-class` for crossed
  migrations; same migration compatible, additive only
  compatible with schema-ahead warning, destructive/constraint/
  unknown/unclassified BLOCKED exit 1 stop-and-assess,
  roll-forward target refused, invalid inputs fail-closed;
  ordered steps with snapshot and personal-data dump warnings).
  22.12/21.14 stay partial, no promotion: local report/check
  tools only, migration classes operator-supplied and unverified
  against SQL, no live rollback exercised, no running server,
  registration closed (B-03).
- Batch 66: posting-decision recruiter notifications (12.06 —
  approve/reject on the posting action route notifies the
  employer's other owners/admins via the `recruiter` kind and
  fixed en/te/hi copy, recipients read in the decision
  transaction, actor and recruiter/viewer members excluded,
  identifier-only payload, preferences/quiet/digest honoured,
  enqueue after commit with logged failure, dedupe key carries
  the decision time so a later cycle notifies again, other
  actions notify nobody, flag-off 403 before any write) and
  in-place recovery resend/change-address (2.12 — 60-second
  resend countdown matching the API cooldown and
  use-a-different-email on the recovery code form, existing
  en/te/hi copy, generic response unchanged). 12.06/2.12 stay
  partial, no promotion: portal flagged off, registration closed
  (B-03), no producer retry after a logged enqueue failure,
  te/hi not native-reviewed.
- Batch 65: feature-matrix report generator (22.01/22.02/22.03 —
  `npm run release:matrix`, deterministic JSON or Markdown from the
  traceability inventory: counts by status/stage, per-item
  id/title/status, code and test evidence paths, mapping
  completeness — code 328/328, test 307/328, 21 items without test
  evidence — NOT READY while gated/unverified or mapping
  incomplete, registration closed, fail-closed on malformed/empty
  inventory, duplicate ids, unknown status) and release-candidate
  plan generator (21.03 — `npm run release:rc-plan` from explicit
  version/commit/date, ordered freeze → exact-head CI → full
  regression → evidence → changelog/notes → release gate → owner
  approval for tag/release/`main` sync, NOT READY blockers from
  traceability, creates no tag/release/deployment/network,
  fail-closed on invalid inputs). 22.01/22.02/22.03/21.03 stay
  partial, no promotion: local generators only, final audit and
  test-evidence mapping incomplete, no RC workflow automation,
  registration closed (B-03).
- Batch 64: talent pipeline board (13.12 — applicants grouped by
  stage in lifecycle order with per-stage counts, moves through the
  existing pipeline route, no skipped stages, en/te/hi) and employer
  audit history (13.16 — `audit:read` admin-and-above,
  `GET /api/recruiter/employers/:id/audit` flag-off 403 pre-DB,
  newest 100 employer-scoped employer/recruiter entries, allowlisted
  state only, no actor/candidate/member identifiers, dashboard
  section en/te/hi, preview 403). 13.12/13.16 stay partial, no
  promotion: recruiter portal flagged off, registration closed
  (B-03), no audit paging/export.
- Batch 63: hybrid ranking (7.15 — collected and recomputed results
  ordered by the bounded 75/25 blend, `match.ranking` evidence stored,
  headline score unchanged, excluded last, candidate text is
  skills/titles only, default search order reads hybrid score with
  older-run fallback, match evidence explains order en/te/hi) and
  interview scheduling UI (13.13 — employer proposes a future ≤8h
  window for accepted screening/interview invitations, candidate alone
  confirms/declines, either side cancels before start, no calendar
  invitation, parsers drop account references, preview 403, en/te/hi).
  7.15/13.13 stay partial, no promotion: live relevance unmeasured
  (B-06), recruiter portal flagged off, registration closed (B-03).
- Batch 62: currency normalization (15.02 — offer compare accepts
  explicit candidate `fxRate`+`fxDate`+`fxSource` together only,
  1 unit of second currency = fxRate units of first, conversion
  metadata + original amounts preserved, no-FX cross-currency 422,
  invalid/partial/future FX and same-currency-with-FX 400, panel
  en/te/hi inputs + dated/source note, never a live/market rate) and
  secret scanning (19.16 — `secrets:check` gate in aggregate check +
  test:unit over tracked text files, high-confidence patterns,
  placeholders/env names allowed, file+line+pattern findings only,
  fail-closed). 15.02/19.16 stay partial, no promotion: rate is
  candidate-supplied only (not fetched/stored/validated); scan is a
  local pattern scan, not hosted gitleaks/CodeQL, no history or
  entropy-only coverage; registration closed (B-03).
- Batch 61: AI bullet rewrite (10.07 — authenticated/CSRF/
  rate-limited `POST /api/resume-builder/bullet-rewrite`, env-built
  gateway singleton in the API process, disabled by default with
  deterministic fallback, $1 cap/ZDR/anti-invention checks in core,
  resume-builder UI en/te/hi honest AI-off copy, manual-apply only,
  preview deterministic-only/no fake AI) and AI quotas/cost (10.14 —
  secret-free enabled/state + request cost + in-process quota status
  in micro-USD, parser drops secret/identity fields). 10.07/10.14
  stay partial, no promotion: AI not activated (owner approval +
  permitted-use/privacy review required), ledger in-process only,
  no per-user cost quota, registration closed (B-03).
- Batch 60: candidate verification, claims-only (16.05 — Settings
  attestation that profile details are own + accurate, optional
  statement ≤500, strict body rejects identity-document fields,
  pending from none/rejected/withdrawn only, withdrawal clears
  statement + confirmations, admin queue/decision
  `candidates:read`/`candidates:decide` pending →
  `verified_claim`/`rejected`, `verified_claim` → `suspended`,
  audited same-transaction state-only, migration 0028 cascades
  for DSAR erasure, attestation in DSAR export, privacy draft
  updated, en/te/hi honest copy, parsers drop identity fields,
  preview honest-none + admin queue 403; identity is NOT
  verified, no documents/KYC/badge, suspended has no candidate
  recovery yet) and scheduled checks (19.18 — read-only
  `check-scheduled-checks` validator + npm script in the check
  gate: nightly cron, secret-scan step reachable on schedule,
  Dependabot npm/actions/docker weekly targeting develop,
  fail-closed named findings, fixture tests, workflow files
  untouched; hosted scheduled-run evidence still pending).
  16.05 not-started → partial, 19.18 partial; no promotion,
  registration closed (B-03).
- Batch 59: voice interview practice (11.11 — optional per-question
  read-aloud via browser `speechSynthesis` and dictation via
  `SpeechRecognition`/`webkitSpeechRecognition` into the local
  mock-interview answer box, interface language en-IN/te-IN/hi-IN,
  one activity at a time, stop/cancel, cleanup on unmount and
  question change, honest unavailable state, typing always works;
  CareerScope receives/uploads/stores no audio or transcript and
  makes no provider/model call, copy states the browser speech
  service terms apply; pure helpers unit-tested, en/te/hi, privacy
  draft updated, no new stored data) and workspace salary summary
  (15.09 — owner-scoped `GET /api/market/benchmarks` over own saved
  leads + search-collected postings, fingerprint-deduplicated,
  disclosed annual figures with stated currency only, per-currency
  groups never converted/merged, undisclosed excluded and counted
  only in coverage, groups under 5 suppressed to count with null
  median/p25/p75, labelled workspace-only/not a market benchmark
  in API and Insights UI en/te/hi, parser drops unknown fields,
  preview honest-empty). Traceability fix: 7.16 (Batch 34,
  relevance-evaluation evidence, gap already said stays partial)
  corrected not-started → partial. 11.11/15.09/7.16 partial; no
  promotion, registration closed (B-03).
- Batch 58: candidate-side invitations (13.11 — new
  `GET /api/recruiter/invitations`, flag-off 403 pre-DB, own
  invitations only, newest first, max 100, employer claimed
  name/domain + verification status, status/stage/timestamps, no
  other-candidate/recruiter identity/contact/photo selected;
  direct-only `/invitations` screen, no nav while gated,
  accept/decline only while `sent` via the existing decision
  route, message thread only while `accepted` via the existing
  messages routes (`mine` only), honest unavailable state on 403,
  empty/error states, parser drops identity fields, preview
  refuses 403) and team permissions UI (13.15 — per employer on
  `/recruiter`, admin-and-above only mirroring `team:manage`,
  members by user reference/role, add/role-change/remove via the
  existing members routes, owner-role grants only by an owner and
  no admin controls on an owner member, honest 409 last-owner/
  duplicate, 404 unknown and 403 owner-role errors, parser drops
  identity fields, preview refuses members routes 403, en/te/hi).
  Flagged off, registration closed (B-03). 13.11/13.15 stay
  partial; no promotion.
- Batch 57: recruiter messaging (13.11 — migration
  `0027_recruiter_messages`, cascade foreign keys, body 1-2000;
  `POST`/`GET /api/recruiter/invitations/:id/messages` flag-off
  403 pre-DB, participant-only (candidate or member +
  `candidates:search`, others/viewers plain 404), write only
  while `accepted` else 409, read while `accepted` else 404,
  thread cap 200, rate-limited writes, `mine` only — no sender
  identifier/name/contact/photo; audited
  `recruiter.message.create` identifiers/side only, body never in
  audit; privacy export `recruiterMessagesSent`, erasure by
  cascade, notice draft + coverage test updated; dashboard
  thread toggle per accepted applicant, parser drops identity
  fields, preview refuses 403) and registration UI (13.01
  create-employer form on the loaded dashboard wired to the
  existing route, pending-verification/nothing-published notice,
  flag-off form unreachable, preview refuses 403; 13.02
  owner-only verification-request button while
  unverified/rejected/suspended — route needs
  `employer:manage`, admin alone is not enough — pending note,
  no documents collected). No candidate-side invitations/
  messaging screen yet. Flagged off, registration closed (B-03).
  13.11/13.01/13.02 stay partial; no promotion.
- Batch 56: applicant review (13.08 —
  `GET /api/recruiter/employers/:id/applicants`, flag-off 403
  pre-DB, member + `candidates:search`, max 100
  most-recently-updated, reference/status/stage/timestamps,
  recorded `consentState`, skills only while consent is
  discoverable and not withdrawn, no name/photo/contact selected;
  dashboard panel per employer for recruiter-and-above with
  legal-next-stage buttons through the existing pipeline route;
  parser drops identity fields, preview refuses 403) and company
  profiles (13.03 — migration `0026_employer_company_profile`
  bounded description/industry/headquarters/https website;
  member-readable profile incl. viewer, `PATCH` requires
  `team:manage` (admin+), strict at-least-one-field, non-https
  website 400, audited `employer.profile.update` field names
  only; dashboard display + admin/owner edit form, viewer/
  recruiter read-only; preview refuses 403). No public company
  pages, profile member-visible only, no resume/contact review.
  Flagged off, registration closed (B-03). 13.08/13.03 stay
  partial; no promotion.
- Batch 55: referrer profile UI (14.01/14.03 — own profile
  status/association/availability/open requests/can-signal on
  `/referrals`, claim form storing only the work-email domain,
  verified claim locked, availability toggle only when
  signalling is allowed or turning off; profile loads only
  after requests succeed so the flagged-off state stands;
  preview refuses referral routes 403) and admin verification
  UI (16.06/14.02 — employer/referrer queues only with
  `employers:read`/`referrers:read`, status filter, claimed
  domains only, legal-transition decision buttons only with
  decide permission, flagged-off 403 shown honestly, preview
  refuses both queues). Flagged off, registration closed
  (B-03). 14.01/14.03/16.06/14.02 stay partial; no promotion.
- Batch 54: referral messaging UI (14.06 — thread on
  `/referrals` for accepted/introduced/completed requests,
  send only with both consents, paid wording refused;
  message responses return `mine` only, never `senderId`, so
  the other participant stays unidentified; preview refuses
  referral sub-routes) and outcome UI (14.09 — candidate-only
  forward-outcome form with explicit confirmation through the
  existing route, terminal states offer nothing). Flagged
  off, registration closed (B-03). 14.06/14.09 stay partial;
  no promotion.
- Batch 53: candidate referral requests (14.04 — new
  `GET /api/referrals/requests`, participant-scoped, newest
  first, capped 100, role/status/outcome/message/consents only,
  candidate sees claimed company name only and referrer sees no
  candidate identity; direct-only `/referrals` screen en/te/hi
  with request form using a shared referrer reference, no
  directory) and approval/rejection (14.07 — role/status actions
  mirroring the server table: referrer accept/decline/introduce,
  candidate withdraw, either side revoke with erase
  confirmation; existing decision route, outsiders 404, parsers
  drop identity fields). Flagged off, 403 before any database
  touch; preview refuses the list. 14.04/14.07 stay partial; no
  promotion.
- Batch 52: posting field editing (13.07 — new
  `PATCH /api/recruiter/postings/:id`, member + `postings:write`,
  draft/rejected/paused only else 409, rejected/paused return to
  draft with submitter/approver cleared, null expiry clears and
  set expiry must be future, rate-limited, audited
  `employer.posting.edit` identifiers/state/field-names only;
  dashboard edit form en/te/hi, viewer read-only) and consenting
  candidate search UI (13.09 — per-employer panel for
  recruiter-and-above through existing candidates/match,
  required/preferred skills, ranked reference/score/matched/
  missing only, no name/photo/contact, honest empty/error,
  unverified note instead of form, en/te/hi, new parsers).
  Flagged off, 403 before any database touch; preview refuses
  writes. 13.07/13.09 stay partial; no promotion.
- Batch 51: job creation/drafts UI (13.05 — new
  `GET /api/recruiter/employers/:id/postings`, member +
  `postings:read`, max 100, `submittedBySelf` only, no
  candidate data; `/recruiter` dashboard lists postings and
  creates drafts for recruiter-and-above roles, viewer
  read-only, en/te/hi) and approval/publishing UI (13.06 —
  per-status lifecycle actions through the existing action
  route; approve disabled with explanation for self-submitted,
  non-publish role or unverified employer, API enforces
  server-side). Flagged off, 403 before any database touch;
  preview refuses list and writes. No field editing or expiry
  setting. 13.05/13.06 stay partial; no promotion.
- Batch 50: referrer verification claim (14.01 —
  `POST /api/referrals/profile` claimed company + work email,
  only the email domain stored, claim pending with association/
  availability cleared, verified re-claim 409, audited
  `referral.verification.request`) and company association
  decision (14.02 — admin queue/decision `referrers:read` /
  `referrers:decide`, transition-validated, association only
  on work-email/company domain match, rejection/suspension
  clears association + availability, audited
  `referral.verification.decision`). No documents collected,
  no mailbox/domain-control proof; both flagged off, 403
  before any database touch. 14.01/14.02 stay partial; no
  promotion.
- Batch 49: team permissions management (13.15 —
  `GET/POST /api/recruiter/employers/:id/members`,
  `PATCH/DELETE .../members/:userId`, member + `team:manage`
  scoped, only an owner grants/removes/demotes the owner role,
  last owner protected (409), duplicate 409, unknown user/member
  plain 404, 100-member cap, audited `employer.member.add` /
  `.role` / `.remove` in the same transaction, identifiers and
  roles only, no invitation sent, no UI yet) and referral
  availability self-service (14.03 — `GET /api/referrals/profile`
  own profile or null with open requests + `canSignal`;
  `PUT /api/referrals/profile/availability` on only when
  verified + association verified + below cap else 409, off
  always allowed, no profile 404, audited
  `referral.availability.update`; company/identity not editable,
  verification flow still missing, no UI yet). Both flagged off,
  403 before any database touch. 13.15/14.03 stay partial; no
  promotion.
- Batch 48: recruiter interview scheduling (13.13 — propose a
  future ≤8h window for an accepted invitation in
  screening/interview, participant-only list, candidate-only
  confirm/decline, candidate/employer cancel, audited, details
  never in audit metadata; no calendar invite, no UI yet) and
  referral messaging (14.06 — participant-only thread after
  acceptance with both consents, paid wording refused, revocation
  deletes the thread, export covers sent messages and candidate
  schedules; no messaging UI yet). Both flagged off, 403 before
  any database touch. 13.13/14.06 stay partial; no promotion.
- Batch 47: invitation lifecycle (13.11 —
  `POST /api/recruiter/invitations`, verified employer +
  `candidates:search`, consenting candidate only with a plain 404
  otherwise, duplicate pair 409, `sent`/`invited` start;
  candidate-owner-only decision, accept → screening, decline →
  withdrawn stage; employer withdraw of sent/accepted; every step
  transition-validated and audited in the same transaction) and
  talent pipeline (13.12 —
  `POST /api/recruiter/invitations/:id/pipeline`, accepted only,
  screening/interview/offer/hired/rejected with no skipped stages,
  audited; no messaging transport, no contact/photo data, no UI
  yet; portal flagged off, 403 before any database touch).
  13.11/13.12 stay partial; no promotion.
- Batch 46: recruiting analytics (13.14 —
  `GET /api/recruiter/analytics?employerId=`, member +
  `candidates:search` scoped, aggregate own-pipeline stage counts
  only, no candidate identity/contact/photo, `hireRate` null when
  empty; `/recruiter` dashboard summary en/te/hi; portal flagged
  off, 403 before any database query) and referral outcome
  tracking (14.09 — `POST /api/referrals/requests/:id/outcome`,
  candidate-owner only with explicit confirmation, forward-only
  coarse outcomes, audited `referral.outcome.update` in the same
  transaction, no inference; referrals flagged off, no outcome UI
  yet). 13.14/14.09 stay partial; no promotion.
- Batch 45: employer verification (16.06 — owner verification
  request to pending, admin queue + decision behind
  `employers:read`/`employers:decide`, transition-validated,
  audited in the same transaction, portal flagged off, no identity
  documents collected, decision on claimed name/domain only) and
  recruiter notifications (12.06 — `recruiter` kind +
  `recruiter_update` fixed copy en/te/hi, toggleable preference
  columns in migration `0023_recruiter_notifications`, settings
  toggle and consent switches en/te/hi; verification decision
  notifies employer owners/admins after commit through the spine,
  identifier-only payload). 16.06/12.06 move not-started →
  partial; no promotion.
- Batch 44: recruiter candidate matching (13.10 — deterministic
  consent-gated skill-coverage ranking, identity fields excluded by
  type, verified-employer + `candidates:search` gate, portal flagged
  off) and content registry (16.11 — editorial status/version per
  public guide, only published served, placeholder/duplicate refusal;
  no database editor or admin UI). 16.11 moves not-started → partial;
  13.10 stays partial; no promotion.
- Batch 43: application email classification (12.14 —
  `POST /api/account/email-classification`, deterministic phrase table
  over candidate-pasted text, eight categories with confidence/signals,
  unclear/tied = `other` + needsReview) and interview/rejection/offer
  detection (12.15 — per-event confidence, explicit dates/times, link
  hosts only, action/deadline flags, suggested status only ever applied
  by candidate approval on the lead; text and result never stored, no
  mailbox read; applications UI en/te/hi). 12.14/12.15 move
  not-started → partial; no promotion.
- Batch 42: consent registry (12.17 — `GET /api/account/consents`
  owner-scoped stored states only: marketing latest event, recruiter
  discoverability, scheduled discovery, notification channels, each with
  its existing revocation endpoint and availability; absent =
  `not_recorded`, mailbox = `not_available`, deletion points to the
  erasure-request route; Settings UI en/te/hi with withdraw controls)
  and employer audit history (13.16 — `audit_logs` in the same
  transaction on employer/posting/consent writes, identifiers/state
  metadata only, flag-off 403 before DB). 12.17/13.16 stay partial; no
  promotion.
- Batch 41: mock interview practice (11.10 — deterministic ordered
  session from own saved posting or generic catalogue, structure/
  example/result practice-coverage review, answers never stored,
  owner-scoped API + preparation UI en/te/hi; no model call, gateway
  disabled, AI-generated mock remains gated) and admin AI usage/billing
  registry (16.17 — read-only gateway posture, identifiers only when
  configured, credential boolean only, US$1 hard cap + ZDR routing,
  in-process ledger or null, billing not configured/no charges, admin
  RBAC + /admin UI en/te/hi). 11.10/16.17 not-started → partial; no
  promotion.
- Batch 40: deterministic TF-IDF text similarity (7.14 — synonyms,
  corpus-IDF boilerplate down-weighting, shared-term explanation,
  synthetic evaluation; lexical only, not embeddings/AI) and hybrid
  ranking (7.15 — heuristic 75% / similarity 25%, excluded listings
  never revived; not yet wired into stored search ordering). 7.14/7.15
  not-started → partial; no promotion.
- Batch 39: recruiter dashboard (13.04 — flagged off by default, 403
  before any dashboard query; membership-scoped employer summary with
  posting counts by schema status, no candidate/contact/photo data;
  direct-only `/recruiter` route, honest unavailable state, en/te/hi)
  and test-isolation leaked-state detector (19.20 —
  `npm run isolation:check` in `test:unit`, production host / real
  emails / fixed `/tmp` paths / non-disposable database names,
  fail-closed; static detector only). 13.04 not-started → partial; no
  promotion, Batches 34-39 items stay partial pending exact-head CI
  and owner acceptance. Deployment estimate unchanged ~82% (estimate).
- Batch 38: AI hallucination evaluation harness (10.15 — golden-set
  evaluator rejects invented facts, wired into bullet rewrite with
  deterministic fallback; synthetic only, no live AI) and localized
  match-evidence chrome (17.13 — en/te/hi, baseline 307 → 299). No
  promotion: Batches 34-38 items stay partial pending exact-head CI
  and owner acceptance. Deployment estimate unchanged ~82% (estimate).
- Batch 37: shared `NoticeState` (17.12 — 36 bare role=alert/status
  sites migrated, markup/copy unchanged, bare count 83 → 47 shrink-only
  audit) and failed-release blocking gate (21.10 — `release:gate`
  blocks on NOT READY evidence, gated/unverified items, non-success
  CI/audit or version/commit mismatch, fail-closed; no tag/Release/
  deployment, hosted wiring owner-authorized separately). No
  promotion: Batches 34-37 items stay partial pending exact-head CI
  and owner acceptance. Deployment estimate unchanged ~82% (estimate).
- Batch 36: candidate-owned skill study plan (15.11 — add from the
  missing-skill summary or type your own skill, planned/learning/done
  status, optional target date and note, owner-scoped API, one entry per
  skill case-insensitive, cap 50, migration 0022, DSAR export/erasure,
  en/te/hi; no learning-path content generated or stored) and localized
  application-link liveness labels (6.06 — link-check title and
  live/stale/unknown/not-checked wording en/te/hi, honest limits kept,
  saved-leads localization baseline 81 → 80). No promotion: Batch 35
  (16.08/12.16) and Batch 36 items stay partial pending exact-head CI
  and owner acceptance. Deployment-readiness estimate unchanged ~82%
  (estimate).
- Batch 35: fraud-investigation case tooling tied to moderation (16.08 —
  one active investigation per case, bounded evidence notes with
  secret-shaped text refused, decision outcome requiring evidence,
  close/reopen, audited transitions, moderation RBAC, /admin UI en/te/hi,
  migration 0021) and candidate-approved status updates via paste
  (12.16 — deterministic classifier proposes a status from pasted
  application email text, only explicit approval moves the lead with
  history labelled candidate-approved-from-pasted-text, pasted text never
  stored, no mailbox read, no auto-apply, en/te/hi). No promotion:
  Batch 34 (9.07/7.16) and Batch 35 items stay partial pending exact-head
  CI and owner acceptance. Deployment-readiness estimate unchanged ~82%
  (estimate).
- Batch 34: dedicated withdrawal confirmation/reason flow (9.07 — localized
  en/te/hi confirmation, employer is not notified, candidate-reported reason
  plus optional note required on entering withdrawn, migration 0020, history
  and CSV carry it labelled candidate-reported, leaving withdrawn clears it)
  and relevance/fairness evaluation (7.16 — labelled synthetic corpus,
  ranking AUC/precision@5/separation floors, identity-invariance checks;
  not live relevance or subgroup-fairness proof while providers are gated,
  B-06). Promoted on exact-head CI #1217 green (remote develop b0daab2,
  Batch 33 tree, Quality + Services): **9.08** full-pipeline CSV export
  (candidate-reported fields labelled) and **7.08** required/preferred
  extraction evaluation (synthetic corpus only). Owner acceptance
  outstanding. Legal/deployment paused by owner; registration closed.
  Deployment-readiness estimate ~81% → ~82% (estimate). Batch 34 items stay
  partial pending exact-head CI.
- Previous (Batch 33): verified 154/328 (47.0%) · Partial: 146
- Batch 33: full-pipeline CSV export (9.08 — `scope=all` includes saved and
  archived owner leads, default unchanged, Tags column, en/te/hi links) and
  required/preferred extraction evaluation (7.08 — labelled synthetic corpus
  precision/recall floors; About/Benefits mentions not demands, softener
  demotes only its sentence). Promoted on exact-head CI #1216 green
  (50ef818, Batch 32 tree, Quality + Services): **18.05** contact/feedback
  composer and **19.19** test artifact collection. Legal/deployment paused
  by owner; registration closed. Deployment-readiness estimate ~80% → ~81%
  (estimate). Batch 33 items stay partial pending exact-head CI.
- Previous (Batch 32): verified 152/328 (46.3%) · Partial: 148
- Previous (Batch 31): verified 150/328 (45.7%) · Partial: 150
- Previous (Batch 30): verified 148/328 (45.1%) · Partial: 152
- Batch 30: Unicode PDF export (10.11 — embedded subset Noto
  Latin/Telugu/Devanagari regular+bold, composite Type0/CIDFontType2 with
  ToUnicode; Telugu/Hindi render and extract exactly, no Indic-shaping
  claim) and source health monitoring (5.15 — repeated-failure suspension
  with cooldown/probe recovery, honest suspended outcomes, warning logs,
  en/te/hi UI; no provider activated). Promoted on exact-head CI #1212
  green (ed2b1a6, Batch 29 tree, Quality + Services): **9.11** offer
  decision tracking and **19.11** SSE/concurrency suite. Legal/deployment
  paused by owner; registration closed.
  Deployment-readiness estimate ~77% → ~78% (estimate). Batch 30 items stay
  partial pending exact-head CI.
- Previous (Batch 29): verified 146/328 (44.5%) · Partial: 154
- Batch 29: offer decision tracking (9.11 — candidate-reported
  pending/negotiating/accepted/declined, deadline date with computed
  deadline state, private negotiation note, optional own saved-lead link,
  migration 0019, en/te/hi offers panel, DSAR export updated; nothing sent
  to an employer) and SSE/concurrency suite (19.11 — framing, reconnect,
  expired/invalid cursors, per-user cap, session expiry; no load or
  backpressure claim). Promoted on exact-head CI #1209 green (15ed88f,
  Batch 28 tree, Quality + Services): **18.06** resource guides (bodies
  English only and stated as such; no CMS). **10.11 held partial** despite
  green CI: non-Latin-1 text degrades to `?` in the deterministic PDF.
  Legal/deployment paused by owner; registration closed.
  Deployment-readiness estimate ~76% → ~77% (estimate). Batch 29 items stay
  partial pending exact-head CI.
- Previous (Batch 28): verified 145/328 (44.2%) · Partial: 155
- Batch 28: four real static public resource guides (18.06 — matching/no
  auto-apply, honest resume tailoring, interview preparation, suspicious
  listings; canonical sitemap routes, no fake author/date/statistic;
  titles/summaries/chrome en/te/hi, bodies English only and stated as such;
  no CMS) and direct role-variant PDF export (10.11 —
  `POST /api/resume-builder/variant/export.pdf`, facts-only variant rendered
  by the deterministic PDF exporter, UI en/te/hi; non-Latin PDF fonts
  unsolved). Promoted on exact-head CI #1208 green (6c38ce7, Batch 27 tree,
  Quality 1048/1048 + Services): **19.06** breaking-diff gate (explicit
  files only, not wired into CI against a baseline) and **21.13** release
  evidence manifest (no retained evidence exists yet). Legal/deployment
  paused by owner; registration closed.
  Deployment-readiness estimate ~75% → ~76% (estimate). Batch 28 items stay
  partial pending exact-head CI.
- Previous (Batch 27): verified 143/328 (43.6%) · Partial: 157
- Batch 27: consumer contract/breaking-diff gate (19.06 —
  `scripts/ci/check-openapi-breaking.mjs`, pure base/head OpenAPI JSON
  comparison, deterministic sorted findings, additive passes, fail-closed;
  compares explicitly supplied files only, not yet wired into the CI
  workflow against a stored baseline) and release evidence retention
  manifest (21.13 — `scripts/release/collect-evidence.mjs`, deterministic
  JSON from explicit version/commit/date/CI run/artifacts with SHA-256+size
  and traceability counts, NOT READY while gated items remain; no retained
  evidence exists yet, no tag/Release/deployment created). Promoted on
  exact-head CI #1207 green (e30b7fd, Batch 26 tree): **21.02** automated
  changelog (draft reviewed against the diff; nothing auto-committed,
  tagged or published) and **21.09** automated release notes (creates no
  tag/Release/deployment; NOT READY while gated items remain). Legal/
  deployment paused by owner; registration closed.
  Deployment-readiness estimate ~74% → ~75% (estimate). Batch 27 items stay
  partial pending exact-head CI.
- Previous (Batch 26): verified 141/328 (43.0%) · Partial: 159
- Batch 26: automated changelog (21.02 — Conventional Commit subjects from
  stdin/git range into Keep-a-Changelog sections, de-duplicated, breaking
  flagged, fail-closed) and automated release notes (21.09 — changelog
  section plus traceability counts, NOT READY while gated items remain; no
  tag/Release/deployment created). Promoted on exact-head CI #1206 green
  (3a9d5d8, Batch 25 tree): **17.10** contextual interview drawers (drawer
  hosts the existing organizer; behaviour unchanged) and **8.06**
  per-source SSE progress (no provider activated, unknown stays `null`).
  Legal/deployment paused by owner; registration closed.
  Deployment-readiness estimate ~73% → ~74% (estimate). Batch 26 items stay
  partial pending exact-head CI.
- Previous (Batch 25): verified 139/328 (42.4%) · Partial: 161
- Batch 25: contextual interview drawers (17.10 — accessible modal drawer
  hosting the existing organizer for the selected lead; focus trap,
  Escape/backdrop close, focus restore, en/te/hi) and per-source SSE
  progress detail (8.06 — started/finished state and accepted counts per
  source on the owner-scoped stream and run detail, migration 0018,
  unknown stays unknown, UI en/te/hi, no provider activated). Promoted on
  exact-head CI #1205 green (a39c306, Batch 24 tree): **7.12**
  profile-change recompute (asynchronous via the durable queue, not
  inline) and **9.02** notes search + bulk archive (listed page max 50,
  substring search not ranked). Legal/deployment paused by owner;
  registration closed. Deployment-readiness estimate ~72% → ~73%
  (estimate). Batch 25 items stay partial pending exact-head CI.
- Previous (Batch 24): verified 137/328 (41.8%) · Partial: 163
- Batch 24: profile/preference edits trigger durable match recomputation
  (7.12 — matching-change detection inside the revision-guarded save
  transaction under the owner advisory lock, recompute snapshot from the
  current profile + latest derived resume, stale profile revision refused;
  non-matching edits enqueue nothing) and leads gain notes/title/company/
  tag search plus bulk archive (9.02 — bounded `q` on `GET /api/leads`,
  `POST /api/leads/bulk-archive` archives only the caller's saved leads
  with history rows and reports archived vs skipped; UI en/te/hi, preview
  refuses the write). Promoted on exact-head CI #1204 green (f8d2fc0,
  Batch 23 tree): **15.13** workspace-only trends (own sightings, never
  market data, B-06 gates live providers) and **6.05** duplicate grouping
  (resemblance only, nothing hidden/merged, live quality unmeasured).
  Legal/deployment paused by owner; registration closed.
  Deployment-readiness estimate ~71% → ~72% (estimate). Batch 24 items
  stay partial pending exact-head CI.
- Previous (Batch 23): verified 135/328 (41.2%) · Partial: 165
- Batch 23: workspace-only market-trend time series (15.13 —
  `GET /api/market/trends`, weeks clamped 4–26, weekly new postings/
  companies, last-seen and cumulative counts bucketed from the candidate's
  own sightings only, explicit zero weeks, no interpolation, reposts
  total-only; insights UI en/te/hi labelled workspace-only, never market
  data; no new tables) and candidate-facing duplicate grouping (6.05 —
  search listings sharing a canonical title/company/place identity,
  same-source or cross-source, labelled with a similar-listings count and
  note en/te/hi; resemblance only, nothing hidden or merged). Promoted on
  exact-head CI #1202 green (0e1df07): **11.12** structured interview
  feedback (candidate-recorded only, never employer-claimed; excluded from
  calendar export, in DSAR export, erased with round/account). Legal/
  deployment paused by owner; registration closed. Deployment-readiness
  estimate ~70% → ~71% (estimate). Batch 23 items stay partial pending
  exact-head CI.
- Previous (Batch 22): verified 134/328 (40.9%) · Partial: 166
- Batch 22: structured interview feedback (11.12 — outcome
  pending/advanced/rejected/offer/no_decision, bounded outcome reason,
  strengths, improvements, follow-up action + optional date on interview
  rounds; candidate-recorded only, never employer-claimed; optional on
  create/update with pending defaults and preserve-on-omit so existing
  clients keep working; organizer UI en/te/hi; migration 0017; feedback
  excluded from calendar export, included in DSAR privacy export —
  interview rounds were missing from the export and are now included —
  and erased with the round/account; privacy draft updated). Promoted on
  exact-head CI #1199 green (64dab66, Quality 1048/1048, Services PASS):
  **11.06** job-specific questions (deterministic from the saved lead, not
  the employer's actual questions; AI gated, not claimed), **16.13**
  provider registry (read-only, no activation without B-06 evidence,
  health explicit unknown), **11.05** interview reminders (audit: unified
  spine, in-app + opt-in email, stale reminders retire; push not sent or
  claimed) and **17.09** split-screen resume workspace (audit: builder
  editor/preview split on desktop, stacked below 1024px; other resume
  surfaces stay stacked). Legal/deployment paused by owner; registration
  closed. Deployment-readiness estimate ~69% → ~70% (estimate). Batch 22
  item stays partial pending exact-head CI.
- Batch 21: job-specific interview questions (11.06 —
  `GET /api/leads/:id/interview-questions`, owner-scoped, deterministic
  rules from the candidate's own saved lead: title/company plus recorded
  matched and missing required/preferred skills, each question labelled
  with its saved-posting basis; preparation UI en/te/hi with saved-job
  picker; no AI, no employer facts beyond the saved snapshot, not the
  employer's actual questions) and read-only admin provider management
  (16.13 — `GET /api/admin/providers`, admin+ `analytics:read`; aggregate
  registry with permitted-use status, enabled/activation state,
  credential-configured boolean/names only, health explicit unknown;
  /admin UI en/te/hi; no enable/activation without B-06 evidence).
  Promoted on exact-head CI #1196 green (c0757ed, Quality 1048/1048,
  Services PASS): **16.14** queue/notification health (alerting and live
  worker/queue observation are deployment-time, explicit nulls, not
  claimed) and **16.15** feature flags (read-only registry; no runtime
  toggling claimed). Legal/deployment paused by owner; registration
  closed. Deployment-readiness estimate ~68% → ~69% (estimate). Batch 21
  items stay partial pending exact-head CI.
- Batch 20: queue/notification health admin view (16.14 —
  `GET /api/admin/system-health`, admin+ `analytics:read`; aggregate counts
  only from outbox/executions/search runs/notification deliveries/dead
  letters, external queue depth/worker liveness/alerting explicit nulls,
  no alerting claimed; /admin UI en/te/hi) and read-only feature-flag
  registry (16.15 — existing env/registration/recruiter/referral/email-OTP/
  legal/provider-policy flags with current values; no runtime toggling,
  targeting or change audit claimed). Promoted on exact-head CI #1195 green
  (5924d4a): **7.09** missing-skills explanation (adjacent partial credit
  not claimed; learning-path content stays 15.11, never fabricated) and
  **8.05** search history (retention as stated: last 50 kept until owner
  deletes/clears or account erasure, no auto-delete claimed). Legal/
  deployment paused by owner; registration closed. Deployment-readiness
  estimate ~67% → ~68% (estimate). Batch 20 items stay partial pending
  exact-head CI.
- Batch 19: required/preferred skill split in match breakdown + evidence
  labels and required-first missing prioritisation (7.08/7.09 — older
  stored breakdowns parse with empty splits; extraction quality on
  representative postings still unmeasured, so 7.08 stays partial) and
  search-history text/status filter + retention note en/te/hi (8.05 —
  last 50 kept until owner deletes/clears or account erasure, no
  auto-delete claimed). Promoted on exact-head CI #1194 green (85f411a,
  Quality 1048/1048, Services PASS): **9.09** employer acknowledgements
  and **7.10** match dimension visualization (bars + friendly labels
  already shipped; gap text was stale). Legal/deployment paused by
  owner; registration closed. Deployment-readiness estimate ~66% → ~67%
  (estimate). Batch 19 items stay partial pending exact-head CI.
- Batch 18: employer acknowledgement write path (9.09 — candidate records
  an acknowledgement they received via `POST /api/leads/:id/acknowledgement`,
  owner-scoped, application statuses only, saved/archived 409, future
  receipt refused; lead-editor display + record form en/te/hi; no
  employer/ATS ingestion claimed) and search-history delete/clear (8.05 —
  `DELETE /api/searches/:id` settled-only with child-first transactional
  delete, queued/running 409; `DELETE /api/searches` clears settled history
  and returns the deleted count; history UI delete/clear en/te/hi; saved
  leads kept). Batch 17 promoted on exact-head CI #1189 green (c73c391,
  Quality 1048/1048, Services PASS): **11.07, 11.08, 16.18**. Legal/
  deployment paused by owner; registration closed.
  Deployment-readiness estimate ~65% → ~66% (estimate). Batch 18 items stay
  partial pending exact-head CI.
- Batch 17: technical preparation (11.07 — 8 deterministic exercises with
  prompt/structure/rubric, rules-based coverage review, no AI/score;
  API + preparation-panel UI en/te/hi), behavioral preparation (11.08 —
  8-question STAR bank + STAR coverage review), release status dashboard
  (16.18 — `GET /api/admin/release-status`, admin+ `analytics:read`;
  runtime facts only, checklist counts unknown-at-runtime, rollback
  documented/not proven on host, legal B-03 paused, providers B-06).
  Batch 16 promoted on exact-head CI #1188 green (1f87ee8, Quality
  1048/1048, Services PASS): **15.10, 8.07**. Legal/deployment paused by
  owner; registration closed. Deployment-readiness estimate ~64% → ~65%
  (estimate).
- Batch 16: deterministic negotiation guidance (15.10 — own-offer
  arithmetic only, no AI/market data/invented ask; API + offers-panel UI
  en/te/hi), pgvector evaluation record (7.13 — adoption deferred with
  triggers + benchmark required), incremental per-source search results
  (8.07 — fence-checked partial persistence while running, polling UI
  renders stored jobs, settlement upserts final deduplicated set). Batch 15
  promoted on exact-head CI #1186 green (d7d3a27): **16.04**. Legal/
  deployment paused by owner; registration closed.
  Deployment-readiness estimate ~63% → ~64%.
- Batch 15: account suspend/reinstate + credential reset (16.04 —
  `users:manage`, migration 0016 `suspended_at`; suspension revokes live
  sessions and blocks sign-in/session/refresh; reset clears password +
  authenticator, demotes privileged to candidate, revokes sessions;
  privileged target needs super admin; self-action refused; audited;
  /admin UI en/te/hi). Also fixed `totp_confirmed_at` → `totp_enabled_at`
  in admin users/role queries (would have 500ed on real Postgres). Batch 14
  promoted on exact-head CI #1184 green (5fd1bf1): **10.13, 16.12, 17.08**.
  Legal/deployment paused by owner; registration closed.
  Deployment-readiness estimate ~62% → ~63%.
- Batch 14: application-answer UI (10.13 — editable draft, missing-facts
  list, en/te/hi), admin user list/search (16.04, users:read), platform
  analytics aggregate counts only (16.12, analytics:read), full shortcut
  catalogue (17.08). Batch 13 promoted on exact-head CI #1183 green
  (84c51f1): **11.09, 16.09**. Legal/deployment paused by owner;
  registration closed. Deployment-readiness estimate ~61% → ~62%.
- Batch 13: system-design exercises (11.09 — 6 deterministic exercises,
  rules-based coverage review, no score), application-answer drafts
  (10.13 — saved-profile facts only, [confirm:] placeholders, salary never
  suggested, never submitted), general service complaints (16.09 —
  migration 0015, Settings form en/te/hi, same moderation queue/appeal).
  Batch 12 promoted on exact-head CI #1181 green (fe5d74f): **11.13,
  11.14, 15.08**. Legal/deployment paused by owner; registration closed.
  Deployment-readiness estimate ~60% → ~61%.
- Batch 12: offer capture/comparison (11.14/15.08 — migration 0014,
  owner-scoped CRUD + same-currency compare API, breakdowns on read,
  Insights panel en/te/hi, DSAR/privacy covered) and interview calendar
  export (11.13 — consent-based .ics download, contacts/notes excluded).
  Batch 11 promoted on exact-head CI #1179 green (71ebce9): **6.11, 6.12,
  16.16**. Legal/deployment paused by owner; registration closed.
  Deployment-readiness estimate ~59% → ~60%.
- Batch 11: false-positive monitoring (6.12 — dismissal/appeal-overturn
  rates from recorded outcomes only, null when unknown, attention flag on
  a minimum sample; API + /admin UI en/te/hi), privileged-operation audit
  registry pinned to API call sites (16.16), stale library-only gaps
  corrected to partial (11.13 .ics, 11.14/15.08 offer comparison).
  Batch 10 promoted on exact-head CI #1177 green (b8d282e): **16.07,
  12.03, 10.09, 8.04**. Not promoted honestly: 6.11 (Batch 11 loop needs
  its own CI), 16.16 (registry needs its own CI). Legal
  placeholders/approval and deployment are paused by the owner until all
  projects are complete; registration stays closed. Deployment-readiness
  estimate ~58% → ~59%.
- Batch 10: moderation hide/restore effect (migration 0013
  `moderated_subjects`; actioned hides the subject from market/search/alert
  reads, dismissal restores), saved searches with daily/weekly alerts on
  the notification spine (CRUD API + Jobs UI), resume before/after
  side-by-side preview with complete diff coverage, and a real-Postgres
  integration suite for admin/moderation/DSAR/saved-search/resume routes.
  Batch 9 promoted on CI #1173 green (fa00cb2): **10.02, 15.12, 16.02,
  16.03**. Not promoted honestly: 15.11 (learning-path content), 16.09
  (general complaints intake), 16.10 (backup/third-party deletion at
  deployment). Deployment-readiness estimate ~56% → ~58%.
- Batch 9: admin dashboard UI (/admin: moderation, privacy, audit, role
  assignment), DSAR execution (access export download, bounded rectification
  patch, confirmed erasure with storage-first transactional deletion, owner
  withdraw, Settings self-service + own reports), resume builder saved
  immutable versions (migration 0012, profile prefill, links editing) and
  /insights dashboard (funnel, disclosed-salary median, skill gaps).
  Batch 8 promotion audit on CI #1169 green: **none promoted** — Stage 20–22
  items still need RC/tag/publication, real-device/independent review or
  live gates. Counts unchanged pending exact-head CI for Batch 9;
  deployment-readiness estimate stays ~56% until that CI is green.
- Batch 8: [FINAL-AUDIT](FINAL-AUDIT.md) acceptance/RC/conclusion
  (honest NOT READY), release-candidate validation/manifest script
  (SemVer/tag/checksum/counts, fail-closed, unit-tested). Batch 7
  promoted on CI #1168 green: 17.06, 17.07, 18.02, 18.03, 18.04,
  18.10, 18.11. Deployment-readiness estimate ~54% → ~56%.
- Batch 7: command palette/shortcuts, matching bars, reduced-motion-safe
  motion, six public pages + sitemap/robots/SEO, public-route contract
  tests. Batch 6 audit on CI #1166: none promoted (UI + legal launch).
- Batch 5 promoted on CI #1163 green: 10.01, 10.03, 10.04, 10.05, 10.08,
  10.10, 10.12. Batch 6: Stage 13 recruiter portal + Stage 14 verified
  referrals built behind default-off flags (migration 0011); enabling
  either before registration/legal approval (B-03) fails startup.
- Batch 4 (Stage 7–9): education level-only + industry preference matching
  dimensions (deterministic-v3, nine signals, never hard gates, legacy v2
  breakdowns parse at weight 0); structured search filters/sorts/facets with
  unknown-field disclosure and keyboard-first search; follow-up reminder
  deep links by status, `statusChangedAt` exposure and lead-editor notes;
  application analytics UI + aggregate; duplicate-application warnings
  (canonical match, non-blocking). 7.04/7.06/8.12/9.10/9.12 moved
  not-started → partial; 8.02/8.03/9.13 stay partial with wider evidence.
  No promotion until exact-head CI for Batch 4 is green.
- Batch 3 promotion audit on exact-head CI #1157 green: 6.03, 6.04, 6.07,
  6.08, 6.09, 6.13, 15.01, 15.03, 15.04, 15.05, 15.11, 15.12 audited;
  **none promoted** — live provider observations, provider permitted-use
  B-06, moderator/false-positive loop, native review and insights UI gaps
  remain. Stale exact-head CI wording removed where #1157 satisfies it.
- Batch 3 (Stage 6 trust + Stage 15 salary, reordered ahead of plan table):
  employer-domain/source-verification/scam-indicator/trust-evidence engine
  (`packages/shared/src/job-trust.ts`) wired into job cards with localized
  heading/note; salary carried through collected-job projection and rendered
  with source attribution + freshness; Ashby base/bonus/equity components
  stored and annualised; skill-gap and workspace-insights aggregation.
  6.03/6.04/6.08/6.09/6.13 moved not-started → partial. No promotion until
  exact-head CI for this batch is green; provider activation stays B-06.
- Batch 2/UI promotion 2026-12-19 on exact-head CI #1155 green (`c2d9f85`,
  Quality 1027/1027; Services/integration/browser Chromium+Firefox+WebKit/
  axe/visual PASS): notification spine 12.01, 12.02, 12.04, 12.05, 12.07–
  12.11; UI 17.01, 17.04, 17.16, 17.20; testing/CI 19.01–19.05, 19.08,
  19.17. AI gateway 10.07/10.14 moved not-started → partial only
  (library-level, no API/UI wiring or live activation); 10.15 stays partial.
  12.03 saved-search alerts and 12.06 recruiter notifications remain open.
- **Scope expanded 2026-12-18 21:14 IST: all 22 stages/328 items to 100%**
  deployment-ready, decisions delegated to Muse. Plan, decisions and
  batch sequence: [ALL-STAGES-PLAN](ALL-STAGES-PLAN.md). Batch 1 promoted
  11.01–11.04 and 16.01 on exact-head CI #1131 green (`cb16e54`,
  integration suite includes their integration tests); recorded proprietor
  legal form (drafts still NOT APPROVED, contact admin@careerscope.tech),
  Workday 5.06 de-scope, Gmail CASA blocker B-08, provider permitted-use
  pack, reviewer/AT options, and the tested `formatSalaryLabel` slice
  (15.01/15.04 remain partial).
  Stages 1–4: **50/57 verified (87.7%)** — S1 15/15, S2 10/14, S3 16/16,
  S4 9/12. On 2026-12-18 the owner delegated all product/technical/design/
  acceptance decisions to Muse; with exact-head CI #1126 green on
  `803b476`, items 2.11, 3.14, 3.15, 4.03, 4.04, 4.08 and 4.12 were
  accepted and promoted. Remaining Stage 1–4 gates are external only:
  owner legal self-approval (2.05/B-03; licensed counsel optional, not a gate), native te/hi review (2.06/2.10/2.12/4.11), native
  assistive-technology check (4.06), and deploy-time backfill/host-volume
  proof (4.02).
- All 22 stages audited item-by-item on 2026-12-17; every item now carries
  real evidence paths or a specific missing-piece gap. Partial means code
  exists but acceptance evidence (exact-revision CI, integration/browser,
  owner/native review, or external gate) is still open — never rounded up.
- Stages 1–6 verified: 51/85 (60.0%)
- Deployment-readiness estimate: **~48%** (candidate core works, evidence is
  now honest across all stages, premium repo + release plumbing landed;
  provider rights, legal gate, recruiter/referral build, notification-spine
  merge and live hosting remain)
- Baseline evidence: production build passes; unit suite 418/422 with the 4
  failures being 15-second startup-timing tests under shared-CPU load;
  domain suite 985/986 with one 5-second timeout under the same load;
  `npm audit` could not run in the local sandbox registry (403 policy), so
  dependency-audit evidence must come from hosted CI.

| Stage | Name                                                 | Verified | Partial | Gated | Not started |
| ----- | ---------------------------------------------------- | -------- | ------- | ----- | ----------- |
| 01    | Engineering foundations, architecture and governance | 15/15    | 0       | 0     | 0           |
| 02    | Authentication, registration and account security    | 10/14    | 3       | 1     | 0           |
| 03    | Candidate onboarding and professional profile        | 16/16    | 0       | 0     | 0           |
| 04    | Resume management and parsing                        | 9/12     | 3       | 0     | 0           |
| 05    | Multi-provider job discovery                         | 1/15     | 13      | 0     | 1           |
| 06    | Ghost-job, spam and fraud detection                  | 0/13     | 11      | 0     | 2           |
| 07    | Advanced matching and eligibility                    | 0/16     | 12      | 0     | 4           |
| 08    | Real-time job search and discovery                   | 0/12     | 10      | 0     | 2           |
| 09    | Saved jobs and application lifecycle                 | 0/14     | 14      | 0     | 0           |
| 10    | AI resume builder and dynamic tailoring              | 1/15     | 11      | 0     | 3           |
| 11    | Interview preparation and management                 | 4/14     | 5       | 0     | 5           |
| 12    | Notifications and workflow automation                | 9/17     | 4       | 0     | 4           |
| 13    | Recruiter and employer portal                        | 0/16     | 3       | 0     | 13          |
| 14    | Verified referrals and warm introductions            | 0/10     | 0       | 0     | 10          |
| 15    | Compensation and career insights                     | 2/13     | 8       | 0     | 3           |
| 16    | Admin, super-admin and moderation                    | 1/18     | 12      | 0     | 5           |
| 17    | Premium UI/UX and localization                       | 4/20     | 15      | 0     | 1           |
| 18    | Public website, SEO, legal and trust                 | 0/15     | 8       | 4     | 3           |
| 19    | Complete engineering, testing and automation         | 7/20     | 12      | 1     | 0           |
| 20    | Full application end-to-end acceptance               | 0/14     | 11      | 3     | 0           |
| 21    | Release automation and versioning                    | 1/14     | 11      | 2     | 0           |
| 22    | Final 100% completion audit and handoff              | 0/15     | 14      | 1     | 0           |

## Stage 1–4 promotion evidence (2026-12-18)

Exact-head CI #1126 on `develop` `803b476` is green (Quality gates PASS
1024/1024; Services, integration, browser, axe and visual suites PASS;
production image build skipped on the `develop` push), including the Clean
Light Navy theme. The owner delegated acceptance decisions to Muse on
2026-12-18 12:46 IST; Muse accepted the recorded recommendations:
unauthorized-access scope (2.11), authentication UI (2.12, native review
still open), claims-only verification with no KYC (3.14), private-only
visibility (3.15), and Stage 4 resume behaviour. Promoted to verified:
**2.11, 3.14, 3.15, 4.03, 4.04, 4.08, 4.12** (Stages 1–4 now 50/57,
87.7%; overall 55/328, 16.8%). Counsel legal approval and native-speaker
review are external facts, not decisions, and were not waived:

| Items            | Evidence ready                                                     | Still needed before promotion                             |
| ---------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| 2.06, 2.10, 2.12 | Localized auth errors + te/hi fixes; auth UI accepted              | Native Telugu/Hindi review                                |
| 4.02             | Parsed-text encryption + backfill job; CI integration green        | Deploy-time backfill run, host-volume encryption proof    |
| 4.06             | DOCX text preview; browser/axe/keyboard CI green; Stage 4 accepted | Native assistive-technology check                         |
| 4.11             | Diagnostics UI; browser CI green; Stage 4 accepted                 | Native Telugu/Hindi copy validation                       |
| 2.05             | Registration gate implemented and disabled by default              | Owner self-approved legal text + public HTTPS URLs (B-03) |

CI failure on `e198bb7` (run #1111, both jobs fast-failed) root causes found
and fixed 2026-12-18: `LICENSE`/`CODEOWNERS` had no `eol` attribute so
`eol:check` failed the Quality job, and the Next.js 16.5.3 dependency update
de-hoisted `next` into `apps/web/node_modules` while the web build script,
CI start step, compose files and runtime image still assumed the repository
root copy. Fixes: the web build script resolves `next` from the web workspace, and
`next` is also declared at the root (same exact version) so npm hoists one
copy to the repository root that CI, compose and the runtime image invoke;
gates were not weakened.

## Rules that never bend

- Registration stays disabled until the owner self-approves the final legal
  text, placeholders are filled, and it is published at public HTTPS URLs
  (B-03). Licensed-counsel approval is optional, not a gate, and is never
  claimed unless it actually happens.
- Recruiter access stays restricted until implemented and approved; profile
  photos are owner-only.
- No automatic job applications. The candidate confirms every transition.
- No provider activation without an approved permitted-use profile (B-06).
- No secrets in Git; env values are documented in
  [ENV-REQUIREMENTS](operations/ENV-REQUIREMENTS.md).
- Work happens on `develop`; `main` syncs only ready, green work and is the
  only deployment source.

## How progress is reported

After each stage: verified count and percentage (x/328), deployment-readiness
percentage, exact test commands and results, commit SHA, CI status, and the
remaining gated items with reasons.

## Wording and cleanup audit (2026-12-17)

100% means all 22 stages complete, all wording production-ready, cleanup
done, and deployment-ready. Scan of tracked files (excluding lockfile and
the file-audit manifest): TODO 2 and FIXME 1 occur only in the technical-debt
doc describing the marker scan itself; XXX 7 are test magic values and the
same doc; lorem 0; "coming soon" 0; demo hits are false positives
(demonstrated/demotes); placeholder hits are legitimate input placeholders
and one cover-letter/portfolio placeholder comment in saved-leads (tracked
under Stage 10, not shipped copy); owner name appears nowhere in app/UI
copy. Legal drafts remain explicitly marked NOT APPROVED (B-03); Telugu and
Hindi copy still needs native review. Cleanup done this batch: token-boundary
metro matching integrated from a stale branch, startup/teardown test flakes
hardened, dependency audit advisories patched (Vite 8.4.4, Next 16.5.3).
57 branches are proven deletable (52 contained, 2 patch-id duplicates, 3
superseded); deletion needs the GitHub UI/token route.

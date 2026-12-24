# Screenshot coverage audit and next-promotable prep

Update 2026-12-24: the 1,020-screen set now has exact-head CI evidence
(run 51546826913 on develop `a3e595c`; run 51603273366 Success on
develop `db5c0fca`), 18.01/20.12/20.05 were promoted, and counts are
**177/328 verified (54.0%), 138 partial, 12 gated, 1 not-started; Stages 1–4 50/57**.
Item 17.19's external evidence was refreshed to the 1,020-screen runs;
its status did not change. The audit below is the Batch 165 record.
Registration stays closed.

## Screenshot coverage (audited on `develop`, Batch 165 + landing tree;

published-guide and route-error baselines added after that audit)

Measured, not estimated: `VISUAL_COVERAGE_ONLY=1 node --import tsx
scripts/tests/visual-regression.ts` prints the guard summary and exits
before any capture. The same guard (`scripts/tests/visual-coverage.ts`)
now runs before every visual capture and fails closed on drift between
the screen list, the tracked baseline twins and the app routes.

- **1,020 screens = 1,020 tracked `<name>.png.b64` twins** (340 per
  language: English, Telugu, Hindi; 510 light / 510 dark). Widths:
  42 narrow (320px), 330 mobile (390px), 324 tablet (768px),
  324 desktop (1280px). The previous documented figure, 930, predates
  the published-guide and route-error baselines below (90 = 5 states
  × 2 themes × 3 widths × 3 languages); 912 predates the public-home
  baselines (18) added when the landing moved to `/` and sign-in to
  `/sign-in`. `docs/UI-VERIFICATION.md` now states 1,020 / 340 per
  language. Historical 912/930 figures in `docs/PROGRESS.md`, the
  checklist batch log and the traceability inventory describe earlier
  trees and the CI #1383 run, and stay as history.
- **26 of 26 route patterns baselined.** All 16 signed-in routes
  (empty/restricted, both themes, mobile/tablet/desktop, en/te/hi),
  all 11 public routes (`/`, features, how-it-works, about, contact,
  grievance, resources, four built-in guides, the published-guide
  shell) and `/sign-in`, plus populated states for the 9 owner-data
  routes (dashboard, saved, applications, insights, jobs, resume,
  skills, settings, preparation; 186 screens), open overlays, modal
  dialogs, loading skeletons, the auth-notice/route-failure states,
  the published-guide states and the route error boundary.
  `scripts/tests/check-ui.ts` additionally drives every route
  functionally across Chromium/Firefox/WebKit at 320–1920px
  (overflow/axe/keyboard), which is behaviour coverage, not pixels.
- PNG files beside the twins are git-ignored local artifacts. Only
  the `.b64` twins are tracked.

### Recorded gaps (in `scripts/tests/visual-coverage.ts`, enforced)

None. Both gaps recorded at the Batch 165 audit are closed, and the
guard now reports `26/26 route patterns baselined, 0 recorded route
gap(s), 0 recorded state gap(s)`:

1. **`/resources/guide`** — the capture mock serves a synthetic,
   labelled sample published snapshot, and the resources-index card,
   the populated guide, its held-open loading note and its
   missing-slug state are baselined in both themes at
   mobile/tablet/desktop in en/te/hi (72 screens). Each capture
   proves its own state (sample title/summary, the real card and
   back-to-resources links, or the absence of the article behind the
   loading/missing note). The populated guide also exposed a wording
   defect: it reused the built-in guides' note claiming the title and
   summary follow the interface language, which a published snapshot
   does not; it now carries its own localized English-only note.
2. **Route error boundary** (`apps/web/src/app/error.tsx`) — the
   plain-language recovery card is baselined in both themes at
   mobile/tablet/desktop in en/te/hi (18 screens), reached by a
   deterministic render error forced in the capture harness only (the
   published-guide view's slug read throws; no production route, copy
   or test hook exists for the capture). Each capture proves the
   localized Try again / Go to dashboard actions, the card inside the
   viewport and no sign-up claim. This strengthens item 20.12
   (error/failure journeys), which stays partial until exact-head CI
   and owner acceptance.

### Known limits that are not route gaps

- 320px pixel coverage is the core settled screens + loading
  skeletons only; other routes are pixel-covered from 390px and
  functionally checked at 320px by `check-ui.ts`. No 1024/1440/1920px
  pixel baselines exist (functional responsive checks only).
- Populated baselines do not exist for ai-assistant,
  career-resources, matching (static/status) or invitations,
  referrals, recruiter, admin (flagged-off/restricted): their
  empty/restricted baselines are the honest screens, by design.
- Overlays/modals are baselined over dashboard/applications only.
- Item 17.19 is already verified on the 912-screen CI #1383 evidence;
  the 1,020-screen set still needs its own exact-head CI compare
  before anyone cites 1,020 as CI-proven. The new baselines were
  captured and compared locally at 0 changed pixels on a machine with
  the Noto Telugu/Devanagari faces; CI provisions the same families
  (`scripts/ci/ensure-visual-fonts.mjs`) and the thresholds are
  unchanged, but a CI-image font difference would still surface there
  first, honestly, as a diff. Screenshot parity is not native
  screen-reader or real-device acceptance (17.17/17.18/19.09/19.10/
  20.11 stay partial).

## Next promotable items — prep, no promotion

Batch 163 audited every partial item and promoted the seven closed by
CI #1383; Batch 165 re-audited and found none movable. Since then the
tree gained Batches 164–165 and the public landing, none with
exact-head CI yet. The next promotion round therefore starts with one
exact-head CI run (Quality gates + Services/integration/browser/axe/
visual) on the merged head, then re-audits only the items below.
Anything not listed keeps its recorded gate (legal B-03, provider
B-06/live data, native te/hi, AT/screen-reader, real device, paid AI,
recruiter launch, RC/tag, penetration test, manual-dispatch runs).

| Item                                      | Why it is next                                                                                                                                                                               | Evidence still required before promotion                                                                                                                                                                                                            |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 18.01 Landing page                        | Gap text is stale: it says root stays private sign-in with no landing until legal launch, but `/` is now the public landing and `/sign-in` the sign-in route, with 18 public-home baselines. | Exact-head CI on the landing tree; owner acceptance of the landing copy/claims; confirm the legal-launch condition is satisfied or record it as the remaining limit. Update the stale gap text either way. Do not promote on local baselines alone. |
| 9.10 Follow-up reminders                  | Batches 164–165 shipped the follow-up queue and its web UI; recorded gap still cites Batch 4-era missing CI, live email delivery and native review.                                          | Exact-head CI + browser evidence for the queue UI; live email delivery proof or an explicit recorded limit; native te/hi review of the new copy.                                                                                                    |
| 20.12 Error/failure journeys              | Browser error journey + every-route journey exist; both recorded screenshot gaps are now closed locally (published-guide states and the route error boundary baselined).                     | Exact-head CI on the 1,020-screen set, owner acceptance of the complete journey set.                                                                                                                                                                |
| 17.19 evidence refresh (already verified) | Baseline set grew 912 → 930 → 1,020 after the verifying CI run.                                                                                                                              | Exact-head CI visual compare at 1,020 screens; then update the inventory external-evidence line. Status does not change.                                                                                                                            |

Explicitly **not** next, despite short gap text: 15.04/15.05/15.01
(provider activation B-06 + live salary data), 21.01/21.06/21.07
(tagged/published release, owner authorization), 18.14 (approved
legal pages), 6.03/6.04/6.07/6.09 (live provider observations).
Short gap text is not promotability.

## Merge checklist for this prep

- `scripts/tests/visual-coverage.test.ts` is wired into the
  `test:unit` script in `package.json`; it must still not be cited as
  CI evidence until an exact-head CI run executes it.
- Keep the file-audit manifest entries for the changed and new files
  (the visual harness, coverage guard and test, the locale and
  resource-guides changes, this document and the 90 new baseline
  twins) in step with their bytes.
- Run focused checks: coverage-only mode above,
  `node --import tsx --test scripts/tests/visual-coverage.test.ts`,
  prettier/eslint/typecheck on the touched files, and
  `npm run traceability:check` (counts unchanged).

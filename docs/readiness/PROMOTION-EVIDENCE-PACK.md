# Promotion evidence pack — next exact-head CI (Batch 166)

Update 2026-12-24: the exact-head CI named below landed (run
51546826913 on develop `a3e595c`, run 51603273366 Success on develop
`db5c0fca`) and 18.01, 20.12 and 20.05 were promoted under delegated
acceptance, then merged to `main` as PR #221 (`2de212d`). Counts are
now **177/328 verified (54.0%), 138 partial, 12 gated, 1 not-started; Stages 1–4 50/57**. The tables below are the Batch 166
preparation record. Next candidates: 7.03 experience matching — its
labelled-corpus calibration and browser reason assertion landed
2026-12-24 — and 7.04 education eligibility / 7.06 industry fit,
whose labelled synthetic corpus evaluation (44 education cases, 43
industry cases covering all 16 industries, calibration floors) landed
2026-12-24. Each promotes only on exact-head CI green on the head
carrying its batch plus delegated acceptance (7.06 also native review
of its strings), with the synthetic-corpus honest limit recorded as
for verified 7.08; counts stay 177/328 until then. Registration stays closed, no provider is
activated, recruiter/referral surfaces stay flagged off, and no
release candidate has been cut.

Method: every partial item was re-audited against its recorded gap in
[OWNER-ROADMAP-TRACEABILITY.json](../requirements/OWNER-ROADMAP-TRACEABILITY.json),
continuing the Batch 163 gate list and the Batch 165 re-audit. An item is
a candidate below only if its remaining gap is closed by evidence, not
by relabelling. Short gap text is not promotability.

## Candidate on the next exact-head CI + owner acceptance

| Item               | Evidence that must exist before promotion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 18.01 Landing page | 1. Exact-head CI green on the merged head containing the public landing at `/` and sign-in at `/sign-in`: Quality gates plus Services/integration/browser/axe/visual, including the 1,020-screen visual compare with the 18 public-home baselines and `apps/web/src/lib/public-routes.test.ts` (canonical/sitemap/robots/OG on `careerscope.tech` only). Record run id, attempt and full SHA. 2. Owner acceptance of the landing copy and claims as truthful with registration closed (no sign-up claim, no provider/ranking claim). 3. Owner record that the legal-launch condition in the gap is satisfied for a landing page while registration stays gated on B-03 — or, if it is not, 18.01 stays partial and only the gap text is updated. Do not promote on local baselines alone. |

| 20.12 Error/failure journeys | 1. The two formerly unbaselined failure surfaces (`/resources/guide` published-snapshot states and the route error boundary in `apps/web/src/app/error.tsx`) are now baselined locally; the guard reports 26/26 route patterns, 0 recorded gaps, 1,020 screens (see [SCREENSHOT-COVERAGE-AND-NEXT-PROMOTABLE](SCREENSHOT-COVERAGE-AND-NEXT-PROMOTABLE.md)). Local capture is not CI evidence. 2. Exact-head CI green on the merged head: browser error journey, every-route journey and the 1,020-screen visual compare. Record run id, attempt and full SHA. 3. Owner acceptance of the complete journey set as the defined set, with native AT/real-device limits recorded under 17.17/17.18/19.09/19.10/20.11. |

Those are the only items a green CI run plus owner acceptance can
honestly close. Promoting both would move the count to 176/328
(53.7%), partial 139; promoting one moves it to 175/328 (53.4%).

## Candidates after named internal work, then CI + acceptance

These gaps are internally closable; none needs legal B-03, provider
B-06, native te/hi, AT, deployment, paid AI, recruiter launch or an RC.
Each still needs its own exact-head CI and recorded owner acceptance
after the work lands.

| Item                                       | Internal work first                                                                                                                                                                                                                                                                                                                                                                                   | Then required evidence                                                                                                                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 20.05 Application → interview → outcome    | None in code (local, exact-head CI pending): the exact-candidate browser journey exists in `scripts/tests/check-ui.ts` — save → apply (candidate-confirmed; declining opens no evidence form and changes nothing, no auto-apply) → interview organizer → outcome (decline/accept) → CSV export, per engine (Chromium/Firefox/WebKit) with responsive-width checks. Local presence is not CI evidence. | Exact-head CI green on that journey + owner acceptance; integration evidence (`apps/api/src/interviews.integration.test.ts`, `apps/api/src/application-export.test.ts`) already exists.                                       |
| 19.18 Scheduled regression/security checks | None in code: the checker and workflow configuration already exist and exact-head CI #1250 was green. What is missing is execution evidence — the hosted scheduled run #1252 on `main` failed.                                                                                                                                                                                                        | One observed green hosted scheduled (nightly cron) run, or a `workflow_dispatch` run explicitly recorded as scheduled-suite evidence, with run id/SHA, + owner acceptance. A normal push CI run does not close this item.     |
| 17.19 evidence refresh (already verified)  | None.                                                                                                                                                                                                                                                                                                                                                                                                 | Exact-head CI visual compare at 1,020 screens (verified on the 912-screen CI #1383 evidence; 930 was the intermediate landing-tree total); then update the inventory external-evidence line. Status and counts do not change. |

## Not candidates — gate that remains

- **9.10 Follow-up reminders**: queue + web UI shipped (Batches 164–165),
  but live email delivery proof and native te/hi review of the new copy
  remain. CI alone must not promote it.
- **Legal B-03**: 2.05 (gated), 18.07, 18.08, 18.09, 18.12, 18.14, 20.01.
- **Native Telugu/Hindi review**: 2.06, 2.10, 2.12, 4.11 and every other
  item whose gap cites it. AI-reviewed, regression-asserted strings do
  not substitute for a native reviewer.
- **Native AT / screen reader / real device**: 4.06, 17.17, 17.18,
  19.09, 19.10, 20.11 and peers.
- **Provider B-06 / live data**: Stage 05 (5.01–5.14; 5.06 Workday
  not-started, de-scoped), Stage 06 trust items, 8.01, 8.10, 15.01,
  15.03–15.05, 17.05 live card content, 18.13 public expired-posting
  pages. Fixture tests do not establish permitted use.
- **Unmeasured quality / content**: 7.02–7.07, 7.13–7.16, 12.14, 12.15,
  15.09, 15.11 (learning-path content is never fabricated).
- **Gmail CASA (B-08)**: 12.12, 12.13. **Paid AI**: 10.07, 10.14, 10.15,
  11.10, 11.11, 16.17, 19.14 (gated).
- **Recruiter/referral launch**: Stages 13–14, 12.06, 16.05, 16.06,
  20.07, 20.08, 22.05 (gated where marked).
- **Release candidate / tag / publication**: Stage 20 acceptance
  sign-offs, 21.01, 21.03–21.07, 21.10–21.12, Stage 22 final reports.
  Checksum/artifact tooling existing (21.05/21.07) is not published
  artifacts.
- **Substantive/external proofs CI cannot close**: 4.02 deploy-time
  backfill + host-volume encryption, 16.10 backup/third-party deletion
  execution, 19.07/20.10 penetration test, 19.12/19.15 manual-dispatch
  failure-injection and load runs, 21.14 exercised live rollback.

## Exact evidence to record at promotion time

For each promoted item, in the same commit as the status change:

1. Inventory: `currentStatus` → `verified`; append to `externalEvidence`
   the exact-head CI run id + full SHA + jobs that passed, the owner
   acceptance (who, date, scope), and the honest limit that remains
   (the Batch 163 pattern). Update `gap` to state what closed it; never
   delete the historical gap text.
2. Recompute counts from the inventory (never hand-count):
   `npm run traceability:check`, `npm run release:final-report` and
   `npm run release:blockers` must agree with every document updated.
3. Sync the current-status headers in [PROGRESS](../PROGRESS.md),
   [ALL-STAGES-PLAN](../ALL-STAGES-PLAN.md),
   [FINAL-AUDIT](../FINAL-AUDIT.md),
   [RELEASE](../operations/RELEASE.md) count lines and
   [RELEASE-READINESS](../operations/RELEASE-READINESS.md); add a batch
   entry to PROGRESS and ALL-STAGES-PLAN. Historical batch entries keep
   their own checkpoint counts.
4. Run the file-audit manifest sync (`npm run audit:stage01 --
--require-complete`) for any new/changed files and
   `npm run format:check` on touched files.
5. A green run for another commit, a local-only run, or screenshot
   parity is never evidence for native review, AT, real-device, live
   provider, legal or release gates.

## Stale-record fixes made with this pack (Batch 166, no promotion)

- PROGRESS and FINAL-AUDIT current-status headers now state 174/328;
  the 44/85 checkpoint and Batch 8/9 audit are labelled historical.
- BLOCKERS B-05 and RELEASE/RELEASE-READINESS no longer claim no server
  is running or the domain does not resolve: the isolated VM deployment
  was live-verified 2026-12-22 on an earlier revision; B-05 now gates
  deploying the exact candidate with live proofs.
- RELEASE no longer claims CI misses `develop`; the workflow triggers
  on `main`, `dev` and `develop`.
- Release-report generators no longer emit stale Batch 90 / CI #1232 or
  "no server" manual-gap lines (timeless wording, tests updated).
- Inventory gap corrections appended for 18.01, 9.10, 17.05, 21.14,
  22.10, 22.14, 22.15. No status changed.

## Cross-project checks (2026-12-22)

- Canonical/SEO: every public route canonical, sitemap, robots,
  Open Graph/Twitter card and JSON-LD URL uses only `careerscope.tech`;
  no other project domain appears. Pinned by
  `apps/web/src/lib/public-routes.test.ts`. Search Console
  verification/indexing still needs owner access; no ranking claimed.
- Production wording: no demo, sample-data or AI-generated wording in
  user-visible UI copy; registration-closed and flagged-off states say
  so plainly.
- Image filenames: descriptive brand assets only (`logo-full.png`,
  `logo-full-transparent.png`, `logo-icon.png`,
  `logo-icon-transparent.png`, `og-image.png`, `hero-mountains.jpg`).
- README: status points at the production checklist and states
  registration stays disabled until B-03 clears; no counts are
  hard-coded there, so it cannot go stale on promotion.

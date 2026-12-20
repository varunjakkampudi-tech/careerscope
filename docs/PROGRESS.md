# Program progress

One row per roadmap stage. A stage is complete only when its gate in [GAP-MATRIX](GAP-MATRIX.md)
is met, its tests are recorded in [TEST-MATRIX](TEST-MATRIX.md), and every blocker that affects it
is listed in [BLOCKERS](BLOCKERS.md). Stages run one at a time. Hosting, backups, and deployment are outside the revised 22-stage checklist scope.

| Stage | Name                                          | Status        |
| ----- | --------------------------------------------- | ------------- |
| 01    | Foundation, governance, architecture          | Complete      |
| 02    | Authentication and account security           | In progress   |
| 03    | Candidate onboarding and professional profile | In progress   |
| 04    | Resume management and parsing                 | In progress   |
| 05    | Multi-provider job discovery                  | In progress   |
| 06    | Ghost-job, spam and fraud detection           | In progress   |
| 07–22 | See owner roadmap                             | See inventory |

## Stages 1–6 production-readiness checkpoint

The [owner roadmap](requirements/OWNER-ROADMAP-TRACEABILITY.json) records **44 of 85 items verified (51.8%)**. Stage verification counts are 15/15, 9/14, 14/16, 5/12, 1/15 and 0/13 respectively. Recent green hosted checks validate engineering changes, not production readiness or status promotion. The separate [v12 requirements inventory](requirements/V12-REQUIREMENT-INVENTORY.json) reports 153 launch-blocking gaps; that count is not a count of Stage 1–6 items.

- **Registration and discovery are gated.** Registration still requires counsel-approved legal text and public HTTPS URLs. No discovery provider has a current approved production permission profile; synthetic adapter and database tests do not establish live permitted use.
- **Résumé readiness is incomplete.** Host-volume encryption and parsed-content protection lack recorded verification. Full document preview, per-field parsed correction, and recomputation of existing results are not established.
- **Job trust remains incomplete.** Item 6.01 is partial: merged [#148](https://github.com/varunjakkampudi-tech/careerscope/pull/148) and [#152](https://github.com/varunjakkampudi-tech/careerscope/pull/152) verify timestamp ordering in isolated PostgreSQL and exact stored values at the authenticated market API boundary. This does not change the verified total or establish live provider behavior. Candidate feedback is recorded per owner/job, but the evidence does not establish end-to-end report handling, moderator review, false-positive monitoring, or authorized live link availability checks.
- **Repost tracking (6.02) is partial.** Merged [#147](https://github.com/varunjakkampudi-tech/careerscope/pull/147) counts only a saved result, [#150](https://github.com/varunjakkampudi-tech/careerscope/pull/150) preserves the newest claimed date in live collection code, and [#161](https://github.com/varunjakkampudi-tech/careerscope/pull/161) applies the same rule in backfill and keeps its PostgreSQL test in the integration suite. This does not enable a provider, establish production behavior, or change the verified total.
- **Release evidence is separate from checklist scope.** CI tests and builds images without publishing or deploying. Isolated `all`/all-browser [CI run 48255282456](https://github.com/varunjakkampudi-tech/careerscope/actions/runs/48255282456) passed on dev `ce7ad55fdfe2738afd6a5e49d3f03ee8e7961d5d`, including the disposable performance, soak and recovery suites. The recovery drill compared 30 restored PostgreSQL tables and restored an encrypted filesystem version plus parsed result without owner data. This does not establish live staging smoke, monitored production operation, or production backup/rollback. Hostinger hosting, server backups, and deployment are excluded from checklist completion; the exclusions are not live operational assurances.

Stage 01 file audit: [STAGE-01-FILE-AUDIT](audits/STAGE-01-FILE-AUDIT.md); the current JSON record is the source of truth for tracked-file coverage and passes the complete-coverage gate. Checklist item 1.01 was independently approved at PR #18, exact SHA 5fa4776b7fe4ddd9c604c0d7d7fcec596d3d8964. All 15 Stage 01 checklist items are verified in the [owner-roadmap inventory](requirements/OWNER-ROADMAP-TRACEABILITY.json). The closing revision, merge commit 397025bdd43ae293a081e2728fadc67dafb62df1, passed hosted run 42310969989 (Quality gates and Services, integration, and Chromium/Firefox/WebKit browser acceptance). The historical audit checkpoint contained 514 tracked files: 446 reviewed and 68 not-applicable-source, with no partial or unreviewed entries and no open critical/high findings. The audit re-reviewed stale/new records and now requires complete coverage; the conditional PR #68 review comments were addressed. Historical dev SHA 036dd3c11278a26534544792f4834a0902214d17 passed hosted run 42763470961 (Quality gates and Services/integration/browser; the production image build was skipped for the push). PR #74 was approved by independent review at exact SHA 2953f9124832807d3e47dfdfff95b62ed7b434a0, passed all three required jobs in run 42797486814, and merged to dev as fe79b695d00447537d5993d97ac66cec0a6e2ee5. Historical post-merge run 42799635203 (attempt 2) passed Quality gates, failed Services/integration/browser, and skipped the image build. This was not a successful release check. No image was published. The earlier PR #18 approval remains tied to its exact SHA. The accepted low-severity S1-F014 database risk remains documented. Hostinger deployment and server backups are excluded from scope. See the [FOUNDATIONS](FOUNDATIONS.md) crosswalk.

Owner 22-stage roadmap item 1.07, API/OpenAPI contracts, is verified for the registered route surface; see [API-OPENAPI-REVIEW](architecture/API-OPENAPI-REVIEW.md). The 13-item repository foundations register has its own numbering; its item 1.07 refers to migration integrity and is tracked separately in [FOUNDATIONS](FOUNDATIONS.md).

Owner 22-stage roadmap item 1.08, browser acceptance, passed on all three Playwright engines in hosted pull-request run `42250586504` for exact SHA `faaff952a43bd7f23db6caaf545d704a994a8e50`; see [UI-VERIFICATION](UI-VERIFICATION.md). Final Stage 01 cross-browser acceptance also passed on the closing revision in hosted run `42310969989`.

Owner 22-stage roadmap item 1.09, standardized error handling, is verified locally for the API and web client, including database-backed 409 and 507 cases; see [API-SURFACE](API-SURFACE.md) and [TEST-MATRIX](TEST-MATRIX.md). Hosted Node 24 CI on the item PR remains the release gate.

Owner 22-stage roadmap item 1.10, critical technical debt, has no open critical or high findings in the prioritized [TECHNICAL-DEBT](architecture/TECHNICAL-DEBT.md) register. The current dependency audit reports zero vulnerabilities; the closed minimatch record reflects the publisher's affected range. Low-severity cleanup and accepted risk remain visible. See [TEST-MATRIX](TEST-MATRIX.md). Local unit, integration, lint, typecheck and security checks passed; `npm run check` was blocked at repository-wide formatting because it included the preserved untracked Playwright artifact. Local Node is 22.23.2; hosted Node 24 CI on the item PR remains the release gate.

Owner 22-stage roadmap item 1.11, engineering standards, has local baseline evidence for the enforceable standards represented by project scripts and CI: EOL, privacy, architecture boundaries, traceability, formatting, lint, application and test type checks, unit/domain/integration/query-budget/browser suites, dependency audit, migration check and production build. Baseline evidence on `dev` commit `8cc4b178e8878ad8ca8c984af9ef4ffcdebd1258` used Node 24.22.1; see [TEST-MATRIX](TEST-MATRIX.md). Functional browser, axe, keyboard and responsive checks passed in Chromium, Firefox and WebKit. The local visual comparison is not authoritative on Windows because its committed baselines are Linux-specific; the local `sign-in-mobile` comparison differed by 0.918%. Hosted Linux CI on exact PR #28 SHA `7834f362b199d8dcfb7f3ef264ae17f449cd0b86` passed all required jobs, and independent review approved that SHA. Manual provider/release acceptance remains separately tracked; the owner roadmap's excluded deployment and backup scope is not part of this item.

Owner 22-stage roadmap item 1.12, GitHub Actions quality gates, is verified in [.github/workflows/ci.yml](../.github/workflows/ci.yml) and [CI-CD](operations/CI-CD.md). Pushes to `dev` and `main`, pull requests targeting either branch, the nightly schedule, and allowlisted manual runs are configured. On 2026-11-06, the `dev` push for merge SHA `70e640f9492e7ba8d9459c4d0875fbbb1012fc82` passed Quality gates and Services in run `42273730997`; the Services job included integration, Chromium, Firefox, WebKit, accessibility, keyboard and responsive checks. PR #28 run `42270404013` passed all three required jobs on exact SHA `7834f362b199d8dcfb7f3ef264ae17f449cd0b86`, including the runtime and proxy image builds; those images were not published. Optional performance, soak and recovery steps were not counted as passing in the push run. No production deployment or backup work was performed.

Owner 22-stage roadmap item 1.13, verify the `main` ruleset only, was checked against the live repository rulesets API on 2026-11-07. The API returned one active ruleset, ID `26263919`, targeting exactly `refs/heads/main`; no ruleset targets `dev`. It requires linear history and the `Quality gates` and `Services, integration, and browser suites` status checks, with strict status enforcement disabled and 0 required PR approvals; it blocks deletion and non-fast-forward updates; repository-role ID 5 can bypass at all times. This was a read-only verification; no repository settings were changed. See [FOUNDATIONS](FOUNDATIONS.md) for the exact disposition.

Owner 22-stage roadmap item 1.14, complete requirement/test traceability, is verified on `dev` after PR #31 merged as `0c7972df1058ec335adc98c1433659597ba6934e`. The [owner-roadmap inventory](requirements/OWNER-ROADMAP-TRACEABILITY.json) enumerates all 328 items and 22 stages, pins the original checklist fields, records evidence/tests/gaps, and marks future items as not started. The original owner attachment hash matches the pinned source SHA, and all 328 source rows match the inventory. The existing 43 surface rows and 319 v12 clauses remain separate inventories. Hosted PR run `42295843468` passed all three required jobs on exact head `8a4edb64f21c52f034b023f0a556902f485da8b3`; independent code review and the owner's ChatGPT review approved that exact SHA. Post-merge run `42299369062` passed Quality gates and Services/integration/browser suites on the exact merge commit; production image build was skipped for the `dev` push. Hostinger, server backups and production deployment remain excluded.

Owner 22-stage roadmap item 1.15, shared design components, is verified against the existing reusable UI foundations: documented tokens and component guidance, loading/error/empty states, shared panel surfaces, branding, match evidence, and the authenticated dashboard shell. `scripts/tests/design-system-doc.test.ts` passed all six assertions locally; the hosted closeout CI runs this guard and cross-browser UI/accessibility checks on the reviewed revision. Existing screen-specific control styles remain documented to preserve approved visual differences. No visual redesign was introduced.

Owner item 2.12, lost-email recovery sign-in: The frontend treats a rejected recovery code as invalid or expired without retrying the session or emitting an expiry event. Exact hosted run 47703929966 passed all three required jobs for PR #156 head `c7ecfd9b4be49b378930e9293e43681a72afce28`; the browser journey covers the generic response, invalid-code recovery, successful navigation, accessibility and responsive behavior. This is evidence for the lost-email journey, not owner acceptance of the full authentication UI. Owner item 2.12 remains partial.

Owner roadmap item 2.05, new-account registration, remains gated pending counsel-approved legal text and public HTTPS URLs; production deployment remains excluded. Owner item 2.06 remains partial pending native-language review of localized acceptance copy. An AI-only comparison found the Hindi privacy acknowledgement used acceptance language where English says acknowledge; the Telugu and Hindi labels now confirm receipt, and locale plus rendered accessible-label assertions cover the full copy. This automated review is preliminary and does not replace native-language review. Owner item 2.07, session rotation, and 2.08, device/session management, have PostgreSQL integration evidence recorded in [TEST-MATRIX](TEST-MATRIX.md). Owner item 2.09, secure email change, has PostgreSQL evidence for address-bound codes and session revocation plus browser workflow evidence. Owner item 2.10, account recovery, is partial: its PostgreSQL integration test covers ownership checks, recovery-address confirmation, cooldown, recovery sign-in, rejection and single-use behavior, security notices, and removal. An AI-assisted comparison found no obvious meaning reversal in the Telugu and Hindi recovery strings for address setup, the 72-hour cooldown, or recovery sign-in, but this is preliminary and does not replace native review; the native-language gap remains open (legacy local row 2.17). Stage 02 local gap-matrix IDs are legacy and differ from canonical owner-roadmap IDs; the traceability inventory is authoritative.

Owner item 2.11, unauthorized access protection, remains **partial**. Current implementation evidence covers email-OTP sign-in, OTP failure throttling, session revocation/logout, and best-effort new-device alerts; the linked checks are listed in [TEST-MATRIX](TEST-MATRIX.md). The owner attachment gives only the item title and Partial status, without item-specific acceptance criteria. Legacy local row 2.18 covers suspicious-activity protection and notes that threshold step-up is not built because every sign-in already requires an email code; the attachment does not explicitly map that local row to owner item 2.11. Keep item 2.11 partial until the owner confirms its intended acceptance scope or supplies the missing criteria.

Stage 02 evidence: [GAP-MATRIX](GAP-MATRIX.md) rows 2.01 to 2.20 and [TEST-MATRIX](TEST-MATRIX.md).
The historical commit `c12838e` passed the recorded local gates, integration suite, Chromium browser
suite, and hosted rerun `41221224982`; its first hosted run failed in the private test-selection
integration test. That historical evidence does not close the current owner checklist gaps. B-02 is
closed (no second provider in Stage 02). Owner item 2.05 remains gated on counsel-approved legal text
and public HTTPS URLs; its registration implementation is already covered by tests, but those tests
do not satisfy the external approval gate. Items 2.06, 2.10, 2.11, and 2.12 remain partial in the
authoritative [owner-roadmap inventory](requirements/OWNER-ROADMAP-TRACEABILITY.json). Stage 02 is
therefore in progress; none of these item-level gaps is deferred to deployment.

Owner Stage 03 progress: items 3.01–3.12 are verified and merged through PR #55. Item 3.11 Salary expectations was approved at exact SHA `bdade0c6910cd3193717d12cd9de47e669e882c4`; hosted run `42365143652` passed all three jobs and the merge commit is `8515e871337a03349d96736d0f31f6580012662f`. Item 3.12 Availability/notice period was accepted at exact SHA `6aca4d9d8996e0f38bd34cecb4c89c9dee4bc6aa`; hosted run `42368802616` passed all three jobs, including profile save/reload, accessibility, keyboard, and responsive browser checks. ChatGPT issued final acceptance and PR #55 merged as `6d9789cb34d0100ba8a5845b2edfca9ea8fd88d4`. Candidate availability and preferred contact are owner-controlled profile details and are excluded from job matching. Legacy profiles infer availability from saved notice days; recruiter visibility remains under owner item 3.15. See the owner-roadmap inventory and [TEST-MATRIX](TEST-MATRIX.md). Preferred titles are candidate-defined preferences. Projects, work-history and education are candidate-provided claims, not independently verified and excluded from matching inputs. Age screening is a self-reported 18+ eligibility check and does not verify identity. Signup remains disabled pending the separate legal gate for owner item 2.05.

Owner item 3.13 (Profile picture) is verified and merged to `dev` in PR #58 as `6a81241c9d3c1b1fc7ff04fbb7e8fa76aff91845`. The feature stores one private, normalized WebP per account and exposes authenticated owner-scoped read/replace/remove endpoints, with no public or recruiter-facing photo path. PR #57 feature SHA `7d671f731234d535c25c5d0279a8d09af986d285` passed hosted run `42386991607`; the post-merge run `42388956384` exposed a browser request-lifecycle issue. PR #58 shares owner-scoped avatar reads, passes React Query cancellation to fetch, and verifies one photo refresh request serves both avatar slots. Exact accepted head `05fa7a1edcf9178ec3f6e8c49a63810842aab8ea` passed all three jobs in hosted run `42394248888` and received independent final acceptance. The checklist now records 37/328 verified; the prior live `dev` count was 36/328.

Owner items 3.14 (Candidate verification workflow) and 3.15 (Profile visibility/privacy) have safe defaults implemented and remain partial pending an owner decision. Claims are owner-only, bounded and always claimed-unverified (no KYC, no verified badge); visibility is private-only and server-enforced with recruiter/public options disabled. Options, recommendation and the decision needed are recorded in [VERIFICATION-AND-VISIBILITY-DECISION.md](requirements/VERIFICATION-AND-VISIBILITY-DECISION.md). Prior branch work for both items was inspected and deliberately not merged as-is.

Owner item 3.16 (Profile completeness checklist) is verified and merged to `dev` in PR #69 as merge commit `43f34f9863ac3e5d528df88fb356da380252282b`. ChatGPT approved the implementation and documentation at exact PR head `1a02c9b9a48773e62f65b93703d5e0f0aae17031`; hosted run `42758118526` passed all three required jobs on that exact head (the image was built but not published). The post-merge `dev` run `42759315007` passed Quality gates and Services/integration/browser suites; the image job was skipped for the push event. At the time of PR #69, the inventory recorded 38/328 verified items (14 in Stage 03); later Stage 04 progress is recorded below. Earlier failed account-switch test revisions and their corrections remain documented in [TEST-MATRIX](TEST-MATRIX.md). The checklist measures saved candidate-entered fields only; legacy profiles with no career-stage value may satisfy the background criterion through education, experience, or projects. These are candidate claims, not verified professional history.

Owner item 4.01 (Resume upload) is verified and merged in PR #77. Approved PR head `d4223c9c0012b7d5699b2ad55f5a27e7e9145e60` passed all three required jobs in run `42865852562` and received independent exact-head approval; it merged to `dev` as `973082d33eaf59ede35217e34c128d074d65c46c`. Post-merge run `42868494961` passed Quality gates and Services/integration/browser on that exact merge SHA; production image and performance/soak/recovery were skipped on the push event. Those latter checks passed earlier on implementation SHA `964cdd9f4b2141d7d4edbd5d2f4e4d5d4d299bed` in run `42852863961`; local runtime and proxy Docker builds also passed on that implementation SHA. The pre-merge production image was built but not published. At that point the canonical verified inventory was 40/328. Later Stage 04 closeouts are recorded below; owner item 2.05 remains gated on counsel-approved legal copy and public URLs.

Owner item 4.05 (Extract experience, education and skills) is verified and merged to `dev` in PR #72 as merge commit `444ed255cb02a72fa543c5fdf9b65b8151c9d494`. Owner acceptance covers implementation SHA `8d1b3e2a74e5d372d7e98281a6e28871685d672b`; implementation run `42597590755` and documentation-sync run `42819440306` passed all three required jobs on their exact heads. At the PR #72 checkpoint, the inventory recorded 39/328 verified items: 15 in Stage 01, 9 in Stage 02, 14 in Stage 03 and item 4.05 in Stage 04. At that checkpoint progress was 40/328 after item 4.01 closeout. Post-merge `dev` run `42821920705` passed Quality gates and Services/integration/browser suites on the merge SHA; the production image-build job was skipped for the push event. Current inventory after the later 4.07 closeout is 41/328. Items 4.02–4.04 and 4.10 have existing implementation evidence but remain partial pending their own sequential checklist review and exact-commit approval; PR #72 did not review or approve those items. Employer and education authenticity remain unverified.

Owner item 4.06 (Resume preview) remains partial. The review offers extracted text and a profile draft. This change adds a keyboard-operable link to download the original file for the selected parsed version through the existing owner-only attachment route. It does not add in-app rendered PDF/DOCX preview or document navigation. A local synthetic Firefox check covers native attachment behavior, not hosted full-application acceptance. Work on item 4.07 proceeded without closing 4.06. Owner item 4.07 (Multiple resume versions) is verified and merged to `dev` as PR #82 merge commit `39278d0a88acaa31458c028bca38e1411001b925`. ChatGPT independently approved exact PR head `8b8d1f0ae3ec57c1a4db9e83233297704d63375d` in the fresh review session after checking CI run `43246817636`; that run passed Quality gates, Services/integration/browser (including PostgreSQL/Redis integration, browser, axe, keyboard and responsive checks) and production image build (not published). The post-merge run `43249523028` passed Quality gates and Services/integration/browser on the merge commit; the image job was skipped on push. Performance, soak, recovery and passive notification checks were skipped by workflow inputs and are not claimed as passed. The existing Chromium UI journey covers deletion of version 2 followed by continuation as version 3; migration and concurrency tests cover counter backfill and serialized allocation. The canonical inventory is now 41/328 verified: 15 in Stage 01, 9 in Stage 02, 14 in Stage 03, and 3 in Stage 04 (4.01, 4.05 and 4.07). `sourceStatus: Partial` remains preserved as the source checklist label; current status is verified. Item 4.08 remains separately partial and is not included in this closeout. Hosting, backups, and deployment remain excluded.

Owner item 4.11 (Resume quality diagnostics) is implemented on branch codex/stage04-item411-quality-diagnostics, based on dev. The resume screen reports extracted character count and whether parser output detected skills, work experience and education; it says these checks do not establish accuracy or completeness, prompts candidates to inspect and correct extracted text, and assigns no score. The full local unit suite passed 376 tests with 3 skipped on the earlier documentation revision SHA 514ca8a81c643e1365e52d0cd27c1d80bd4c77ab (Node 22.23.2); the final cross-engine UI-settlement follow-up has focused 6/6 request tests and test typecheck passed for 97 canonical test files. Local environment checks included formatting, ESLint pre-commit hooks, git diff --check and audit:stage01. Exact-head Node 24 GitHub Actions run 43305195451 passed all three required jobs on SHA 796cbc68e006978c5bbefe15fd8f823f4fd9e296: Quality gates; PostgreSQL/Redis integration and browser/axe/keyboard/responsive suites; runtime and proxy production image builds (built, not published). The independent reviewer approved the follow-up code after verifying the exact PR head and CI. Passive notification, performance, soak and recovery checks were skipped and are not claimed as passed. The reviewer resolved the initial predicate-scope concern by restricting the cross-engine exception to explicitly tagged earlier-route GET fetches; existing Chromium stale-route allowances remain unchanged. Telugu/Hindi copy is AI-assisted without native-speaker validation; per the owner's standing policy, AI translation review with limitations recorded is acceptable, but linguistic accuracy is not certified. Item 4.11 remains partial pending merge to dev and post-merge verification. The inventory was 41/328 verified at this earlier checkpoint; the later item 4.10 closeout brought that historical total to 42/328.

PR #85 was refreshed against `dev` at `ff5c234fa385c7e2675ac418fa404515a9ef3d0d`. The added test-harness exception now applies only to explicitly tagged Firefox GET fetches from a replaced route. Historical approvals apply only to their recorded revisions; fresh exact-head CI and review are required. Item 4.11 remains partial.

PR #82 browser-harness follow-up: run `43173577319` on `8a81ccf90e2be3314ae93cba5ed3fea97eec784d` exposed a stale Stage 01 audit hash and a second pending-only outbox lookup in the four-source browser scenario. Both search assertions now query durable `search.collect` records by aggregate id and validate `commandSchema`. Commit `07f10cf3933d14139dd7278557808172dc1cf6f4` preserves superseded audit review provenance in append-only `history` entries. Exact-head run `43176172908` passed all three required jobs on that SHA. Final exact-head ChatGPT review approved `8b8d1f0ae3ec57c1a4db9e83233297704d63375d`; documentation-sync CI `43246817636` passed all three jobs. PR #82 merged as `39278d0a88acaa31458c028bca38e1411001b925`, and post-merge run `43249523028` passed Quality gates and Services/integration/browser; production image was skipped on push. Performance, soak, recovery and passive notification steps were skipped by workflow inputs, not passed. Item 4.07 is verified; sourceStatus Partial is retained.

Owner item 4.09 (Profile synchronization) is verified on `dev` through [PR #89](https://github.com/varunjakkampudi-tech/careerscope/pull/89). The explicit review shows current saved and selected parsed values, requires a field choice, and only writes on Save Profile against the same revision used for the comparison. Chromium, Firefox, and WebKit exercised cancel without save, no selection, successful selected-field/provenance save tied to the first version, unchanged comma and line-ending values, and a competing revision that returned HTTP 409 without changing either persisted field before the retry. The independent source review approved `0d85c57284ff79401ce86096446cedd88b925f61`; [exact PR CI](https://github.com/varunjakkampudi-tech/careerscope/actions/runs/48501572436) passed Quality, Services/integration/browser and Production image build, with images built but not published. Merge `d4ba4e4021fad3c5ef1e5006aeab1974e648e68e` retains the reviewed source tree; [exact dev push CI](https://github.com/varunjakkampudi-tech/careerscope/actions/runs/48508082660) passed Quality and Services/integration/browser. The image build is PR-only and was skipped on the dev push. The canonical owner inventory is 44/328 verified, including 44/85 through Stage 6. This is one-time candidate-controlled synchronization, not background sync, original-document preview, native-language certification, or a production release.

Owner item 4.10 (Resume deletion) is verified and merged through PR #90. API regressions verify foreign-owner and random unknown-ID deletions both return identical non-enumerating 204 responses while retaining the owner row; storage-removal failure preserves resume and parse-result rows, successful deletion clears both, and dismissing the browser confirmation retains the version. Exact PR head `47977417038eb172dd22a043a8cfca7dbfd6deb8` passed all three required jobs on run `43349595125` attempt 2 and received final exact-SHA ChatGPT approval. The first attempt exposed an unrelated Firefox notification lifecycle timeout; the same-SHA rerun passed browser, axe, keyboard and responsive checks. PR #90 merged as `f11c50714f1840f43263010257e617b0294ce733`; post-merge run `43352484181` passed Quality gates and Services/integration/browser, with production image build skipped on the push event. Earlier runs `43346619700` and `43347667774` exposed a fixture command-ID foreign-key failure and a mistaken 404 expectation; both were corrected and their evidence is retained in audit history. At the item 4.10 closeout, the canonical inventory recorded 42/328 verified: 15 in Stage 01, 9 in Stage 02, 14 in Stage 03 and 4 in Stage 04 (4.01, 4.05, 4.07 and 4.10). Source status `Partial` is preserved. Hosting, backups and deployment remain excluded.

Owner item 5.01 (Existing provider adapters) remains partial. The registry includes ATS, remote-feed, and credentialed aggregator adapters. Focused fixture suites passed 162/162 tests across registry, ATS adapters, remote feeds, and keyed aggregators on local Node 22.23.2; the repository requires Node 24. No live provider calls or permitted-use rights were verified. The production permission profile remains empty, so no source is enabled for production discovery. PR #86 head `8286568cc22d0dd996f8cdfdaf1a9890c75300e2` passed all three required CI jobs in run `43365717442`; independent exact-head review and source-specific owner-approved permitted-use evidence remain pending. Before item 5.05, the roadmap inventory recorded 43/328 verified items, 16 partial items, 1 gated item and 268 not started; item 5.05 is now tracked as partial on its implementation PR. No provider activation or deployment is claimed.

Owner item 5.02 (JSearch, where permitted) remains partial. The existing RapidAPI adapter maps provider fixture shapes, translates query filters, handles subscription errors, reports schema drift, and requires `RAPIDAPI_KEY`; synthetic JSearch, registry, and source-policy suites passed 81/81 locally on Node 22.23.2 (below the repository's Node 24 requirement). PR #97 head `179b396d6301dc79142ac7c86f6c4c3b8aaf0207` passed all three required jobs in run `43859362745`, received final independent approval, and merged as `e6ce13897be73436c56cff45331c5b48eb5d2d55`; post-merge run `43861025732` passed its required push jobs. JSearch's live response schema remains unverified; it is not a D14 launch candidate, and no live call or permitted-use rights were verified. No provider is enabled.

Owner item 5.03 (Greenhouse) remains partial. Focused adapter, registry, and source-policy fixtures passed 66/66 locally on Node 22.23.2 (the repository requires Node 24). PR #98 exact head `132cc91b9d77e829b795b337be30357f3f17218d` passed all three required jobs in run `43861515890`, received final independent approval, and merged to `dev` as `bbb9f77725683af50134374ce86039142660d2a7`. Greenhouse is a launch candidate, but the production permission profile is empty and source-specific permitted-use evidence and owner approval are absent. Tests use synthetic data; no live request or rights verification is claimed. No production source is enabled.

Owner item 5.04 (Lever) is partial. The existing ATS adapter pages board postings with the `skip` parameter, maps posting metadata and all description sections, and safely handles missing or invalid creation dates. Existing synthetic tests cover paging, mapping, registry and permission policy; a provider-to-normalizer regression checks experience, salary, and canonical location. PR #99 reconciled the item documentation and merged as `76cf99d84f00314d709ba9cce342a6f4c5b547a2`; post-merge run `43867892686` passed Quality and Services/integration/browser. Lever remains a D14 launch candidate, but no source-specific production permission profile or current live schema/rights evidence is available. No live request or production discovery is claimed.

Owner item 5.05 (Ashby) is partial. The existing adapter fetches the documented public job-board endpoint with compensation enabled, maps descriptions, listings, employment and salary fields, and filters postings marked unlisted. Review against Ashby's official API documentation found that `isRemote` includes both Remote and Hybrid, while `workplaceType` distinguishes them. The adapter now uses that field to avoid classifying hybrid roles as fully remote and retains the boolean only as a legacy fallback. It also preserves explicitly reported zero salary bounds. Focused Node 24 Docker tests passed 69/69 across ATS adapters, registry and source permission policy. PR #100 exact head `50840ed664011c628faafcbd484cf6e695a70c66` passed exact-head CI run `43925291040` attempt 2 and independent review; it merged as `5adc5b6cb0e46f46590e74f98b975fda281cc881`; post-merge run `43928997965` passed Quality and Services/integration/browser. Current live response behavior and source-specific permitted-use rights remain unverified, no owner-approved production permission profile exists, and Ashby stays disabled.

Owner item 5.07 (Official company career feeds) is partial. `readJobPostingMarkup` parses employer-supplied JSON-LD snapshots offline with bounded document/script sizes, supports arrays and `@graph`, extracts core posting fields, and rejects malformed or unsafe URLs. Focused tests passed 4/4 under Node 24 Docker, and the providers package TypeScript build passed. The module makes no network requests and grants no collection/display permission. URL discovery, a crawler, verified employer career pages, source-specific terms/rights, and measured coverage/quality gates remain unimplemented. Item 5.06 Workday remains gated and not started because the checklist explicitly conditions it on authorization; no credentials or approved source access are present.

Owner item 5.08 (Job normalization) is partial after item-specific review. `normalizeJob` maps provider `RawJob` records to the canonical `Job` shape and has broad core normalization coverage. PR #101 implementation SHA `4b321d74dc298842e3ecafbf1908715c4e875cbd` passed all three required jobs in run `43935730806`; it merged as `061d1ad48b1e7688c089ece6407b7ff211229abf`, and post-merge run `43937804996` passed Quality and Services/integration/browser (image build skipped for the `dev` push). Separate acceptance of every adapter-to-normalizer mapping remains outstanding; salary/location/experience has its own verified item 5.10 record.
Owner item 5.09 (Cross-source deduplication) is partial. The fingerprint-based deduper collapses repeated source IDs, enriches duplicates, and avoids collapsing multiple distinct IDs reported by the same source. It now partitions cross-source fingerprint groups when explicit employment types or experience intervals conflict, retaining compatible subset merges and assigning stable source-scoped identities to other subsets. Input order is canonicalized before partitioning. The focused Node 24 Docker normalization suite passed 74/74. Exact-head CI run 43943303626 passed Quality gates, Services/integration/browser, and production image build on head 8897f6eae21a921c6e785159ac1494acf2f88a11. Independent review approved that exact SHA against base 061d1ad48b1e7688c089ece6407b7ff211229abf; PR #102 merged as 4c6397f784f5e39331bf8c0e901058030e5c336c. Post-merge run 43945483574 passed Quality gates and Services/integration/browser, including browser/accessibility/keyboard/responsive checks; production image build was skipped on the dev push. Remaining gaps: distinct roles with no contradictory details can still merge; identities can change when new source coverage reveals a conflict, and saved leads or market sightings are not automatically reconciled. No universal cross-source requisition ID or measured precision/recall is available; item 5.09 remains partial.
Owner item 5.10 (Salary/location/experience normalization) is verified and merged to `dev` as PR #94 merge commit `ed6fef64e4051bf83b02a5bb1816ea8682b43ea7`. The implementation PR head `3d2c0159cd96e7913b607b7f4469ca2aca1fa9a1` passed all three required Node 24 CI jobs in run `43847246428`; independent review approved the implementation at `0a943ccbd06074dc2e43522eed0b63df6c4fdc18` and the final documentation at `3d2c0159cd96e7913b607b7f4469ca2aca1fa9a1`. Post-merge run `43849480366` passed Quality gates and Services/integration/browser on the merge commit; the production image build was skipped for the `dev` push and no image was published. The normalization prioritizes experience claims from the description and uses title wording only when no bounded description claim exists; structured salary bounds remain authoritative, source wording can fill missing currency or period, and an unknown period stays non-annual and is labeled in presentation. Currency codes are normalized and canonical location keys recognize spaced hyphen, en dash, and em dash separators. Focused normalization, salary parser/display, ATS, remote-feed and candidate-context suites passed 198/198; shared and matching package builds passed. The local aggregate typecheck reported a shared-type equality failure because that checkout resolved `@careerscope/shared` into the Stage 04 worktree; hosted Quality gates passed on the exact PR head. No FX conversion or unsupported inference is introduced. The historical source label `Partial` is retained in the inventory while `currentStatus` is verified. See [GAP-MATRIX](GAP-MATRIX.md), [TEST-MATRIX](TEST-MATRIX.md), and the canonical [owner-roadmap inventory](requirements/OWNER-ROADMAP-TRACEABILITY.json). Stage 05 is active; deployment, hosting and backups remain excluded.

Owner item 5.11 (Provider provenance) is partial. Existing pipeline shapes retain a primary source and URL plus all contributing source links; collection validates links against successful source outcomes, and the search and saved-lead screens expose those links. Tests cover collection aggregation and owner-scoped posting history. Full item acceptance remains open for end-to-end coverage of every launch-eligible provider and stable behavior as provider coverage changes. Owner item 5.12 (Expired-job handling) is partial: market evidence flags reposted, long-open and repeatedly sighted postings, while missing posted dates remain unknown. Those are stale-listing signals, not proof of employer closure. In offline fixtures only, the adapter omits new search results at or after the provider-declared cutoff and does not infer expiry from missing, null, textual or invalid values. The [Himalayas data dictionary](https://himalayas.app/docs/data-dictionary) documents a Unix-seconds listing cutoff and says a job can close earlier; these fixtures do not observe employer-side closure. The adapter stays disabled by launch policy; no live check, launch-source coverage, or employer-side closure status is claimed. Evidence and remaining gaps are recorded in the canonical inventory and [GAP-MATRIX](GAP-MATRIX.md); exact-head item review remains pending.
Owner item 5.13 (Provider retries and circuit breakers) is partial. The shared HTTP client retries transient status/network failures with bounded exponential backoff and jitter, respects capped `Retry-After`, paces by host, and has a per-host circuit breaker. It opens after five consecutive exhausted transient request cycles by default, rejects calls for 30 seconds, then allows a single half-open recovery probe; only a non-transient successful result resets it. Generation ownership rejects completions from older circuit lifecycles, and failure revisions prevent older successes from clearing a newer closed-state failure streak while concurrent failures admitted in the same generation still count. Accepted transient statuses such as 503 continue to count against host health. Node 24 Docker `http.test.ts` passed 56/56. Superseded head `8223322595a7051f197e7afb0f2b48993cc01c91` passed all three required CI jobs in run 43951762521 (including services/integration/browser and browser/accessibility/keyboard/responsive; production image built but not pushed). Current head `be7b4f83ba3040cb467950a76e6bdd753107dfd4` has new CI run 43953804376 in progress; independent review of this latest correction is pending. Circuit policy and telemetry are host-scoped, not source-specific; no live source behavior or tuning is verified. No provider permission profile or production activation is claimed.

Owner item 5.14 (Search pagination) remains partial. Client-side 20-result pages over the currently collected set. Changing run, including browser Back, resets filter and page; filtering resets the displayed page. At page boundaries the status receives focus when the activating button becomes disabled. Refreshed exact hosted browser and accessibility results are not yet established. This does not fetch additional provider pages or change the underlying search API. Earlier reviews do not cover this refresh against dev at a3f827c7d2235c102817342288fae490d6e587a1.

Owner item 6.06 (Expired/broken application links) is **partial**. Himalayas postings with a provider-supplied expiry date in the past are excluded during normalization, with a fixed-clock regression. The normalizer also rejects relative/non-HTTP(S) links, falls back to the source URL, and the collection schema requires credential-free HTTPS URLs. These checks do not prove that an application destination is reachable or still accepts applications. No generic outbound link probe or candidate-facing availability status exists; an eventual checker needs a source-authorized target policy and SSRF-safe request design. Provider permissions are currently disabled, so no live link checks or external availability claims are made. See the canonical inventory, [GAP-MATRIX](GAP-MATRIX.md), and [TEST-MATRIX](TEST-MATRIX.md).

Matching item 7.01 has engineering evidence for reproducible scoring with a fixed clock. `scoreJob` versions its rules as `deterministic-v2`, combines seven weighted dimensions, and rounds deterministically. Pass an explicit `now` (milliseconds since the Unix epoch); the default clock makes results comparable only for a fixed evaluation time. This is evidence, not owner acceptance or an evaluation of representative relevance or fairness (7.16).

Matching item 7.02 engineering evidence: requirements and preferences are parsed with canonical aliases; the scorer uses skill weights, available recency signals, and skill-family partial credit. Candidate-entered and parsed résumé data feed context. Exact hosted CareerScope run 47635772391 passed all three required jobs at PR #151 head `247003975f980f660b26908ffa7611eaf3120f33`. The fixture verifies React and TypeScript as matched and PostgreSQL as missing, first at the results API and then on the rendered details card. No labeled posting corpus, measured extraction precision or recall, or owner acceptance is recorded. This work does not add per-skill correction or exclusion for parsed résumé evidence.

Matching item 7.03 evidence: deterministic parsing extracts experience bands; explicitly entered years (including zero) take precedence, while missing values can use parsed résumé evidence. When candidate experience is unknown or the posting does not state a range, the dimension stays neutral and provides a reason. Shortfalls cost more than equivalent excess in the current rule. No owner acceptance or measured extraction accuracy is claimed. See [TEST-MATRIX](TEST-MATRIX.md) for exact verification.

Stages 07–09 evidence promotion (2026-12-17): implemented-and-tested items were recorded as partial in the canonical inventory (31 items across matching, search/discovery and saved-jobs/application lifecycle); 11 items remain not-started with named gaps (7.04, 7.06, 7.13–7.16, 8.04, 8.07, 8.12, 9.10, 9.12). No item was verified: owner acceptance, representative-quality measurement, or a database/browser rerun remains open on each promoted item. See [GAP-MATRIX](GAP-MATRIX.md) and the canonical inventory for per-item evidence and gaps.

## Batch 4 (2026-12-19, Stage 7–9)

Batch 3 items audited on exact-head CI #1157 green; none promoted
honestly (live/provider B-06/native/moderator/UI gaps remain), stale CI
wording removed. Batch 4 shipped education/industry matching dimensions
(deterministic-v3, nine signals), structured search filters/sorts/
keyboard, follow-up deep links and notes, application analytics UI +
aggregate, and duplicate-application warnings. Verified 80/328 (24.4%),
partial 180, gated 12, not-started 56; Stages 1–4 50/57; deployment
estimate ~48%. No CI claim for the Batch 4 head.

## Batch 4 promotions + Batch 5 (2026-12-19, CI #1161 green)

Verified **80/328 (24.4%) → 85/328 (25.9%)**; partial 179, gated 12,
not-started 52. Stages 1–4 unchanged 50/57 (87.7%). Deployment-readiness
estimate **~48% → ~50%**.

- Batch 4 promoted on exact-head CI #1161 green: **8.02** advanced
  filtering, **8.03** match/trust sorting, **8.12** keyboard-first search,
  **9.12** duplicate application warnings, **9.13** application analytics.
  Not promoted: 7.04/7.06 (extraction/classification accuracy unmeasured),
  9.10 (live email delivery unproven).
- Batch 5 Stage 10 deterministic resume builder: 3 templates, structured
  document, escaped HTML/text render, ATS analysis, job keyword
  matched/missing, job variant reordering existing facts only with diff,
  deterministic cover letter from candidate facts only, PDF export,
  split-screen editor/preview en/te/hi chrome. Stateless, no AI, nothing
  invented. Items 10.01–10.05, 10.08–10.12 partial pending exact-head CI.
- Batch 5 Stage 16 RBAC/audit/moderation/DSAR: candidate/moderator/admin/
  super_admin permission matrix (unknown roles fail closed, TOTP required
  for privileged), append-only audit log with redaction, moderation
  report/queue/decision/appeal, privacy requests (access/erasure/
  rectification, 30-day due, own + admin queues), migration 0010.
  6.11, 16.02, 16.03, 16.07, 16.09, 16.10, 16.16 partial pending
  exact-head CI/integration DB proof and admin UI.

## Batch 5 promotions + Batch 6 (2026-12-19, CI #1163 green)

Verified **85/328 (25.9%) → 92/328 (28.0%)**; partial 194, gated 12,
not-started 30. Stages 1–4 unchanged 50/57 (87.7%). Deployment-readiness
estimate **~50% → ~52%** (recruiter/referral surfaces remain flagged off,
so candidate-visible capability is unchanged until legal launch).

- Batch 5 promoted on exact-head CI #1163 green: **10.01** templates,
  **10.03** job variants, **10.04** ATS analysis, **10.05** keyword
  comparison, **10.08** split-screen editor, **10.10** candidate approval,
  **10.12** cover letters. Not promoted honestly: 10.02 (no persistence),
  10.09 (no side-by-side), 10.11 (non-Latin PDF), 6.11/16.02/16.03/16.07/
  16.09/16.10/16.16 (admin/moderator UI, decision effects and real-Postgres
  route integration still missing).
- Batch 6 Stage 13 recruiter portal, **feature-flagged off**
  (`RECRUITER_PORTAL_ENABLED=false` default; startup refuses enabling
  before registration/legal B-03): employer + verification state machine,
  team roles/permissions, posting draft→approval→published lifecycle with
  verified-employer + four-eyes publish rule, candidate-owned consent,
  consenting-candidate query (no photo/contact), invitations/pipeline,
  messaging/scheduling consent guards, analytics aggregation. Migration 0011. 13.01, 13.02, 13.03, 13.05–13.09, 13.11, 13.12, 13.14–13.16
  partial; 13.04 dashboard and 13.10 recruiter matching remain open.
- Batch 6 Stage 14 verified referrals, **feature-flagged off**
  (`REFERRALS_ENABLED=false` default, same startup gate): referrer
  verification + company-domain association, availability caps, request
  lifecycle, both-sides-consent introductions, paid-referral rejection,
  daily rate cap, outcome states, revocation erasing shared details.
  14.01–14.10 partial pending exact-head CI, UI and legal launch.

## Batch 6 audit + Batch 7 (2026-12-19, CI #1166 green)

Verified unchanged **92/328 (28.0%)**; partial 194 → 198, not-started
30 → 26, gated 12. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~52% → ~54%**.

- Batch 6 promotion audit on exact-head CI #1166 green: **none promoted**.
  Stage 13/14 recruiter/referral items still lack UI and legal/consent
  launch approval (flags default off, B-03); stale exact-head CI wording
  removed only.
- Batch 7 Stage 17: Ctrl/Cmd+K command palette over real routes with
  filter/rank, arrow/Enter/Escape, focus restore and shortcut help
  (17.07/17.08); matching dimension bars as `role=meter` twins of the
  printed percentages (17.06); motion gated on prefers-reduced-motion
  and the in-app setting (17.11). All copy en/te/hi via the catalogue.
- Batch 7 Stage 18 public site: /features, /how-it-works, /about,
  /contact, /grievance, /resources with truthful closed-registration
  note, canonical + OpenGraph metadata, sitemap listing only public
  routes, robots allowing only those routes (18.01–18.06, 18.10, 18.11,
  18.14). Legal pages stay gated B-03; no public job pages (B-06).
- Batch 7 Stage 19 hardening: public-route contract tests pin the
  canonical/sitemap surface and forbid workspace/legal routes leaking
  public (19.06 evidence widened).
- Remaining honest gaps: exact-head CI/browser/axe for Batch 7, native
  te/hi review, legal launch, live-domain SEO verification after hosting.

## Batch 23 promotion + Batch 24 (2026-12-20, CI #1204 green)

Verified **135/328 (41.2%) → 137/328 (41.8%)**; partial 165 → 163, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~71% → ~72%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1204 green (f8d2fc0, Batch 23 tree): **15.13**
  workspace-only trends (own sightings only, never market data; B-06 still
  gates live provider data) and **6.05** duplicate grouping (resemblance
  only, nothing hidden or merged; live grouping quality unmeasured).
- Batch 24: profile/preference edits trigger durable match recomputation
  (7.12 — matching-change detection in the save transaction, current-profile
  snapshot, stale-revision refusal) and leads gain notes/title/company/tag
  search plus bulk archive of listed saved leads (9.02 — owner-scoped,
  archived/skipped reported, UI en/te/hi). Both stay partial pending
  exact-head CI; legal/deployment paused by owner, registration closed.

## Batch 24 promotion + Batch 25 (2026-12-20, CI #1205 green)

Verified **137/328 (41.8%) → 139/328 (42.4%)**; partial 163 → 161, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~72% → ~73%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1205 green (a39c306, Batch 24 tree; local
  7f652ce same tree): **7.12** profile-change recompute (asynchronous via
  the durable queue, not inline in the save response) and **9.02** notes
  search + bulk archive (listed page, max 50; substring search, not
  ranked/full-text).
- Batch 25: contextual interview drawers (17.10 — accessible modal drawer
  hosting the existing organizer for the selected lead, focus trap,
  Escape/backdrop close, focus restore, en/te/hi) and per-source SSE
  progress detail (8.06 — started/finished state and accepted counts per
  source on the owner-scoped stream and run detail, unknown stays unknown,
  UI en/te/hi). Both stay partial pending exact-head CI; legal/deployment
  paused by owner, registration closed.

## Batch 25 promotion + Batch 26 (2026-12-20, CI #1206 green)

Verified **139/328 (42.4%) → 141/328 (43.0%)**; partial 161 → 159, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~73% → ~74%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1206 green (3a9d5d8, Batch 25 tree; local
  99bf839 same tree): **17.10** contextual interview drawers (the drawer
  hosts the existing organizer for the selected lead; organizer behaviour
  unchanged, no separate drawer-native surface) and **8.06** per-source SSE
  progress (permitted sources that actually ran only; no provider
  activated, unknown stays `null`, never inferred).
- Batch 26: automated changelog (21.02 —
  `scripts/release/generate-changelog.mjs`, Conventional Commit subjects
  from stdin/git range into Keep-a-Changelog sections, de-duplicated,
  breaking flagged, fail-closed) and automated release notes (21.09 —
  `scripts/release/generate-release-notes.mjs`, changelog section plus
  traceability counts, NOT READY while gated items remain). Both stay
  partial pending exact-head CI; legal/deployment paused by owner,
  registration closed.

## Batch 26 promotion + Batch 27 (2026-12-20, CI #1207 green)

Verified **141/328 (43.0%) → 143/328 (43.6%)**; partial 159 → 157, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~74% → ~75%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1207 green (e30b7fd, Batch 26 tree; local
  f35bb77 same tree): **21.02** automated changelog (generated output is a
  draft reviewed against the diff; nothing is auto-committed, tagged or
  published) and **21.09** automated release notes (generating notes
  creates no tag, GitHub Release or deployment; NOT READY while gated
  items remain, registration closed).
- Batch 27: consumer contract/breaking-diff gate (19.06 —
  `scripts/ci/check-openapi-breaking.mjs`, pure base/head OpenAPI JSON
  comparison with deterministic sorted findings, additive changes pass,
  missing/invalid input fails closed; explicitly supplied files only, not
  yet wired into the CI workflow against a stored baseline) and release
  evidence retention manifest (21.13 —
  `scripts/release/collect-evidence.mjs`, deterministic JSON from explicit
  version/commit/date/optional CI run/artifact files with SHA-256+size and
  traceability counts, NOT READY while gated/unverified items remain; no
  retained evidence exists yet). Both stay partial pending exact-head CI;
  legal/deployment paused by owner, registration closed.

## Batch 27 promotion + Batch 28 (2026-12-20, CI #1208 green)

Verified **143/328 (43.6%) → 145/328 (44.2%)**; partial 157 → 155, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~75% → ~76%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1208 green (6c38ce7, Batch 27 tree; local
  0ada919 same tree, Quality 1048/1048 + Services): **19.06** consumer
  contract/breaking-diff gate (honest limit: compares explicitly supplied
  OpenAPI files only, not yet wired into the CI workflow against a stored
  baseline, no live consumer traffic exercised) and **21.13** release
  evidence retention manifest (honest limit: no retained release evidence
  exists yet, no release candidate cut, CI uploads no artifacts; collecting
  evidence creates no tag/Release/deployment). Owner acceptance outstanding
  for both.
- Batch 28: public resource guides (18.06 — four real static guides under
  `/resources`: how matching works/no auto-apply, tailoring a resume
  honestly, interview preparation, spotting suspicious job listings;
  canonical indexable routes in the sitemap, no fake author/date/statistic;
  titles/summaries/chrome en/te/hi, article bodies English only and stated
  as such in the reader's language; no CMS/publishing flow) and direct
  role-variant PDF export (10.11 —
  `POST /api/resume-builder/variant/export.pdf` renders the facts-only job
  variant with the deterministic PDF exporter without applying it to the
  editor first; UI download en/te/hi, OpenAPI/API-SURFACE updated;
  non-Latin PDF fonts remain unsolved). Both stay partial pending
  exact-head CI; legal/deployment paused by owner, registration closed.

## Batch 28 promotion audit + Batch 29 (2026-12-20, CI #1209 green)

Verified **145/328 (44.2%) → 146/328 (44.5%)**; partial 155 → 154, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~76% → ~77%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1209 green (15ed88f, Batch 28 tree; local
  b813b94 same tree, Quality + Services): **18.06** public resource guides
  (bodies English only, stated in the reader's language; no CMS; no fake
  author/date/statistic; owner acceptance outstanding).
- **10.11 NOT promoted**: non-Latin-1 characters degrade to `?` in the
  deterministic PDF, corrupting Telugu/Hindi text; stays partial until
  embedded Unicode fonts are proven.
- Batch 29: offer decision tracking (9.11 — candidate-reported status,
  deadline + computed deadline state, private negotiation note, optional
  own-lead link, migration 0019, en/te/hi UI, DSAR export updated; nothing
  sent to an employer) and SSE/concurrency suite (19.11 — framing,
  reconnect, expired/invalid cursors, per-user cap 429, session expiry;
  no production-load/backpressure claim). Both stay partial pending
  exact-head CI; legal/deployment paused by owner, registration closed.

## Batch 29 promotion audit + Batch 30 (2026-12-20, CI #1212 green)

Verified **146/328 (44.5%) → 148/328 (45.1%)**; partial 154 → 152, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~77% → ~78%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1212 green (ed2b1a6, Batch 29 tree, Quality +
  Services): **9.11** offer decision tracking (candidate-reported only,
  nothing sent to an employer) and **19.11** SSE/concurrency suite
  (fake-pool; no production-load claim). Owner acceptance outstanding.
- Batch 30: Unicode PDF export (10.11 — embedded subset Noto
  Latin/Telugu/Devanagari fonts, composite Type0/CIDFontType2 + ToUnicode;
  Telugu/Hindi render and extract exactly; no Indic shaping claim;
  out-of-coverage characters keep their code point in ToUnicode) and
  source health monitoring (5.15 — five consecutive real failures suspend
  a source for six hours with probe recovery, honest `source_suspended`
  outcomes, structured warning logs, en/te/hi UI; no provider activated).
  Both stay partial pending exact-head CI; legal/deployment paused by
  owner, registration closed.

## Batch 30 promotion audit + Batch 31 (2026-12-20, CI #1214 green)

Verified **148/328 (45.1%) → 150/328 (45.7%)**; partial 152 → 150, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~78% → ~79%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1214 green (0fb9aec, Batch 30 tree, Quality +
  Services): **10.11** role-variant PDF export (embedded Unicode fonts; no
  Indic-shaping claim) and **5.15** source health monitoring (suspension
  with cooldown/probe recovery; no provider activated). Owner acceptance
  outstanding.
- Batch 31: versioned matching weights (7.11 — independent weights version
  - frozen history registry, unknown versions never guessed, no silent
    rescore) and instant self-service data export (18.15 — full JSON bundle
    from Settings with no completed access request required, rate-limited,
    secrets/photo/resume contents never included; erasure stays assisted).
    Both stay partial pending exact-head CI; legal/deployment paused by
    owner, registration closed.

## Batch 31 promotion + Batch 32 (2026-12-20, CI #1215 green)

Verified **150/328 (45.7%) → 152/328 (46.3%)**; partial 150 → 148, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~79% → ~80%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1215 green (d293659, Batch 31 tree, Quality +
  Services): **7.11** versioned matching weights (frozen history registry,
  unknown versions never guessed, no silent rescore) and **18.15** instant
  self-service data export (rate-limited, secrets/photo/resume contents
  never included; erasure stays assisted). Owner acceptance outstanding.
- Batch 32: structured public contact/feedback composer (18.05 — topic
  select + message en/te/hi on /contact opens the visitor's own mail client
  with a reviewable draft; CareerScope collects/stores nothing, no
  ticketing/server form) and test artifact/report collection (19.19 —
  `npm run test:artifacts` deterministic SHA-256 manifest of reports/logs,
  screenshots only with explicit privacy review, secret-looking files
  always excluded, fail-closed; not yet a hosted upload-artifact step).
  Both stay partial pending exact-head CI; legal/deployment paused by
  owner, registration closed.

## Batch 32 promotion + Batch 33 (2026-12-21, CI #1216 green)

Verified **152/328 (46.3%) → 154/328 (47.0%)**; partial 148 → 146, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~80% → ~81%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1216 green (50ef818, Batch 32 tree, Quality +
  Services): **18.05** structured contact/feedback composer (visitor's own
  mail client, nothing collected/stored, no ticketing) and **19.19** test
  artifact/report collection (SHA-256 manifest, privacy-gated screenshots,
  secrets excluded; hosted upload step not yet wired). Owner acceptance
  outstanding.
- Batch 33: full-pipeline CSV export (9.08 — `scope=all` includes saved and
  archived owner leads, default applications scope unchanged, Tags column,
  localized en/te/hi links) and required/preferred extraction evaluation
  (7.08 — 20-posting hand-labelled synthetic corpus with precision/recall
  floors; About/Benefits mentions are no longer demands and an inline
  softener demotes only its own sentence). Cross-project check: canonical
  metadata present on every public page, neutral brand image filenames, no
  demo/AI-disclosure production wording found. Both stay partial pending
  exact-head CI; legal/deployment paused by owner, registration closed.

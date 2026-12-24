# Gap matrix

## Stage 06

- **First-seen/last-seen timestamps (6.01), partial:** merged PostgreSQL regressions prove that first-seen is retained, later observations advance last-seen without changing first-seen, and an out-of-order observation cannot move last-seen backward. The authenticated market API returns the stored values for the synthetic first and repeat runs. These are collection observation times, not provider posting dates. Owner acceptance, representative behavior on authorized providers, and any historical reconstruction are unverified.

- **Repost tracking (6.02), partial:** isolated PostgreSQL and rebuild regressions show that one owner-scoped posting contributes at most one sighting per saved search run. Only a strictly newer non-null provider-claimed posting date adds a repost; stale, equal, and missing dates do not advance or erase the retained maximum. This is a bounded signal about provider claims, not proof that an employer reposted a role. Representative authorized-provider validation and owner acceptance remain open.

- **Expired/broken application links (6.06):** provider-declared Himalayas expiry dates are honored by excluding expired postings. Existing URL normalization and collection validation reject unsafe or malformed destinations, but do not prove application-link availability. No generic link probe or candidate-facing availability status is implemented; source-authorized targets, SSRF-safe probing, and acceptance criteria remain open. Provider permissions remain disabled.

## Stage 05: multi-provider job discovery

| Item | Feature                                  | Status  | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Remaining gap                                                                                                                                                                                                                                                                                                    |
| ---- | ---------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5.02 | JSearch, where permitted                 | Partial | `packages/providers/src/keyed/jsearch.ts` is registered with a required `RAPIDAPI_KEY`; fixture coverage in `aggregators.test.ts`, `registry.test.ts`, and `job-source-policy.test.ts` passed 81/81 locally on Node 22.23.2. PR #97 passed all required CI and review gates and merged to `dev` as `e6ce13897be73436c56cff45331c5b48eb5d2d55`; post-merge run `43861025732` passed the required push jobs.                                                                                                                                                                    | JSearch response schema remains unverified against a live response. It is not a D14 launch candidate; no source-specific permitted-use evidence or owner approval exists. No live call or production permission is claimed.                                                                                      |
| 5.03 | Greenhouse                               | Partial | Existing ATS adapter maps board listings, fetches descriptions after filtering, and decodes escaped HTML; focused adapter, registry, and source-policy fixtures passed 66/66 locally on Node 22.23.2. PR #98 exact head `132cc91b9d77e829b795b337be30357f3f17218d` passed all three required jobs in run `43861515890`, received final independent approval, and merged to `dev` as `bbb9f77725683af50134374ce86039142660d2a7`.                                                                                                                                               | Greenhouse remains disabled: source-specific permitted-use evidence, owner approval, and an approved production permission profile are absent. No live provider request or rights verification is claimed.                                                                                                       |
| 5.04 | Lever                                    | Partial | Existing adapter pages postings with Lever's `skip` parameter, maps posting fields and all description sections, and has synthetic coverage for paging, mapping, and provider-to-normalizer experience/salary/location behavior.                                                                                                                                                                                                                                                                                                                                              | Lever is a launch candidate but has no approved source-specific production permission profile. Current live schema and permitted-use rights remain unverified. No production discovery is enabled.                                                                                                               |
| 5.05 | Ashby                                    | Partial | Existing adapter calls Ashby's [documented public job-posting endpoint](https://developers.ashbyhq.com/docs/public-job-posting-api), maps listing and compensation fields, filters unlisted postings, and has synthetic fixtures. Corrections distinguish `Remote` from `Hybrid` using `workplaceType` and preserve zero-valued salary bounds; regressions cover both.                                                                                                                                                                                                        | Synthetic fixtures and published API documentation do not prove current live response behavior or source-specific permitted-use rights. Ashby remains disabled by the empty production permission profile; owner approval and an approved production profile are absent.                                         |
| 5.07 | Official company career feeds            | Partial | `packages/providers/src/career-markup.ts` provides a bounded offline reader for employer-supplied `JobPosting` JSON-LD; focused tests cover graph/array forms, required fields, relative URLs, malformed payloads, and size limits.                                                                                                                                                                                                                                                                                                                                           | No URL discovery or crawler, verified employer career-page set, source-specific permission profile, live response verification, or measured coverage/quality gate. The reader does not fetch pages or authorize collection/display.                                                                              |
| 5.08 | Job normalization                        | Partial | `packages/providers/src/normalize.ts` maps `RawJob` into canonical `Job`; normalization tests cover core fields, safe fallbacks, dates, URLs, employment type, description confidence, and deterministic identity. PR #101 implementation SHA `4b321d74dc298842e3ecafbf1908715c4e875cbd` passed all three required jobs in run `43935730806`; post-merge run `43937804996` passed Quality and Services/integration/browser on merge SHA `061d1ad48b1e7688c089ece6407b7ff211229abf` (image build skipped on push).                                                             | Source-by-source adapter mapping acceptance has not been completed. Salary/location/experience behavior is tracked separately in 5.10.                                                                                                                                                                           |
| 5.09 | Cross-source deduplication               | Partial | `dedupeJobs` collapses repeated source IDs, enriches duplicate records, and partitions conflicting groups while retaining compatible subsets deterministically. Node 24 Docker normalization suite passed 74/74. Exact-head CI run 43943303626 and independent review passed for `8897f6eae21a921c6e785159ac1494acf2f88a11` against base `061d1ad48b1e7688c089ece6407b7ff211229abf`; PR #102 merged as `4c6397f784f5e39331bf8c0e901058030e5c336c`. Post-merge run 43945483574 passed Quality gates and Services/integration/browser; image build was skipped on the dev push. | Distinct requisitions with no contradictory normalized details can still merge. Fingerprints may change as source coverage reveals conflicts, and saved leads/market sightings are not automatically reconciled. A universal cross-source identifier and measured quality gate are absent; item remains partial. |
| 5.10 | Salary/location/experience normalization | Done    | Focused normalization, salary parser/display, ATS, remote-feed and matching suites passed 198/198; PR #94 head `3d2c0159cd96e7913b607b7f4469ca2aca1fa9a1` passed all three required Node 24 jobs in run `43847246428` and received independent exact-SHA approval; merged to `dev` as `ed6fef64e4051bf83b02a5bb1816ea8682b43ea7`; post-merge run `43849480366` passed Quality and Services/integration/browser (production image skipped on push)                                                                                                                             | None in-scope. Unknown pay periods remain non-annual and display as unstated; no FX conversion or unsupported inference is performed.                                                                                                                                                                            |
| 5.11 | Provider provenance                      | Partial | `apps/workers/search/src/collect.ts` preserves all contributing source links; validated collection, database, API, search-card and saved-lead shapes retain source and URL; collection and market tests cover aggregation and owner isolation                                                                                                                                                                                                                                                                                                                                 | Existing implementation and local historical tests have not been reviewed as an item-specific, exact-head acceptance. Need end-to-end evidence for every launch-eligible source and stable behavior as provider availability changes.                                                                            |
| 5.12 | Expired-job handling                     | Partial | Offline Himalayas fixtures exercise the provider-declared expiry boundary and missing/invalid values; market integration tests cover stale-listing signals and unknown posted dates.                                                                                                                                                                                                                                                                                                                                                                                          | The Himalayas adapter remains disabled. Employer-side closure and authorized launch-source coverage are not established; exact-head review remains pending.                                                                                                                                                      |
| 5.13 | Provider retries and circuit breakers    | Partial | `packages/providers/src/http.ts` retries transient status/network failures with bounded exponential jitter, honors capped `Retry-After`, paces requests per host, and opens a per-host circuit after five exhausted transient request cycles by default. After a 30-second cooldown it permits one recovery probe. Generation and failure-revision guards reject stale completions across open, recovery, and closed failure streaks while retaining concurrent failure counting. Node 24 Docker `http.test.ts` passed 56/56.                                                 | Circuit state is host-based rather than provider-source policy/health telemetry. No live source behavior or tuning is verified, and all provider sources remain disabled pending permission profiles. Exact-head hosted CI and independent review of the latest corrections remain pending; item is partial.     |
| 5.14 | Search pagination                        | Partial | Client-side 20-result pages over the currently collected set. Changing run, including browser Back, resets filter and page; filtering resets the displayed page. At page boundaries the status receives focus when the activating button becomes disabled. Refreshed exact hosted browser and accessibility results are not yet established.                                                                                                                                                                                                                                  | No provider-page fetching; owner acceptance and exact-head verification remain pending.                                                                                                                                                                                                                          |

The Stage 02 rows below retain legacy repository-local numbering and are not canonical owner-roadmap IDs. Use `docs/requirements/OWNER-ROADMAP-TRACEABILITY.json` for canonical IDs; for example, owner item 2.05 is new-account registration (local row 2.09), owner item 2.06 is Terms/privacy acceptance (local row 2.11), owner item 2.07 is session rotation (local row 2.14), owner item 2.08 is device/session management (local row 2.15), owner item 2.09 is secure email change (local row 2.16), and owner item 2.10 is account recovery (local row 2.17).

Each row names the repository behavior, evidence, and remaining gap. Status values: Done (built and tested here), Existing (built earlier and tested), Partial (implemented, with an acceptance gap still open), Gated (disabled by configuration pending required owner or counsel evidence).

## Stage 02: authentication, registration and account security

| Item | Feature                                      | Status   | Evidence                                                                                                                                                                                      | Remaining gap                                                                                                                                                                                                           |
| ---- | -------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.01 | Email-only OTP login                         | Existing | `apps/api/src/email-otp.integration.test.ts`                                                                                                                                                  | None                                                                                                                                                                                                                    |
| 2.02 | Resend integration                           | Done     | `packages/core/src/email-otp-delivery.ts`. Resend dashboard shows `careerscope.tech` Verified; a live notice to the owner address shows Delivered                                             | Notice is in the inbox, not spam (checked 1 Nov 2026); sign-in code placement not checked separately                                                                                                                    |
| 2.03 | Six-digit OTP                                | Existing | `packages/core/src/email-otp.test.mjs`                                                                                                                                                        | None                                                                                                                                                                                                                    |
| 2.04 | Five-minute expiry                           | Existing | `packages/core/src/email-otp-challenges.clock.test.ts`                                                                                                                                        | None                                                                                                                                                                                                                    |
| 2.05 | Single-use OTP                               | Existing | `packages/core/src/otp-challenges.integration.test.ts`                                                                                                                                        | None                                                                                                                                                                                                                    |
| 2.06 | Five incorrect-attempt limit                 | Existing | `apps/api/src/otp-limits.test.ts`                                                                                                                                                             | None                                                                                                                                                                                                                    |
| 2.07 | OTP request rate limiting                    | Existing | `apps/api/src/otp-limits.test.ts`, `apps/api/src/rate-limit.test.ts`                                                                                                                          | None                                                                                                                                                                                                                    |
| 2.08 | Enumeration prevention                       | Existing | `apps/api/src/email-otp.integration.test.ts` asserts that sign-in does not create accounts and that the response does not depend on the address                                               | None                                                                                                                                                                                                                    |
| 2.09 | New-user registration (owner 2.05)           | Gated    | `REGISTRATION_ENABLED` defaults to `false`; startup requires OTP and versioned legal documents                                                                                                | Counsel approval of legal text and public HTTPS URLs is outstanding (B-03); registration remains disabled. Owner checklist item 2.05 stays gated until this evidence exists. Deployment is excluded from roadmap scope. |
| 2.10 | Account created only after OTP               | Existing | `auth.createOtpAccountInTransaction`; `apps/api/src/email-otp.integration.test.ts` covers concurrent verification of one challenge                                                            | None                                                                                                                                                                                                                    |
| 2.11 | Terms and privacy re-acceptance (owner 2.06) | Partial  | `packages/core/src/legal-acceptance.ts`; `apps/api/src/legal-acceptance.integration.test.ts`; localized acceptance dialog and copy assertions                                                 | Native-language review of Telugu and Hindi acceptance wording remains outstanding; owner item 2.06 stays partial.                                                                                                       |
| 2.12 | Optional marketing consent                   | Existing | Append-only `account_acceptances` ledger with versions; withdrawal tested                                                                                                                     | None                                                                                                                                                                                                                    |
| 2.13 | HttpOnly secure sessions                     | Existing | `apps/api/src/app.ts` cookie options                                                                                                                                                          | None                                                                                                                                                                                                                    |
| 2.14 | Refresh and rotation                         | Existing | `apps/api/src/session-lookup.test.ts`, `packages/core/src/auth.ts`                                                                                                                            | None                                                                                                                                                                                                                    |
| 2.15 | Revocation and device management             | Existing | `GET /api/account/sessions`, `docs/AUTHENTICATION.md`                                                                                                                                         | None                                                                                                                                                                                                                    |
| 2.16 | Email change, both addresses                 | Existing | `scripts/tests/check-ui.ts` email-change journey                                                                                                                                              | None                                                                                                                                                                                                                    |
| 2.17 | Lost-email recovery                          | Done     | `packages/core/src/recovery-email.ts`; `apps/api/src/recovery.integration.test.ts`; recovery section in account security; recovery path on the sign-in page                                   | Telugu and Hindi wording needs native review                                                                                                                                                                            |
| 2.18 | Suspicious-activity protection               | Done     | New-device sign-in alert (`apps/api/src/new-device-alert.integration.test.ts`, `packages/core/src/email-otp-delivery.test.ts`); notices on recovery use, recovery address changes and removal | No threshold-based step-up: every sign-in already requires an email code, so the extra step is inherent                                                                                                                 |
| 2.19 | Logout and expiry handling                   | Existing | `POST /api/session/logout`, `apps/api/src/session-logout.integration.test.ts`                                                                                                                 | None                                                                                                                                                                                                                    |
| 2.20 | Live Resend domain and inbox                 | Done     | See 2.02                                                                                                                                                                                      | Sign-in code placement not checked separately                                                                                                                                                                           |

## Decisions recorded for stage 02

- **Recovery address (2.17):** confirmed by a six-digit code sent to the address. Refused when the
  address is any account's sign-in address, so it cannot point at another account. Recovery sign-in
  is refused for 72 hours after confirmation, so a stolen session cannot add a recovery address and
  use it at once. Each recovery event sends a notice to the sign-in address.
- **Recovery replies (2.17):** the anonymous recovery routes return the same response whether or not
  an account or recovery address exists, and every rejected code returns the same 401.
- **Terms re-acceptance (2.11):** only a recorded earlier version forces acceptance. An account with
  no record is not forced, because it predates the record. Reads stay open, and privacy-rights or
  exposure-reducing changes (privacy-request filing/withdrawal, consent withdrawal, session
  revocation, recovery-address removal, authenticator enrolment) are never conditioned on
  acceptance. Every other change, including granting a consent, returns 403 until the account
  accepts.
- **Step-up (2.18):** the sign-in itself is an email code, so a further step-up for new devices would
  add no check. Threshold-based step-up is not built.
- **Second email provider (B-02):** owner decision, recorded in the stage 02 close-out: no second
  delivery provider is added in stage 02. The roadmap stage 02 says no second fallback. The provider-
  neutral fallback interface stays in place, and a real fallback remains a launch gate for later.
- **Registration (B-03, owner item 2.05; legacy row 2.09):** the registration implementation is
  present, but `REGISTRATION_ENABLED` remains `false`. Enabling registration still
  needs the owner's self-approval of the effective legal text, placeholders filled,
  and public HTTPS URLs (licensed counsel optional, not a gate; see
  [AUTHENTICATION](AUTHENTICATION.md)). Owner checklist item 2.05 remains gated until that evidence
  is documented. Deployment is outside the current roadmap scope.

- **Unauthorized access (owner item 2.11):** the checklist gives no item-level
  criteria, so the acceptance scope is now written down in
  [AUTHENTICATION](AUTHENTICATION.md) from existing behavior (OTP-only
  sign-in, throttling, enumeration prevention, 401/403 matrix, CSRF/origin,
  session revocation, new-device alerts, fail-closed limiter).
  `apps/api/src/unauthorized-access.test.ts` proves anonymous, malformed-cookie
  and cross-origin refusal on representative protected routes without a
  database, plus the four-part registration gate. The item stays partial
  until the owner confirms this derived scope.
- **Authentication UI (owner item 2.12) and localized copy (owner items 2.06,
  2.10):** auth, recovery and legal-acceptance errors were shown in English
  regardless of interface language; they now resolve through
  `localizedAuthErrorMessage`/`localizedApiErrorMessage`. AI copy review also
  fixed Telugu/Hindi terms-acceptance word order and re-acceptance copy that
  implied accepting (rather than acknowledging) the privacy notice, with
  regression assertions in `apps/web/src/lib/locale.test.ts`. Native-speaker
  review and owner acceptance of the complete UI remain outstanding; no
  native review is claimed.

## Stage 07: fixed-input scoring evidence

Owner item 2.12 remains partial. The lost-email recovery sign-in journey has exact hosted evidence in [TEST-MATRIX](TEST-MATRIX.md); the owner checklist does not separately define full item-level authentication UI acceptance.

Matching item 7.02 has fixture-level engineering evidence, not owner acceptance. No labeled posting corpus, measured extraction precision or recall, or owner acceptance is recorded. This work does not add per-skill correction or exclusion for parsed résumé evidence.

Matching item 7.01 has engineering evidence for reproducible scoring with a fixed clock. `scoreJob` versions its rules as `deterministic-v2`, combines seven weighted dimensions, and rounds deterministically. Pass an explicit `now` (milliseconds since the Unix epoch); the default clock makes results comparable only for a fixed evaluation time. This is evidence, not owner acceptance or an evaluation of representative relevance or fairness (7.16).

Stages 07–09 evidence promotion (2026-12-17): items with implemented code and tests were moved
from not-started to partial in the canonical inventory (7.01–7.03, 7.05, 7.07–7.12, 8.01–8.03,
8.05, 8.06, 8.08–8.11, 9.01–9.09, 9.11, 9.13, 9.14); none is verified, because owner acceptance,
representative-quality measurement, or a database/browser rerun remains open on each. Still
not-started with named gaps: 7.04 education eligibility, 7.06 industry/domain fit, 7.13 pgvector
evaluation, 7.14 semantic similarity, 7.15 hybrid ranking, 7.16 relevance/fairness evaluation,
8.04 saved searches, 8.07 incremental job results, 8.12 keyboard-first search, 9.10 follow-up
reminders and 9.12 duplicate-application warnings. Local reruns that day: matching/shared vitest
190/190 and focused node:test suites (collect, recompute, leads, application-export,
search-pagination, api, commands, dispatch) 66/66. No live provider, legal, recruiter or
auto-apply behaviour is claimed; registration remains disabled (B-03).

## Batch 4 (2026-12-19, Stage 7–9)

- **7.04/7.06, partial:** education level-only and industry preference
  dimensions shipped under deterministic-v3 (nine signals, never hard
  gates, neutral unknown, benefits exclusions, legacy v2 weight-0 parse).
  Extraction/classification accuracy on a labelled corpus and exact-head
  CI remain open.
- **8.02/8.03/8.12, partial:** structured filters, selectable sorts
  (salary grouped by currency, no FX), facets, unknown-excluded
  disclosure and keyboard-first search shipped with en/te/hi copy.
  Browser/axe exact-head evidence and native review remain open.
- **9.10/9.12/9.13, partial:** reminder deep links by status,
  `statusChangedAt`, lead-editor follow-up notes, analytics UI +
  aggregate, the dated follow-up queue web UI (priority filters,
  due/overdue, truncated/undated disclosure, en/te/hi), and canonical
  duplicate warnings shipped. Live delivery, exact-head CI/browser
  evidence and native review remain open.
- **Batch 3 audit on CI #1157:** no Stage 6/15 item promoted; live
  provider, B-06, moderator/false-positive, native-review and insights-UI
  gaps remain.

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

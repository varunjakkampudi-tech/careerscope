# All-stages completion plan — 22 stages / 328 items to 100%

Owner authorisation 2026-12-18 21:12 and 21:14 IST: complete **all** stages
(22 stages, 328 items) to 100% deployment-ready, not only Stages 1–4.
Product, technical, design and acceptance decisions are delegated to Muse.
Work happens on `develop`; `main` syncs only ready, green work. This plan is
the sequencing source of truth; per-item status lives in
[OWNER-ROADMAP-TRACEABILITY](requirements/OWNER-ROADMAP-TRACEABILITY.json)
and counts in [PRODUCTION-CHECKLIST](PRODUCTION-CHECKLIST.md).

## Definitions (never rounded up)

- **Verified**: real evidence on an exact revision — tests run, file paths,
  recorded results. Partial, gated and not-started are never rounded up.
- **100%** means ready for deployment: every item verified, wording
  production-ready, cleanup done, deployment artifacts proven. It does not
  mean "code exists" and it is not claimed while external gates remain open.
- External gates (owner legal self-approval, native review, provider permitted use,
  Google CASA, hosting spend) are facts, not decisions. Delegated decisions
  cannot waive them; each has a ready-to-execute pack so only the external
  act remains. See [BLOCKERS](BLOCKERS.md).

## Baseline at Batch 1 (2026-12-18, develop `cb16e54`, CI #1131 green)

- Verified **60/328 (18.3%)** after Batch 1 promotions (below); partial 188,
  gated 12, not-started 68. Stages 1–4: 50/57 (87.7%), remainder external.
- Deployment-readiness estimate: **~42%** (unchanged by docs/promotions;
  it moves only when candidate-visible capability and live gates move).

## Decisions recorded in Batch 1

1. **Operator form**: sole proprietor operating CareerScope; public contact
   `admin@careerscope.tech`. Legal drafts in `docs/legal/` are updated to
   this form and remain **NOT APPROVED, NOT EFFECTIVE, NOT FOR
   PUBLICATION**. Registration stays disabled until the owner self-approves
   the final text, placeholders are filled, and public HTTPS URLs exist
   (B-03; licensed counsel is an optional check, not a gate). Exact legal
   name/address for the operative text is supplied by the owner, not
   invented here.
2. **Workday (5.06) de-scoped**: no authorised Workday access exists and
   none will be sought for launch. Item stays not-started with the decision
   recorded; it is not counted verified. Final 100% requires either an
   authorised build or a recorded owner scope exclusion — de-scoping alone
   never inflates the percentage.
3. **Gmail mailbox integration (12.12, 12.14, 12.15) blocked on Google
   CASA**: `gmail.readonly` is a restricted scope requiring Google OAuth
   verification plus an annual CASA security assessment (paid, external).
   The fixture-tested alert parser stays disabled; no consent flow is built
   until the owner approves that cost/route. See
   [PROVIDER-PERMITTED-USE-PACK](readiness/PROVIDER-PERMITTED-USE-PACK.md).
4. **Provider launch set stays D14**: Greenhouse, Lever, Ashby, Workable,
   each fail-closed until a source-specific permitted-use profile is
   approved with rights evidence (B-06). No scraping, cookie/session use or
   access-control bypass for any portal source, ever.
5. **Reviewer/AT route**: free-first (native-speaker review via the ready
   pack; NVDA/VoiceOver/TalkBack checks), paid audit only if free route
   cannot produce sign-off. No spending without owner approval. See
   [REVIEWER-AT-OPTIONS](readiness/REVIEWER-AT-OPTIONS.md).
6. **Salary labels**: employer-disclosed salary is always labelled with its
   source; undisclosed is "Not disclosed", never estimated or attributed.
   `formatSalaryLabel` in `packages/shared/src/format.ts` is the single
   label builder (Batch 1 slice for 15.01/15.04, still partial).

## Batch sequence

| Batch | Scope                                                                                                                                                                                    | Exit evidence                                   |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1     | This plan; proprietor legal drafts; reviewer/AT options; provider permitted-use pack + Workday de-scope + Gmail CASA blocker; promote 11.01–11.04, 16.01 on CI #1131; salary label slice | Gates green, pushed `develop`, counts updated   |
| 2     | Stage 5–6 provider/trust code completion behind fail-closed gates; Stage 7 matching gaps (7.04, 7.06)                                                                                    | Focused + integration tests, exact-head CI      |
| 3     | Stage 8–9 search/saved/application gaps (8.04, 8.07, 8.12, 9.10, 9.12)                                                                                                                   | Browser + axe evidence                          |
| 4     | Stage 10–12 builder/interview/notification gaps not blocked by CASA/AI                                                                                                                   | Tests + AI evaluation evidence where applicable |
| 5     | Stage 13–14 recruiter/referral build (restricted until approved)                                                                                                                         | Authorization/privacy tests, owner approval     |
| 6     | Stage 15–16 compensation/admin completion                                                                                                                                                | Tests, admin audit evidence                     |
| 7     | Stage 17–18 UI/localization/public site (legal pages gated on B-03)                                                                                                                      | Visual parity, native review, AT sign-off       |
| 8     | Stage 19–22 testing, E2E acceptance, release automation, final audit                                                                                                                     | Full regression, release candidate, 328/328     |

Batches may reorder when an external gate clears early; percentages only
move on evidence.

## Batch 1 promotions (evidence)

Exact-head CI #1131 green on `develop` `cb16e54` includes the integration
suite (`npm run test:integration`), which runs
`apps/api/src/interviews.integration.test.ts` and
`apps/api/src/admin-second-factor.integration.test.ts`. That was the only
missing evidence recorded for these items, so they promote to verified:

- **11.01–11.04** Interview organizer, rounds, contacts/notes, preparation
  checklists.
- **16.01** Admin authentication and MFA (email code + confirmed TOTP,
  database-enforced). The super-admin tier remains item 16.02, partial.

No other item promotes in Batch 1. Salary label slice does not promote
15.01/15.04 (provider activation and UI rendering remain open).

## Batch 2/UI promotions (2026-12-19, CI #1155 green `c2d9f85`)

Verified **60/328 (18.3%) → 80/328 (24.4%)**; partial 170, gated 12,
not-started 66. Stages 1–4 unchanged 50/57 (87.7%, external remainder).
Deployment-readiness estimate **~42% → ~46%**.

- Notification spine verified: 12.01, 12.02, 12.04, 12.05, 12.07–12.11
  (unified `notification_events`/`notification_deliveries`, generators,
  preferences, quiet hours/digest, stored locale, Resend fail-closed).
- UI verified: 17.01, 17.04, 17.16, 17.20 (Clean Light Navy/Mobile 1,
  responsive 320–1920px, Chromium/Firefox/WebKit, axe/visual green).
- Testing/CI verified: 19.01–19.05, 19.08, 19.17.
- Not promoted honestly: 10.07/10.14 AI gateway partial only (library,
  no API/UI/live activation), 10.15 partial (no eval harness), 12.03
  saved-search alerts, 12.06 recruiter notifications.

## Batch 3 (2026-12-19, Stage 6 trust + Stage 15 salary, reordered)

Verified unchanged **80/328 (24.4%)** pending exact-head CI for this batch;
partial 170 → 175, not-started 66 → 61, gated 12. Stages 1–4 50/57.

- Stage 6: `job-trust.ts` employer-domain checks (6.03), source
  verification levels (6.04), scam indicators (6.08), combined trust
  evidence (6.09), suspicious-URL wiring (6.07), job-card trust UI with
  en/te/hi heading/note (6.13). Observations only, never a safety verdict.
- Stage 15: salary in collected-job projection + job-card rendering with
  source attribution (15.01/15.04), Ashby base/bonus/equity components and
  annualised breakdown refusing invented totals (15.03), freshness/
  confidence labels (15.05), skill-gap aggregation (15.11), workspace-only
  insights aggregation (15.12). No FX, no fabricated benchmarks.
- Remaining honest gaps: exact-head CI, provider permitted-use B-06,
  moderator/false-positive loop (6.11/6.12), insights/skill-gap UI surfaces.

## Batch 3 promotion audit (2026-12-19, CI #1157 green)

Audited 6.03, 6.04, 6.07, 6.08, 6.09, 6.13, 15.01, 15.03, 15.04, 15.05,
15.11, 15.12. **None promoted to verified**: each still lacks live
authorized-provider observations, provider permitted-use evidence B-06,
moderator/false-positive monitoring, native review, or an insights UI
surface. Exact-head CI gap wording was removed only where CI #1157
satisfies it. Counts unchanged by the audit.

## Batch 4 (2026-12-19, Stage 7–9)

Verified unchanged **80/328 (24.4%)** pending exact-head CI for this batch;
partial 175 → 180, not-started 61 → 56, gated 12. Stages 1–4 50/57
(87.7%). Deployment-readiness estimate **~46% → ~48%**.

- Stage 7: education level-only dimension (7.04) and industry preference
  dimension (7.06) under deterministic-v3 weights (skills .36, title .13,
  seniority .12, experience .09, education .05, location .09, industry
  .05, compensation .07, recency .04). Extraction covers
  required/preferred/equivalent/not-required with benefits exclusions;
  industry uses strong phrases with benefits exclusions; unknown is
  neutral; neither dimension is a hard gate. Candidate snapshot carries
  education level only. Legacy v2 breakdowns parse with the new dimensions
  at weight 0. Matching page and match-evidence show nine signals.
- Stage 8: pure `search-results.ts` filters (text/company/location/
  source/remote/employment/posted-within/min-match/currency-scoped stated
  salary/trust caution), sorts (match/newest/company/salary grouped by
  currency with no-FX labelling/trust evidence first), facets and
  unknown-excluded disclosure; isRemote/employmentType plumbed from
  collection to the job card; native controls, clear-all, showing X of Y
  with aria-live, en/te/hi copy; keyboard `/ f j k n p ?` behaviour
  (`/` filter, `j`/`k` jobs, `n`/`p` pages, `?` help) ignoring typing,
  modifiers and dialogs. (8.02, 8.03, 8.12)
- Stage 9: follow-up reminder deep links by status, `statusChangedAt`
  exposed, lead-editor no-status-change note (saved 7 days,
  applied/interviewing 14 days, candidate-action wording) (9.10);
  application analytics UI over pipeline/stalled plus
  `GET /api/pipeline/analytics` aggregate with coverage honesty and
  preview stubs (9.13); duplicate-application warnings via shared
  job-identity canonicalizers, core finder,
  `GET /api/leads/:id/possible-duplicates` and a non-blocking UI warning
  (9.12, exact canonical match only).
- Remaining honest gaps: exact-head CI/browser/axe for Batch 4, native
  te/hi review of new strings, extraction/classification accuracy
  measurement, live provider/email evidence.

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

## Batch 9 audit + Batch 10 (2026-12-19, CI #1173 green)

Verified **99/328 (30.2%) → 103/328 (31.4%)**; partial 191 → 187, gated 12,
not-started 26. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~56% → ~58%**.

- Batch 9 promotion audit on exact-head CI #1173 green (fa00cb2, Quality
  1048/1048, Services/integration/browser PASS): promoted **10.02** resume
  builder saved versions, **15.12** insights dashboard, **16.02** RBAC +
  role assignment, **16.03** admin dashboard. Not promoted: 15.11
  learning-path content must never be fabricated; 16.09 general complaints
  intake beyond content reports; 16.10 backup/third-party deletion policy
  execution waits deployment.
- Batch 10 Stage 16 hide/restore: `moderated_subjects` (migration 0013);
  an actioned case hides its subject in the same transaction as the
  decision + audit (jobs filtered by fingerprint in market, search detail,
  export, job-match and saved-search alerts); dismissal after appeal
  deletes the hide and restores visibility.
- Batch 10 Stage 12 saved searches (12.03): `saved_searches` entities with
  owner-scoped CRUD API (cap 20, unique name), Jobs-page panel en/te/hi,
  daily/weekly/off alert schedule generated on the notification spine from
  the candidate's own collected results, deduped per saved search +
  fingerprint, saved/hidden postings excluded. A saved search never runs a
  provider search or applies to anything.
- Batch 10 Stage 10 before/after (10.09): side-by-side preview in the
  builder and complete diff coverage (identity, contact, links, education,
  projects, experience, summary, skills).
- Batch 10 proof: real-Postgres integration suite
  (`admin-saved-searches.integration.test.ts`) covering hide/restore,
  saved-search alert generation, resume save/load, insights, admin/me,
  DSAR export and audit append-only trigger. Exact-head CI pending; no
  Batch 10 item promoted before it is green.

## Batch 10 audit + Batch 11 (2026-12-19, CI #1177 green)

Verified **103/328 (31.4%) → 107/328 (32.6%)**; partial 187 → 188, gated 12,
not-started 26 → 21. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~58% → ~59%**.

- Batch 10 promotion audit on exact-head CI #1177 green (b8d282e, Quality
  1048/1048, Services/integration/browser PASS): promoted **16.07** job
  moderation, **12.03** saved-search alerts, **10.09** before/after
  comparison, **8.04** saved searches. Not promoted: 6.11 (false-positive
  loop was still missing), 16.16 (audit coverage proof incomplete).
- Batch 11 Stage 6 false-positive monitoring (6.12): dismissal and
  appeal-overturn rates computed only from recorded moderation outcomes,
  null when the denominator is zero, grouped by status/reason/subject,
  attention flag only on a minimum sample of 20 (dismissal >40% or
  overturn >25%). `GET /api/admin/moderation/quality` (moderator+) and an
  /admin quality section en/te/hi.
- Batch 11 Stage 16 audit coverage (16.16): privileged-operation registry
  in core naming each operation, its permission and its audit action; a
  test pins every entry to a real API call site, so a new privileged route
  without auditing fails the suite.
- Stale gaps corrected honestly: 11.13 (.ics generator exists, export not
  wired), 11.14/15.08 (offer-comparison library exists, capture/API/UI do
  not) moved not-started → partial. No item promoted on library code alone.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed, drafts unpublished.
  Exact-head CI for Batch 11 pending; no Batch 11 item promoted before it
  is green.

## Batch 11 audit + Batch 12 (2026-12-19, CI #1179 green)

Verified **107/328 (32.6%) → 110/328 (33.5%)**; partial 188 → 185, gated 12,
not-started 21. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~59% → ~60%**.

- Batch 11 promotion audit on exact-head CI #1179 green (71ebce9, Quality
  1048/1048, Services/integration/browser PASS): promoted **6.11** moderator
  review, **6.12** false-positive monitoring, **16.16** audit logs.
- Batch 12 offer capture/comparison (11.14/15.08): `offers` table
  (migration 0014), owner-scoped CRUD + compare API (same currency only;
  cross-currency refused 422, no invented rate), deterministic breakdowns
  computed on read with before-tax labelling, Insights offers panel
  en/te/hi, DSAR export/erasure and privacy draft updated.
- Batch 12 calendar export (11.13): `GET /api/interviews/calendar.ics`
  consent-based download (contacts/notes excluded, cancelled rounds export
  as CANCELLED) + interview-organizer download button. No OAuth sync.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 12
  pending; no Batch 12 item promoted before it is green.

## Batch 12 audit + Batch 13 (2026-12-19, CI #1181 green)

Verified **110/328 (33.5%) → 113/328 (34.5%)**; partial 185 → 184, gated 12,
not-started 21 → 19. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~60% → ~61%**.

- Batch 12 promotion audit on exact-head CI #1181 green (fe5d74f, Quality
  1048/1048, Services/integration/browser PASS): promoted **11.13**
  calendar integration (.ics consent download; OAuth sync remains
  permitted-use gated and is not claimed), **11.14** offer comparison,
  **15.08** offer comparison.
- Batch 13 system design (11.09): 6 exercises with prompt, constraints,
  worked structure and rubric; coverage review reports covered/missing
  sections only, never a score or hiring prediction. API + preparation UI.
- Batch 13 application answers (10.13): deterministic drafts from saved
  profile facts only; missing facts are [confirm:] placeholders; no salary
  figure is ever suggested; nothing is submitted for the candidate.
- Batch 13 general complaints (16.09): `service` subject + `complaint`
  reason (migration 0015) through the existing moderation queue, reporter
  view and one-appeal flow; Settings form en/te/hi.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 13
  pending; no Batch 13 item promoted before it is green.

## Batch 13 audit + Batch 14 (2026-12-19, CI #1183 green)

Verified **113/328 (34.5%) → 115/328 (35.1%)**; partial 184 → 182, gated 12,
not-started 19. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~61% → ~62%**.

- Batch 13 promotion audit on exact-head CI #1183 green (84c51f1, Quality
  1048/1048, Services/integration/browser PASS): promoted **11.09**
  system-design exercises, **16.09** complaints and appeals. 10.13 stayed
  partial until its UI existed.
- Batch 14 application answers (10.13): dedicated preparation-page UI —
  kind/title/company inputs, editable draft, missing-facts list and
  limitations, en/te/hi chrome.
- Batch 14 user management (16.04): `GET /api/admin/users` bounded
  searchable list behind new `users:read` permission (admin+), /admin
  section; role assignment already audited. Suspend/reset still missing.
- Batch 14 platform analytics (16.12): `GET /api/admin/analytics`
  aggregate counts only (users/leads/moderation/privacy by status) behind
  `analytics:read`; no personal rows. Provider volumes wait B-06.
- Batch 14 shortcuts (17.08): full catalogue in command palette en/te/hi.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 14
  pending; no Batch 14 item promoted before it is green.

## Batch 14 audit + Batch 15 (2026-12-20, CI #1184 green)

Verified **115/328 (35.1%) → 118/328 (36.0%)**; partial 182 → 179, gated 12,
not-started 19. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~62% → ~63%**.

- Batch 14 promotion audit on exact-head CI #1184 green (5fd1bf1, Quality
  1048/1048, Services/integration/browser PASS): promoted **10.13**
  application-answer assistance, **16.12** platform analytics (aggregate
  counts only; provider volumes stay B-06 gated, not claimed), **17.08**
  keyboard shortcuts. 16.04 stayed partial until suspend/reset existed.
- Batch 15 user management (16.04): suspend/reinstate + credential reset
  behind new `users:manage` permission (admin+), migration 0016
  `users.suspended_at`. Suspension revokes every live session in the same
  transaction; password login, verified-email login, session resolution and
  refresh all refuse suspended accounts. Reset clears password +
  authenticator, demotes a privileged account to candidate (TOTP check
  constraint), revokes sessions, returns no secret; the person signs back
  in with an email code. A privileged target needs a super admin; nobody
  acts on their own account; both actions audited same transaction and
  registered in the privileged-audit registry. /admin users section gains
  suspend/reinstate/reset buttons en/te/hi. Also fixed a real bug found in
  audit: admin users/role queries referenced non-existent
  `totp_confirmed_at` (column is `totp_enabled_at`) — would have 500ed on
  real Postgres; integration suite now covers the users list.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 15
  pending; 16.04 not promoted before it is green.

## Batch 15 audit + Batch 16 (2026-12-20, CI #1186 green)

Verified **118/328 (36.0%) → 119/328 (36.3%)**; partial 179 → 181, gated 12,
not-started 19 → 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~63% → ~64%**.

- Batch 15 promotion audit on exact-head CI #1186 green (d7d3a27, Quality
  1048/1048, Services/integration/browser PASS): promoted **16.04** user
  management (list/search, suspend/reinstate, credential reset, audited).
- Batch 16 negotiation guidance (15.10): deterministic rules over the
  candidate's own captured offer in `packages/core/src/negotiation.ts`
  (variable/base share observations, hike vs entered current CTC, gap to
  entered target or competing own offer, levers, talking points, cautions),
  `GET /api/offers/:id/negotiation` (cross-currency competing offer refused 422) and offers-panel UI en/te/hi. No AI call, no market data, no
  invented ask figure.
- Batch 16 pgvector evaluation (7.13): decision record in
  `docs/architecture/PGVECTOR-EVALUATION.md` — adoption deferred; no
  large-corpus retrieval problem at 100 jobs/run, embedding provider/cost/
  permitted-use gates unresolved, explainability would regress. Triggers
  and a pre-adoption benchmark are recorded; item stays partial.
- Batch 16 incremental results (8.07): `collect()` reports each finished
  source's scored jobs via `onSourceComplete`; `searchHandler` persists them
  fence-checked through `Database.appendPartialCollection` (upsert by run +
  fingerprint, sighting only on first insert, per-source outcomes merged,
  `SearchSourceCompleted` event). The polling Jobs UI already renders stored
  jobs while a run is running; settlement upserts the final deduplicated set
  over the partial rows. A lost fence aborts collection for queue retry.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 16
  pending; 15.10/8.07 not promoted before it is green, 7.13 stays partial
  until a trigger plus benchmark exist.

## Batch 16 audit + Batch 17 (2026-12-20, CI #1188 green)

Verified **119/328 (36.3%) → 121/328 (36.9%)**; partial 181 → 179, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~64% → ~65%** (estimate).

- Batch 16 promotion audit on exact-head CI #1188 green (1f87ee8, Quality
  1048/1048, Services PASS): promoted **15.10** negotiation guidance and
  **8.07** incremental job results. 7.13 pgvector stays partial until a
  trigger plus benchmark exist.
- Batch 17 technical preparation (11.07): deterministic catalogue in
  `packages/core/src/interview-preparation.ts` — 8 exercises (DSA, JS/TS,
  React, APIs, SQL, testing/debugging, web security, Git/CI) with prompt,
  worked structure and rubric; rules-based coverage review
  (concept/example/trade-offs/verification), never a score or hiring
  prediction, nothing stored. `GET /api/preparation/technical` +
  `POST /api/preparation/technical/review` (auth + rate limit) and
  preparation-panel UI en/te/hi with preview stub.
- Batch 17 behavioral preparation (11.08): 8-question bank (conflict,
  failure, deadline, ownership, ambiguity, feedback, influence, learning)
  with STAR structure and rules-based STAR coverage review
  (situation/task/action/result) over the candidate's own real example.
  `GET /api/preparation/behavioral` +
  `POST /api/preparation/behavioral/review` and preparation-panel UI
  en/te/hi with preview stub. No AI call.
- Batch 17 release status dashboard (16.18):
  `GET /api/admin/release-status` (admin+, `analytics:read`) + /admin UI
  en/te/hi with preview stub. Runtime facts only — app version,
  registration open/closed, recruiter/referral flags, permitted
  launch-source count (provider activation `none` when zero, gate B-06).
  Legal B-03 paused-by-owner is labelled with its repository-docs source;
  checklist counts are `null` / unknown-at-runtime and rollback
  proven-on-host is `unknown` — explicit unknowns, never fabricated.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 17
  pending; 11.07/11.08/16.18 not promoted before it is green.

## Batch 17 audit + Batch 18 (2026-12-20, CI #1189 green)

Verified **121/328 (36.9%) → 124/328 (37.8%)**; partial 179 → 176, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~65% → ~66%** (estimate).

- Batch 17 promotion audit on exact-head CI #1189 green (c73c391, Quality
  1048/1048, Services PASS): promoted **11.07** technical preparation,
  **11.08** behavioral preparation and **16.18** release status dashboard.
  Honest limits stand: deterministic rules-based review only, no AI call,
  score or hiring prediction; release status reports runtime facts with
  checklist counts unknown-at-runtime and rollback proven-on-host unknown.
- Batch 18 employer acknowledgements (9.09):
  `LeadRepository.recordAcknowledgement` + `POST /api/leads/:id/acknowledgement`
  (rate-limited, OpenAPI + API-SURFACE) and lead-editor display/record form
  en/te/hi. The candidate records an acknowledgement they received;
  CareerScope does not ingest employer/ATS acknowledgements or verify the
  claim. Owner-scoped (foreign 404), application statuses only
  (saved/archived 409 `ACKNOWLEDGEMENT_REQUIRES_APPLICATION`), future
  `receivedAt` refused on write, append-only with newest exposed, status/
  revision/application evidence untouched.
- Batch 18 search-history delete/clear (8.05): `DELETE /api/searches/:id`
  and `DELETE /api/searches` (rate-limited, OpenAPI + API-SURFACE) with
  history UI delete/clear + confirm en/te/hi. Queued/running runs and runs
  with an unpublished/running outbox command are refused 409
  `SEARCH_STILL_ACTIVE`; clear removes only settled
  (completed/partial/failed/cancelled) runs and returns the deleted count.
  Deletion is child-first in one transaction (`search_jobs`/`run_events`
  hold `ON DELETE no action` FKs; job feedback cascades); saved leads keep
  their own snapshot. History search/filter and retention-policy evidence
  remain open, so 8.05 stays partial beyond this batch's CI.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 18
  pending; 9.09/8.05 not promoted before it is green.

## Batch 18 audit + Batch 19 (2026-12-20, CI #1194 green)

Verified **124/328 (37.8%) → 126/328 (38.4%)**; partial 176 → 174, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~66% → ~67%** (estimate).

- Promoted on exact-head CI #1194 green (85f411a, Quality 1048/1048,
  Services PASS): **9.09** employer acknowledgements (candidate-recorded,
  no employer/ATS ingestion claimed) and **7.10** match dimension
  visualization (dimension bars with meter semantics + friendly labels
  already shipped in earlier batches; the recorded gap was stale).
- Batch 19 required/preferred skills (7.08/7.09): `scoreSkills` returns
  matched/missing split by ask weight; breakdown schema carries the four
  split lists with `[]` defaults so older stored breakdowns still parse;
  missing list is prioritised required-first; match evidence labels
  Required vs Preferred and guides to required gaps first. Extraction
  quality on representative postings remains unmeasured, so 7.08 stays
  partial beyond this batch's CI; 7.09 is the promotion candidate.
- Batch 19 search-history filter/retention (8.05): text + status filter
  over the loaded last-50 runs with a filtered empty state, and the
  retention rule stated in UI en/te/hi and API-SURFACE — kept until the
  owner deletes/clears or account erasure; no automatic age-based
  deletion exists or is claimed. 8.05 is the promotion candidate.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 19
  pending; Batch 19 items not promoted before it is green.

## Batch 19 audit + Batch 20 (2026-12-20, CI #1195 green)

Verified **126/328 (38.4%) → 128/328 (39.0%)**; partial 174 → 172, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~67% → ~68%** (estimate).

- Promoted on exact-head CI #1195 green (5924d4a): **7.09** missing-skills
  explanation (required-first missing list, Required/Preferred evidence
  labels; adjacent partial credit is not claimed and learning-path content
  remains 15.11, never fabricated) and **8.05** search history (last-50
  owner-scoped runs, filter, delete/clear settled runs; retention as stated
  — kept until the owner deletes/clears or account erasure, no automatic
  age-based deletion claimed).
- Batch 20 queue/notification health (16.14): `GET /api/admin/system-health`
  (admin+ `analytics:read`, rate-limited, OpenAPI + API-SURFACE) returning
  aggregate counts only from `outbox_events` (unpublished + oldest age),
  `command_executions`, `search_runs`, `notification_deliveries` (by status
  and channel) and `notification_dead_letters`; /admin UI en/te/hi with a
  preview stub. External queue depth, worker liveness and alerting are
  explicit nulls — no alerting exists and none is claimed. 16.14 stays
  partial pending exact-head CI, alerting and live observation.
- Batch 20 feature-flag registry (16.15): read-only registry in the same
  response/UI listing the existing `REGISTRATION_ENABLED` and effective
  registration state, `RECRUITER_PORTAL_ENABLED`, `REFERRALS_ENABLED`,
  `EMAIL_OTP_ENABLED`, legal-acceptance configuration and per-provider
  permitted-use flags with current runtime values. No runtime toggling,
  targeting or change audit exists or is claimed; flags change via
  deployment config and registration stays closed pending B-03. 16.15 stays
  partial pending exact-head CI.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 20
  pending; Batch 20 items not promoted before it is green.

## Batch 20 audit + Batch 21 (2026-12-20, CI #1196 green)

Verified **128/328 (39.0%) → 130/328 (39.6%)**; partial 172 → 170, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~68% → ~69%** (estimate).

- Promoted on exact-head CI #1196 green (c0757ed, Batch 20 tree; Quality
  1048/1048, Services PASS): **16.14** queue/notification health (aggregate
  counts only; external queue depth, worker liveness and alerting are
  explicit nulls — alerting and live worker/queue observation are
  deployment-time concerns and are not claimed) and **16.15** feature flags
  (read-only registry of existing flags with current values; no runtime
  toggling, targeting or change audit is claimed, and registration stays
  closed pending B-03).
- Batch 21 job-specific interview questions (11.06):
  `GET /api/leads/:id/interview-questions` (owner-scoped, rate-limited,
  OpenAPI + API-SURFACE) generating deterministic practice questions from
  the candidate's own saved lead — title, company and the recorded matched
  and missing required/preferred skills — each labelled with its
  saved-posting basis; preparation UI en/te/hi with a saved-job picker and
  a preview stub. No AI/model call, no employer facts beyond the saved
  snapshot, and not the employer's actual questions; a posting without a
  match breakdown gets title/company questions with that limit stated.
  11.06 stays partial pending exact-head CI.
- Batch 21 admin provider management (16.13): `GET /api/admin/providers`
  (admin+ `analytics:read`, rate-limited, OpenAPI + API-SURFACE) returning
  the aggregate registry of every known source — permitted-use status,
  enabled/activation state, credential-configured boolean and names only
  (never values), implementation presence and summary — with provider
  health explicit `unknown`; /admin UI en/te/hi with a preview stub. The
  view is read-only: no enable/activation control exists or is claimed,
  activation needs permitted-use evidence under B-06, and a configured
  credential alone never activates a source. 16.13 stays partial pending
  exact-head CI.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 21
  pending; Batch 21 items not promoted before it is green.

## Batch 21 audit + Batch 22 (2026-12-20, CI #1199 green)

Verified **130/328 (39.6%) → 134/328 (40.9%)**; partial 170 → 166, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~69% → ~70%** (estimate).

- Promoted on exact-head CI #1199 green (64dab66, Batch 21 tree; Quality
  1048/1048, Services PASS): **11.06** job-specific questions
  (deterministic rules from the candidate's own saved lead, each question
  labelled with its saved-posting basis; not the employer's actual
  questions and AI generation remains gated, not claimed) and **16.13**
  admin provider management (read-only registry; no enable/activation
  control, activation needs permitted-use evidence under B-06, credential
  values never returned, provider health explicit unknown).
- Audit-promoted on the same CI evidence: **11.05** interview reminders
  (gap text was stale — reminders run on the unified notification spine
  with in-app and opt-in email delivery, per-kind preferences, dedupe by
  round/reminder instant and stale-reminder retirement; push is not sent
  and not claimed) and **17.09** split-screen resume workspace (gap text
  was stale — the resume builder panel ships editor-left/live-preview-right
  on desktop and stacks below 1024px; the separate resume panel, PDF
  preview and proposal review remain stacked and are not claimed as
  split-screen).
- Batch 22 structured interview feedback (11.12): outcome
  (pending/advanced/rejected/offer/no_decision), bounded outcome reason,
  strengths and improvements, and a follow-up action with optional date
  (a date requires an action) on interview rounds, recorded by the
  candidate only and never presented as an employer decision. Fields are
  optional on create/update — pending/empty defaults on create,
  preserve-on-omit on update — so existing clients keep working.
  Organizer UI en/te/hi, migration 0017 with check constraints, OpenAPI +
  API-SURFACE updated, feedback excluded from the calendar export,
  included in the DSAR privacy export (interview rounds were missing from
  the export entirely and are now included), erased with the
  round/account, and the privacy draft updated. 11.12 stays partial
  pending exact-head CI.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 22
  pending; Batch 22 item not promoted before it is green.

## Batch 22 promotion + Batch 23 (2026-12-20, CI #1202 green)

Verified **134/328 (40.9%) → 135/328 (41.2%)**; partial 166 → 165, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~70% → ~71%** (estimate).

- Promoted on exact-head CI #1202 green (0e1df07, Batch 22 tree): **11.12**
  structured interview feedback (candidate-recorded only, never presented
  as an employer decision; optional fields with pending defaults and
  preserve-on-omit; excluded from calendar export, included in DSAR
  privacy export, erased with the round/account; no employer-side feedback
  channel exists or is claimed).
- Batch 23 workspace trends (15.13): `GET /api/market/trends` (owner-scoped,
  rate-limited, OpenAPI + API-SURFACE) returning a weekly time series from
  the candidate's own sightings only — new postings first seen, distinct
  companies among them, postings last seen that week, cumulative postings
  tracked — Monday-UTC buckets, weeks clamped 4–26, explicit zero weeks, no
  interpolation; repost counts carry no per-week date so they are a total
  only. Insights UI en/te/hi labels the series workspace-only; no market
  data is fabricated or claimed, and live provider data still needs
  permitted-use evidence (B-06). No new tables, so DSAR/erasure scope is
  unchanged. 15.13 stays partial pending exact-head CI.
- Batch 23 duplicate grouping (6.05): search results sharing a canonical
  title/company/place identity — same-source or cross-source — are labelled
  with a similar-listings count and an explanatory note en/te/hi, grouped
  over the current filtered results. Resemblance only: nothing is hidden,
  merged or removed, and grouping quality on representative live postings
  is unmeasured while providers stay gated. 6.05 stays partial pending
  exact-head CI.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 23
  pending; Batch 23 items not promoted before it is green.

## Batch 23 promotion + Batch 24 (2026-12-20, CI #1204 green)

Verified **135/328 (41.2%) → 137/328 (41.8%)**; partial 165 → 163, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~71% → ~72%** (estimate).

- Promoted on exact-head CI #1204 green (f8d2fc0, Batch 23 tree; local
  8ad48cb same tree): **15.13** workspace trends (workspace-only series
  from the candidate's own sightings, labelled workspace-only en/te/hi,
  never market data; live provider data still needs permitted-use evidence
  B-06, so no market-wide trend is claimed) and **6.05** duplicate
  grouping (resemblance only — similar-listings count and note over the
  current filtered results, nothing hidden or merged; grouping quality on
  representative live postings unmeasured while providers stay gated, and
  saved-lead/sighting reconciliation is not automatic).
- Batch 24 profile-change recompute (7.12): a revision-guarded profile
  save runs in one transaction under the owner advisory lock, compares the
  matching-relevant profile (matchingProfile without derived resume data)
  before and after, and enqueues a durable `search.recompute` in the same
  transaction when it changed and recomputable searches exist — including
  first profile creation with existing searches; a non-matching edit such
  as fullName enqueues nothing. The recompute snapshot builds each
  search's matching profile from the current saved profile plus the latest
  derived resume and stamps the current profile revision (stored snapshot
  kept only when no profile exists), completion refuses a stale profile
  revision so a newer save's recompute wins, and the existing
  stale-resume check is preserved. Search creation takes the same owner
  lock so a concurrent search either exists before the save (and is
  recomputed) or snapshots the new profile. Refresh is asynchronous via
  the durable queue. 7.12 stays partial pending exact-head CI.
- Batch 24 notes search + bulk archive (9.02): `GET /api/leads` accepts a
  bounded trimmed `q` searching notes, title, company and tags
  case-insensitively, owner-scoped within the selected status (LIKE
  wildcards literal); `POST /api/leads/bulk-archive` {ids: 1–50 unique}
  archives only the caller's saved leads (revision+1, status_changed_at
  moved, one history row per lead) and reports archived vs skipped ids —
  non-saved or foreign ids are skipped, never confirmed. Saved-leads UI
  en/te/hi wires a debounced search input to `q` and offers bulk archive
  of the currently listed saved leads (first 50) behind a confirm;
  preview mode keeps the honest empty list and refuses the write. OpenAPI
  - API-SURFACE updated. 9.02 stays partial pending exact-head CI and
    owner acceptance; search is substring matching, not ranked/full-text.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 24
  pending; Batch 24 items not promoted before it is green.

## Batch 24 promotion + Batch 25 (2026-12-20, CI #1205 green)

Verified **137/328 (41.8%) → 139/328 (42.4%)**; partial 163 → 161, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~72% → ~73%** (estimate).

- Promoted on exact-head CI #1205 green (a39c306, Batch 24 tree; local
  7f652ce same tree): **7.12** candidate profile change triggers
  (profile/preference edits enqueue a durable `search.recompute` in the
  save transaction when the matching-relevant profile changed; refresh is
  asynchronous via the durable queue, not inline in the save response, and
  a stale profile revision is refused at completion) and **9.02** notes and
  archives (owner-scoped notes/title/company/tag substring search within
  the selected status — not ranked/full-text — plus bulk archive of the
  currently listed saved leads, max 50 ids per request, archived vs
  skipped reported; not a select-all across pages).
- Batch 25 contextual interview drawers (17.10): the existing interview
  organizer for the selected lead now opens contextually from the lead
  detail in an accessible drawer (`role=dialog`, `aria-modal`, labelled
  en/te/hi, focus to the close button on open, Tab trapped, Escape and
  backdrop click close, focus restored to the trigger, body scroll
  locked). Full-height right drawer on desktop, bottom sheet on mobile,
  transform-only entrance disabled under reduced motion, 44px close
  target. Organizer behaviour is unchanged; it mounts only when the drawer
  opens. check-ui asserts open, trap, Escape and focus restore. 17.10
  stays partial pending exact-head CI and owner acceptance.
- Batch 25 per-source SSE progress detail (8.06): run events carry a
  bounded validated `detail` (migration 0018, ≤512 bytes, object only).
  `SearchSourceStarted` records `{source, state: started}` when a
  permitted source starts and `SearchSourceCompleted` now records
  `{source, state: completed/empty/failed, accepted, limited, errorCode}`
  when it finishes, both fence-checked like incremental persistence.
  Progress payloads stream `{cursor, type, createdAt, sourceProgress}`
  owner-scoped with Last-Event-ID/`?after=` replay unchanged; the run
  detail timeline carries the same `sourceProgress`. Stored detail is
  re-validated on read — run-level and legacy events stream
  `sourceProgress: null` (unknown, never inferred) and a permission-pending
  source that never ran claims no progress. The job-search UI shows
  per-source waiting/searching/finished/no-results/failed with accepted
  counts en/te/hi while queued/running, merging detail events, live SSE
  and stored outcomes (outcomes win; a replayed started never downgrades a
  terminal state). No provider was activated. OpenAPI, API-SURFACE and
  DOMAIN-EVENTS updated. 8.06 stays partial pending exact-head CI and
  owner acceptance.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 25
  pending; Batch 25 items not promoted before it is green.

## Batch 25 promotion + Batch 26 (2026-12-20, CI #1206 green)

Verified **139/328 (42.4%) → 141/328 (43.0%)**; partial 161 → 159, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~73% → ~74%** (estimate).

- Promoted on exact-head CI #1206 green (3a9d5d8, Batch 25 tree; local
  99bf839 same tree): **17.10** contextual interview drawers (honest limit:
  the drawer hosts the existing interview organizer for the selected lead
  in the applications flow — organizer behaviour unchanged, mounts only
  when the drawer opens, no separate drawer-native interview surface;
  accessibility proof is the check-ui browser/axe run in CI, owner
  acceptance outstanding) and **8.06** SSE progress streaming (honest
  limit: per-source detail covers permitted sources that actually ran; no
  provider was activated, a permission-pending source that never ran claims
  no progress, and run-level/legacy events stream `sourceProgress: null` —
  unknown stays unknown, never inferred; owner acceptance outstanding).
- Batch 26 automated changelog (21.02): `scripts/release/generate-changelog.mjs`
  (`npm run release:changelog`) turns Conventional Commit subjects from
  stdin or a git log range into a Keep-a-Changelog section — feat→Added,
  fix→Fixed, perf/refactor/style→Changed, revert→Removed,
  docs→Documentation, test→Tests, chore/build/ci→Maintenance — preserving
  log order, de-duplicating entries, stripping scopes unless
  `--keep-scope`, flagging breaking `!` entries, skipping merges, warning
  on unparseable subjects and failing closed under `--check` or on
  empty/unparseable-only input. Output is a draft reviewed against the
  diff; nothing is committed, tagged or published automatically. 21.02
  stays partial pending exact-head CI and owner acceptance.
- Batch 26 automated release notes (21.09):
  `scripts/release/generate-release-notes.mjs` (`npm run release:notes`)
  extracts a version or Unreleased section from `CHANGELOG.md`, prepends a
  title/version/date header and appends traceability verification counts,
  stating NOT READY with registration closed while gated/unverified items
  remain, and failing closed on a missing or entry-less section. Generating
  notes creates no tag or GitHub Release and authorizes no deployment.
  21.09 stays partial pending exact-head CI and owner acceptance.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 26
  pending; Batch 26 items not promoted before it is green.

## Batch 26 promotion + Batch 27 (2026-12-20, CI #1207 green)

Verified **141/328 (43.0%) → 143/328 (43.6%)**; partial 159 → 157, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~74% → ~75%** (estimate).

- Promoted on exact-head CI #1207 green (e30b7fd, Batch 26 tree; local
  f35bb77 same tree): **21.02** automated changelog (honest limit:
  generated output is a draft reviewed against the diff before it enters
  `CHANGELOG.md`; nothing is auto-committed, tagged or published, and
  non-Conventional subjects are warned about, failing only under
  `--check`, not rewritten; owner acceptance outstanding) and **21.09**
  automated release notes (honest limit: generating notes creates no tag,
  GitHub Release or deployment and authorizes none; the notes state NOT
  READY while gated/unverified items remain and registration stays
  closed; owner acceptance outstanding).
- Batch 27 consumer contract/breaking-diff gate (19.06):
  `scripts/ci/check-openapi-breaking.mjs` (`npm run contract:check`)
  purely compares two explicitly supplied OpenAPI JSON documents
  (`--base`/`--head`) and exits 1 with deterministic, sorted findings on
  removed path/operation/response status/response or request property,
  added required request property or body, property type/format change,
  removed enum value or schema variant, newly required or removed
  parameter, and response properties becoming optional or newly
  nullable. Additive changes pass; missing files, invalid JSON and
  path-less documents fail closed. Local `$ref`/`allOf` schemas are
  resolved inside each document. Honest limit: the gate compares files
  it is given only — it is not yet wired into the CI workflow against a
  stored baseline (a workflow change needs separate approval) and it
  does not exercise live consumer traffic. 19.06 stays partial pending
  exact-head CI and owner acceptance.
- Batch 27 release evidence retention manifest (21.13):
  `scripts/release/collect-evidence.mjs` (`npm run release:evidence`)
  builds a deterministic JSON manifest from explicit inputs only —
  version, commit SHA, date, optional CI run id/URL, artifact files
  recorded with SHA-256 and size, and traceability verification counts —
  stating NOT READY with registration closed while gated/unverified
  items remain, and failing closed on missing/invalid version, SHA or
  date, no artifacts, or a missing/empty artifact file. Collecting
  evidence creates no tag or GitHub Release, deploys nothing and uses
  no network. Honest limit: no retained release evidence exists yet
  because no release candidate has been cut and CI uploads no artifacts;
  the manifest records only artifacts explicitly passed to it. 21.13
  stays partial pending exact-head CI and owner acceptance.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 27
  pending; Batch 27 items not promoted before it is green.

## Batch 27 promotion + Batch 28 (2026-12-20, CI #1208 green)

Verified **143/328 (43.6%) → 145/328 (44.2%)**; partial 157 → 155, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~75% → ~76%** (estimate).

- Promoted on exact-head CI #1208 green (6c38ce7, Batch 27 tree; local
  0ada919 same tree, Quality 1048/1048 + Services): **19.06** consumer
  contract/breaking-diff gate (honest limit: the gate compares explicitly
  supplied OpenAPI files only — it is not yet wired into the CI workflow
  against a stored baseline, a workflow change needs separate approval, and
  it does not exercise live consumer traffic; owner acceptance outstanding)
  and **21.13** release evidence retention manifest (honest limit: no
  retained release evidence exists yet because no release candidate has
  been cut and CI uploads no artifacts; the manifest records only
  artifacts explicitly passed to it and collecting evidence creates no
  tag, GitHub Release or deployment; owner acceptance outstanding).
- Batch 28 public resource guides (18.06): four real static guides under
  `/resources` — how CareerScope matching works (including why it never
  applies on the candidate's behalf), tailoring a resume without inventing
  facts, interview preparation, and spotting suspicious job listings
  (`apps/web/src/lib/resource-guides.ts`,
  `apps/web/src/app/resources/[slug]/page.tsx`). Each guide is a canonical,
  indexable public route listed in the sitemap with OpenGraph article
  metadata; no author, date, statistic or testimonial is claimed. Guide
  titles, summaries and page chrome are localized en/te/hi; article bodies
  are English only for now and the page states that in the reader's
  interface language. Honest limit: there is no CMS or publishing flow —
  guides are reviewed static content in the repository. 18.06 stays
  partial pending exact-head CI and owner acceptance.
- Batch 28 direct role-variant PDF export (10.11):
  `POST /api/resume-builder/variant/export.pdf` builds the same facts-only
  job variant as `/api/resume-builder/variant` (existing facts reordered,
  nothing invented) and renders that document with the deterministic PDF
  exporter as `resume-job-version.pdf`, so the candidate need not apply
  the variant to the editor first. The builder UI offers the download from
  the variant result (en/te/hi, keyed to the exact document/job
  text/template the variant was built from); OpenAPI and API-SURFACE are
  updated; auth/CSRF/rate-limit, strict-schema and deterministic-bytes
  behaviour are tested. Honest limit: non-Latin font support in the
  deterministic PDF remains unsolved. 10.11 stays partial pending
  exact-head CI and owner acceptance.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed. Exact-head CI for Batch 28
  pending; Batch 28 items not promoted before it is green.

## Batch 28 promotion audit + Batch 29 (2026-12-20, CI #1209 green)

Verified **145/328 (44.2%) → 146/328 (44.5%)**; partial 155 → 154, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~76% → ~77%** (estimate).

- Promoted on exact-head CI #1209 green (15ed88f, Batch 28 tree; local
  b813b94 same tree, Quality + Services): **18.06** public resource guides
  (honest limits: article bodies English only with titles/summaries/chrome
  en/te/hi and the body language stated in the reader's language; no CMS or
  publishing flow, guides are reviewed static content; no author, date,
  statistic or testimonial claimed; owner acceptance outstanding).
- **10.11 deliberately NOT promoted** despite CI #1209 green: the
  deterministic PDF exporter (Helvetica/WinAnsi) replaces every non-Latin-1
  character with `?`, silently corrupting Telugu/Hindi names and summaries
  in an en/te/hi product. It stays partial until embedded Unicode font
  support (or an equally honest non-corrupting export) is proven by tests.
- Batch 29 offer decision tracking (9.11): captured offers gain
  candidate-reported decision status (pending/negotiating/accepted/
  declined), a decision deadline date with deadline state computed on read
  (none/decided/overdue/due-today/due-soon/open, never invented), a private
  negotiation note and an optional link to the candidate's own saved lead
  (ownership checked on write, clears if the lead is deleted; migration
  0019). Offers-panel create form and per-offer decision select are
  en/te/hi; OpenAPI/API-SURFACE updated; the DSAR export includes the new
  fields; nothing is sent to an employer. Stays partial pending exact-head
  CI and owner acceptance.
- Batch 29 SSE/concurrency suite (19.11):
  `apps/api/src/event-streams.test.ts` in `test:unit` proves settled-stream
  framing, `Last-Event-ID` reconnect without replay, expired-cursor reset,
  invalid/future cursor 400s, anonymous 401, the per-user concurrent-stream
  cap (third stream 429) and session expiry mid-stream against a fake pool.
  Honest limit: no production load, real-network backpressure or
  multi-instance stream behaviour is proven. Stays partial pending
  exact-head CI and owner acceptance.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed, no provider activated,
  recruiter/referrals flagged off.

## Batch 29 promotion audit + Batch 30 (2026-12-20, CI #1212 green)

Verified **146/328 (44.5%) → 148/328 (45.1%)**; partial 154 → 152, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~77% → ~78%** (estimate).

- Promoted on exact-head CI #1212 green (ed2b1a6, Batch 29 tree incl.
  migration 0019 underscore rename, Quality + Services): **9.11** offer
  decision tracking (candidate-reported only, deadline state computed on
  read and never invented, nothing sent to an employer; owner acceptance
  outstanding) and **19.11** SSE/concurrency suite (fake-pool suite; no
  production load, real-network backpressure or multi-instance claim;
  owner acceptance outstanding).
- Batch 30 Unicode PDF export (10.11): the deterministic exporter now
  embeds subset Noto Sans / Noto Sans Telugu / Noto Sans Devanagari fonts
  (regular + bold, SIL OFL 1.1, `docs/licenses/NOTO-OFL-1.1.txt`) as
  composite Type0/CIDFontType2 Identity-H fonts with ToUnicode maps.
  Telugu and Hindi names/summaries render with real glyphs and extract
  exactly (verified locally with pdf.js); characters outside the embedded
  Latin/Telugu/Devanagari coverage render as `?` but keep their true code
  point in ToUnicode, so extraction never silently corrupts text. Honest
  limit: Indic shaping (conjunct formation, matra reordering) is not
  performed — glyphs are placed per code point. Stays partial pending
  exact-head CI and owner acceptance.
- Batch 30 source health monitoring (5.15): suspension policy derived from
  recorded outcome history — five consecutive real failures suspend a
  source for a six-hour cooldown, then a probe run clears or re-suspends;
  permission-pending/suspended outcomes neither extend nor break the
  streak; collection skips suspended sources with honest
  `source_suspended` outcomes and structured warning logs as the operator
  alerting surface; job-search UI shows the suspended state en/te/hi. No
  provider is activated by this; terms/permission changes stay blocked as
  permission-pending. Stays partial pending exact-head CI, browser
  verification and live observations.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed, no provider activated,
  recruiter/referrals flagged off.

## Batch 31 (2026-12-20, CI #1214 green)

Verified **148/328 (45.1%) → 150/328 (45.7%)**; partial 152 → 150, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~78% → ~79%** (estimate).

- Promoted on exact-head CI #1214 green (develop 0fb9aec, Batch 30 tree
  incl. source-health test fix, Quality + Services): **10.11** role-variant
  PDF export (embedded subset Noto Latin/Telugu/Devanagari, composite
  Type0/CIDFontType2 + ToUnicode; no Indic-shaping claim, out-of-coverage
  scripts keep their code point in ToUnicode) and **5.15** source health
  monitoring (five consecutive real failures suspend a source for six hours
  with probe recovery, honest `source_suspended` outcomes, structured
  warning logs, en/te/hi UI; no provider activated, no live observations).
  Owner acceptance outstanding for both.
- Batch 31 versioned matching weights (7.11): independent
  `MATCH_WEIGHTS_VERSION` (`weights-v3`) plus a frozen
  `MATCH_WEIGHT_HISTORY` registry pinning which weights each scoring
  version used; `matchWeightsForScoringVersion` returns null for unknown
  versions, never a guess. Registry tests pin sum-to-1, completeness and
  alignment with `deterministic-v3`. Weight changes do not silently
  rescore stored results; recompute happens on profile change (7.12) or
  the next search. Stays partial pending exact-head CI.
- Batch 31 instant self-service data export (18.15): any signed-in owner
  downloads the full JSON bundle from Settings immediately, rate-limited
  to 5/day, with no completed access request required; passwords,
  authenticator secrets, token digests, photo bytes and resume file
  contents are never included. Erasure stays the assisted
  privacy-request flow; backup/processor deletion propagation remains
  unverified until deployment. Stays partial pending exact-head CI.
- Legal placeholders/approval and deployment paused by owner until all
  projects complete; registration stays closed, no provider activated,
  recruiter/referrals flagged off.

## Batch 31 promotion + Batch 32 (2026-12-20, CI #1215 green)

Verified **150/328 (45.7%) → 152/328 (46.3%)**; partial 150 → 148, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~79% → ~80%** (estimate). Full detail in
this plan.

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
this plan.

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

# Production checklist

Source of truth: [OWNER-ROADMAP-TRACEABILITY.json](requirements/OWNER-ROADMAP-TRACEABILITY.json)
(328 items, 22 stages). An item is **verified** only with real evidence:
tests run on the exact revision, file paths, and recorded results. Partial,
gated and not-started items are never rounded up.

**100% means ready for deployment** — every checklist feature implemented and
verified, checks green, deployment artifacts proven locally. It does not mean
"code exists". External gates (legal approval, provider permitted use, fresh
hosting, real env values) are listed in [BLOCKERS](BLOCKERS.md) and stay
separate from the percentage.

## Status at 2026-12-21 (develop, Batch 33 full-pipeline CSV + extraction evaluation; 18.05/19.19 promoted on CI #1216)

- Verified: **154/328 (47.0%)** · Partial: 146 · Gated: 12 · Not started: 16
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

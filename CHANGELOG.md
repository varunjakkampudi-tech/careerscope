# Changelog

All notable changes to CareerScope are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). See
[docs/operations/RELEASE.md](docs/operations/RELEASE.md) for the release process.

No tagged release has been published yet. The `version` field in `package.json`
(and every workspace `package.json`) is the candidate version for the first
release; it is not evidence that a release, a GitHub Release, or a deployment
exists. Entries move from **Unreleased** into a versioned section only when that
version is actually tagged under the release process.

## [Unreleased]

### Fixed

- The AI budget cap is now enforced durably, not only in one process's
  memory: a PostgreSQL counter seeded from the usage ledger is reserved
  atomically before any provider call and settled afterwards, so a
  restart or a second API process cannot reset or duplicate the budget.
  Legacy resume files in the old encryption envelope can now be
  re-encrypted in place by a resumable, verified job, and retrying failed
  search sources no longer includes suspended or permission-pending
  sources. Registration stays closed and the AI gateway stays disabled
  by default.

- Experience matching now reads asks stated in months ("6 months of
  experience", "Experience: 0-6 months", "6 months to 2 years") and
  spelled-out figures ("at least two years of experience"), which
  previously scored as no stated ask — and the mixed months-to-years
  band was misread as a floor at its upper figure. Contract, notice
  and probation months are not read as experience asks.

- The last silent failures in the core flow now speak up. If your
  saved resume-builder versions or profile details cannot load, or
  the builder preview cannot update, the screen says so and offers a
  retry instead of showing an empty list, an empty form or an
  out-of-date preview; a LinkedIn checklist also disappears when you
  edit the document it checked. The compact save button on dashboard
  job cards now shows saved-state, save and undo errors with a
  retry, like the full save button. Empty Career insights, Skills
  and application-analytics states now offer Find jobs as the next
  step. Wording is available in English, Telugu and Hindi, and
  registration stays closed.

- Preparation practice no longer fails silently: if your saved jobs
  or a practice list cannot load, or a coverage check or answer
  draft cannot complete, the screen now says so and offers a retry
  instead of showing an empty picker or doing nothing. A review or
  draft also disappears when you change the exercise, job or answer
  it belonged to, so an old result is never shown for new input.
  The same silent-failure fix covers custom stages, status
  suggestions, the possible-duplicate check, the saved-state check
  on a job card and offer negotiation guidance. Wording is
  available in English, Telugu and Hindi, and registration stays
  closed.

### Added

- Loading, error and notice states now come from one shared
  component on every screen, including the route loading and error
  cards, so status and error announcements behave the same
  everywhere. Wording, layout and registration-closed behaviour are
  unchanged.

- Job cards now show the stated compensation breakdown correctly:
  base, bonus and equity components keep their full ranges, equity
  stated as a percentage is shown as a percentage instead of "not
  quantified", and a total appears only when every component can be
  summed in one currency. The breakdown labels are available in
  English, Telugu and Hindi, and registration stays closed.

- Reporting a posting as suspicious now sends it to moderators for
  review, instead of only recording your feedback. The posting
  stays visible unless a moderator decides otherwise, your
  application status does not change, and the other feedback
  reasons remain private signals for your own view. The
  confirmation is available in English, Telugu and Hindi, and
  registration stays closed.

- Skills and AI Assistant are now real pages in the workspace
  instead of "Soon" placeholders. Skills shows the skills most
  often missing from your saved jobs and your own study plan, in
  English, Telugu and Hindi. AI Assistant honestly shows whether
  AI help is switched on — it is off unless enabled for the
  deployment — and links the tools that already exist: resume
  bullet wording, interview preparation, the application email
  check and how matching works. There is no chat assistant, no
  courses are invented, CareerScope never applies on your behalf,
  and registration stays closed.

- Job search, resume field corrections, the matching explanation,
  the workspace frame and the brand now speak your interface
  language in English, Telugu and Hindi instead of English only, so
  no part of the workspace interface is left untranslated. English
  wording is unchanged, match dimension labels follow your language,
  and registration stays closed.

- Your resumes, profile visibility and verification claims now
  speak your interface language: uploading and reviewing resumes,
  choosing profile draft fields, resume status and actions, and
  recording claims are available in English, Telugu and Hindi
  instead of English only. English wording is unchanged, claims
  stay claimed and not verified, your profile stays private, and
  registration stays closed.

- Your candidate profile now speaks your interface language: the
  guided setup steps, contact and background fields, profile
  picture controls, job preferences, application details and
  accessibility preference are available in English, Telugu and
  Hindi instead of English only. English wording is unchanged, and
  registration stays closed.

- Saved jobs and applications now speak your interface language:
  the saved-leads list, lead details, application timeline,
  evidence and actions, tags and notes are available in English,
  Telugu and Hindi instead of English only. English wording is
  unchanged, and registration stays closed.

- The interview organizer and the preparation screen now speak your
  interface language: interview rounds, contacts, checklists,
  reminders and validation messages, and the preparation review
  headings and states are available in English, Telugu and Hindi
  instead of English only. English wording is unchanged, and
  registration stays closed.

- The dashboard now speaks your interface language: the greeting,
  stats, recommended jobs, recent activity, progress and
  completeness panels, quick actions and status messages are
  available in English, Telugu and Hindi instead of English only.
  English wording is unchanged, and registration stays closed.

- The career-resources screen and the resume previews now speak your
  interface language: headings, the resource filter and categories,
  and the DOCX/PDF preview controls and status messages are available
  in English, Telugu and Hindi instead of English only. English
  wording is unchanged, and registration stays closed.

- Reduced motion is now respected everywhere, not only in places
  that remembered to ask: if your device or browser is set to reduce
  motion, animations and transitions across CareerScope settle
  immediately, matching the in-app reduced-motion setting. Status
  and error notices also share one component for their live-region
  behaviour, with no change to wording or layout, and registration
  stays closed.

- Administrators can now see the public content registry in the
  admin panel: every entry with its route, editorial status,
  version, allowed next states and validation problems. It is
  read-only — publishing still means a reviewed code change, and
  there is no editor, scheduling or per-entry author. Notice
  messages across the app now share one component for multiline
  copy as well, with no change to wording or layout, and
  registration stays closed.

- Outlook job alerts can now be recognised offline: alert messages in
  the Microsoft Graph shape are parsed with the same sender checks,
  canonical job links and snippet limits as Gmail alerts, and the
  source is listed as not connected. No mailbox access exists —
  connecting one still needs publisher verification, approved legal
  pages, consent handling and permitted-use evidence — and
  registration stays closed.

- Release readiness reporting: final engineering review and
  independent quality review reports can now be generated from the
  requirements inventory, walking each review area in turn — file
  audit, technical debt, static checks, test suites, CI, final
  regression and release controls for engineering; candidate and
  admin journeys, authorization, accessibility, error journeys and
  the assurance reports for independent quality — alongside the
  whole-inventory summary with per-stage completion, gated and
  not-started items, and code/test evidence coverage. It currently
  states that the release is not ready, registration stays closed,
  recruiter and referral surfaces stay off, and generating the
  report is not a review of a release candidate and creates no tag,
  a release or a deployment.

- Release readiness reporting: a final release-readiness report can now
  be generated for a named version, commit and date, listing every
  retained release candidate artifact with its SHA-256 and size (or
  stating plainly that none are retained), the completion percentage
  recomputed from the requirements inventory overall and per stage, and
  the final conclusion with every outstanding reason — unverified and
  gated items, active blockers, missing artifacts and missing CI
  evidence. It currently states that the release is not ready,
  registration stays closed, recruiter and referral surfaces stay off,
  and generating the report cuts no release candidate and creates no
  tag, a release or a deployment.

- Release readiness reporting: performance and CI validation
  evidence reports can now be generated from the requirements
  inventory alongside the security and accessibility reports,
  walking each control in turn — load testing, live progress
  streaming, scheduled processing, browser compatibility,
  failure injection and error journeys for performance; the CI
  pipeline, static checks, the test suites, scheduled checks,
  test artifacts and release blocking for CI — with the recorded
  status and evidence of every control, the unverified controls
  listed as blockers and the outstanding manual checks stated
  plainly, including that no production-like load test or
  exact-candidate CI evidence exists yet. Both reports currently
  state that they are not ready, registration stays closed,
  recruiter and referral surfaces stay off, and generating a
  report creates no tag, a release or a deployment.

- Release readiness reporting: security audit and accessibility
  reports can now be generated from the requirements inventory,
  walking each control in turn — sign-in protection, sessions,
  privacy, encryption, admin roles, audit logs and scanning for
  security; keyboard use, responsive layouts, reduced motion,
  WCAG and screen-reader testing for accessibility — with the
  recorded status and evidence of every control, the unverified
  controls listed as blockers and the outstanding manual checks
  stated plainly. Both reports currently state that they are not
  ready, registration stays closed, recruiter and referral
  surfaces stay off, and generating a report creates no tag, a
  release or a deployment.

- Release readiness reporting: candidate and admin journey reports
  can now be generated from the requirements inventory, walking each
  journey step by step — registration and onboarding through profile,
  resume, discovery, tailoring, application, notifications and
  privacy for candidates; sign-in, roles, verification, moderation,
  privacy requests, audit and release status for admins — with the
  recorded status of every step and the unverified steps listed as
  blockers. Both journeys currently state plainly that they are not
  ready, registration stays closed, the recruiter journey is not
  covered while recruiter surfaces stay off, and generating a report
  creates no tag, a release or a deployment.

- Release readiness reporting: a blocker and gated-feature report
  can now be generated from the requirements inventory and the
  recorded blockers, showing completion counts, every gated or
  not-started item and each active blocker with the action it
  needs; and a rollback compatibility check can be run for a named
  from/to version and migration, refusing a rollback across a
  destructive, constraint-changing or unclassified migration and
  listing the ordered rollback steps otherwise. Both state plainly
  when a release is not ready, neither creates a tag, a release or
  a deployment, and no live rollback is claimed.

- Recovery sign-in can now resend its code in place once the
  one-minute wait has passed, or switch to a different address
  without starting over; the reply stays the same whether or not
  recovery is available. Where the employer area is available,
  approving or rejecting a job posting now notifies the employer's
  other owners and admins, respecting their notification settings.

- Release readiness reporting: a feature-matrix report can now be
  generated from the requirements inventory, showing completion
  counts, the code and test evidence recorded for every item, and
  exactly which items still lack evidence; and a release-candidate
  plan can be generated for a named version, commit and date,
  listing the freeze, checks, evidence, notes, gate and approval
  steps in order. Both state plainly when the release is not ready
  and neither creates a tag, a release or a deployment.

- Employer pipeline board and audit history, where the employer area
  is available: applicants are grouped by pipeline stage in order
  with a count per stage, and employer admins can read the recent
  recorded changes for their employer — action and state only, with
  no candidate or member details.

- Search results now keep a consistent order based on your match score
  with a small text-overlap check against your saved skills and target
  roles; the match score itself is unchanged, and the match breakdown
  explains the order. Interview times can also be proposed and
  confirmed where employer invitations are available: an employer
  proposes a time, and only the candidate can confirm or decline it.

- Offer comparison across currencies with your own exchange rate: when
  two saved offers use different currencies, you can enter a rate, the
  date it is from and where you got it, and the second offer is converted
  into the first offer's currency for that comparison only. The rate is
  yours — it is shown with its date and source and is never presented as
  a live or market rate, and without it cross-currency comparison is
  still refused rather than guessed. A dedicated secret-scanning check
  now also runs with the other repository checks, reporting only the
  file, line and pattern name if a credential-shaped value is found.

- Bullet wording suggestion in the resume builder: paste one resume
  bullet and get a rewording that invents no facts. AI wording help
  is off unless it has been enabled for the deployment; while it is
  off, built-in wording rules produce the suggestion and nothing is
  sent to any provider. Nothing in your resume changes automatically
  — you copy the suggestion in yourself only if you agree with it,
  and your bullet is not stored.

- Profile claim review in Settings: you can confirm your profile
  details are your own and accurate, with an optional short
  statement, and an administrator reviews that claim. This is a
  claim review only — your identity is not verified, no identity
  documents are asked for and no badge is shown. You can withdraw
  the claim, which clears your statement, and submit again after a
  rejection or withdrawal. Scheduled regression and security
  checks are now also validated by a local checker that fails if
  the nightly schedule, the secret scan or the weekly dependency
  updates targeting the development branch are removed.

- Voice interview practice and a workspace salary summary: mock
  interview questions can now be read aloud and answers dictated
  using your browser's own speech features where available, with
  stop controls and an honest unavailable note otherwise; typing
  always works, and CareerScope does not receive or store audio or
  transcripts. Insights now also summarises employer-disclosed
  annual salaries from your own saved jobs and searches, grouped
  by currency with median and middle range once at least five
  postings in a currency disclose a salary. It is labelled
  workspace-only — not a market benchmark — currencies are never
  converted, and undisclosed salaries are never estimated.

- Candidate invitations and team permissions: a direct invitations
  screen now lists employer invitations sent to you, with the
  employer claimed name and domain and its verification status, so
  you can accept or decline while an invitation is waiting and
  exchange messages once you have accepted. On the employer
  dashboard, admins and owners can now see their team by user
  reference and role, add a member, change a role and remove a
  member; only an owner can grant, change or remove the owner
  role, and the last owner stays protected. No name, photo or
  contact details are shown on either screen. The recruiter portal
  remains unavailable until separately enabled.

- Recruiter messaging and employer registration: on the employer
  dashboard you can now register an employer you own (it starts
  unverified, nothing is published, and verification stays
  pending until an administrator reviews it), request that
  verification review as the owner, and exchange messages with an
  accepted applicant from their applicant-review row. Messages
  show only whether they are yours — no name, photo or contact
  details are shown. The recruiter portal remains unavailable
  until separately enabled.

- Applicant review and company profiles: on the employer
  dashboard, recruiter-and-above team members can now review
  their employer's applicants by candidate reference, invitation
  status and pipeline stage, with skills shown only while the
  candidate agrees to be discoverable, and move accepted
  applicants to the next pipeline stage. Each employer also has
  a member-visible company profile (description, industry,
  headquarters and https website) that admins and owners can
  edit; there is no public company page. The recruiter portal
  remains unavailable until separately enabled.

- Referrer profile and verification queues: on the referrals
  screen you can now claim your company for review (only the
  domain part of your work email is stored), see your
  verification and company-association status, and signal
  availability when eligible. Administrators can review
  employer and referrer verification queues and record
  decisions. Referrals and the recruiter portal remain
  unavailable until separately enabled.

- Referral messages and outcomes: on the referrals screen,
  participants in an accepted request can now message each other
  (paid referrals remain refused, and neither side is identified
  to the other beyond the conversation itself), and the candidate
  can confirm the outcome — applied, interviewing, offer, hired
  or not progressed — only when it has actually happened.
  Referrals remain unavailable until separately enabled.

- Referrals screen: candidates can request a referral from a verified,
  available referrer using the reference that referrer shared, and see
  requests they sent and received without the other person being
  identified. Referrers can accept, decline or introduce, candidates
  can withdraw, and either side can revoke, which erases the message
  and shared details. Referrals remain unavailable until separately
  enabled.

- Posting editing and candidate search on the employer dashboard:
  draft, rejected and paused postings can have their title,
  description and expiry edited (saving a rejected or paused posting
  returns it to draft for fresh approval, and live postings cannot be
  edited), and a verified employer's team can search candidates who
  agreed to be discoverable, seeing a candidate reference and skill
  match only — no name, photo or contact details. The employer
  dashboard remains unavailable until separately enabled.

- Job postings on the employer dashboard: team members can see their
  employer's postings, create a draft, submit it for approval, and
  approve, reject, pause, resume, expire or return it to draft, with
  publishing still needing a verified employer and a second approver
  who did not submit the posting. The employer dashboard remains
  unavailable until separately enabled.

- Referrer verification: a referrer can claim their company and
  work email for review (only the email domain is kept), and an
  administrator can verify, reject or suspend the claim, with the
  company association verified only when the work email domain
  matches the company domain. Referrals remain unavailable until
  separately enabled.

- Employer team permissions and referral availability: an employer
  admin can list, add, re-role and remove team members, with only an
  owner able to grant, remove or demote the owner role and the last
  owner always protected; a referrer can read their own profile and
  switch their availability on only when their identity and company
  association are verified and they are below the open-request cap,
  and off at any time. Both features remain unavailable until
  separately enabled.

- Recruiter interview scheduling and referral messaging: an employer
  can propose an interview window for a candidate who accepted their
  invitation and only the candidate can confirm or decline it, and
  the two participants of an accepted referral request can message
  each other, with revocation deleting the thread. Both features
  remain unavailable until separately enabled.

- Candidate invitations and talent pipeline: a verified employer can
  invite a candidate who has consented to be discoverable, the
  candidate can accept or decline, the employer can withdraw the
  invitation, and an accepted candidate can move through screening,
  interview, offer, hired or rejected stages, with every step
  audited and no contact details or photos shared. The recruiter
  portal remains unavailable until separately enabled.

- Recruiting analytics and referral outcome tracking: an employer
  team member can see aggregate pipeline-stage counts and the hired
  share for their own employer on the employer dashboard (en/te/hi),
  with an unknown share shown honestly when the pipeline is empty
  and no candidate details included; a candidate can confirm the
  outcome of their own referral request, moving forward only, with
  each update audited. The recruiter portal and referrals remain
  unavailable until separately enabled.

- Employer verification workflow and recruiter notifications:
  an employer owner can request verification review and an
  administrator can decide it from a queue, with every step
  audited; employer owners and admins are notified of the
  decision through a new toggleable notification kind (in-app
  and email switches in settings, en/te/hi). The recruiter
  portal remains unavailable until separately enabled, and no
  identity documents are collected.

- Public guides now carry an editorial status and version in a content
  registry: only published guides are served, and placeholder copy or
  duplicate guide addresses are refused before publishing.

- Application email check on the applications screen: paste an
  application email you received to see what kind of email it looks like
  (application received, assessment, interview invitation, offer,
  rejection, recruiter outreach, job alert or other), any interview,
  offer, rejection, assessment or deadline detected in the wording, and
  the dates and times it mentions. The pasted text is not stored, no
  mailbox is read, and a suggested status changes nothing until you
  approve it on the saved job (en/te/hi).

- Consent registry in Settings: every consent recorded for your account
  (product updates, recruiter discoverability, scheduled discovery,
  notification channels), its current state, and a withdraw control for
  each. Consents that were never recorded are shown as not recorded, and
  mailbox connection is shown as not available (en/te/hi).
- Employer audit history for the flagged-off recruiter portal: employer,
  posting and consent changes now record audit entries in the same
  transaction, with identifiers and state only.

- Mock interview practice on the preparation screen: a deterministic
  ordered session from one of your saved jobs or the general set, with
  written-answer practice-coverage feedback. Answers are not stored
  (en/te/hi).
- Admin AI usage and billing registry (read-only): gateway posture,
  recorded spending cap and data-retention routing, and billing state.
  Nothing can be activated from the page and no charges are made
  (en/te/hi).

- Deterministic job-text similarity and hybrid reranking in the matching
  engine: TF-IDF overlap with shared-term explanation blended at 25%
  under the existing heuristic score; excluded listings are never
  revived by text overlap. No model or provider is used.

- Employer dashboard for the flagged-off recruiter portal: membership-
  scoped employer summary with posting counts by status and no candidate
  details, at the direct `/recruiter` route with an honest unavailable
  state while the portal is off (en/te/hi).
- Test-isolation leaked-state detector (`npm run isolation:check`, run in
  `test:unit`): fails on production-host references, real-looking emails,
  fixed shared temp paths or non-disposable database names in test files,
  and fails closed on a missing scan path.

- Match-evidence panel wording (breakdown, flags, matched/missing
  skills, resume states) is now localized in English, Telugu and Hindi.
- Deterministic evaluation guard for AI-rewritten resume bullets:
  rewrites that invent numbers, dates, entities or unsupported claims
  are rejected in favour of the rules-based wording.

- Failed-release blocking gate (`npm run release:gate`): a release is
  blocked unless the evidence manifest is READY with every item verified
  and both exact-head CI and the dependency/secret audit succeeded;
  missing or malformed evidence blocks too. It creates no tag, release
  or deployment.
- Shared one-line notice state for saved/saving and form-level messages
  across the signed-in screens, replacing 36 ad-hoc live-region
  paragraphs with identical markup and wording.

- Candidate-owned skill study plan on the insights screen: add a skill
  from the missing-skills summary (or type your own), track your own
  planned/learning/done status, target date and note, capped at 50 with
  one entry per skill. No courses or learning material are generated or
  recommended; entries are private, exported with your data and erased
  with your account (en/te/hi).
- Application-link liveness labels on saved leads are now localized
  (en/te/hi) with the same honest wording: a responding link does not
  mean applications are open, not found means stale, and an inconclusive
  check says so.

- Fraud-investigation case tooling tied to moderation: one active
  investigation per moderation case, bounded evidence notes
  (secret-shaped text refused), a recorded decision outcome, close and
  reopen, with every transition audited and an en/te/hi admin UI.
- Candidate-approved status updates from pasted application email text:
  a deterministic classifier suggests a status and only the candidate's
  explicit approval applies it; the pasted text is never stored and no
  mailbox is read.

- Unicode resume PDF export: embedded subset Noto Sans, Noto Sans Telugu
  and Noto Sans Devanagari fonts (regular and bold, SIL OFL 1.1) as
  composite Type0/CIDFontType2 fonts with ToUnicode maps, so Telugu and
  Hindi resume text renders and extracts exactly instead of degrading to
  `?`.
- Source health monitoring: a source with five consecutive real failures
  is suspended for a six-hour cooldown with probe recovery, honest
  `source_suspended` outcomes, structured warning logs and a localized
  job-search status.

- Owner-roadmap traceability evidence for Stages 17–22 in
  `docs/requirements/OWNER-ROADMAP-TRACEABILITY.json`, with honest partial and
  gated states where acceptance, legal approval, provider permission, hosting,
  or a final audit is still outstanding.
- Release process documentation (`docs/operations/RELEASE.md`) covering
  versioning, tags, release candidates, SBOM generation, checksums, evidence
  retention, and rollback.
- `scripts/ci/generate-sbom.mjs`, a tested wrapper around `npm sbom` that
  emits a CycloneDX software bill of materials from the lockfile.
- Automated changelog generation (`scripts/release/generate-changelog.mjs`,
  `npm run release:changelog`): a Keep-a-Changelog draft from Conventional
  Commit subjects (stdin or git range), grouped, de-duplicated, breaking
  changes flagged, fail-closed on empty/unparseable input.
- Automated release-notes generation
  (`scripts/release/generate-release-notes.mjs`, `npm run release:notes`):
  a version/Unreleased changelog section with title, date and traceability
  verification counts, stating NOT READY while gated items remain.
- Consumer contract/breaking-diff gate
  (`scripts/ci/check-openapi-breaking.mjs`, `npm run contract:check`): a
  pure base/head OpenAPI JSON comparison with deterministic sorted findings;
  additive changes pass, breaking changes and invalid input fail closed.
- Release evidence retention manifest
  (`scripts/release/collect-evidence.mjs`, `npm run release:evidence`): a
  deterministic JSON manifest from explicit version/commit/date/CI run/
  artifact inputs (SHA-256 and size per artifact) with traceability counts,
  stating NOT READY while gated items remain.

- Four public resource guides under `/resources` (matching and no
  auto-apply, honest resume tailoring, interview preparation, spotting
  suspicious job listings): canonical sitemap routes, localized
  titles/summaries/chrome (en/te/hi), English article bodies stated as
  such, no claimed author, date or statistic.
- Direct role-variant PDF export
  (`POST /api/resume-builder/variant/export.pdf`): the facts-only job
  variant rendered by the deterministic PDF exporter without applying it
  to the editor first, with a localized download button in the builder.

- Offer decision tracking (9.11): candidate-reported decision status
  (pending/negotiating/accepted/declined), decision deadline with state
  computed on read, private negotiation note and an optional link to the
  candidate's own saved lead on captured offers (migration 0019), with
  en/te/hi offers-panel controls. Nothing is sent to an employer.
- Dedicated SSE/concurrency test suite (19.11,
  `apps/api/src/event-streams.test.ts`): stream framing, reconnect,
  expired/invalid cursors, per-user stream cap and session expiry.

### Changed

- Registration remains disabled pending
  counsel-approved legal text and public URLs, no discovery provider is
  activated by this work, and no server is provisioned or deployed.

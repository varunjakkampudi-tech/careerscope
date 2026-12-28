# Program progress

Current status (2026-12-26): the
[owner roadmap](requirements/OWNER-ROADMAP-TRACEABILITY.json) records
**181/328 verified (55.2%), 134 partial, 12 gated, 1 not-started**
(5.06 Workday, de-scoped). **Stages 1–4 are 50/57**; the seven remaining
items are external gates only — 2.05 registration (legal B-03),
2.06/2.10/2.12/4.11 (native Telugu/Hindi review), 4.06 (native
assistive-technology check) and 4.02 (deploy-time backfill + host-volume
encryption proof). Complete stages: 01 (15/15) and 03 (16/16). The public
landing is at `/`, sign-in at `/sign-in`, registration stays closed, no
provider is activated, and recruiter/referral surfaces stay flagged off.
Exact-head CI run 51768424761 is green on develop `06685ed4` (Quality
gates and Services/integration/browser suites success), closing the
visual-baseline failure on `9052f8f7` (run 51737290903; 96 baselines
regenerated). 7.16 relevance/fairness evaluation and 10.15 hallucination
prevention/evaluation are promoted under delegated acceptance on that
green head (labelled synthetic-corpus limits recorded; no live-provider
claim), taking the inventory to 181/328. The 2026-12-25 16:52 batch
then fixed reproduced defects without further promotion: 16.11 archived
guide no longer resurrects publicly on archived-to-draft
(snapshot_withdrawn, migration 0041); 12.14/12.15 email event signals
complete for runner-up events and deduplicated, 12.17 gap text
corrected; 10.14 AI reservation settle/refund symmetric and leak-free,
12.06 decision notifications enqueued inside the decision transaction;
stage 6-7 shared-tenant suffix trust, BGV/UPI/kit scam signals,
tokenizer/skill aliases (R, C, C++, C#, ASP.NET, underscore compounds),
multi-city and remote-restriction location grading, and one-sided
compensation totals. Exact-head CI on that batch head `6edbe4d4` (run 51788706449) failed Quality gates on stale release-report count pins;
the pin fix `f04d7a93` then failed Quality gates on file-audit manifest
formatting. The 2026-12-25 20:52 batch fixed the formatting and three
reproduced defects without promotion: a scam warning joined by "and"
no longer launders a fee/bank/chat demand (6.08), provider title
pre-filter folds Front-End/Full Stack/Machine Learning compounds so
matching jobs are not silently dropped (8.01), and a completed referral
thread no longer offers a send form the API always rejects (14.06).
Exact-head CI on the 20:52 head `2eb45b97` (run 51809788196) and on the 2026-12-26 00:52 head `b6a48fa1` (run 51838273776) is green (Quality gates and Services/integration/browser suites success, Production image build skipped). Main sync remains blocked: PR #226 is dirty because main squash `2de212db` is not an ancestor of develop; resolution needs an owner/browser git push of the merge record or an approved chunked snapshot. The 2026-12-26 04:52 batch fixed reproduced defects without promotion: recruiter posting expires_at enforcement in core and API routes (13.06/13.07), Gmail Sender/duplicate-From trust (12.12), durable anti-invention in ai-evaluation (10.07), scheduled-checks env narrowing plus release total pins at 328 (19.18/22.15 sibling), and CMS editor form preservation (16.11). The 2026-12-26 08:52 batch pushed the 04:52 batch to develop (snapshot split after an HTTP 413 on the 20-file payload; heads `ad3b3e90` then `7ca13fcb`) and fixed further reproduced defects without promotion: employer-domain/suspicious-URL trust hardening (6.03/6.07), referral directory search debounce (14.04), work-authorisation, exclusion/timezone and city-level location-fit siblings (7.05), anti-invention noun-binding (10.07), and CMS in-flight-save keystroke preservation (16.11). Exact-head CI
on the 08:52+12:52 head `33e5cf22` is green (run 51924028992: Quality
gates and Services/integration/browser suites success, Production
image build skipped; Pages build/deploy run 51924028995 success). The
2026-12-26 16:52 batch fixed further reproduced defects without
promotion: Darwinbox `.com` and Zoho Recruit `.eu` tenant suffixes no
longer read as one employer domain across tenants, and bare vendor
marketing hosts no longer excuse an email display mismatch
(6.03/6.07); a known home city narrows timezone eligibility to that
city's offset range instead of the whole multi-zone country range,
scoring version deterministic-v6/weights-v6 with weights unchanged
(7.05); the rewrite guardrail now judges range direction, subject
value swaps, HR/MS/5G/M/Mb case conflations, preceding-noun
laundering and pound weight versus GBP (10.07); and the referral
directory renders loading and error states in en/te/hi instead of a
silent blank section (14.04). Exact-head CI on the 16:52 head
`43a5a6dd` is green (run 51960036689: Quality gates and
Services/integration/browser suites success, Production image build
skipped; Pages build/deploy run 51960036697 success). The
2026-12-26 20:52 batch fixed further reproduced defects without
promotion: multiplier and ordinal rewrite claims now bind to their
subject and occurrence, so swapped, transferred and duplicated
claims reject while same-subject restatement stays acceptable
(10.07); a known home state/province narrows timezone eligibility
to that subdivision's offset range with city precedence, and a bare
state/province name resolves its country, scoring version
deterministic-v7/weights-v7 with weights unchanged (7.05); and
referral directory, profile and thread load errors carry a retry
control, with a visible updating indicator and refresh-error
labelling over previous directory results in en/te/hi (14.04).
Exact-head CI on the 20:52 head `e7db996e` is green (run
51988216066: Quality gates and Services/integration/browser suites
success, Production image build skipped). The 2026-12-27 00:52 batch
fixed further reproduced defects without promotion: subdivision
timezone narrowing extends to Mexico, Brazil and Indonesia
state/province names with collision exclusions, scoring version
deterministic-v8/weights-v8 with weights unchanged (7.05); percent
and currency rewrite claims now bind to their subject and occurrence
like multiplier/ordinal claims, including bound, coordinated,
elliptical and range forms (10.07); and the referral directory panel
has server-rendered component tests for its success, refresh-error,
retrying, load-error and empty states, with stale directory copy
corrected in en/te/hi (14.04). That batch landed on develop in the
2026-12-27 12:52 batch as snapshot parts `5507d8b6`, `ece4686d` and
`c6894b21` after the earlier push attempts timed out without landing.
The 12:52 batch fixed further reproduced defects without promotion:
dropping a bound (`up to 40%`, `nearly 100 users`) no longer
launders into an exact percent, currency or plain-count claim,
unlisted bound synonyms parse as bounds, and a date-position year
no longer supports a counted noun (10.07); the search
showing-results region announces the visible page range and
keyboard paging keeps focus on the page status (5.14); and long
domains in referral rows, profile metadata and job trust evidence
wrap instead of overflowing or clipping on narrow viewports
(8.11/14.04). That batch landed on develop in the 2026-12-27 16:52
batch as snapshot parts `ca5a4497` and `f3af5eb4`; main CI on the
promoted tree `8a58011c` is green (run 52085349745). The 16:52 batch
fixed further reproduced defects without promotion: bare
payroll/onboarding wording no longer excuses an upfront bank/OTP
demand and after-offer timing never excuses an OTP, a fee warning no
longer launders a deposit demand after a colon, concession or waiver,
and honest gift-card/interview warnings stay unflagged (6.08); an
explicit junior/intern title marker wins over a senior role noun, so
a junior architect posting no longer scores a junior candidate 0
(7.05); and public pages gain the catalogue skip link to
`#main-content`, with long email/device strings wrapping in Settings
and Admin (4.06/8.11). The 2026-12-27 19:04 Lever batch fixed reproduced
provider defects without promotion or activation: a board shifting between
pages no longer yields a posting twice, a blank primary location no longer
shadows `allLocations` and every stated city is kept, unsafe or
credential-bearing hosted/apply links fall back to the canonical Lever
address instead of discarding the posting, negative/non-finite salary bounds
are dropped while an explicit zero stays, section headings are escaped, and
the workplace type is trimmed (5.04). Lever stays partial and disabled:
permitted use B-06 is unchanged and no live provider claim is made.
Exact-head CI on the 16:52 develop head `7c5a0d44` is green (run
52107443523; the superseded 12:52-head run 52104595117 was cancelled),
and that proven tree was promoted to main in the 2026-12-27 20:52 batch
as snapshot parts `229cf20b` and `9df70180`. The 20:52 batch fixed
further reproduced defects without promotion: unstorable text (NUL or a
lone surrogate) in moderation, investigation, privacy, candidate-claim
and content free-text fields is refused at parse time with 400 instead
of failing the write as a 500, a saved-search rename or content slug
create losing the unique-index race answers the same 409 as its
pre-check, and a privacy decision carrying a profile patch or erasure
confirmation that does not match the request type is refused with 409
instead of silently ignoring the field while completing (16.11/16.12);
every `aria-modal` dialog now traps focus through one shared hook, so
the legal-acceptance dialog and command palette cycle Tab inside, pull
escaped focus back and restore the trigger, with Escape closing only
the palette and interview drawer, never the blocking legal dialog
(2.11/4.06/17.07); and month abbreviation and full name restate the
same date in the rewrite guardrail (`Jan` supports `January` and the
reverse), while a different month still rejects as an invented date
(10.07). The 2026-12-28 00:52 batch fixed further reproduced defects
without promotion: recovery-email verification stores the address
inside the code-consume transaction, so a refused or failed store
answers 409/503 with the code still usable instead of burning it
(2.17); API error detail is localised in Telugu/Hindi at the
component sites that previously rendered the English client message,
with catalogue messages for every known conflict code (native review
of the new strings outstanding); the public header navigation
landmark is labelled from the catalogue like the footer navigation
(4.06); and the Ashby, Workable and Greenhouse adapters received the
Lever hardening classes — duplicate postings, blank fields shadowing
readable alternatives, unsafe or credential-bearing links, negative
salary bounds and non-string payload fields — while every provider
stays disabled under the permitted-use gate (5.03/5.05). Exact-head
CI on the 20:52 develop head `573ce9d2` (run 52136599131) and on the
00:52 develop head `e56aef77` (run 52163168701) both failed the
browser, axe, keyboard and responsive step; the `e56aef77` annotation
shows the search-export error assertion timing out because the
localised error detail now reads "The service is temporarily
unavailable." where the browser check still expected the previous
client wording. Exact-head CI on the promoted main head `9df70180`
is green (run 52130900917; Quality gates and
Services/integration/browser suites success, Production image build
skipped). The 2026-12-28 04:52 batch fixed that browser failure
without promotion or weakening any check: every browser assertion
that still expected the previous English client wording at a
localised error-detail site (search export and cancel, save job,
profile-photo upload, malformed and unknown deep links) now asserts
the exact catalogue wording the interface renders, the generic 404
catalogue message no longer names the account-security screen on
unrelated surfaces (Telugu/Hindi strings machine-drafted, native
review outstanding), and a unit test pins the exact English detail
strings so wording drift fails before the browser suite. Counts are
unchanged pending exact-head green CI on the fixed develop head; no
main sync was attempted. A same-class adapter sweep then found Lever,
Recruitee and SmartRecruiters had never received the shared
malformed-payload guards: non-string board fields discarded readable
postings, a string `allLocations` spread per letter, numeric salary
currency leaked into the raw job, and Recruitee/SmartRecruiters passed
`javascript:` source links and credential-bearing apply links through
unchanged, with unescaped SmartRecruiters section headings, blank or
impossible dates shadowing readable ones, blank titles accepted and no
paging dedupe. All three now use the shared guards (providers stay
disabled under B-06; no live claim), with regression tests reproduced
failing first. Exact-head CI on the 04:52 develop head `a6386ca1`
(run 52191937640) then failed the browser step again, late in the step
(about 34 minutes, against about 37 minutes for the green main run)
with only the generic exit-code annotation, so the failing assertion
is not identifiable from annotations and job logs need authenticated
access; Quality gates passed and the Production image build was
skipped as usual. The 2026-12-28 08:52 batch therefore adds the same
CI error annotation to the visual-fonts provisioning script (the one
part of the browser step that could fail silently), so the next run
names its failure, and lands the completed admin-console work without
promotion: an admin-only aggregate analytics CSV export (grouped
counts only, no personal rows, formula-neutralised cells, tighter
export rate limit), an audit-log action filter that only sends values
the API schema accepts, and the signed-in admin's permission list,
with English/Telugu/Hindi catalogue strings (Telugu/Hindi
machine-drafted, native review outstanding). Counts are unchanged
pending exact-head green CI; no main sync was attempted. The same
batch fixed three further reproduced defects without promotion: a mock
interview session with four matched skills no longer truncates every
honest gap question away (matched and missing evidence each reserve
slots, 11.10); the deterministic bullet rewrite no longer strips the
subject from copula/auxiliary openers such as "I am a frontend
engineer…" (10.07); and the undotted "aspnet" spelling now gets the
same .NET similarity bridge as "ASP.NET" (7.14). Exact-head CI on
that develop head `2ebb9644` (run 52219865073) passed Quality gates
but failed the browser step again at about 34 minutes with only the
generic exit-code annotation, matching the `a6386ca1` failure, so the
failing phase is still unnamed and job logs need authenticated access.
The browser phases now run through `scripts/ci/run-ui-checks.mjs`,
which runs the same commands in the same order and annotates the
failing phase with its exit code or signal, so the next run localises
the failure even without log access. No check is changed or weakened,
counts are unchanged, and no main sync was attempted. Exact-head CI
on that develop head `d99060ee` (run 52229439062) then failed Quality
gates for a named reason: the traceability checker only read
package.json script text, so `scripts/tests/check-ui.ts` behind the
new phase runner read as unrun (PS-01 to PS-10, Foundations 1.05/1.12
and the requirement inventory). The 2026-12-28 12:52 batch teaches
the checker to follow `scripts/ci/run-*.mjs` runners that actually
spawn a child process, counting only quoted path literals outside
comments, so a checker merely mentioning a test path still cannot
launder it into CI evidence. The same batch fixes mock-review
negation laundering (11.10): "no example and no result" no longer
counts as covering either section, in the shared mention check used
by the mock, preparation and system-design reviewers, while
affirming ("not only …") and later unnegated mentions still count.
The same batch binds demanded-skill negation and softeners to their
own comma clause (7.02): "React is not required, Node.js and
TypeScript are essential" no longer deletes the essential skills,
"React is essential, GraphQL is a plus" no longer demotes React,
optional/not-essential asks demote instead of counting as required,
and isn't-required/don't-need/no-need-to-know forms drop; a plain
skill list still shares its softener. Common first-person action
verbs (implemented, created, designed, coordinated) now count as
STAR Action and mock-example evidence (11.08/11.10). Counts are
unchanged pending exact-head green CI; no main sync was attempted.
Exact-head CI on that develop head `d439ddc7` (run 52269298191) then
failed the browser step inside visual-regression: check-ui and
ensure-visual-fonts passed, visual-regression started, and neither the
wrapper's nor the phase's own failure annotation survived, matching a
host kill of the whole step rather than an assertion failure. The
2026-12-28 16:52 batch runs visual regression as four sequential
shards through the existing VISUAL_SHARD mechanism (interleaved, every
screen covered exactly once, all shards run, per-shard reports), so no
single Node and Chromium lifetime spans all ~1,020 screens; no
assertion, baseline or threshold changes. The same batch closes the
queued negation-scope findings at a shared clause-scoped mention check
in the matching package: similarity no longer counts explicitly
negated skills as shared terms (7.14/7.15, "No React required. We do
not use TypeScript." shares nothing with a React/TypeScript
candidate), industry extraction ignores negated industries (7.06,
"not a fintech company" classifies nothing, a contrast clause keeps
only the affirmed industry), and entry-programme management titles
name the audience rather than the rung ("Internship Program Manager"
is not intern, "Head of Internship Program" is principal). Sibling
extractors (education requirement, work mode, employment type, years)
were swept and already bind negation correctly. Counts are unchanged
pending exact-head green CI; no main sync was attempted.
7.03 experience matching and 7.04 education
eligibility are promoted under delegated acceptance (labelled synthetic
corpus limit recorded, as for 7.08). 7.06 industry fit stays partial:
native review of its strings is outstanding and was not waived. The
2026-12-25 batch audited 7.14/7.15/7.16, 10.15, 11.10/11.11,
8.11/9.10/9.14 and 22.10/22.12/22.15, fixed real defects in similarity
synonym bridging, the rewrite guardrail, voice dictation joining,
job-card touch targets and the interview-reminder deep link, and
corrected stale current-status documentation. The other audited items keep
named external limits (native review, real device, live email,
conditional semantic route, model-generated mock/coaching scope). The
isolated VM deployment live-verified 2026-12-22 runs an earlier revision,
and no release candidate has been cut. Next-promotion evidence requirements are
in [PROMOTION-EVIDENCE-PACK](readiness/PROMOTION-EVIDENCE-PACK.md).
Everything below this header is the historical batch log; counts and
server/landing statements in older entries describe their own checkpoint
and are superseded by this header where they conflict.

A stage is complete only when its gate in [GAP-MATRIX](GAP-MATRIX.md) is
met, its tests are recorded in [TEST-MATRIX](TEST-MATRIX.md), and every
blocker that affects it is listed in [BLOCKERS](BLOCKERS.md).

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

## Batch 33 promotion + Batch 34 (2026-12-21, CI #1217 green)

Verified **154/328 (47.0%) → 156/328 (47.6%)**; partial 146 → 144, gated 12,
not-started 16. Stages 1–4 unchanged 50/57 (87.7%).
Deployment-readiness estimate **~81% → ~82%** (estimate). Full detail in
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

- Promoted on exact-head CI #1217 green (remote develop b0daab2, Batch 33
  tree, Quality + Services): **9.08** full-pipeline CSV export (`scope=all`
  includes saved and archived owner leads; candidate-reported fields stay
  labelled as candidate-reported in the export) and **7.08**
  required/preferred extraction evaluation (hand-labelled synthetic corpus
  only; live representative-posting quality remains unmeasured while
  providers are gated, B-06). Owner acceptance outstanding for both.
- Batch 34: dedicated withdrawal confirmation/reason flow (9.07 — selecting
  Withdrawn opens a localized en/te/hi confirmation stating CareerScope
  records the withdrawal only and does not notify the employer;
  candidate-reported reason category plus optional note is required on
  entering withdrawn, stored on the lead and in history under migration
  0020, shown in the editor/history and exported in CSV labelled
  candidate-reported; leaving withdrawn clears it) and relevance/fairness
  evaluation (7.16 — hand-labelled synthetic corpus across three candidate
  crafts with ranking AUC, precision@5 and score-separation regression
  floors, plus identity-invariance checks: name/pronoun/age resume text and
  employer name cannot move a score, and candidate context carries
  education level only; synthetic floors are not live relevance or
  subgroup-fairness proof while providers are gated, B-06). Both stay
  partial pending exact-head CI; legal/deployment paused by owner,
  registration closed.

## Batch 35 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 144, gated 12,
not-started 16. No promotion this batch: Batch 34 items (9.07/7.16) and
Batch 35 items (16.08/12.16) all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 35: fraud-investigation case tooling tied to moderation (16.08 —
  a moderator opens one active investigation per moderation case, adds
  bounded evidence notes with secret-shaped text refused and never copied
  into audit metadata or shown to reporter/subject, records a decision
  outcome requiring evidence, closes or reopens; every write audited in
  the same transaction reusing moderation RBAC; an investigation alone
  never hides a subject; staff references null out on erasure and
  evidence stays out of a reporter's export; admin API + /admin UI
  en/te/hi, migration 0021) and candidate-approved status updates via
  paste (12.16 — candidate pastes application email text on the lead
  detail, a deterministic classifier proposes
  applied/interviewing/offer/rejected with confidence and matched
  signals, only explicit approval moves the lead with history labelled
  candidate-approved-from-pasted-text, rejection/stale/unclear never
  move it; pasted text never stored, only classification, signals, hash
  and length, exported with the owner's data and deleted with the lead;
  no mailbox read, no auto-apply; en/te/hi). Cross-project check:
  canonical/SEO untouched, neutral filenames, no demo/AI-disclosure
  production wording, SVG icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 36 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 144, gated 12,
not-started 16. No promotion this batch: Batch 35 items (16.08/12.16)
and Batch 36 items (15.11/6.06) all stay partial pending exact-head CI
and owner acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 36: candidate-owned skill study plan (15.11 — from the existing
  missing-skill summary on /insights the candidate adds a skill to their
  own plan, or types their own, and tracks planned/learning/done status,
  an optional target date and their own note; owner-scoped CRUD API,
  one entry per skill case-insensitive, cap 50 enforced in the insert,
  migration 0022, included in the DSAR export and erased with the
  account, en/te/hi; no learning-path content, course or resource is
  generated, recommended or stored — that content remains unbuilt and
  is never fabricated) and localized application-link liveness labels
  (6.06 — the saved-lead link-check title, live/stale/unknown/not-checked
  wording and checked-at label move from hard-coded English into the
  en/te/hi catalogue with the honest limits preserved: live means only
  that the link responded and applications may still be closed, stale
  means not found, unknown means the check could not confirm;
  localization baseline for saved-leads lowered 81 → 80). Cross-project
  check: canonical/SEO untouched, neutral filenames, no demo/AI-disclosure
  production wording, SVG icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 37 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 144, gated 12,
not-started 16. No promotion this batch: Batch 34 (9.07/7.16), Batch 35
(16.08/12.16), Batch 36 (15.11/6.06) and Batch 37 (17.12/21.10) items
all stay partial pending exact-head CI and owner acceptance.
Deployment-readiness estimate unchanged **~82%** (estimate).

- Batch 37: shared one-line notice state (17.12 — `NoticeState` in
  ui-states.tsx owns the element/role decision for saved/saving and
  form-level notices; 36 bare `<p role="alert|status">` sites migrated
  with markup, copy, class and live-region behaviour unchanged, bare
  count 83 → 47 pinned shrink-only by design-system-doc test; remaining
  sites are multiline, contain controls/children, or are route states)
  and failed-release blocking gate (21.10 — `npm run release:gate`
  evaluates a release-evidence manifest plus explicit exact-head CI and
  audit conclusions and blocks, exit 1, on NOT READY evidence,
  gated/unverified items, no artifacts, non-success CI/audit, or
  version/commit mismatch; missing/malformed input also blocks; creates
  no tag, Release or deployment, and hosted workflow wiring remains a
  separate owner-authorized step). Cross-project check: canonical/SEO
  untouched, neutral filenames, no demo/AI-disclosure production
  wording, SVG icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 38 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 144, gated 12,
not-started 16. No promotion this batch: Batch 34 (9.07/7.16), Batch 35
(16.08/12.16), Batch 36 (15.11/6.06), Batch 37 (17.12/21.10) and
Batch 38 (10.15/17.13) items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 38: AI hallucination evaluation harness (10.15 — deterministic
  evaluator rejects rewrites inventing numbers, dates, contact details,
  links, named entities/technologies or unsupported claims; 20-case
  hand-labelled synthetic golden set, rejection recall and acceptance
  precision 1.0 locally; wired into bullet-rewrite acceptance with
  deterministic fallback; no live AI output evaluated, gateway stays
  disabled, candidate review still required) and localized
  match-evidence chrome (17.13 — label, breakdown, flags, matched/missing
  skills, resume states and how-matching-works link en/te/hi, 12 keys;
  hard-coded-string baseline 307 → 299; dimension labels/reasons still
  English engine data, te/hi not native-reviewed). Cross-project check:
  canonical/SEO untouched, neutral filenames, no demo/AI-disclosure
  production wording, SVG icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 39 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 145, gated 12,
not-started 15 (13.04 moved not-started → partial; no promotion).
Batch 34 (9.07/7.16), Batch 35 (16.08/12.16), Batch 36 (15.11/6.06),
Batch 37 (17.12/21.10), Batch 38 (10.15/17.13) and Batch 39
(13.04/19.20) items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 39: recruiter dashboard (13.04 — `GET /api/recruiter/dashboard`
  refuses 403 before any dashboard query while the portal flag is off;
  when enabled, membership-scoped employers only, at most 100, with
  verification status, team role and posting counts by the schema
  statuses draft/pending_approval/published/paused/expired/rejected;
  no candidate/contact/photo data; direct-only `/recruiter` route with
  no navigation entry while gated, honest unavailable state on 403,
  employer cards/counts when available, en/te/hi, te/hi not
  native-reviewed) and test-isolation leaked-state detector (19.20 —
  `npm run isolation:check`, run at the end of `test:unit`; scans test
  files for the production host, real-looking emails, fixed shared
  `/tmp` paths and non-disposable database names, fail-closed on a
  missing path or empty scan, narrow reasoned allowlist for
  parser/canonical/config fixtures; static detector only, not a full
  runtime isolation proof). Cross-project check: canonical/SEO
  untouched, neutral filenames, no production wording disclosures,
  SVG icons only. Legal/deployment paused by owner, registration
  closed, recruiter portal flagged off.

## Batch 40 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 147, gated 12,
not-started 13 (7.14/7.15 moved not-started → partial; no promotion).
Batches 34-40 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 40: deterministic text similarity (7.14 — TF-IDF cosine
  `tfidf-v1` over normalized candidate/job text, explicit engineering
  synonyms, corpus-IDF boilerplate down-weighting, shared-term
  explanation, synthetic same-craft evaluation; lexical overlap only,
  not embeddings or AI, no provider activated, no vectors stored,
  live quality unmeasured under B-06) and hybrid ranking (7.15 —
  `hybridRank` blends the nine-dimension heuristic 75% with similarity
  25%, deterministic ties, clamped inputs, excluded listings never
  revived; exported and evaluated but not yet wired into stored search
  ordering or UI). Cross-project check: canonical/SEO untouched,
  neutral filenames, no production wording disclosures, SVG icons
  only. Legal/deployment paused by owner, registration closed.

## Batch 41 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 149, gated 12,
not-started 11 (11.10/16.17 moved not-started → partial; no promotion).
Batches 34-41 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 41: mock interview practice (11.10 — deterministic ordered
  session of at most 6 questions from the candidate's own saved posting
  or the generic catalogue, guidance and suggested minutes, written
  answers reviewed for structure/example/result signals as bounded
  practice coverage, never an employer prediction; owner-scoped API,
  foreign lead 404, unknown/duplicate answers 400, answers reviewed in
  memory and never stored, preparation-panel UI en/te/hi) and admin AI
  usage/billing registry (16.17 — read-only gateway posture from
  configuration, provider/model identifiers only when configured,
  credential boolean only, recorded US$1 hard cap and
  zero-data-retention routing, in-process ledger or explicit null,
  billing not configured with no charges; admin RBAC via
  analytics:read, /admin UI en/te/hi). Explicitly no model call: the
  gateway stays disabled, no provider activated, no paid call, and an
  AI-generated mock interview remains gated. Cross-project check:
  canonical/SEO untouched, neutral filenames, production wording in UI,
  SVG/Lucide icons only. Legal/deployment paused by owner, registration
  closed.

## Batch 42 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 149, gated 12,
not-started 11 (12.17/13.16 were already partial; no promotion).
Batches 34-42 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 42: consent registry (12.17 — `GET /api/account/consents`
  aggregates the owner's stored states only: latest marketing-consent
  event with version, recruiter discoverability, scheduled-discovery
  opt-in, saved notification channel switches; each entry names the
  existing endpoint that revokes it and whether revocation is available
  now, absent records are `not_recorded` never inferred from defaults,
  mailbox integration is `not_available` because no such consent exists,
  deletion points to the existing erasure-request route; Settings panel
  en/te/hi with withdraw controls wired to those endpoints) and employer
  audit history (13.16 — `audit_logs` writes on employer create, posting
  create, posting action and candidate consent update, each in the same
  transaction as the change, metadata identifiers/state only with no
  candidate contact/photo, posting text or employer name/domain, actor
  role re-read from the database; flag-off still 403 before any database
  or audit touch). Honest limits: no mailbox consent flow, recruiter
  withdrawal unavailable while the portal flag is off, deletion stays an
  admin-reviewed erasure request, no employer-facing audit-history UI,
  referral routes not audited. Cross-project check: canonical/SEO
  untouched, neutral filenames, production wording in UI, SVG/Lucide
  icons only. Legal/deployment paused by owner, registration closed.

## Batch 43 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 151, gated 12,
not-started 9 (12.14/12.15 moved not-started → partial; no promotion).
Batches 34-43 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 43: application email classification (12.14 —
  `POST /api/account/email-classification` classifies application email
  text the candidate pastes (10-8000 chars) with a deterministic phrase
  table building on the 12.16 pasted-status classifier: application
  received, assessment, interview invitation, offer, rejection,
  recruiter outreach, job alert or other, with confidence and matched
  signal ids; unclear or tied wording is `other` with `needsReview`,
  never a guess) and interview/rejection/offer detection (12.15 —
  detected interview/offer/rejection/assessment/deadline events with
  per-event confidence (a single weak phrase raises no event), explicit
  dates (ISO, day/month/year, month-name; impossible dates dropped,
  never reinterpreted), times, link host names only (paths/tokens
  dropped), action-required and deadline flags, and a suggested lead
  status that changes nothing until the candidate approves it on the
  lead through the 12.16 proposal flow). Applications-screen panel
  en/te/hi (te/hi not native-reviewed). Honest limits: no mailbox is
  read (Gmail/Outlook integration and any review queue over a real
  mailbox remain unbuilt, 12.12/12.13 gated), the pasted text and the
  result are never stored so there is nothing to export or erase,
  English phrase table only, and detection quality on real employer
  email is unmeasured. Cross-project check: canonical/SEO untouched,
  neutral filenames, production wording in UI, SVG/Lucide icons only.
  Legal/deployment paused by owner, registration closed.

## Batch 44 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 152, gated 12,
not-started 8 (16.11 moved not-started → partial; 13.10 stays partial;
no promotion). Batches 34-44 items all stay partial pending exact-head
CI and owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 44: recruiter candidate matching (13.10 — deterministic
  consent-gated ranking in `packages/core/src/recruiter.ts`:
  required-skill coverage 80% + preferred 20% with matched/missing
  explanation; only discoverable, non-withdrawn consent is ranked; the
  input type carries no name, photo, contact or age, so identity cannot
  affect the order; no required skills stated returns an empty result,
  never an invented ranking. `POST /api/recruiter/candidates/match`
  refuses 403 while the portal flag is off, before any database touch;
  when on, a verified employer team member with `candidates:search` is
  required and skills are read from the candidate's own profile
  preferences only) and content registry (16.11 — slug/version/status
  per public guide, draft → in_review → published → archived editorial
  transitions, only published entries served, validation refuses
  placeholder copy, duplicate slugs and missing metadata). Honest
  limits: recruiter portal flagged off, registration closed (B-03), no
  live candidate pool or launch bias/privacy review; no
  database-backed editor, scheduling, per-entry author or admin UI —
  publishing still means a reviewed code change. Cross-project check:
  canonical/SEO untouched, neutral filenames, production wording, no
  name in UI. Legal/deployment paused by owner, registration closed.

## Batch 45 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (16.06 and 12.06 moved not-started → partial; no
promotion). Batches 34-45 items all stay partial pending exact-head
CI and owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 45: employer verification (16.06 —
  `POST /api/recruiter/employers/:id/verification-request` for the
  employer owner (`employer:manage`) moves unverified/rejected/
  suspended → pending, illegal states 409, audited
  `employer.verification.request` in the same transaction;
  `GET /api/admin/employers?status=` queue and
  `POST /api/admin/employers/:id/verification` decision
  (verified/rejected/suspended) behind the new admin permissions
  `employers:read`/`employers:decide`, transition-validated
  (pending → verified/rejected, verified → suspended), row locked
  `FOR UPDATE`, audited `employer.verification.decision` in the same
  transaction. Every route refuses 403 while the portal flag is off,
  before any database touch) and recruiter notifications (12.06 —
  new `recruiter` notification kind with fixed `recruiter_update`
  copy in en/te/hi, toggleable in-app (default on) / email (default
  off) preference columns via migration
  `0023_recruiter_notifications`, kind check constraint updated,
  preferences API, settings toggle and consent-registry switches in
  en/te/hi, feed label in en/te/hi. The admin verification decision
  notifies the employer's owners and admins through
  `enqueueNotification` after the decision commits, so preferences,
  quiet hours and digest holding resolve in the spine; payload is
  the employer identifier only and the dedupe key is per employer
  and decision). Honest limits: no identity documents are collected
  or stored and the admin decision is on the claimed name/domain
  only — no document or domain-control proof; recruiter portal
  flagged off and registration closed (B-03), so no producer is
  reachable in production; a notification enqueue failure after
  commit is logged and does not roll back the audited decision, with
  no producer retry; a repeated same decision in a later cycle does
  not notify again (dedupe key); posting approve/reject does not
  notify yet; te/hi copy is not native-reviewed. Cross-project
  check: canonical/SEO untouched, neutral filenames, production
  wording, no name in UI, SVG/Lucide icons only. Legal/deployment
  paused by owner, registration closed.

## Batch 46 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.14 and 14.09 stay partial; no promotion).
Batches 34-46 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 46: recruiting analytics (13.14 —
  `GET /api/recruiter/analytics?employerId=` refuses 403 while the
  recruiter portal flag is off, before any database query; when
  enabled only an employer member with `candidates:search`
  (recruiter and above; viewer/non-member 403 before the pipeline
  query) reads aggregate pipeline-stage counts over that
  employer's own `recruiter_invitations` rows through core
  `recruitingAnalytics`, only `pipeline_stage` selected — no
  candidate identity, contact or photo data — and `hireRate` is
  `null` for an empty pipeline, never 0%. The `/recruiter`
  dashboard shows the same summary per employer in en/te/hi for
  recruiter-and-above roles, with a typed client parser and
  preview refusing it like the dashboard) and referral outcome
  tracking (14.09 — `POST /api/referrals/requests/:id/outcome`
  refuses 403 while the referrals flag is off, before any
  database touch; only the candidate who owns the request may
  confirm an outcome, explicitly with `confirmed: true`
  (`unknown` is not writable, nothing inferred from silence), the
  referrer and everyone else get a plain 404; outcomes move
  forward only through applied/interviewing/offer/hired/
  not_progressed, hired and not_progressed terminal, only while
  the request is accepted, introduced or completed, illegal
  moves 409, row locked `FOR UPDATE`, and a
  `referral.outcome.update` audit entry with state only commits
  in the same transaction). OpenAPI and API-SURFACE document both
  routes. Honest limits: recruiter portal and referrals flagged
  off and registration closed (B-03), so neither route is
  reachable in production; no invitation-creation route exists
  yet, so pipeline rows cannot be produced through the API and
  analytics would read an empty pipeline; there is no referral
  outcome UI yet; te/hi copy is not native-reviewed.
  Cross-project check: canonical/SEO untouched (no public route
  or metadata change), neutral filenames, production wording, no
  name in UI, SVG/Lucide icons only. Legal/deployment paused by
  owner, registration closed.

## Batch 47 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.11 and 13.12 stay partial; no promotion).
Batches 34-47 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 47: invitation lifecycle (13.11 —
  `POST /api/recruiter/invitations` refuses 403 while the recruiter
  portal flag is off, before any database touch; when enabled only
  a verified employer's team member with `candidates:search` may
  invite a candidate whose recorded consent is discoverable and
  not withdrawn, a non-consenting or unknown candidate is one plain
  404, self-invite is 400, an existing employer/candidate pair is
  409 including the unique-index race, and the new invitation
  starts `sent` at stage `invited`, rate-limited and audited
  `recruiter.invitation.create` in the same transaction.
  `POST /api/recruiter/invitations/:id/decision` is candidate-owner
  only, the employer and everyone else get a plain 404; accept
  moves the pipeline `invited → screening`, decline moves it to
  `withdrawn`, transition-validated and audited
  `recruiter.invitation.decision`.
  `POST /api/recruiter/invitations/:id/withdraw` lets an employer
  member with `candidates:search` withdraw a `sent` or `accepted`
  invitation with the stage moving to `withdrawn`, audited
  `recruiter.invitation.withdraw`) and talent pipeline (13.12 —
  `POST /api/recruiter/invitations/:id/pipeline` moves an
  `accepted` invitation through screening/interview/offer/hired/
  rejected with no skipped stages, `sourced`/`invited`/`withdrawn`
  not settable there, illegal moves 409, row locked `FOR UPDATE`,
  audited `recruiter.invitation.pipeline` in the same transaction;
  audit metadata is identifiers and state only throughout). This
  supersedes the Batch 46 note that no invitation-creation route
  existed, so pipeline rows can now be produced through the API
  when the portal is enabled and recruiting analytics (13.14) can
  read them. OpenAPI and API-SURFACE document all four routes.
  Honest limits: recruiter portal flagged off and registration
  closed (B-03), so none of these routes is reachable in
  production; there is no messaging transport (13.11 messaging
  still missing), no invitation or pipeline UI yet, and no
  candidate contact or photo data is selected or returned.
  Cross-project check: canonical/SEO untouched (no public route
  or metadata change), neutral filenames, production wording, no
  name in UI, SVG/Lucide icons only. Legal/deployment paused by
  owner, registration closed.

## Batch 48 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.13 and 14.06 stay partial; no promotion).
Batches 34-48 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 48: recruiter interview scheduling (13.13 —
  migration `0024_recruiter_scheduling_referral_messages` adds
  `recruiter_interview_schedules`; `POST
/api/recruiter/invitations/:id/schedule` refuses 403 while the
  portal flag is off before any database touch, and when enabled a
  verified employer's team member with `candidates:search` proposes
  a future window of up to 8 hours with a valid time zone only for
  an accepted invitation in screening/interview, at most 10 open
  proposals, participant-only details never in audit metadata,
  audited `recruiter.schedule.propose` in the same transaction;
  participant-only list, others plain 404; only the candidate
  confirms or declines, candidate or employer member cancels,
  terminal/already-started 409, audited
  `recruiter.schedule.decision`) and referral messaging (14.06 —
  `referral_messages`; participant-only write after acceptance with
  consent from both sides, paid-referral wording refused, thread
  capped at 200, body never in audit metadata; participant-only
  read while accepted/introduced/completed; revocation deletes the
  whole thread in the same transaction; privacy export includes
  messages the owner sent and schedules proposed to the owner as
  candidate). OpenAPI and API-SURFACE document all five routes.
  Honest limits: recruiter portal/referrals flagged off and
  registration closed (B-03), so no route is production-reachable;
  no calendar invite is sent, no scheduling or messaging UI yet,
  and recruiter messaging (13.11) still has no transport.
  Cross-project check: canonical/SEO untouched (no public route
  or metadata change), neutral filenames, production wording, no
  name in UI, SVG/Lucide icons only. Legal/deployment paused by
  owner, registration closed.

## Batch 49 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.15 and 14.03 stay partial; no promotion).
Batches 34-49 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 49: team permissions management (13.15 —
  `GET/POST /api/recruiter/employers/:id/members` and
  `PATCH/DELETE /api/recruiter/employers/:id/members/:userId`
  refuse 403 while the portal flag is off before any database
  touch; when enabled a team member with `team:manage` (admin
  and above) lists, adds, re-roles and removes members of their
  own employer, identifiers and team roles only with no name,
  contact or photo data and no invitation sent; only an owner
  can grant, remove or demote the owner role, the last owner
  cannot be removed or demoted (409), duplicate members are
  409, unknown users and members are plain 404s, teams are
  capped at 100 members, writes lock the employer row and audit
  `employer.member.add` / `.role` / `.remove` in the same
  transaction) and referral availability self-service (14.03 —
  `GET /api/referrals/profile` returns the owner's own referrer
  profile or null with open-request count and `canSignal`;
  `PUT /api/referrals/profile/availability` turns availability
  on only for a verified identity with a verified company
  association and open requests below the cap (otherwise 409),
  turning off is always allowed, no profile is 404, audited
  `referral.availability.update` in the same transaction;
  company and identity fields are not editable here because no
  verification flow exists yet). OpenAPI and API-SURFACE
  document all six routes. Honest limits: recruiter
  portal/referrals flagged off and registration closed (B-03),
  so no route is production-reachable; no team management or
  referral profile UI yet, adding a member sends no invitation,
  and referrer identity/company verification (14.01/14.02)
  still has no flow. Cross-project check: canonical/SEO
  untouched (no public route or metadata change), neutral
  filenames, production wording, no name in UI, SVG/Lucide
  icons only. Legal/deployment paused by owner, registration
  closed.

## Batch 50 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (14.01 and 14.02 stay partial; no promotion).
Batches 34-50 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 50: referrer verification claim (14.01 —
  `POST /api/referrals/profile` refuses 403 while the referrals
  flag is off before any database touch; when enabled the owner
  claims a company name/domain plus a work email, only the email
  domain is stored (migration `0025_referrer_verification_claim`),
  the claim starts or returns to pending with association and
  availability cleared, a verified profile cannot be re-claimed
  (409), and `referral.verification.request` is audited in the
  same transaction with state only) and company association
  decision (14.02 — admin queue `GET /api/admin/referrers`
  (`referrers:read`) and decision
  `POST /api/admin/referrers/:id/verification`
  (`referrers:decide`, admin and above, also flag-gated pre-DB)
  are transition-validated (pending to verified/rejected,
  verified to suspended), row locked and audited
  `referral.verification.decision` in the same transaction;
  association is verified only when the claimed work email
  domain matches the company domain, and rejection/suspension
  clears association and availability). OpenAPI and API-SURFACE
  document all three routes. Honest limits: no identity
  documents are collected and no mailbox or domain-control
  proof exists — the admin decision is on the claimed
  company/domains only, mirroring employer verification;
  referrals flagged off and registration closed (B-03), so no
  route is production-reachable; no referrer profile or admin
  verification UI yet. Cross-project check: canonical/SEO
  untouched (no public route or metadata change), neutral
  filenames, production wording, no name in UI, SVG/Lucide
  icons only. Legal/deployment paused by owner, registration
  closed.

## Batch 51 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.05 and 13.06 stay partial; no promotion).
Batches 34-51 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 51: job creation/drafts UI (13.05 — new
  `GET /api/recruiter/employers/:id/postings` refuses 403 while
  the recruiter portal flag is off before any database query;
  when enabled only an employer member with `postings:read`
  reads that employer's postings, at most 100, most recently
  updated first, with `submittedBySelf` as the only submitter
  signal and no candidate, contact or photo data; OpenAPI and
  API-SURFACE document it. The `/recruiter` dashboard lists the
  postings per employer in en/te/hi and, for recruiter-and-above
  roles, a title/description form creates a draft through the
  existing create route; a viewer is read-only) and job
  approval/publishing UI (13.06 — the dashboard offers exactly
  the lifecycle actions the server allows per status through
  the existing action route: submit, approve/reject, pause,
  resume, expire, return to draft. Approve is disabled with an
  explanation when the caller submitted the posting
  (four-eyes), lacks the publish role, or the employer is not
  verified; the API enforces all of it server-side. While the
  flag is off the dashboard shows only the honest unavailable
  state and no form is reachable; preview refuses the postings
  list with 403 and refuses writes, so nothing is invented or
  pretend-saved). Tests cover flag-off 403 with no query, the
  scoped list including viewer read and non-member refusal
  before the postings query, draft creation, submit,
  self-approval refusal, reject and return to draft, second-
  approver publishing, pause/resume/expire, expired never
  reopening, and unverified/recruiter-role approval refusal.
  Honest limits: no posting field editing (return to draft
  only), no expiry date setting, recruiter portal flagged off
  and registration closed (B-03), so no route or screen is
  production-reachable. Cross-project check: canonical/SEO
  untouched (direct-only gated route, no public metadata
  change), neutral filenames, production wording, no name in
  UI, SVG/Lucide icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 52 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.07 and 13.09 stay partial; no promotion).
Batches 34-52 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 52: posting field editing (13.07 — new
  `PATCH /api/recruiter/postings/:id` refuses 403 while the
  recruiter portal flag is off before any database query, and is
  rate-limited; when enabled an employer member with
  `postings:write` edits title/description/expiry of a draft,
  rejected or paused posting only, at least one field, same
  bounds as creation, null expiry clears it and a set expiry
  must be in the future. Editing a rejected or paused posting
  returns it to draft and clears submitter/approver so approval
  starts fresh; published, pending-approval and expired are 409. The `employer.posting.edit` audit entry commits in the
  same transaction with identifiers, state and edited field
  names only, never posting text; OpenAPI and API-SURFACE
  document it. The `/recruiter` dashboard edit form covers
  editable postings in en/te/hi with the return-to-draft
  consequence stated, viewer read-only) and consenting
  candidate search UI (13.09 — dashboard panel per employer for
  recruiter-and-above roles through the existing
  `POST /api/recruiter/candidates/match`, required/preferred
  skill inputs, ranked candidate reference, score and
  matched/missing skills only, no name/photo/contact, honest
  empty/error states, verified-employer note instead of a form
  when unverified, en/te/hi; new match and edited-posting
  response parsers drop any identity fields at the boundary).
  Tests cover flag-off 403 with no query, edit happy path for
  draft/rejected/paused with audit and list read-back, partial
  edit and expiry clear, 409 for published/pending/expired,
  viewer and non-member 403, bad input 400, and both parsers.
  Honest limits: no candidate invitation action from search
  results, expiry is a date in the form (end of day local),
  recruiter portal flagged off and registration closed (B-03),
  so no route or screen is production-reachable. Cross-project
  check: canonical/SEO untouched (direct-only gated route, no
  public metadata change), neutral filenames, production
  wording, no name in UI, SVG/Lucide icons only.
  Legal/deployment paused by owner, registration closed.

## Batch 53 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (14.04 and 14.07 stay partial; no promotion).
Batches 34-53 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 53: candidate referral requests (14.04 — new
  `GET /api/referrals/requests` refuses 403 while the referrals
  flag is off, before any database touch; when enabled it returns
  only requests the signed-in account is part of, newest first,
  capped at 100, with role, status, outcome, the candidate's own
  request message, consent flags and timestamps. The other
  participant is never identified: a candidate sees the referrer's
  claimed company name only, a referrer sees no candidate name,
  photo or contact data, and no account identifier is selected.
  The direct-only `/referrals` screen (no navigation entry while
  flagged off, preview refuses the list with 403 and invents
  nothing) shows sent and received requests in en/te/hi and a
  request form using the reference a referrer shared — there is
  no directory to search — through the existing create route,
  which still requires a verified, available referrer, refuses
  paid-referral wording and self-requests, and caps daily volume)
  and approval/rejection (14.07 — the same screen offers only the
  actions the server transition table allows for the caller's
  role and the request status: the referrer accepts or declines a
  pending request and introduces an accepted one, the candidate
  withdraws a pending or accepted request, and either side may
  revoke a live request after a confirmation stating the message
  and shared details are erased. Decisions go through the
  existing decision route; non-participants still get a plain
  404 and only the referrer can accept or decline. New response
  parsers drop any identity fields at the boundary. OpenAPI and
  API-SURFACE document the list route. The privacy draft already
  covers referral requests, outcomes and participant messages;
  this batch collects no new data). Tests cover flag-off 403
  with no query, participant-scoped list shape and SQL scoping,
  create to a verified available referrer plus self-request 400
  and unavailable-referrer 403 with no write, referrer
  accept/decline, candidate self-accept 403 and withdraw,
  outsider 404, and the parsers. Honest limits: there is no
  referrer directory or discovery, so a candidate needs the
  reference a referrer shared outside this screen; no outcome or
  message UI yet; referrals flagged off and registration closed
  (B-03), so no route or screen is production-reachable; te/hi
  copy is not native-reviewed. Cross-project check:
  canonical/SEO untouched (direct-only gated route, no public
  metadata change), neutral filenames, production wording, no
  name in UI, SVG/Lucide icons only. Legal/deployment paused by
  owner, registration closed.

## Batch 54 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (14.06 and 14.09 stay partial; no promotion).
Batches 34-54 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 54: referral messaging UI (14.06 — the `/referrals`
  screen now opens the participant message thread for accepted,
  introduced or completed requests, en/te/hi, with send only
  after consent from both sides; paid-referral wording is still
  refused by the server and the error says so. Message responses
  no longer carry `senderId`: the API returns `mine` only, so
  the other participant is never identified, and the web parser
  drops unknown identity fields. Preview refuses referral
  sub-routes with 403 and invents no thread) and referral
  outcome UI (14.09 — only the candidate sees the outcome form,
  only while accepted, introduced or completed, offering only
  forward outcomes plus not-progressed, with an explicit
  confirmation checkbox before the existing candidate-confirmed
  route is called; terminal outcomes offer nothing and nothing
  is inferred from silence). Honest limits: referrals flagged
  off and registration closed (B-03), so no route or screen is
  production-reachable; no referrer directory, profile or
  admin-verification UI yet; te/hi copy is not native-reviewed;
  no browser/integration run locally. Cross-project check:
  canonical/SEO untouched (direct-only gated route), neutral
  filenames, production wording, no name in UI, SVG/Lucide
  icons only. Legal/deployment paused by owner, registration
  closed.

## Batch 55 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (14.01, 14.03, 16.06 and 14.02 stay partial; no
promotion). Batches 34-55 items all stay partial pending
exact-head CI and owner acceptance. Deployment-readiness
estimate unchanged **~82%** (estimate).

- Batch 55: referrer profile UI (14.01/14.03 — the `/referrals`
  screen now shows the owner's own profile status, company
  association, availability, open-request count and whether
  availability can be signalled, en/te/hi, through the existing
  profile routes; the claim form sends company name, company
  domain and work email with plain wording that only the email
  domain is stored, no identity documents are collected and no
  confirmation email is sent, a verified claim is locked, and
  the availability toggle is offered only when the server says
  signalling is allowed or to turn it off. The profile loads
  only after the requests query succeeds, so the flagged-off
  unavailable state is unchanged, and preview refuses every
  referral route with 403 and invents no profile) and admin
  verification UI (16.06/14.02 — the admin screen now shows
  employer and referrer verification queues only to accounts
  holding `employers:read` / `referrers:read`, with a status
  filter, claimed name/company and domains only, association
  and availability for referrers, and decision buttons only
  for legal transitions (pending to verified/rejected,
  verified to suspended) and only with the matching decide
  permission; a flagged-off 403 shows an honest unavailable
  note and preview refuses both queues with 403). Web parsers
  drop identity, contact and photo fields at the boundary.
  Honest limits: referrals and the recruiter portal flagged
  off and registration closed (B-03), so no route or screen is
  production-reachable; no identity documents, mailbox or
  domain-control proof exists, so verification rests on the
  admin-reviewed claim; te/hi copy is not native-reviewed; no
  browser/integration run locally. Cross-project check:
  canonical/SEO untouched (direct-only gated routes), neutral
  filenames, production wording, no name in UI, SVG/Lucide
  icons only. Legal/deployment paused by owner, registration
  closed.

## Batch 56 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.08 and 13.03 stay partial; no promotion).
Batches 34-56 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 56: applicant review (13.08 —
  `GET /api/recruiter/employers/:id/applicants` refuses 403 while
  the recruiter portal flag is off, before any database touch;
  when enabled it is rate-limited like analytics and only a member
  with `candidates:search` (recruiter and above; viewer/non-member
  refused before any pipeline query) lists that employer's
  invitations, at most 100 most-recently-updated: invitation id,
  candidate reference id only, status, pipeline stage, timestamps,
  `consentState` derived from the recorded candidate consent
  (discoverable / withdrawn / not_recorded, never inferred), and
  profile-preference skills only while consent is discoverable and
  not withdrawn, else an empty list. Name, photo and contact
  details are never selected. The `/recruiter` dashboard shows the
  panel per employer for recruiter-and-above roles in en/te/hi:
  status/stage labels, skills or an honest consent note,
  empty/error states, and stage-advance buttons for accepted
  invitations offering only legal next stages (screening →
  interview → offer → hired, plus rejected from
  screening/interview/offer, mirroring the server transition
  table) through the existing pipeline route. The web parser drops
  identity fields at the boundary and preview refuses the route
  with 403, inventing nothing) and company profiles (13.03 —
  migration `0026_employer_company_profile` adds bounded
  description (≤2000, default empty), industry (≤120), headquarters
  (≤200) and website (≤500, https-only check) to employers;
  `GET /api/recruiter/employers/:id/profile` is membership-scoped
  for any member including viewer, and `PATCH` on the same path
  requires `team:manage` (admin and above, owner included — chosen
  over `employer:manage` alone so an admin who runs the team can
  keep the profile current), strict body with at least one field,
  null clears a field, and a non-https website is refused with 400. Each edit records an `employer.profile.update` audit entry
  in the same transaction with edited field names only, never the
  profile text. The dashboard shows the profile per employer
  (website as a `rel="noreferrer"` link) with an edit form for
  admin/owner and a read-only note for viewer/recruiter, en/te/hi;
  parsers drop unknown fields and preview refuses both profile
  routes with 403). OpenAPI entries and API-SURFACE rows/prose
  added for all three routes. Honest limits: the recruiter portal
  is flagged off and registration closed (B-03), so no route or
  screen is production-reachable; there are no public company
  pages and the profile is member-visible only; applicant review
  shows no resume or contact details; te/hi copy is not
  native-reviewed; no browser/integration run locally.
  Cross-project check: canonical/SEO untouched (direct-only gated
  routes), neutral filenames, production wording, no name in UI,
  SVG/Lucide icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 57 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.11, 13.01 and 13.02 stay partial; no promotion).
Batches 34-57 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 57: recruiter messaging transport (13.11 — migration
  `0027_recruiter_messages` adds `recruiter_messages` with
  invitation/sender foreign keys cascading on delete, a trimmed
  body check of 1-2000 and invitation/sender time indexes;
  `POST`/`GET /api/recruiter/invitations/:id/messages` refuse 403
  while the recruiter portal flag is off, before any database
  touch. Only the invited candidate or an employer team member
  with `candidates:search` is a participant — everyone else,
  viewer members included, gets a plain 404. Writing is strict
  `{body}` 1-2000, rate-limited, capped at 200 messages per
  thread, and open only while the invitation is `accepted`
  (otherwise 409); reading is chronological, at most 200, while
  `accepted` (hired/rejected pipeline stages keep that status),
  otherwise a plain 404. Responses carry `mine` as the only
  sender signal — never a sender identifier, name, contact or
  photo — and each write records a `recruiter.message.create`
  audit entry in the same transaction with identifiers and sender
  side only, never the body. The privacy export includes
  recruiter messages the owner sent (`recruiterMessagesSent`);
  erasure relies on the sender/invitation cascades, and the
  privacy notice draft plus its coverage test disclose the new
  table. The `/recruiter` dashboard shows a message-thread toggle
  per accepted applicant in en/te/hi (Lucide `MessageSquare`,
  honest empty/error states, parser drops identity fields,
  preview refuses both routes 403)) and recruiter registration
  UI with the employer-side verification request (13.01/13.02 —
  a create-employer form, name and domain, shown once the
  dashboard loads and wired to the existing
  `POST /api/recruiter/employers`; on success it refetches and
  states verification is pending review and nothing has been
  published, and while the flag is off the unavailable state
  stands alone with the form unreachable. Per employer, only the
  owner sees a verification-request button while `unverified`,
  `rejected` or `suspended` — the route requires
  `employer:manage`, so admin alone is not enough — wired to the
  existing verification-request route with a
  pending-until-an-administrator-decides note and no identity
  documents collected. Parsers accept only the honest
  `unverified`/`pending` results and drop unknown fields;
  preview refuses employer creation and verification requests
  with 403). OpenAPI entries and API-SURFACE rows/prose added for
  both message routes. Honest limits: the recruiter portal is
  flagged off and registration closed (B-03), so no route or
  screen is production-reachable; there is no candidate-side
  invitations or messaging screen yet (the candidate API exists,
  the screen does not); verification is a claimed name/domain
  review with no document or domain-control proof; te/hi copy is
  not native-reviewed; no browser/integration run locally.
  Cross-project check: canonical/SEO untouched (direct-only gated
  routes), neutral filenames, production wording, no name in UI,
  SVG/Lucide icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 58 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 154, gated 12,
not-started 6 (13.11 and 13.15 stay partial; no promotion).
Batches 34-58 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 58: candidate-side invitations (13.11 — new
  `GET /api/recruiter/invitations` refuses 403 while the recruiter
  portal flag is off, before any database query; when enabled it
  returns only invitations addressed to the signed-in candidate,
  newest first, capped at 100, each with the employer claimed name
  and domain, its verification status, invitation status, pipeline
  stage and timestamps — no other candidate, recruiter identity,
  contact or photo data is selected or returned, and the response
  mapping drops any such field. The new direct-only `/invitations`
  screen (no navigation entry while gated) lists the candidate's
  own invitations in en/te/hi, offers accept/decline only while
  `sent` through the existing decision route, and a message-thread
  toggle only while `accepted` through the existing messages routes
  (`mine` only, honest empty/error states); a 403 shows the honest
  unavailable state and preview refuses the list, decision and
  message routes with 403, inventing nothing. Parsers drop identity
  fields; OpenAPI and API-SURFACE document the route) and team
  permissions UI (13.15 — per employer on the `/recruiter`
  dashboard, shown only to admin-and-above roles mirroring the
  server `team:manage` permission: members list by user reference
  and role with join date, add by user reference plus role, role
  change and removal through the existing
  `GET`/`POST`/`PATCH`/`DELETE`
  `/api/recruiter/employers/:id/members` routes. The owner role is
  offered only when the actor is an owner, and an admin gets no
  controls on an owner member, mirroring the server; refusals are
  shown honestly by status — duplicate/full team and last-owner
  guard 409, unknown user/member 404, owner-role change by a
  non-owner 403. Adding a member sends no invitation or message.
  Parsers drop identity fields, copy is en/te/hi, and preview
  refuses every members route with 403). Honest limits: the
  recruiter portal is flagged off and registration closed (B-03),
  so no route or screen is production-reachable; employer name and
  domain remain claims shown with their verification status, not
  verified fact; there is no member invitation flow (adding needs
  a user reference the person shared); te/hi copy is not
  native-reviewed; no browser/integration run locally.
  Cross-project check: canonical/SEO untouched (direct-only gated
  routes), neutral filenames, production wording, no name in UI,
  SVG/Lucide icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 59 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 157, gated 12,
not-started 3 (11.11, 15.09 and 7.16 moved not-started → partial;
no promotion). Batches 34-59 items all stay partial pending
exact-head CI and owner acceptance. Deployment-readiness estimate
unchanged **~82%** (estimate).

- Batch 59: voice interview practice (11.11 — optional per-question
  controls in the mock-interview practice section: read the question
  aloud through the browser's `speechSynthesis` when available, and
  dictate into the answer box through `SpeechRecognition` /
  `webkitSpeechRecognition` when available, in the interface
  language (en-IN/te-IN/hi-IN). One activity at a time with
  stop/cancel controls; speaking and listening stop on unmount and
  on question/practice-set change. CareerScope receives, uploads
  and stores no audio or transcript and makes no provider or model
  call — dictated final segments land in the same local answer
  state typing uses, capped at the answer limit, for the candidate
  to edit; the copy states the browser's own speech service and
  its privacy terms apply to recognition. Browsers without either
  capability show an honest unavailable note and typing always
  works. Pure capability/state/dictation helpers are unit-tested
  without a browser; copy is en/te/hi; privacy draft updated, no
  new stored data) and workspace salary summary (15.09 — new
  authenticated owner-scoped `GET /api/market/benchmarks` over the
  caller's own saved leads and search-collected postings
  (`job_sightings` stores no salary), deduplicated by fingerprint,
  moderated postings excluded. Only employer-disclosed annual
  figures with a stated currency count (range midpoint or single
  bound, stated as `valueMethod`); currencies are grouped
  separately and never converted or merged, undisclosed postings
  are excluded from every figure and reported only in coverage,
  and a currency group under the minimum sample of 5 is suppressed
  to its count with null median/p25/p75. Response and the Insights
  UI label it workspace-only and not a market benchmark in
  en/te/hi; parser drops unknown fields; preview returns the
  honest empty summary and invents no figures; OpenAPI and
  API-SURFACE document the route). Traceability fix: 7.16 was
  implemented in Batch 34 with its gap already stating it stays
  partial, but `currentStatus` still said not-started; it now
  reads partial, which with 11.11 and 15.09 moves the counts to
  partial 157, not-started 3. Honest limits: no coaching,
  scoring or model feedback is claimed for voice practice —
  recognition quality and availability are the browser's, and no
  browser run was made locally; the salary summary describes only
  the candidate's own workspace and is not market data; te/hi copy
  is not native-reviewed; registration stays closed (B-03).
  Cross-project check: canonical/SEO untouched, neutral
  filenames, production wording, no name in UI, SVG/Lucide icons
  only. Legal/deployment paused by owner, registration closed.

## Batch 60 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (16.05 moved not-started → partial; 19.18 stays
partial; no promotion). Batches 34-60 items all stay partial pending
exact-head CI and owner acceptance. Deployment-readiness estimate
unchanged **~82%** (estimate).

- Batch 60: candidate verification, claims-only (16.05 — candidate
  attests in Settings that the profile details are their own and
  accurate, with an optional statement of at most 500 characters;
  `POST /api/account/verification` (`verification:request`) moves
  the claim to pending from none/rejected/withdrawn only, strict
  body rejects any identity-document field, and
  `POST /api/account/verification/withdraw` withdraws a pending or
  reviewed claim and clears the statement and confirmations.
  Admin queue `GET /api/admin/candidates` (`candidates:read`,
  admin and above) and decision
  `POST /api/admin/candidates/:id/verification`
  (`candidates:decide`) move pending → `verified_claim`/`rejected`
  and `verified_claim` → `suspended`, row locked; submission,
  withdrawal and decision are audited in the same transaction with
  state only. Migration `0028_candidate_verification_claim`
  (underscore tag, journal and snapshot) adds
  `candidate_verifications`, cascading with the account for DSAR
  erasure; the attestation is in the DSAR export without the
  decider reference and the privacy draft is updated. Settings UI
  shows the claim status and attestation form, admin UI shows the
  queue, copy is en/te/hi and states plainly that identity is not
  verified, parsers drop identity fields, preview returns the
  honest `none` claim and refuses the admin queue with 403) and
  scheduled regression/security checks (19.18 — deterministic
  read-only checker `scripts/ci/check-scheduled-checks.mjs`,
  `npm run scheduled-checks:check` and part of the aggregate check
  gate, parses `ci.yml`/`dependabot.yml` and fails closed with
  named findings unless a nightly cron is scheduled, a secret-scan
  step running `privacy:check` is present and reachable on
  scheduled runs, and Dependabot npm/github-actions/docker are
  each weekly targeting `develop`; fixture tests cover the
  regressions; workflow files were not edited). Honest limits:
  `verified_claim` means only that the claim was reviewed —
  identity is not verified, no identity documents or KYC are
  collected, no badge exists, and a suspended claim has no
  candidate recovery path yet; the scheduled-checks checker
  proves configuration only, hosted scheduled-run evidence is
  still pending exact-head CI, and te/hi copy is not
  native-reviewed; registration stays closed (B-03), recruiter
  and referrals stay flagged off. Cross-project check:
  canonical/SEO untouched, neutral filenames, production wording,
  no name in UI, SVG/Lucide icons only. Legal/deployment paused
  by owner, registration closed.

## Batch 61 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (10.07 and 10.14 stay partial; no promotion).
Batches 34-61 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 61: AI bullet rewrite API+UI, disabled by default
  (10.07 — `POST /api/resume-builder/bullet-rewrite`,
  authenticated + CSRF + 30/minute per candidate, strict
  `{bullet}` ≤600 chars; the gateway is the env-built singleton
  in the API process shared with the admin AI usage registry,
  embedders/tests without injection get a disabled gateway and
  never read the environment; US$1 hard cap, zero-data-retention
  routing, deterministic fallback and anti-invention rejection
  unchanged in core, settled per-request cost now returned by
  the library; resume-builder panel section en/te/hi with
  honest AI-off copy, source line, read-only suggestion the
  candidate copies into Experience/Projects manually only —
  nothing auto-applies; preview runs deterministic rules locally
  and reports AI off, never fake AI) and AI quotas/cost controls
  (10.14 — secret-free `ai` status on the response: enabled/state,
  request settled cost, hard/configured cap and in-process
  spent/remaining in micro-USD, ZDR required, no credential or
  model details; parser drops secret/identity fields; session
  `aiEnabled` now reflects the gateway). Tests: API disabled
  fallback with zero provider calls, no-gateway default,
  auth/CSRF/validation, per-candidate rate limit, enabled mock
  gateway invented-fact rejection with cost/quota and ZDR pin,
  parser field-dropping and preview deterministic-only. Honest
  limits: AI is not activated and needs owner approval plus
  permitted-use/privacy review before enabling; the budget
  ledger is in-process only (no durable/multi-instance or
  per-user cost quota; provider-side US$1 key limit remains the
  backstop); te/hi copy is not native-reviewed; registration
  stays closed (B-03), no auto-apply. Cross-project check:
  canonical/SEO untouched, neutral filenames, production
  wording, no name in UI, SVG/Lucide icons only. Legal/deployment
  paused by owner, registration closed.

## Batch 62 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (15.02 and 19.16 stay partial; no promotion).
Batches 34-62 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 62: currency normalization with explicit dated FX (15.02 —
  `GET /api/offers/compare` accepts optional `fxRate` + `fxDate` +
  `fxSource`, all three together or none, invalid/partial/future-date/
  non-positive refused 400; semantics documented as 1 unit of the
  second offer's currency = `fxRate` units of the first, the second
  offer's components convert into the first currency with
  `conversion {fromCurrency,toCurrency,rate,date,source,
suppliedBy:'candidate'}` in the response and original amounts
  preserved; without FX cross-currency stays 422 and no rate is
  fetched or invented; same-currency offers with FX parameters are
  refused 400 as a needless conversion rather than silently ignored;
  offers panel shows en/te/hi rate/date/source inputs for differing
  currencies and a conversion note with date and source, never
  claiming a live or market rate; parser drops unknown fields;
  OpenAPI/API-SURFACE updated) and dedicated secret-scanning gate
  (19.16 — `scripts/ci/check-secret-scan.mjs`, `npm run secrets:check`
  wired into the aggregate check and `test:unit`; scans tracked text
  files via `git ls-files` or an explicit `--dir` for fixtures, for
  private-key blocks, AWS access key ids, GitHub tokens, provider
  `sk-` keys, Slack tokens and generic assigned secrets with long
  high-entropy-looking values; env-var names, placeholders and
  obviously fake fixture values are not flagged, the allowlist is
  narrow/reasoned/fingerprint-pinned with existence tests, missing or
  empty scans fail closed, and findings report file + line + pattern
  name only, never the matched value). Tests: valid conversion math,
  missing-one-param 400, future date 400, non-positive rate 400,
  same-currency + FX 400, no-FX cross-currency 422 unchanged, parser
  field-dropping; scanner clean pass, each pattern class detected,
  placeholder allowed, value absent from output, CLI exit codes.
  Honest limits: the FX rate is candidate-supplied only — not fetched,
  stored, refreshed or validated against any market source, and
  salary/search currency handling elsewhere is unchanged; the secret
  scan is a local pattern scan of the current tracked tree, not
  hosted gitleaks/CodeQL, and cannot see git history or entropy-only
  secrets; te/hi copy is not native-reviewed; registration stays
  closed (B-03), no provider/AI activation, no workflow edits.
  Cross-project check: canonical/SEO untouched, neutral filenames,
  production wording, no name in UI, SVG/Lucide icons only.
  Legal/deployment paused by owner, registration closed.

## Batch 63 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (7.15 and 13.13 stay partial; no promotion).
Batches 34-63 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 63: hybrid ranking wired into stored search ordering
  (7.15 — `applyHybridRanking` orders collected and resume-recomputed
  results with the bounded 75% nine-dimension / 25% text-overlap
  blend, stamps `match.ranking {version, hybridScore,
similarityScore, sharedTerms}` on each stored match, keeps the
  headline match score unchanged and hard-excluded listings last;
  candidate similarity text is saved skills, recent skills and target
  titles only — never name, contact details, location or raw resume
  text; the search screen's default order reads the stored hybrid
  score with fallback to the headline score for older runs, the
  minimum-match filter still reads the headline score, and match
  evidence explains the order with shared terms in en/te/hi) and
  interview scheduling UI (13.13 — shared participant-only schedule
  panel on the candidate invitations screen and the employer
  applicant review: verified employers propose a future window of up
  to 8 hours with time zone, video/phone/in-person format and
  optional details only for accepted invitations in
  screening/interview, the candidate alone confirms or declines,
  either side cancels a proposed/confirmed time that has not
  started, no calendar invitation is created or sent and nothing is
  booked on the candidate's behalf; parsers drop candidate/employer
  account references, preview refuses schedule routes with 403,
  en/te/hi copy, Lucide icon). Tests: hybrid ordering stamps
  evidence, keeps headline scores, excluded last, unscored kept,
  candidate text identity-free; collection stores ranking evidence
  in hybrid order without candidate identity; default search order
  uses hybrid score while the minimum-match filter stays headline;
  schedule parsers drop account references and refuse unknown
  format/status/decision values. Honest limits: hybrid ordering is
  deterministic text overlap, not a learned model, and live
  relevance stays unmeasured while providers are gated (B-06);
  scheduling stays flagged off with registration closed (B-03), no
  calendar invite delivery, and te/hi copy is not native-reviewed.
  Cross-project check: canonical/SEO untouched, neutral filenames,
  production wording, no name in UI, SVG/Lucide icons only.
  Legal/deployment paused by owner, registration closed.

## Batch 64 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (13.12 and 13.16 stay partial; no promotion).
Batches 34-64 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 64: talent pipeline board (13.12 — applicant review grouped
  by pipeline stage in lifecycle order with a count per stage,
  grouping helper preserves applicant order and drops/duplicates
  nobody, stage moves still use the existing pipeline route with no
  skipped stages, message thread and interview scheduling per
  accepted applicant unchanged, en/te/hi) and employer audit history
  read surface (13.16 — new `audit:read` team permission, admin and
  above; `GET /api/recruiter/employers/:id/audit` refuses 403 while
  the portal flag is off before any database touch, recruiter/viewer/
  non-member are 403 before the audit query, newest 100 entries
  scoped to that employer with employer/recruiter actions only so
  candidate consent and referral entries never appear, actor/request
  identifiers and raw metadata never returned and state fields
  allowlisted so candidate/member identifiers in metadata stay out;
  dashboard history section for admin-and-above roles en/te/hi with
  Lucide icon, parser drops identifier fields, preview refuses 403,
  OpenAPI/API-SURFACE updated). Tests: board grouping order/count/
  empty, audit admin read with metadata stripping and query scoping,
  recruiter/viewer/non-member refusal without audit query, flag-off
  refusal, permission hierarchy, parser field-dropping. Honest
  limits: recruiter portal stays flagged off and registration closed
  (B-03), audit history is the newest 100 entries with no paging or
  export, referral audit entries are not employer-visible, and te/hi
  copy is not native-reviewed. Cross-project check: canonical/SEO
  untouched, neutral filenames, production wording, no name in UI,
  SVG/Lucide icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 65 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (22.01, 22.02, 22.03 and 21.03 stay partial; no
promotion). Batches 34-65 items all stay partial pending exact-head
CI and owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 65: feature-matrix report generator (22.01/22.02/22.03 —
  `npm run release:matrix`, deterministic JSON by default or
  `--format markdown`, built only from the traceability inventory:
  counts by status and by stage, per-item id/title/status,
  requirements-to-code and requirements-to-test evidence paths, and
  mapping completeness with the items lacking each kind of evidence
  listed explicitly; on the current inventory code evidence is
  mapped 328/328 and test evidence 307/328, with 21 items lacking
  test evidence; NOT READY with sorted blockers while gated or
  unverified items remain or the mapping is incomplete,
  registration closed, fail-closed on a malformed or empty
  inventory, duplicate ids and unknown statuses) and
  release-candidate plan generator (21.03 — `npm run release:rc-plan`
  from explicit `--version`, `--commit` and `--date` only,
  deterministic ordered checklist: freeze, exact-head CI, full
  regression, evidence, changelog/release notes, release gate, then
  owner approval for tag, GitHub Release and main sync; blockers
  from traceability with NOT READY while gated/unverified items
  remain, registration closed; creates no tag, release, main sync
  or deployment and touches no network; fail-closed on invalid
  version, commit, date or inventory). Tests: counts by
  status/stage, per-item evidence, mapping completeness, NOT READY
  and READY cases, determinism regardless of inventory order,
  Markdown rendering with pipe escaping, malformed/empty/duplicate/
  unknown-status refusal, ordered checklist and owner-approval step,
  invalid-input refusal, CLI JSON/Markdown and no file written on
  failure, package-script wiring. Honest limits: both are local
  report/plan generators only — the matrix does not complete the
  final audit or the evidence mapping (21 items still lack test
  evidence), no release-candidate workflow automation exists,
  workflow triggers still miss `develop`, and cutting an RC, tag,
  release or `main` sync remains manual and owner-approved;
  registration closed (B-03). Cross-project check: canonical/SEO
  untouched, neutral filenames, production wording, no name in UI,
  SVG/Lucide icons only. Legal/deployment paused by owner,
  registration closed.

## Batch 66 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (12.06 and 2.12 stay partial; no promotion).
Batches 34-66 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 66: posting-decision recruiter notifications (12.06 — an
  approve or reject on `POST /api/recruiter/postings/:id/action`
  now notifies the employer's other owners and admins through the
  existing `recruiter` kind and fixed `recruiter_update` copy in
  en/te/hi, recipients read inside the decision transaction, the
  actor and recruiter/viewer members never notified, identifier-only
  payload `{employerId, postingId}`, preferences/quiet hours/digest
  honoured by the shared enqueue path, enqueue after commit so a
  notification failure is logged and cannot roll back the audited
  decision, dedupe key carries the decision time so a repeated
  approve/reject in a later cycle notifies again, other posting
  actions notify nobody, flag-off still refuses 403 before any
  write; the recruiter-referrals test fake now simulates the
  declared owner/admin recipient filter instead of returning fixed
  recipients, which corrected the verification-decision expectation
  to admin-only) and in-place recovery resend/change-address
  (2.12 — after a recovery request the code form offers resend
  with a 60-second countdown matching the cooldown the API already
  applies, and use-a-different-email returns to the address form
  without leaving recovery, clearing code/message/error; existing
  en/te/hi `resendCode`/`resendCodeIn`/`useDifferentEmail` copy,
  generic response unchanged so nothing reveals whether an account
  or recovery address exists, countdown helper unit-tested,
  browser suite covers the disabled countdown, change-address and
  re-request). Tests: approve notifies only the other owner,
  pause/resume notify nobody, reject twice across cycles notifies
  twice with distinct dedupe keys, flag-off decision writes
  nothing, recovery countdown window/boundary/fail-open values.
  Honest limits: recruiter portal stays flagged off and
  registration closed (B-03), so no notification producer is
  reachable in production; an enqueue failure after commit is
  still logged without producer retry; recovery resend still
  depends on the generic rate limits and te/hi copy is not
  native-reviewed. Cross-project check: canonical/SEO untouched,
  neutral filenames, production wording, no name in UI,
  SVG/Lucide icons only (no new icons), and a stale API-SURFACE
  sentence claiming no employer audit-history read surface was
  corrected to the Batch 64 surface. Legal/deployment paused by
  owner, registration closed.

## Batch 67 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (22.12 and 21.14 stay partial; no promotion).
Batches 34-67 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 67: blocker and gated-feature report generator (22.12 —
  `npm run release:blockers`, deterministic JSON by default or
  `--format markdown`, built from the traceability inventory plus
  the active-blocker table in `docs/BLOCKERS.md`: counts by
  status, verified percentage, every gated and not-started item
  with id/title/stage, and every active blocker with
  id/blocker/affects/owner action; on the current inventory it
  reports NOT READY with 12 gated items, 2 not-started items and
  5 active blockers B-03/B-05/B-06/B-07/B-08, registration
  closed; READY only when nothing is gated or unverified and no
  active blockers remain; fail-closed on a malformed inventory, a
  missing/malformed/duplicated active-blocker table or empty
  blocker cells, with pipe escaping in Markdown and nothing
  written on CLI failure) and rollback/version-compatibility
  checker (21.14 — `npm run release:rollback-check` from explicit
  `--from-version`, `--to-version`, `--from-migration` and
  `--to-migration`, with repeatable
  `--migration-class <tag>=additive|destructive|constraint|unknown`
  for the migrations crossed; same migration compatible, additive
  only compatible with a schema-ahead warning, destructive/
  constraint/unknown or unclassified crossed BLOCKED with exit 1
  and stop-and-assess steps, a target version or migration ahead
  of the running one refused as a roll-forward, invalid semver,
  migration numbers or classes fail-closed and write nothing;
  deterministic JSON/Markdown with ordered steps — record running
  SHA, maintenance, snapshot before any schema surgery with the
  personal-data dump warning, redeploy the older SHA,
  provenance/health verification — and honest limits). Tests:
  blocker-table parsing with pipe unescaping and resolved-list
  exclusion, counts/gated/not-started/blockers, NOT READY for
  each single cause, READY case, determinism, Markdown escaping,
  malformed/duplicate/missing-table refusal, CLI JSON/Markdown
  and no file on failure; rollback same-migration, additive
  schema-ahead, destructive/constraint/unknown/unclassified
  BLOCKED, roll-forward refusal, class input forms, invalid-input
  refusal, CLI exit codes and package-script wiring. Honest
  limits: both are local report/check tools only — the blocker
  report is a living report, not the final handoff, and does not
  resolve any blocker; migration classes are operator-supplied
  and not verified against the migration SQL, no live rollback
  has been exercised and there is no running server, so rollback
  stays a documented, locally checked procedure; registration
  closed (B-03). Cross-project check: canonical/SEO untouched,
  neutral filenames, production wording, no name in UI,
  SVG/Lucide icons only (no new icons). Legal/deployment paused
  by owner, registration closed.

## Batch 68 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (22.04 and 22.06 stay partial; no promotion).
Batches 34-68 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 68: candidate and admin journey report generator
  (22.04/22.06 — `npm run release:journeys`, deterministic JSON by
  default or `--format markdown`, `--journey candidate|admin|all`,
  built from the traceability inventory only, reusing the
  feature-matrix `normalizeItems`/`STATUSES` validation. Each
  journey is an explicit ordered step list mapping every step to
  one traceability item id: candidate 16 steps — registration
  (2.05), registration to onboarding (20.01), guided onboarding
  (3.01), basic profile (3.03), profile visibility/privacy
  (3.15), resume upload (4.01), resume parsing (4.04), resume to
  parsing to matching (20.02), discovery/trust (20.03), match
  review/tailoring (20.04), application/interview/outcome
  (20.05), notifications/automation (20.06), terms/privacy
  acceptance (2.06), privacy policy (18.07), terms (18.08), data
  export/deletion (18.15) — currently 6/16 verified (37.5%), 6
  partial, 4 gated, NOT READY; admin 13 steps — authentication/
  MFA (16.01), RBAC (16.02), dashboard (16.03), candidate
  verification (16.05), employer verification (16.06), company
  associations (14.02), job moderation (16.07), admin
  verification/moderation (20.09), complaints/appeals (16.09),
  privacy requests (16.10), authorization/privacy (20.10), audit
  logs (16.16), release status (16.18) — currently 7/13 verified
  (53.8%), 6 partial, NOT READY. Per journey: ordered steps with
  item id/title/stage/status, counts by status, verified
  percentage, unverified steps listed as blockers and sorted
  reasons; READY only when every selected step is verified;
  registration closed; no timestamp, network, tag or deployment.
  Fail-closed: malformed inventory, duplicate item ids, unknown
  status, malformed journey definitions or a step referencing a
  missing traceability item exit non-zero and write nothing;
  unknown, duplicate or positional CLI arguments are refused.
  Tests: declared steps verified against the real inventory with
  pinned counts, counts/blockers/NOT READY for gated and partial
  steps, READY only on an all-verified fixture, journey
  selection, determinism with no timestamp, Markdown rendering
  with pipe escaping, missing-id and malformed-input refusal, CLI
  exit codes with no file written on failure, package-script
  wiring. Honest limits: a living report derived from the
  inventory only, not final release-candidate journey evidence —
  no browser run or exact-head CI result is claimed; the
  recruiter journey (22.05) stays gated and uncovered while
  recruiter surfaces stay flagged off; registration closed
  (B-03). Cross-project check: canonical/SEO untouched, neutral
  filenames, production wording, no name in UI, SVG/Lucide icons
  only (no new icons). Legal/deployment paused by owner,
  registration closed.

## Batch 69 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (22.07 and 22.08 stay partial; no promotion).
Batches 34-69 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 69: security audit and accessibility report generator
  (22.07/22.08 — `npm run release:assurance`, deterministic JSON by
  default or `--format markdown`,
  `--report security|accessibility|all`, built from the
  traceability inventory only, reusing the feature-matrix
  `normalizeItems`/`STATUSES` validation. Each report is an
  explicit ordered control list mapping every control to one
  traceability item id, with the control's mapped code and test
  evidence paths carried into the report: security 14 controls —
  OTP expiry/single use (2.03), rate limiting/abuse protection
  (2.04), session rotation (2.07), device/session management
  (2.08), unauthorized access protection (2.11), profile
  visibility/privacy (3.15), encrypted storage (4.02), admin
  authentication/MFA (16.01), admin/super-admin RBAC (16.02),
  audit logs (16.16), security/privacy tests (19.07), dependency
  and secret scanning (19.16), scheduled regression/security
  checks (19.18), authorization/privacy (20.10) — currently 9/14
  verified (64.3%), 5 partial, NOT READY; accessibility 12
  controls — keyboard-first search (8.12), localization (12.10),
  responsive dashboards (17.04), keyboard shortcuts (17.08),
  smooth/reduced motion (17.11), loading/error/empty states
  (17.12), mobile/tablet layouts (17.16), WCAG 2.2 AA (17.17),
  screen-reader testing (17.18), accessibility testing (19.09),
  responsive/device checks (19.10), browser/device accessibility
  (20.11) — currently 5/12 verified (41.7%), 7 partial, NOT
  READY. Per report: ordered controls with item
  id/title/stage/status and evidence paths, counts by status,
  verified percentage, unverified controls listed as blockers,
  declared manual gaps and sorted reasons; READY only when every
  selected control is verified and no manual gap remains, so
  manual gaps alone keep a report NOT READY; registration closed;
  no timestamp, network, tag or deployment. Fail-closed:
  malformed inventory, duplicate item ids, unknown status,
  malformed report definitions (duplicate controls, malformed
  ids, duplicate or empty manual gaps) or a control referencing a
  missing traceability item exit non-zero and write nothing;
  unknown, duplicate or positional CLI arguments are refused.
  Tests: declared controls verified against the real inventory
  with pinned counts, counts/blockers/NOT READY for gated and
  partial controls, manual-gaps-alone NOT READY, READY only on an
  all-verified no-gap fixture, report selection, determinism with
  no timestamp, Markdown rendering with pipe escaping, missing-id
  and malformed-input refusal, CLI exit codes with no file
  written on failure, package-script wiring. Honest limits: a
  living report derived from the inventory only, not a final
  security audit or accessibility conformance report — no
  penetration test, DAST, axe/browser run, screen-reader session
  or exact-head CI result is claimed; declared manual gaps (no
  penetration test/DAST or release-candidate security audit,
  secret scan cannot see git history, no screen-reader session
  evidence, automated axe is not full WCAG 2.2 AA conformance,
  no real-device acceptance) stay in the report until the manual
  evidence exists; recruiter and referral surfaces stay flagged
  off and uncovered; registration closed (B-03). Cross-project
  check: canonical/SEO untouched, neutral filenames, production
  wording, no name in UI, SVG/Lucide icons only (no new icons).
  Legal/deployment paused by owner, registration closed.

## Batch 70 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (22.09 and 22.10 stay partial; no promotion).
Batches 34-70 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 70: performance and CI validation evidence reports added
  to the assurance report generator (22.09/22.10 —
  `npm run release:assurance`, deterministic JSON by default or
  `--format markdown`,
  `--report security|accessibility|performance|ci|all`, built from
  the traceability inventory only, reusing the feature-matrix
  `normalizeItems`/`STATUSES` validation; the Batch 69 security
  and accessibility reports are unchanged in controls and counts).
  Each new report is an explicit ordered control list mapping
  every control to one traceability item id, with the control's
  mapped code and test evidence paths carried into the report:
  performance 7 controls — performance/load testing (19.15),
  SSE/concurrency tests (19.11), SSE progress streaming (8.06),
  scheduled workflow processing (12.11), cross-browser
  compatibility (17.20), failure injection (19.12),
  error/failure journeys (20.12) — currently 4/7 verified
  (57.1%), 3 partial (19.15, 19.12, 20.12), NOT READY; CI
  validation evidence 12 controls — GitHub Actions CI (19.17),
  TypeScript/ESLint/Prettier (19.01), unit and domain tests
  (19.02), API/integration tests (19.03), database/migration
  tests (19.04), Redis/worker/outbox tests (19.05), API contract
  tests (19.06), cross-browser E2E tests (19.08), scheduled
  regression/security checks (19.18), test artifact/report
  collection (19.19), test environment isolation/cleanup
  (19.20), failed-release blocking (21.10) — currently 9/12
  verified (75%), 3 partial (19.18, 19.20, 21.10), NOT READY.
  Per report: ordered controls with item id/title/stage/status
  and evidence paths, counts by status, verified percentage,
  unverified controls listed as blockers, declared manual gaps
  and sorted reasons; READY only when every selected control is
  verified and no manual gap remains, so manual gaps alone keep
  a report NOT READY; registration closed; no timestamp,
  network, tag or deployment. Fail-closed: malformed inventory,
  duplicate item ids, unknown status, malformed report
  definitions (duplicate controls, malformed ids, duplicate or
  empty manual gaps) or a control referencing a missing
  traceability item exit non-zero and write nothing; unknown,
  duplicate or positional CLI arguments are refused, and the
  `--report` validation is derived from the declared report ids.
  Tests: declared controls for all four reports verified against
  the real inventory with pinned counts, counts/blockers/NOT
  READY for gated, partial and not-started controls,
  manual-gaps-alone NOT READY, READY only on an all-verified
  no-gap fixture, per-report selection including performance and
  ci, determinism with no timestamp, Markdown rendering with
  pipe escaping, missing-id and malformed-input refusal, CLI
  exit codes with no file written on failure, package-script
  wiring (already present from Batch 69, unchanged). Honest
  limits: living reports derived from the inventory only, not a
  final performance report or CI validation evidence — declared
  manual gaps stay in the reports until the evidence exists: no
  production-like load test, no release-candidate performance
  report and no server running, isolated performance/soak
  scripts are workflow_dispatch only and assert regression
  limits rather than production load targets, no exact-candidate
  final CI evidence for a release, local batches 34-70 are
  unpushed so no exact-head CI exists on the current head,
  hosted scheduled-run execution evidence is pending, and
  workflow files were not edited; no exact-head CI result is
  claimed for either report; recruiter and referral surfaces
  stay flagged off and uncovered; registration closed (B-03).
  Cross-project check: canonical/SEO untouched, neutral
  filenames, production wording, no name in UI, SVG/Lucide icons
  only (no new icons). Legal/deployment paused by owner,
  registration closed.

## Batch 71 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (22.11, 22.14 and 22.15 stay partial; no promotion).
Batches 34-71 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 71: final release-readiness report generator (22.11/22.14/22.15
  — `npm run release:final-report`, deterministic JSON by default or
  `--format markdown`, built from explicit inputs only: `--version`,
  `--commit` and `--date` validated exactly as the release evidence
  manifest validates them, repeatable `--artifact <path>` hashed with
  SHA-256 and size, optional `--ci-run-id`/`--ci-run-url`, the
  traceability inventory and the active-blocker table in
  `docs/BLOCKERS.md`, reusing the feature-matrix
  `normalizeItems`/`STATUSES`, the blocker-report
  `parseActiveBlockers`/`normalizeBlockers` and the evidence-manifest
  validators/`collectArtifacts`/`normalizeArtifacts` rather than
  duplicating them; those helpers are now exported from their modules).
  The report carries the release candidate artifact report
  (version/commit/date/CI reference and every retained artifact with
  SHA-256 and size; with zero artifacts it honestly states no release
  candidate artifacts are retained, `artifacts: []`, and invents none),
  the completion percentage recomputed from the traceability inventory
  only (total, counts by status, verified percentage as verified/total
  with no partial credit, and per-stage verified/total/percentage —
  currently 156/328 verified (47.6%), partial 158, gated 12, not-started
  2, Stages 1-4 50/57), and the final release-readiness conclusion:
  READY only when every item is verified, zero active blockers remain,
  at least one artifact is retained and a CI run reference is supplied;
  otherwise NOT READY with every reason listed and sorted (unverified
  count by status, the 12 gated item ids, active blocker ids
  B-03/B-05/B-06/B-07/B-08, no retained artifacts and no CI evidence on
  the current inputs), registration closed stated either way. Declared
  manual gaps stay in the report: no release candidate has been cut (no
  RC tag, no GitHub Release), no exact-head CI exists on the current
  local head because local batches 34-71 are unpushed, legal gate B-03,
  provider gate B-06 and server gate B-05 remain open, and owner
  approval is required before any tag, GitHub Release or main sync. No
  generated timestamp (the date is an explicit input only), no network,
  tag or deployment. Fail-closed: malformed inventory, duplicate item
  ids, unknown status, malformed blockers document, invalid
  version/commit/date/CI inputs, duplicate/malformed artifact records
  and missing/empty artifact files exit non-zero and write nothing;
  unknown, duplicate or positional CLI arguments are refused
  (`--artifact` is the only repeatable flag). Tests: real-inventory
  shape pinned (156/328, 47.6%, NOT READY, reasons include gated ids,
  active blockers, no artifacts and no CI), READY only on an
  all-verified fixture with zero blockers, a retained artifact and a CI
  reference, each NOT READY reason independently, completion percentage
  with no partial credit and per-stage percentages, zero-artifact
  honesty, artifact hashing/sorting, determinism with no timestamp,
  Markdown rendering with pipe escaping, malformed-input refusal, CLI
  exit codes with no file written on failure, package-script wiring.
  Honest limits: a living report from explicit inputs and the inventory
  only — it cuts no release candidate, retains no artifact by itself,
  claims no exact-head CI result for batches 34-71, and does not open
  registration (B-03), activate any provider (B-06), start a server
  (B-05) or unflag the recruiter/referral surfaces. Cross-project check:
  canonical/SEO untouched, neutral filenames, production wording, no
  name in UI, SVG/Lucide icons only (no new icons, no UI change).
  Legal/deployment paused by owner, registration closed.

## Batch 72 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 158, gated 12,
not-started 2 (22.13 and 20.14 stay partial; no promotion).
Batches 34-72 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 72: final engineering review and independent quality review
  report generator (22.13/20.14 —
  `npm run release:engineering-review`, deterministic JSON by default
  or `--format markdown`, `--report final-engineering`,
  `--report independent-quality` or `--report all`, built from the
  traceability inventory only, reusing the feature-matrix
  `normalizeItems`/`STATUSES` rather than duplicating them). Each
  report is an explicit ordered list of review areas mapping to
  exactly one traceability item (final engineering: 14 areas from the
  branch/file audit and technical debt through static checks,
  unit/API/database/contract/browser tests, CI, final regression,
  release-candidate workflow, failed-release blocking, feature matrix
  and blocker report — currently 9/14 verified, 64.3%; independent
  quality: 12 areas across candidate/admin journeys, authorization
  and privacy, browser/device accessibility, error journeys, final
  regression and the journey/security/accessibility/CI reports —
  currently 0/12 verified), with each area's item id/title/stage/
  status and mapped code/test evidence paths. Both reports carry the
  whole-inventory summary: 156/328 verified (47.6%, verified/total
  with no partial credit), partial 158, gated 12, not-started 2,
  per-stage verified/total/percentage, complete stages 1 and 3,
  incomplete stages 2 and 4-22, Stages 1-4 50/57, the 12 gated and
  2 not-started item ids, and evidence coverage (code evidence
  328/328, test evidence 311/328, the 17 items without test evidence
  listed explicitly, mapping incomplete). READY only when every
  review area and every inventory item is verified, the evidence
  mapping is complete and no manual gap is declared; otherwise NOT
  READY with every reason listed and sorted, registration closed
  either way. Declared manual gaps stay in the reports: no final
  engineering review or independent quality review of the complete
  application at a release candidate has happened, no release
  candidate has been cut, no exact-head CI exists on the current
  local head because local batches 34-72 are unpushed, and recruiter
  and referral surfaces stay flagged off. The stale unpushed-batch
  range in the assurance and final-readiness generators was corrected
  to batches 34-72 in the same batch. No generated timestamp, no
  network, tag or deployment. Fail-closed: malformed inventory,
  duplicate item ids, unknown status, malformed report definition, a
  review area referencing a missing traceability item, or unknown,
  duplicate or positional CLI arguments exit non-zero and write
  nothing. Tests: real-inventory shape pinned (156/328, 47.6%, NOT
  READY, complete/incomplete stages, gated/not-started ids, evidence
  coverage, 9/14 and 0/12 areas), READY only on an all-verified
  fixture with complete evidence mapping and no manual gaps, manual
  gaps alone and incomplete evidence mapping alone each keep NOT
  READY, determinism with no timestamp, Markdown rendering with pipe
  escaping, malformed-input refusal, CLI exit codes with no file
  written on failure, package-script wiring. Honest limits: a living
  report from the inventory only — it reads no source code, runs no
  test, browser or audit session, is not a final engineering review
  or an independent quality review of a release candidate, claims no
  exact-head CI result for batches 34-72, and does not open
  registration (B-03), activate any provider (B-06), start a server
  (B-05) or unflag the recruiter/referral surfaces. Cross-project
  check: canonical/SEO untouched, neutral filenames, production
  wording, no name in UI, SVG/Lucide icons only (no new icons, no UI
  change). Legal/deployment paused by owner, registration closed.

## Batch 73 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (12.13 moved not-started to partial on offline parser
evidence only; 19.13 stays partial; no promotion). Batches 34-73
items all stay partial pending exact-head CI and owner acceptance.
Deployment-readiness estimate unchanged **~82%** (estimate).

- Batch 73: offline Outlook job-alert parser and provider mock
  coverage (12.13/19.13). Card extraction shared by the Gmail and
  Outlook parsers moved to `packages/providers/src/email/alerts.ts`
  (sender-domain allowlist, canonical board-link rebuilding, digest
  card extraction, low-confidence snippets); the Gmail provider keeps
  its message shape and API walk and its fixture suite passes
  unchanged. New `packages/providers/src/email/outlook.ts` parses the
  Microsoft Graph message shape only: allowlisted alert sender
  domains, the actual sender wins over any on-behalf identity,
  display-name spoofing and look-alike domains yield nothing, only
  HTML bodies within a 1,000,000-character cap are parsed,
  attachments are never read, and cards are attributed to the new
  `outlook` source id (labelled, snippet-only, never a launch
  candidate, denied by the permission policy like every non-candidate
  source). The registered Outlook provider is always unavailable with
  an explicit reason, accepts no credentials and makes no network
  request, so the registry lists it honestly instead of hiding it and
  `missingProviders` still reports only `foundit`/`cutshort`. Tests:
  synthetic Graph fixtures for extraction, spoofing, on-behalf
  precedence, body type/size bounds, unsafe links and the
  always-unavailable provider with zero network calls, plus a
  registry assertion; the suite runs in `test:domain`. Release
  report generators and their pinned inventory counts updated to
  partial 159 / not-started 1, test evidence 312/328, unpushed range
  batches 34-73. Honest limits: no mailbox is connected, no OAuth
  consent, token lifecycle or read-only sync exists, and activation
  still needs Microsoft publisher verification, approved legal pages
  (B-03) and recorded permitted-use evidence (B-06); mock coverage
  does not establish live behaviour, and no exact-head CI is claimed
  for batches 34-73. Registration stays closed (B-03), no provider
  is activated (B-06), recruiter and referral surfaces stay flagged
  off. Cross-project check: canonical/SEO untouched, neutral
  filenames, production wording, no name in UI, SVG/Lucide icons
  only (no new icons, no UI change). Legal/deployment paused by
  owner, registration closed.

## Batch 74 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (16.11 and 17.12 stay partial; no promotion).
Batches 34-74 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 74: CMS admin registry view and NoticeState children
  migration (16.11/17.12). The admin panel gains a read-only
  content registry section, shown only with `analytics:read` like
  the other read-only admin sections (release status, system
  health, providers, AI usage), listing every registry entry from
  the new pure `contentAdminSummary` helper in
  `apps/web/src/lib/content-registry.ts`: slug, route, editorial
  status, version, allowed next transitions and validation
  problems (count and text, or an explicit no-problems state).
  Copy in English, Telugu and Hindi states honestly that
  publishing still means a reviewed code change; there is no
  database editor, scheduling or per-entry author, and no author
  or date is claimed. The static registry is the real data, so
  nothing is invented for preview; candidates and roles without
  the permission never see the section. Telugu/Hindi copy is not
  native-reviewed. Unit tests cover the summary against the real
  registry, transitions and problems for an unpublished entry,
  and the duplicate-slug / invalid-published refusals. Separately,
  `NoticeState` in `ui-states.tsx` now accepts `children` as an
  exclusive alternative to the `message` string, rendering the
  exact same `<p>`, role, class and id, and 32 remaining bare
  multiline/children `role="alert|status"` notices migrated to it
  across 16 components with copy, layout and live-region
  behaviour unchanged; the shrink-only baseline in
  `scripts/tests/design-system-doc.test.ts` drops from 47 to 15
  and `docs/architecture/DESIGN-SYSTEM.md` records the remainder:
  route-level states, sites with controls, extra live-region
  attributes `NoticeState` does not pass through, inline span
  badges, and what-failed + detail errors that belong to
  `ErrorState` after a copy-reviewed pass. Release report
  generators and their pinned unpushed range updated to batches
  34-74. Honest limits: no CMS editor exists, content still
  publishes by reviewed code change, 15 bare role sites remain
  for the reasons above, and no exact-head CI is claimed for
  batches 34-74. Registration stays closed (B-03), no provider
  or AI surface is activated, recruiter and referral surfaces
  stay flagged off, no auto-apply, photos stay owner-only.
  Cross-project check: canonical/SEO untouched, neutral
  filenames, production wording, no name in UI, SVG/Lucide icons
  only (no new icons). Legal/deployment paused by owner,
  registration closed.

## Batch 75 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (17.11, 17.12 and 17.02 stay partial; no promotion).
Batches 34-75 items all stay partial pending exact-head CI and
owner acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 75: operating-system reduced-motion guard and NoticeState
  live-region passthrough (17.11/17.12/17.02). The in-app
  reduced-motion setting already collapsed every animation and
  transition through `:root[data-reduced-motion='true']` in
  `globals.css`, but the operating-system
  `prefers-reduced-motion: reduce` preference only stopped the
  animations individual stylesheets remembered to name (spinners,
  route loader/skeleton, drawer, progress bar), so plain transitions
  — navigation and job-card hovers, button and input border colours —
  kept running for people who had already asked their system for
  reduced motion. `globals.css` now applies the same universal guard
  (scroll behaviour, animation/transition delay, duration and
  iteration count) under the OS media query; durations collapse
  instead of `animation: none` so end states still land where the
  unanimated layout puts them, and entrance animations remain
  declared under `no-preference`. Separately, `NoticeState` in
  `ui-states.tsx` now passes optional `ariaLive`, `ariaAtomic` and
  `lang` through to the same `<p>` (omitted when not supplied), and
  the four notices that declared those attributes migrated to it —
  feedback-recorded and source-availability in the search view, the
  check-inbox notice in the account form, and the onboarding step
  status in the profile editor — plus two what-failed + detail
  errors (verification claims, resume corrections) moved to
  `ErrorState` inline with identical rendered text. Copy, layout
  and live-region behaviour are unchanged; the shrink-only baseline
  in `scripts/tests/design-system-doc.test.ts` drops from 15 to 9
  and gains a reduced-motion guard test asserting both guards carry
  the same declarations, and `docs/architecture/DESIGN-SYSTEM.md`
  records the remainder (route-level states, live regions
  containing retry/refresh controls, inline span badges) and the
  motion rule. No new copy, so no new English/Telugu/Hindi strings.
  Release report generators and their pinned unpushed range updated
  to batches 34-75, and test-evidence coverage moves to 313/328 as
  17.11 gains a named test. Honest limits: motion is guarded, not visually
  re-accepted — no browser or visual-baseline run was done locally,
  and the sign-in visual baselines (captured with reduced motion)
  may need regeneration on the CI image if a settled end state
  differs; 9 bare role sites remain for the reasons above; and no
  exact-head CI is claimed for batches 34-75. Registration stays
  closed (B-03), no provider or AI surface is activated, recruiter
  and referral surfaces stay flagged off, no auto-apply, photos
  stay owner-only. Cross-project check: canonical/SEO untouched,
  neutral filenames, production wording, no name in UI, SVG/Lucide
  icons only (no new icons). Legal/deployment paused by owner,
  registration closed.

## Batch 76 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (17.13, 17.14, 17.15 and 4.06 stay partial; no
promotion). Batches 34-76 items all stay partial pending exact-head
CI and owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 76: career-links and resume-preview localization
  (17.13/17.14/17.15/4.06). The career-resources screen and both
  resume previews were still hard-coded English, so a Telugu or
  Hindi user read them untranslated. All of their copy — career
  links heading, intro, filter label/placeholder, the four resource
  categories and the no-matches message; DOCX preview open/close,
  region label, text-only note and text label; PDF preview
  open/close, loading, unavailable, page-ready status, page group
  label and previous/next — now comes from the en/te/hi catalogue
  (23 new keys), with English byte-identical to the shipped copy so
  existing browser journeys are unchanged. The resource filter
  matches the category in the interface language and in English, and
  the two-slot messages fill the count before the user-typed filter
  so typed text can never be mistaken for the count slot. The
  shrink-only hard-coded-string baseline in
  `scripts/ci/check-localization-coverage.mjs` drops from 299 to 290
  and the three files leave the debt list entirely; a catalogue
  regression test pins the new keys, the unchanged English and the
  interpolation behaviour. Release report generators and their pinned
  unpushed range updated to batches 34-76. Honest limits: 290
  hard-coded strings remain on other screens (profile editor, saved
  leads, dashboard, interview organizer and others), match dimension
  labels/reasons still arrive as English data from the matching
  engine, Telugu/Hindi copy is not native-reviewed, and no
  exact-head CI is claimed for batches 34-76. Registration stays
  closed (B-03), no provider or AI surface is activated, recruiter
  and referral surfaces stay flagged off, no auto-apply, photos stay
  owner-only. Cross-project check: canonical/SEO untouched, neutral
  filenames, production wording, no name in UI, SVG/Lucide icons only
  (no new icons). Legal/deployment paused by owner, registration
  closed.

## Batch 77 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (17.13, 17.14 and 17.15 stay partial; no promotion).
Batches 34-77 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 77: dashboard localization (17.13/17.14/17.15). The
  dashboard was the largest remaining counted hard-coded screen, so
  all of its copy — greeting and freshness/refresh, hero, stat
  labels and hints, recommended jobs and match badge, recent
  activity (searched/saved/resume entries), top skills, recent
  searches and known run statuses, career-progress checklist,
  profile-completeness basis/note/checklist labels, the unavailable
  assistant panel, quick actions, pro tip and footer quote — now
  comes from the en/te/hi catalogue (74 new keys, plus the existing
  find-jobs and loading keys), with English byte-identical to the
  shipped copy so existing browser journeys are unchanged. Activity
  entries fill user-entered query/title/company through functions
  and count-first ordering so typed text can never be mistaken for
  a slot, completeness labels map by check id, and unknown run
  statuses still render as received. The shrink-only
  hard-coded-string baseline in
  `scripts/ci/check-localization-coverage.mjs` drops from 290 to 254
  and the dashboard leaves the debt list entirely; a catalogue
  regression test pins the new keys, the unchanged English and the
  interpolation behaviour. Release report generators and their
  pinned unpushed range updated to batches 34-77. Honest limits:
  254 hard-coded strings remain on other screens (saved leads,
  profile editor, interview organizer and others), match dimension
  labels/reasons still arrive as English data from the matching
  engine, Telugu/Hindi copy is not native-reviewed, and no
  exact-head CI is claimed for batches 34-77. Registration stays
  closed (B-03), no provider or AI surface is activated, recruiter
  and referral surfaces stay flagged off, no auto-apply, photos stay
  owner-only. Cross-project check: canonical/SEO untouched, neutral
  filenames, production wording, no name in UI, SVG/Lucide icons only
  (no new icons). Legal/deployment paused by owner, registration
  closed.

## Batch 78 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (17.13, 17.14 and 17.15 stay partial; no promotion).
Batches 34-78 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 78: interview-organizer and preparation localization
  (17.13/17.14/17.15). The interview organizer and the preparation
  screen header/review were still hard-coded English, so a Telugu or
  Hindi user read them untranslated. All of their copy — organizer
  heading/intro, add/edit round, load/refresh errors and retry,
  format and status values and options, interviewer label (following
  the contact count), preparation checklist states, reminder saved
  note and form note, resume attachment count, contacts, checklist
  items, attach-resume options, notes, round-changed notice, save
  states and the date/time-zone validation errors; preparation
  eyebrow/heading, edit profile, preparing/error/retain states,
  rules-based review line, empty state, review checklist and check
  states, clarify/practice headings, assessment limits, saved-profile
  evidence label and the answer-draft kind labels — now comes from
  the en/te/hi catalogue (87 new keys, plus the existing interview
  rounds, retrying and refresh keys), with English byte-identical to
  the shipped copy, including the lowercase format/status values on
  a saved round and the answer-kind slugs, so existing browser
  journeys are unchanged. User-entered round titles, checklist
  labels and contact counts fill slots through functions so typed
  text can never be mistaken for a slot. The shrink-only
  hard-coded-string baseline in
  `scripts/ci/check-localization-coverage.mjs` drops from 254 to 210
  and both files leave the debt list entirely; a catalogue
  regression test pins the new keys, the unchanged English, the
  interviewer count forms and the interpolation behaviour. Release
  report generators and their pinned unpushed range updated to
  batches 34-78. Honest limits: 210 hard-coded strings remain on
  other screens (saved leads, profile editor, resume panel and
  others), preparation check titles/details, questions, limitations
  and practice content still arrive as English data from the
  preparation engine, Telugu/Hindi copy is not native-reviewed, and
  no exact-head CI is claimed for batches 34-78. Registration stays
  closed (B-03), no provider or AI surface is activated, recruiter
  and referral surfaces stay flagged off, no auto-apply, photos stay
  owner-only. Cross-project check: canonical/SEO untouched, neutral
  filenames, production wording, no name in UI, SVG/Lucide icons only
  (no new icons). Legal/deployment paused by owner, registration
  closed.

## Batch 79 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (17.13, 17.14 and 17.15 stay partial; no promotion).
Batches 34-79 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 79: saved-leads and applications localization
  (17.13/17.14/17.15). The saved-leads screen — the largest remaining
  hard-coded debt — was still English only, so a Telugu or Hindi user
  read the shortlist, the applications list and the lead detail
  untranslated. All of its copy — save/undo controls, status labels
  for the full pipeline, lead header, job details, application
  timeline (recorded/changed-from-to/revision lines), candidate-
  reported application evidence and its record form (including the
  lowercase confidence values and the default application method),
  application actions and their confirmations, match-evidence and
  job-description headings, documents, saved-job tags, notes, the
  not-yet-available insights panel, list tabs, loading/error/empty
  states for both scopes, match percentage and pagination — now comes
  from the en/te/hi catalogue (147 new keys, plus the existing
  applications, find-jobs, retry and loading keys), with English
  byte-identical to the shipped copy so existing browser journeys are
  unchanged. A new `localizedValues` helper fills two-slot messages
  (changed-from-to, empty-status naming the populated sibling, resume
  uploaded line) in one pass, so a substituted value that itself
  looks like a slot marker is never refilled. The shrink-only
  hard-coded-string baseline in
  `scripts/ci/check-localization-coverage.mjs` drops from 210 to 130
  and saved-leads leaves the debt list entirely; a catalogue
  regression test pins the new keys, the unchanged English and the
  two-slot interpolation behaviour. Release report generators and
  their pinned unpushed range updated to batches 34-79. Honest
  limits: 130 hard-coded strings remain on other screens (profile
  editor, resume panel and others), job titles, companies,
  descriptions, notes, tags and recorded evidence stay as entered or
  received (source board names are proper nouns), match dimension
  labels/reasons still arrive as English data from the matching
  engine, Telugu/Hindi copy is not native-reviewed, and no exact-head
  CI is claimed for batches 34-79. Registration stays closed (B-03),
  no provider or AI surface is activated, recruiter and referral
  surfaces stay flagged off, no auto-apply, photos stay owner-only.
  Cross-project check: canonical/SEO untouched, neutral filenames,
  production wording, no name in UI, SVG/Lucide icons only (no new
  icons). Legal/deployment paused by owner, registration closed.

## Batch 80 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (17.13, 17.14 and 17.15 stay partial; no promotion).
Batches 34-80 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 80: profile editor localization (17.13/17.14/17.15). The
  candidate profile screen — the largest remaining hard-coded debt —
  was still English only, so a Telugu or Hindi user set up and edited
  their profile untranslated. All of its copy — the guided setup
  steps, titles, descriptions and progress line, contact fields,
  profile picture upload/remove controls and their validation and
  result messages, career stage and segment hints, education,
  experience and project help text, job preferences, salary and
  currency fields, employment types, application details,
  availability and contact options, accessibility preference,
  save/discard controls, confirmations, loading and error states —
  now comes from the en/te/hi catalogue (85 new keys, plus the
  existing employment-type, field-label, skills, education, projects
  and retry keys), with English byte-identical to the shipped copy
  so existing browser journeys are unchanged. The step progress line
  fills its three slots in one pass through `localizedValues`, so a
  substituted value that itself looks like a slot marker is never
  refilled, and the form and heading carry the interface language
  for assistive technology while server error detail stays marked
  as language-undetermined. The shrink-only hard-coded-string
  baseline in `scripts/ci/check-localization-coverage.mjs` drops
  from 130 to 71 and the profile editor leaves the debt list
  entirely; a catalogue regression test pins the new keys, the
  unchanged English and the three-slot interpolation behaviour.
  Release report generators and their pinned unpushed range updated
  to batches 34-80. Honest limits: 71 hard-coded strings remain on
  other screens (resume panel, profile privacy claims and others),
  the resume panel and privacy-claims sections embedded in this
  screen are still English only, profile values stay as entered,
  server error detail still arrives as English text, match
  dimension labels/reasons still arrive as English data from the
  matching engine, Telugu/Hindi copy is not native-reviewed, and no
  exact-head CI is claimed for batches 34-80. Registration stays
  closed (B-03), no provider or AI surface is activated, recruiter
  and referral surfaces stay flagged off, no auto-apply, photos
  stay owner-only. Cross-project check: canonical/SEO untouched,
  neutral filenames, production wording, no name in UI, SVG/Lucide
  icons only (no new icons). Legal/deployment paused by owner,
  registration closed.

## Batch 81 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (17.13, 17.14 and 17.15 stay partial; no promotion).
Batches 34-81 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 81: resume panel and profile privacy claims localization
  (17.13/17.14/17.15). The two largest remaining hard-coded debts —
  the resume panel and the profile visibility / verification claims
  sections embedded in the profile screen — were still English only,
  so a Telugu or Hindi user uploaded and reviewed resumes and
  managed their claims untranslated. All of their copy — draft field
  labels and selection, upload form, series and filter controls,
  resume labels, known status values (unknown statuses render as
  received), recover/cancel/delete controls and confirmations,
  processing and error states, download and extracted-text controls,
  visibility options, claim types, claim form, placeholders and
  result messages — now comes from the en/te/hi catalogue (100 new
  keys, plus the existing retry key), with English byte-identical
  to the shipped copy so existing browser journeys are unchanged.
  Multi-slot labels fill in one pass through `localizedValues`, so a
  substituted value that itself looks like a slot marker is never
  refilled; the sections carry the interface language for assistive
  technology while server error detail and extracted values stay
  marked as language-undetermined. Claim result messages are stored
  as catalogue keys, so they follow a language switch. The claim
  delete request also now sends the CSRF token header every other
  mutation sends; without it the API rejected the delete. The
  shrink-only hard-coded-string baseline in
  `scripts/ci/check-localization-coverage.mjs` drops from 71 to 27
  and both components leave the debt list entirely; a catalogue
  regression test pins the new keys, the unchanged English and the
  slot interpolation behaviour. Release report generators and their
  pinned unpushed range updated to batches 34-81. Honest limits: 27
  hard-coded strings remain on other screens (job search, resume
  field corrections, matching, dashboard shell and brand logo),
  resume and claim values stay as entered, server error detail
  still arrives as English text, match dimension labels/reasons
  still arrive as English data from the matching engine,
  Telugu/Hindi copy is not native-reviewed, and no exact-head CI is
  claimed for batches 34-81. Registration stays closed (B-03), no
  provider or AI surface is activated, recruiter and referral
  surfaces stay flagged off, no auto-apply, photos stay owner-only.
  Cross-project check: canonical/SEO untouched, neutral filenames,
  production wording, no name in UI, SVG/Lucide icons only (no new
  icons). Legal/deployment paused by owner, registration closed.

## Batch 82 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (17.13, 17.14 and 17.15 stay partial; no promotion).
Batches 34-82 items all stay partial pending exact-head CI and owner
acceptance. Deployment-readiness estimate unchanged **~82%**
(estimate).

- Batch 82: remaining localization debt cleared (17.13/17.14/17.15).
  The last five hard-coded files — job search, resume field
  corrections, the matching transparency page, the dashboard shell
  and the brand logo — moved all of their user-visible copy into the
  en/te/hi catalogue (88 new keys), so the shrink-only
  hard-coded-string baseline in
  `scripts/ci/check-localization-coverage.mjs` drops from 27 to 0
  and the debt list is empty; the checker and its test now pin zero,
  so any new hard-coded string fails instead of re-opening the debt.
  English is byte-identical to the shipped copy (including lowercase
  run-status and source-outcome values and the match dimension
  labels) so existing browser journeys are unchanged, with one
  deliberate exception: the interface-language help text no longer
  claims many screens remain in English, because that stopped being
  true; it now says job postings and some source details remain in
  their published language. Match dimension labels are localized by
  the stable dimension id in both the transparency page and the
  per-job match breakdown (unknown dimensions render as received);
  dimension explanations on the transparency page are catalogue copy
  keyed the same way. Known search run statuses and source outcomes
  are localized by stable id, unknown statuses render as received.
  Slot messages fill through `localizedValue`, so substituted text
  that itself looks like a slot marker is never refilled. Sections
  carry the interface language for assistive technology; per-job
  match reasons, exclusion text, salary and trust detail still
  arrive as English engine/source data and stay marked as such
  (`lang="und"`/`lang="en"`), source names and the brand name stay
  proper nouns (the brand name is catalogue copy, identical in every
  language, and recorded in the catalogue test's Latin-only set),
  and the stored "Saved target roles" run label stays English API
  data so source queries never change with the interface language.
  A catalogue regression test pins the new keys, distinct te/hi
  copy, the unchanged English and slot behaviour. Release report
  generators and their pinned unpushed range updated to batches
  34-82. Honest limits: hard-coded interface copy is zero by the
  checker, but engine/source detail (match reasons, salary, trust
  observations, job postings, resource-guide content) still arrives
  in English, Telugu/Hindi copy is not native-reviewed, and no
  exact-head CI is claimed for batches 34-82. Registration stays
  closed (B-03), no provider or AI surface is activated, recruiter
  and referral surfaces stay flagged off, no auto-apply, photos
  stay owner-only. Cross-project check: canonical/SEO untouched,
  neutral filenames, production wording, no name in UI, SVG/Lucide
  icons only (no new icons). Legal/deployment paused by owner,
  registration closed.

## Batch 83 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (15.11, 17.02 and 17.12 stay partial, 19.14 stays
gated; no promotion). Batches 34-83 items all stay partial or gated
pending exact-head CI and owner acceptance.
Deployment-readiness estimate unchanged **~82%** (estimate).

- Batch 83: Skills and AI Assistant routes replace the last two
  disabled "Soon" navigation items (15.11, 17.02, 17.12; 19.14 stays
  gated). `/skills` shows the candidate's own missing skills from the
  existing insights data and the existing skill study plan with its
  full create/update/delete behaviour; the gap list and study plan
  were extracted into one shared component so Career insights and
  Skills read and write the same records through the same code, with
  no duplicated logic and no fabricated courses or learning content.
  `/ai-assistant` is an honest status page, not a chat: it reports
  the real AI state from the session (off unless the deployment
  enables it, unknown treated as off), states that CareerScope never
  applies on the candidate's behalf, and links the tools that already
  exist — resume bullet wording in the resume builder, deterministic
  preparation and mock interview practice, the application email
  check, and matching transparency. No new provider call, model
  claim or auto-apply path is added. Both routes use the Clean Light
  Navy and Mobile 1 tokens with Lucide SVG icons only, loader, error
  and empty states from the shared ui-states, and 23 new en/te/hi
  catalogue keys (the hard-coded-string baseline stays 0; the dead
  "Soon"/"Not yet available" keys and disabled-nav styles are
  removed). The sidebar, compact mobile navigation and command
  palette now link all twelve items to real routes; the browser
  navigation assertions pin twelve destinations, zero disabled items
  and full keyboard reachability. Preview invents nothing for the
  new routes: insights and study-plan reads stay honestly empty,
  study-plan writes are refused, and the preview session reports AI
  off and registration closed, pinned by a preview regression test.
  Release report generators and their pinned unpushed range updated
  to batches 34-83. Honest limits: learning-path content itself
  (courses, resources, recommendations) still does not exist and is
  never fabricated, there is no chat assistant or enabled AI feature
  (19.14 AI output evaluations stay gated until an AI feature is
  enabled under separate approval), Telugu/Hindi copy is not
  native-reviewed, and no exact-head CI is claimed for batches
  34-83. Registration stays closed (B-03), no provider or AI surface
  is activated, recruiter and referral surfaces stay flagged off, no
  auto-apply, photos stay owner-only. Cross-project check:
  canonical/SEO untouched (authenticated routes), neutral filenames,
  production wording, no name in UI, SVG/Lucide icons only. Legal
  and deployment paused by owner, registration closed.

## Batch 84 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (5.08 and 6.10 stay partial; no promotion).
Batches 34-84 items all stay partial or gated pending exact-head CI
and owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 84: candidate reporting reaches moderators, and per-source
  normalization acceptance is pinned (6.10, 5.08). A
  suspicious-posting feedback reason now opens a moderation case in
  the same transaction as the feedback write, so a report can never
  be recorded without reaching the moderator queue or the reverse;
  the case subject is the posting fingerprint moderator
  hide/restore already filters on, one open case per reporter and
  posting (repeat reports idempotent, a report after a moderator
  decision opens a fresh case), and no free-text details are
  stored. The other four reasons stay personal relevance/quality
  signals and open no case. A report alone never hides the posting
  or changes application status; only a moderator decision can
  hide it, and changing the personal reason afterwards neither
  duplicates nor withdraws a case already with moderators. The
  response gains `reportedForReview`, the job card confirmation
  for a suspicious report says in en/te/hi that the report was
  sent for review and the posting stays visible unless a moderator
  decides otherwise (one new catalogue key; hard-coded baseline
  stays 0), and OpenAPI/API-SURFACE/PRIVACY describe the new
  behaviour. Separately, a normalization acceptance matrix now
  exercises a minimal listing from every registered provider
  source through the canonical Job shape — schema-valid,
  provenance preserved, salary/posting date/full-description never
  invented, apply link falling back to the source link — with the
  two vocabulary-only sources (`foundit`, `cutshort`) asserted
  explicit, plus same-posting cross-source fingerprint equality
  for deduplication. Release report generators and their pinned
  unpushed range updated to batches 34-84. Honest limits: no
  moderator has reviewed a real report and no live provider data
  exists, so false-positive behaviour on real postings is
  unproven; the normalization matrix uses synthetic minimal
  listings offline and activates no provider (permitted use stays
  B-06); Telugu/Hindi copy is not native-reviewed; and no
  exact-head CI is claimed for batches 34-84. Registration stays
  closed (B-03), no provider or AI surface is activated, recruiter
  and referral surfaces stay flagged off, no auto-apply, photos
  stay owner-only. Cross-project check: canonical/SEO untouched
  (authenticated surface), neutral filenames, production wording,
  no name in UI, SVG/Lucide icons only (no new icons). Legal and
  deployment paused by owner, registration closed.

## Batch 85 (2026-12-21, local only — exact-head CI pending, not pushed)

Verified **156/328 (47.6%)** unchanged; partial 159, gated 12,
not-started 1 (15.03, 5.04 and 5.05 stay partial; no promotion).
Batches 34-85 items all stay partial or gated pending exact-head CI
and owner acceptance. Deployment-readiness estimate unchanged
**~82%** (estimate).

- Batch 85: compensation breakdown states what boards actually
  stated (15.03, 5.04, 5.05). Ashby equity stated as a percentage
  component (`EquityPercentage`) was previously recorded as an
  unquantified "other" component and shown as not quantified; it is
  now an equity component with a preserved percent unit, no currency
  and no period, quantified as a percentage only and never
  annualised or summed into a cash total. Lever and Recruitee stated
  salary ranges are now also recorded as the base compensation
  component (an explicit zero Lever bound is preserved, as on
  Ashby), with no bonus or equity inferred where the board states
  none. Components are normalised at the provider boundary like the
  salary itself: non-finite or negative bounds drop to unquantified,
  currency codes normalise, reversed bounds order, percentage
  components carry no currency/period, and the list is capped at
  the schema maximum of 20. The job-card breakdown now shows full
  ranges instead of one bound, a stated percentage as a percentage,
  an unquantified component as not quantified with its source
  wording, and a total only when every component sums in one
  currency; its labels are en/te/hi catalogue copy (7 new keys,
  hard-coded baseline stays 0). Release report generators and
  their pinned unpushed range updated to batches 34-85. Honest
  limits: this is offline fixture evidence only, no provider is
  activated and no live salary observation exists (permitted use
  stays B-06), other boards still state no bonus/equity components,
  Telugu/Hindi copy is not native-reviewed, and no exact-head CI is
  claimed for batches 34-85. Registration stays closed (B-03), no
  provider or AI surface is activated, recruiter and referral
  surfaces stay flagged off, no auto-apply, photos stay owner-only.
  Cross-project check: canonical/SEO untouched (authenticated
  surface), neutral filenames, production wording, no name in UI,
  SVG/Lucide icons only (no new icons). Legal and deployment paused
  by owner, registration closed.

## Batches 34-85 push + promotion (2026-12-21, CI #1225 green)

Verified **156/328 (47.6%) → 161/328 (49.1%)**; partial 159 → 154,
gated 12, not-started 1. Stages 1-4 unchanged 50/57.
Deployment-readiness estimate unchanged **~82%** (estimate).

- Batches 34-85 pushed to remote `develop` in seven snapshot parts
  (224 files, no deletions, no binary files; the single-snapshot
  push was refused by the provider as too large) ending at remote
  head `a674f36`, tree identical to the local Batch 85 head.
  Exact-head CI #1224 failed only in the browser step, in 16
  seconds: the mocked-network browser fixtures answered the
  Settings consent-registry (12.17) and candidate-verification
  (16.05) reads with the catch-all 404, producing unexpected
  console errors. The fixtures now answer both endpoints with the
  same shapes the real API returns for an account with nothing
  recorded; no gate was weakened and no expected-error allowance
  was added. The fix pushed as remote head `2c42984` (tree
  identical to local), and exact-head CI #1225 is green: Quality
  gates success, Services/integration/browser/axe/visual success,
  preview deploy #77 success.
- Promoted on exact-head CI #1225 green (remote develop `2c42984`,
  Quality + Services): **9.07** withdrawal confirmation/reason
  flow, **12.16** candidate-approved status updates from pasted
  text, **15.02** currency normalization with candidate-supplied
  dated FX, **16.08** fraud-investigation case tooling, and
  **19.16** dependency and secret scanning. Owner acceptance is
  outstanding for all five and is recorded here as a limit, per
  prior practice. Recorded limits that remain true: withdrawal
  sends no employer notification by design; pasted text is never
  stored and no mailbox is read; no FX rate is fetched, stored or
  refreshed and salary/search currency handling elsewhere is
  unchanged; an investigation alone never hides a subject or
  decides a moderation case; secret scanning is a local pattern
  scan of the current tree in CI, not hosted gitleaks/CodeQL, and
  cannot see git history or entropy-only secrets.
- Deliberately not promoted: every other Batch 34-85 item whose
  remaining gap needs legal approval (B-03, registration stays
  closed), provider permitted use or live observations (B-06),
  native Telugu/Hindi or assistive-technology sign-off, deploy or
  server proof (B-05), Gmail CASA (B-08), paid AI activation, a
  real moderator/real-posting loop, real-device checks, a release
  candidate, or learning-path/external-benchmark content that does
  not exist. Recruiter and referral surfaces stay flagged off, no
  auto-apply, photos stay owner-only.

## Batch 86 (2026-12-21, promotions on CI #1226 green; Batch 86 pending CI)

Verified **161/328 (49.1%) → 164/328 (50.0%)**; partial 154 → 151,
gated 12, not-started 1. Stages 1-4 unchanged 50/57.
Deployment-readiness estimate unchanged **~82%** (estimate).

- Promotion audit of every Batch 34-85 partial item against exact-head
  CI #1226 green (remote `develop` `2dfc5a0`, tree identical to the
  local promotion head; Quality gates and Services/integration/
  browser/axe/visual success, verified through the GitHub Actions
  API). Promoted where the only remaining gap was that CI evidence
  plus owner acceptance, which stays outstanding and is recorded here
  as a limit: **19.13** provider mock testing (fixture/mock suites
  only; no live provider is permitted or activated, B-06, and mock
  coverage does not establish live behaviour), **17.11** smooth
  motion (motion tokens plus the OS and in-app reduced-motion guards;
  the CI visual run is green and visual acceptance of the motion
  itself is the outstanding owner acceptance), and **17.13** English
  (hard-coded-string debt is zero and pinned by the localization
  checker; English engine/source data and unreviewed Telugu/Hindi
  copy are limits of 17.14/17.15, which stay partial pending native
  review, not of the English interface).
- Deliberately not promoted after item-by-item gap review: 7.14/7.15/
  7.16 (live relevance unmeasured, B-06; no embedding/LLM rerank),
  10.15/11.10/16.17 (no live or paid AI activation), 11.11 (no
  coaching claim, real-browser speech and native review open),
  12.14/12.15 (pasted text only, no mailbox pipeline, real-email
  quality unmeasured), 12.17 (no mailbox consent flow, recruiter
  withdrawal flagged off, deletion is admin-reviewed), 15.09 (no
  external benchmark source, native review open), 15.11 (learning
  content does not exist and is never fabricated), 16.11 (no
  database-backed CMS editor), 16.05/16.06 and every 13/14 recruiter
  and referral item (flagged off, legal/consent launch approval
  B-03, native review), 17.02 (two button systems and literal
  colours/spacing remain), 17.14/17.15 (native Telugu/Hindi review),
  19.18 (hosted scheduled-run execution is not green evidence; the
  latest scheduled run on `main` failed), 19.20 (static detector,
  not a runtime isolation proof), 21.03/21.10/21.14 and 22.01-22.15
  (release-candidate/final-report dependent), 5.08/6.06/6.10 (real
  provider payloads, live data and a real moderator loop), and 2.12
  (native Telugu/Hindi copy review). Registration stays closed,
  recruiter/referral surfaces stay flagged off, no auto-apply,
  photos stay owner-only.
- Batch 86 implementation (17.12/17.02/22.03, stays partial pending
  exact-head CI and owner acceptance): `NoticeState` gains an `as`
  element choice (`p`/`span`/`div`) plus `ariaLabel`/`style`
  passthrough, and the last nine bare `role="alert"`/`role="status"`
  sites migrate to it — route-level loading/error cards, the
  dashboard freshness row, profile/resume/notification error regions
  containing retry controls, and the inline run-status and
  save-undone span badges — with identical markup, copy, layout,
  Clean Light Navy/Mobile 1 styling and live-region behaviour. The
  design-system test now pins zero bare role sites outside
  `ui-states.tsx`, and the design-system document records the debt as
  closed. Existing test evidence that was previously unmapped is now
  recorded for 17.19 (visual-regression suite) and 18.01
  (public-routes test), so 315/328 items carry CI-run test
  evidence (the workflow_dispatch-only performance/soak checks are
  correctly refused as CI-run evidence for 19.15); 22.03 stays partial because the
  mapping is not a completion claim while items remain
  partial/gated/not-started.

## Batch 87 (2026-12-21, 17.12 promoted on CI #1227 green; Batch 87 pending CI)

Verified **164/328 (50.0%) → 165/328 (50.3%)**; partial 151 → 150,
gated 12, not-started 1. Stages 1-4 unchanged 50/57.
Deployment-readiness estimate unchanged **~82%** (estimate).

- Batch 86 pushed as remote `develop` `7d2ada1` (tree identical to
  local `9ae18de`); exact-head CI #1227 green (Quality gates and
  Services/integration/browser/axe/visual success, verified through
  the GitHub Actions API). Promoted on that evidence: **17.12**
  loading/error/empty states — every screen now uses the shared
  `LoadingState`/`ErrorState`/`EmptyState`/`NoticeState` components
  and zero bare alert/status role sites remain outside
  `ui-states.tsx`, pinned by test. Owner acceptance is outstanding
  and recorded as a limit; native assistive-technology sign-off
  remains the separate 17.18 gate.
- Batch 87 implementation (21.10/22.12, stays partial pending
  exact-head CI and owner acceptance): the fail-closed release gate
  is wired as a hosted-workflow ready pack
  (`infra/release-gate.workflow.yml`, manual dispatch only,
  `contents: read`) that generates the SBOM, collects the evidence
  manifest for the dispatched revision and runs the gate with the
  expected version and commit; it creates no tag, GitHub Release or
  deployment, and the same steps run locally block correctly while
  gated/unverified items remain. The snapshot-push GitHub App has no
  workflows permission (push refused 403), so the file must be copied
  to `.github/workflows/release-gate.yml` through the GitHub web UI
  or after granting that permission; until then no release pipeline
  run can be dispatched and no release candidate exists. The
  RELEASE-READINESS counts, which had lagged at 44/328, are back in
  step with the inventory and pinned by a test that recomputes them,
  so the lag cannot silently return. Registration stays closed,
  recruiter/referral surfaces stay flagged off, no auto-apply,
  photos stay owner-only.

## Batch 88 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 87 is pushed to remote
`develop` `bb2a28b` (tree identical to local) with exact-head CI
#1230 pending at the time of writing; the release-gate workflow is a
ready pack at `infra/release-gate.workflow.yml` because the
snapshot-push GitHub App has no workflows permission.

- Batch 88 implementation (17.02/16.05, stays partial pending
  exact-head CI and owner acceptance): match/run status colours are
  design tokens with dark-theme values (`--warning-text`,
  `--flag-text`, `--excluded-text`/`--excluded-surface`,
  `--failed-text`, pinned by the design-system test) and the
  dashboard success icon follows `--good` through a class instead of
  a literal colour prop, so dark theme no longer inherits light-only
  status colours. A suspended candidate claim can now be reinstated
  to pending review by an administrator only (audited decision,
  admin UI en/te/hi); the candidate still cannot clear a suspension
  by re-attesting and reinstatement is not a reviewed claim.
  Registration stays closed, recruiter/referral surfaces stay
  flagged off, no auto-apply, photos stay owner-only.

## Batch 89 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 88 is pushed to remote
`develop` `8d9759a` (tree identical to local) with exact-head CI
#1231 pending at the time of writing.

- Batch 89 implementation (13.16, stays partial pending exact-head
  CI and owner acceptance): employer audit history now pages by
  cursor — pages of 100 newest first, `nextCursor` in the response,
  `?before=<cursor>` for older entries, malformed cursor refused
  400, and a load-older control in the recruiter dashboard en/te/hi.
  The identifier-free state allowlist, admin-and-above `audit:read`
  gate and flag-off 403 before any database touch are unchanged; no
  audit export exists and referral audit entries remain not
  employer-visible. Registration stays closed, recruiter/referral
  surfaces stay flagged off, no auto-apply, photos stay owner-only.

## Batch 90 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 89 is pushed to remote
`develop` `c91c94d` (tree identical to local) with exact-head CI
#1232 pending at the time of writing.

- Batch 90 implementation (17.02, stays partial pending exact-head
  CI and owner acceptance): the two button systems are unified into
  `styles/button.module.css` (`btn`/`btnPrimary`/`btnSecondary`,
  44px targets, token colours, AA disabled states, shared focus
  ring) composed by saved-leads and the interview organizer, pinned
  by the design-system test. A stale-gap audit also corrected the
  traceability record where later batches had already closed the
  noted gap: posting field editing (13.05, Batch 52), expiry-date
  setting (13.06), the invitation-creation route (13.14, Batches
  47/58) and referrals-panel UI for consent/abuse/revocation
  (14.05/14.08/14.10); those items stay partial for the flagged-off
  surfaces, B-03 legal/consent launch approval and native te/hi
  review. Registration stays closed, no auto-apply, photos stay
  owner-only.

## Batch 91 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 90 is pushed to remote
`develop` `55ba50e` (tree identical to local `c554499`) with exact-head
CI #1233 green.

- Batch 91 implementation (13.15, stays partial pending exact-head
  CI and owner acceptance): the member invitation flow is built end to end behind the recruiter
  portal flag. A team manager invites an existing account with a stated
  role (`employer_member_invitations`, migration 0029; one pending invite
  per employer/account, seven-day expiry, expired invites swept to
  `expired`, members plus pending invites capped at 100, only an owner
  invites into the owner role); membership is created only when the
  invited account itself accepts, declining/revoking/expiry are terminal,
  and someone else's invitation is a plain 404. Invitations are in-app
  only — no email or message is sent — and every step records an
  `employer.member.invite*` audit entry in the same transaction. The
  recruiter dashboard gains an invite action, the pending-invitation list
  with revoke, and an invitee accept/decline section, en/te/hi (native
  review outstanding). Flag-off refuses every new route 403 before any
  database touch; registration stays closed, no auto-apply, photos stay
  owner-only.

## Batch 92 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 90 is pushed to remote
`develop` `55ba50e` (tree identical to local `c554499`) with exact-head
CI #1233 green.

- Batch 92 implementation (10.14/16.17, stays partial pending exact-head
  CI and owner acceptance): settled AI attempts now append metadata-only rows to a durable
  append-only ledger (`ai_usage_ledger`, migration 0030: feature, model,
  outcome, attempts, token counts, integer micro-USD cost and
  spent/remaining after; no prompt, response or account identifier), wired
  through the gateway `onUsage` callback in the API process. Refused
  zero-attempt calls and malformed records are never persisted, so the
  ledger cannot invent spend; the gateway stays disabled by default and
  writes nothing until a settled attempt exists. The admin AI usage
  registry and panel now also report durable entries/total cost across
  processes and restarts, en/te/hi (native review outstanding). Billing
  remains not configured, no paid call is made, and the provider-side
  US$1 key limit remains the cross-process backstop. Registration stays
  closed, no auto-apply, photos stay owner-only.

## Batch 93 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 90 is pushed to remote
`develop` `55ba50e` (tree identical to local `c554499`) with exact-head
CI #1233 green.

- Batch 93 implementation (17.02, stays partial pending exact-head
  CI and owner acceptance): the status-pill debt is unified into `styles/pill.module.css`
  (`pill`/`pillStatus`, spacing from the `--dash-space-*` scale, token
  surface) composed by the five former `.badge` copies (insights-admin,
  interview schedules, invitations, recruiter dashboard, referrals),
  saved-leads `.statusBadge` and the interview organizer `.status`,
  pinned by the design-system test. The same five modules convert 77
  literal spacing values to `--dash-space-*` tokens with no visible
  change; the public/auth `.status`/`.count` rules in `globals.css`
  remain local because they sit outside the dashboard shell tokens.
  Clean Light Navy and Mobile 1 are preserved; registration stays
  closed, no auto-apply, photos stay owner-only.

## Batch 94 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 90 is pushed to remote
`develop` `55ba50e` (tree identical to local `c554499`) with exact-head
CI #1233 green.

- Batch 94 implementation (14.04, stays partial pending exact-head
  CI and owner acceptance): a consenting-referrer directory is built behind the referrals
  flag: `GET /api/referrals/directory` lists only referrers currently
  signalling availability with verified identity and verified company
  association, under the open-request cap and never the caller, with an
  optional bounded company search; entries carry the request reference
  and claimed company name/domain only — no name, photo or contact
  detail. Turning availability off removes a referrer immediately. The
  referrals screen gains the directory with company search and a
  use-this-referrer action filling the request form, en/te/hi (native
  review outstanding). Flag-off refuses 403 before any database touch;
  registration stays closed, no auto-apply, photos stay owner-only.

## Batch 95 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 90 is pushed to remote
`develop` `55ba50e` (tree identical to local `c554499`) with exact-head
CI #1233 green.

- Batch 95 implementation (9.05, stays partial pending exact-head
  CI and owner acceptance): custom application stages are built over the built-in statuses:
  owners create up to 20 bounded, unique stage names that cannot shadow
  a built-in status (`application_stages`, migration 0031), assign or
  clear a lead's stage, and delete a stage (leads unassign; built-in
  status and application evidence never change). Everything is
  owner-scoped — another owner's stage or lead is a plain 404. Lead
  responses carry `customStageId`/`customStageName`, and the lead editor
  gains the stage manager and assign control, en/te/hi (native review
  outstanding). Registration stays closed, no auto-apply, photos stay
  owner-only.

## Batch 96 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 90 is pushed to remote
`develop` `55ba50e` (tree identical to local `c554499`) with exact-head
CI #1233 green.

- Batch 96 implementation (8.08, stays partial pending exact-head
  CI and owner acceptance): replay beyond the retained event window now carries a snapshot:
  a reconnect cursor predating retention receives the existing `reset`
  event, then a `snapshot` event naming the run status and the retained
  window bounds (`retainedFrom`/`latestCursor`), then the retained
  events replay from the start so the client resynchronises honestly
  instead of guessing what it missed. The web client parses and
  validates the snapshot payload (malformed reads as unknown) and
  resyncs from run detail either way. Invalid and future cursors remain 400. Registration stays closed, no auto-apply, photos stay owner-only.

## Batch 97 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 90 is pushed to remote
`develop` `55ba50e` (tree identical to local `c554499`) with exact-head
CI #1233 green.

- Batch 97 implementation (12.17, stays partial pending exact-head
  CI and owner acceptance): privacy-request evidence receipts: the owner can download a JSON
  receipt for any of their own access/rectification/erasure requests at
  any status (`GET /api/account/privacy-requests/:id/receipt`),
  carrying request type, status, timestamps and overdue state only —
  no administrator notes, no request details, no other account data —
  with the retention-wording note for backups and third-party copies.
  The privacy panel gains a per-request receipt download in en/te/hi
  (native review outstanding). Another owner's request is a plain 404.
  Deletion itself remains the admin-reviewed erasure flow; no
  self-service deletion is claimed. Registration stays closed.

## Batch 98 (2026-12-21, local pending CI; no promotion)

Verified **165/328 (50.3%)** unchanged; partial 150, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batches through 97 are pushed
to remote `develop` `befd2c3` with exact-head CI #1250 green.

- Batch 98 implementation (16.11, stays partial pending exact-head
  CI and owner acceptance): database-backed content editor
  (`content_entries`, migration 0032). An administrator
  (`content:read`/`content:write`, admin and above) creates a guide as
  a draft, edits only while it is a draft, sends it for review
  (complete, placeholder-free copy required), and publishes it;
  publishing copies the working copy into a separate published
  snapshot in the same transaction as the audit row, and the public
  `GET /api/content/guides` routes serve that snapshot only, so a
  draft or in-review revision changes nothing a reader sees and
  archiving withdraws the guide. Built-in guide slugs are reserved,
  audit metadata carries slug/state/version only, and the admin
  editor plus the resources index and guide shell are en/te/hi
  (native review outstanding). Registration stays closed, recruiter
  and referral surfaces stay flagged off, no auto-apply, photos stay
  owner-only.

## Batch 99 (2026-12-21, local pending CI; promotes 8.08 on CI #1250)

Verified **165/328 (50.3%) → 166/328 (50.6%)**; partial 150 → 149,
gated 12, not-started 1. Stages 1-4 unchanged 50/57.
Deployment-readiness estimate unchanged **~82%** (estimate).
Batches through 97 are pushed to remote `develop` `befd2c3` with
exact-head CI #1250 green (Quality gates + Services, integration,
browser, axe and visual suites); Batch 98 is pushed to `2eee548`,
exact-head CI pending.

- Promotion on CI #1250: 8.08 reconnection/replay. Its only
  remaining gaps were exact-head CI, the integration rerun and owner
  acceptance; CI #1250 is green on the exact head containing the
  Batch 96 snapshot replay, and owner acceptance remains outstanding
  as a recorded limit, as with earlier promotions.
- Batch 99 implementation (13.09/13.16, stay partial pending
  exact-head CI and owner acceptance): candidate search results gain
  an invite action through the existing consent-gated invitation
  route (sent state per candidate, honest error when an invitation
  already exists), and the employer audit history gains a CSV export
  of the same allowlisted rows (newest first, capped at 1000,
  formula-prefix neutralised, no actor/candidate/member identifiers),
  both en/te/hi with Lucide icons. The portal stays flagged off and
  registration stays closed (B-03); legal/consent launch approval
  and native te/hi review remain missing.
- Stale-gap corrections from the item-by-item sweep: 14.07
  outcome/message UI exists in the referrals panel; 19.18 exact-head
  CI is green but the hosted scheduled run #1252 on `main` failed,
  so it stays partial; 22.14 counts now read 166/328 verified (50.6%),
  partial 149, gated 12, not-started 1. No other partial item was
  promotable on CI #1250: every other candidate still carries a
  legal (B-03), provider (B-06), server (B-05), native/AT, live-data,
  real-device, paid-activation, real-loop or release-candidate gap.

## Batch 100 (2026-12-21, local pending CI; per-user AI quota)

Verified unchanged **166/328 (50.6%)**; partial 149, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 98 exact-head CI
#1257 was pending and Batch 99 was pushed to remote `develop`
`12f86a4` when this batch started; no promotion is claimed here.

- Batch 100 implementation (10.07/10.14, stay partial): a per-user
  daily AI quota of 50,000 micro-USD (US$0.05) per UTC day, one
  twentieth of the shared US$1 hard cap, so one account cannot
  exhaust the shared budget. The owner-scoped `ai_user_usage`
  counter (migration 0033, cascade-deleted with the account) stores
  day, settled cost and attempt count only — no prompt or response
  text — and is disclosed in the privacy notice draft. The
  bullet-rewrite route checks the counter only when the gateway is
  enabled (a disabled gateway still reads and writes nothing),
  returns the deterministic suggestion with `budget-exhausted` and
  makes no provider call once the daily quota is spent, records
  settled cost after an enabled call, and reports
  `ai.quota.userDaily` (cap/spent/remaining, scope
  `per-user-daily`) through the API, OpenAPI, web parser and
  preview. Malformed recorded spend fails closed. The gateway
  stays disabled by default; no paid call was made. Still partial:
  no live/paid activation or owner approval to enable, provider-
  side US$1 key limit remains the cross-process backstop, te/hi
  native review, exact-head CI and owner acceptance pending.

## Batch 101 (2026-12-21, local pending CI; cancellation aborts in-flight work)

Verified unchanged **166/328 (50.6%)**; partial 149, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 98 exact-head CI
#1257 was cancelled by the concurrency group when newer `develop`
heads were pushed; Batch 99 (`12f86a4`) and Batch 100 (`307fb59`)
are pushed and their exact-head CI is pending, so no promotion is
claimed here.

- Batch 101 implementation (8.09, stays partial): candidate
  cancellation now aborts in-flight provider requests promptly.
  The search worker polls a lightweight owner-scoped
  `isSearchCancelled` probe every 2 seconds while collecting and
  aborts the combined collection signal the moment the run reads
  cancelled; the provider HTTP client already honours that signal,
  so requests stop instead of running to their source timeout.
  The probe is fail-open (a read error never cancels a live
  search), a cancelled run settles nothing and requests no retry
  (the database already settled it as cancelled and bumped the
  fence), and queue/lease aborts still propagate as before.
  Still partial: database/browser cancellation suites and
  exact-head CI plus owner acceptance pending.

## Batch 102 (2026-12-21, local pending CI; parsed-skill correction/exclusion)

Verified unchanged **166/328 (50.6%)**; partial 149, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Exact-head CI #1263 is green
on Batch 99 head `12f86a4`; Batch 100 CI #1268 is in progress and
Batch 101 head `e3c1c01` CI #1271 is pending, so no promotion is
claimed here (16.11/13.09/13.16 keep native/AT, legal/consent and
owner-acceptance gaps).

- Batch 102 implementation (7.02, stays partial): per-skill correction
  of the parsed skill list. The owner can exclude a parsed skill they
  do not claim or rename it to their own name for it
  (`resume_skill_corrections`, migration 0034, owner-scoped composite
  FK, deleted with the upload; a corrected skill must be one this
  resume actually parsed). Matching now reads the corrected view
  everywhere: search creation, recompute snapshots and the settle-time
  stale-resume comparison all apply field + per-skill corrections, and
  saving either correction set on the latest parsed resume enqueues a
  durable recompute in the same transaction under the owner lock.
  Previously corrections shaped only the profile draft, so a rejected
  or edited skill list still scored from the raw parse. Exclusion
  withdraws only the resume's contribution; a skill typed into the
  profile stays. Resume panel gains the exclude/restore/rename editor
  in en/te/hi with Lucide icons (native review outstanding), and the
  profile draft/review use the same corrected view. Still partial:
  representative extraction-quality measurement, browser verification
  of the new editor, exact-head CI and owner acceptance.

## Batch 103 (2026-12-21, local pending CI; distance/commute location grading)

Verified unchanged **166/328 (50.6%)**; partial 149, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 102 pushed to remote
`27d395f`; exact-head CI #1271 (Batch 101) still pending behind
#1268, so no promotion is claimed here.

- Batch 103 implementation (7.05, stays partial): location fit now
  grades by distance/commute beyond metro aliases. A deterministic
  city-coordinate table (major Indian job markets plus the existing
  global metros, whole-token alias matching so an unrelated place
  never resolves to a city) gives straight-line distance from the
  nearest wanted place: short commute (≤30 km, 0.95), daily commute
  (≤60 km, 0.88), long commute (≤120 km, 0.78), beyond daily commute
  (≤250 km, 0.65 relocating / 0.4 rooted), then the existing
  relocation fallback with the approximate distance in the reason.
  A metro match still wins inside commute range, but a state-level
  metro alias no longer makes a city 140 km away read as local. No
  geocoding call is made and no candidate location leaves the
  process; distances are city-level approximations, never routes or
  travel times. Unknown places keep the previous behaviour. Still
  partial: representative posting-location quality measurement,
  exact-head CI and owner acceptance.

## Batch 104 (2026-12-21, local pending CI; registration flip pack + error journey)

Verified unchanged **166/328 (50.6%)**; partial 149, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Exact-head CI #1268 is green
on Batch 100 head `307fb59`; CI #1271 (Batch 101) was cancelled when
newer heads were pushed, and Batch 102 CI #1272 is in progress, so
no promotion is claimed here. Registration stays closed.

- Batch 104 implementation (2.05 gated, 20.12 stays partial):
  registration flip-readiness is now proven as an environment-only
  change — a configuration matrix test accepts the complete approved
  input set (flag, email OTP with strong HMAC secret, Resend key and
  approved sender, versioned HTTPS legal documents) and refuses
  startup for every missing or weakened input, with registration
  closed by default and recruiter/referral surfaces unable to precede
  it. `docs/legal/REGISTRATION-FLIP-PACK.md` is the exact owner pack:
  every placeholder in both drafts, the decisions approval confirms,
  publication URLs, host-secret configuration, post-flip verification
  steps and rollback. The browser suite gains an error/failure
  journey: failed session read offers a working retry, a failed code
  request keeps the typed email and recovers, and an unknown route
  lands on the not-found page, checked across responsive widths with
  no unhandled rejections. Still gated/partial: owner legal
  self-approval, placeholders, HTTPS publication and the flip
  decision (B-03); exact-head CI and owner acceptance.

## Batch 105 (2026-12-21, local pending CI; promotes 8.09 on CI #1272, total compensation)

Verified **166/328 (50.6%) → 167/328 (50.9%)**; partial 149 → 148,
gated 12, not-started 1. Stages 1-4 unchanged 50/57.
Deployment-readiness estimate unchanged **~82%** (estimate).
Exact-head CI #1272 is green on Batch 102 head `27d395f` (Quality
gates + Services, integration, browser, axe and visual suites);
Batch 103 CI #1273 is in progress and Batch 104 is pushed to
`745e40e`.

- Promotion on CI #1272: 8.09 search cancellation. Its remaining
  gaps were the database/browser cancellation suites, exact-head CI
  and owner acceptance; CI #1272 is green on the exact head
  containing the Batch 101 in-flight abort, and owner acceptance
  remains outstanding as a recorded limit, as with earlier
  promotions. No other candidate was promotable: 7.02 still needs
  extraction-quality measurement and browser verification of the new
  editor, and every other candidate keeps a legal, provider, server,
  native/AT, live-data or paid-activation gap.
- Batch 105 implementation (7.07, stays partial): total
  compensation, benefits and currency policy in compensation fit.
  When every stated component annualises in one currency and the
  summed total exceeds the stated range, the total (base plus stated
  bonus/equity) is compared with the expectation and the reason says
  so; incomplete components invent no total and a range that already
  is total CTC is never double-counted. Benefits a posting explicitly
  states (health insurance, provident fund, gratuity, paid leave and
  similar) are named in the reason and never assigned a money value.
  Different currencies stay neutral with the policy stated in the
  reason: never converted without a dated exchange-rate source.
  Still partial: representative salary-data quality, exact-head CI
  and owner acceptance.

## Batch 106 (2026-12-21, local pending CI; error-journey CI fix)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Exact-head CI #1273 is green
on Batch 103 head `a1998bb`; CI #1274 on Batch 104 head `745e40e`
failed only in the browser step (Quality gates green), and Batch
105 is pushed to `989d7c1`.

- Batch 106 fix (20.12 stays partial): the Batch 104 error journey
  failed only the first session request, but the session query
  retries once, so the retry succeeded and the workspace-unavailable
  state the journey asserts never appeared. The journey now fails
  both attempts and lets the Retry button's refetch succeed, which
  is the recovery path a user actually takes. No product code
  changed. Still partial: complete error-journey set on the exact
  candidate, exact-head CI and owner acceptance.

## Batch 107 (2026-12-21, local pending CI; every-route working-flow journey)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Exact-head CI #1275 on Batch
105 head `989d7c1` failed only in the browser step (Quality gates
green) — the same error-journey defect Batch 106 fixes, which that
head predates; CI #1276 on Batch 106 head `3f19f39` is the exact-head
verdict and was in progress when this batch started, so no promotion
is claimed here.

- Batch 107 implementation (20.12 stays partial): an every-route
  working-flow browser journey with the network boundary mocked
  (authenticated session, every other read an explicit 404). All 16
  signed-in routes — including the direct-only invitations, recruiter
  and referrals routes with no navigation entry while flagged off —
  render their own heading with no horizontal overflow at 390, 768
  and 1440px; sidebar links navigate by click; the six public routes
  render signed out; registration stays closed (no create-account
  control on the sign-in screen); no unhandled rejections. The audit
  found and fixed one defect: a published-guide URL with no slug
  showed "Loading the guide…" forever because the disabled query
  stays pending; missing and unknown slugs now show the same honest
  not-available state. Still partial: complete error-journey set on
  the exact candidate, exact-head CI and owner acceptance.
  Registration stays closed, no auto-apply, photos stay owner-only.

## Batch 108 (2026-12-21, local pending CI; match reason localisation)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Exact-head CI #1276 on Batch
106 head `3f19f39` failed in the browser step only (Quality gates
green); job logs need repository admin rights, so the failing
assertion is not yet identified and no promotion is claimed here.
Batch 107 is committed locally on top of `3f19f39`.

- Batch 108 implementation (17.14/17.15 stay partial): match
  dimension reasons are localised. Every scorer now emits a stable
  `reasonCode` plus bounded `reasonParams` beside the English audit
  `reason` (schema-optional, so breakdowns stored before codes
  existed still parse and fall back to the audit text marked
  language-undetermined). The web renders all 54 templates in
  en/te/hi, including compensation suffixes for the stated
  bonus/equity total and named benefits, so no English fragment leaks
  into a Telugu or Hindi sentence; benefit, industry, education and
  seniority labels stay as stated. Param text is constrained like
  the reason itself. Still partial: native te/hi review, the
  exclusion text remains English engine data, exact-head CI and
  owner acceptance. Registration stays closed, no auto-apply, photos
  stay owner-only.

## Batch 109 (2026-12-21, local pending CI; spacing tokens, 17.02)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batches 107-108 are
committed locally; push needs the owner's credential approval, so
exact-head CI for them is still pending and no promotion is claimed.

- Batch 109 implementation (17.02 stays partial): every in-shell CSS
  module now reads spacing from the `--dash-space-*` scale. 230
  literal margin/padding/gap values across 24 files (including the
  dashboard shell itself) became tokens holding the identical pixel
  value, so nothing moves in either theme; the design-system
  document records the new state. Remaining literal spacing is
  off-scale values and the public/auth surfaces outside the shell
  tokens. Still partial: two button systems with local control
  styles on some screens, literal colours used once, exact-head CI
  and owner acceptance. Clean Light Navy and Mobile 1 preserved;
  registration stays closed, no auto-apply, photos stay owner-only.

## Batch 110 (2026-12-21, local pending CI; rollback SQL classifier, 21.14)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batches 107-109 are
committed locally; push still needs the owner's credential
approval, so no promotion is claimed.

- Batch 110 implementation (21.14 stays partial): the rollback
  compatibility checker can now derive each crossed migration's
  class from its SQL (`--migrations-dir migrations`) with a
  conservative statement classifier — destructive (drop/rename/
  truncate/delete), constraint (added constraints, unique indexes,
  NOT NULL without default, column tightening), additive (new
  tables/columns, constraints on tables created in the same
  migration), unknown for anything unrecognised, worst statement
  wins. A derived class fills a missing operator class, and an
  operator class that disagrees with the SQL is BLOCKED as a
  misclassification instead of being trusted. All 35 current
  migrations classify with no unknowns. Still partial: the
  classifier reads statements, it does not execute the migration;
  no live rollback has been exercised, there is no running server,
  exact-head CI and owner acceptance pending.

## Batch 111 (2026-12-21, local pending CI; salary-disjoint dedupe, 5.09/5.11)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batches 107-110 are
committed locally; push still needs the owner's credential
approval, so no promotion is claimed.

- Batch 111 implementation (5.09/5.11 stay partial): cross-source
  deduplication now treats strongly disjoint annual salary ranges in
  one currency as conflicting role details — the lower range topping
  out below 70% of where the higher starts keeps the postings apart
  as different requisitions, while merely disjoint ranges (base
  versus total reporting variance) and cross-currency ranges still
  merge. Partitioning respects the same rule, so a compatible third
  copy joins its own band. Provenance stability is pinned by test:
  the merged fingerprint is identical when provider coverage shrinks
  from three sources to two, and the member list shrinks with
  coverage while identity does not move. Still partial: ambiguous
  postings with no contradictory details can still merge, no
  universal requisition identifier or measured quality gate,
  end-to-end provenance acceptance for every launch-eligible
  provider, exact-head CI and owner acceptance. Registration stays
  closed, no auto-apply, photos stay owner-only.

## Batch 112 (2026-12-21, local pending CI; consent receipt + possibly-closed notice, 12.17/18.13)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batches 107-111 are
committed locally; push still needs the owner's credential
approval, so no promotion is claimed.

- Batch 112 implementation (12.17/18.13 stay partial): the owner
  can download a dated consent evidence receipt
  (`GET /api/account/consents/receipt`, JSON attachment, OpenAPI
  documented) carrying the same stored states, recorded times and
  revocation paths as the registry read and no other account data,
  from a download control in the Settings consent panel en/te/hi.
  Search results whose posting has not been observed for over 45
  days now say it may have closed and to check the original posting
  before applying, en/te/hi; stale signals are never presented as
  closure and the result is not hidden. Still partial: no mailbox
  consent flow, recruiter withdrawal flagged off, deletion remains
  admin-reviewed, no public job pages for a 410/redirect, provider
  closure verification, exact-head CI and owner acceptance.
  Registration stays closed, no auto-apply, photos stay owner-only.

## Batch 113 (2026-12-21, local pending CI; error-journey Firefox alert scope, 20.12)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batches 107-112 are pushed
to remote `develop` at `0294345` (tree identical to local
`f90bb59`); exact-head CI #1280 failed only in the browser step
(Quality gates green), as did CI #1276 on Batch 106.

- Batch 113 fix (20.12 stays partial): the Batch 104 error journey
  waited on an unscoped `getByRole('alert')` after a failed code
  request. Next's route announcer is also `role="alert"`, so in
  Firefox the locator resolved to two elements and failed strict
  mode; Chromium masked it, which is why CI #1274/#1275 failed
  earlier in the same journey and CI #1276/#1280 failed minutes
  in, after Chromium passed. Reproduced locally with embedded
  PostgreSQL/Redis: Firefox failed at that assertion before the
  fix and the full Firefox browser suite passes after scoping the
  alert by its sign-in-unavailable text. No product code changed.
  Still partial: complete error-journey set on the exact
  candidate, exact-head CI and owner acceptance. Registration
  stays closed, no auto-apply, photos stay owner-only.

## Batch 114 (2026-12-21, local pending CI; signed-in visual baselines, 17.19)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Exact-head CI #1283 is green
on remote `develop` `1d2fdba` (tree identical to local Batch 113
`f7d9485`; Quality gates + Services, integration, browser, axe and
visual suites). Promotion audit on CI #1283: no item promotes. Every
Batch 107-112 candidate keeps a substantive gap beyond exact-head CI
and owner acceptance — 20.12 a complete error-journey set, 17.14/17.15
native te/hi review, 17.02 remaining literal spacing/button systems,
21.14 no live rollback or server, 5.09/5.11 ambiguous merges and
per-provider acceptance, 12.17 mailbox/recruiter/deletion gaps,
18.13 no public job pages — so the verified count honestly stays
167/328.

- Batch 114 implementation (17.19 stays partial): the visual
  regression suite now baselines the signed-in dashboard empty state
  at 390px and 1280px in light and dark themes beside the public
  sign-in baselines (17.03 dark rendering now has exact-candidate
  visual evidence; the first dark capture exposed hero text washed
  out over the bright illustration, fixed by dimming the artwork and
  starting its fade later in dark theme). The capture
  mocks the network boundary (authenticated session, empty profile,
  resume, search, lead and notification reads, explicit 404 for
  anything unlisted), freezes the clock so the time-of-day greeting
  cannot move pixels, asserts the dashboard heading rendered on its
  own route (never the workspace-unavailable state), and captures the
  viewport so the fixed mobile bottom navigation does not stitch
  across the baseline. Local run: all six baselines compare at 0
  changed pixels, and the sign-in baselines are byte-unchanged.
  Still partial: the remaining signed-in routes have no baselines,
  populated states are not baselined, exact-head CI and owner
  acceptance. Clean Light Navy and Mobile 1 preserved; registration
  stays closed, no auto-apply, photos stay owner-only.

## Batch 115 (2026-12-21, local pending CI; signed-in error journey, 20.12)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batch 114 is committed
locally; exact-head CI for Batches 114-115 is pending push, so no
promotion is claimed.

- Batch 115 implementation (20.12 stays partial): the browser suite
  gains a signed-in error journey with the network boundary mocked.
  A dashboard whose owner-data reads fail keeps its shell and heading
  and names what could not load, never rendering a false empty state;
  Retry recovers into the honest empty state once reads succeed; and
  a session expiring mid-journey (401 on refresh, refresh itself
  refused) leaves the private shell for the sign-in screen with the
  expired-session notice instead of stranding the owner on a retry
  that can only fail again. Verified standalone against the local
  production web build in Chromium and Firefox before landing in the
  suite. Still partial: a complete error-journey set on the exact
  candidate (mutation failures, offline, rate-limit journeys),
  exact-head CI and owner acceptance. Registration stays closed, no
  auto-apply, photos stay owner-only.

## Batch 116 (2026-12-21, local pending CI; baseline transport, 17.19)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batches 114-116 are pushed
together in this snapshot; exact-head CI is pending, so no promotion
is claimed.

- Batch 116 implementation (17.19 stays partial): the four signed-in
  dashboard baselines also travel as base64 text twins
  (`dashboard*.png.b64`, decoded bytes verified identical to the PNGs)
  because text-only snapshot pushes cannot carry binary files. The
  visual suite reads the PNG when present and decodes the twin when it
  is absent, and `VISUAL_UPDATE=1` rewrites both, so the hosted
  comparison checks the exact Batch 114 pixels. Still partial:
  remaining signed-in routes and populated states have no baselines,
  exact-head CI and owner acceptance. Registration stays closed, no
  auto-apply, photos stay owner-only.

## Batch 117 (2026-12-21, local pending CI; rate-limit/offline error journey, 20.12)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Batches 114-116 are pushed to
remote `develop` `59269db`; exact-head CI #1287 is pending, so no
promotion is claimed.

- Batch 117 implementation (20.12 stays partial): the signed-in error
  journey now also covers 429 rate-limited reads (with `Retry-After`)
  and a dropped connection. Both land in the same named failure state
  as the 503 outage — never a false empty state — and Retry recovers
  into the honest empty state once reads succeed. Verified standalone
  against the local production web build in Chromium (503, 429 and
  offline phases all pass). Still partial: mutation-failure journeys,
  exact-head CI and owner acceptance. Registration stays closed, no
  auto-apply, photos stay owner-only.

## Batch 118 (2026-12-21, local pending CI; baseline canonical form, 17.19)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed.

- Batch 118 implementation (17.19 stays partial): the tracked
  canonical form of the four dashboard baselines is now the base64
  twin alone. The decoded PNGs are git-ignored local working copies
  and their file-audit manifest entries are removed, so the audit
  complete-coverage gate matches the pushed tree exactly (the
  manifest previously listed PNGs the text-only snapshot could not
  carry). The visual suite still prefers a local PNG and decodes the
  twin otherwise; update mode rewrites both. Still partial:
  remaining signed-in routes and populated states have no baselines,
  exact-head CI and owner acceptance. Registration stays closed, no
  auto-apply, photos stay owner-only.

## Batch 119 (2026-12-21, local pending CI; baseline eol attribute, 17.19)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed.

- Batch 119 implementation (17.19 stays partial): exact-head CI
  #1289 on `0da648c` failed Quality gates because the four tracked
  `dashboard*.png.b64` baseline twins had no explicit eol attribute.
  `.gitattributes` now declares `*.b64 text eol=lf`; the local
  line-ending check passes (862 tracked = 856 declared + 6 binary),
  as do privacy, secrets, localization, scheduled-checks,
  architecture, traceability and format checks. Registration stays
  closed, no auto-apply, photos stay owner-only.

## Batch 120 (2026-12-21, local pending CI; fastify security bump, 19.07)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed.

- Batch 120 implementation (19.07 stays partial): exact-head CI
  #1291 on `318f5de` still failed Quality gates after the Batch 119
  eol fix, while every local quality step passes (gates:test with
  938 unit tests, toolchain, migrations, domain, build, format,
  lint, typecheck). The remaining hosted step is `npm audit`; a
  Dependabot security update for fastify 5.12.8 to 5.12.10 was open
  against develop. Fastify is bumped to `^5.12.10` with the lockfile
  regenerated (`--package-lock-only`), matching that update.
  Registration stays closed, no auto-apply, photos stay owner-only.

## Batch 121 (2026-12-21, local pending CI; fastify lockfile hoist + mutation journey, 19.07/20.12)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). Promotion audit on exact-head
CI #1293 (`093df47`): no item promotes; the run failed, and every
candidate (20.12, 17.19, 19.07) keeps a substantive gap beyond
exact-head CI and owner acceptance.

- Batch 121 fix (19.07 stays partial): exact-head CI #1293 on
  `093df47` failed Quality gates (exit 1) and the Services build with
  `cookies`/`setCookie`/`clearCookie` missing on Fastify types. Root
  cause is the Batch 120 lockfile regeneration: fastify 5.12.10 was
  nested at `apps/api/node_modules/fastify` with no root copy, so the
  root-hoisted `@fastify/cookie` type augmentation could not resolve
  the `fastify` module the API imports. The lockfile entry is hoisted
  back to `node_modules/fastify` (same version, integrity and
  dependencies; npm accepts the hoisted layout as up to date).
  Reproduced and verified locally: with fastify 5.12.10 installed at
  the root, the full typecheck passes. The hosted `npm audit` step
  itself cannot run locally (registry audit endpoint policy-denied),
  so its result is only proven by exact-head CI.
- Batch 121 implementation (20.12 stays partial): the browser suite
  gains a signed-in mutation-failure journey. Marking a notification
  as read against a 503 API names the failure, keeps the item unread
  (never a false success), and recovers on retry once the API accepts
  the mutation. Verified standalone against the local production web
  build in Chromium and Firefox. Stale-gap sweep: traceability gaps
  for 20.14/22.13 corrected from the stale 156/328 and batches 34-72
  unpushed figures to the current 167/328 pushed state. Still
  partial: exact-head CI and owner acceptance. Registration stays
  closed, no auto-apply, photos stay owner-only.

## Batch 122 (2026-12-21, local pending CI; saved/jobs visual baselines, 17.19)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed.

- Batch 122 implementation (17.19 stays partial): the visual suite
  now baselines the signed-in saved-leads and jobs empty states at
  390px and 1280px in light theme beside the sign-in and dashboard
  baselines, tracked as base64 twins with the decoded PNGs
  git-ignored. The jobs capture mocks saved searches empty and every
  launch source unavailable, so no provider is presented as
  searchable. Local run: all ten baselines compare at 0 changed
  pixels and the existing baselines are byte-unchanged. Still
  partial: remaining signed-in routes, populated states and dark
  variants for saved/jobs have no baselines, exact-head CI and owner
  acceptance. Clean Light Navy and Mobile 1 preserved; registration
  stays closed, no auto-apply, photos stay owner-only.

## Batch 123 (2026-12-21, local pending CI; SEO social/structured-data sync, 18.10)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed;
18.10/18.11 were already verified and stay verified on stronger
evidence, 18.01 landing stays partial.

- Batch 123 implementation (18.10 evidence strengthened): every
  public page now shares one synced Open Graph + Twitter card helper
  (same title, description, canonical URL and brand image,
  `summary_large_image`), the root layout card matches, and public
  pages carry truthful JSON-LD (`WebSite`/`Organization`, guide
  `Article` with no author or date claimed; no ratings, job postings
  or statistics). Canonical, sitemap and robots already listed only
  the ten public routes with the workspace disallowed. Verified in
  the prerendered production HTML for `/features` and a guide
  article, with focused public-routes tests passing. Honest limits:
  the OG image is the existing 480px brand logo (a 1200x630 card
  asset still needs a binary-safe route into the repo), root `/`
  stays the private sign-in so there is no indexable landing page
  until legal launch (18.01), keyword landing pages by role and
  Search Console verification/indexing need owner access and legal
  launch, and no ranking is guaranteed. Registration stays closed,
  no auto-apply, photos stay owner-only.
- Core-flow / 9.5 queue (audit, synthetic data only): profile ->
  resume -> job match -> applications -> interview prep -> insights
  routes all render honest empty states; the highest-impact gaps are
  (1) no indexable landing at `/` and no role keyword pages,
  (2) provider permitted-use still blocks real job supply (B-06),
  (3) registration/legal gate blocks public use (B-03), (4) no
  production server (B-05), (5) populated-state visual baselines and
  remaining signed-in routes, (6) B2B college/training and premium
  resume/interview paths are design-only until legal, payments and
  owner approval exist. No pricing is shown to clients and no
  placement or ranking claim is made.

## Batch 124 (2026-12-21, local pending CI; stage email templates, competitor gap)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed.

- Competitor check (December 2026 public pricing/feature pages):
  Teal free unlimited resumes/tracking with top keywords, Teal+
  $29/30 days including email templates per stage and a LinkedIn
  profile review; Huntr free 100 tracked jobs, 2 tailored resumes
  and autofill, Pro $40/month with kanban, clipper and contacts;
  Jobscan 5 free scans, $49.95/month deep ATS keyword/formatting
  checks and auto-apply (rejected here); Kickresume free 4 templates
  with unlimited downloads, Premium about $96/year with 40+
  templates, AI writer, ATS checker, personal website and student
  access; Resume.io free TXT only with a trial that renews every
  4 weeks. Naukri brings India volume and the Resdex recruiter
  database, LinkedIn network/recruiter reach, Indeed breadth, and
  Wellfound startup salary/equity shown upfront.
- Batch 124 implementation: the saved-lead detail now shows a stage
  email template (saved interest, applied follow-up, interview
  thank-you, offer clarification) filled only with the tracked role
  and company, copyable in one click, with en/te/hi chrome stating
  the candidate personalises and sends it themselves. CareerScope
  never emails employers and never auto-applies. Focused template
  and locale tests pass; localization coverage stays at zero
  hard-coded strings. Remaining competitor gaps queued: manual
  save-from-URL clipper without scraping, contacts/networking
  tracker, LinkedIn profile review checklist, personal portfolio
  export, career map/skill path, deeper ATS formatting checks,
  template variety, and salary/equity transparency where a source
  actually discloses it. Registration stays closed, no auto-apply,
  photos stay owner-only.

## Batch 125 (2026-12-21, local pending CI; hosted Quality root-cause fix)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed.

- Hosted Quality on the Batch 123 exact head failed in 31 seconds.
  Reproduced on a fresh archive checkout: roadmap traceability
  referenced the git-ignored dashboard baseline PNGs, which exist
  locally but not in a hosted checkout, so 17.19 evidence failed
  with four referenced-file-not-found errors. Batch 125 points the
  evidence at the tracked base64 twins and lists the Batch 122
  saved/jobs twins. The same fresh-checkout run exposed the new
  Batch 124 email-template test as an orphan; it is now wired into
  the unit script. Registration stays closed, no auto-apply,
  photos stay owner-only.

## Batch 126 (2026-12-21, local pending CI; browser-suite root-cause fix)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed.

- Exact-head CI #1301 on Batch 125: Quality gates passed with only
  the eight known lint warnings (hosted npm audit included), but
  Services failed in the browser step, as it had on Batch 124
  (#1299, same step), pointing at the Batch 124 email-template
  section. Its template text rendered in an unstyled `pre`, whose
  long lines can widen the saved-lead detail on narrow screens.
  Batch 126 wraps the template text (`pre-wrap`, break anywhere),
  spaces the card like the surrounding sections and uses the shared
  secondary button style. Registration stays closed, no auto-apply,
  photos stay owner-only.

## Batch 127 — Oracle shared-VM deployment evidence; anchor entrypoint fix (2026-12-22)

- Deployed revision 6524e20 (Batch 126) to the approved Oracle Hyderabad
  trial VM under /srv/apps/careerscope, isolated compose project with its own
  containers, network, volumes and host-generated secrets. Registration stays
  closed (REGISTRATION_ENABLED=false). Trial VM must be deleted by 2027-01-18;
  no PAYG upgrade.
- Shared-VM topology: CareerScope publishes only 127.0.0.1:18100 (web, which
  proxies /api); Postgres, Redis and the API publish no host port. A shared
  Caddy owns 80/443 and routes careerscope.tech to that loopback upstream;
  HTTPS activates once DNS points at the VM (ACME cannot pass while DNS serves
  the preview host). Health verified on loopback and through the shared proxy:
  /api/health returns {"status":"ok"}, home page 200, api/web/postgres/redis
  containers healthy.
- Fixed a real production-compose defect found by the deployment: the
  network-anchor used the proxy (Caddy) image with a shell command, but the
  image entrypoint is the Caddy binary, so the anchor crash-looped with
  unknown command "sh". The anchor now overrides the entrypoint to /bin/sh.
- Daily backup: VM timer careerscope-backup.timer (02:30 IST) writes a
  checksummed archive (PostgreSQL custom dump, private volume, config/secrets)
  with 14-day retention; a daily 03:00 IST off-VM pull copies it to private
  storage. First archive verified: SHA256SUMS pass and pg_restore --list reads
  the dump (368 TOC entries).
- No traceability item promoted: exact-head CI for the deployed snapshot,
  owner acceptance, DNS/HTTPS cutover, volume-encryption proof and pen
  test/DAST remain open. Verified count stays 167/328 (50.9%).

## Batch 128 (2026-12-22, local pending CI; manual save-from-URL clipper, competitor gap)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed.

- Gates snapshot: exact-head CI #1303 on Batch 126 head `8d04139` is
  green (Quality gates + Services, integration and browser suites;
  Production image build skipped), so the Batch 126 browser-suite fix
  is proven on its exact head. Batch 127 part 1 `15fcb09` CI #1304
  failed Quality gates before its audit-manifest part landed; exact
  head `ba92243` CI #1305 was still pending when this batch was
  written, so Batch 127/128 claim no exact-head promotion. The
  duplicated-Batch wording for Batch 127 in the file-audit manifest is
  corrected to "Batch 127" (wording only, hashes unchanged).
- Batch 128 implementation (competitor gap from Batch 124): a manual
  save-from-URL clipper. The candidate pastes an HTTPS posting link
  they found themselves and types title/company (location optional) on
  the Saved screen (en/te/hi); `POST /api/leads/manual` stores it as a
  saved lead with source `manual`, no match score and no posted date.
  Saving does not fetch, scrape or verify the pasted page (the
  existing link check may later test whether the link responds), and
  saving the same role/company/link again returns the existing lead
  (hash-insensitive fingerprint). Manual leads never enter search
  runs or rescoring. Public Features copy now truthfully mentions
  pasting a posting link (SEO, en/te/hi); no ranking is claimed.
  Remaining competitor gaps queued: contacts/networking tracker,
  LinkedIn profile review checklist, personal portfolio export,
  career map/skill path, deeper ATS formatting checks, template
  variety, and salary/equity transparency where a source discloses it.
- Oracle backend: registration stays closed and the public site is
  still the preview (registration/sign-in disabled banner). A public
  probe of the VM shared proxy answered, but `/api/health` through
  the VM address returned the preview not-found page, so backend
  health is only proven on loopback as recorded in Batch 127 — DNS/
  HTTPS cutover remains open and no public backend health is claimed.
  No auto-apply, photos stay owner-only.

## Batches 129-132 (2026-12-22, local pending CI; competitor gaps: contacts, LinkedIn checklist, portfolio, career map, ATS depth, templates, SEO/core flow)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed:
these batches deepen already-verified areas (10.01/10.04/11.03/15.11/
18.10) and competitor gaps, so the verified count does not move.

- Gates snapshot: Batch 128 head `063017e` CI #1306 was still waiting
  behind Batch 127 part 1 `15fcb09` CI #1304 (Quality gates failed
  before its audit-manifest part landed, Services still running) when
  these batches were written; Batch 127 exact head `ba92243` CI #1305
  was cancelled by concurrency when #1306 queued. No exact-head
  promotion is claimed for Batches 127-132 until the pushed head's CI
  is green and owner acceptance is recorded.
- Batch 129 implementation (contacts/networking tracker): candidate-
  owned `network_contacts` (migration 0035), owner-scoped CRUD at
  `/api/network-contacts`, cap 200 and one entry per name+company
  enforced in the insert, relationship/follow-up dates/own note,
  overdue/due badges and mark-contacted on Applications (en/te/hi),
  included in DSAR export and erasure. CareerScope never discovers,
  scrapes, messages or verifies these people and never shares them.
- Batch 130 implementation (LinkedIn checklist + portfolio export):
  `POST /api/resume-builder/linkedin-checklist` derives a 10-item
  review checklist only from the candidate's resume document (no
  LinkedIn access, candidate changes their profile themselves);
  `POST /api/resume-builder/portfolio` downloads a standalone
  portfolio HTML file (escaped, no scripts/tracking/external assets,
  OG/meta included) the candidate hosts themselves — CareerScope
  does not publish it. Both wired into the resume builder (en/te/hi).
- Batch 131 implementation (career map/skill path): Skills now shows
  a Now/Next/Later/Done career map built deterministically only from
  saved-job skill gaps and the candidate's study-plan statuses
  (learning = Now, planned = Next, unplanned gaps = Later, done stays
  visible; top gap becomes Now when nothing is being learned). No
  courses, resources or market claims are added (en/te/hi).
- Batch 132 implementation (ATS depth, templates, SEO/core flow):
  seven deeper ATS checks (headline, location, https profile links,
  duplicate skills, consistent date format, action-verb bullets,
  first-person pronouns); two new single-column templates (Minimal,
  Executive; migration 0036 widens the saved-version template check);
  public Features copy and metadata truthfully mention contacts,
  career map, ATS checks, five templates, LinkedIn checklist and
  portfolio page (en/te/hi, no ranking claimed); command-palette
  keywords cover contacts/career map/portfolio/LinkedIn so the core
  flow finds them. Remaining competitor gap queued: salary/equity
  transparency where a source discloses it.
- Oracle backend: registration stays closed and the public site is
  still the preview (registration/sign-in disabled banner). Backend
  health is only proven on loopback as recorded in Batch 127 — DNS/
  HTTPS cutover remains open and no public backend health is claimed.
  No auto-apply, photos stay owner-only. Telugu/Hindi copy in these
  batches is AI-assisted, not native-speaker validated.

## Batches 133-134 (2026-12-22, local pending CI; salary/equity transparency core, SEO)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. Stages 1-4 unchanged 50/57. Deployment-readiness
estimate unchanged **~82%** (estimate). No promotion is claimed:
these batches close the last queued competitor gap (salary/equity
transparency) inside already-partial Stage 15 items, so the verified
count does not move.

- Gates snapshot: local `fd7fbdb` and remote `65b8e46` (Batches
  129-132, parts 1/2 + 2/2) are content-equivalent — identical tree
  `4286267c` — so local develop was reconciled to the remote head
  with no content loss. Exact-head CI #1308 on `65b8e46` was still
  pending (queued) and Pages deploy #159 on the same head succeeded
  when these batches were written; no exact-head promotion is claimed
  for Batches 129-134 until the pushed head's CI is green and owner
  acceptance is recorded.
- Batch 133 implementation (salary/equity transparency core): a
  posting that states only bonus/equity/other components (no base
  figure, no raw salary wording) previously read as "Salary not
  disclosed" everywhere. It now counts as disclosed in
  `formatSalary`/`formatSalaryLabel`, `salaryFreshness` and
  `careerInsights` coverage, with a component summary that keeps
  percentages as percentages, keeps stated currency/period, names
  unquantified components as stated-but-not-quantified, and names
  the missing base ("base salary not disclosed") instead of implying
  a total. Components are never converted into, or summed with, a
  base salary, and the disclosed-salary median still uses annual
  figures only within one currency.
- Batch 134 implementation (SEO/public truthfulness): public
  Features copy and page metadata now truthfully state that salary,
  bonus and equity are shown only where the source discloses them,
  with the source named, and undisclosed pay is labelled undisclosed
  and never estimated (en/te/hi; no ranking claimed).
- Local gates for Batches 133-134: domain tests 1107/1107,
  typecheck clean (160 test files), lint 0 errors, localization
  coverage pass. Registration stays closed
  (REGISTRATION_ENABLED=false by default, startup rejects enabling
  it) and the public site is still the preview; DNS/HTTPS cutover
  remains open and no public backend health is claimed. No
  auto-apply, photos stay owner-only. Telugu/Hindi copy in these
  batches is AI-assisted, not native-speaker validated.

## Batch 135 (2026-12-22, CI fix loop; audit-manifest formatting)

- Exact-head CI #1310 on Batches 133-134 head `1822d6e` failed the
  Quality gates job at `npm run gates:test`: Prettier rejected
  `docs/audits/STAGE-01-FILE-AUDIT.json` (the manifest refresh wrote
  non-Prettier JSON). Pages deploy #161 on the same head succeeded.
  No product code was at fault; domain tests, typecheck, lint and
  localization had passed locally.
- Fix: the audit manifest is Prettier-formatted and the file-audit
  check still passes. Verified count unchanged **167/328 (50.9%)**;
  no promotion is claimed until the new pushed head's exact-head CI
  is green and owner acceptance is recorded. Registration stays
  closed; no auto-apply, photos stay owner-only.

## Batch 136 (2026-12-22, local only, push queued for owner; CI root cause, DNS correction, UI fidelity)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. No promotion is claimed. Registration stays closed,
no auto-apply, photos stay owner-only.

- Gates snapshot: exact-head CI #1312 on `94ad476` (Batch 135) —
  Quality gates green, Services failed in the browser step
  (`npm run test:ui`). Reproduced locally with embedded
  PostgreSQL/Redis and the production web build: the Chromium
  browser/axe/keyboard/responsive suite passes, then visual
  regression fails on `saved-mobile` (107,659 pixels changed,
  32.707%). Root cause: Batch 128's manual save-from-URL clipper
  changed the Saved screen and its visual baselines were never
  regenerated. Fix: saved baselines (PNG + base64 twins) regenerated
  deliberately with this batch; no check was weakened.
- DNS/HTTPS correction (supersedes the Batch 127-134 statements that
  DNS/HTTPS cutover was open and the public site was still the
  preview): live-verified 2026-12-22 — `https://careerscope.tech/`
  returns 200 through the shared Caddy proxy with HSTS,
  `https://careerscope.tech/api/health` returns `{"status":"ok"}`,
  and `https://www.careerscope.tech/` 301-redirects to the apex.
  Apex/www DNS point at the Oracle trial VM. The deployed revision
  predates Batches 128-136, so newer features are not claimed live;
  redeploy waits for owner approval. Registration remains closed
  on the live site.
- UI fidelity audit against the selected Muse 5 Clean Light Navy
  desktop concept and Mobile 1 (no new theme, no redesign): 24
  routes captured at desktop/tablet/mobile with a defect report.
  Honest verdict: tokens match the selected concept, layout does
  not yet — hero is not full-width with the journey card inside,
  stats sit in the left column, deadlines/pipeline panels are
  absent, topbar lacks the ⌘K chip and name/role, the mobile tab
  bar cuts off an item, and public pages are a narrow sparse
  column. This batch applies the first CSS fidelity steps toward
  the selected proportions (content measure/padding, hero size,
  rectangular topbar search, mobile tab width with scroll fade,
  public-page canvas/measure/card radius); the structural
  dashboard work remains queued and UI is not claimed premium or
  pixel-faithful.

## Batch 137 (2026-12-22, local only, push queued for owner; structural UI fidelity)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. No promotion is claimed. Registration stays closed,
no auto-apply, photos stay owner-only.

- Structural dashboard work queued by Batch 136, against the selected
  Muse 5 Clean Light Navy desktop concept and Mobile 1 (no new theme,
  no redesign): full-width hero with the glass "Your Career Journey"
  card inside it (greeting, one subline, outline pill action;
  freshness/refresh inside the hero; separate navy right rail
  removed), four full-width stat cards with icon-left rhythm kept at
  small widths, and Recommended jobs + Application Pipeline beside
  Upcoming Deadlines. Pipeline counts come from `/api/pipeline`
  (Saved/Applied/Interviewing/Offer, tracked total; no invented
  screening stage or deltas) and deadlines from saved offer decision
  deadlines in `/api/offers` (days-left computed from the saved date,
  honest empty/error states).
- Topbar to selected: search carries the ⌘K chip and opens the real
  command palette on click (same as Ctrl/Cmd+K); generic "User / Job
  Seeker" name/role beside the avatar. Mobile tab bar is five clean
  primary tabs (Dashboard, Jobs, Applications, Saved, Resume) plus a
  More sheet holding every remaining destination in sidebar order —
  no cut-off item; the browser suite now asserts five primary tabs
  and opens More before the unchanged destination assertion.
- Public pages: wider 1200px measure and denser card rhythm, one
  registration notice per page; registration remains closed.
- Evidence: 24 routes captured at desktop 1440 / tablet 768 / mobile
  390 against the local production build with mocked session data
  (pipeline/deadline fixture labelled synthetic; empty states proven
  by visual baselines), contact sheets and a selected-vs-current
  side-by-side; all routes render an h1 with no page errors and no
  horizontal overflow. Visual baselines (dashboard light/dark,
  jobs, saved; PNG + base64 twins) regenerated deliberately and the
  compare pass is 0 changed pixels on all ten screens.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite fail 0, web
  production build. Remaining honest gaps: hero artwork is still
  flat SVG (no licensed photo asset; not faked), sidebar keeps 12
  real destinations vs the concept's 7, 768px is the mobile regime,
  non-dashboard route width/empty-state polish still queued. UI is
  not claimed premium or pixel-faithful; owner visual acceptance
  and exact-head CI wait for the morning push.

## Batch 138 (2026-12-22, local only, push queued for owner; hero photo, tablet regime, route width/empty polish)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. No promotion is claimed. Registration stays closed,
no auto-apply, photos stay owner-only.

- Hero artwork: the flat SVG mountains are replaced by a licensed CC0
  snow-mountain photograph (WordPress Photo Directory photo 34267ffd1c
  by shirishpoudel07, cropped to the sky-and-peaks band, metadata
  stripped; credit and licence in `docs/ASSET-CREDITS.md`) with the
  selected concept's exact left fade into the white hero card
  (transparent at the photo's left edge, fully opaque by 46% across;
  later fade and narrower subtext on tablet so greeting text stays on
  white; dimmed with a later fade in dark theme).
- Tablet regime: 768px is now tablet — the 768-1024px icon-rail sidebar
  (tooltips naming each destination, no squeezed promo card/tagline, no
  duplicate topbar brand) is the operable navigation at 768px, and the
  Mobile 1 bottom tab bar applies below 768px. The browser suite's
  breakpoint assertions now prove 768px rail / 767px compact.
- Non-dashboard route width: signed-in routes share the shell content
  measure and left edge — jobs results no longer re-centre inside 48px
  padding, profile/matching/preparation/career-overview widen to
  1180px, settings heading and panels share one left-aligned 960px
  form measure, and account-security/profile-editor no longer centre
  narrower cards. The jobs workspace stacks through tablet with a
  full-width search-history strip.
- Empty-state polish: block empty states are dashed cards with a tinted
  icon tile; the saved/applications list empty state is a dashed card
  with its action spaced below; mobile tab labels no longer clip.
  Sidebar rhythm moves to 18px icons / 14.5px labels (12 real
  destinations kept vs the concept's 7).
- Evidence: 24 routes captured at desktop 1440 / tablet 768 / mobile
  390 against the local production build with mocked session data
  (pipeline/deadline fixture labelled synthetic; sign-in captured
  unauthenticated, registration closed), contact sheets and a
  selected-vs-current side-by-side; all routes render an h1 with no
  page errors and no horizontal overflow, tablet rail 76px with the
  compact nav hidden. Visual baselines (dashboard light/dark, jobs,
  saved; base64 twins) regenerated deliberately and the compare pass
  is 0 changed pixels on all ten screens.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite fail 0,
  web production build. UI is
  not claimed premium or pixel-faithful; owner visual acceptance and
  exact-head CI wait for the morning push.

## Batch 139 (2026-12-22, local only, push queued for owner; sidebar, mobile topbar, jobs cards)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. No promotion is claimed. Registration stays closed,
no auto-apply, photos stay owner-only.

- Sidebar to the selected Muse 5 concept: brand mark and name only
  (the tagline row under the brand is gone), 19px wordmark aligned
  with the nav icons, concept nav rhythm at 44px rows so all twelve
  real destinations still fit a 900px viewport without the nav
  scrolling (the concept shows seven; no destination was hidden to
  match it), and the promo card restyled to the concept's bordered
  card without reproducing its premium upsell.
- Mobile topbar to Mobile 1: below 768px the bar is brand, search,
  bell and avatar only. The theme and sign-out circles leave the bar;
  the same actions are labelled rows in the More sheet, running the
  same handlers as the desktop topbar buttons. The browser suite now
  asserts the utilities are absent from the mobile bar and present
  in the sheet.
- Jobs cards: source choices are two wide cards per row (one per row
  on a phone) so the unavailable reason reads on one line instead of
  wrapping in a narrow four-across column, with the source name
  semibold and unavailable cards on the subtle surface. Result cards
  read title-first with the company under it, the match score is the
  concept's green pill (dark-theme pair included), and skill chips
  are tinted rectangles. Dashboard recommended-job cards take the
  concept proportions (18px padding, 46px logo tile, 15px title,
  full-width outline action). Journey checklist spacing tightened.
- Evidence: 24 routes captured at desktop 1440 / tablet 768 / mobile
  390 against the local production build with mocked session data
  (pipeline/deadline fixture labelled synthetic; public routes and
  sign-in captured unauthenticated, registration closed), contact
  sheets, a selected-vs-current side-by-side, and the mobile More
  sheet open proving the theme/sign-out rows with zero utilities in
  the bar; all routes render an h1 with no page errors and no
  horizontal overflow. Visual baselines (dashboard light/dark, jobs,
  saved; base64 twins) regenerated deliberately and the compare pass
  is 0 changed pixels on all ten screens.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 953 pass / 0 fail,
  web production build. Remaining honest gaps: sidebar keeps 12 real
  destinations vs the concept's 7, desktop topbar keeps theme/sign-out
  circles (concept shows location/bell/avatar; no location selector
  is faked), sign-in remains unavailable locally. UI is not claimed
  premium or pixel-faithful; owner visual acceptance and exact-head
  CI wait for the morning push.

## Batch 140 (2026-12-22, local only, push queued for owner; account menu, public mobile header, error cards)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. No promotion is claimed. Registration stays closed,
no auto-apply, photos stay owner-only.

- Desktop/tablet topbar to the selected Muse 5 concept: search with
  the ⌘K chip, bell, avatar, generic name/role and a chevron. The
  theme and sign-out utility circles are gone; the same handlers are
  labelled rows in the account menu the chevron opens, with a
  Settings row (`accountMenu` en/te/hi, AI-assisted). No location
  selector is faked. Below 768px the same actions also stay as
  labelled More-sheet rows. The browser suite now opens the account
  menu before every theme/sign-out action.
- Public mobile header: brand and Sign in on the top row, then one
  horizontally scrollable nav row with a right-edge fade, instead of
  links wrapping into a ragged two-row block. Every destination
  stays reachable and Sign in stays visible (it moved out of the
  scrolling nav after the first capture showed it clipped).
- Block error states read as the same white 20px card family as the
  empty states (tinted icon tile, danger title, muted message,
  retry) instead of bare red text on the canvas; invitations,
  referrals, recruiter and admin no longer repeat the identical
  sentence as title and message.
- Evidence: 24 routes captured at desktop 1440 / tablet 768 / mobile
  390 against the local production build with mocked session/empty
  owner data (public routes and sign-in unauthenticated, registration
  closed), contact sheets, a selected-vs-current side-by-side, and
  the account menu open on desktop and mobile; all routes render an
  h1 with no page errors and no horizontal overflow. Visual
  baselines (dashboard light/dark, jobs, saved, sign-in; base64
  twins) regenerated deliberately and the compare pass is 0 changed
  pixels on all ten screens.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 953 pass / 0 fail,
  web production build. Remaining honest gaps: sidebar keeps 12 real destinations
  vs the concept's 7, no location selector is faked, sign-in remains
  unavailable locally. UI is not claimed premium or pixel-faithful;
  owner visual acceptance and exact-head CI wait for the morning
  push.

## Batch 141 (2026-12-22, local only, push queued for owner; sidebar help row, error dedupe, visual baselines)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Sidebar to the selected Muse 5 concept: it ends with Help & Support
  under the promo card, reaching the real public contact page (icon-only
  on the tablet rail, same row in the mobile More sheet), instead of an
  email block. The signed-in identity and private-workspace note move
  into the account menu header, where the concept puts the user. The
  browser suite's destination expectations now include the help row
  last on sidebar and compact nav. Stat cards carry the concept's
  truthful sublabels (Saved "For later", Applied "Active tracking",
  en/te/hi AI-assisted) and the mobile avatar matches the bell circle.
- Inline error states no longer repeat the identical sentence twice:
  twelve call sites passed the same copy as both the what-failed and
  detail halves (visible on Applications analytics/contacts), so the
  shared `ErrorState` renders identical halves once; distinct pairs are
  unchanged.
- Public pages gain a footer (brand, registration-closed note, contact
  address; no duplicate nav, no claim) instead of ending mid-canvas,
  and the sign-in-unavailable card states registration is not open with
  real Features/Contact links. Registration remains closed.
- Core checklist (17.19): visual baselines grow from ten to sixteen
  screens — saved and jobs dark variants at 390px/1280px (the gap Batch
  122 left open) plus applications empty-state baselines at both widths
  with mocked empty analytics/contacts fixtures (fractions null, never
  invented), tracked as base64 twins; compare pass is 0 changed pixels
  on all sixteen. Remaining signed-in routes and populated states still
  have no baselines, so 17.19 stays partial.
- Evidence: 24 routes captured at desktop 1440 / tablet 768 / mobile
  390 against the local production build with mocked session/empty
  owner data (public routes and sign-in unauthenticated, registration
  closed), contact sheets, a selected-vs-current side-by-side, and
  the account menu open on desktop and mobile showing the identity
  header; all routes render an h1 with no page errors and no
  horizontal overflow.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 953 pass / 0 fail,
  web production build, visual compare 0 changed on sixteen screens.
  Remaining honest gaps: sidebar keeps 12 real destinations vs the
  concept's 7, no location selector is faked, sign-in remains
  unavailable locally. UI is not claimed premium or pixel-faithful;
  owner visual acceptance and exact-head CI wait for the morning push.

## Batch 142 (2026-12-22, local only, push queued for owner; all-route visual baselines, tablet rail repair, preview consents)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from sixteen to forty
  screens — every remaining signed-in route (resume, skills, insights,
  AI assistant, career resources, settings, preparation, matching,
  invitations, referrals, recruiter, admin) at 390px/1280px in its
  settled empty or restricted state, tracked as base64 twins with the
  baseline PNGs git-ignored by one generalised rule. Flagged-off
  invitations/referrals/recruiter answer 403 exactly as the real API
  does, so their baselines are the honest unavailable cards; admin
  renders the candidate restricted state; fractions and medians stay
  null, never invented. The capture now refuses a stuck loading screen
  as a baseline. Compare pass is 0 changed pixels on all forty, and
  the sixteen pre-existing baselines are byte-unchanged. Populated
  states and dark variants for the new routes still have no baselines,
  so 17.19 stays partial.
- Screenshot audit defect (Muse 5/Mobile 1 fidelity): at the 768px
  tablet regime every icon-rail destination rendered as a blank tile —
  the nav SVG flex-shrank to 0px wide, so the only visible label on
  the rail was invisible while the browser suite still passed. Rail
  icons are now flex-none at 20px (help row included) and the browser
  suite asserts every rail icon is at least 16px wide at 768px.
- Public pages: the Batch 141 footer sat mid-viewport on short pages
  with blank canvas below; the public shell is now a column so main
  stretches and the footer sits at the viewport bottom.
- Preview honesty: preview mode had no consent-registry response, so
  Settings rendered that section as a load error. Preview now returns
  the registry with every entry not_recorded (mailbox integration
  not_available, as the real API reports) and no revoke/deletion
  action available, since preview writes are refused; unit-tested.
- Evidence: 24 routes captured at desktop 1440 / tablet 768 / mobile
  390 against the local production build with mocked session/empty
  owner data (public routes and sign-in unauthenticated, registration
  closed), contact sheets reviewed, tablet rail re-captured with all
  thirteen icons visible; all routes render an h1 with no page errors,
  no horizontal overflow and no unmocked API read.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 954 pass / 0 fail,
  web production build, visual compare 0 changed on forty screens.
  Remaining honest gaps: sidebar keeps 12 real destinations vs the
  concept's 7, no location selector is faked, sign-in remains
  unavailable locally. UI is not claimed premium or pixel-faithful;
  owner visual acceptance and exact-head CI wait for the morning push.

## Batch 143 (2026-12-22, local only, push queued for owner; populated and dark visual baselines, lead-card repair)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from forty to
  seventy-four screens. Dark empty/restricted variants now cover the
  thirteen signed-in routes that only had light baselines
  (applications, resume, skills, insights, AI assistant, career
  resources, settings, preparation, matching, invitations, referrals,
  recruiter, admin) at 390px/1280px, so all sixteen signed-in routes
  carry both themes at both widths; flagged-off invitations, referrals
  and recruiter still answer 403 exactly as the real API does, so their
  dark baselines are the honest unavailable cards. Populated light
  baselines cover the core dashboard, saved, applications and insights
  routes at both widths with a synthetic, labelled fixture owner
  (sample candidate, example.test links, candidate-entered manual
  leads): the five sample leads (2 saved, 2 applied, 1 interviewing)
  are the single source the pipeline stages, application analytics and
  insights fixtures are counted from, leads answer status-filtered as
  the real API does, and a populated capture must render its fixture
  text and make no unmocked API read or it fails instead of
  baselining the wrong screen. Compare pass is 0 changed pixels on all
  seventy-four, and the forty pre-existing baselines are
  byte-unchanged. Populated states for the remaining routes and
  populated dark variants still have no baselines, so 17.19 stays
  partial.
- Screenshot audit defect (Muse 5/Mobile 1 fidelity): the populated
  saved baseline exposed lead cards floating mid-card with a blank
  left gutter — the global button rule centres its content, so the
  card's single grid column shrink-wrapped instead of stretching. Lead
  cards now declare a full-width column and stretch justification;
  the populated saved/applications baselines prove the repair.
- Evidence: 24 routes captured at desktop 1440 / tablet 768 / mobile
  390 against the local production build with mocked session/empty
  owner data (public routes and sign-in unauthenticated, registration
  closed), account-menu proofs on desktop and mobile, populated and
  dark baselines reviewed; all routes render an h1 with no page
  errors, no horizontal overflow and no unmocked API read.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 954 pass / 0 fail,
  web production build, visual compare 0 changed on seventy-four
  screens. Remaining honest gaps: sidebar keeps 12 real destinations
  vs the concept's 7, no location selector is faked, sign-in remains
  unavailable locally. UI is not claimed premium or pixel-faithful;
  owner visual acceptance and exact-head CI wait for the morning push.

## Batch 144 (2026-12-22, local only, push queued for owner; populated remaining routes and populated dark visual baselines)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from seventy-four to
  one hundred and two screens. Populated light baselines now cover
  the remaining routes that can hold owner data (jobs results and
  saved searches, resume profile and builder documents, skills gaps
  and study plan, settings, preparation report) at 390px/1280px, and
  populated dark baselines cover all nine populated routes (the core
  dashboard, saved, applications and insights plus the five above)
  at both widths. The static catalogue/status routes (AI assistant,
  career resources, matching) and the flagged-off or
  candidate-restricted routes (invitations, referrals, recruiter,
  admin) have no distinct populated state, so their light and dark
  empty/restricted baselines remain the honest screens; no
  invitations, referrals, employers or administrator surface is
  invented. Every populated fixture describes the same synthetic,
  labelled sample owner: the search detail widens to the full shape
  the jobs route parses (dimension weights copied from the shared
  MATCH_WEIGHTS, every dimension scored at the job's score), the
  searches list carries the same source outcome as the detail, skill
  study-plan entries cover the same two gaps insights reports, the
  preparation checks quote only the sample profile's own fields, the
  verification claim stays claimed-unverified and the settings claim
  stays pending, consents stay not_recorded and marketing stays off.
  A populated capture must still render its fixture text and make no
  unmocked API read; captures now also refuse horizontal overflow,
  and the populated resume capture waits for the builder's debounced
  preview instead of racing it. Compare pass is 0 changed pixels on
  all one hundred and two screens. The insights populated baselines
  were regenerated deliberately: the same owner's study plan now
  renders in their study-plan section. The other seventy-two prior
  baselines are byte-unchanged (antialiasing-noise regenerations with
  0 pixels over tolerance were restored, not committed). Exact-head
  CI and owner acceptance remain open, so 17.19 stays partial.
- Screenshot audit (Muse 5/Mobile 1 fidelity): populated light and
  dark contact sheets at mobile and desktop widths reviewed against
  the selected concepts; no new layout defect found in the populated
  screens. The audit did expose two fixture incoherences, fixed
  before baselining: the jobs history panel reported no source
  outcomes for a run whose detail reported one, and the profile
  editor's verification-claims and visibility reads were unmocked
  404s in every resume capture (now mocked empty/private for the
  empty state and with one claimed-unverified sample claim when
  populated).
- Evidence: one hundred and two visual baselines captured and
  compared against the local production build with mocked
  session/owner data (public sign-in unauthenticated, registration
  closed), populated and dark contact sheets reviewed; every capture
  renders an h1 in its named theme with no stuck loading state, no
  horizontal overflow and, when populated, no unmocked API read.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 954 pass / 0 fail,
  web production build, visual compare 0 changed on one hundred and
  two screens. Remaining honest gaps: sidebar keeps 12 real
  destinations vs the concept's 7, no location selector is faked,
  sign-in remains unavailable locally. UI is not claimed premium or
  pixel-faithful; owner visual acceptance and exact-head CI wait for
  the morning push.

## Batch 145 (2026-12-22, local only, push queued for owner; public surface theme and visual baselines)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Muse 5/Mobile 1 fidelity defect: the public pages, sign-in and the
  route-state screens (not-found, error, loading) ignored the stored
  theme and always rendered light, so a visitor who chose dark in the
  workspace got a white public site. They now honour the same stored
  preference as the signed-in shell. The base surface tokens carry the
  shell's exact dark values under `[data-theme='dark']` (the shell's
  more specific mapping still wins inside it, so signed-in screens are
  unchanged), the public page gradient and the wordmark gradient flip
  to the light-on-navy pair the sidebar already uses, and sign-in and
  route-state paint the dark canvas. Registration remains closed; only
  the palette follows the visitor's preference.
- Core checklist (17.19): visual baselines grow from one hundred and
  two to one hundred and forty-four screens. Sign-in gains its dark
  variant and every public route (the ten sitemap routes: features,
  how-it-works, about, contact, grievance, resources and the four
  guides) is baselined full-page in light and dark themes at 390px and
  1280px as base64 twins, with the stored theme seeded before any app
  script reads it. An unsigned capture must now prove it rendered its
  own route in its named theme with an h1, its fixture text, the
  registration-closed note and no horizontal overflow, or it fails
  instead of baselining the wrong screen; the public guides list
  answers empty so the resources index baselines only the built-in
  guides and never races a retry. The sign-in light baselines gain
  base64 twins like every other screen. Compare pass: all one hundred
  and forty-four screens pass, one with three antialiasing-noise pixels
  and the rest zero; the one hundred and two prior baselines are
  byte-unchanged (two antialiasing-noise regenerations with zero
  pixels over tolerance were restored, not committed). Exact-head CI
  and owner acceptance remain open, so 17.19 stays partial.
- Evidence: dark and light contact sheets for the public surface at
  mobile and desktop widths reviewed against the selected Muse 5 and
  Mobile 1 concepts; brand name readable on dark, cards, note, contact
  form and footer on the same navy palette as the signed-in dark
  shell, footer at the viewport bottom on short pages, registration
  closed on every screen.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 954 pass / 0 fail,
  web production build, visual compare pass on one hundred and
  forty-four screens. Remaining honest gaps: sidebar keeps 12 real
  destinations vs the concept's 7, no location selector is faked,
  sign-in remains unavailable locally. UI is not claimed premium or
  pixel-faithful; owner visual acceptance and exact-head CI wait for
  the morning push.

## Batch 146 (2026-12-22, local only, push queued for owner; tablet 768px and Telugu/Hindi visual baselines)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from one hundred and
  forty-four to two hundred and thirty-two screens. The 768px tablet
  regime (icon rail, narrower content measure) is baselined for every
  route/state/theme combination already covered at desktop width —
  seventy-two tablet screens derived from the desktop entries so the
  widths cannot drift apart in coverage — and Telugu and Hindi each
  gain eight core screens (sign-in, populated dashboard at mobile and
  desktop widths, populated saved, applications, jobs and settings,
  and the public features route) with the stored interface language
  seeded as a returning visitor's browser would carry it. A te/hi
  capture must prove its localized chrome rendered, the document
  language followed, and (unsigned) the registration-closed note in
  its own language, or it fails instead of baselining English under a
  te/hi name; every capture now also asserts the document language.
  `VISUAL_FILTER=<substring>` runs one regime (for example `-tablet`
  or `-te-`) so adding baselines never regenerates the rest. Compare
  pass: all two hundred and thirty-two screens pass, two hundred and
  twenty-four at zero changed pixels and eight with four to nine
  antialiasing-noise pixels. Remaining routes and dark variants in
  te/hi still have no baselines, and exact-head CI and owner
  acceptance remain open, so 17.19 stays partial.
- Screenshot audit defects (Muse 5/Mobile 1 fidelity), all found by
  the new baselines and fixed before locking them in: at tablet
  widths the public header's Sign in wrapped under the brand (the
  mobile header pattern now covers 768-1023px, mobile and desktop
  rendering unchanged); preparation selects and answer textareas were
  bare native controls — white boxes touching their labels on the
  dark surface — and now carry the workspace control styling in both
  themes; the applications analytics funnel printed raw English
  pipeline status names in Telugu and Hindi and now uses the same
  localized status labels as the saved/applications lists (a
  candidate-named custom stage stays exactly as entered). Nine prior
  baselines (preparation and applications-populated screens showing
  those controls and labels) were regenerated deliberately; the
  other one hundred and thirty-five prior baselines are
  byte-unchanged.
- Evidence: tablet and te/hi contact sheets reviewed against the
  selected Muse 5 and Mobile 1 concepts; rail icons visible at
  768px, Telugu and Hindi glyphs render in native script with no
  tofu, no horizontal overflow, bottom-nav labels fit, registration
  closed in English, Telugu and Hindi on every unsigned screen.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 954 pass / 0 fail,
  web production build, visual compare pass on two hundred and
  thirty-two screens. Remaining honest gaps: sidebar keeps 12 real
  destinations vs the concept's 7, no location selector is faked,
  sign-in remains unavailable locally. UI is not claimed premium or
  pixel-faithful; owner visual acceptance and exact-head CI wait for
  the morning push.

## Batch 147 (2026-12-22, local only, push queued for owner; Telugu/Hindi Mobile 1 visual parity)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from two hundred and
  thirty-two to three hundred and sixty-two screens. Every route,
  state and theme combination baselined at Mobile 1 width (390px) in
  English is now derived again in Telugu and in Hindi — seventy-two
  screens per language: sign-in and the ten public routes in light and
  dark, all sixteen signed-in routes' empty or restricted states in
  both themes, and the nine populated routes in both themes — so the
  three languages cannot drift apart in mobile coverage. One hundred
  and thirty baselines are new; the fourteen existing te/hi mobile
  baselines regenerated byte-unchanged and no prior baseline moved.
  Each te/hi capture seeds the stored interface language as a
  returning visitor's browser would carry it and must prove its
  localized chrome rendered, the document language followed, no
  horizontal overflow, and (unsigned) the registration-closed note in
  its own language; populated captures keep their fixture-text and
  no-unmocked-API-read proofs, and the flagged-off invitations,
  referrals and recruiter routes baseline their honest 403
  unavailable cards in te/hi too, never invented data. Compare pass:
  all one hundred and forty-four te/hi mobile screens at zero changed
  pixels. The remaining desktop and tablet combinations in te/hi
  (beyond the populated desktop dashboard) still have no baselines,
  and exact-head CI and owner acceptance remain open, so 17.19 stays
  partial.
- Screenshot audit (Muse 5/Mobile 1 fidelity): te/hi contact sheets
  for signed-in empty/restricted, populated and public screens in
  both themes reviewed against the selected concepts; Telugu and
  Hindi glyphs render in native script with no tofu, bottom-nav
  labels fit, dark variants hold the Muse 5 navy surface, and no new
  layout defect was found, so no UI code changed in this batch. Two
  honest limits stay visible in the baselines themselves: the four
  public guide bodies remain English below their localized title and
  summary, with that limit stated on the page in te/hi, and sample
  fixture data (job titles, preparation check text) stays English as
  data, exactly as candidate-entered data would.
- Evidence: one hundred and forty-four te/hi mobile baselines
  captured and compared against the local production build with
  mocked session/owner data (public routes and sign-in
  unauthenticated, registration closed in English, Telugu and Hindi
  on every unsigned screen); every capture renders its h1, named
  theme and document language with no page error, no horizontal
  overflow and no unmocked API read on populated screens.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 954 pass / 0 fail,
  web production build, visual compare pass on all three hundred and
  sixty-two screens. Remaining honest gaps: sidebar keeps 12 real destinations vs the concept's 7, no
  location selector is faked, sign-in remains unavailable locally,
  te/hi native-speaker review is outstanding. UI is not claimed
  premium or pixel-faithful; owner visual acceptance and exact-head
  CI wait for the morning push.

## Batch 148 (2026-12-22, local only, push queued for owner; Telugu/Hindi desktop and tablet visual parity)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from three hundred and
  sixty-two to six hundred and forty-eight screens, completing
  Telugu/Hindi parity at every width. Every route, state and theme
  combination baselined at Muse 5 desktop width (1280px) and at tablet
  width (768px) in English is now derived again in Telugu and in Hindi
  — seventy-two desktop and seventy-two tablet screens per language,
  two hundred and eighty-six baselines new (the populated desktop
  dashboard in each language already existed and regenerated
  byte-unchanged, as did all three hundred and sixty-two prior
  baselines) — so the three languages cannot drift apart in coverage
  at mobile, tablet or desktop width. The locale derivation is now a
  single rule over every English screen instead of a mobile-only rule
  plus a hand-written desktop dashboard. Each te/hi capture seeds the
  stored interface language as a returning visitor's browser would
  carry it and must prove its localized chrome rendered, the document
  language followed, no horizontal overflow, and (unsigned) the
  registration-closed note in its own language; populated captures
  keep their fixture-text and no-unmocked-API-read proofs, and the
  flagged-off invitations, referrals and recruiter routes baseline
  their honest 403 unavailable cards in te/hi at desktop and tablet
  widths too, never invented data. Compare pass: all six hundred and forty-eight screens, six hundred and twenty-five at zero changed pixels and twenty-three with four to nine antialiasing-noise pixels.
  Exact-head CI and owner acceptance remain open, so 17.19 stays
  partial.
- Screenshot audit (Muse 5/Mobile 1 fidelity): te/hi contact sheets
  for signed-in empty/restricted, populated and public screens in
  both themes at desktop and tablet widths reviewed against the
  selected concepts; Telugu and Hindi glyphs render in native script
  with no tofu, the desktop sidebar and tablet icon rail hold the
  Muse 5 navy surface, dark variants hold, the public header fits at
  tablet width, and no new layout defect was found, so no UI code
  changed in this batch. The same honest limits stay visible in the
  baselines themselves: the four public guide bodies remain English
  below their localized title and summary, with that limit stated on
  the page in te/hi, and sample fixture data (job titles, preparation
  check text) stays English as data, exactly as candidate-entered
  data would.
- Evidence: two hundred and eighty-six new te/hi desktop and tablet
  baselines captured and compared against the local production build
  with mocked session/owner data (public routes and sign-in
  unauthenticated, registration closed in English, Telugu and Hindi
  on every unsigned screen); every capture renders its h1, named
  theme and document language with no page error, no horizontal
  overflow and no unmocked API read on populated screens.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 954 pass / 0 fail,
  web production build, visual compare pass on all six hundred and
  forty-eight screens. Remaining honest gaps: sidebar keeps 12 real
  destinations vs the concept's 7, no location selector is faked,
  sign-in remains unavailable locally, te/hi native-speaker review is
  outstanding. UI is not claimed premium or pixel-faithful; owner
  visual acceptance and exact-head CI wait for the morning push.

## Batch 149 (2026-12-22, local only, push queued for owner; open overlay visual baselines)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from six hundred and
  forty-eight to seven hundred and eight screens. Every prior screen
  was a settled, closed state, so the open overlays — the account
  menu, the notifications panel, the command palette and the mobile
  More sheet, the surfaces where the Muse 5/Mobile 1 shell can clip,
  overflow or lose its theme — had no pixel coverage at any width,
  theme or language. Each overlay is now opened over the populated
  dashboard (the same synthetic, labelled sample owner) by clicking
  its real trigger, in both themes at every width it exists at: the
  More sheet is a Mobile 1 surface and is baselined at 390px only,
  the other three at 390px, 768px and 1280px — twenty English screens,
  derived again in Telugu and Hindi by the same locale rule as every
  other screen, sixty new baselines in all, and all six hundred and
  forty-eight prior baselines byte-unchanged. A capture must prove
  its overlay actually opened in its own language (the account
  menu's private-workspace note and signed-in identity, the empty
  notifications message, the palette combobox, the More sheet's
  expanded state and Help & Support row), stayed inside the viewport
  and caused no horizontal overflow, or it fails instead of
  baselining the closed dashboard under an open name. Compare pass:
  all seven hundred and eight screens, six
  hundred and ninety-three at zero changed pixels and fifteen with
  four to nine antialiasing-noise pixels. Exact-head CI and owner acceptance remain open, so
  17.19 stays partial.
- Screenshot audit (Muse 5/Mobile 1 fidelity): contact sheets for all
  four overlays in both themes and all three languages reviewed
  against the selected concepts; panels hold the navy surface in
  dark theme, Telugu and Hindi glyphs render in native script with
  no tofu, and no panel leaves the viewport. One defect found and
  fixed before locking the baselines in: command-palette rows were
  centred by the global button flex rule despite their left-aligned
  list styling (the same defect class as the Batch 143 lead cards),
  so the palette row now starts at its padding edge; the eighteen
  palette baselines were regenerated after the fix and no prior
  baseline moved, because the palette is closed in every prior
  screen. The notifications panel baselines its honest empty state;
  no reminder is invented.
- Evidence: sixty new open-state baselines captured and compared
  against the local production build with mocked session/owner data;
  every capture renders its h1, named theme and document language
  with no page error, no horizontal overflow and no unmocked API
  read, and registration stays closed on every unsigned screen.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  format:check, localization coverage, unit suite 954 pass / 0 fail,
  web production build, visual compare pass on all seven hundred and
  eight screens. Remaining honest gaps: sidebar keeps 12 real
  destinations vs the concept's 7, no location selector is faked,
  sign-in remains unavailable locally, te/hi native-speaker review is
  outstanding. UI is not claimed premium or pixel-faithful; owner
  visual acceptance and exact-head CI wait for the morning push.

## Batch 150 (2026-12-22, local only, push queued for owner; auth-notice and route-failure visual baselines)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from seven hundred and
  eight to seven hundred and ninety-eight screens. Every prior screen
  was a settled success state, so the screens an owner meets when
  something goes wrong had no pixel coverage at any width, theme or
  language: the expired-session and rate-limited sign-in notices, the
  not-found route, and the workspace-unavailable card on both sides of
  the session boundary (the session read itself failing with a 500,
  retried once as the real session query does). Each state is
  baselined in both themes at Mobile 1 (390px), tablet (768px) and
  Muse 5 desktop (1280px) widths — thirty English screens, derived
  again in Telugu and Hindi by the same locale rule as every other
  screen, ninety new baselines in all, and all seven hundred and eight
  prior baselines byte-unchanged. A capture must prove its own failure
  text rendered in its own language, the document language followed,
  the named theme rendered and no horizontal overflow; the expired and
  rate-limited screens still carry the registration-closed note in
  their own language, and the not-found and workspace-unavailable
  screens, which honestly carry no closed note, must prove they offer
  no sign-up claim instead. Compare pass: all seven hundred and
  ninety-eight screens, six hundred and eighty-one at zero changed
  pixels and one hundred and seventeen with two to eleven
  antialiasing-noise pixels. Exact-head CI and owner acceptance remain
  open, so 17.19 stays partial.
- Screenshot audit defects (Muse 5/Mobile 1 fidelity), all found by
  the new baselines and fixed before locking them in: the
  rate-limited notice was silently dropped in the sign-in-unavailable
  branch (the current registration-closed state) and the expired
  notice sat below the public links there, unlike every other branch
  — both now render in the same position as the other branches; the
  signed-in pending/error shell carried no theme, so a dark-theme
  owner got a white card on the light canvas while the workspace was
  unavailable — it now shares the shell tokens and dark mapping,
  centred like the route-state screens, and its title is the page h1
  (it had no heading at all); the first tablet capture squeezed that
  card into the 76px icon-rail column with its text clipped, which
  the overflow check could not see — the state shell no longer
  inherits the shell layout rules and the capture now refuses a
  squeezed heading; the unsigned workspace-unavailable screen was
  bare text on the canvas and now reads as the same card family as
  sign-in. The thirty-six workspace-unavailable baselines were
  regenerated after those fixes; no prior baseline moved.
- Evidence: ninety new failure-state baselines captured and compared
  against the local production build with mocked session answers
  (registration closed in English, Telugu and Hindi on every unsigned
  screen that carries the note, no sign-up claim on the two that do
  not); mobile, tablet and desktop contact sheets reviewed against
  the selected Muse 5 and Mobile 1 concepts, Telugu and Hindi glyphs
  in native script with no tofu, dark variants holding the navy
  surface.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  localization coverage, traceability, unit suite 954 pass / 0 fail,
  web production build, visual compare pass on all seven hundred and
  ninety-eight screens. Format check fails only on the file-audit
  manifest, a pre-existing break at the previous head that the
  manifest refresh in part 2 of this batch repairs. Remaining honest
  gaps: sidebar keeps 12 real destinations vs the concept's 7, no
  location selector is faked, sign-in remains unavailable locally,
  te/hi native-speaker review is outstanding. UI is not claimed
  premium or pixel-faithful; owner visual acceptance and exact-head
  CI wait for the morning push.

## Batch 151 (2026-12-22, local only, push queued for owner; modal dialog visual baselines)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from seven hundred and
  ninety-eight to eight hundred and thirty-four screens. The open
  overlays of Batch 149 are non-modal panels, so the two surfaces that
  actually block the workspace — the legal-acceptance dialog an owner
  must answer before anything else works, and the interview drawer
  over an application detail — had no pixel coverage at any width,
  theme or language. Each modal is reached the real way: the legal
  dialog by a session whose legal versions moved on (acceptance
  required, checkbox unticked, accept disabled, nothing accepted by
  the capture), the drawer by deep-linking the interviewing sample
  lead and clicking its real trigger (empty interview rounds, history,
  status proposals, duplicate check and custom stages answered empty,
  so the drawer baselines its honest empty organizer, never invented
  rounds). Both themes at Mobile 1 (390px), tablet (768px) and Muse 5
  desktop (1280px) widths — twelve English screens, derived again in
  Telugu and Hindi by the same locale rule as every other screen,
  thirty-six new baselines in all, and all seven hundred and
  ninety-eight prior baselines byte-unchanged. A capture must prove
  its dialog opened in its own language, is modal, stayed inside the
  viewport and caused no horizontal overflow or unmocked API read;
  the legal capture also proves the checkbox starts unticked with
  accept disabled, and the drawer capture proves focus moved to its
  localized close button. Compare pass: all eight hundred and thirty-four screens, seven
  hundred and seventeen at zero changed pixels and one hundred and
  seventeen with one to eleven antialiasing-noise pixels. Exact-head CI and owner
  acceptance remain open, so 17.19 stays partial.
- Screenshot audit defect (Muse 5/Mobile 1 fidelity), found by the new
  baselines and fixed before locking them in: the legal consent
  checkbox inherited the global text-field geometry (full width,
  44px tall, padded) and rendered as a roughly 48px box beside its
  label — it now keeps the same 18px box as every other checkbox row.
  The legal baselines were regenerated after the fix; no prior
  baseline moved. Mobile, tablet and desktop contact sheets in both
  themes and all three languages were reviewed against the selected
  Muse 5 and Mobile 1 concepts: the legal panel holds the navy
  surface in dark theme, the drawer is a right drawer on desktop and
  tablet and a bottom sheet on Mobile 1, and Telugu and Hindi glyphs
  render in native script with no tofu.
- Evidence: thirty-six new modal baselines captured and compared
  against the local production build with mocked session/owner data
  (registration closed, legal acceptance required but not accepted,
  interview organizer honestly empty); every capture renders its h1,
  named theme and document language with no page error, no horizontal
  overflow and no unmocked API read.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  localization coverage, traceability, unit suite pass / 0 fail,
  web production build, visual compare pass on all eight hundred and
  thirty-four screens. Remaining honest gaps: sidebar keeps 12
  real destinations vs the concept's 7, no location selector is
  faked, sign-in remains unavailable locally, te/hi native-speaker
  review is outstanding. UI is not claimed premium or
  pixel-faithful; owner visual acceptance and exact-head CI wait for
  the morning push.

## Batch 152 (2026-12-22, local only, push queued for owner; loading skeleton and 320px narrow visual baselines)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- Core checklist (17.19): visual baselines grow from eight hundred and
  thirty-four to nine hundred and twelve screens. Every prior screen
  was a settled state at 390px or wider, so the two loading skeletons
  an owner meets on every slow navigation — the public route loader
  and the in-shell workspace skeleton inside the Muse 5/Mobile 1
  shell — had no pixel coverage at any width, theme or language, and
  no settled screen was baselined at the 320px narrow width where the
  bottom navigation, hero and lead cards are most likely to clip.
  Each skeleton is reached the real way: the capture settles on its
  start screen, then holds the target route's script chunk while
  clicking its real navigation link, so the framework's own loading
  boundary renders exactly as it does on a slow connection. Both
  skeletons are baselined in both themes at 320px, Mobile 1 (390px),
  tablet (768px) and Muse 5 desktop (1280px) widths, and the core
  settled screens (sign-in and the populated dashboard, saved,
  applications and jobs routes, both themes) are derived from their
  Mobile 1 entries at 320x700 — twenty-six English screens, derived
  again in Telugu and Hindi by the same locale rule as every other
  screen, seventy-eight new baselines in all, and all eight hundred
  and thirty-four prior baselines byte-unchanged. A skeleton capture
  must prove its bars and localized loading text rendered in its
  named theme, stayed inside the viewport and caused no horizontal
  overflow or unmocked API read; the public loader's start screen
  carries the registration-closed note and the loader offers no
  sign-up claim. A narrow capture must also prove every bottom-tab
  label fits its column. Local compare pass: all seventy-eight new
  screens, seventy-four at zero changed pixels and four with nine
  antialiasing-noise pixels, plus spot-checked prior Mobile 1 screens
  at zero changed pixels (the bottom-tab fix is scoped to 360px and
  below, so no prior baseline can move); the full nine hundred and
  twelve screen compare runs in exact-head CI. Owner acceptance
  remains open, so 17.19 stays partial.
- Screenshot audit defect (Muse 5/Mobile 1 fidelity), found by the new
  narrow baselines and fixed before locking them in: at 320px the
  bottom tab bar's six equal columns are about 48px each, narrower
  than the Dashboard and Applications labels, so both clipped (the
  page-overflow check cannot see a label clipped inside its own
  column). The narrow regime now tightens the bar, gives the longest
  labels wider columns than the shortest, and the capture refuses a
  clipped tab label; 390px Mobile 1 rendering is unchanged and no
  prior baseline moved. Narrow, mobile, tablet and desktop contact
  sheets in both themes and all three languages were reviewed
  against the selected Muse 5 and Mobile 1 concepts: the skeleton
  card holds the navy surface in dark theme, Telugu and Hindi glyphs
  render in native script with no tofu, and no card or label leaves
  the viewport.
- Evidence: seventy-eight new baselines captured and compared
  against the local production build with mocked session/owner data
  (registration closed, skeletons held open by delaying the target
  route's script chunk during a real navigation, never a faked
  loading screen); every capture renders its named theme and
  document language with no page error, no horizontal overflow and
  no unmocked API read.
- Local gates: typecheck clean (160 test files), lint 0 errors,
  localization coverage, traceability, unit suite pass / 0 fail,
  web production build, visual compare pass on all seventy-eight new
  screens (full compare in exact-head CI). Remaining honest gaps: sidebar keeps 12 real
  destinations vs the concept's 7, no location selector is faked,
  sign-in remains unavailable locally, te/hi native-speaker review
  is outstanding. UI is not claimed premium or pixel-faithful; owner
  visual acceptance and exact-head CI wait for the morning push.

## Batch 153 (2026-12-22; binary assets as base64 twins, runtime public assets)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1 (5.06 Workday, de-scoped). No promotion is claimed.
Registration stays closed, no auto-apply, photos stay owner-only.

- The three binary files that blocked text-only snapshot pushes now
  travel as tracked base64 twins like every visual baseline: the
  dashboard hero photograph (`hero-mountains.jpg.b64`, decoded and
  digest-verified by `apps/web/scripts/decode-brand-assets.mjs`
  before dev, production and preview builds; the decoded JPEG is
  gitignored) and the sign-in desktop/mobile baseline PNGs (their
  existing `.png.b64` twins are canonical; the visual suite already
  decodes the twin when the PNG is absent). The tracked binary
  copies are removed; no pixel or byte changes.
- Screenshot/runtime defect fixed: the production runtime image
  copied `.next` but not `apps/web/public`, so brand logos and the
  hero photograph would 404 in the deployed container. The runtime
  stage now copies the public directory.
- Evidence: hero JPEG deleted locally, regenerated by the build
  wrapper byte-identical (SHA-256
  `b9b9d8bffa38e23e2765c4614cf9a4a1ff19bb95b09d53b5473d2a8499aff15f`),
  served 200 with identical bytes from the production build;
  sign-in desktop and mobile visual compares pass at zero changed
  pixels with the PNGs absent (twin-decoded baselines); file-audit
  complete-coverage and roadmap traceability checks pass.
- Remaining honest gaps unchanged: owner visual acceptance of the
  Muse 5/Mobile 1 UI and te/hi native-speaker review are
  outstanding; UI is not claimed premium or pixel-faithful.

## Batch 154 (2026-12-22; exact-head CI dependency fix)

Verified unchanged **167/328 (50.9%)**; partial 148, gated 12,
not-started 1. No promotion is claimed; owner visual acceptance
remains the recorded limit for 17.19. Registration stays closed.

- Exact-head CI on the Batch 136–153 snapshot head failed only the
  production dependency audit: parse5 7.3.0 (through cheerio) carries
  a high-severity denial-of-service advisory fixed in 8.1.1, and
  cheerio 1.2.0 still declares parse5 ^7.3.0. Root overrides now pin
  parse5 ^8.1.1 with its matching parser-stream and tree-adapter
  majors; the dependency-remediation guard rejects parse5 below
  8.1.1 in the lockfile. Provider HTML, HTML-equivalence and
  career-markup suites pass on the fixed chain (64 tests).

## Batch 155 (2026-12-22; browser-suite failure annotations)

Verified unchanged **167/328 (50.9%)**; no promotion claimed.
Registration stays closed.

- Exact-head CI quality gates pass on the Batch 154 head; the
  services job still fails the browser step (`npm run test:ui`)
  within about seventy seconds, before the visual compare can run.
  Job logs are not readable through the available connector, so the
  browser and visual suites now emit their first failure as a CI
  `::error::` annotation (rethrown unchanged, no gate weakened) to
  identify the failing assertion from the run summary.
- Batch 155 follow-up: workflow commands are only processed from
  stdout, so the annotation emission moves from stderr to stdout.

## Batch 157 (2026-12-22; OTP journey dashboard mocks)

Verified unchanged **167/328 (50.9%)**; no promotion claimed.
Registration stays closed.

- Reproduced the exact-head CI browser failure locally with isolated
  PostgreSQL/Redis: the OTP journey's generic 404 mock makes every
  authenticated-shell and dashboard query retry with backoff, and
  the staggered retry storm keeps requests in flight past the
  settle deadline (`account security route after sign-in left
requests in flight`, listing the dashboard reads). The journey now
  answers those reads with valid empty payloads, the same shapes
  the visual suite mocks, so they succeed once and settle. No
  assertion or gate is weakened.

## Batch 158 (2026-12-22; dashboard activity retry scoping)

Verified unchanged **167/328 (50.9%)**; no promotion claimed.
Registration stays closed.

- Next exact-head CI browser failure reproduced locally: the
  signed-in error journey clicked the first `Retry` button in DOM
  order, which now belongs to an earlier dashboard panel (pipeline
  and offers reads were also unmocked, so their error panels render
  first), leaving the activity panel in its error state. The
  journey now mocks pipeline/offers empty reads and scopes the
  activity Retry to the activity panel. No assertion is weakened;
  recovery into the honest empty state is still required for the
  failure, rate-limited and offline modes.

## Batch 159 (2026-12-22; topbar avatar count, annotation redaction)

Verified unchanged **167/328 (50.9%)**; no promotion claimed.
Registration stays closed.

- The browser suite was reproduced end to end on an isolated
  debug stack: it now passes the dashboard recovery journey and
  fails later, where the profile-photo journey still expected two
  avatar images (sidebar footer plus topbar). The selected design
  keeps the signed-in identity in the topbar account control only,
  with Help & Support ending the sidebar, so exactly one avatar
  image and one shared photo refresh request are now asserted.
- Failure annotations from both browser suites are truncated and
  cookie material is redacted before anything reaches CI logs.

## Batch 160 (2026-12-22; remaining avatar counts, pipeline label)

Verified unchanged **167/328 (50.9%)**; no promotion claimed.
Registration stays closed.

- The isolated debug stack then passed the full browser suite in
  Chromium, Firefox and WebKit. Remaining stale expectations from
  the two-avatar shell (focused profile-photo scenario and the
  post-reload check) now assert the single topbar avatar, and the
  dashboard label check counts `Applied` twice: the stat card and
  the Application Pipeline stage of the same name.

## Batch 161 (2026-12-22; Noto fonts for visual baselines in CI)

Verified unchanged **167/328 (50.9%)**; no promotion claimed.
Registration stays closed.

- Exact-head CI then passed the full browser suite and reached
  visual comparison, where `sign-in-te-mobile` diffed 4.191%: the
  runner image has no Telugu font, so Chromium rendered a fallback
  face unlike the Noto Sans Telugu the baselines were generated
  with. Reproduced identically on an isolated container, where the
  system Noto families match at 0 changed pixels. The visual
  suite now provisions those families itself on GitHub Actions
  (`scripts/ci/ensure-visual-fonts.mjs`, a local no-op), because
  the snapshot-push integration has no workflows permission to
  edit the workflow file. No baseline, threshold or assertion
  changes. The full 912-screen visual compare also passes
  locally.

## Batch 162 (2026-12-22; named symbol fallback for command sign)

Verified unchanged **167/328 (50.9%)**; no promotion claimed.
Registration stays closed.

- With Noto provisioned, exact-head CI visual comparison passed
  906 of 912 screens; the six Telugu command-palette screens
  diffed about 0.3-0.5% because the shortcut line's command sign
  fell back to a different glyph on the runner and reflowed the
  line. Reproduced exactly on the isolated container. The font
  stack now names DejaVu Sans as the symbol fallback and CI
  provisioning installs it; the container then matches the local
  palette captures pixel for pixel. No baseline, threshold or
  assertion changes.

## Batch 163 (2026-12-22; honest promotions on CI #1383)

Verified **167/328 (50.9%) → 174/328 (53.0%)**; partial 148 → 141,
gated 12, not-started 1. Registration stays closed.

- Exact-head CI #1383 is green on ce37da2 (Batch 162 tree; Quality
  gates and Services/integration/browser/axe/visual suites pass,
  including the 912-screen visual compare). Audited every partial
  item whose gap cited local-only evidence, pending exact-head CI or
  pending owner acceptance, and promoted only the seven whose
  remaining gap is truly closed by that CI run plus Varun's delegated
  acceptance decision: **7.01** deterministic scoring (fixed inputs
  and fixed clock; relevance/fairness stays item 7.16), **9.01**
  saved jobs, **9.04** candidate-confirmed applications (no
  auto-apply), **9.06** evidence/history (notes content not copied
  into history), **17.03** premium light/dark mode (older screens
  still rely on token remapping), **17.19** visual screenshot parity
  (912 committed baselines; not native AT or real-device acceptance)
  and **19.20** test environment isolation/cleanup (static detector
  only, not a full runtime isolation proof). Each promoted item
  records the CI run, the delegated acceptance and its honest limit
  in the traceability inventory; `npm run traceability:check` passes.
- Not promoted, with the gate that remains: legal B-03 (2.06, 2.10,
  2.12, 4.11, 18.01, 18.14), provider B-06/live data (5.01–5.14,
  6.01–6.13, 8.01, 8.10, 15.01, 15.03–15.05), native te/hi or native
  AT/screen-reader (4.06, 9.05, 16.11, 17.02, 17.14, 17.15, 17.17,
  17.18, 19.09), real device (8.11, 9.14, 19.10, 20.11), Gmail CASA
  (12.12, 12.13), paid AI (10.07, 10.14, 10.15, 11.10, 11.11,
  16.17), recruiter/referral launch (12.06, 13.01–13.16,
  14.01–14.10, 16.05, 16.06), RC/tag/final-release (20.09, 20.13,
  20.14, 21.01, 21.03–21.07, 21.10, 22.01–22.15), unmeasured
  quality/market/learning content (7.02–7.07, 7.13–7.16, 12.14,
  12.15, 15.09, 15.11), and substantive gaps CI cannot close: 4.02
  deploy-time backfill + host-volume encryption proof, 16.10
  backup/third-party deletion execution, 19.07/20.10 penetration
  test, 19.12/19.15 manual-dispatch failure-injection and load runs,
  19.18 hosted scheduled-run execution (run #1252 failed), 20.12
  complete error-journey set on an exact candidate, 21.14 live
  rollback never exercised.

## Batch 164 (2026-12-22; five-agent UI/core/SEO pass, local)

Verified unchanged **174/328 (53.0%)** pending exact-head CI on this
tree; no new promotion claimed. Registration stays closed, no
auto-apply, photos owner-only.

- UI fidelity to selected Clean Light Navy + Mobile 1: applications
  H1-first order, analytics/email/saved-search/matching cards at the
  20px token radius, centred dashed empty states with icon tiles,
  duplicate canvas/shadow tokens consolidated, 44px touch targets,
  dark focus-ring token and legacy-surface fallbacks, public pages
  with one registration-closed note, current-nav state and icon
  tiles, localized route loaders. Visual baselines for the touched
  public/applications/saved/insights screens shift deliberately and
  must be recaptured on the CI image before fidelity is claimed.
- SEO: robots now allows favicon and brand/OG assets while the
  workspace stays disallowed; sitemap priorities by page role;
  Twitter card matches the square brand asset; public descriptions
  state registration is not open. No ranking claimed.
- Core flow: deterministic application follow-up queue
  (`planApplicationFollowUps`) in pipeline analytics — dated,
  prioritised next actions from the candidate's own recorded state
  only (saved/applied/interviewing/offer thresholds reuse reminder
  values; terminal and undated leads never guessed; cap disclosed).
  Advances 9.10/9.13; web rendering of `followUps` is the next slice.

## Batch 165 (2026-12-22; follow-up queue web UI, local)

Verified unchanged **174/328 (53.0%)** pending exact-head CI on this
tree; no new promotion claimed. Registration stays closed, no
auto-apply, photos owner-only.

- Web rendering of `followUps` (the Batch 164 next slice) shipped on
  /applications inside the analytics panel: dated, prioritised next
  actions with priority filter chips and counts, action/status/due/
  overdue/days-in-status per item, deep link to the job (saved →
  /saved, applied/interviewing/offer → /applications), truncated and
  undated disclosures, and centred empty/filtered-empty states, in
  English/Telugu/Hindi on the Clean Light Navy + Mobile 1 tokens.
  The redundant client-side stalled derivation is removed; the queue
  is the single source. The API supports list only — there is no
  create/edit/complete/delete for queue items; acting on one means
  opening the job and updating its recorded status. Advances
  9.10/9.13; 9.10 stays partial (live reminder delivery unproven,
  exact-head CI/browser evidence and native review open). Visual
  baselines for /applications shift deliberately and must be
  recaptured on the CI image before fidelity is claimed.

## Batch 165 (2026-12-22; core-flow silent failures, local)

Verified unchanged **174/328 (53.0%)** pending exact-head CI on this
tree; no new promotion claimed. Registration stays closed, no
auto-apply, photos owner-only. The `followUps` web rendering slice
and visual baselines were not touched.

- Core-flow audit (profile → resume → match → applications → prep →
  insights): no dead `#` links and no handler-less buttons; profile,
  resume, job search/matching, skills and insights already surface
  their load and mutation errors. Preparation was the outlier: the
  saved-jobs picker, the technical/behavioral/system-design
  catalogues and every review/draft submission failed silently
  (blank pickers that read as "nothing saved", clicks with no visible
  result, including on the API's 30/minute preparation rate limit).
  Each now shows a localized error with retry where a reload can
  repair it, and the job-questions/mock-session errors gained the
  same retry.
- A practice review or answer draft now renders only while the
  current input still matches the exact submitted input
  (`practiceInputKey`/`submittedResultIsCurrent`, the resume
  builder's variant rule): changing the exercise, saved job, answer
  or draft details no longer leaves the previous result on screen
  as if it belonged to the new input. The failure notice stays
  visible so the same input can be retried.
- Same defect class in applications/insights: custom-stage list,
  status-proposal list, possible-duplicate check, saved-state check
  on the job card and offer negotiation guidance now show a
  localized error with retry instead of silently reading as empty
  or absent. Saving a job remains idempotent server-side, so the
  saved-state copy says saving again creates no duplicate.
- New copy in English, Telugu and Hindi (native review still
  gated); unit tests cover the stale-result decision. Remaining
  known gaps from the audit: the insights empty state has no
  next-step action, the application-analytics stalled/follow-up
  read fails silently (followUps slice), the resume builder's
  saved-versions/profile-prefill loads stay silent, and the
  icon-only save button cannot show the saved-state error.

## Batch 165 (2026-12-22; competitor/SEO + checklist promotions audit, local)

Verified unchanged **174/328 (53.0%)**; partial 141, gated 12,
not-started 1. No promotion claimed. Registration stays closed, no
auto-apply, photos owner-only.

- SEO technical completeness (18.10/18.11 already verified, evidence
  strengthened): a real 1200x630 OG card asset
  (`apps/web/public/brand/og-image.png`, composed from the existing
  transparent brand logo on the light surface) replaces the square
  480px logo on every public page and the root layout, and the
  Twitter card becomes `summary_large_image` to match; robots now
  explicitly allows `/sitemap.xml` and `/robots.txt` beside the ten
  public routes, brand assets and favicon while the workspace stays
  disallowed; guide Articles gain `image`, `mainEntityOfPage`,
  `isPartOf` and a truthful `BreadcrumbList` (Resources > guide, no
  author/date/rating claimed); brand assets get a one-day
  `Cache-Control` (stale-while-revalidate a week) instead of the
  blanket `no-store`, so crawlers and browsers stop re-downloading
  the logo/OG card on every public page. Canonical, sitemap,
  metadata and OG/Twitter sync were already complete and are pinned
  by the extended public-routes tests (asset dimensions read from
  the PNG header). Honest limits: root `/` stays the private
  sign-in (18.01 landing partial until legal launch), role keyword
  pages (resume/interview/jobs/skills by role) and Search Console
  verification/indexing still need owner access and legal launch,
  and no ranking is claimed or guaranteed.
- Competitor gap check (Teal/Huntr/Jobscan/LinkedIn/Naukri/Indeed/
  Wellfound, from the Batch 124 record): the queued gaps are all
  closed — stage email templates (124), manual clipper (128),
  contacts tracker, LinkedIn checklist, portfolio export, career
  map, ATS depth and templates (129-132), salary/equity
  transparency (133-134). Remaining competitor strengths are
  deliberately not copied or externally gated: Huntr autofill and
  Jobscan auto-apply (rejected: candidate submits themselves),
  Naukri/Indeed/LinkedIn job volume and recruiter reach (B-06
  provider permitted use), Wellfound-style upfront salary/equity
  (shown only where a source discloses it). No new feature added;
  the next core slice remains rendering the Batch 164 follow-up
  queue in the web UI.
- Checklist promotions audit: every partial item was re-checked
  against its recorded gap. None can honestly move: the remaining
  gaps cite legal B-03, provider B-06/live data, native te/hi or
  AT/screen-reader sign-off, real-device checks, paid AI,
  recruiter/referral launch, release-candidate/tag evidence, or
  substantive work CI cannot close (see the Batch 163 gate list,
  still accurate). Counts stay 174 verified / 141 partial /
  12 gated / 1 not-started until exact-head CI and the external
  gates move.

## Batch 166 (2026-12-22; checklist prep, local, no promotion)

Verified unchanged **174/328 (53.0%)**; partial 141, gated 12,
not-started 1. Stages 1–4 unchanged 50/57, external gates only. No
promotion claimed; registration stays closed.

- Promotion evidence pack added
  ([PROMOTION-EVIDENCE-PACK](readiness/PROMOTION-EVIDENCE-PACK.md)):
  every partial item re-audited against its recorded gap. Only 18.01
  (landing page) can promote on the next exact-head CI plus owner
  acceptance, and only if the owner records the legal-launch condition
  as satisfied for a landing with registration closed; otherwise it
  stays partial. 20.12 and 20.05 need named internal work first
  (two unbaselined failure surfaces; exact-candidate browser journey),
  19.18 needs an observed green hosted scheduled run, 9.10 still needs
  live email delivery proof and native review, and 17.19 needs only an
  evidence refresh at 930 screens. All other partial items keep their
  Batch 163 external/substantive gates.
- Stale statements corrected without promoting anything: current-status
  headers in this file and [FINAL-AUDIT](FINAL-AUDIT.md) (the old
  44/85 checkpoint and Batch 8 counts are now labelled historical);
  B-05 in [BLOCKERS](BLOCKERS.md) now records the isolated VM deployment
  live-verified 2026-12-22 and the remaining live proofs instead of
  "no server is running / domain does not resolve";
  [RELEASE](operations/RELEASE.md) no longer claims CI misses `develop`
  (the workflow triggers on `main`, `dev` and `develop`) and the
  release-report generators no longer emit the stale Batch 90 / CI #1232
  or "no server" manual-gap lines; inventory gap corrections appended
  for 18.01, 9.10, 17.05, 21.14, 22.10, 22.14 and 22.15. Superseded
  Batch 165 statements: root `/` is now the public landing with sign-in
  at `/sign-in`, and the follow-up queue web UI has shipped.
- Cross-project checks: canonical URLs, sitemap, robots, Open
  Graph/Twitter and JSON-LD all use only `careerscope.tech` (pinned by
  `apps/web/src/lib/public-routes.test.ts`); brand image filenames are
  descriptive (`logo-full.png`, `logo-icon-transparent.png`,
  `og-image.png`, `hero-mountains.jpg`); no demo/AI-generated wording in
  user-visible UI copy; README status points at the checklist and states
  registration stays disabled. No ranking is claimed.

## Batch 166 (2026-12-22; core-flow remaining silent failures, local)

Verified unchanged **174/328 (53.0%)** pending exact-head CI on this
tree; no new promotion claimed. Registration stays closed, no
auto-apply, photos owner-only. This closes the four remaining known
gaps recorded at the end of the Batch 165 core-flow entry.

- Insights empty state now offers the next step (Find jobs → /jobs)
  instead of a dead-end card; the same next-step action was added to
  the skills empty state and the application-analytics empty state,
  which had the identical dead end.
- Application analytics: the stalled/follow-up read already surfaced
  a localized error with retry after the follow-up queue slice (the
  queue arrives with the analytics payload). The leftover unused
  `/pipeline` query in that panel is removed, so its failure can no
  longer show an analytics error over a panel that loaded fine.
- Resume builder: saved-versions and profile-prefill loads now show
  a localized error with retry instead of silently reading as "no
  saved versions" / an empty profile, and the misleading empty copy
  is suppressed while the load error stands. The debounced preview
  render also reports failure with retry instead of leaving the
  previous document's preview on screen as if current, and the
  LinkedIn checklist is keyed to the exact document it checked (the
  analysis/variant/letter rule), so editing no longer leaves stale
  done/todo verdicts.
- Icon-only save button (dashboard cards) now shows the saved-state,
  save and undo errors with a retry under the button, matching the
  labelled variant; the decision is the pure `saveJobIconError`
  helper with unit tests.
- Same-class audit of the core flow (profile, resume, job search,
  saved/applications, preparation, skills, insights, offers,
  dashboard): every other query/mutation already surfaces its error
  (directly, via `panelState`/`statDisplay`, or via `onError`), and
  the remaining empty states sit beside their action. New copy in
  English, Telugu and Hindi (native review still gated). Visual
  baselines for dashboard/insights/skills/applications/resume may
  shift where the new error/empty actions render and must be
  recaptured on the CI image before fidelity is claimed.

## Batch 167 (2026-12-22; checklist audit, local, no promotion)

Verified unchanged **174/328 (53.0%)**; partial 141, gated 12,
not-started 1 (5.06 Workday, de-scoped). Stages 1–4 unchanged 50/57,
external gates only. No item promoted: exact-head CI on the current
head does not exist yet, so no status changed. Registration stays
closed, no provider is activated, recruiter/referral surfaces stay
flagged off, no release candidate has been cut.

- Inventory re-audited programmatically: counts recomputed from
  [OWNER-ROADMAP-TRACEABILITY.json](requirements/OWNER-ROADMAP-TRACEABILITY.json)
  agree with every current-status header (174/141/12/1); no verified
  item carries a gap, no partial item lacks a gap or evidence, and
  every evidence/test path exists. Gated items are 2.05, 18.07, 18.08,
  18.09, 18.12, 19.14, 20.01, 20.07, 20.08, 21.11, 21.12, 22.05 —
  legal, rights, paid-AI evaluation, recruiter launch and release
  authorization gates, none closable by CI alone.
- Next promotable, in order: 18.01 and 20.12 on exact-head CI plus
  owner acceptance (18.01 also needs the recorded legal-launch
  condition; both together would give 176/328, 53.7%); then 20.05
  after its exact-candidate browser journey, and 19.18 after an
  observed green hosted scheduled run. 17.19 needs only an evidence
  refresh at 1,020 screens. 9.10 still needs live email delivery
  proof and native review. Full evidence list:
  [PROMOTION-EVIDENCE-PACK](readiness/PROMOTION-EVIDENCE-PACK.md).
- Stale records corrected: [PRODUCTION-CHECKLIST](PRODUCTION-CHECKLIST.md)
  now opens with the current 174/328 header and recomputed per-stage
  table (its top entries and stage table were Batch 152 / 167-era);
  the promotion pack no longer cites 930 screens or lists 20.12 as
  needing baseline work — the published-guide and route-error
  baselines landed locally, giving 1,020 screens, 26/26 route
  patterns, 0 recorded gaps, still not CI-proven;
  [TRACEABILITY](TRACEABILITY.md) now states the pinned
  `scopeExclusions` are the original v12 decision while deployment of
  the exact candidate is blocker B-05; [BLOCKERS](BLOCKERS.md) B-07
  now records that production env values live only on the host.
- Cross-project checks: canonical/sitemap/robots/Open Graph/JSON-LD
  use only `careerscope.tech`, no other project domain; README
  hard-codes no counts and states registration stays disabled; no
  demo/AI-generated wording or owner name in user-visible copy;
  descriptive brand image filenames. Search Console verification
  still needs owner access; no ranking is claimed.

## Batch 169 (2026-12-22; logo/landing/OG tests and docs audit, local, no promotion)

Verified unchanged **174/328 (53.0%)**; no item promoted and none claimed.
Registration stays closed. This entry covers only the test and documentation
side of the Landing 1 / brand-asset work landing in the same tree; the
component, asset and metadata changes themselves are recorded by their own
slices, and exact-head CI on the combined tree does not exist yet.

- Test pins audited for logo, landing, Open Graph and baselines. Already
  pinned before this batch: the OG/Twitter sync, 1200×630 `og-image.png` on
  disk, robots `/brand/` allowance and landing sitemap image
  (`apps/web/src/lib/public-routes.test.ts`); the landing's
  registration-closed note, secondary sign-in link and absence of any
  sign-up claim (`apps/api/src/registration-disabled.test.ts`, still true of
  the new landing footer/header); the email logo as the only remote image
  (`packages/core/src/email-otp-delivery.test.ts`); and the 1,020 visual
  baselines with `.b64` twins, guarded by
  `scripts/tests/visual-coverage.test.ts`.
- Gaps closed in test files only: `public-routes.test.ts` now pins the
  `publicLogoImage` export (URL and 480×480) against `logo-full.png` on
  disk, requires every structured-data publisher (public shell, landing,
  resource guides) to read `publicLogoImage.url` instead of a hand-copied
  filename, pins the header mark (`logo-icon-transparent.png`, 240×202,
  decorative empty alt beside the text wordmark), and requires the root
  layout metadata to reuse `publicOgImage` rather than a second copy of the
  OG filename. The `public-home` visual capture proof now expects the
  Landing 1 headline ("Your career, clearly in focus") instead of the
  retired hero line; the Telugu/Hindi captures still prove the localized
  registration-closed note in the footer.
- [DESIGN-SYSTEM](architecture/DESIGN-SYSTEM.md) gained a "Logo, landing
  and social image" section: the brand asset table with sizes and uses, the
  single-source export rule, the Landing 1 structure and its
  registration-closed contract, the honest gap that hero/card copy has no
  catalogue keys yet and renders in English in every interface language,
  and the baseline recapture commands. The landing is 18 `public-home`
  baselines (mobile/tablet/desktop × light/dark × en/te/hi); a logo change
  moves nearly all 1,020 because the mark sits in the public header/footer,
  sign-in and the signed-in shell.
- Baselines have **not** been recaptured in this batch: the new landing and
  OG image will move the `public-home` pixels, and fidelity is not claimed
  until recapture plus a clean compare run on the CI Linux image
  (`VISUAL_UPDATE=1 VISUAL_FILTER=public-home` against the production web
  server on port 5280; full command in the design-system section). The
  design-system guard also currently fails on the new landing stylesheet
  animating opacity in a keyframe (rule 6, transform-only entrance motion);
  that fix belongs to the landing slice, not this audit.
- Cross-project checks: canonical, sitemap, robots, Open Graph/Twitter,
  JSON-LD logo and email logo all use only `careerscope.tech`; brand image
  filenames stay descriptive (`logo-full.png`, `logo-icon-transparent.png`,
  `og-image.png`, `landing-team.jpg`); no demo/AI-generated wording or owner
  name in the new copy. Search Console verification still needs owner
  access; no ranking is claimed.

## Batch 170 (2026-12-23; checklist/CI honesty audit, local, no promotion)

Verified unchanged **174/328 (53.0%)**; partial 141, gated 12,
not-started 1, recomputed from the inventory (Stages 1–4 50/57). No item
promoted: the latest recorded exact-head green CI (#1383 on `ce37da2`)
predates the landing tree, the 20.05 exact-candidate journey and the
20.12 failure-surface baselines, and owner acceptance plus the 18.01
legal-launch record and a green hosted scheduled run for 19.18 remain
open (see PROMOTION-EVIDENCE-PACK). Stale present-tense wording fixed
without status changes: DEPLOY-RUNBOOK and DEPLOYMENT no longer claim no
server/hosting-spend gate (isolated VM live-verified 2026-12-22 on an
earlier revision; B-05 gates the exact candidate), and inventory gap
corrections appended for 4.02, 12.12, 18.01, 19.15, 20.06 and 20.13
(including the false "CI does not trigger on develop" and "counsel legal
URLs" claims). CI config: the Pages workflow now scopes `pages:write` /
`id-token:write` to the deploy job only and SHA-pins checkout/setup-node
with `persist-credentials: false`, matching the deploy-gate test that was
failing on the previous workflow; configure/upload/deploy Pages actions
still use version tags. Historical batch entries keep their checkpoint
wording.

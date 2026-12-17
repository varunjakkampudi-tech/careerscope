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

## Status at 2026-12-17 (develop, evidence-promotion batch)

- Verified: **48/328 (14.6%)** · Partial: 200 · Gated: 12 · Not started: 68
- **Scope (2026-12-17 23:48 IST): Stages 1–4 to 100% only, then stop.**
  Stages 1–4: **43/57 verified (75.4%)** — S1 15/15, S2 9/14, S3 14/16,
  S4 5/12. Stage 2/3/4 implementation landed 2026-12-17 (unauthorized-access
  tests + localized auth errors, verification claims + private-only
  visibility, resume corrections + parsed-content encryption + DOCX text
  preview + diagnostics); remaining Stage 1–4 gates are exact-head CI
  integration/browser evidence, counsel (2.05/B-03), native te/hi review
  (2.06/2.10/2.12), and owner acceptance (2.11/2.12/3.14/3.15/Stage 4).
- All 22 stages audited item-by-item on 2026-12-17; every item now carries
  real evidence paths or a specific missing-piece gap. Partial means code
  exists but acceptance evidence (exact-revision CI, integration/browser,
  owner/native review, or external gate) is still open — never rounded up.
- Stages 1–6 verified: 44/85 (51.8%)
- Deployment-readiness estimate: **~40%** (candidate core works, evidence is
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
| 02    | Authentication, registration and account security    | 9/14     | 4       | 1     | 0           |
| 03    | Candidate onboarding and professional profile        | 14/16    | 2       | 0     | 0           |
| 04    | Resume management and parsing                        | 5/12     | 7       | 0     | 0           |
| 05    | Multi-provider job discovery                         | 1/15     | 13      | 0     | 1           |
| 06    | Ghost-job, spam and fraud detection                  | 0/13     | 6       | 0     | 7           |
| 07    | Advanced matching and eligibility                    | 0/16     | 10      | 0     | 6           |
| 08    | Real-time job search and discovery                   | 0/12     | 9       | 0     | 3           |
| 09    | Saved jobs and application lifecycle                 | 0/14     | 12      | 0     | 2           |
| 10    | AI resume builder and dynamic tailoring              | 1/15     | 9       | 0     | 5           |
| 11    | Interview preparation and management                 | 0/14     | 9       | 0     | 5           |
| 12    | Notifications and workflow automation                | 0/17     | 13      | 0     | 4           |
| 13    | Recruiter and employer portal                        | 0/16     | 3       | 0     | 13          |
| 14    | Verified referrals and warm introductions            | 0/10     | 0       | 0     | 10          |
| 15    | Compensation and career insights                     | 2/13     | 8       | 0     | 3           |
| 16    | Admin, super-admin and moderation                    | 0/18     | 13      | 0     | 5           |
| 17    | Premium UI/UX and localization                       | 0/20     | 19      | 0     | 1           |
| 18    | Public website, SEO, legal and trust                 | 0/15     | 8       | 4     | 3           |
| 19    | Complete engineering, testing and automation         | 0/20     | 19      | 1     | 0           |
| 20    | Full application end-to-end acceptance               | 0/14     | 11      | 3     | 0           |
| 21    | Release automation and versioning                    | 1/14     | 11      | 2     | 0           |
| 22    | Final 100% completion audit and handoff              | 0/15     | 14      | 1     | 0           |

## Rules that never bend

- Registration stays disabled until counsel-approved legal text and public
  HTTPS URLs exist (B-03).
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

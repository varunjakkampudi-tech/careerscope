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

## Status at 2026-12-17 (develop, from dev bc70307)

- Verified: **44/328 (13.4%)** · Partial: 26 · Gated: 1 · Not started: 257
- Stages 1–6 verified: 44/85 (51.8%)
- Deployment-readiness estimate: **~35%** (working candidate product core,
  but Stages 7–22, provider rights, legal gate and live hosting remain)
- Baseline evidence: production build passes; unit suite 418/422 with the 4
  failures being 15-second startup-timing tests under shared-CPU load;
  domain suite 985/986 with one 5-second timeout under the same load;
  `npm audit` could not run in the local sandbox registry (403 policy), so
  dependency-audit evidence must come from hosted CI.

| Stage | Name                                                 | Verified | Partial | Gated | Not started |
| ----- | ---------------------------------------------------- | -------- | ------- | ----- | ----------- |
| 01    | Engineering foundations, architecture and governance | 15/15    | 0       | 0     | 0           |
| 02    | Authentication, registration and account security    | 9/14     | 4       | 1     | 0           |
| 03    | Candidate onboarding and professional profile        | 14/16    | 0       | 0     | 2           |
| 04    | Resume management and parsing                        | 5/12     | 7       | 0     | 0           |
| 05    | Multi-provider job discovery                         | 1/15     | 12      | 0     | 2           |
| 06    | Ghost-job, spam and fraud detection                  | 0/13     | 3       | 0     | 10          |
| 07    | Advanced matching and eligibility                    | 0/16     | 0       | 0     | 16          |
| 08    | Real-time job search and discovery                   | 0/12     | 0       | 0     | 12          |
| 09    | Saved jobs and application lifecycle                 | 0/14     | 0       | 0     | 14          |
| 10    | AI resume builder and dynamic tailoring              | 0/15     | 0       | 0     | 15          |
| 11    | Interview preparation and management                 | 0/14     | 0       | 0     | 14          |
| 12    | Notifications and workflow automation                | 0/17     | 0       | 0     | 17          |
| 13    | Recruiter and employer portal                        | 0/16     | 0       | 0     | 16          |
| 14    | Verified referrals and warm introductions            | 0/10     | 0       | 0     | 10          |
| 15    | Compensation and career insights                     | 0/13     | 0       | 0     | 13          |
| 16    | Admin, super-admin and moderation                    | 0/18     | 0       | 0     | 18          |
| 17    | Premium UI/UX and localization                       | 0/20     | 0       | 0     | 20          |
| 18    | Public website, SEO, legal and trust                 | 0/15     | 0       | 0     | 15          |
| 19    | Complete engineering, testing and automation         | 0/20     | 0       | 0     | 20          |
| 20    | Full application end-to-end acceptance               | 0/14     | 0       | 0     | 14          |
| 21    | Release automation and versioning                    | 0/14     | 0       | 0     | 14          |
| 22    | Final 100% completion audit and handoff              | 0/15     | 0       | 0     | 15          |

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

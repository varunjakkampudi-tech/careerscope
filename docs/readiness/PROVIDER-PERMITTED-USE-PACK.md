# Provider permitted-use pack — Stages 5, 6, 12 (blocker B-06)

Status: READY TO EXECUTE PER SOURCE. No provider is enabled for production
discovery today; every adapter is fixture-tested and fail-closed. Synthetic
tests prove behaviour, never permitted use. Prepared 2026-12-18.

## Rule

A source activates only with a current, source-specific permitted-use
profile approving collection, storage, transformation and candidate display,
with rights evidence recorded. Public availability alone grants nothing.
No scraping, cookie/session use, or access-control bypass — for any source,
at any stage.

## Launch candidates (D14) — evidence checklist per source

For each of Greenhouse, Lever, Ashby, Workable:

- [ ] Official API/feed terms or written permission covering: collection,
      retention period, transformation/normalization, candidate display,
      attribution wording, rate limits, deletion on expiry/withdrawal
- [ ] Board/company scope: which employer boards are in scope and how new
      boards are added (employer opt-in vs public board list)
- [ ] Measured coverage/quality threshold agreed before enabling
- [ ] Profile recorded in the permission policy; UI availability flips only
      then; source-health monitoring (5.15) observed for one cycle
- [ ] Traceability items for that source promoted with the rights evidence

Until a source's checklist completes, its items (5.03/5.04/5.05 and
dependents) stay partial and the UI shows permission-pending.

## Non-launch sources

- **JSearch / Adzuna / Jooble (5.02)**: credentialed aggregators; need paid
  plan terms explicitly permitting storage + display, plus API key via the
  secure channel. Not launch blockers; evaluate after D14.
- **Official company career feeds (5.07)**: JSON-LD parser exists offline;
  activation needs per-employer terms/rights and a lawful discovery route.
- **LinkedIn / Naukri / Indeed / Foundit / Cutshort**: excluded or gated;
  only a legitimate contract changes this. No unauthorized collection.
- **RemoteOK / Himalayas**: compatibility identifiers only, always denied
  by launch policy.

## Workday (5.06) — de-scoped 2026-12-18

Decision: de-scoped for launch. No authorised Workday access exists, and
Workday tenants are per-employer with no general public feed permission.
Item 5.06 stays not-started with this decision recorded; it is not counted
verified and does not inflate any percentage. Revisit only if an employer
grants authorised access in writing.

## Gmail read-only integration (12.12, 12.14, 12.15) — CASA blocker

The existing Gmail code is a fixture-tested job-alert parser, not a
candidate mailbox integration, and it is disabled. A real per-user Gmail
connection needs the `gmail.readonly` restricted scope, which requires:

- Google OAuth app verification (privacy policy URL, homepage, scope
  justification, demo video) — itself gated on owner self-approved legal text
  and public HTTPS URLs (B-03/B-05).
- An annual **CASA** (Cloud Application Security Assessment) by a
  Google-approved assessor — paid, external, recurring.
- Consent/revocation/deletion UX and token lifecycle (12.17) built and
  tested before any live token exists.

Decision: do not build the consent flow or seek verification until the
owner explicitly approves the CASA cost and annual renewal. Items 12.12,
12.14, 12.15 stay partial/not-started with this blocker recorded (B-08).
Outlook (12.13) is evaluated separately; Microsoft verification has no
CASA equivalent but still needs publisher verification and legal URLs.
Batch 73 added an offline, fixture-tested Outlook job-alert parser for the
Microsoft Graph message shape (shared card extraction with Gmail, sender
allowlist, bounded HTML bodies, attachments never read). The registered
provider is always unavailable, accepts no credentials and makes no
network request, so no mailbox access or permitted-use claim exists;
12.13 moved from not-started to partial on that basis only. Activation
still needs publisher verification, approved legal pages, consent and
token lifecycle, read-only sync design and recorded permitted-use
evidence before any mailbox is touched.

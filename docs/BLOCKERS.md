# Blockers

Each active blocker names the owner action and the stage it affects. A blocker does not imply a product defect. The related checklist item remains gated until its acceptance evidence is complete.

| ID   | Blocker                                                           | Affects       | Owner action                                                                                                                                                            |
| ---- | ----------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B-03 | Enabling new-user registration (owner item 2.05; legacy row 2.09) | Stage 02      | Owner self-approves final legal text, fills placeholders, publishes at public HTTPS URLs; keep registration disabled until then (licensed counsel optional, not a gate) |
| B-05 | No production server is running                                   | Deployment    | Approve fresh hosting spend when ready to deploy; until then deployment artifacts are verified locally only                                                             |
| B-06 | No discovery provider has approved permitted use                  | Stages 05, 06 | Approve a production permission profile per source (Greenhouse, Lever, Ashby, Workable first) with rights evidence                                                      |
| B-07 | Real env values not yet supplied to the workspace                 | Live checks   | Supply env files through the secure channel; see [ENV-REQUIREMENTS](operations/ENV-REQUIREMENTS.md)                                                                     |
| B-08 | Gmail mailbox integration needs Google CASA assessment            | Stage 12      | Approve CASA cost + annual renewal, or keep 12.12/12.14/12.15 disabled; see [PROVIDER-PERMITTED-USE-PACK](readiness/PROVIDER-PERMITTED-USE-PACK.md)                     |

B-03 is the owner legal-approval prerequisite for checklist item 2.05. The
item remains gated until the owner self-approves the final text, placeholders
are filled, and it is published at public HTTPS URLs. Licensed-counsel
approval is not legally required for a sole proprietor to publish and is not
part of this gate; it is an optional recommended check before public
registration at scale or taking payments, and must never be claimed unless
it actually happens.

The drafts in `docs/legal/` (Terms of Service and Privacy Notice) are complete
as internal-review drafts and are marked NOT APPROVED, NOT EFFECTIVE, AND NOT FOR
PUBLICATION. The gate is enforced in code: registration needs the explicit
`REGISTRATION_ENABLED` flag, a versioned HTTPS legal policy, email OTP and no
test-access mode, and stays 404 with no code sent and nothing persisted while
any part is missing (`apps/api/src/unauthorized-access.test.ts`). Exact inputs
still needed from the owner before registration may be enabled:

1. Legal entity identity: exact entity name, postal address, contact channel,
   privacy/grievance contact, jurisdiction, governing law and dispute forum.
2. Operative Terms clauses: eligibility/age language, account suspension and
   termination, support and recovery commitments, candidate-content licence
   and responsibilities, acceptable use, disclaimers, liability, indemnity
   and consumer-rights language.
3. Privacy decisions: retention schedule by data class (records, encrypted
   files, parsed results, caches, queues, logs, backups, processors),
   deletion/export/consent-withdrawal behavior and timelines, legal basis,
   cross-border processing and processor/subprocessor disclosures, cookie
   inventory, and breach/incident notice procedure.
4. Marketing language and version, if the optional opt-in is offered.
5. Approved final text with version identifiers, content hash, approver,
   approval and effective dates, and applicable languages, published at
   public HTTPS URLs to configure as the acceptance versions.
6. The owner's production release decision to set `REGISTRATION_ENABLED=true`
   with those versions and URLs; deployment itself is outside roadmap scope.

Native-speaker review of the Telugu and Hindi authentication, legal-acceptance
and recovery copy (owner items 2.06, 2.10, 2.12) is a separate human gate: the
strings are AI-reviewed and regression-asserted, which does not substitute
for a native reviewer. Owner confirmation of the derived 2.11 acceptance
scope in [AUTHENTICATION](AUTHENTICATION.md) and owner acceptance of the
complete authentication UI (2.12) are also still outstanding.

B-05: the previous VPS expired and was destroyed; the owner decided on
2026-12-17 not to renew it, so no server is running and `careerscope.tech`
does not resolve to a live app (the domain and domain email remain active).
Live deployment, production smoke tests, firewall verification, host-volume
encryption evidence and off-host backup are gated on fresh hosting approval.
The Docker/Caddy stack, provision/deploy/migrate/backup/rollback scripts and
env template stay verified locally so provisioning is one step when approved.
"100% production-ready" means ready for that deployment step; it is never
claimed while code or verification gaps remain.

B-06: provider adapters are fixture-tested and fail closed. Synthetic tests
do not establish live permitted use, so Stage 05 provider items cannot be
marked verified on code alone.

## Resolved blockers

- **B-04 — Prompt-scoped full file audit:** resolved. The full 1.01 file audit was independently
  approved at PR #18, exact SHA `5fa4776b7fe4ddd9c604c0d7d7fcec596d3d8964`. The current manifest
  accounts for the current tracked-file set and passes `npm run audit:stage01 -- --require-complete`.
- **B-02 — Second email provider:** owner decision recorded in [GAP-MATRIX](GAP-MATRIX.md): no second provider in Stage 02.
- **Stage 02 email and recovery decisions:** the Resend domain was verified, a live notice reached Delivered status and was confirmed in the owner's inbox, and the lost-email recovery policy was decided and built. See [GAP-MATRIX](GAP-MATRIX.md).

B-08: `gmail.readonly` is a Google restricted scope. Live per-user Gmail
connection requires OAuth verification (itself gated on B-03/B-05 legal
URLs) plus a paid annual CASA security assessment. Decision 2026-12-18: do
not build the consent flow or seek verification until the owner approves
that cost; the fixture-tested alert parser stays disabled.

Workday (item 5.06) is de-scoped for launch by decision 2026-12-18: no
authorised access exists. It stays not-started, is not counted verified,
and revisits only with written employer authorisation. See
[ALL-STAGES-PLAN](ALL-STAGES-PLAN.md).

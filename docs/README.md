# Documentation

This is the single index of CareerScope documentation. Every document under
`docs/` is linked here; `npm run traceability:check` fails when one is not.

## Product and architecture

- [PRODUCT](PRODUCT.md) - supported journeys, boundaries and product profile
- [PRODUCT-SURFACE](PRODUCT-SURFACE.md) - routes and user-visible surface
- [APPLICATIONS](APPLICATIONS.md) - application tracking lifecycle
- [PROVIDERS](PROVIDERS.md) - job provider adapters and permitted use
- [ARCHITECTURE](ARCHITECTURE.md) - runtime topology and trust boundaries
- [FRONTEND-ARCHITECTURE](FRONTEND-ARCHITECTURE.md) and [FRONTEND](FRONTEND.md) - web client
- [API-SURFACE](API-SURFACE.md) - HTTP contracts
- [DATA-MODEL](DATA-MODEL.md) - persistence and ownership rules
- [DATABASE-REVIEW](architecture/DATABASE-REVIEW.md) - PostgreSQL and Drizzle architecture review
- [TECHNICAL-DEBT](architecture/TECHNICAL-DEBT.md) - prioritized Stage 01 technical-debt findings and dispositions
- [KNOWN-LIMITATIONS](KNOWN-LIMITATIONS.md) - explicit current limitations
- [TRACEABILITY](TRACEABILITY.md) - requirement to code and test matrix
- [FOUNDATIONS](FOUNDATIONS.md) - status, evidence, gate and verification command for Foundation items 1.01 to 1.13
- [PROGRESS](PROGRESS.md) - stage-by-stage status for the full roadmap
- [ALL-STAGES-PLAN](ALL-STAGES-PLAN.md) - 22-stage/328-item completion plan, decisions and batch sequence
- [PRODUCTION-CHECKLIST](PRODUCTION-CHECKLIST.md) - honest verified percentage and deployment-readiness rules
- [FINAL-AUDIT](FINAL-AUDIT.md) - Stage 20–22 acceptance, release-candidate and final conclusion
- [GAP-MATRIX](GAP-MATRIX.md) - per-item gaps and evidence for the current stage
- [TEST-MATRIX](TEST-MATRIX.md) - which test proves each item
- [BLOCKERS](BLOCKERS.md) - what needs owner action before a stage can close
- [LAUNCH-CRITICAL](LAUNCH-CRITICAL.md) - launch-critical subset (legal, provider, registration, core flow, SEO, deploy/health/backup, native review) with honest status; promotes nothing
- [BOUNDARIES](architecture/BOUNDARIES.md), [OUTBOX](architecture/OUTBOX.md), [REDIS-WORKERS-REVIEW](architecture/REDIS-WORKERS-REVIEW.md), and [API-OPENAPI-REVIEW](architecture/API-OPENAPI-REVIEW.md) - allowed workspace dependencies, outbox and queue guarantees, and Stage 01 API contract verification
- [DOMAIN-EVENTS](architecture/DOMAIN-EVENTS.md) - event and message contracts, producers, consumers and delivery guarantees
- [DESIGN-SYSTEM](architecture/DESIGN-SYSTEM.md) - design tokens and shared web components
- [PGVECTOR-EVALUATION](architecture/PGVECTOR-EVALUATION.md) - pgvector evaluation and deferred-adoption decision (7.13)

## Security and privacy

- [AUTHENTICATION](AUTHENTICATION.md) - local and private hosted test access
- [SECURITY](SECURITY.md) - security controls and review guidance
- [THREAT-MODEL](security/THREAT-MODEL.md) - threats and mitigations
- [PRIVACY](PRIVACY.md) - data classification and retention
- [DATA-CLASSIFICATION](security/DATA-CLASSIFICATION.md) - sensitive fields, protection and retention
- [AGENT-SECURITY](governance/AGENT-SECURITY.md) - private-data and untrusted-input boundaries
- [Privacy policy draft](legal/PRIVACY-POLICY-DRAFT.md) and
  [terms of service draft](legal/TERMS-OF-SERVICE-DRAFT.md)
- [Registration flip pack](legal/REGISTRATION-FLIP-PACK.md) - exact owner
  inputs, publication, configuration, verification and rollback steps that
  open registration; registration stays closed until the owner approves

## Decisions

- [CSP-STRICT-SCRIPT-SRC](decisions/CSP-STRICT-SCRIPT-SRC.md) - content security policy notes

## Testing and verification

- [TESTING](TESTING.md) - local and service-backed checks, test layout and naming
- [PREVIEW](PREVIEW.md) - GitHub Pages frontend preview: what it is and is not
- [LOCAL-TESTING](LOCAL-TESTING.md) - Windows local test pack: setup, run and verify on your own machine
- [UI-VERIFICATION](UI-VERIFICATION.md) - browser and accessibility verification
- [2026-10-18 test access verification](evidence/2026-10-18-TEST-ACCESS-VERIFICATION.md) - dated evidence

## Requirements

- [CareerScope v12](requirements/CareerScope-v12.md) - the owner's pinned source specification
- [V12-RECONCILIATION](requirements/V12-RECONCILIATION.md) - generated per-clause status summary
- [V12-REQUIREMENT-INVENTORY](requirements/V12-REQUIREMENT-INVENTORY.json) - the per-clause inventory the summary is generated from
- [OWNER-ROADMAP-TRACEABILITY](requirements/OWNER-ROADMAP-TRACEABILITY.json) - item-level status, evidence, tests and gaps for all 328 checklist items across 22 stages
- [VERIFICATION-AND-VISIBILITY-DECISION](requirements/VERIFICATION-AND-VISIBILITY-DECISION.md) - items 3.14/3.15 safe defaults, options and the owner decision needed

## Operations

- [RELEASE-READINESS](operations/RELEASE-READINESS.md) - production release evidence and outstanding approvals
- [RELEASE](operations/RELEASE.md) - release procedure
- [DEPLOYMENT](operations/DEPLOYMENT.md) - guarded manual deployment
- [ROLLBACK](operations/ROLLBACK.md), [SECRETS](operations/SECRETS.md) and [ENV-REQUIREMENTS](operations/ENV-REQUIREMENTS.md) - every env value, required vs generated vs optional
- [MONITORING](operations/MONITORING.md), [FIREWALL](operations/FIREWALL.md) and [PROXY-RECOVERY](operations/PROXY-RECOVERY.md)
- [HOSTINGER](operations/HOSTINGER.md) - host description and access
- [SUPPORT-CASES](operations/SUPPORT-CASES.md) - inaccessible mailbox procedure
- [DISCOVERY-SCHEDULE](operations/DISCOVERY-SCHEDULE.md) and [LEAD-LIFECYCLE](operations/LEAD-LIFECYCLE.md)
- [AI-GATEWAY](operations/AI-GATEWAY.md) - disabled-by-default AI gateway, budget cap and privacy model
- [CI-CD](operations/CI-CD.md) - CI workflow and its boundaries
- [MANUAL-CI-TESTING](operations/MANUAL-CI-TESTING.md) - running CI suites by hand
- [STAGING](operations/STAGING.md) - staging status and owner prerequisites
- [TOOLCHAIN](operations/TOOLCHAIN.md) - toolchain validation (Node, framework majors)

## Security

- [DEPENDENCY-EXCEPTIONS](security/DEPENDENCY-EXCEPTIONS.md) - temporary, reviewed advisory exceptions with remediation triggers

## Stage 1-4 external-gate readiness

- [Readiness packs](readiness/README.md) - index of ready-to-execute packs for the remaining external gates
- [COUNSEL-BRIEF](readiness/COUNSEL-BRIEF.md) - counsel inputs for legal text approval (item 2.05)
- [NATIVE-REVIEW-PACK](readiness/NATIVE-REVIEW-PACK.md) - native Telugu/Hindi review pack (items 2.06, 2.10, 2.12, 4.11)
- [AT-CHECK-PACK](readiness/AT-CHECK-PACK.md) - assistive-technology check pack (item 4.06)
- [DEPLOY-RUNBOOK](readiness/DEPLOY-RUNBOOK.md) - deploy-time backfill and host-volume encryption proof (item 4.02)
- [REVIEWER-AT-OPTIONS](readiness/REVIEWER-AT-OPTIONS.md) - native reviewer and assistive-technology options with recommendation
- [PROVIDER-PERMITTED-USE-PACK](readiness/PROVIDER-PERMITTED-USE-PACK.md) - per-source permitted-use evidence, Workday de-scope, Gmail CASA blocker
- [INTERNAL-REVIEW-RECORD](readiness/INTERNAL-REVIEW-RECORD.md) - Muse internal legal/te/hi/SR review record and formal gates remaining
- [SCREENSHOT-COVERAGE-AND-NEXT-PROMOTABLE](readiness/SCREENSHOT-COVERAGE-AND-NEXT-PROMOTABLE.md) - visual baseline coverage audit, recorded gaps and next-promotable prep (no promotion)
- [PROMOTION-EVIDENCE-PACK](readiness/PROMOTION-EVIDENCE-PACK.md) - next exact-head CI promotion candidates, exact evidence required and stale-record fixes (no promotion)

## Audits

- [STAGE-01-FILE-AUDIT](audits/STAGE-01-FILE-AUDIT.md) and [STAGE-01-FILE-AUDIT.json](audits/STAGE-01-FILE-AUDIT.json) - file-level audit record for every tracked file (full coverage enforced by `npm run audit:stage01`)

## Licenses

- [ASSET-CREDITS](ASSET-CREDITS.md) - third-party asset licences (dashboard hero photograph, CC0)
- [NOTO-OFL-1.1](licenses/NOTO-OFL-1.1.txt) - SIL Open Font License 1.1 for
  the embedded Noto font subsets used by resume PDF export

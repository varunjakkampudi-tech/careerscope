# Blockers

Each active blocker names the owner action and the stage it affects. A blocker does not imply a product defect. The related checklist item remains gated until its acceptance evidence is complete.

| ID   | Blocker                                                           | Affects       | Owner action                                                                                                       |
| ---- | ----------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------ |
| B-03 | Enabling new-user registration (owner item 2.05; legacy row 2.09) | Stage 02      | Provide counsel-approved legal text and public HTTPS URLs; keep registration disabled until this evidence exists   |
| B-05 | No production server is running                                   | Deployment    | Approve fresh hosting spend when ready to deploy; until then deployment artifacts are verified locally only        |
| B-06 | No discovery provider has approved permitted use                  | Stages 05, 06 | Approve a production permission profile per source (Greenhouse, Lever, Ashby, Workable first) with rights evidence |
| B-07 | Real env values not yet supplied to the workspace                 | Live checks   | Supply env files through the secure channel; see [ENV-REQUIREMENTS](operations/ENV-REQUIREMENTS.md)                |

B-03 is an external legal approval prerequisite for owner checklist item 2.05. The checklist item remains gated until counsel-approved legal text and public HTTPS URLs are available.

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

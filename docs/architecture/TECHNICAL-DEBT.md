# Stage 01 technical debt review

Owner roadmap: Stage 01, checklist 1.10, “Eliminate critical technical debt.”

## Result

No open critical or high-severity technical-debt findings were identified in the Stage 01 review.
The evidence below applies to the audited revision, not to the current branch head. This register
also retains deferred low-priority cleanup and accepted risk for follow-up.

## Prioritized register

| ID     | Priority          | Finding                                                                                                                | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TD-001 | Moderate advisory | Historical minimatch advisory classification.                                                                          | **Closed:** the initial review treated `minimatch@3.1.5` as affected by GHSA-g3hv-75wg-m249. The GitHub advisory lists affected versions as `>=7.0.0, <11.0.1`, so 3.1.5 is outside the affected range; 11.0.3 is patched. The archived dependency gates passed. No dependency change is needed for this advisory. See [the GitHub advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249) and [DEPENDENCY-EXCEPTIONS](../security/DEPENDENCY-EXCEPTIONS.md) for the historical record. |
| TD-002 | Low               | About twenty exported schemas in `packages/shared/src/schemas.ts` have no consumers outside the package.               | **Open, deferred:** no runtime or user-facing defect was found in the Stage 01 review. Remove exports only after confirming callers and package contracts; this is not a critical or high blocker.                                                                                                                                                                                                                                                                                           |
| TD-003 | Low               | S1-F014: PostgreSQL does not enforce lowercase storage for `users.email`; application write paths normalize addresses. | **Accepted risk:** consider a new migration after existing data is checked. Do not rewrite applied migrations or infer that a database constraint has been added.                                                                                                                                                                                                                                                                                                                            |

## Verification

- The archived Stage 01 manifest at `fad57ea3253024983f29183acefaee59328d0d01` accounts for 520
  tracked files: 451 reviewed and 69 classified as not applicable source, with no open findings.
  S1-F014 remained an accepted low-severity risk.
- A whole-word scan for TODO, FIXME, XXX and HACK under `apps/` and `packages/` at that revision
  returned no matches. This scan does not establish that all technical debt was absent.
- On 2026-11-16, [GitHub Actions run 43957299898](https://github.com/varunjakkampudi-tech/careerscope/actions/runs/43957299898)
  passed the Quality gates and Services, integration, and browser suites jobs on Node 24 for that
  exact `dev` push. Both dependency checks passed at the configured high/critical threshold. The
  Production image build job and the isolated recovery step were skipped, not passed.
- The local checks recorded on 2026-11-06 used Node 22.23.2, below the Node 24 minimum. They are
  supplementary historical evidence, not a substitute for the exact-revision hosted run above.

This evidence addresses Stage 01's critical/high debt scope. It does not close TD-002 or TD-003, or
verify Hostinger, server backups, or deployment.

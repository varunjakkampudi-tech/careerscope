# Release process

How a CareerScope version is cut, evidenced, and rolled back. This document is
process only: it does not authorize a release, a tag, a GitHub Release, a
`main` sync, provisioning, or a deployment. Each of those needs its own owner
approval. Registration stays disabled until owner self-approved legal text is
published at public URLs, and no discovery provider is activated by a release.
An isolated deployment on the shared VM was live-verified on 2026-12-22
(apex HTTPS 200, registration closed; see Batch 127/136 in
[PROGRESS](../PROGRESS.md)), but the deployed revision predates the current
head and no release candidate has been cut, so that deployment is not
release evidence for any candidate. See [RELEASE-READINESS](RELEASE-READINESS.md) for the sign-off gates and
[BLOCKERS](../BLOCKERS.md) for the current blockers.

## Versioning

- Semantic Versioning (`MAJOR.MINOR.PATCH`). Breaking API, schema, or
  operator-contract changes bump MAJOR; backward-compatible features bump
  MINOR; fixes bump PATCH.
- One version everywhere: the root `package.json` and every workspace
  `package.json` carry the same `version`. A release commit changes all of
  them together; a mismatch blocks the release.
- The tag is `v<version>` (for example `v3.0.0`) and must point at the exact
  release commit. A tag whose version differs from `package.json` is invalid
  and must not be published.
- Release candidates use a prerelease suffix (`v3.0.0-rc.1`) and are never
  promoted by renaming the tag: the final release is a new tag on the
  accepted commit after the full regression passes.

## Branch rule

- Work lands on `develop`. `main` is production-only and is synced from
  `develop` only when the candidate is green and the owner approves the sync.
  Never sync a red or unreviewed candidate to `main`.
- `.github/workflows/ci.yml` triggers on `main`, `dev` and `develop` for
  both push and pull request. A green run still counts as candidate evidence
  only for the exact candidate SHA it ran on; do not treat a run for another
  commit or branch as candidate evidence.

## Cutting a release candidate

1. Freeze the candidate commit on `develop`. Record its full SHA.
2. Move the relevant [CHANGELOG](../../CHANGELOG.md) entries out of
   **Unreleased** into a dated `## [X.Y.Z] - YYYY-MM-DD` section in the
   release commit. A draft section can be generated from Conventional Commit
   subjects (below), but it is still checked by hand against the actual diff
   range since the previous tag before it is committed.
3. Run the full release regression on the exact candidate: `npm run check`,
   `npm run test:domain`, `npm run test:integration`, `npm run test:ui`
   (all three browser engines), `npm run build`, and the dependency audits
   (`npm audit --omit=dev --audit-level=high` and
   `npm audit --audit-level=high`). Any failure blocks the release; there is
   no waiver path in this document.
4. Build the artifacts (production web build and the runtime/proxy images)
   from the candidate commit only. Record image digests; images are labelled
   with the source revision (see [ROLLBACK](ROLLBACK.md)).
5. Generate the SBOM and checksums (below) and attach them to the release
   evidence, not to the repository.
6. Only after the above is green and the owner approves: sync `develop` to
   `main`, tag `v<version>` on that commit, and publish the GitHub Release
   with notes generated from the changelog section (below). Publishing is a
   separate owner-authorized step; CI never publishes or deploys.

## Automated changelog and release notes

Both generators are fail-closed drafts for review; neither commits, tags,
publishes, or deploys anything.

Generate a Keep-a-Changelog section from Conventional Commit subjects, either
from a git range or from stdin:

```sh
npm run release:changelog -- v3.0.0..HEAD --version 3.1.0 --date 2026-12-20
git log --format=%s v3.0.0..HEAD | npm run release:changelog -- --stdin --keep-scope
npm run release:changelog -- v3.0.0..HEAD --check
```

`feat` maps to Added, `fix` to Fixed, `perf`/`refactor`/`style` to Changed,
`revert` to Removed, `docs` to Documentation, `test` to Tests, and
`chore`/`build`/`ci` to Maintenance. Log order is preserved within a section,
exact duplicates are removed, scopes are stripped unless `--keep-scope` is
given, and breaking (`!`) entries are flagged. Merge commits are skipped;
unparseable subjects are warned about on stderr and fail `--check`. Empty or
unparseable-only input exits non-zero and writes nothing. Review the draft
against the diff before pasting it into `CHANGELOG.md`.

Generate release notes from one changelog section:

```sh
npm run release:notes -- --version 3.1.0 --date 2026-12-20 --out release-notes.md
npm run release:notes # Unreleased section, today's date
```

The notes carry a title/version/date header, the section body, and the
traceability verification counts. While gated or unverified items remain they
state NOT READY and that registration stays closed; a missing or entry-less
section exits non-zero. Unit tests for both generators run in `test:unit`
(`scripts/release/generate-changelog.test.mjs`,
`scripts/release/generate-release-notes.test.mjs`).

## SBOM

Generate a CycloneDX SBOM from the lockfile (no install, no network, no
environment values):

```sh
node scripts/ci/generate-sbom.mjs --out sbom.cdx.json
# equivalent underlying command:
npm sbom --sbom-format cyclonedx --package-lock-only
```

`--dry-run` prints the exact command without running it. The script validates
that the output is a CycloneDX document with a non-empty component list before
writing it, and fails closed otherwise. Its unit test
(`scripts/ci/generate-sbom.test.mjs`) runs in the unit suite. An SBOM is a
dependency inventory only; it does not prove the dependencies are safe — the
audit gates above decide that.

## Checksums and artifact manifest

For every published artifact, record a SHA-256 checksum and keep a manifest
listing artifact name, version, source commit SHA, and checksum:

```sh
sha256sum <artifact> >> SHA256SUMS
sha256sum --check SHA256SUMS   # verify before use
```

Checksums prove the bytes match what was recorded; they do not prove who
produced them. Signing is not set up and must not be claimed.

## Failed releases

- A failed regression, audit, SBOM validation, or checksum verification
  blocks tagging and publication. Fix forward on `develop` with a new
  candidate; never move or reuse a published tag.
- If a defect is found after tagging but before deployment, abandon that
  version, record why in the changelog under a new **Unreleased** entry, and
  cut the next PATCH. Do not delete the evidence of the failed candidate.

## Evidence retention

Keep, per release: candidate SHA, tag, changelog section, exact CI run IDs
and attempts, regression results, SBOM, `SHA256SUMS`, image digests, the
approver, and the decision date. Evidence tied to one commit does not carry
over to another. Screenshots and test outputs that may contain personal data
are not published as artifacts without a separate privacy review.

Collect that evidence into one deterministic JSON manifest from explicit
inputs only:

```sh
npm run release:evidence -- --version 3.0.0 --commit <full-sha> \
  --date 2026-12-20 --ci-run-id <id> --ci-run-url <https-url> \
  --artifact sbom.cdx.json --artifact SHA256SUMS --out evidence.json
```

The manifest records the version, commit SHA, date, optional CI run
reference, each artifact's SHA-256 and size, and the traceability
verification counts. The same inputs always produce the same manifest (no
wall-clock timestamp is embedded). While gated or unverified items remain it
states NOT READY and that registration stays closed; a missing/invalid
version, SHA or date, no artifacts, or a missing/empty artifact file exits
non-zero and writes nothing. Collecting evidence creates no tag or GitHub
Release, deploys nothing and uses no network. No retained release evidence
exists yet because no release candidate has been cut and CI uploads no
artifacts; the manifest records only the artifacts explicitly passed to it.
Its unit test (`scripts/release/collect-evidence.test.mjs`) runs in
`test:unit`.

## Rollback and version compatibility

Rollback is a redeploy of a previously known-good revision; follow
[ROLLBACK](ROLLBACK.md). Migrations are forward-only, so a code rollback past
a destructive migration has no automated path — check schema compatibility
before rolling back, and prefer additive migrations so the previous release
keeps working against the new schema. No live rollback has been exercised
on the deployed VM, so rollback is currently a documented, locally verified
procedure, not a proven live operation.

## Failed-release blocking gate (21.10)

`npm run release:gate -- --evidence <manifest.json> --ci-conclusion <conclusion> --audit-conclusion <conclusion> [--expect-version <x.y.z>] [--expect-commit <sha>]`
blocks (exit 1) unless the evidence manifest is READY, every traceability
item is verified with none gated, artifacts are listed, and both the
exact-head CI and dependency/secret audit conclusions are `success`.
Missing or malformed input blocks too. The gate creates no tag, GitHub
Release or deployment; wiring it into a hosted release workflow is a
separate owner-authorized step, so no automatic hosted blocking is claimed.

## Feature matrix (22.01-22.03)

Generate the complete feature matrix from the traceability inventory:

```sh
npm run release:matrix
npm run release:matrix -- --format markdown --out feature-matrix.md
```

The deterministic report (JSON by default, Markdown with
`--format markdown`) carries counts by status and by stage, every
item's id, title and status, its requirements-to-code and
requirements-to-test evidence paths, and mapping completeness with the
items lacking each kind of evidence listed explicitly. While gated or
unverified items remain, or the evidence mapping is incomplete, it
states NOT READY and that registration stays closed. A malformed or
empty inventory, duplicate ids or an unknown status exits non-zero and
writes nothing. Generating the report creates no tag, GitHub Release
or deployment and touches no network; it is evidence for the final
audit, not the audit itself. Its unit test
(`scripts/release/generate-feature-matrix.test.mjs`) runs in
`test:unit`.

## Release-candidate plan (21.03)

Generate the ordered plan for one candidate from explicit inputs only:

```sh
npm run release:rc-plan -- --version 3.0.0-rc.1 --commit <full-sha> --date 2026-12-21
npm run release:rc-plan -- --version 3.0.0-rc.1 --commit <full-sha> \
  --date 2026-12-21 --format markdown --out rc-plan.md
```

The deterministic checklist is: freeze the candidate commit,
exact-head CI, full regression, evidence collection, changelog and
release notes, the release gate, and finally owner approval for the
tag, GitHub Release and `main` sync. Blockers come from the
traceability inventory: while gated or unverified items remain, or the
evidence mapping is incomplete, the plan states NOT READY and that
registration stays closed. There are no default version, commit or
date values; a missing or invalid input, or a malformed inventory,
exits non-zero and writes nothing. Planning creates no tag, GitHub
Release, `main` sync or deployment and touches no network; cutting a
release candidate remains a separate owner-approved step, and no
hosted release-candidate workflow automation is claimed. Its unit
test (`scripts/release/plan-release-candidate.test.mjs`) runs in
`test:unit`.

## Blocker and gated-feature report (22.12)

Generate the blocker and gated-feature report from the traceability
inventory and the active-blocker table in [BLOCKERS](../BLOCKERS.md):

```sh
npm run release:blockers
npm run release:blockers -- --format markdown --out blocker-report.md
```

The deterministic report (JSON by default, Markdown with
`--format markdown`) carries counts by status, the verified percentage,
every gated and not-started item with id, title and stage, and every
active blocker with id, blocker, affects and owner action. While gated
or unverified items or active blockers remain it states NOT READY and
that registration stays closed; READY requires none of the three. A
malformed inventory, or a missing, malformed or duplicated
active-blocker table, exits non-zero and writes nothing; an
active-blocker table that is present with no rows reports zero active
blockers. Generating the report creates no tag, GitHub Release or
deployment and touches no network; it is a living report for the final
audit, not the audit or handoff itself. On the current inventory it
reports 177/328 verified (54.0%), partial 138, gated 12, not-started 1
and active blockers B-03/B-05/B-06/B-07/B-08, so NOT READY. Its unit test
(`scripts/release/generate-blocker-report.test.mjs`) runs in
`test:unit`.

## Rollback compatibility check (21.14)

Check one proposed code rollback before attempting it:

```sh
npm run release:rollback-check -- --from-version 3.1.0 --to-version 3.0.0 \
  --from-migration 0028 --to-migration 0027 \
  --migration-class 0028=additive
```

There are no defaults: from/to version and migration are explicit, and
`--migration-class <tag>=additive|destructive|constraint|unknown` is
repeated for each migration the rollback crosses. The same migration on
both sides is compatible; crossing only additive migrations is
compatible with a schema-ahead warning (the schema is left alone);
crossing a destructive, constraint-changing, unknown or unclassified
migration is BLOCKED with exit 1 and stop-and-assess steps; a target
version or migration ahead of the running one is a roll-forward, not a
rollback, and is refused. Invalid versions, migration numbers or
classes exit non-zero and write nothing; a BLOCKED verdict still prints
(or writes with `--out`) its report. The deterministic JSON/Markdown
report lists the ordered steps from [ROLLBACK](ROLLBACK.md) and the
honest limits: migration classes are operator-supplied and not verified
against the migration SQL, and no live rollback has been exercised on the
deployed VM. The checker creates nothing and runs no
network, Docker or SSH command. Its unit test
(`scripts/release/check-rollback-compatibility.test.mjs`) runs in
`test:unit`.

## Candidate and admin journey reports (22.04/22.06)

Generate the candidate and admin journey reports from the traceability
inventory:

```sh
npm run release:journeys
npm run release:journeys -- --journey candidate --format markdown --out candidate-journey.md
npm run release:journeys -- --journey admin
```

Each journey is an explicit ordered step list in the generator, and
every step maps to one traceability item id: the candidate journey
walks registration/onboarding, profile/resume, discovery/matching,
tailoring, application/interview/outcome, notifications and
privacy/consent/export; the admin journey walks authentication/MFA,
RBAC, dashboard, candidate/employer verification, company
associations, moderation, complaints/appeals, privacy requests,
authorization/privacy, audit logs and release status. The
deterministic report (JSON by default, Markdown with
`--format markdown`) carries each step's item id, title, stage and
status, counts by status, the verified percentage and the unverified
steps as blockers. A journey states NOT READY while any step is
unverified or gated — currently candidate 6/16 verified (37.5%) with
4 gated steps and admin 7/13 verified (53.8%) — and READY only when
every selected step is verified; registration stays closed either
way. A malformed inventory, duplicate item ids, an unknown status or
a step referencing a missing traceability item exits non-zero and
writes nothing. This is a living report derived from the inventory
only, not final release-candidate journey evidence: it claims no
browser run and no exact-head CI result, the recruiter journey
(22.05) stays gated and uncovered while recruiter surfaces stay
flagged off, and generating it creates no tag, GitHub Release or
deployment and touches no network. Its unit test
(`scripts/release/generate-journey-reports.test.mjs`) runs in
`test:unit`.

## Security audit and accessibility reports (22.07/22.08)

Generate the security audit and accessibility reports from the
traceability inventory:

```sh
npm run release:assurance
npm run release:assurance -- --report security --format markdown --out security-audit.md
npm run release:assurance -- --report accessibility
```

Each report is an explicit ordered control list in the generator, and
every control maps to one traceability item id: the security report
walks OTP expiry/single use, rate limiting, session rotation,
device/session management, unauthorized access protection, profile
privacy, encrypted storage, admin authentication/MFA, RBAC, audit
logs, security/privacy tests, dependency and secret scanning,
scheduled checks and authorization/privacy; the accessibility report
walks keyboard-first search, localization, responsive dashboards,
keyboard shortcuts, smooth/reduced motion, loading/error/empty
states, mobile/tablet layouts, WCAG 2.2 AA, screen-reader testing,
accessibility testing and responsive/device checks. The deterministic
report (JSON by default, Markdown with `--format markdown`) carries
each control's item id, title, stage, status and mapped code/test
evidence paths, counts by status, the verified percentage, the
unverified controls as blockers and the declared manual gaps. A
report states NOT READY while any control is unverified or any manual
gap remains — currently security 10/14 verified (71.4%) and
accessibility 7/12 verified (58.3%), each with 4 manual gaps — and
READY only when every selected control is verified and no manual gap
is declared; registration stays closed either way. A malformed
inventory, duplicate item ids, an unknown status or a control
referencing a missing traceability item exits non-zero and writes
nothing. This is a living report derived from the inventory only, not
a final security audit or accessibility conformance report: it
performs no penetration test, DAST, axe/browser run or screen-reader
session and claims no exact-head CI result, recruiter and referral
surfaces stay flagged off and uncovered, and generating it creates no
tag, GitHub Release or deployment and touches no network. Its unit
test (`scripts/release/generate-assurance-reports.test.mjs`) runs in
`test:unit`.

## Performance and CI validation evidence reports (22.09/22.10)

Generate the performance and CI validation evidence reports from the
traceability inventory with the same assurance generator (the default
`--report all` now covers security, accessibility, performance and
CI):

```sh
npm run release:assurance -- --report performance --format markdown --out performance.md
npm run release:assurance -- --report ci
npm run release:assurance -- --report all
```

Each report is an explicit ordered control list in the generator, and
every control maps to one traceability item id: the performance
report walks performance/load testing, SSE/concurrency tests, SSE
progress streaming, scheduled workflow processing, cross-browser
compatibility, failure injection and error/failure journeys; the CI
report walks GitHub Actions CI, TypeScript/ESLint/Prettier, unit and
domain tests, API/integration tests, database/migration tests,
Redis/worker/outbox tests, API contract tests, cross-browser E2E
tests, scheduled regression/security checks, test artifact/report
collection, test environment isolation/cleanup and failed-release
blocking. The deterministic report (JSON by default, Markdown with
`--format markdown`) carries each control's item id, title, stage,
status and mapped code/test evidence paths, counts by status, the
verified percentage, the unverified controls as blockers and the
declared manual gaps. A report states NOT READY while any control is
unverified or any manual gap remains — currently performance 4/7
verified (57.1%) and CI 10/12 verified (83.3%), each with 4 manual
gaps — and READY only when every selected control is verified and no
manual gap is declared; registration stays closed either way. A
malformed inventory, duplicate item ids, an unknown status or a
control referencing a missing traceability item exits non-zero and
writes nothing. These are living reports derived from the inventory
only, not a final performance report or CI validation evidence: no
production-like load test has been performed, the isolated
performance/soak scripts are workflow_dispatch only and assert regression
limits rather than production load targets, and no exact-candidate final
CI evidence exists for a release (exact-head CI on the current head is
still outstanding and would not by itself be release-candidate evidence),
hosted scheduled-run execution evidence is pending, workflow
files are not edited by the generator, recruiter and referral
surfaces stay flagged off and uncovered, and generating a report
creates no tag, GitHub Release or deployment and touches no network.
Its unit test (`scripts/release/generate-assurance-reports.test.mjs`)
runs in `test:unit`.

## Final release-readiness report (22.11/22.14/22.15)

Generate the final release-readiness report from explicit inputs, the
traceability inventory and the active-blocker table in
[../BLOCKERS.md](../BLOCKERS.md):

```sh
npm run release:final-report -- --version 3.0.0 --commit <sha> --date 2026-12-21
npm run release:final-report -- --version 3.0.0 --commit <sha> --date 2026-12-21 \
  --artifact sbom.cdx.json --ci-run-id <id> --format markdown --out final-readiness.md
```

`--version`, `--commit` and `--date` are required and validated
exactly as the release evidence manifest validates them; `--artifact
<path>` is repeatable and each retained artifact is recorded with its
SHA-256 and size; `--ci-run-id` and `--ci-run-url` are optional and
validated the same way. `--traceability` and `--blockers` override the
inventory and blockers paths. The deterministic report (JSON by
default, Markdown with `--format markdown`) carries the release
candidate artifact report — with zero artifacts it honestly states
that no release candidate artifacts are retained and invents none —
the completion percentage recomputed from the traceability inventory
only (total, counts by status, verified/total with no partial credit,
and per-stage verified/total/percentage), and the final conclusion:
READY only when every item is verified, zero active blockers remain,
at least one artifact is retained and a CI run reference is supplied;
otherwise NOT READY with every reason listed and sorted (unverified
count by status, gated item ids, active blocker ids, missing retained
artifacts, missing CI evidence) and registration closed stated either
way. On the current inventory it reports 177/328 verified (54.0%),
partial 138, gated 12, not-started 1 and active blockers
B-03/B-05/B-06/B-07/B-08, so NOT READY. The declared manual gaps stay
in the report until the evidence exists: no release candidate has
been cut (no RC tag, no GitHub Release), exact-head CI on the current
head is outstanding, legal gate B-03, provider gate B-06 and deployment
gate B-05 (current head not deployed, live rollback/backfill/volume
proofs open) remain open,
and owner approval is required before any tag, GitHub Release or main
sync. A malformed inventory, duplicate item ids, an unknown status, a
malformed blockers document, invalid version/commit/date/CI inputs or
a missing/empty artifact exits non-zero and writes nothing; unknown,
duplicate or positional arguments are refused. No timestamp is
generated (the date is an explicit input only), recruiter and
referral surfaces stay flagged off, and generating the report cuts no
release candidate and creates no tag, GitHub Release or deployment and
touches no network. Its unit test
(`scripts/release/generate-final-readiness-report.test.mjs`) runs in
`test:unit`.

## Final engineering and independent quality review reports (22.13/20.14)

Generate the final engineering review and independent quality review
reports from the traceability inventory:

```sh
npm run release:engineering-review
npm run release:engineering-review -- --report final-engineering --format markdown --out engineering-review.md
npm run release:engineering-review -- --report independent-quality
```

`--traceability` overrides the inventory path. The deterministic
report (JSON by default, Markdown with `--format markdown`) carries
each report's ordered review areas mapped to exactly one traceability
item with its status and code/test evidence paths (14 final-engineering
areas, currently 9/14 verified; 12 independent-quality areas,
currently 0/12 verified), plus the whole-inventory summary: counts by
status, verified percentage with no partial credit, per-stage
verified/total/percentage, complete and incomplete stages, gated and
not-started item ids, and code/test evidence coverage with the items
lacking each kind listed explicitly. On the current inventory it
reports 177/328 verified (54.0%), partial 138, gated 12, not-started
1, complete stages 1 and 3, code evidence 328/328 and test evidence
315/328, so NOT READY. A report is READY only when every review area
and every inventory item is verified, the evidence mapping is
complete and no manual gap is declared; otherwise NOT READY with
every reason listed and sorted, and registration closed stated either
way. The declared manual gaps stay in the reports until the evidence
exists: no final engineering review or independent quality review of
the complete application at a release candidate has happened, no
release candidate has been cut and exact-head CI on the current head is
outstanding, which is not a final review at a release candidate. A
malformed inventory, duplicate item ids, an unknown status or a
review area referencing a missing traceability item exits non-zero
and writes nothing; unknown, duplicate or positional arguments are
refused. No timestamp is generated, recruiter and referral surfaces
stay flagged off, and generating the report reads no source code,
runs no test or browser session, and creates no tag, GitHub Release
or deployment and touches no network. Its unit test
(`scripts/release/generate-engineering-review-reports.test.mjs`) runs
in `test:unit`.

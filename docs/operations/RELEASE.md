# Release process

How a CareerScope version is cut, evidenced, and rolled back. This document is
process only: it does not authorize a release, a tag, a GitHub Release, a
`main` sync, provisioning, or a deployment. Each of those needs its own owner
approval. Registration stays disabled until owner self-approved legal text is
published at public URLs, no discovery provider is activated by a release, and there
is currently no running server — deployment artifacts are kept one-step ready
only. See [RELEASE-READINESS](RELEASE-READINESS.md) for the sign-off gates and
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
- Known gap at the time of writing: `.github/workflows/ci.yml` triggers on
  `dev` and `main`, not on `develop`. Until that trigger list is corrected in
  a separately approved workflow change, a green run for a `develop` candidate
  must be produced explicitly (for example `workflow_dispatch` with
  `suite=all`) and the run must be recorded against the exact candidate SHA.
  Do not treat a run for another commit or branch as candidate evidence.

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
keeps working against the new schema. There is no running server today, so
rollback is currently a documented, locally verified procedure, not a live
operation.

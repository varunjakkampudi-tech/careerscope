# Changelog

All notable changes to CareerScope are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). See
[docs/operations/RELEASE.md](docs/operations/RELEASE.md) for the release process.

No tagged release has been published yet. The `version` field in `package.json`
(and every workspace `package.json`) is the candidate version for the first
release; it is not evidence that a release, a GitHub Release, or a deployment
exists. Entries move from **Unreleased** into a versioned section only when that
version is actually tagged under the release process.

## [Unreleased]

### Added

- Unicode resume PDF export: embedded subset Noto Sans, Noto Sans Telugu
  and Noto Sans Devanagari fonts (regular and bold, SIL OFL 1.1) as
  composite Type0/CIDFontType2 fonts with ToUnicode maps, so Telugu and
  Hindi resume text renders and extracts exactly instead of degrading to
  `?`.
- Source health monitoring: a source with five consecutive real failures
  is suspended for a six-hour cooldown with probe recovery, honest
  `source_suspended` outcomes, structured warning logs and a localized
  job-search status.

- Owner-roadmap traceability evidence for Stages 17–22 in
  `docs/requirements/OWNER-ROADMAP-TRACEABILITY.json`, with honest partial and
  gated states where acceptance, legal approval, provider permission, hosting,
  or a final audit is still outstanding.
- Release process documentation (`docs/operations/RELEASE.md`) covering
  versioning, tags, release candidates, SBOM generation, checksums, evidence
  retention, and rollback.
- `scripts/ci/generate-sbom.mjs`, a tested wrapper around `npm sbom` that
  emits a CycloneDX software bill of materials from the lockfile.
- Automated changelog generation (`scripts/release/generate-changelog.mjs`,
  `npm run release:changelog`): a Keep-a-Changelog draft from Conventional
  Commit subjects (stdin or git range), grouped, de-duplicated, breaking
  changes flagged, fail-closed on empty/unparseable input.
- Automated release-notes generation
  (`scripts/release/generate-release-notes.mjs`, `npm run release:notes`):
  a version/Unreleased changelog section with title, date and traceability
  verification counts, stating NOT READY while gated items remain.
- Consumer contract/breaking-diff gate
  (`scripts/ci/check-openapi-breaking.mjs`, `npm run contract:check`): a
  pure base/head OpenAPI JSON comparison with deterministic sorted findings;
  additive changes pass, breaking changes and invalid input fail closed.
- Release evidence retention manifest
  (`scripts/release/collect-evidence.mjs`, `npm run release:evidence`): a
  deterministic JSON manifest from explicit version/commit/date/CI run/
  artifact inputs (SHA-256 and size per artifact) with traceability counts,
  stating NOT READY while gated items remain.

- Four public resource guides under `/resources` (matching and no
  auto-apply, honest resume tailoring, interview preparation, spotting
  suspicious job listings): canonical sitemap routes, localized
  titles/summaries/chrome (en/te/hi), English article bodies stated as
  such, no claimed author, date or statistic.
- Direct role-variant PDF export
  (`POST /api/resume-builder/variant/export.pdf`): the facts-only job
  variant rendered by the deterministic PDF exporter without applying it
  to the editor first, with a localized download button in the builder.

- Offer decision tracking (9.11): candidate-reported decision status
  (pending/negotiating/accepted/declined), decision deadline with state
  computed on read, private negotiation note and an optional link to the
  candidate's own saved lead on captured offers (migration 0019), with
  en/te/hi offers-panel controls. Nothing is sent to an employer.
- Dedicated SSE/concurrency test suite (19.11,
  `apps/api/src/event-streams.test.ts`): stream framing, reconnect,
  expired/invalid cursors, per-user stream cap and session expiry.

### Changed

- Registration remains disabled pending
  counsel-approved legal text and public URLs, no discovery provider is
  activated by this work, and no server is provisioned or deployed.

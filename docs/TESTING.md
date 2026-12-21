# Testing

Use Node 24 and a sanitized `.env` for local checks.

## Fast checks

```powershell
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:domain
npm run privacy:test
npm run privacy:check
npm run build
```

## Service-backed checks

Start PostgreSQL and Redis with `npm run services`, then run
`npm run test:integration`, `npm run test:ui` and the recovery/queue checks
that match the change. These checks are environment-dependent; a command not
run because services or browsers are unavailable is not evidence of success.

`check-ui.ts` retains the existing workspace/session/password-account
compatibility regressions using synthetic account fixtures. The removed signup
form is no longer exercised; fixture sessions enter through the selector.
Private test-access integration checks independently use the real two-account
allowlist and reject missing/forged staging assertions, unknown identities,
cross-owner reads and registration/password mutations in test mode.

## Test layout and naming

- `*.test.ts` beside the source runs under `npm run test:unit` (node:test) or, for
  the shared, resume, matching and providers packages, `npm run test:domain` (Vitest).
- `*.integration.test.ts` needs PostgreSQL and Redis and runs only under
  `npm run test:integration`. These files sit beside the code they cover, except the
  system tests in `tests/integration/`.
- `tests/integration/database.integration.test.ts` is the shared database harness. It
  also holds the API's HTTP-level integration tests, driving the API app with
  `app.inject()`. Keep the API's test surface there instead of creating a duplicate
  suite. `tests/integration/test-users.integration.test.ts` covers private test access.
- Both `test:unit` and `test:integration` list their files explicitly in the root
  `package.json`; a new test file must be added to the matching list.
- `tsconfig.test.json` type-checks every test file (`npm run typecheck:tests`).

## SSE / concurrency suite (19.11)

`apps/api/src/event-streams.test.ts` (in `test:unit`) drives
`GET /api/searches/:id/events` against a fake pool: settled-stream framing,
`Last-Event-ID` reconnect without replay, expired-cursor reset, invalid and
future cursor 400s, anonymous 401, the per-user concurrent-stream cap (third
stream 429) and session expiry mid-stream. It proves route behaviour only —
not production load, real-network backpressure or multi-instance streams.

## API contract gate

`scripts/ci/check-openapi-breaking.mjs` (`npm run contract:check`) is the
consumer contract/breaking-diff gate: it purely compares two explicitly
supplied OpenAPI JSON documents and exits non-zero with deterministic,
sorted findings on breaking changes (removed path, operation, response
status or property; added required request property; property type/format
change; removed enum value; newly required or removed parameter; response
property becoming optional or newly nullable). Additive changes pass;
missing files, invalid JSON and path-less documents fail closed.

```sh
npm run contract:check -- --base openapi-base.json --head openapi-head.json
```

The gate compares files it is given only; it is not yet wired into the CI
workflow against a stored baseline (a workflow change needs separate
approval) and it does not exercise live consumer traffic. Its unit test
(`scripts/ci/check-openapi-breaking.test.mjs`) runs in `test:unit`.

## Security and release evidence

`npm run security:check` includes the privacy scan and production dependency
audit. The hosted workflow also runs production and full-tree dependency audits;
both reject high or critical advisories. GitHub Actions is enabled and runs for
pushes to `dev` and `main`; hosted results must be checked against the exact
commit being accepted. Manual accessibility, hosted provider, backup/restore and
live smoke evidence remain separate acceptance gates.

The Playwright harness runs all three engines when invoked locally without a
browser selection and accepts
`CAREERSCOPE_UI_BROWSER=chromium|firefox|webkit|all`. Unsupported values fail
closed. The hosted workflow explicitly selects Chromium for manual browser runs
unless another engine is chosen, and runs all three engines nightly. Its axe,
keyboard, responsive and user-isolation checks are one browser acceptance
suite; screenshots are local test outputs and must not be published as artifacts
without a separate privacy review. `npm run test:artifacts -- --dir <path>`
collects test reports/logs into a deterministic SHA-256 manifest (19.19);
screenshots are excluded unless `--include-screenshots --privacy-reviewed`
is passed after review, and secret-looking files are always excluded. It is
not yet wired as a hosted upload-artifact step.

## Test isolation detector (19.20)

`scripts/ci/check-test-isolation.mjs` (`npm run isolation:check`, also run at
the end of `npm run test:unit`) statically scans test files under `apps/`,
`packages/`, `scripts/` and `tests/` — or paths supplied on the command
line — for leaked-state references: the production host
(`careerscope.tech` and subdomains), real-looking email addresses outside
example/test/invalid domains, fixed shared temp paths (`/tmp/<fixed-name>`
with no uniqueness source), and identifiable non-disposable database names
in postgres URLs, `CREATE`/`DROP DATABASE` literals and `databaseName`
assignments (disposable means `test`, `test_<uuid-or-hex>` or the `unused`
placeholder). A missing path or a scan finding no test files fails closed.
Narrow allowlist entries (one file, one rule, one exact value, with a
reason) cover parser, canonical-URL and configuration fixtures that never
contact a real system or share state; anything else in those files is still
flagged. Its unit test (`scripts/ci/check-test-isolation.test.mjs`) covers
clean fixtures, every leak class and the fail-closed cases.

Honest limit: this is a static detector, not a full runtime isolation
proof. It cannot see values built at runtime, environment-provided
endpoints, or state shared through services. Suites still create and drop
their own `test_<uuid>` databases and synthetic accounts, and a local run
still needs a sanitized `.env`.

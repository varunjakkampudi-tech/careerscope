# CareerScope

![CareerScope](apps/web/public/brand/logo-full.svg)

[![CI](https://github.com/varunjakkampudi-tech/careerscope/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/varunjakkampudi-tech/careerscope/actions/workflows/ci.yml)
[![License: Proprietary](https://img.shields.io/badge/license-proprietary-red.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)](https://nodejs.org/)

**Candidate-controlled job discovery and application tracking.**
Deterministic matching, provenance-aware listings, private encrypted resumes,
and explicit candidate-confirmed application states. No automatic
applications, no guessed provider data, no fabricated employer events.

> Status: in active development, not ready for full production sign-off.
> [careerscope.tech](https://careerscope.tech/) serves an earlier deployed
> revision with registration closed; no discovery provider is activated and
> recruiter/referral surfaces stay flagged off. Current counts and gates are
> in [docs/PRODUCTION-CHECKLIST.md](docs/PRODUCTION-CHECKLIST.md) and
> [docs/BLOCKERS.md](docs/BLOCKERS.md).

CareerScope is a candidate-controlled job discovery and application-tracking
product. It combines deterministic resume and job matching with
provenance-aware provider adapters, saved jobs and an explicit application
lifecycle. The candidate stays in control of every lifecycle transition, and
unknown provider data is shown as unknown rather than guessed.

## Stack

- Next.js 16, React 19, TypeScript, App Router and TanStack Query
- Fastify 5, PostgreSQL with Drizzle, Redis
- Transactional outbox with publisher, search and file workers
- Encrypted private resume storage, Caddy and Docker
- Email one-time-code sign-in with opaque server sessions; registration is
  closed until launch

## Runtime map

```mermaid
flowchart LR
  Browser -->|Local pages and API requests| Web["Next.js web"]
  Web -->|Local API rewrite| API["Fastify API"]
  Browser -->|Hosted HTTPS| Edge["Caddy"]
  Edge -->|Pages| Web
  Edge -->|API requests| API
  API --> Data["PostgreSQL records and transactional outbox"]
  Data --> Publisher["Publisher"]
  Publisher --> Queue["Private Redis queue"]
  Queue --> Workers["Search and file workers"]
```

PostgreSQL remains the source of truth. The publisher forwards outbox commands to Redis,
and workers handle them outside the browser request. See the
[architecture diagrams](docs/ARCHITECTURE.md) for private storage and provider boundaries,
and the [outbox contract](docs/architecture/OUTBOX.md) for delivery and retry behavior.

## Candidate flow

```mermaid
flowchart TD
  A["Sign in with email code"] --> B["Build profile and preferences"]
  B --> C["Upload private resume (encrypted)"]
  C --> D["Review parsed fields and correct them"]
  D --> E["Discover jobs with source provenance"]
  E --> F["Read deterministic match and trust evidence"]
  F --> G["Save jobs worth pursuing"]
  G --> H["Apply on the official employer link"]
  H --> I["Confirm the application yourself"]
  I --> J["Track interviews, offers and outcomes"]
```

Every lifecycle transition is candidate-confirmed. CareerScope records only
explicit candidate actions or verified permitted provider events.

## Quick start

Requires Node 24 or newer, Docker and npm.

```sh
npm ci
npm run setup:local   # creates a private, ignored .env; never overwrites one
npm run services      # local PostgreSQL and Redis
npm run db:migrate
npm run build
npm start             # API, publisher, worker, files worker and web
```

Open [the local web app](http://localhost:5280). The API listens on port 5390;
the browser uses the web app's same-origin API rewrite. The generated local configuration
keeps registration and email OTP disabled and selects local test access. It does not
configure a live provider. Never commit `.env` or credentials.

## Scripts

| Script                                                                        | Purpose                                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------- |
| `npm run build` / `build:core`                                                | Full build / TypeScript project build only              |
| `npm start`                                                                   | Run all processes; `start:api`, `start:web` etc. singly |
| `npm run format:check` / `format`                                             | Prettier check / write                                  |
| `npm run lint`, `npm run typecheck`                                           | ESLint and TypeScript checks                            |
| `npm test`, `npm run test:domain`                                             | Unit tests                                              |
| `npm run test:integration`                                                    | Service-backed integration tests                        |
| `npm run test:ui`, `test:visual`                                              | Browser and visual checks against a local build         |
| `npm run test:queue-runtime`, `test:database-recovery`, `test:crash-recovery` | Recovery checks                                         |
| `npm run test:performance`, `test:soak`, `test:full-disk`                     | Load and resilience checks                              |
| `npm run privacy:check`, `security:check`                                     | Privacy scan and dependency audit                       |
| `npm run check`                                                               | Full local gate (below); run before every push          |
| `npm run gates:test`                                                          | Node/deploy policy tests plus `check`; what CI runs     |
| `npm run db:generate`, `db:migrate`                                           | Generate and apply Drizzle migrations                   |
| `npm run services`, `services:queue`                                          | Start local Docker dependencies                         |
| `npm run traceability:check`, `npm run sbom`                                  | Requirement traceability gate / dependency inventory    |
| `npm run release:matrix`, `release:blockers`                                  | Deterministic feature-matrix and blocker reports        |
| `npm run release:gate`, `release:final-report`                                | Fail-closed release gate / readiness report             |

`npm run check` runs line-ending, privacy, secret, localization and
scheduled-check guards, the Stage 01 file audit, architecture and traceability
checks, then formatting, lint, type checks and unit tests.
The separate service-backed suites require isolated PostgreSQL and Redis.
The browser suite requires a built, running web app; the
[CI and local verification guide](docs/operations/CI-CD.md) lists the setup and coverage.

`eol:check` inspects tracked files, so it cannot pass in a repository with no
commits or nothing staged. Git hooks (husky) are installed by `npm install`:
pre-commit runs lint-staged (Prettier and ESLint on staged files) and commit-msg
enforces Conventional Commits through commitlint.

Service-backed and browser checks need the local services and browser
dependencies. Report them as not executed when those are unavailable.

## Layout

| Path           | Contents                                                      |
| -------------- | ------------------------------------------------------------- |
| `apps/api`     | Fastify HTTP API                                              |
| `apps/web`     | Next.js web client                                            |
| `apps/workers` | Publisher, search and file workers                            |
| `packages/*`   | Shared domain code: core, shared, providers, matching, resume |
| `migrations/`  | Drizzle SQL migrations                                        |
| `scripts/`     | Build, check and test tooling                                 |
| `infra/`       | Docker, Caddy and host deployment scripts                     |
| `docs/`        | Product, architecture, security and operations documentation  |

## Documentation

Start at [docs/README.md](docs/README.md). See also
[PRODUCTION-CHECKLIST](docs/PRODUCTION-CHECKLIST.md),
[ARCHITECTURE](docs/ARCHITECTURE.md), [API-SURFACE](docs/API-SURFACE.md),
[SECURITY](docs/SECURITY.md),
[ENV-REQUIREMENTS](docs/operations/ENV-REQUIREMENTS.md) and
[BLOCKERS](docs/BLOCKERS.md). Contributor and agent conventions are in
[AGENTS.md](AGENTS.md).

## Deployment

Deployment is manual and guarded; see
[docs/operations/DEPLOYMENT.md](docs/operations/DEPLOYMENT.md).

## Branches

Only `main` and `develop` exist. Work happens directly on `develop`; `main`
is production/deployment only and syncs only ready, green work.

## License

Proprietary, all rights reserved. See [LICENSE](LICENSE). Viewing this
repository grants no right to use the software.

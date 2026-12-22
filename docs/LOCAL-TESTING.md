# CareerScope — Windows Local Test Pack

For testing on your own Windows machine before approving. No real secrets needed:
local setup generates its own dummy passwords. Registration stays disabled;
you sign in with the built-in local test accounts.

## 1. Prerequisites

| Tool           | Version                                                                                 | Check                                           |
| -------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Node.js        | **24 or newer** (`.nvmrc` = 24)                                                         | `node --version`                                |
| npm            | bundled with Node (**npm is the package manager — not pnpm/yarn**; `package-lock.json`) | `npm --version`                                 |
| Git            | any recent                                                                              | `git --version`                                 |
| Docker Desktop | recent, WSL2 backend, running                                                           | `docker --version` and `docker compose version` |

Install Node 24 LTS from nodejs.org if needed. No Docker? See §7 alternatives.

## 2. Clone and install (PowerShell)

```powershell
git clone https://github.com/varunjakkampudi-tech/careerscope.git
cd careerscope
git checkout develop
npm ci
```

Expected: install completes with no errors. First run takes a few minutes.

## 3. Local env (safe dummy, generated for you)

```powershell
npm run setup:local
```

- Creates a private, git-ignored `.env` with **generated local-only passwords**
  for Postgres/Redis and a local HMAC secret. Never overwrites an existing `.env`.
- Key values it sets: `APP_ORIGIN=http://localhost:5280`,
  `REGISTRATION_ENABLED=false`, `EMAIL_OTP_ENABLED=false`,
  `TEST_ACCESS_MODE=local`, `RESEND_API_KEY=` (empty — no email is sent locally).
- Do **not** paste real/production secrets into this file for local testing.
  Never commit `.env`.

## 4. Start database + Redis, migrate, build, run

```powershell
npm run services      # Docker: Postgres 17 + 2x Redis, waits until healthy
npm run db:migrate    # apply migrations
npm run build         # build packages, API, workers, web
npm start             # API + publisher + worker + files worker + web together
```

Ports (all loopback only):

| Service                   | URL / port            |
| ------------------------- | --------------------- |
| Web app                   | http://localhost:5280 |
| API                       | http://127.0.0.1:5390 |
| PostgreSQL (Docker)       | 127.0.0.1:55433       |
| Redis rate-limit (Docker) | 127.0.0.1:56479       |
| Redis queue (Docker)      | 127.0.0.1:56480       |

Expected: terminal shows api/publisher/worker/files/web starting; opening
http://localhost:5280 shows the CareerScope public landing in the
**Clean Light Navy** theme; sign-in is at http://localhost:5280/sign-in
(deep navy sidebar once signed in, white canvas).
Stop everything with `Ctrl+C`. Stop Docker services with:

```powershell
docker compose --env-file .env -f infra/docker/compose.canonical.yml down
```

(Add `-v` only if you want to delete local test data completely.)

Faster dev loop (optional, two terminals): `npm run build:core`, then
`npm run start:api`, and `npm run dev --workspace @careerscope/web`.

## 5. Test accounts and sign-in

- **Registration is disabled** (legal gate) — there is no working sign-up;
  that is expected, not a bug. `REGISTRATION_ENABLED=false` in `.env`.
- With `TEST_ACCESS_MODE=local`, the sign-in screen (`/sign-in`) offers the built-in
  **local test accounts** (candidate and admin) — select one, no password/OTP.
  Test access only works from loopback and never in production.
- Email OTP is off locally (`EMAIL_OTP_ENABLED=false`), so no mail is sent.

## 6. Flows checklist (tick each)

Sign in as the **candidate** test account first.

- [ ] **Sign-in screen**: Clean Light Navy, no registration form offered,
      test-account sign-in works, lands on dashboard.
- [ ] **Dashboard** (`/dashboard`): private-workspace hero copy, stat/empty
      states honest (no fake numbers), sidebar navy with readable wordmark,
      active nav highlighted.
- [ ] **Jobs** (`/jobs`): list/empty state renders; filters/search controls
      respond; no crash without provider keys (sources fail closed).
- [ ] **Saved / Applications** (`/saved`, `/applications`): empty states
      clear; save/track actions respond if jobs exist.
- [ ] **Resume** (`/resume`): upload a sample PDF and a DOCX; PDF preview and
      DOCX extracted-text preview open; quality diagnostics show; corrections
      can be edited/saved. Try a broken/empty file — error is clear, no crash.
- [ ] **Matching / Preparation / Career resources**: pages render, empty
      states honest, no fake AI claims.
- [ ] **Settings** (`/settings`): notification preferences per kind/channel,
      quiet hours, digest; email-channel controls disabled until email
      verified (expected for test account); theme toggle light/dark — dark
      settings buttons readable (contrast fix); sign-out works.
- [ ] **Language**: switch English → Telugu → Hindi in settings; UI text,
      dates and empty states change; `<html lang>` follows; switch back.
      Note any wrong/awkward Telugu or Hindi wording for the review pack.
- [ ] **Responsive**: narrow the browser to ~360px and 320px — no horizontal
      scroll, sidebar collapses, buttons tappable.
- [ ] **Keyboard**: Tab through sign-in and settings — visible focus,
      logical order, Enter/Space activate.
- [ ] Sign out, sign in as **admin** test account: admin areas reachable,
      candidate-only actions restricted as expected.
- [ ] **Registration check**: no sign-up path works (UI or direct URL) —
      disabled everywhere until legal approval.

Optional automated checks (same machine):

```powershell
npm test              # unit tests
npm run test:domain   # matching/providers/resume domain tests
npm run check         # full local gate (format, lint, typecheck, unit, audits)
```

## 7. No Docker alternatives

Docker Desktop is the supported path (`npm run services`). If unavailable:

- Install PostgreSQL 17 and Redis 7 natively (or via WSL2), create database
  `careerscope` + user `careerscope`, then edit `.env` so `DATABASE_URL`,
  `REDIS_URL`, `QUEUE_REDIS_URL` point at your instances/ports, and skip
  `npm run services`. Everything else is identical.
- Queue Redis must be a **separate** instance/database from rate-limit Redis.

## 8. Windows troubleshooting

- **`npm ci` fails / node-gyp errors**: confirm Node 24 (`node --version`);
  delete `node_modules` and retry; run PowerShell as normal user (not admin).
- **Port already in use (5280/5390/55433/56479/56480)**: find the owner with
  `netstat -ano | findstr :5280`, stop that process, or stop old Docker
  containers (`docker ps`). Do not change app ports casually — `APP_ORIGIN`
  and test access expect 5280.
- **`setup:local` says file exists**: it never overwrites. To regenerate,
  stop services, delete `.env`, run it again — but then Docker volumes hold
  old passwords; also run compose `down -v` to reset local data.
- **Docker services unhealthy**: ensure Docker Desktop is running (WSL2),
  then `docker compose --env-file .env -f infra/docker/compose.canonical.yml ps`
  and `... logs`. First pull of Postgres/Redis images needs internet.
- **DB connection refused on migrate**: services not up yet — re-run
  `npm run services` (it waits for health), then `npm run db:migrate`.
- **Line endings**: repo enforces LF (`.gitattributes`); if git warns, set
  `git config core.autocrlf false` in this clone.
- **Long paths**: clone to a short path like `C:\dev\careerscope`.
- **Antivirus slow install**: exclude the clone folder from real-time scanning
  if `npm ci`/build is extremely slow.
- **Blank page / API errors**: confirm API terminal is running on 5390 and
  you opened `http://localhost:5280` (not 127.0.0.1 — test access/origin
  expect localhost).

## 9. Report back

Note pass/fail per checklist item, exact error text/screenshot for failures,
and any Telugu/Hindi wording issues. Nothing here needs production secrets,
spending, or registration to be enabled.

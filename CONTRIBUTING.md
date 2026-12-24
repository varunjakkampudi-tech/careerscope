# Contributing to CareerScope

CareerScope is proprietary software (see [LICENSE](LICENSE)). Viewing this
repository does not grant a licence to use, copy or modify the code.
Contributions are accepted only from invited collaborators, or with prior
written permission from the copyright holder. If you are not an invited
collaborator, please open a GitHub issue to discuss a bug or idea instead of
sending code.

## Ground rules

These product rules are not negotiable in any change:

- **Candidate control.** No automatic applications. Every application
  lifecycle transition is explicitly confirmed by the candidate.
- **No fabricated data.** Unknown provider data is shown as unknown, never
  guessed. No invented employer events, contacts or metrics.
- **Registration stays disabled** until owner self-approved legal text (B-03) and
  public URLs exist.
- **Photos are owner-only.** Profile photos are never exposed to recruiters
  or other candidates.
- **Recruiter access is restricted** and must stay behind its existing
  authorisation boundaries.
- **No secrets.** Never commit `.env` files, credentials, tokens or personal
  data. See [SECURITY.md](SECURITY.md).

## Branches

Only two branches exist: `main` and `develop`.

- Work directly on `develop`. Do not create feature or other branches.
- `main` is production/deployment only. Sync `develop` to `main` only when
  the work is ready and checks are green, then verify checks on `main`.
  Always deploy from `main`.

## Local setup

Use Node 24 or newer.

```sh
npm ci
npm run setup:local   # creates a private local .env; never overwrites
npm run services      # local PostgreSQL and Redis
npm run db:migrate
npm run build
npm start
```

See [AGENTS.md](AGENTS.md) for the full command list and repository layout,
and [docs/README.md](docs/README.md) for product, architecture, security and
operations documentation.

## Making a change

1. Read the relevant docs first — start at [docs/README.md](docs/README.md),
   especially [docs/PRODUCTION-CHECKLIST.md](docs/PRODUCTION-CHECKLIST.md)
   and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
2. Keep the change small and focused. Do not refactor unrelated code, edit
   applied migrations in `migrations/`, or change repository settings.
3. Add or update tests with every behaviour change, and keep docs in step
   with code in the same change.
4. Run the checks before asking for review:

   ```sh
   npm run format:check
   npm run lint
   npm run typecheck
   npm test
   npm run test:domain
   ```

   `npm run gates:test` runs the aggregate gate CI runs.

5. Use [Conventional Commits](https://www.conventionalcommits.org/)
   (`feat:`, `fix:`, `docs:`, `test:`, `chore:` …), enforced by commitlint.

## Pull requests

- Target `develop`, never `main` directly.
- Fill in the pull request template: what changed, why, how it was tested,
  and any checklist or documentation updates.
- Do not deploy, change repository settings, or call paid providers without
  explicit owner approval.
- A green CI run is required; fix pipeline failures promptly rather than
  bypassing checks.

## Reporting bugs and requesting features

Use the GitHub issue templates. For anything security-sensitive, do **not**
open a public issue — follow [SECURITY.md](SECURITY.md) instead. For general
help, see [SUPPORT.md](SUPPORT.md). Please follow the
[Code of Conduct](CODE_OF_CONDUCT.md) in all project spaces.

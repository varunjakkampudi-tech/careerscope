# Server deploy runbook — one-step ready (item 4.02, blocker B-05)

Status: READY TO EXECUTE for the exact candidate. Corrected 2026-12-23:
the earlier "no server exists / hosting spend" wording is superseded —
CareerScope runs in isolation on the shared Oracle VM behind Caddy and was
live-verified 2026-12-22 (apex HTTPS 200, `/api/health` ok, www redirects
to apex, registration closed) on an earlier revision. Blocker B-05 now gates
deploying the exact candidate to that VM and recording the live proofs
(smoke, host-volume encryption, legacy backfill, rollback), not buying a
server. The old VPS expired 2026-11-18 and was not renewed; that is history.
Full procedure: `docs/operations/DEPLOYMENT.md`, `HOSTINGER.md`,
`ROLLBACK.md`, `ENV-REQUIREMENTS.md`. This pack is the exact sequence +
4.02 evidence steps. Prepared 2026-12-18.

## Preconditions

- [ ] Isolated VM slot and DNS for `careerscope.tech` confirmed as live
      (2026-12-22 verification above); deploy access ready (values in
      owner's private notes, never in repo). No new hosting purchase.
- [ ] Exact revision chosen from `main` with green CI recorded (SHA + run)
- [ ] Production env values ready per `ENV-REQUIREMENTS.md`: public HTTPS
      `APP_ORIGIN`, Resend key/sender, OTP secret, legal URLs/versions
      (only if owner legal self-approval B-03 is done; licensed counsel optional, not a gate), webhook URLs; host-generated secret files
      created on host by `deploy.sh` — never committed

## Sequence (operator-run, from DEPLOYMENT.md)

1. `git archive` from committed revision (never dirty tree) → `ship.sh`
   (preserves host `infra/.env`, records revision).
2. `provision-host.sh` on fresh host (idempotent, installs Docker).
3. `build-images.sh` (revision-labelled images) → `apply-migrations.sh`.
4. `deploy.sh` brings stack up (Caddy TLS, API, web, workers, Postgres,
   Redis); secrets generated on host.
5. Verify: `check-provenance.sh`, `check-host-firewall.sh`,
   `check-live-origin.sh` (staging smoke, existing test identity),
   `scan-images.sh`, `setup-monitoring.sh` + `check-monitoring.sh`.
6. Backup taken and restore path confirmed (`docs/operations/ROLLBACK.md`
   for rollback: previous revision archive + redeploy; DB migration
   reversibility noted per migration).

## Item 4.02 evidence (deploy-time, both required)

1. Legacy parsed-text backfill on real host:
   `npm run db:backfill-parsed-text`
   (`scripts/jobs/backfill-parsed-text-encryption.ts` — batched
   `FOR UPDATE SKIP LOCKED`, idempotent, fail-closed without configured
   storage, round-trip-verifies envelope before clearing plaintext,
   counts-only logging; integration-tested in CI). Record counts output.
2. Host-volume encryption proof: `infra/checks/check-volume-encryption.sh`
   must pass — data paths on LUKS or filesystem-encrypted volumes. Record
   output. If host lacks encrypted volume, provision one before data lands;
   do not waive.

## After evidence

- [ ] Record SHA, CI run, check outputs, backfill counts in checkpoint
- [ ] Promote 4.02 in traceability; update counts
- [ ] Registration still gated separately by counsel pack (2.05) — deploy
      alone does not enable it

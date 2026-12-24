# Operations — Rollback

Rolling back means returning the running system to a previously known-good
revision. It is a redeploy of an older commit, not a restore from backup —
**there is no application backup on this host.**

---

## Before anything

Establish what is actually running:

```bash
ssh -i <DEPLOY_KEY> <DEPLOY_USER>@<DEPLOY_HOST> \
  "bash /opt/careerscope/infra/checks/check-provenance.sh"
```

Record that SHA. It is what you are rolling back _from_, and it is what you roll
forward to if the rollback makes things worse.

---

## Rolling back application code

Images are labelled with their source revision, so a previous image may still be
on the host:

```bash
docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}'
docker image inspect careerscope:<sha12> --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'
```

If the previous image is gone, rebuild from the older commit using the normal
[deployment](DEPLOYMENT.md) procedure with the older SHA. That is the reliable
path and should be the default.

```bash
bash host/maintenance.sh enable "Rolling back" "about 10 minutes"
# deploy the older SHA exactly as in DEPLOYMENT.md
bash checks/check-provenance.sh <older-sha>
bash host/maintenance.sh disable
```

**Do not** run `docker system prune -a`. It deletes the older images that make a
fast rollback possible.

---

## Rolling back the database

This is the hard case, and honesty matters more than procedure here.

Migrations are forward-only. There are no down migrations. If a deployment
applied a migration and you roll the code back past it, the schema is ahead of
the code.

| Situation                                                          | Action                                                                  |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Migration was additive (new table, new nullable column, new index) | Old code ignores it. Roll the code back and leave the schema alone.     |
| Migration was destructive or changed a constraint                  | There is no automated path. Stop and assess before doing anything else. |

Take a snapshot **before** attempting any schema surgery:

```bash
umask 077
docker exec careerscope-postgres-1 pg_dump -U careerscope careerscope \
  > /opt/careerscope/rollback-$(date +%s).sql
```

The `umask 077` makes the dump readable only by its owner (mode 0600).

That file contains personal data in plaintext, including resume text (see
[DATA-CLASSIFICATION](../security/DATA-CLASSIFICATION.md)). Encrypt it, or delete it
once you no longer need it, and do not copy it off the host unencrypted.

That file lives on the same host as the database it protects. It survives a bad
migration. It does **not** survive losing the machine. It is not disaster
recovery.

---

## If the stack will not come up

1. **Check provenance and logs first.**

   ```bash
   docker compose --env-file /opt/careerscope/infra/.env -f /opt/careerscope/infra/docker/compose.production.yml ps
   docker compose --env-file /opt/careerscope/infra/.env -f /opt/careerscope/infra/docker/compose.production.yml logs --tail 50 api
   ```

2. **502 on every request, containers healthy.** This is the orphaned network
   namespace, not an application fault. The network anchor was replaced without
   a full stack recreation.

   ```bash
   bash /opt/careerscope/infra/host/restart-stack.sh
   ```

3. **Postgres refuses the password.** `infra/.env` was lost or regenerated
   against the existing volume. The password in the file must match the one the
   volume was initialised with. If the file is gone, the value can sometimes be
   recovered from a still-running container's environment:

   ```bash
   docker inspect careerscope-api-1 --format '{{range .Config.Env}}{{println .}}{{end}}' | grep DATABASE_URL
   ```

   Do not delete the volume to "fix" this. That destroys all data.

4. **Last resort.**
   ```bash
   docker compose --env-file /opt/careerscope/infra/.env -f /opt/careerscope/infra/docker/compose.production.yml up -d --force-recreate
   ```

---

## Verifying a rollback

Do not declare it done on a 200 from the home page.

```bash
bash checks/check-provenance.sh <target-sha>     # 4/4 agreement
bash checks/check-host-firewall.sh               # 14/14
curl -sS https://careerscope.tech/api/health
bash checks/check-live-origin.sh                 # cookie, CSRF, proxy headers
PURGE_EMAIL_DOMAIN=<verification-domain> bash host/purge-verification-accounts.sh  # clean up the throwaway account
```

---

## Checking compatibility before a rollback

Before rolling code back across a migration, run the compatibility
checker with the running (`--from-*`) and target (`--to-*`) version and
migration, classifying every migration the rollback crosses:

```bash
npm run release:rollback-check -- --from-version 3.1.0 --to-version 3.0.0 \
  --from-migration 0028 --to-migration 0027 \
  --migrations-dir migrations
```

Same migration on both sides: compatible. Additive migrations only:
compatible with a schema-ahead warning — leave the schema alone.
Destructive, constraint-changing, unknown or unclassified migrations
crossed: **BLOCKED** (exit 1) — stop and assess, as in the table above.
A target ahead of the running release is a roll-forward, not a
rollback, and is refused. The checker only reports; it creates nothing
and runs no network, Docker or SSH command. With `--migrations-dir`,
each crossed migration's class is derived from its SQL file by a
conservative statement classifier (worst statement wins; unrecognised
statements are unknown, never guessed additive), and an
operator-supplied `--migration-class` that disagrees with the SQL is
BLOCKED as a misclassification. Without it, classes are
operator-supplied and unverified. No live
rollback has been exercised and there is no running server today, so
this remains a documented, locally checked procedure. See
[RELEASE](RELEASE.md) for the full command reference.

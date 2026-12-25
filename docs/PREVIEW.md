# Frontend preview (GitHub Pages)

This is a static frontend preview only. It is not the production site:
[careerscope.tech](https://careerscope.tech/) is served by the isolated VM
deployment behind Caddy (live-verified 2026-12-22 on an earlier revision:
apex HTTPS 200, `/api/health` ok, www redirects to apex, registration
closed; see [BLOCKERS](BLOCKERS.md) B-05). Deploying the exact current
candidate with live proofs remains open, so the live site is not release
evidence for the current head.

- Static export of `apps/web` only. No secrets, no backend and no data
  collection.
- Registration is closed everywhere. Sign-in is unavailable on this static
  preview; the live site serves sign-in at `/sign-in` for existing accounts
  while registration stays closed.
- Changes cannot be saved here ("Changes cannot be saved while registration
  is closed.").

Build locally: `npm run build:preview --workspace @careerscope/web`
(output in `apps/web/out/`, base path `/careerscope`).
`.github/workflows/pages.yml` publishes this preview to GitHub Pages on
`develop` pushes.

## Historical custom-domain DNS (superseded — do not re-apply)

The records below pointed the apex at GitHub Pages before the VM deployment
took over the domain. They are kept only as history; re-applying them would
take the live site off the VM. Preserve the mail records untouched: apex MX
(Hostinger), apex SPF TXT, `resend._domainkey` DKIM TXT, `send` MX/TXT and
`_dmarc` TXT.

- Former apex `A` records: 185.199.108.153, 185.199.109.153,
  185.199.110.153, 185.199.111.153
- Former `www` `CNAME` pointed at the GitHub Pages host; www now redirects
  to the apex on the live deployment.

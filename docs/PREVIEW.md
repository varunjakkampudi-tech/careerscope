# Frontend preview (GitHub Pages)

Live preview: https://careerscope.tech/ (GitHub Pages custom domain; fallback https://varunjakkampudi-tech.github.io/careerscope/)

- Static export of `apps/web` only. No backend, no secrets, no data collection.
- Registration and sign-in are disabled in preview; screens show real empty states.
- Writes are refused locally ("Preview only: changes are not saved").
- Backend goes on the VPS once all projects are 100% deployment-ready; then
  frontend + backend move to the domain and repositories are made private.

Build locally: `npm run build:preview --workspace @careerscope/web`
(output in `apps/web/out/`, base path `/careerscope`).

## Custom domain DNS (Hostinger)

- Apex `A` records: 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153
- `www` `CNAME`: varunjakkampudi-tech.github.io
- Preserve untouched: apex MX (Hostinger), apex SPF TXT, `resend._domainkey`
  DKIM TXT, `send` MX/TXT, `_dmarc` TXT.
- GitHub repo Settings -> Pages: source GitHub Actions, custom domain
  careerscope.tech, enforce HTTPS once the certificate is issued.

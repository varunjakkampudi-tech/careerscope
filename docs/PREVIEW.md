# Frontend preview (GitHub Pages)

Live preview: https://varunjakkampudi-tech.github.io/careerscope/

- Static export of `apps/web` only. No backend, no secrets, no data collection.
- Registration and sign-in are disabled in preview; screens show real empty states.
- Writes are refused locally ("Preview only: changes are not saved").
- Backend goes on the VPS once all projects are 100% deployment-ready; then
  frontend + backend move to the domain and repositories are made private.

Build locally: `npm run build:preview --workspace @careerscope/web`
(output in `apps/web/out/`, base path `/careerscope`).

# Web app and hosting

## Stack

- **React 19 + TypeScript + Vite 7** for the SPA (`apps/web/src`).
- **One Cloudflare Worker** (`apps/web/worker/index.ts`, Hono) serves both the API and the
  static assets (Workers static assets, `run_worker_first: true` so the gate sees every request).
  Built and run with `@cloudflare/vite-plugin`, so `pnpm dev` runs the real Worker runtime
  (workerd) with local D1/R2.
- **D1** (`fieldpick`) for leagues, users, memberships, season versions and schedules
  (`apps/web/migrations`). **R2** (`fieldpick-files`) for exports and logs.
- **Hosting:** fieldpick.com and www.fieldpick.com are Worker custom domains (Cloudflare DNS).

## Access

An interim **shared password gate**: `POST /login` checks the `SITE_PASSWORD` secret and sets
an HttpOnly cookie holding a SHA-256 of the password. Changing the secret logs everyone out.
`/api/health` and the logo are public. Per-user sign-in (Google + magic link) and league roles
come with multi-tenancy (plan.md, phase 7). The tables already exist.

```bash
wrangler secret put SITE_PASSWORD      # production
echo 'SITE_PASSWORD=pw1,pw2' > apps/web/.dev.vars   # local (gitignored); comma-separated = several accepted passwords
```

## Solving in the browser

- `src/solver.worker.ts` is a Web Worker that loads HiGHS WASM (`highs/runtime?url`) and runs
  `solveGroup` for one job.
- `src/orchestrate.ts` wraps `runParallel` with a Web Worker pool (default
  `hardwareConcurrency − 1`, max 8). Each job gets a fresh worker, so cancelling is
  `terminate()`.

## Views

| Tab | What it shows |
|---|---|
| Field grid | fields × time for each Sunday. Dashed blocks are open slots (the league's allocation), solid blocks are games, red outlines are rule problems. Click a team to focus it. |
| Table | spreadsheet view: sortable and filterable, flags problem rows, **Download CSV** (SportsConnect columns). Replaces publishing to a Google Sheet. |
| Field balance | team × field heatmap against fair-share bands, plus home/away. |
| Issues | bent links/pins (elastic), validator violations, accepted overlaps. |
| Fields | field cards: size, infield, quality, slots per division. |

The left panel is the constraint board: rule toggles, preference weights, solver time, race
width and worker count, the solve plan (merge/split groups), shared-coach links (enforce or
accept the overlap), and pins (request vs workaround). Bent items turn red after a solve.

## Logo

`public/foam-finger.svg`: a green foam pointing hand (it's a *picker*). The favicon set (`favicon.svg/.ico`, PNGs, `apple-touch-icon.png`, `site.webmanifest`) is a white hand on a green tile, built to read at 16–32 px. The 16 px ICO layer drops the finger lines.

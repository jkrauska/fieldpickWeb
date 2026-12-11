# Web app and hosting

## Stack

- **React 19 + TypeScript + Vite 7** for the SPA (`apps/web/src`).
- **One Cloudflare Worker** (`apps/web/worker/index.ts`, Hono) serves both the API and the
  static assets (Workers static assets, `run_worker_first: true` so the gate sees every request).
  Built and run with `@cloudflare/vite-plugin`, so `pnpm dev` runs the real Worker runtime
  (workerd) with local D1/R2.
- **D1** (`fieldpick`, `apps/web/migrations`): saved runs (`0002`) and saved seasons (`0003`), plus
  the multi-tenant tables from `0001` (leagues, users, memberships, season versions), which are
  unused until per-user sign-in. **R2** (`fieldpick-files`) holds the payloads: runs, seasons and
  the group cache.
- **Hosting:** fieldpick.com and www.fieldpick.com are Worker custom domains (Cloudflare DNS).

## Access

An interim **shared password gate** with two roles: `POST /login` checks the password against
`SITE_PASSWORD` (editor) and `VIEWER_PASSWORD` (viewer) and sets an HttpOnly cookie holding a SHA-256 of
the role and secret. Changing the secret logs everyone out.
`/api/health` and the logo are public. Per-user sign-in (Google + magic link) and league roles
come with multi-tenancy (plan.md, phase 7). The tables already exist.

```bash
wrangler secret put SITE_PASSWORD      # production
printf 'SITE_PASSWORD=pw1,pw2\nVIEWER_PASSWORD=pw3\n' > apps/web/.dev.vars   # local (gitignored); comma-separated lists
```

### Seasons

`src/seasons.ts` lists the seasons the app can open (lazy-loaded fixtures). The header's season menu
switches seasons; the choice is kept in `?season=` and localStorage. Saved runs are per season.
A season with a `published` schedule (Spring 2025) also offers **📋 Published schedule** in the
runs menu, shown as a single pseudo-group so every view and the validator can score it.

**＋ New season** (editors; `src/NewSeason.tsx`, `core/builder.ts` `cloneSeason`) starts a season
from any listed one:
- It keeps the fields, availability pattern, division rules and solve plan.
- It moves every date by whole weeks to the new week-1 start, so weekdays never change. It defaults to
  one year on (52 weeks).
- It prefills the moved blackouts, to be edited for this year's holidays.
- Team counts and games per team are set per division, with a live capacity check (games needed
  against slots).
- Team codes are regenerated (`Majors_01…`). Coach links and team pins start empty, since they name
  last year's teams; boxes can keep them.

The result is stored at `R2 seasons/<id>.json` with a row in D1 `saved_seasons`, and is listed in the season
menu with ✎. Editing slots and fields on a grid is next (plan.md).

### Roles

| Password secret | Role | Can |
|---|---|---|
| `SITE_PASSWORD` | editor | solve, change constraints, save and delete runs, write the cache |
| `VIEWER_PASSWORD` | viewer | browse saved runs: every view and the CSV download. The UI shows **👁 View only**, hides Solve, and greys out the constraint panel |

Both secrets take comma-separated lists. `GET /api/session` returns the role. Every write
endpoint checks it server-side (403 for viewers).

### Divisions: one chip, one toggle bar

`src/Div.tsx` draws every division the same way: a `DivChip` with its colour and short code, and the full name on hover. Teams use `TeamChip`, which has the division's light tint. The chip row at the top right (`DivToggles`) shows and hides divisions in **every** view (Field grid, Table and its CSV, Season map, Field balance). Click toggles one; ⌥-click or double-click shows only that one; **all** resets.

**Field balance** is a single scrolling grid of every shown division. Field columns are grouped by which divisions use them (division order), with a chip band over each group. Each division has a grey header row of fair-share bands, team rows below it, and sticky field headers.

### Season map tab

Every constraint, drawn where it applies (`src/SeasonMap.tsx`):

- **Capacity:** for each division, games needed (teams × games ÷ 2) against usable slots, split into slots only that division may use (solid) and shared ones (light). *Exact fit* means every handed-out slot must be used. *Short!* means even a perfect schedule can't fit, counting that a team plays at most once a date. Clicking a division highlights its slots in the grid.
- **Field availability:** fields × dates. Each block is one start time, coloured by the divisions allowed (hatched = any). Blackout dates are striped.
- **Shared coaches:** division columns in solve order, boxed by solve group. Solid = enforced, dashed = relaxed, red = bent in the last solve, arrow = makes the later group wait. Editors click a line to relax or enforce it.
- **Pins:** cards by date (request = green edge, workaround = amber edge, hidden unless asked for). Off = faded, bent = red. Editors click to switch them on or off.

## Saving results (R2 + D1)

- **Group cache:** when a group is solved to *proven optimal*, its result goes to
  `R2 cache/groups/<sha256>.json`. The key hashes everything that can change that group
  (its divisions, teams, eligible slots, fields, the links/pins touching it, games fixed by
  earlier groups, options, `MODEL_VERSION`). The next solve with the same inputs is
  instant, and the progress chip says "cached". Time-limited results are never cached,
  since another run could beat them.
- **Saved runs:** every completed solve is saved. The full payload (season config as edited,
  options, groups, games) goes to `R2 runs/<season>/<id>.json` and a summary row to D1
  `runs` (migration `0002_runs.sql`). The app opens on the latest run, so nobody waits for
  a solve. The **Saved runs** menu loads older ones, and editors can delete them.

| Endpoint | Role |
|---|---|
| `GET /api/session` | any |
| `GET /api/cache/:key`, `PUT` (optimal only) | any / editor |
| `GET /api/runs?season=`, `GET /api/runs/:id` | any |
| `POST /api/runs`, `DELETE /api/runs/:id` | editor |
| `GET /api/seasons`, `GET /api/seasons/:id` | any |
| `PUT /api/seasons/:id` (validated with the zod schema), `DELETE` | editor |

## Solving in the browser

- `src/solver.worker.ts` is a Web Worker that loads HiGHS WASM (`highs/runtime?url`) and runs
  `solveGroup` for one job.
- `src/orchestrate.ts` wraps `runParallel` with a Web Worker pool (default
  `hardwareConcurrency − 1`, max 8). Each job gets a fresh worker, so cancelling is
  `terminate()`.

## Views

| Tab | What it shows |
|---|---|
| Field grid | fields × time for each date (day buttons grouped by week). Dashed blocks are open slots (the league's allocation), solid blocks are games, red outlines are rule problems. Click a team to focus it. |
| Table | spreadsheet view: sortable and filterable, flags problem rows, **Download CSV** (SportsConnect columns). Replaces publishing to a Google Sheet. |
| Season map | every constraint where it applies (see above). |
| Field balance | team × field heatmap against fair-share bands, plus home/away. |
| Issues | bent links/pins (elastic), validator violations, accepted overlaps. |
| Fields | field cards: size, infield, quality, slots per division. |

The left panel is the constraint board: rule toggles, preference weights, solver time, race
width and worker count, the solve plan (merge/split groups), shared-coach links (enforce or
accept the overlap), and pins (request vs workaround). Bent items turn red after a solve.

## Logo

`design/logo-source.jpeg` is the original artwork (2048², a green foam pointing hand: it's a *picker*). `public/logo.png` (512 px tall) and `logo-128.png` are transparent cutouts of it, made by flood-filling the white outside from the corners and trimming. The favicons (`favicon.ico` 16/32/48, `favicon-32.png`, `icon-192/512.png`, `apple-touch-icon.png` on white) are square-padded from the same cutout. Regenerate them with ImageMagick if the artwork changes.

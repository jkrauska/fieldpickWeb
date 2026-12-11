# fieldpickWeb — plan

A browser-first rewrite of **fieldpick**, the San Francisco Little League field-pick
scheduler. It runs the solver in the browser and adds visual tools for fields and
constraints. It will be hosted at **fieldpick.com** (Cloudflare).

Inspirations (read-only references, not dependencies):

| Source | What it gives us |
|---|---|
| `jkrauska/fieldpick` (main @ 9ae5e77, Spring 2023–2025) | Original PuLP/CBC model, spring weekday+weekend rules (3-in-5, 3-in-6, no back-to-back), field ratios, GameChanger/SportsConnect CSV, logo/letter reports |
| `jamesmharvey/fieldpick` (1ce8d71, Fall 2026, unrelated history) | Typed season config (`division_info`, `field_info`, `COACH_CONFLICTS`, `PINS`), multi-division solve groups, 2-phase lexicographic objective, soft field-balance penalties, `checks.py` validator, SportsConnect export + staleness gate, privacy guard, unit tests |

---

## 0. Status (2026-12-11)

Live at fieldpick.com behind the interim password gate (editor and viewer roles).

**Works today**
- Three seasons in the app: **Fall 2026**, **Spring 2026** and **Spring 2025** (the latter with its
  published schedule to compare against). All three solve in the browser or `bench/` with
  **0 validator violations**: Spring 2025 is fully proven optimal, and Spring 2026 has 7 of 9 groups
  proven optimal.
- Model: unordered-pair variables, hard first then elastic diagnosis, polished incumbents, groups
  solved in parallel along a dependency DAG with auto race width. The spring division rules
  (per-week, weeknights, back-to-back, n-in-m days, week 1, every weekend, field limits, game and
  opponent ranges) are shared count rules, used by both the model and the validator.
- Views: field grid, table and CSV, Season map (capacity, availability, coach-link graph, pins),
  Field balance, Issues, Fields. One division chip/toggle system.
- Saved runs (R2 + D1) and a cache of proven-optimal groups, so nobody re-solves the same thing.
- **＋ New season:** clone any season to a new start date (whole-week shift), set team counts and games,
  and see a live capacity check. Saved seasons live on the server.

**Next, in order**
1. **Season editor:** edit availability on a grid (paint division × field × start × weekday, add or
   drop dates), field metadata, division rules, coach links and pins. Then a new season can be fully
   prepared without JSON, ready for **Spring 2027** inputs.
2. **Solve progress UI:** a countdown per group, the "long pole" highlight, Screen Wake Lock and a
   leave-page warning (docs/future.md).
3. **Hand edits:** move/swap games with live validation, lock games, re-solve the rest (§7).
4. **Exports:** SportsConnect CSV round-trip test, GameChanger CSV, per-team pages, iCal.
5. **Remaining spring rules** once James answers docs/questions.md.
6. **Per-user sign-in and multi-tenancy** (phase 7); the tables exist.

Differences from the original plan:
- The season schema lives in `packages/core/src/season.ts` (§3 is the sketch).
- Docs are `docs/web.md`, `solver.md`, `findings.md`, `questions.md` and `future.md`, not
  `decisions.md`.
- There's no `packages/cli` yet: `bench/` and the Node `worker_threads` runner cover it.
- Spring 2024 wasn't imported. Spring 2025 was rebuilt from its published schedule, since its inputs are gone.

---

## 1. Goals

1. **Same or better schedules** than the Python tool, reproducible from one
   season file.
2. **The solver runs in the browser** (a WASM MILP solver in a Web Worker), so you
   don't need Python, CBC, venvs or a server to schedule.
3. **Visual fields:** a map, a metadata editor, and availability and usage heatmaps.
4. **Visual constraint management:** constraints are data you can see, toggle,
   weight and explain, not code edited inside `pulpX.py` files.
5. **Explainable failures:** when a model is infeasible, it says *which*
   constraints are fighting, instead of just "CBC found no solution".
6. **Hand edits with live validation:** drag a game, and every check re-runs instantly.
7. **A spreadsheet/table view in the app** (sortable, filterable, editable) replaces
   publishing to a Google Sheet. Exports: SportsConnect upload CSV, GameChanger CSV,
   per-team HTML/PDF schedules, and iCal.

**Decided:** the app is **multi-tenant from the start**: any league can sign up.
SFLL is the first tenant, and its config is just data, never hard-coded rules.
Every table and object is scoped by `leagueId`, and users have per-league roles
(owner / scheduler / viewer). Auth is app-level (Google sign-in + email magic
link), not Cloudflare Access.

**Decided (interim):** the whole site sits behind a shared password (Cloudflare
secret `SITE_PASSWORD`) until per-user sign-in lands.

**Decided:** storage is **Cloudflare D1** (SQLite: leagues, users, roles, season
versions, schedules, solve runs, audit log) plus **R2** (exports, solver logs,
snapshots, field photos). The browser keeps a local working copy (IndexedDB)
for offline edits and solves, and syncs saved versions to D1.

**Decided:**
- **First real target: Spring 2027.** That means spring weekday/weekend rules
  (3-in-5, 3-in-6, back-to-back, weekday caps) are core from the start.
  Spring 2025 (jkrauska) is the development and regression proxy until the
  Spring 2027 inputs exist. Fall 2026 (james) is the second fixture.
- **Repo:** `~/src/fieldpickWeb`, **public** at `github.com/jkrauska/fieldpickWeb`.
  James is invited as a collaborator, and his Fall 2026 config is used as fixtures
  (team codes only). Because the repo is public, the privacy guard and secret
  scanning run in CI from day 0, and real coach names and contacts live only in
  D1, never in git.
- **Frontend:** React + TypeScript + Vite.

Non-goals for v1: registration and rosters (that's the league-management-system's
job), and payments/billing.

---

## 2. Architecture

```
fieldpick.com (one Cloudflare Worker with static assets)
 ├─ SPA: Vite + TypeScript + React
 │   ├─ Season editor (divisions, teams, fields, slots, constraints)
 │   ├─ Field map + metadata (MapLibre GL + OSM tiles)
 │   ├─ Constraint board (visual builder, hard/soft, weights, "why")
 │   ├─ Schedule views (field×time grid, team view, calendar, heatmaps)
 │   └─ Solver Worker ── model builder (TS) ──► HiGHS (WASM) ──► solution
 │                                            (CPLEX-LP text or direct API)
 ├─ Worker API (Hono), same Worker that serves the SPA assets
 │   ├─ D1 (SQLite): seasons, versions, solve runs, audit log
 │   ├─ R2: exports, solver logs, snapshots
 │   └─ Google Sheets publish (service account secret in Worker env)
 └─ Auth: app-level sessions (Google OAuth + magic link), league-scoped roles
```

**Core principle:** the domain model lives in a framework-free package
(`packages/core`) that is pure TypeScript and runs both in the browser and in
Node/Vitest. The UI, the Worker and the CLI are all thin layers on top of it.

### 2.1 Solver choice (decided: HiGHS WASM)

We use **HiGHS compiled to WASM** (`highs` npm package, MIT). It's
the strongest open-source MILP solver that runs in a browser, generally beats CBC,
reads LP text, and supports time limits.

- It runs in a **Web Worker** so the UI stays responsive, and it streams progress
  (incumbent and gap) back to the UI.
- **Limits:** WASM is single-threaded and capped at about 2–4 GB of memory. The
  Fall 2026 groups (e.g. AA+Majors, 22 teams × ~400 slots × ordered pairs) are
  big, so the model reformulation in §4 is required, not optional.
- **Escape hatch:** a `fieldpick-cli` (Node) runs the *same* model builder
  against native HiGHS (or CBC) for very large solves or overnight runs, then
  uploads the result. It's the same JSON in and out.

---

## 3. Data model: the season file

One versioned JSON document (validated with a Zod schema) replaces `inputs.py`,
`create-calendar.py` and the field matrix CSV:

```ts
Season {
  id, name: "Fall 2026", league: "SFLL",
  dates: { start, end, blackouts[], weekSplits[] },
  fields: Field[],          // id, location, name, lat/lng, size "46/60"|"60/90",
                            // surface, infield, lights, region, notes, permitHolder,
                            // quality: "good"|"ok"|"bad", photos[]
  availability: SlotTemplate[],  // field × weekday × [start,end) × date range,
                                  // + per-date exceptions (permits, closures)
  divisions: Division[],    // id, name, teamCount, gamesPerTeam, gameLength,
                            // allowedFields[], allowedStarts[], solveGroup
  teams: Team[],            // code only (Majors_07), optional display name; no PII
  links: TeamLink[],        // shared coach / sibling / same-family pairs → conflicts
  constraints: Constraint[],// see §5
  pins: Pin[],              // fixed or forbidden (team, date, field/time) with "why"
  solvePlan: string[][],    // e.g. [["Tee Ball"],["Upper Farm","Minors AAA"],…]
}
```

Slots are **derived** from `availability` and `divisions` (the job
`add_time_slots` does today) and are never hand-edited. Edits happen to the
templates and exceptions.

A **Schedule** is a separate document: `{ seasonVersion, games[], solveRunId, edits[] }`.
That keeps "what the inputs were" apart from "what we published", which is what
James's staleness gate is protecting.

---

## 4. Model (rewritten, browser-sized)

The variables today are `x[slot, home, away]` over *all* slots and teams, i.e.
slots × n² binaries per division. Planned changes:

1. **Eligible slots only:** each division only gets slots on fields and at start
   times it may use.
2. **Matchup variables:** `y[slot, pair]` for unordered pairs, plus home/away
   chosen as a separate small balancing step (or `h[pair]` orientation
   variables). This roughly halves the variables and removes the "cannot play
   yourself" constraints entirely.
3. **Optional round-robin decomposition** (benchmark it). Stage A fixes *who
   plays whom which week* with a circle-method template plus a small MILP for
   byes and repeats. Stage B assigns each week's games to slots. Stage B splits
   into independent per-week sub-problems, except where coupling constraints
   (field balance, coach conflicts) span weeks; those go in a light Stage C
   local-search / LNS pass.
4. **Hard vs soft is explicit:** every soft constraint gets a slack variable and a
   weight. Lexicographic tiers work like James's 2-phase solve: solve tier 1,
   lock it within ε, then solve tier 2.
5. **Elastic infeasibility mode:** if the hard model is infeasible, re-solve with
   every *user* constraint made elastic at a large penalty. Report the minimal
   set that had to bend ("AAA_05 Tepper pin vs Coach11 overlap on 10/11"). Use
   HiGHS IIS where it's available.
6. **Cross-division coupling:** keep solve groups (`solvePlan`) and the
   sequential "deconflict against already-scheduled" approach. The UI shows the
   coupling graph (divisions as nodes, coach links as edges) so the groups are
   visible and editable.
7. **Determinism:** fixed seed, stable variable order, and a hash of the model
   saved with every solve run.

---

## 5. Constraint catalog and visual manager

Every rule in both repos becomes a **typed constraint kind** with a parameter
schema. The UI generates its form, its plain-English description and its LP rows
from that one definition.

| Kind | Source | Params |
|---|---|---|
| `oneGamePerSlot` | both | (always on) |
| `gamesPerTeam` (min/max/exact) | both | division, n |
| `homeAwayBalance` | both | maxDiff |
| `faceoffs` (min/max per pair) | both | min, max |
| `everyonePlaysWeek1` | both | |
| `maxGamesPerDay` / `perWeek` / `weekdayPerWeek` | jk | limit |
| `noBackToBack` (+ weekend exception, allowed weeks) | both | |
| `maxNInMDays` (3-in-5, 3-in-6) | jk | n, m |
| `earlyStarts` (min/max per team) | both | before time, min, max |
| `minWeekends`, `playEveryWeekend`, `limitBackToBackWeekends` | jk | |
| `minWeekday` / `maxWeekday` | jk | weekday, n |
| `fieldLimits` (per team at field/group) | both | fields, min, max |
| `fieldBalance` (fair-share ± fudge; hard or soft) | both | fields, fudge, weight |
| `fieldPreference` (good/bad fields in objective) | both | weight |
| `teamConflict` (no overlapping times, + buffer for travel) | james | teamA, teamB, buffer |
| `coachBackToBack` penalty | james | weight |
| `pin` (== / ≤ / ≥ n games for team at date/field/time) | james | |
| `forbid` (team unavailable dates/times) | new | |

**Visual constraint board:**

- Cards grouped by scope (league → division → team), with hard/soft toggles,
  weight sliders, an on/off switch and a "why" note required on every pin.
- A **live impact preview** (the model isn't solved yet): how many slots a
  constraint removes, and which teams it touches. A red badge appears when quick
  counting checks already prove it infeasible (e.g. 9 games needed but 8
  eligible Sundays).
- A **coach-link graph:** teams as nodes, shared coaches as edges, colored by
  division. Clicking an edge edits the conflict.
- After a solve, each card shows its **status:** satisfied, tight (binding), or
  violated (soft), with its penalty contribution.
- **Infeasibility report:** the elastic result highlights the conflicting cards.

---

## 6. Field visualization

- **Map** (MapLibre + OSM, with attribution): pins for each location, clustered
  diamonds per park, and a color for each metadata field (size, infield, quality).
- **Field sheet:** metadata, photos, permit holder, notes, plus
  surface/lights/restroom flags. Edits are versioned.
- **Availability grid:** fields × time-of-day for each weekday, with a date
  scrubber; exceptions are shown as hatched cells.
- **Usage heatmaps after a solve:** team × field game counts (the Analysis tab
  today), field utilization %, and time-of-day spread for each team.
- **Travel view (stretch):** distance between a team's consecutive venues and
  between linked coaches' same-day games.

---

## 7. Schedule views and editing

- A **field × time grid** for each date (the core view), colored by division.
- **Team view:** season list, home/away, fields, rest days.
- **Drag a game to another slot or swap two games** (`swap_rows_by_slot`,
  `team_swap` and `balance_home_away` today). `packages/core/validate` re-runs
  *all* checks on every change, in under 50 ms.
- **Diff** between two schedule versions (what changed since publish).
- **Re-solve with locks:** pin every game you edited by hand, then re-solve the rest.

---

## 8. Tests from the two repos

All fixtures are **team codes only, no PII.** We port James's privacy guard as
a pre-commit hook and a CI check.

1. **Season fixtures:** convert the inputs to `Season` JSON:
   - `fixtures/spring-2024.json`, `spring-2025.json` (jkrauska)
   - `fixtures/fall-2026.json` (james: field matrix, divisions, conflicts, pins)
2. **Golden schedules:** import the *published* schedules (jkrauska
   `sportsConnect.csv`, James's exported season record) as `Schedule` fixtures.
3. **Validator parity tests:** port `checks.py`, `check_three_six` and
   `check_consecutive` into `core/validate`. They must report *no violations* on
   the golden schedules and catch deliberately mutated copies (swap two games →
   expect a specific error).
4. **Constraint unit tests:** one tiny hand-built model per constraint kind
   (James's `examples/small_solve.py` style, 4 teams). Solve it with HiGHS and
   assert the property holds, and that flipping a parameter makes it infeasible
   when it should.
5. **Model parity:** for a small division, build the model the PuLP way (from
   the Python repo) and our way. Compare optimal objective values (Python runs
   in a CI job only).
6. **Regression solves:** Fall 2026 per solve group with a time limit. The
   result must pass the validator, and its objective must be ≤ the stored
   baseline (it's allowed to improve).
7. **Exporter tests:** byte-compare SportsConnect and GameChanger CSV output
   against the golden files.
8. **Browser e2e (Playwright):** load a fixture, solve a small division in the
   Worker, drag a game, see a validation error, export a CSV.

---

## 9. Repo layout

```
fieldpickWeb/
  apps/web/            Vite React SPA (+ solver worker) and the Cloudflare Worker
                       API (Hono: D1, R2, Sheets publish), deployed as one Worker
  packages/core/       season schema, slot generation, constraint catalog,
                       model builder, validator, exporters (pure TS)
  packages/solver/     HiGHS wrapper (browser worker + node), elastic/IIS helpers
  packages/cli/        fieldpick CLI: solve/validate/export on native HiGHS
  fixtures/            season + schedule fixtures (no PII)
  tools/import-py/     one-off Python scripts: old inputs.py/pkl → fixtures
  docs/                model.md, constraints.md, decisions.md
  pnpm workspace, Vitest, Playwright, Biome/ESLint, GitHub Actions
```

---

## 10. Phases

Status: ✅ done · 🟡 partly · ⬜ not started

| # | Milestone | Done when |
|---|---|---|
| 0 ✅ | **Scaffold**: repo, pnpm workspace, CI, Pages deploy of a hello page at fieldpick.com, sign-in + league/tenant skeleton | `git push` deploys; two leagues can't see each other's data |
| 1 ✅ | **Core + fixtures**: Season schema, slot generation, importer from both repos (Spring 2024/2025, Fall 2026), validator ported incl. spring checks, golden tests green | the validator passes on the Spring 2025 + Fall 2026 published schedules |
| 2 ✅ | **Solver in browser**: model builder + HiGHS worker, the 4-team example, then one real division (Spring 2025 Tee Ball), then a spring division with weekday rules | Spring 2025 Rookie solves in the browser and passes the validator |
| 3 🟡 | **Schedule views**: grid/team/calendar, drag-edit with live validation, CSV exports | SportsConnect CSV round-trips |
| 4 🟡 | **Fields**: map, metadata editor, availability grid, usage heatmaps | |
| 5 🟡 | **Constraint board**: catalog UI, pins, coach-link graph, impact preview, post-solve status | all Spring 2025 + Fall 2026 constraints editable without code |
| 6 ✅ | **Full season**: solve groups, lexicographic objective, elastic infeasibility report, benchmark vs PuLP/CBC; CLI fallback | the full Spring 2025 configuration solves; Fall 2026 too |
| 7 🟡 | **Persistence + publish**: D1 versions, R2 exports, Google Sheet publish, iCal, league onboarding | a second (test) league can be set up without code |
| 8 ⬜ | **Spring 2027 live**: enter the real Spring 2027 fields, teams and constraints, solve, hand-edit, publish | SFLL Spring 2027 schedule published from fieldpick.com |

Notes on the partly-done phases:
- **3:** the grid, table, CSV and Field balance exist. Drag-edit, the diff view and the SportsConnect
  round-trip don't yet.
- **4:** there's a Fields tab and the Season map's availability grid. No map yet, and no editing.
- **5:** links and pins can be switched on and off, and there's a coach-link graph, capacity checks
  and a bent report. The rule cards aren't editable yet.
- **6:** the full seasons solve. Lexicographic tiers and the CLI aren't done.
- **7:** runs, seasons and the cache are kept in R2/D1. No Sheets publish, iCal or league onboarding yet.

## 11. Risks

- **Browser solve time** on the largest coupled groups. Mitigations: the
  reformulation, decomposition, warm starts, and the CLI fallback. Benchmark in
  phase 2 before investing in the UI for it.
- **Getting rules right:** much of the SFLL knowledge is in code comments (e.g.
  the Tepper cascades, Juniors 7-team re-solve). Each one becomes a documented
  constraint or pin with a "why".
- **Privacy:** coach names and emails never enter the repo; links use team codes
  only. Real names can live only in D1 behind Access.
- **Two upstreams:** we treat them as frozen references, and note in
  `docs/decisions.md` where we deliberately differ.

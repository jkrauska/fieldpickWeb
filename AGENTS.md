# AGENTS.md — working on fieldpickWeb

Context for coding agents (and humans). Read `plan.md` for the roadmap and `docs/` for the design.

## Layout

- `packages/core`: season schema (zod), slot generation, validator. Pure TypeScript, no I/O.
- `packages/solver`: LP writer, the group model, the HiGHS wrapper, and the parallel runner.
  `node/` has the worker_threads runner used by tests and benchmarks.
- `apps/web`: React SPA, the solver Web Worker, and the Cloudflare Worker (`worker/`: password gate, API, D1, R2).
- `docs/findings.md` / `docs/questions.md` / `docs/future.md`: what re-solving the upstream seasons taught us, open questions for James, and ideas not yet scheduled. `docs/web.md` / `docs/solver.md`: how the app and the model work.
- Seasons: `fixtures/*.json` are built in (`apps/web/src/seasons.ts`); "New season" clones one with `core/builder.ts` and saves it on the server (`/api/seasons`, D1 `saved_seasons`).
- `fixtures/`: season fixtures. **Team codes only. No names, emails or phones (public repo).**
- `tools/import-py/`: one-off converters from the Python fieldpick repos (read-only `ast.literal_eval`).

## Commands

```bash
pnpm test                 # vitest (files run in parallel threads)
pnpm typecheck
pnpm bench:fall 20 0      # full Fall 2026 solve, parallel; args = seconds/group, race width (0 = auto)
SEASON=spring-2026 pnpm bench:fall 40   # Spring 2026 (496 games, ~145 s); also spring-2025 (~63 s); PLAN="A|B+C" overrides the plan
pnpm dev                  # http://localhost:5173 (password from apps/web/.dev.vars)
pnpm privacy              # PII/secret guard (also the pre-commit hook + CI)
```

## Performance notes (measured 2026-12-11, Apple Silicon, HiGHS 1.16 WASM)

- **HiGHS (WASM) is single-threaded.** Parallelism comes from running many instances: Web
  Workers in the browser, `worker_threads` in Node (`packages/solver/node/runParallelNode.ts`).
  **Tests and benchmarks that solve should use `solveSeasonParallel`, not the sequential
  `solveSeason`.** Groups only wait on groups they depend on (shared slots or cross-group links).
- Full Fall 2026 (369 games, 6 groups) solves in **about 41 s wall clock** in parallel with
  20 s/group, against about 80 s or more sequentially. Browser runs take about the same.
- Unordered-pair variables (`y[slot,pair]` + integer home counts) beat ordered
  `x[slot,home,away]` by a wide margin: Tee Ball went from >60 s (no proof) to 4–7 s optimal.
- **Always polish**: HiGHS's time-limited incumbents leave continuous slack/penalty vars far
  above their minimum (we saw objective 2,031,070 where the true value was 366). `solveMip`
  fixes the integers and re-solves the LP. Never read slacks from an unpolished incumbent.
- **Hard first, elastic only to diagnose.** Making links/pins elastic from the start makes the
  search much worse (it bent 13 constraints where the hard model bent 0). `solveGroup` tries
  hard and falls back to elastic only when the hard model fails.
- Keep slack vars bounded (a link row can be violated by at most 1). Unbounded slacks plus big
  penalties wreck the LP bound.
- **Race width auto (default):** Fall 2026's dependency DAG has only two waves of 3 groups, so
  most cores would sit idle. Auto race splits the worker pool across running groups (extra
  seeds, best wins). At 20 s/group: violations 41 → 6, AA+MJ bends 9 → 2, wall 41 s → 62 s.
- **Result cache:** proven-optimal group results are stored in R2 under
  `groupCacheKey()` (a hash of everything that can change that group + `MODEL_VERSION`). **Bump
  `MODEL_VERSION` in `packages/solver/src/cacheKey.ts` whenever the model or decoding changes.**
- `mip_heuristic_effort` made no difference on AA+MJ at 20 s.
- Elastic diagnoses at short time limits are noisy (AA+MJ bent 9 at 20 s). Give a failing
  group more time or a wider race before trusting the bent list.

## Rules

- The public repo must never contain personal data. Coach links are `TeamLink {a, b}` on team codes.
- The site password lives only in the Cloudflare secret `SITE_PASSWORD` and the gitignored `.dev.vars`.
- The validator (`core/validate.ts`) is the source of truth: every solver change must keep
  `validateSchedule` green on the fixtures, apart from links/pins that the result reports as bent.

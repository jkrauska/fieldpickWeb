# Solver

## Choice: HiGHS compiled to WebAssembly

- [HiGHS](https://highs.dev) (MIT) is the strongest open-source MILP solver that runs in a browser.
  We use the `highs` npm package (v1.16, about 4 MB of WASM, 1.3 MB gzipped).
- Models are written as CPLEX-LP text by a tiny writer (`packages/solver/src/lp.ts`) and handed
  to `highs.solve`. The same code runs in the browser and in Node.
- WASM HiGHS is **single-threaded**; we parallelize across instances (see "Parallelism").

## Inputs: slots come first

The league hands out field time: field, weekdays, dates, start times, and which divisions may
use it. That's `Season.availability`. `generateSlots()` expands it into concrete slots
(`2026-09-13|TEP|08:30`), merging templates that name the same slot (e.g. Juniors and
Seniors share West Sunset). The solver only picks from those slots.

## Model (one "group" = one or more divisions solved jointly)

Variables:

- `y[slot, pair]` ∈ {0,1}: the unordered pair plays in this slot (only slots its division may use).
- `k[pair]` ∈ ℤ≥0: games in which the pair's first team is home (≤ the pair's meetings).
- Continuous penalty variables for soft goals, bounded.

Hard constraints:

| Rule | Row |
|---|---|
| one game per slot | Σ y[s,·] ≤ 1 |
| games per team | Σ plays(t) = gamesPerTeam |
| one game per team per date | Σ plays(t, date) ≤ 1 |
| opponent balance | ⌊g/(n−1)⌋ ≤ meetings(pair) ≤ ⌈g/(n−1)⌉ |
| home/away within 1 | −1 ≤ Σ (2·home_t − meetings) ≤ 1 (linear in k and y) |
| shared-coach links (same group) | plays(A, s) + Σ plays(B, s′ overlapping s) ≤ 1 |
| links to earlier groups | plays(A, s overlapping B's fixed games) = 0 |
| pins | Σ plays(team, matching slots) {=,≤,≥} n |

Soft goals (minimized):

- **Field balance:** for each team and field, games outside the fair-share band
  `[⌊g·slots_f/slots⌋, ⌈…⌉]`.
- **Early-start balance:** the same band for slots starting before `earlyBefore`.
- **Field quality:** reward good fields and penalize bad ones (only matters when slots outnumber games).

## Elastic mode: what's blocking?

`solveGroup` solves with links and pins **hard**. If that's infeasible or finds nothing in
time, and elastic mode is on, it re-solves with each link/pin row given a bounded slack
variable at `elasticPenalty`. The UI lists the links/pins whose slack is non-zero (`Bent`) and
highlights their games. Elastic mode is a diagnosis tool, not the default search: it makes
the search worse (see AGENTS.md).

## Polishing incumbents

A time-limited MIP returns HiGHS's best incumbent, often found by primal heuristics that leave
continuous variables at arbitrary feasible values. `solveMip()` fixes every integer variable
to the incumbent and re-solves the LP, so reported objectives and bent lists are true.

## Groups, plans and parallelism

- `season.solvePlan` lists groups in order; later groups treat earlier games as fixed. Tightly
  coupled divisions (shared coaches whose games overlap) should share a group. The UI can
  merge and split groups.
- `groupDependencies()` builds a DAG: group *j* waits for group *i* only if they share a slot
  or a non-relaxed link. `runParallel()` starts each group once its dependencies finish, on
  a worker pool (Web Workers / worker_threads). **Race width** runs extra attempts per
  group with different seeds; a hard result beats an elastic one, then the lowest objective wins.

## Validation

`core/validate.ts` re-checks every rule from the games alone (slot ownership, one game per
slot/day, game counts, home/away, opponent balance, link overlaps, pins) and reports team ×
field counts. Tests require every violation to be explained by a reported bend.

## Benchmarks (Fall 2026, 20 s/group, parallel)

| Group | Binaries | Result |
|---|---|---|
| JR+SR | 432 | hard, optimal, 0.1 s |
| TB | 2,025 | hard, optimal, 4–7 s |
| LF | 2,025 | hard infeasible → elastic: LF_01's two shared coaches |
| UF+AAA | 5,589 | hard, time limit, obj 534 |
| RK | 2,025 | hard, optimal, ≈9–19 s |
| AA+MJ | 5,589 | hard fails with fixed context → elastic (noisy at 20 s) |

The old fieldpick needed about 33 hand-written "workaround" pins (cascade seeds) to get CBC
through the shared-coach knots. Here they're imported but **off** by default, and the
elastic report shows exactly which links create the knots.

## Next

- Lexicographic tiers (James's 2-phase solve): lock field balance, then optimize early starts.
- Warm starts from the previous schedule (HiGHS `setSolution`) for edit-and-resolve.
- A round-robin decomposition (week pairing, then slot assignment) for spring seasons.

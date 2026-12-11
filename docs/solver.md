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
| games per team | Σ plays(t) = gamesPerTeam, or `gamesMin..gamesMax` (more games rewarded) |
| one game per team per date | Σ plays(t, date) ≤ 1 |
| opponent balance | ⌊g/(n−1)⌋ ≤ meetings(pair) ≤ ⌈g/(n−1)⌉, or `opponentMin..Max` |
| home/away within d | −d ≤ Σ (2·home_t − meetings) ≤ d (linear in k and y; d = `homeAwayMaxDiff`, default 1) |
| division rules (spring) | each is a count rule, see below |
| shared-coach links (same group) | plays(A, s) + Σ plays(B, s′ overlapping s) ≤ 1 |
| links to earlier groups | plays(A, s overlapping B's fixed games) = 0 |
| pins | Σ plays(team, matching slots) {=,≤,≥} n |

**Division rules** (`Division.rules`, used by Spring 2025/2026): `core/rules.ts` turns each into
`CountRule`s, "each team plays min..max games in this slot set". The model adds one row per
team and rule (`cr_` ≤ max, `crl_` ≥ min), and the validator checks the same sets, so the two can't
drift apart.

| Rule | Slot set and bound |
|---|---|
| `maxPerWeek`, `maxWeeknightsPerWeek` | the week's slots (weeks from `Season.weekStart`) / its Mon–Fri slots, ≤ n |
| `noBackToBack` (`on` / `weekend-ok`) | two consecutive dates, ≤ 1 (`weekend-ok` skips Sat→Sun) |
| `windows` `{games, days}` | every run of `days` consecutive dates, ≤ games |
| `playWeek1`, `everyWeekend` | week 1 / each weekend, ≥ 1 (only when there are enough slots) |
| `minWeekendGames` | all weekend slots, ≥ n |
| `limits` | slots matching a field / location / region, weekdays, latest start, min..max |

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

## Benchmarks

Spring (40 s/group, auto race width; details in findings.md):

| Season | Games | Result | Wall |
|---|---|---|---|
| Spring 2026 | 496 | 0 violations, 7 of 9 groups proven optimal (AAA and JR solved separately) | 145 s |
| Spring 2025 | 505 | 0 violations, all 9 proven optimal | 63 s |

### Fall 2026 (20 s/group, parallel)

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
- A round-robin decomposition (week pairing, then slot assignment) if spring seasons get bigger.
- The spring rules still missing (findings.md): weekend back-to-back at most once, 3-in-6 with
  exemptions, the AL/NL cross-league minimum.

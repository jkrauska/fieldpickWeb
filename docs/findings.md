# Findings

What we've learned so far from re-solving the jamesmharvey/fieldpick seasons with fieldpickWeb.
Open items to ask about are in [questions.md](questions.md). Measured on Apple Silicon with
HiGHS 1.16 (WASM); solver internals are in [solver.md](solver.md).

## Fall 2026 (`fixtures/fall-2026.json`)

**Shape:** 9 divisions, 82 teams, 18 fields, 9 Sundays, 369 games, 15 coach links (2 relaxed),
40 pins (7 requests on by default, 33 workarounds off).

### Capacity is exact
Every division except Juniors/Seniors gets exactly as many slots as it needs games
(Tee Ball 45/45, AA 54/54, …). So every handed-out slot must be used, and there's no
slack for the solver to move games around. Juniors and Seniors share 36 slots for 18 games each.

### Why some divisions are solved together
- **JR+SR must be joint.** They share all 36 slots. Solved one after the other, the first
  division picks any 18 slots it likes and can leave the second with slots it can't use. Jointly it
  solves in 0.3 s.
- **UF+AAA and AA+MJ** share no slots, only coach links (AA–MJ has 3, UF–AAA has 1).
  Grouping them is optional.

One run per plan at 20 s/group, auto race width (noisy; repeat before trusting):

| Plan | Issues | Bent | Wall |
|---|---|---|---|
| JR+SR · TB · LF · UF+AAA · RK · AA+MJ (current default) | 32 (6 in an earlier run) | 10 | 61 s |
| JR+SR, everything else split | **8** | **5** | 76 s |
| everything split | 33 | 11 | 84 s |

Smaller groups (AA alone, MJ alone) solve better at short time limits than the joint 5,589-binary
AA+MJ model. Reproduce with `PLAN="JR+SR|TB|LF|UF|AAA|RK|AA|MJ" pnpm bench:fall 20`.

### Lower Farm always bends the same two links
`LowerFarm_01` shares coaches with `Seniors_04` and `TeeBall_09`. Both of those divisions are solved
before LF, so their games are already fixed when LF runs. In every plan we tried, LF can't avoid
both. Fixes to try: solve LF in the same group as TB, move LF earlier, or treat one link as
relaxed. James's original also needed workaround pins here.

### Workaround pins aren't needed
33 of the 40 Fall pins were hand-added so CBC could find a schedule. With the unordered-pair
model, HiGHS finds schedules without them, so the fixture imports them switched **off**.

### Solver behaviour (details in AGENTS.md)
- Unordered-pair variables plus integer home counts: Tee Ball went from >60 s with no proof to 4–7 s optimal.
- Hard constraints first, and elastic slack only to diagnose a failure. Elastic-first search is much worse.
- Polishing time-limited incumbents is required. Raw incumbents had objectives around 2M where the true value was 366.
- Auto race width uses cores left idle by the dependency waves: violations 41 → 6 in one comparison.

## Spring 2025 (`fixtures/spring-2025.json`)

Built from the **published** schedule (jkrauska/fieldpick `sportsConnect.csv`, 505 games), since its
solver inputs are gone (`tools/import-py/spring2025.py`):
- slots are exactly the published games' times and fields;
- Spring 2026's rules were tried as candidates, and `tools/fit-rules.ts` dropped any the published
  schedule breaks.

Only one needed loosening: Majors had a home/away gap of 2. Everything else (no back-to-back, 2 in 5/6
days, ≤2 a week, ≤1 weeknight a week, every weekend, week 1) held in 2025 too.

**Our solve:** all 9 divisions proven optimal, 505 games, 0 violations, 63 s (40 s/group).
Its objective is 0: every team is inside its fair share at every field and of early starts.
**The published schedule:** 58 team×field cells outside fair share (59 games off), and 1 team outside
its early-start share. This isn't apples to apples: the published schedule also honoured coach
links and requests that aren't in the CSV. The app shows it as "📋 Published schedule" next to the
saved runs, so the two can be compared in every view.

## Spring 2026 (`fixtures/spring-2026.json`)

### Result: it solves completely
First full run (40 s/group, auto race width, all rules hard, no elastic needed):
**496 games, 0 violations, 0 bent, 145 s wall.** AAA, TB, UF, RK, AA, MJ and Challenger were proven
optimal. Juniors and Lower Farm stopped at the time limit with a feasible schedule.

| Group | Status | Time | Binaries |
|---|---|---|---|
| AAA | optimal | 37 s | 2,790 |
| JR | time limit | 40 s | 1,092 |
| TB | optimal | 20 s | 3,564 |
| LF | time limit | 41 s | 6,370 |
| UF | optimal | 22 s | 3,960 |
| RK | optimal | 26 s | 3,960 |
| AA | optimal | 27 s | 2,565 |
| MJ | optimal | 37 s | 3,375 |
| CH | optimal | 0.3 s | 108 |

**AAA and Juniors must be solved separately.** Upstream solves them jointly. Our joint model found
no schedule in 20 s, while split they solve in 37 s and 40 s. They share no slots and no coach links, so
nothing is lost by splitting. The fixture's default plan does that.

Reproduce: `SEASON=spring-2026 pnpm bench:fall 40`.

Not imported yet (it needs aux variables or is under question): the AAA "Sat+Sun back-to-back at
most once a season" cap (we allow every weekend), AAA's 3-in-6 window with its back-to-back
exemption, the Rookie AL/NL cross-league rule, AAA Tepper 4–10 and Tepper home/away balance, and
field-balance fudge bands (we use the soft fair-share penalty instead).

### What's available
- jamesmharvey/fieldpick has the Spring 2026 **inputs** (`fieldpick/archive/spring_2026/inputs.py`,
  `create-calendar.py`, `checks.py`, `run.sh`). The per-division models are the `fieldpick/pulp*.py`
  files at the repo root.
- The **solved schedule is not committed** (`data/calendar.pkl` and the published CSV aren't in the repo).
- jkrauska/fieldpick's `sportsConnect.csv` is the published **Spring 2025** schedule: 505 games
  over 55 dates, team codes only. It's a real result we could score against.

### Shape
9 divisions, 91 teams (TB 12, LF 14, UF 12, RK 12, AA 10, AAA 10, MJ 10, JR 7, Challenger 4).
About 30 fields, games on weeknights as well as weekends, and seasons that end on different dates per
division (Rookie and AA 4/26, AAA and Majors 5/1, Juniors 4/25, Tee Ball and farm 5/17). Blackouts:
4/4 (Giants) and 4/5 (Easter). Weeks start Saturday 3/7.

### Slots
`create-calendar.py` is about 58 `add_time_slots(...)` calls, followed by targeted edits: drop
Challenger on Mother's Day, no games before noon on opening Sunday 3/8, no Juniors on 3/8, a few
slots reassigned between divisions, and two AAA slots removed. A slot belongs to one division
(`Intended_Division`) and its length must equal that division's game length. Everything is literal,
so it can be read from the syntax tree without running the code.

### Rules beyond Fall (per division, in `pulp*.py`)
| Rule | Used by |
|---|---|
| No games on consecutive days (AAA: Sat+Sun allowed, at most once a season) | TB LF UF RK AA MJ AAA JR |
| At most 2 games in any 5 / 6 days (AAA: 2 in 4) | most |
| At most 2 games a week; at most 1 weeknight game a week (JR: 2) | all but Challenger |
| Everyone plays in week 1 | most |
| Play every weekend (except week 1) | TB LF UF RK AA MJ Challenger |
| At least 7 weekend games | AAA |
| Games per team: exact (RK 10, AA 11, AAA 12, MJ 15, Challenger 8), range (JR 13–14), or as many as fit (TB, LF) | |
| Opponent meetings min..max (TB/LF/UF/RK ≤1, AA/AAA/MJ 1–2, JR 2–3, Challenger ≤3) | |
| Home/away gap ≤1 (LF and RK allow 2) | |
| Field fair share as a hard band ± fudge (1–4) | all |
| Specific field min/max per team (e.g. JR ≥1 at each West Sunset field, ≤1 Big Rec Graham, ≤1 Moscone; RK ≥1 Tepper, Kimbell D2+D3 2–3) | RK AA MJ JR |
| Weekday counts (RK exactly 1 Friday; AA ≥1 Saturday; MJ ≥2 Saturday and ≥2 Sunday) | |
| Region rules (MJ ≥2 games on TI, ≤4 TI weeknights) | MJ |
| Team blackouts (AA_07 3/31–4/4; AAA_02/07 no Thursdays, 3/13 or Sunday before 12:30; JR_05–07 4/25) | |
| Cross-league: every Rookie AL team plays every NL team | RK |
| Shared coaches against already-scheduled divisions (6 pairs) | LF UF RK AA MJ |

### Challenger carve-out
Challenger (4 teams, 8 games, 120 min) has its own fixed slots: **every Sunday 13:30–15:30 at
Tepper** (Treasure Island, region `TI`) **and Riordan**, 3/8–5/17, except Mother's Day (5/10).
Its rules: 8 games exactly, ≤1 game a week, every weekend, meet each opponent ≤3 times, home/away
≤1 overall and at Tepper, and Tepper/Riordan balanced ±1. Tepper's other Sunday times
(AAA, Majors) are built around that 13:30 block.

Solve order in `run.sh`: AAA+JR (joint) → TB → LF → UF → RK → AA → MJ → Challenger.

### Things that look like bugs or leftovers
- `division_info["Juniors"]["skip_weeks"]` is never used. Juniors' slots simply end on 4/25.
- `pulpFarmUpper.py` lists the coach conflict twice, as `AAA_07` and bare `07`, because older
  calendars stored AAA codes without the prefix.
- Juniors were re-solved with 7 teams after a withdrawal. The 7-team codes don't match the
  published 8-team codes.
- Tee Ball and Lower Farm maximise games played rather than fixing a count, so a team can end up
  with fewer games than `division_info` says.

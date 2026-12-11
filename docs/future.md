# Future ideas

Not scheduled. Roughly grouped; see [plan.md](../plan.md) for the committed roadmap.

## Editing a schedule by hand

- **Coach field/time swaps.** A coach asks for a different field or time. Click a game, see the
  slots it could legally move to, or the games it could swap with without breaking any rule.
  Each option shows its cost (field balance, home/away, links). Re-run the validator live.
- **Lock games.** Pin a hand-placed game so later solves keep it. This is the solver-side half of
  swaps and a clean replacement for `run.sh --publish-only` hand edits.
- **What-if diff.** Compare two saved runs game by game: which teams moved, and which rules got
  better or worse.
- **Request inbox.** Collect coach requests ("no games 4/25", "prefer Tepper") as pins with a
  status, instead of hand-written pins.

## Solve progress and long runs

James's note: show some indicator of the work being done (combinations tried or similar) and the
long poles. The main risk with a WASM job is people closing or sleeping the tab. Some keepalive like
nosleep.page's (a tiny looping video) might help during computation.

- **Is it fast enough?** Fall takes about 60 s and Spring about 145 s at the default limits, almost all
  of it waiting on the time limit. Groups proven optimal finish early. A clearer "thinking" UI matters more
  than raw speed.
- **Work indicators.** The `highs` JS build has no progress callback, so we can't stream node counts
  today. Options:
  - **Per-group countdown bar:** elapsed against the time limit, plus "proved optimal" when it ends early. Cheap.
  - **Long-pole highlight:** after the first wave, show which group the season is waiting on and
    what it depends on (the Season map already has the dependency graph).
  - **Incumbent steps:** HiGHS's log text includes the primal/dual bound per node batch. Parse
    `log_to_console` output in the worker and plot the gap closing. Needs the log hook exposed.
  - **Several short solves:** solve with increasing time limits and show the improving objective.
- **Background tabs:** the solves run in dedicated Web Workers. Chrome and Firefox keep workers
  running at full speed in a background tab; only main-thread timers are throttled, so the progress
  display may lag but the solve continues. Safari can suspend background tabs. Laptop sleep or a
  closed lid stops everything, and phones kill background tabs. To test: start a solve, switch tabs
  for 60 s, and compare the wall time.
- **Keep the screen awake.** Use the Screen Wake Lock API (`navigator.wakeLock.request("screen")`)
  while a solve runs: the modern, supported version of nosleep's video trick. Release it when the
  run ends, and re-acquire it on `visibilitychange`.
- **Warn before leaving** (`beforeunload`) while a solve is running.
- **Resume.** Every finished group is already cached (proven optimal) or could be saved as a
  partial run, so a reload can continue from where it stopped instead of restarting.
- **Server-side solves.** For long Spring runs, run native multi-threaded HiGHS in a Cloudflare
  Container or on a small VM, with the browser only watching. Removes the tab problem entirely.

## Solver

- **Pick the solve plan automatically** from shared slots (must be joint) and coach links (order
  matters), then try a few orders in parallel and keep the best.
- **Warm starts:** seed a re-solve with the previous saved run so small edits finish fast.
- Constraints still to model (see findings.md): the "Sat+Sun back-to-back at most once" cap, 3-in-6
  with exemptions, the cross-league (AL/NL) minimum, home/away balance at a specific field.

## Seasons and data

- **Season editor** (plan.md §0 next #1): the New season dialog clones and shifts; editing availability, fields, rules, links and pins on a grid is still to do. Also: import a season from a spreadsheet the league already has.
- **Side-by-side scorecard:** a run vs the published schedule (field balance, early starts,
  weeknights, rest days), instead of switching runs.
- **Spring 2025 coach links:** recover them (James?) so the comparison is fair.
- **Per-league settings** once multi-tenant auth lands: field quality lists, default rules.

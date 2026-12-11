import { generateSlots, type Game, type Season } from "@fieldpick/core";
import { groupDependencies } from "./plan.ts";
import type { ModelOptions } from "./seasonModel.ts";
import { resolvePlan, type GroupResult } from "./solveSeason.ts";

export interface GroupJob {
  id: number;
  season: Season;
  divisions: string[];
  fixed: Game[];
  opts: ModelOptions;
  timeLimitSeconds: number;
  seed: number;
}

export interface GroupState {
  divisions: string[];
  deps: number[];
  state: "waiting" | "running" | "done" | "failed" | "skipped";
  best?: GroupResult;
  attempts: GroupResult[];
}

export interface ParallelOptions {
  opts: ModelOptions;
  timeLimitSeconds: number;
  /** Attempts per group with different seeds; hard beats elastic, then lowest objective. */
  raceWidth: number;
  maxWorkers: number;
}

/**
 * Run a season's solve plan over a pool of single-threaded HiGHS workers. A group starts as
 * soon as the groups it depends on (shared slots, cross-group links) are done, so independent
 * groups run at the same time. `spawn` runs one job in a fresh worker: a Web Worker in the
 * browser, a worker_thread in Node.
 */
export function runParallel(
  season: Season,
  run: ParallelOptions,
  spawn: (job: GroupJob) => Promise<GroupResult>,
  onUpdate: (groups: GroupState[]) => void = () => {},
): { cancel: () => void; done: Promise<GroupState[]> } {
  const plan = resolvePlan(season);
  const deps = groupDependencies(season, plan, generateSlots(season));
  const groups: GroupState[] = plan.map((divisions, i) => ({ divisions, deps: deps[i]!, state: "waiting", attempts: [] }));
  let cancelled = false;
  const emit = () => onUpdate(groups.map((g) => ({ ...g })));

  let active = 0;
  const queue: (() => void)[] = [];
  const acquire = () => new Promise<void>((r) => (active < run.maxWorkers ? (active++, r()) : queue.push(() => (active++, r()))));
  const release = () => {
    active--;
    queue.shift()?.();
  };
  const finished = groups.map(() => {
    let resolve!: () => void;
    return { p: new Promise<void>((r) => (resolve = r)), resolve: () => resolve() };
  });

  const all = groups.map(async (g, i) => {
    await Promise.all(g.deps.map((d) => finished[d]!.p));
    if (cancelled || g.deps.some((d) => groups[d]!.state !== "done")) {
      g.state = "skipped";
      emit();
      return finished[i]!.resolve();
    }
    const fixed = groups.flatMap((x) => (x.state === "done" ? x.best!.games : []));
    g.state = "running";
    emit();
    const attempts = await Promise.all(
      Array.from({ length: run.raceWidth }, async (_, k) => {
        await acquire();
        try {
          if (cancelled) return undefined;
          const r = await spawn({ id: i, season, divisions: g.divisions, fixed, opts: run.opts, timeLimitSeconds: run.timeLimitSeconds, seed: k * 7919 });
          g.attempts.push(r);
          emit();
          return r;
        } finally {
          release();
        }
      }),
    );
    const ok = attempts.filter((a): a is GroupResult => !!a && a.games.length > 0);
    ok.sort((a, b) => (a.mode === b.mode ? 0 : a.mode === "hard" ? -1 : 1) || (a.objective ?? Infinity) - (b.objective ?? Infinity));
    g.best = ok[0] ?? attempts.find(Boolean);
    g.state = ok.length ? "done" : "failed";
    emit();
    finished[i]!.resolve();
  });

  return {
    cancel: () => {
      cancelled = true;
    },
    done: Promise.all(all).then(() => groups),
  };
}

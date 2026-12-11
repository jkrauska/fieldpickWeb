import type { Season } from "@fieldpick/core";
import { runParallel, type Bent, type GroupJob, type GroupResult, type GroupState, type ParallelOptions } from "@fieldpick/solver";
import type { GroupDone } from "./solver.worker.ts";

export type { GroupState };
export type RunOptions = ParallelOptions;

/** Browser runner: each job gets a fresh Web Worker with its own HiGHS (WASM) instance. */
export function runPlan(season: Season, run: RunOptions, onUpdate: (groups: GroupState[]) => void) {
  const live = new Set<Worker>();
  const spawn = (job: GroupJob) =>
    new Promise<GroupResult>((resolve) => {
      const w = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
      live.add(w);
      const finish = (r: GroupResult) => {
        w.terminate();
        live.delete(w);
        resolve(r);
      };
      w.onmessage = (e: MessageEvent<GroupDone>) => finish(e.data);
      w.onerror = (e) =>
        finish({ divisions: job.divisions, status: "error", mode: "hard", rawStatus: e.message, ms: 0, binaries: 0, rows: 0, games: [], bent: [] });
      w.postMessage(job);
    });
  const h = runParallel(season, run, spawn, onUpdate);
  return {
    done: h.done,
    cancel: () => {
      h.cancel();
      live.forEach((w) => w.terminate());
    },
  };
}

export const allBent = (groups: GroupState[]): Bent[] => groups.flatMap((g) => g.best?.bent ?? []);

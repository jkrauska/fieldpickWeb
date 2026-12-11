import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import type { Season } from "@fieldpick/core";
import { DEFAULT_OPTIONS, runParallel, type GroupJob, type GroupResult, type GroupState, type ParallelOptions } from "../src/index.ts";

const WORKER = new URL("./groupWorker.ts", import.meta.url);

/** One worker_thread per job (tsx loader), so HiGHS solves run on separate cores. */
function spawn(job: GroupJob): Promise<GroupResult> {
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { execArgv: ["--import", "tsx"] });
    w.once("message", (r: GroupResult) => {
      void w.terminate();
      resolve(r);
    });
    w.once("error", reject);
    w.postMessage(job);
  });
}

export function solveSeasonParallel(
  season: Season,
  run: Partial<ParallelOptions> = {},
  onUpdate?: (groups: GroupState[]) => void,
): Promise<GroupState[]> {
  const full: ParallelOptions = {
    opts: DEFAULT_OPTIONS,
    timeLimitSeconds: 30,
    raceWidth: 1,
    maxWorkers: Math.max(1, availableParallelism() - 1),
    ...run,
  };
  return runParallel(season, full, spawn, onUpdate).done;
}

/// <reference lib="webworker" />
import { generateSlots } from "@fieldpick/core";
import { loadHighs, solveGroup, type GroupJob, type GroupResult } from "@fieldpick/solver";
import wasmUrl from "highs/runtime?url";

export type GroupDone = GroupResult & { id: number; seed: number; error?: string };

self.onmessage = async (e: MessageEvent<GroupJob>) => {
  const job = e.data;
  try {
    await loadHighs({ locateFile: () => wasmUrl });
    const r = await solveGroup(job.season, generateSlots(job.season), job.divisions, job.fixed, job.opts, {
      timeLimitSeconds: job.timeLimitSeconds,
      seed: job.seed,
    });
    self.postMessage({ ...r, id: job.id, seed: job.seed } satisfies GroupDone);
  } catch (err) {
    self.postMessage({
      id: job.id, seed: job.seed, divisions: job.divisions, status: "error", mode: "hard", rawStatus: "", ms: 0,
      binaries: 0, rows: 0, games: [], bent: [], error: String(err),
    } satisfies GroupDone);
  }
};

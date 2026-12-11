// worker_threads entry: solves one GroupJob with its own HiGHS instance.
import { parentPort } from "node:worker_threads";
import { generateSlots } from "@fieldpick/core";
import { solveGroup, type GroupJob } from "../src/index.ts";

parentPort!.on("message", async (job: GroupJob) => {
  const r = await solveGroup(job.season, generateSlots(job.season), job.divisions, job.fixed, job.opts, {
    timeLimitSeconds: job.timeLimitSeconds,
    seed: job.seed,
  });
  parentPort!.postMessage(r);
});

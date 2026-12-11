// Parallel full-season benchmark (worker_threads, one HiGHS per group).
// Usage: pnpm bench:fall [timeLimitSeconds] [raceWidth]
//        PLAN="JR+SR|TB|LF|UF|AAA|RK|AA|MJ" pnpm bench:fall …   (override the solve plan)
import { parseSeason, validateSchedule } from "../packages/core/src/index.ts";
import { solveSeasonParallel } from "../packages/solver/node/runParallelNode.ts";
import fall from "../fixtures/fall-2026.json" with { type: "json" };

const base = parseSeason(fall);
const season = process.env.PLAN ? { ...base, solvePlan: process.env.PLAN.split("|").map((g) => g.split("+")) } : base;
const t0 = performance.now();
const groups = await solveSeasonParallel(season, {
  timeLimitSeconds: Number(process.argv[2] ?? 20),
  raceWidth: Number(process.argv[3] ?? 0),
});
for (const g of groups) {
  const b = g.best;
  console.log(`${g.divisions.join("+").padEnd(12)} ${String(b?.mode).padEnd(8)} ${String(b?.status).padEnd(11)} ${String(b?.ms).padStart(6)}ms obj=${Math.round(b?.objective ?? NaN)} bin=${b?.binaries}`);
  for (const x of b?.bent ?? []) console.log(`    bent: ${x.label}`);
}
const games = groups.flatMap((g) => g.best?.games ?? []);
const r = validateSchedule(season, games);
const bent = groups.flatMap((g) => g.best?.bent ?? []).length;
console.log(`plan=${(season.solvePlan ?? []).map((g) => g.join("+")).join(" | ")}`);
console.log(`wall=${Math.round(performance.now() - t0)}ms games=${games.length} violations=${r.violations.length} bent=${bent}`);

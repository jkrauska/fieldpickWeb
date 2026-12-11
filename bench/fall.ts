// Parallel full-season benchmark (worker_threads, one HiGHS per group).
// Usage: pnpm bench:fall [timeLimitSeconds] [raceWidth]
//        PLAN="JR+SR|TB|LF|UF|AAA|RK|AA|MJ" pnpm bench:fall …   (override the solve plan)
//        SEASON=spring-2026 pnpm bench:fall …                     (another fixture)
import { parseSeason, validateSchedule } from "../packages/core/src/index.ts";
import { solveSeasonParallel } from "../packages/solver/node/runParallelNode.ts";
import { readFileSync } from "node:fs";

const file = new URL(`../fixtures/${process.env.SEASON ?? "fall-2026"}.json`, import.meta.url);
const base = parseSeason(JSON.parse(readFileSync(file, "utf8")));
const season = process.env.PLAN ? { ...base, solvePlan: process.env.PLAN.split("|").map((g) => g.split("+")) } : base;
const t0 = performance.now();
const groups = await solveSeasonParallel(season, {
  timeLimitSeconds: Number(process.argv[2] ?? 20),
  raceWidth: Number(process.argv[3] ?? 0),
});
const byRule = new Map<string, number>();
for (const g of groups) {
  const b = g.best;
  console.log(`${g.divisions.join("+").padEnd(12)} ${String(b?.mode).padEnd(8)} ${String(b?.status).padEnd(11)} ${String(b?.ms).padStart(6)}ms obj=${Math.round(b?.objective ?? NaN)} bin=${b?.binaries}`);
  for (const x of b?.bent ?? []) console.log(`    bent: ${x.label}`);
}
const games = groups.flatMap((g) => g.best?.games ?? []);
const r = validateSchedule(season, games);
for (const v of r.violations) byRule.set(v.rule, (byRule.get(v.rule) ?? 0) + 1);
if (byRule.size) console.log("violations by rule:", Object.fromEntries(byRule));
const bent = groups.flatMap((g) => g.best?.bent ?? []).length;
console.log(`plan=${(season.solvePlan ?? []).map((g) => g.join("+")).join(" | ")}`);
console.log(`wall=${Math.round(performance.now() - t0)}ms games=${games.length} violations=${r.violations.length} bent=${bent}`);

import { generateSlots, type Game, type Season, type Slot } from "@fieldpick/core";
import { solveMip, type SolveStatus } from "./highs.ts";
import { buildGroupModel, DEFAULT_OPTIONS, type Bent, type ModelOptions } from "./seasonModel.ts";

export interface GroupResult {
  divisions: string[];
  status: SolveStatus | "no solution in time";
  /** "hard": every link/pin held. "elastic": the hard model failed; `bent` lists what gave way. */
  mode: "hard" | "elastic";
  rawStatus: string;
  objective?: number;
  ms: number;
  binaries: number;
  rows: number;
  games: Game[];
  bent: Bent[];
  /** Served from the result cache instead of solved. */
  cached?: boolean;
}

export interface SolverRun {
  timeLimitSeconds: number;
  seed?: number;
}

/**
 * Solve one group. Links and pins are hard first: that search is much better at finding
 * good schedules. Only if the hard model is infeasible (or yields nothing in time) and
 * `opts.elastic` is on, re-solve with links/pins elastic to report what has to bend.
 */
export async function solveGroup(
  season: Season,
  slots: Slot[],
  divisions: string[],
  fixed: Game[],
  opts: ModelOptions,
  run: SolverRun,
): Promise<GroupResult> {
  const t0 = performance.now();
  const highsOpts = { time_limit: run.timeLimitSeconds, mip_rel_gap: 0.001, random_seed: run.seed ?? 0 };
  const attempt = async (elastic: boolean) => {
    const built = buildGroupModel(season, slots, divisions, fixed, { ...opts, elastic });
    const res = await solveMip(built.model, highsOpts);
    const games = res.status === "optimal" || res.status === "time_limit" ? built.decode(res.values) : [];
    return { built, res, games, bent: games.length ? built.bent(res.values) : [] };
  };
  let mode: GroupResult["mode"] = "hard";
  let a = await attempt(false);
  if (!a.games.length && opts.elastic) {
    mode = "elastic";
    a = await attempt(true);
  }
  const { res, games, built } = a;
  return {
    divisions,
    status: games.length ? res.status : res.status === "time_limit" ? "no solution in time" : res.status,
    mode,
    rawStatus: res.rawStatus,
    objective: games.length ? res.objective : undefined,
    ms: Math.round(performance.now() - t0),
    binaries: built.stats.binaries,
    rows: built.stats.rows,
    games,
    bent: a.bent,
  };
}

export interface SeasonSolveOptions extends ModelOptions {
  timeLimitSeconds: number;
  plan?: string[][];
}

export function resolvePlan(season: Season, plan = season.solvePlan): string[][] {
  const groups = (plan ?? []).map((g) => g.filter((d) => season.divisions.some((x) => x.id === d))).filter((g) => g.length);
  const covered = new Set(groups.flat());
  for (const d of season.divisions) if (!covered.has(d.id)) groups.push([d.id]);
  return groups;
}

/** Sequential reference implementation (tests use the parallel runner in packages/solver/test). */
export async function solveSeason(
  season: Season,
  options: Partial<SeasonSolveOptions> = {},
  onProgress?: (r: GroupResult, i: number, total: number) => void,
): Promise<{ games: Game[]; groups: GroupResult[]; ok: boolean }> {
  const opts = { ...DEFAULT_OPTIONS, timeLimitSeconds: 30, ...options };
  const slots = generateSlots(season);
  const plan = resolvePlan(season, opts.plan);
  const games: Game[] = [];
  const groups: GroupResult[] = [];
  for (const [i, divisions] of plan.entries()) {
    const r = await solveGroup(season, slots, divisions, games, opts, { timeLimitSeconds: opts.timeLimitSeconds });
    groups.push(r);
    onProgress?.(r, i, plan.length);
    if (!r.games.length) return { games, groups, ok: false };
    games.push(...r.games);
  }
  return { games, groups, ok: true };
}

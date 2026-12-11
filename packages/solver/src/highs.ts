import highsLoader from "highs";

export type SolveStatus = "optimal" | "infeasible" | "time_limit" | "error";

export interface SolveResult {
  status: SolveStatus;
  rawStatus: string;
  objective?: number;
  values: Record<string, number>;
}

type Highs = Awaited<ReturnType<typeof highsLoader>>;
let instance: Promise<Highs> | undefined;

/** Load HiGHS WASM once. In the browser pass `locateFile` to point at highs.wasm. */
export function loadHighs(opts?: Parameters<typeof highsLoader>[0]): Promise<Highs> {
  instance ??= highsLoader(opts);
  return instance;
}

export async function solveLp(lp: string, options: Record<string, string | number | boolean> = {}): Promise<SolveResult> {
  const highs = await loadHighs();
  const res = highs.solve(lp, { output_flag: false, ...options } as Parameters<Highs["solve"]>[1]);
  const raw = String(res.Status);
  const status: SolveStatus =
    raw === "Optimal" ? "optimal" : raw === "Infeasible" ? "infeasible" : raw.startsWith("Time limit") ? "time_limit" : "error";
  const values: Record<string, number> = {};
  for (const [name, col] of Object.entries(res.Columns ?? {})) values[name] = (col as { Primal: number }).Primal;
  return { status, rawStatus: raw, objective: res.ObjectiveValue, values };
}

/**
 * Solve a MIP, then "polish": fix the integer part of the incumbent and re-solve the LP so
 * continuous penalty/slack variables take their true minimum. HiGHS's time-limited
 * incumbents (from primal heuristics) can leave those far above what the games require.
 */
export async function solveMip(
  model: { toLp: (fix?: Record<string, number>) => string },
  options: Record<string, string | number | boolean> = {},
): Promise<SolveResult> {
  const res = await solveLp(model.toLp(), options);
  if (res.status !== "optimal" && res.status !== "time_limit") return res;
  if (!Object.keys(res.values).length) return res;
  const polished = await solveLp(model.toLp(res.values), { time_limit: 30 });
  if (polished.status !== "optimal") return res;
  return { ...res, objective: polished.objective, values: { ...res.values, ...polished.values } };
}

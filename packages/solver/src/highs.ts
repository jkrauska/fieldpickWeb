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
  const res = highs.solve(lp, { output_flag: false, ...options });
  const raw = String(res.Status);
  const status: SolveStatus =
    raw === "Optimal" ? "optimal" : raw === "Infeasible" ? "infeasible" : raw.startsWith("Time limit") ? "time_limit" : "error";
  const values: Record<string, number> = {};
  for (const [name, col] of Object.entries(res.Columns ?? {})) values[name] = (col as { Primal: number }).Primal;
  return { status, rawStatus: raw, objective: res.ObjectiveValue, values };
}

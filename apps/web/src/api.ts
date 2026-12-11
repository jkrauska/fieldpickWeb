import type { Season } from "@fieldpick/core";
import type { GroupResult, GroupState, ParallelOptions, ResultCache } from "@fieldpick/solver";

export type Role = "editor" | "viewer";

export async function getRole(): Promise<Role> {
  const r = await fetch("/api/session");
  if (!r.ok) return "viewer";
  return ((await r.json()) as { role: Role }).role;
}

/** Proven-optimal group results in R2, so identical inputs are never re-solved. */
export const r2Cache: ResultCache = {
  async get(key) {
    const r = await fetch(`/api/cache/${key}`);
    return r.ok ? ((await r.json()) as GroupResult) : null;
  },
  async put(key, result) {
    await fetch(`/api/cache/${key}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(result) });
  },
};

export interface RunSummary {
  id?: string;
  seasonId: string;
  label?: string;
  games: number;
  violations: number;
  bent: number;
  optimalGroups: number;
  totalGroups: number;
  wallMs: number;
  createdAt?: string;
}

export interface SavedRun {
  summary: RunSummary;
  season: Season;
  run: Omit<ParallelOptions, "cache">;
  groups: GroupState[];
}

export async function saveRun(run: SavedRun): Promise<string | null> {
  const r = await fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(run) });
  return r.ok ? ((await r.json()) as { id: string }).id : null;
}

export async function listRuns(seasonId: string): Promise<RunSummary[]> {
  const r = await fetch(`/api/runs?season=${encodeURIComponent(seasonId)}`);
  return r.ok ? ((await r.json()) as RunSummary[]) : [];
}

export async function loadRun(id: string): Promise<SavedRun | null> {
  const r = await fetch(`/api/runs/${encodeURIComponent(id)}`);
  return r.ok ? ((await r.json()) as SavedRun) : null;
}

export async function deleteRun(id: string): Promise<boolean> {
  return (await fetch(`/api/runs/${encodeURIComponent(id)}`, { method: "DELETE" })).ok;
}

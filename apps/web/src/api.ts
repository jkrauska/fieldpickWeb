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

export interface SavedSeasonRow {
  id: string;
  name: string;
  template: string | null;
  updatedAt: string;
}

export async function listSeasons(): Promise<SavedSeasonRow[]> {
  const r = await fetch("/api/seasons");
  return r.ok ? ((await r.json()) as SavedSeasonRow[]) : [];
}

export async function loadSeason(id: string): Promise<unknown | null> {
  const r = await fetch(`/api/seasons/${encodeURIComponent(id)}`);
  return r.ok ? await r.json() : null;
}

/** Returns null on success, else the server's error text. */
export async function saveSeason(season: Season, template?: string): Promise<string | null> {
  const q = template ? `?template=${encodeURIComponent(template)}` : "";
  const r = await fetch(`/api/seasons/${encodeURIComponent(season.id)}${q}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(season) });
  return r.ok ? null : ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`;
}

export async function deleteSeason(id: string): Promise<boolean> {
  return (await fetch(`/api/seasons/${encodeURIComponent(id)}`, { method: "DELETE" })).ok;
}

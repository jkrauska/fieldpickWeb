import { generateSlots, type Game, type Season } from "@fieldpick/core";
import type { ModelOptions } from "./seasonModel.ts";

/** Bump when the model or decoding changes, so old cached results stop matching. */
export const MODEL_VERSION = "2026-12-11.3"; // division rules, pin ranges

/** JSON with sorted object keys, so equal inputs always hash the same. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Key for one group solve: only the inputs that can change its result (its divisions,
 * teams, eligible slots, fields, the links/pins touching its teams, games fixed by earlier
 * groups, model options and the model version).
 */
export function groupCacheKey(season: Season, divisions: string[], fixed: Game[], opts: ModelOptions): Promise<string> {
  const divs = new Set(divisions);
  const teams = new Set(season.teams.filter((t) => divs.has(t.divisionId)).map((t) => t.code));
  const payload = {
    v: MODEL_VERSION,
    divisions: season.divisions.filter((d) => divs.has(d.id)),
    teams: [...teams].sort(),
    slots: generateSlots(season)
      .filter((s) => !s.divisions || s.divisions.some((d) => divs.has(d)))
      .map((s) => [s.id, s.divisions ?? null]),
    fields: season.fields,
    links: season.links.filter((l) => teams.has(l.a) || teams.has(l.b)),
    pins: season.pins.filter((p) => teams.has(p.team)),
    fixed: [...fixed].sort((a, b) => a.slotId.localeCompare(b.slotId)),
    opts,
  };
  return sha256Hex(stableStringify(payload));
}

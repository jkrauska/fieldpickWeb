import type { Season } from "@fieldpick/core";

/**
 * Group i must wait for group j < i when they interact: a (non-relaxed) team link between
 * them, or a slot both may use. Groups with no path between them can run in parallel.
 */
export function groupDependencies(season: Season, plan: string[][], slots: { divisions?: string[] }[]): number[][] {
  const teamDiv = new Map(season.teams.map((t) => [t.code, t.divisionId]));
  const groupOf = new Map<string, number>();
  plan.forEach((g, i) => g.forEach((d) => groupOf.set(d, i)));
  const edges = new Set<string>();
  const connect = (x?: number, y?: number) => {
    if (x === undefined || y === undefined || x === y) return;
    edges.add(`${Math.min(x, y)}|${Math.max(x, y)}`);
  };
  for (const l of season.links) if (!l.relaxed) connect(groupOf.get(teamDiv.get(l.a) ?? ""), groupOf.get(teamDiv.get(l.b) ?? ""));
  for (const s of slots) {
    const gs = [...new Set((s.divisions ?? []).map((d) => groupOf.get(d)))];
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) connect(gs[i], gs[j]);
  }
  return plan.map((_, i) =>
    [...edges].map((e) => e.split("|").map(Number) as [number, number]).filter(([, b]) => b === i).map(([a]) => a),
  );
}

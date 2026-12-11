import type { Game, Slot } from "@fieldpick/core";
import { LpModel, type Term } from "./lp.ts";

export interface RoundRobinInput {
  divisionId: string;
  teams: string[];
  slots: Slot[];
  /** Times each pair meets (default 1). */
  meetings?: number;
  /** Fields whose slots get +1 (good) / -1 (bad) in the objective. */
  fieldScore?: Record<string, number>;
}

export interface BuiltModel {
  model: LpModel;
  decode: (values: Record<string, number>) => Game[];
}

/**
 * Pair-based formulation: y[s,p] = 1 if unordered pair p plays in slot s.
 * Home/away is assigned afterwards (balanced greedily) — see plan.md §4.
 */
export function buildRoundRobin(input: RoundRobinInput): BuiltModel {
  const { teams, slots, divisionId } = input;
  const meetings = input.meetings ?? 1;
  const m = new LpModel();
  const pairs: [string, string][] = [];
  for (let a = 0; a < teams.length; a++)
    for (let b = a + 1; b < teams.length; b++) pairs.push([teams[a]!, teams[b]!]);

  const v = (s: number, p: number) => `y_${s}_${p}`;
  const varIndex = new Map<string, [number, number]>();
  slots.forEach((_, s) => pairs.forEach((_, p) => varIndex.set(m.binary(v(s, p)), [s, p])));

  // each pair meets exactly `meetings` times
  pairs.forEach((_, p) => m.add(`meet_${p}`, slots.map((_, s): Term => [1, v(s, p)]), "=", meetings));
  // at most one game per slot
  slots.forEach((_, s) => m.add(`slot_${s}`, pairs.map((_, p): Term => [1, v(s, p)]), "<=", 1));
  // each team plays at most once per date
  const dates = [...new Set(slots.map((x) => x.date))];
  teams.forEach((t, ti) =>
    dates.forEach((d, di) => {
      const terms: Term[] = [];
      slots.forEach((sl, s) => {
        if (sl.date !== d) return;
        pairs.forEach(([a, b], p) => (a === t || b === t) && terms.push([1, v(s, p)]));
      });
      m.add(`day_${ti}_${di}`, terms, "<=", 1);
    }),
  );
  // objective: prefer good fields
  m.objective = [];
  slots.forEach((sl, s) => {
    const w = input.fieldScore?.[sl.fieldId] ?? 0;
    if (w) pairs.forEach((_, p) => m.objective.push([w, v(s, p)]));
  });

  const decode = (values: Record<string, number>): Game[] => {
    const homeCount = new Map<string, number>();
    const games: Game[] = [];
    for (const [name, [s, p]] of varIndex) {
      if ((values[name] ?? 0) < 0.5) continue;
      const [a, b] = pairs[p]!;
      const home = (homeCount.get(a) ?? 0) <= (homeCount.get(b) ?? 0) ? a : b;
      const away = home === a ? b : a;
      homeCount.set(home, (homeCount.get(home) ?? 0) + 1);
      games.push({ slotId: slots[s]!.id, divisionId, home, away });
    }
    return games.sort((x, y) => x.slotId.localeCompare(y.slotId));
  };
  return { model: m, decode };
}

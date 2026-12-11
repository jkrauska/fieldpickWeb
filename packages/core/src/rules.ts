import type { Division, Field, Season, SlotLimit } from "./season.ts";
import { dayDiff, isWeekend, slotsForDivision, toMinutes, weekIndex, type Slot } from "./slots.ts";

/**
 * A per-team counting rule: each team in the division plays between `min` and `max` games in
 * `slotIds`. Every Spring-style rule (per day, per week, weeknights, back-to-back, day windows,
 * week 1, every weekend, field/weekday limits) reduces to one of these, so the solver and the
 * validator share exactly the same definitions.
 */
export interface CountRule {
  rule: string; // "perWeek", "backToBack", … (the validator's rule name)
  label: string;
  slotIds: string[];
  min?: number;
  max?: number;
}

/** Season-level numbers for a division: game range, opponent range, home/away gap. */
export function divisionBounds(d: Division, teamCount: number, opponentBalance = true) {
  const r = d.rules ?? {};
  const gamesLo = r.gamesMin ?? d.gamesPerTeam;
  const gamesHi = r.gamesMax ?? Math.max(d.gamesPerTeam, gamesLo);
  const balanced = opponentBounds(gamesLo, teamCount);
  const explicit = r.opponentMin !== undefined || r.opponentMax !== undefined;
  const oppLo = explicit ? (r.opponentMin ?? 0) : opponentBalance ? balanced[0] : 0;
  const oppHi = explicit ? (r.opponentMax ?? Infinity) : opponentBalance ? Math.ceil(gamesHi / (teamCount - 1)) : Infinity;
  return { gamesLo, gamesHi, oppLo, oppHi, homeAwayMaxDiff: r.homeAwayMaxDiff ?? 1 };
}

export function opponentBounds(gamesPerTeam: number, teamCount: number): [number, number] {
  const x = gamesPerTeam / (teamCount - 1);
  return [Math.floor(x), Math.ceil(x)];
}

/** Does a field/weekday/time limit apply to this slot? fieldMatch = id, location substring or region. */
export function limitMatches(lim: Pick<SlotLimit, "fieldMatch" | "weekdays" | "startMax">, slot: Slot, field: Field | undefined): boolean {
  if (lim.weekdays && !lim.weekdays.includes(slot.weekday)) return false;
  if (lim.startMax && toMinutes(slot.start) > toMinutes(lim.startMax)) return false;
  if (lim.fieldMatch) {
    const m = lim.fieldMatch;
    if (slot.fieldId !== m && !(field?.location ?? "").includes(m) && field?.region !== m) return false;
  }
  return true;
}

const WEEKNIGHTS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

/** All per-team count rules for one division, built from the slots that division may use. */
export function countRules(season: Season, divisionId: string, allSlots: Slot[]): CountRule[] {
  const d = season.divisions.find((x) => x.id === divisionId)!;
  const r = d.rules ?? {};
  const teamCount = season.teams.filter((t) => t.divisionId === divisionId).length;
  const slots = slotsForDivision(allSlots, divisionId);
  const out: CountRule[] = [];
  const ids = (pred: (s: Slot) => boolean) => slots.filter(pred).map((s) => s.id);
  const dates = [...new Set(slots.map((s) => s.date))].sort();
  const weekStart = season.weekStart ?? [...allSlots.map((s) => s.date)].sort()[0] ?? dates[0]!;
  const weeks = [...new Set(slots.map((s) => weekIndex(s.date, weekStart)))].sort((a, b) => a - b);
  const inWeek = (w: number) => (s: Slot) => weekIndex(s.date, weekStart) === w;
  // a rule that needs every team in some slots is only satisfiable with ≥ teams/2 of them
  const fits = (n: number) => n * 2 >= teamCount;

  for (const date of dates) out.push({ rule: "oneGamePerDay", label: `one game on ${date}`, slotIds: ids((s) => s.date === date), max: 1 });

  if (r.maxPerWeek !== undefined)
    for (const w of weeks) out.push({ rule: "perWeek", label: `≤${r.maxPerWeek} games in week ${w + 1}`, slotIds: ids(inWeek(w)), max: r.maxPerWeek });

  if (r.maxWeeknightsPerWeek !== undefined)
    for (const w of weeks) {
      const s = ids((x) => inWeek(w)(x) && WEEKNIGHTS.has(x.weekday));
      if (s.length) out.push({ rule: "weeknights", label: `≤${r.maxWeeknightsPerWeek} weeknight games in week ${w + 1}`, slotIds: s, max: r.maxWeeknightsPerWeek });
    }

  if (r.noBackToBack && r.noBackToBack !== "off")
    for (let i = 0; i + 1 < dates.length; i++) {
      const [a, b] = [dates[i]!, dates[i + 1]!];
      if (dayDiff(a, b) !== 1) continue;
      const satSun = slots.find((s) => s.date === a)?.weekday === "Sat";
      if (r.noBackToBack === "weekend-ok" && satSun) continue;
      out.push({ rule: "backToBack", label: `not both ${a} and ${b}`, slotIds: ids((s) => s.date === a || s.date === b), max: 1 });
    }

  for (const win of r.windows ?? [])
    for (const start of dates) {
      const inWin = dates.filter((x) => dayDiff(start, x) >= 0 && dayDiff(start, x) < win.days);
      if (inWin.length <= win.games) continue; // can't exceed it anyway (≤1 game a day)
      const set = new Set(inWin);
      out.push({ rule: "window", label: `≤${win.games} games in ${win.days} days from ${start}`, slotIds: ids((s) => set.has(s.date)), max: win.games });
    }

  if (r.playWeek1) {
    const s = ids(inWeek(0));
    if (fits(s.length)) out.push({ rule: "playWeek1", label: "plays in week 1", slotIds: s, min: 1 });
  }

  if (r.everyWeekend)
    for (const w of weeks) {
      if (w === 0) continue; // opening weekend is exempt (upstream play_every_weekend)
      const s = ids((x) => inWeek(w)(x) && isWeekend(x));
      if (s.length && fits(s.length)) out.push({ rule: "everyWeekend", label: `plays weekend of week ${w + 1}`, slotIds: s, min: 1 });
    }

  if (r.minWeekendGames !== undefined)
    out.push({ rule: "minWeekendGames", label: `≥${r.minWeekendGames} weekend games`, slotIds: ids(isWeekend), min: r.minWeekendGames });

  const fieldById = new Map(season.fields.map((f) => [f.id, f]));
  for (const lim of r.limits ?? []) {
    const s = ids((x) => limitMatches(lim, x, fieldById.get(x.fieldId)));
    if (!s.length) continue;
    const label = lim.why ?? `${lim.fieldMatch ?? ""} ${lim.weekdays?.join("/") ?? ""} ${lim.min ?? ""}–${lim.max ?? ""}`.trim();
    out.push({ rule: "limit", label, slotIds: s, min: lim.min, max: lim.max });
  }
  return out;
}

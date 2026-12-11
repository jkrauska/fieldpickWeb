import type { Game, Violation } from "./schedule.ts";
import type { Season } from "./season.ts";
import { countRules, divisionBounds } from "./rules.ts";
import { generateSlots, overlaps, pinMatches, type Slot } from "./slots.ts";

export interface ScheduleReport {
  violations: Violation[];
  /** Accepted (relaxed) link overlaps — reported, not errors. */
  notes: Violation[];
  /** team -> fieldId -> games */
  teamField: Record<string, Record<string, number>>;
  /** team -> { home, away } */
  homeAway: Record<string, { home: number; away: number }>;
}

/** Fair-share bounds for a team's appearances at a field: games × (slots at field / slots). */
export function fairShare(gamesPerTeam: number, slotsAtField: number, totalSlots: number): [number, number] {
  const x = (gamesPerTeam * slotsAtField) / totalSlots;
  return [Math.floor(x), Math.ceil(x)];
}

/** Every rule the solver enforces, checked independently on a finished schedule. */
export function validateSchedule(season: Season, games: Game[], slots: Slot[] = generateSlots(season)): ScheduleReport {
  const violations: Violation[] = [];
  const notes: Violation[] = [];
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const division = new Map(season.divisions.map((d) => [d.id, d]));
  const teamDiv = new Map(season.teams.map((t) => [t.code, t.divisionId]));
  const location = new Map(season.fields.map((f) => [f.id, f.location]));
  const minutes = (team: string) => division.get(teamDiv.get(team) ?? "")?.gameMinutes ?? 0;

  const bySlot = new Map<string, Game[]>();
  const byTeam = new Map<string, { game: Game; slot: Slot }[]>();
  const teamField: ScheduleReport["teamField"] = {};
  const homeAway: ScheduleReport["homeAway"] = {};
  const meetings = new Map<string, number>();

  for (const t of season.teams) {
    byTeam.set(t.code, []);
    teamField[t.code] = {};
    homeAway[t.code] = { home: 0, away: 0 };
  }

  for (const g of games) {
    const slot = slotById.get(g.slotId);
    if (!slot) {
      violations.push({ rule: "unknownSlot", message: `game in unknown slot ${g.slotId}`, slotIds: [g.slotId] });
      continue;
    }
    if (slot.divisions && !slot.divisions.includes(g.divisionId))
      violations.push({ rule: "slotDivision", message: `${g.divisionId} game in ${g.slotId}, reserved for ${slot.divisions.join("/")}`, slotIds: [g.slotId] });
    if (g.home === g.away) violations.push({ rule: "noSelfPlay", message: `${g.home} plays itself`, teams: [g.home], slotIds: [g.slotId] });
    for (const t of [g.home, g.away]) {
      if (teamDiv.get(t) !== g.divisionId) violations.push({ rule: "teamDivision", message: `${t} is not in ${g.divisionId}`, teams: [t] });
      byTeam.get(t)?.push({ game: g, slot });
      const tf = (teamField[t] ??= {});
      tf[slot.fieldId] = (tf[slot.fieldId] ?? 0) + 1;
    }
    (homeAway[g.home] ??= { home: 0, away: 0 }).home++;
    (homeAway[g.away] ??= { home: 0, away: 0 }).away++;
    bySlot.set(g.slotId, [...(bySlot.get(g.slotId) ?? []), g]);
    const key = [g.home, g.away].sort().join("|");
    meetings.set(key, (meetings.get(key) ?? 0) + 1);
  }

  for (const [slotId, gs] of bySlot)
    if (gs.length > 1) violations.push({ rule: "oneGamePerSlot", message: `${gs.length} games in ${slotId}`, slotIds: [slotId] });

  for (const d of season.divisions) {
    const teams = season.teams.filter((t) => t.divisionId === d.id).map((t) => t.code);
    const b = divisionBounds(d, teams.length);
    const [lo, hi] = [b.oppLo, b.oppHi];
    const rules = countRules(season, d.id, slots);
    for (const t of teams) {
      const list = byTeam.get(t)!;
      if (list.length < b.gamesLo || list.length > b.gamesHi)
        violations.push({ rule: "gamesPerTeam", message: `${t} has ${list.length} games, expected ${b.gamesLo === b.gamesHi ? b.gamesLo : `${b.gamesLo}–${b.gamesHi}`}`, teams: [t] });
      const mine = new Set(list.map(({ slot }) => slot.id));
      for (const r of rules) {
        const n = r.slotIds.reduce((a, id) => a + (mine.has(id) ? 1 : 0), 0);
        if ((r.max !== undefined && n > r.max) || (r.min !== undefined && n < r.min))
          violations.push({ rule: r.rule, message: `${t}: ${r.label} (has ${n})`, teams: [t], slotIds: r.slotIds.filter((id) => mine.has(id)) });
      }
      const ha = homeAway[t]!;
      if (Math.abs(ha.home - ha.away) > b.homeAwayMaxDiff)
        violations.push({ rule: "homeAwayBalance", message: `${t} is ${ha.home} home / ${ha.away} away`, teams: [t] });
    }
    for (let i = 0; i < teams.length; i++)
      for (let j = i + 1; j < teams.length; j++) {
        const n = meetings.get([teams[i]!, teams[j]!].sort().join("|")) ?? 0;
        if (n < lo || n > hi)
          violations.push({ rule: "opponentBalance", message: `${teams[i]} vs ${teams[j]}: ${n} games (want ${lo}–${hi === Infinity ? "any" : hi})`, teams: [teams[i]!, teams[j]!] });
      }
  }

  for (const link of season.links) {
    const a = byTeam.get(link.a) ?? [];
    const b = byTeam.get(link.b) ?? [];
    for (const x of a)
      for (const y of b) {
        if (x.slot.date !== y.slot.date) continue;
        if (!overlaps(x.slot.start, minutes(link.a), y.slot.start, minutes(link.b), link.bufferMinutes ?? 0)) continue;
        const v: Violation = {
          rule: "teamLink",
          message: `${link.label ?? "linked teams"}: ${link.a} (${x.slot.start} ${x.slot.fieldId}) overlaps ${link.b} (${y.slot.start} ${y.slot.fieldId}) on ${x.slot.date}`,
          teams: [link.a, link.b],
          slotIds: [x.slot.id, y.slot.id],
        };
        (link.relaxed ? notes : violations).push(v);
      }
  }

  for (const pin of season.pins) {
    if (!pin.enabled) continue;
    const n = (byTeam.get(pin.team) ?? []).filter(({ slot }) => pinMatches(pin, slot, (f) => location.get(f) ?? "")).length;
    const ok = pin.op === "==" ? n === pin.n : pin.op === "<=" ? n <= pin.n : n >= pin.n;
    if (!ok) violations.push({ rule: "pin", message: `pin "${pin.why}": ${pin.team} has ${n}, want ${pin.op} ${pin.n}`, teams: [pin.team] });
  }

  return { violations, notes, teamField, homeAway };
}

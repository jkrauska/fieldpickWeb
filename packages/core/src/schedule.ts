export interface Game {
  slotId: string;
  divisionId: string;
  home: string;
  away: string;
}

export interface Violation {
  rule: string;
  message: string;
  teams?: string[];
  slotIds?: string[];
}

/** Baseline structural checks; the full rule set (ported from checks.py) lands in phase 1. */
export function validateBasics(games: Game[], gamesPerTeam: Map<string, number>): Violation[] {
  const v: Violation[] = [];
  const bySlot = new Map<string, Game[]>();
  const byTeamDate = new Map<string, Game[]>();
  const counts = new Map<string, number>();

  for (const g of games) {
    if (g.home === g.away) v.push({ rule: "noSelfPlay", message: `${g.home} plays itself`, teams: [g.home], slotIds: [g.slotId] });
    bySlot.set(g.slotId, [...(bySlot.get(g.slotId) ?? []), g]);
    const date = g.slotId.split("|")[0]!;
    for (const t of [g.home, g.away]) {
      counts.set(t, (counts.get(t) ?? 0) + 1);
      const k = `${t}|${date}`;
      byTeamDate.set(k, [...(byTeamDate.get(k) ?? []), g]);
    }
  }
  for (const [slotId, gs] of bySlot) {
    if (gs.length > 1) v.push({ rule: "oneGamePerSlot", message: `${gs.length} games in ${slotId}`, slotIds: [slotId] });
  }
  for (const [k, gs] of byTeamDate) {
    if (gs.length > 1) {
      const [team, date] = k.split("|");
      v.push({ rule: "oneGamePerDay", message: `${team} plays ${gs.length} games on ${date}`, teams: [team!], slotIds: gs.map((g) => g.slotId) });
    }
  }
  for (const [team, want] of gamesPerTeam) {
    const got = counts.get(team) ?? 0;
    if (got !== want) v.push({ rule: "gamesPerTeam", message: `${team} has ${got} games, expected ${want}`, teams: [team] });
  }
  return v;
}

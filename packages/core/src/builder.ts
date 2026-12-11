import type { Season } from "./season.ts";
import { dayDiff, generateSlots } from "./slots.ts";

/** Add whole days to an ISO date (UTC, so DST never shifts it). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The day the season's week 1 starts: weekStart, else its first slot date. */
export function seasonStart(s: Season): string {
  return s.weekStart ?? generateSlots(s)[0]?.date ?? s.blackouts[0] ?? "2000-01-01";
}

/** Days to move `from` onto `target`, snapped to whole weeks so every weekday stays put. */
export function weekShift(from: string, target: string): number {
  return Math.round(dayDiff(from, target) / 7) * 7;
}

export interface CloneOptions {
  id: string;
  name: string;
  /** New first day of week 1. Snapped to the template's weekday (whole-week shift). */
  start: string;
  /** Replaces the shifted blackouts when given. */
  blackouts?: string[];
  /** Per division: team count, games per team, game minutes. Omitted = unchanged. */
  divisions?: Record<string, { teams?: number; gamesPerTeam?: number; gameMinutes?: number }>;
  /** Coach links name specific teams, which change every season. Default: drop them. */
  keepLinks?: boolean;
  /** Team pins (requests, blackouts) are season-specific too. Default: drop them. */
  keepPins?: boolean;
  source?: string;
}

/**
 * Start a new season from an old one: same fields, availability pattern, rules and solve plan,
 * every date moved by whole weeks, then team counts / games edited. Team codes are regenerated
 * as <prefix>_NN, keeping the template's prefix for each division.
 */
export function cloneSeason(src: Season, o: CloneOptions): Season {
  const shift = weekShift(seasonStart(src), o.start);
  const mv = (d: string) => addDays(d, shift);
  const mvOpt = (d?: string) => (d ? mv(d) : undefined);

  const divisions = src.divisions.map((d) => {
    const e = o.divisions?.[d.id] ?? {};
    const gamesPerTeam = e.gamesPerTeam ?? d.gamesPerTeam;
    const rules = d.rules && e.gamesPerTeam !== undefined
      ? { ...d.rules, gamesMin: d.rules.gamesMin !== undefined ? gamesPerTeam : undefined, gamesMax: d.rules.gamesMax !== undefined ? gamesPerTeam : undefined }
      : d.rules;
    return { ...d, gamesPerTeam, gameMinutes: e.gameMinutes ?? d.gameMinutes, ...(rules ? { rules } : {}) };
  });

  const teams = src.divisions.flatMap((d) => {
    const old = src.teams.filter((t) => t.divisionId === d.id);
    const n = o.divisions?.[d.id]?.teams ?? old.length;
    // prefix = the code minus its trailing number ("Majors_AL_01" -> "Majors_AL" is too specific; use the common prefix)
    const prefix = commonPrefix(old.map((t) => t.code.replace(/_?\d+$/, ""))) || d.id;
    return Array.from({ length: n }, (_, i) => ({ code: `${prefix}_${String(i + 1).padStart(2, "0")}`, divisionId: d.id }));
  });
  const codes = new Set(teams.map((t) => t.code));

  return {
    ...src,
    id: o.id,
    name: o.name,
    weekStart: mv(seasonStart(src)),
    blackouts: o.blackouts ?? src.blackouts.map(mv),
    availability: src.availability.map((t) => ({
      ...t,
      from: mvOpt(t.from),
      to: mvOpt(t.to),
      dates: t.dates?.map(mv),
    })),
    divisions,
    teams,
    links: o.keepLinks ? src.links.filter((l) => codes.has(l.a) && codes.has(l.b)) : [],
    pins: o.keepPins ? src.pins.filter((p) => codes.has(p.team)).map((p) => ({ ...p, date: mvOpt(p.date), dateTo: mvOpt(p.dateTo) })) : [],
    source: o.source ?? `cloned from ${src.name} (dates moved ${shift / 7} weeks)`,
  };
}

function commonPrefix(xs: string[]): string {
  if (!xs.length) return "";
  let p = xs[0]!;
  for (const x of xs) while (!x.startsWith(p)) p = p.slice(0, -1);
  return p.replace(/_+$/, "");
}

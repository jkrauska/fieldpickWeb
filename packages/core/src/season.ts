import { z } from "zod";

/** ISO date "2027-03-06" and 24h time "09:00". */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^\d{2}:\d{2}$/);
const weekday = z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
export type Weekday = z.infer<typeof weekday>;

export const Field = z.object({
  id: z.string(), // stable code, e.g. "TEP1"
  location: z.string(), // "Tepper"
  name: z.string(), // "Field 1"
  lat: z.number().optional(),
  lng: z.number().optional(),
  size: z.enum(["46/60", "50/70", "60/90"]).optional(),
  surface: z.enum(["grass", "turf", "dirt"]).optional(),
  infield: z.enum(["grass", "dirt", "turf"]).optional(),
  lights: z.boolean().optional(),
  quality: z.enum(["good", "ok", "bad"]).default("ok"),
  region: z.string().optional(),
  notes: z.string().optional(),
});
export type Field = z.infer<typeof Field>;

/** A recurring block of field time: on `weekday`s between dates, games start at `starts`. */
export const AvailabilityTemplate = z
  .object({
    fieldId: z.string(),
    weekdays: z.array(weekday).min(1),
    /** Either a date range… */
    from: isoDate.optional(),
    to: isoDate.optional(),
    /** …or an explicit list of dates (one-off weeks, venue swaps). */
    dates: z.array(isoDate).optional(),
    starts: z.array(hhmm).min(1),
    divisions: z.array(z.string()).optional(), // restrict to these division ids
  })
  .refine((t) => (t.from && t.to) || t.dates, { message: "availability needs from/to or dates" });
export type AvailabilityTemplate = z.infer<typeof AvailabilityTemplate>;

/** A per-team count limit on a subset of a division's slots (a field, a weekday, a region…). */
export const SlotLimit = z.object({
  /** Field id, or substring of a field's location, or region (e.g. "TI"). Omit = any field. */
  fieldMatch: z.string().optional(),
  weekdays: z.array(weekday).optional(),
  startMax: hhmm.optional(),
  min: z.number().int().nonnegative().optional(),
  max: z.number().int().nonnegative().optional(),
  why: z.string().optional(),
});
export type SlotLimit = z.infer<typeof SlotLimit>;

/**
 * Optional per-division scheduling rules (Spring-style). Anything left out falls back to the
 * season-wide defaults: exactly gamesPerTeam games, ≤1 game per date, balanced opponents,
 * home/away within 1.
 */
export const DivisionRules = z.object({
  /** Games per team range; default exactly gamesPerTeam. When min < max, more games are preferred. */
  gamesMin: z.number().int().nonnegative().optional(),
  gamesMax: z.number().int().positive().optional(),
  /** Meetings per pair; default the balanced floor/ceil of games ÷ opponents. */
  opponentMin: z.number().int().nonnegative().optional(),
  opponentMax: z.number().int().positive().optional(),
  homeAwayMaxDiff: z.number().int().nonnegative().optional(),
  /** Weeks run 7 days from season.weekStart. */
  maxPerWeek: z.number().int().positive().optional(),
  /** Mon–Fri games per week. */
  maxWeeknightsPerWeek: z.number().int().nonnegative().optional(),
  /** No games on consecutive days; "weekend-ok" allows Sat+Sun. */
  noBackToBack: z.enum(["off", "on", "weekend-ok"]).optional(),
  /** At most `games` in any `days` consecutive days, e.g. {games: 2, days: 5}. */
  windows: z.array(z.object({ games: z.number().int().positive(), days: z.number().int().positive() })).optional(),
  /** Every team plays in the first week that has slots for the division. */
  playWeek1: z.boolean().optional(),
  /** ≥1 Sat/Sun game in every week after week 1 that has weekend slots for the division. */
  everyWeekend: z.boolean().optional(),
  /** ≥ this many Sat/Sun games per team over the season. */
  minWeekendGames: z.number().int().nonnegative().optional(),
  /** Per-team min/max games in a subset of slots (fields, weekdays, early starts, regions). */
  limits: z.array(SlotLimit).optional(),
});
export type DivisionRules = z.infer<typeof DivisionRules>;

export const Division = z.object({
  id: z.string(), // "Majors"
  name: z.string(),
  gamesPerTeam: z.number().int().positive(),
  gameMinutes: z.number().int().positive(),
  rules: DivisionRules.optional(),
});
export type Division = z.infer<typeof Division>;

export const Team = z.object({
  code: z.string(), // "Majors_07" — codes only, never people's names
  divisionId: z.string(),
  displayName: z.string().optional(),
});
export type Team = z.infer<typeof Team>;

/** Two teams that must not play at overlapping times (shared coach, siblings, …). */
export const TeamLink = z.object({
  a: z.string(),
  b: z.string(),
  kind: z.enum(["coach", "family", "other"]).default("coach"),
  label: z.string().optional(),
  /** Accepted overlap: kept for reporting but not enforced. */
  relaxed: z.boolean().optional(),
  /** Minutes needed between the two games (travel). */
  bufferMinutes: z.number().int().nonnegative().optional(),
});
export type TeamLink = z.infer<typeof TeamLink>;

/** Force a team's game count in matching slots: e.g. "Majors_09 plays at 09:00 on 9/13". */
export const Pin = z.object({
  team: z.string(),
  date: isoDate.optional(),
  /** With `date`: an inclusive date range (team blackouts). */
  dateTo: isoDate.optional(),
  weekdays: z.array(weekday).optional(),
  start: hhmm.optional(),
  startMax: hhmm.optional(),
  /** Matches a field id exactly or a substring of its location ("Tepper"). */
  fieldMatch: z.string().optional(),
  op: z.enum(["==", "<=", ">="]),
  n: z.number().int().nonnegative(),
  why: z.string(),
  /** request = a league ask; workaround = a hint added to help an older solver. */
  kind: z.enum(["request", "workaround"]).default("request"),
  enabled: z.boolean().default(true),
});
export type Pin = z.infer<typeof Pin>;

export const Season = z.object({
  id: z.string(),
  leagueId: z.string(),
  name: z.string(),
  blackouts: z.array(isoDate).default([]),
  /** First day of week 1 (weekly rules count 7-day weeks from here). Default: first slot date. */
  weekStart: isoDate.optional(),
  fields: z.array(Field),
  availability: z.array(AvailabilityTemplate),
  divisions: z.array(Division),
  teams: z.array(Team),
  links: z.array(TeamLink).default([]),
  pins: z.array(Pin).default([]),
  /** Groups of division ids solved together, in order. Missing divisions are appended. */
  solvePlan: z.array(z.array(z.string())).optional(),
  source: z.string().optional(),
});
export type Season = z.infer<typeof Season>;
export type SeasonInput = z.input<typeof Season>;

export function parseSeason(input: unknown): Season {
  return Season.parse(input);
}

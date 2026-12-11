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

export const Division = z.object({
  id: z.string(), // "Majors"
  name: z.string(),
  gamesPerTeam: z.number().int().positive(),
  gameMinutes: z.number().int().positive(),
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

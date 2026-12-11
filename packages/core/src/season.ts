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
export const AvailabilityTemplate = z.object({
  fieldId: z.string(),
  weekdays: z.array(weekday).min(1),
  from: isoDate,
  to: isoDate,
  starts: z.array(hhmm).min(1),
  divisions: z.array(z.string()).optional(), // restrict to these division ids
});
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

export const Season = z.object({
  id: z.string(),
  leagueId: z.string(),
  name: z.string(),
  blackouts: z.array(isoDate).default([]),
  fields: z.array(Field),
  availability: z.array(AvailabilityTemplate),
  divisions: z.array(Division),
  teams: z.array(Team),
});
export type Season = z.infer<typeof Season>;
export type SeasonInput = z.input<typeof Season>;

export function parseSeason(input: unknown): Season {
  return Season.parse(input);
}

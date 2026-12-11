import type { Season, Weekday } from "./season.ts";

export interface Slot {
  id: string; // "2027-03-06|TEP1|09:00"
  date: string;
  weekday: Weekday;
  fieldId: string;
  start: string;
  /** Division ids allowed in this slot; undefined = any. */
  divisions?: string[];
}

const WEEKDAYS: Weekday[] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Inclusive list of ISO dates, computed in UTC so DST never shifts a day. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function weekdayOf(date: string): Weekday {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

/** Expand availability templates into concrete slots, minus blackouts, sorted and de-duplicated. */
export function generateSlots(season: Season): Slot[] {
  const blackouts = new Set(season.blackouts);
  const byId = new Map<string, Slot>();
  for (const t of season.availability) {
    for (const date of dateRange(t.from, t.to)) {
      if (blackouts.has(date)) continue;
      const wd = weekdayOf(date);
      if (!t.weekdays.includes(wd)) continue;
      for (const start of t.starts) {
        const id = `${date}|${t.fieldId}|${start}`;
        byId.set(id, { id, date, weekday: wd, fieldId: t.fieldId, start, divisions: t.divisions });
      }
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function slotsForDivision(slots: Slot[], divisionId: string): Slot[] {
  return slots.filter((s) => !s.divisions || s.divisions.includes(divisionId));
}

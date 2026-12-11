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
    const dates = t.dates ?? dateRange(t.from!, t.to!);
    for (const date of dates) {
      if (blackouts.has(date)) continue;
      const wd = weekdayOf(date);
      if (!t.weekdays.includes(wd)) continue;
      for (const start of t.starts) {
        const id = `${date}|${t.fieldId}|${start}`;
        const prev = byId.get(id);
        // Two templates for one slot (e.g. a field shared by Juniors and Seniors) merge their divisions.
        const divisions = prev && (!prev.divisions || !t.divisions) ? undefined : [...new Set([...(prev?.divisions ?? []), ...(t.divisions ?? [])])];
        byId.set(id, { id, date, weekday: wd, fieldId: t.fieldId, start, divisions: t.divisions || prev ? divisions : undefined });
      }
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function slotsForDivision(slots: Slot[], divisionId: string): Slot[] {
  return slots.filter((s) => !s.divisions || s.divisions.includes(divisionId));
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 60 + m!;
}

export function fromMinutes(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** Do two games on the same date overlap (with an optional gap requirement)? */
export function overlaps(aStart: string, aMinutes: number, bStart: string, bMinutes: number, bufferMinutes = 0): boolean {
  const a0 = toMinutes(aStart), b0 = toMinutes(bStart);
  return a0 < b0 + bMinutes + bufferMinutes && b0 < a0 + aMinutes + bufferMinutes;
}

export function pinMatches(
  pin: { date?: string; dateTo?: string; weekdays?: Weekday[]; start?: string; startMax?: string; fieldMatch?: string },
  slot: Slot,
  fieldLocation: (fieldId: string) => string,
): boolean {
  if (pin.date && (pin.dateTo ? slot.date < pin.date || slot.date > pin.dateTo : slot.date !== pin.date)) return false;
  if (pin.weekdays && !pin.weekdays.includes(slot.weekday)) return false;
  if (pin.start && slot.start !== pin.start) return false;
  if (pin.startMax && toMinutes(slot.start) > toMinutes(pin.startMax)) return false;
  if (pin.fieldMatch && slot.fieldId !== pin.fieldMatch && !fieldLocation(slot.fieldId).includes(pin.fieldMatch)) return false;
  return true;
}

/** 0-based week index of a date, 7-day weeks from `weekStart`. */
export function weekIndex(date: string, weekStart: string): number {
  return Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 864e5 / 7);
}

/** Whole days between two ISO dates (b − a). */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
}

export const isWeekend = (s: Slot) => s.weekday === "Sat" || s.weekday === "Sun";

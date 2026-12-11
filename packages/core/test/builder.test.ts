import { describe, expect, it } from "vitest";
import { cloneSeason, generateSlots, parseSeason, seasonStart, slotsForDivision, validateSchedule } from "../src/index.ts";
import spring26 from "../../../fixtures/spring-2026.json";
import spring25 from "../../../fixtures/spring-2025.json";

describe("cloneSeason", () => {
  const src = parseSeason(spring26);

  it("moves every date by whole weeks, keeping weekdays and slot count", () => {
    const s = parseSeason(cloneSeason(src, { id: "spring-2027", name: "Spring 2027", start: "2027-03-06" }));
    expect(seasonStart(s)).toBe("2027-03-06");
    const a = generateSlots(src);
    const b = generateSlots(s);
    expect(b.length).toBe(a.length);
    expect(b.map((x) => x.weekday)).toEqual(a.map((x) => x.weekday));
    expect(s.blackouts).toEqual(["2027-04-03", "2027-04-04"]);
  });

  it("snaps a mid-week start to the template's weekday", () => {
    const s = cloneSeason(src, { id: "x", name: "x", start: "2027-03-04" }); // a Thursday
    expect(s.weekStart).toBe("2027-03-06");
  });

  it("regenerates teams, drops links/pins by default, and keeps division prefixes", () => {
    const s = parseSeason(cloneSeason(src, { id: "x", name: "x", start: "2027-03-06", divisions: { MJ: { teams: 8 }, TB: { teams: 14 } } }));
    expect(s.teams.filter((t) => t.divisionId === "MJ").map((t) => t.code)).toEqual(Array.from({ length: 8 }, (_, i) => `Majors_0${i + 1}`));
    expect(s.teams.filter((t) => t.divisionId === "TB")).toHaveLength(14);
    expect(s.links).toEqual([]);
    expect(s.pins).toEqual([]);
  });

  it("keeps the AL/NL-free common prefix for 2025-style codes", () => {
    const s = cloneSeason(parseSeason(spring25), { id: "x", name: "x", start: "2026-02-28" });
    expect(s.teams.find((t) => t.divisionId === "MJ")!.code).toBe("Majors_01");
  });

  it("a cloned season still has room for every division", () => {
    const s = parseSeason(cloneSeason(src, { id: "x", name: "x", start: "2027-03-06" }));
    const slots = generateSlots(s);
    for (const d of s.divisions) {
      const n = s.teams.filter((t) => t.divisionId === d.id).length;
      expect(slotsForDivision(slots, d.id).length).toBeGreaterThanOrEqual(Math.ceil((n * (d.rules?.gamesMin ?? d.gamesPerTeam)) / 2));
    }
    expect(validateSchedule(s, []).violations.length).toBeGreaterThan(0); // empty schedule obviously fails
  });
});

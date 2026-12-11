import { describe, expect, it } from "vitest";
import { generateSlots, parseSeason, slotsForDivision, validateBasics, weekdayOf } from "../src/index.ts";
import tiny from "../../../fixtures/tiny-season.json";

describe("slot generation", () => {
  const season = parseSeason(tiny);
  const slots = generateSlots(season);

  it("knows weekdays without timezone drift", () => {
    expect(weekdayOf("2027-03-06")).toBe("Sat");
    expect(weekdayOf("2027-03-14")).toBe("Sun"); // US DST change day
  });

  it("expands templates and skips blackouts", () => {
    // 3 Saturdays (3/6, 3/13, 3/20) minus blackout 3/13 = 2 dates; 2 fields × 2 starts
    expect(slots).toHaveLength(2 * 2 * 2);
    expect(slots.some((s) => s.date === "2027-03-13")).toBe(false);
  });

  it("restricts slots to divisions", () => {
    expect(slotsForDivision(slots, "Majors").every((s) => !s.divisions || s.divisions.includes("Majors"))).toBe(true);
    expect(slotsForDivision(slots, "TeeBall").length).toBeLessThan(slots.length);
  });
});

describe("basic validation", () => {
  it("flags double bookings and wrong game counts", () => {
    const v = validateBasics(
      [
        { slotId: "2027-03-06|A1|09:00", divisionId: "Majors", home: "Majors_01", away: "Majors_02" },
        { slotId: "2027-03-06|A1|09:00", divisionId: "Majors", home: "Majors_03", away: "Majors_04" },
        { slotId: "2027-03-06|B1|12:00", divisionId: "Majors", home: "Majors_01", away: "Majors_03" },
      ],
      new Map([["Majors_01", 1], ["Majors_02", 1], ["Majors_03", 1], ["Majors_04", 1]]),
    );
    expect(v.map((x) => x.rule).sort()).toEqual(["gamesPerTeam", "gamesPerTeam", "oneGamePerDay", "oneGamePerDay", "oneGamePerSlot"]);
  });
});

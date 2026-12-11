import { describe, expect, it } from "vitest";
import { generateSlots, parseSeason, slotsForDivision, validateSchedule, type Game } from "../src/index.ts";
import fall from "../../../fixtures/fall-2026.json";
import spring26 from "../../../fixtures/spring-2026.json";
import spring25 from "../../../fixtures/spring-2025.json";
import published25 from "../../../fixtures/spring-2025.published.json";

describe("season fixtures", () => {
  it.each([
    ["fall-2026", fall, 369],
    ["spring-2026", spring26, 508],
    ["spring-2025", spring25, 505],
  ])("%s parses and every division has room for its games", (_, raw, slotCount) => {
    const s = parseSeason(raw);
    const slots = generateSlots(s);
    expect(slots.length).toBe(slotCount);
    for (const d of s.divisions) {
      const n = s.teams.filter((t) => t.divisionId === d.id).length;
      const need = Math.ceil((n * (d.rules?.gamesMin ?? d.gamesPerTeam)) / 2);
      expect(slotsForDivision(slots, d.id).length, d.id).toBeGreaterThanOrEqual(need);
    }
  });

  it("the published Spring 2025 schedule passes every rule in its fixture", () => {
    const s = parseSeason(spring25);
    const r = validateSchedule(s, published25 as Game[]);
    expect(r.violations).toEqual([]);
  });
});

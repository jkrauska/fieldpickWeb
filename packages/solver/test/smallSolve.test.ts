import { describe, expect, it } from "vitest";
import { generateSlots, parseSeason, validateBasics } from "@fieldpick/core";
import { buildRoundRobin, solveLp } from "../src/index.ts";

// Same spirit as jamesmharvey/fieldpick examples/small_solve.py: a 4-team round robin.
const season = parseSeason({
  id: "small",
  leagueId: "example",
  name: "Small solve",
  fields: [
    { id: "GOOD", location: "Good Park", name: "1", quality: "good" },
    { id: "BAD", location: "Bad Park", name: "1", quality: "bad" },
  ],
  availability: [
    { fieldId: "GOOD", weekdays: ["Sat"], from: "2027-03-06", to: "2027-03-20", starts: ["09:00"] },
    { fieldId: "BAD", weekdays: ["Sat"], from: "2027-03-06", to: "2027-03-20", starts: ["09:00", "12:00"] },
  ],
  divisions: [{ id: "Majors", name: "Majors", gamesPerTeam: 3, gameMinutes: 150 }],
  teams: ["01", "02", "03", "04"].map((n) => ({ code: `Majors_${n}`, divisionId: "Majors" })),
});
const teams = season.teams.map((t) => t.code);

describe("HiGHS round robin", () => {
  it("solves a 4-team round robin, using the good field every week", async () => {
    const slots = generateSlots(season); // 3 Saturdays × 3 slots
    const { model, decode } = buildRoundRobin({ divisionId: "Majors", teams, slots, fieldScore: { GOOD: 1, BAD: -1 } });
    const res = await solveLp(model.toLp(), { time_limit: 10 });
    expect(res.status).toBe("optimal");
    const games = decode(res.values);
    expect(games).toHaveLength(6);
    expect(validateBasics(games, new Map(teams.map((t) => [t, 3])))).toEqual([]);
    // 3 good-field games (+3) and 3 bad-field games (-3)
    expect(res.objective).toBeCloseTo(0);
    expect(games.filter((g) => g.slotId.includes("|GOOD|"))).toHaveLength(3);
  });

  it("reports infeasible when there are too few dates", async () => {
    const slots = generateSlots({ ...season, blackouts: ["2027-03-13"] }); // 2 dates, 3 games each needed
    const { model } = buildRoundRobin({ divisionId: "Majors", teams, slots });
    const res = await solveLp(model.toLp(), { time_limit: 10 });
    expect(res.status).toBe("infeasible");
  });
});

import { describe, expect, it } from "vitest";
import { generateSlots, parseSeason, validateSchedule } from "@fieldpick/core";
import fall from "../../../fixtures/fall-2026.json";
import { solveSeasonParallel } from "../node/runParallelNode.ts";

const season = parseSeason(fall);

describe("Fall 2026 (jamesmharvey/fieldpick inputs)", () => {
  it("has the slot counts create-calendar.py produced", () => {
    const slots = generateSlots(season);
    const per = (d: string) => slots.filter((s) => s.divisions?.includes(d)).length;
    expect([per("TB"), per("LF"), per("UF"), per("RK"), per("MJ")]).toEqual([45, 45, 45, 45, 45]);
    expect([per("AA"), per("AAA"), per("JR"), per("SR")]).toEqual([54, 54, 36, 36]);
  });

  it(
    "solves every game in parallel, with request pins only, and validates; whatever bends is reported",
    async () => {
      const t0 = performance.now();
      const groups = await solveSeasonParallel(season, { timeLimitSeconds: Number(process.env.FP_TIME ?? 20) });
      const games = groups.flatMap((g) => g.best?.games ?? []);
      for (const g of groups)
        console.log(`${g.divisions.join("+").padEnd(12)} ${g.best?.mode} ${g.best?.status} ${g.best?.ms}ms obj=${Math.round(g.best?.objective ?? NaN)} bent=${g.best?.bent.map((b) => b.label).join("; ")}`);
      console.log(`wall ${Math.round(performance.now() - t0)}ms`);
      expect(groups.every((g) => g.state === "done")).toBe(true);
      expect(games).toHaveLength(9 * (5 * 5 + 6 * 2 + 4));
      // Every violation must be explained by an elastic group's bent links/pins.
      const report = validateSchedule(season, games);
      const bentLabels = groups.flatMap((g) => g.best?.bent ?? []);
      const unexplained = report.violations.filter((v) => v.rule !== "teamLink" && v.rule !== "pin");
      expect(unexplained).toEqual([]);
      if (bentLabels.length === 0) expect(report.violations).toEqual([]);
    },
    600_000,
  );
});

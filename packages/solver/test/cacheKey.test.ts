import { describe, expect, it } from "vitest";
import { parseSeason } from "@fieldpick/core";
import fall from "../../../fixtures/fall-2026.json";
import { DEFAULT_OPTIONS, groupCacheKey, stableStringify } from "../src/index.ts";

const season = parseSeason(fall);

describe("group cache key", () => {
  it("ignores key order", () => {
    expect(stableStringify({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe(stableStringify({ a: [2, { c: 4, d: 3 }], b: 1 }));
  });

  it("is stable, and changes only with inputs that matter to the group", async () => {
    const k1 = await groupCacheKey(season, ["TB"], [], DEFAULT_OPTIONS);
    expect(await groupCacheKey(parseSeason(fall), ["TB"], [], DEFAULT_OPTIONS)).toBe(k1);
    // toggling a Majors pin doesn't touch Tee Ball
    const mjPin = season.pins.findIndex((p) => p.team.startsWith("Majors"));
    const other = { ...season, pins: season.pins.map((p, i) => (i === mjPin ? { ...p, enabled: !p.enabled } : p)) };
    expect(await groupCacheKey(other, ["TB"], [], DEFAULT_OPTIONS)).toBe(k1);
    // relaxing a Tee Ball coach link does
    const tbLink = season.links.findIndex((l) => !l.relaxed && (l.a.startsWith("TeeBall") || l.b.startsWith("TeeBall")));
    const relaxed = { ...season, links: season.links.map((l, i) => (i === tbLink ? { ...l, relaxed: true } : l)) };
    expect(await groupCacheKey(relaxed, ["TB"], [], DEFAULT_OPTIONS)).not.toBe(k1);
    expect(await groupCacheKey(season, ["TB"], [], { ...DEFAULT_OPTIONS, fieldBalanceWeight: 3 })).not.toBe(k1);
  });
});

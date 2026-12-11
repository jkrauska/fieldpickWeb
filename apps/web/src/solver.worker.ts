/// <reference lib="webworker" />
import { generateSlots, parseSeason, validateBasics } from "@fieldpick/core";
import { buildRoundRobin, loadHighs, solveLp } from "@fieldpick/solver";
import wasmUrl from "highs/runtime?url";

export interface DemoRequest {
  teams: number;
}
export type DemoResponse =
  | { ok: true; ms: number; status: string; games: { slotId: string; home: string; away: string }[]; violations: number }
  | { ok: false; error: string };

self.onmessage = async (e: MessageEvent<DemoRequest>) => {
  try {
    await loadHighs({ locateFile: () => wasmUrl });
    const n = e.data.teams;
    const weeks = n - 1 + (n % 2);
    const end = new Date(Date.UTC(2027, 2, 6 + 7 * (weeks - 1))).toISOString().slice(0, 10);
    const season = parseSeason({
      id: "demo",
      leagueId: "demo",
      name: "Demo",
      fields: [
        { id: "GOOD", location: "Good Park", name: "1", quality: "good" },
        { id: "OK", location: "Ok Park", name: "1" },
      ],
      availability: [
        { fieldId: "GOOD", weekdays: ["Sat"], from: "2027-03-06", to: end, starts: ["09:00", "12:00", "15:00"] },
        { fieldId: "OK", weekdays: ["Sat"], from: "2027-03-06", to: end, starts: ["09:00", "12:00", "15:00"] },
      ],
      divisions: [{ id: "Demo", name: "Demo", gamesPerTeam: n - 1, gameMinutes: 150 }],
      teams: Array.from({ length: n }, (_, i) => ({ code: `Team_${String(i + 1).padStart(2, "0")}`, divisionId: "Demo" })),
    });
    const teams = season.teams.map((t) => t.code);
    const t0 = performance.now();
    const { model, decode } = buildRoundRobin({
      divisionId: "Demo",
      teams,
      slots: generateSlots(season),
      fieldScore: { GOOD: 1 },
    });
    const res = await solveLp(model.toLp(), { time_limit: 30 });
    const games = decode(res.values);
    const violations = validateBasics(games, new Map(teams.map((t) => [t, n - 1]))).length;
    self.postMessage({ ok: true, ms: Math.round(performance.now() - t0), status: res.status, games, violations } satisfies DemoResponse);
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) } satisfies DemoResponse);
  }
};

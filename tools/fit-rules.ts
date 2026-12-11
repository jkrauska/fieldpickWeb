// Drop candidate division rules that a published schedule breaks, so a fixture built from a
// published season only asks for what that season actually achieved.
// Usage: npx tsx tools/fit-rules.ts fixtures/spring-2025.json fixtures/spring-2025.published.json
import { readFileSync, writeFileSync } from "node:fs";
import { generateSlots, parseSeason, validateSchedule, type DivisionRules, type Game } from "../packages/core/src/index.ts";

const [seasonPath, gamesPath] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(seasonPath!, "utf8"));
const games: Game[] = JSON.parse(readFileSync(gamesPath!, "utf8"));
const RULE_KEY: Record<string, keyof DivisionRules> = {
  perWeek: "maxPerWeek", weeknights: "maxWeeknightsPerWeek", backToBack: "noBackToBack",
  playWeek1: "playWeek1", everyWeekend: "everyWeekend", minWeekendGames: "minWeekendGames",
};
const notes: string[] = [];

for (let pass = 0; pass < 20; pass++) {
  const season = parseSeason(raw);
  const slots = generateSlots(season);
  const report = validateSchedule(season, games, slots);
  const teamDiv = new Map(season.teams.map((t) => [t.code, t.divisionId]));
  let changed = false;
  const fails = new Map<string, Set<string>>(); // div -> rule names
  for (const v of report.violations) {
    const d = teamDiv.get(v.teams?.[0] ?? "") ?? "?";
    (fails.get(d) ?? fails.set(d, new Set()).get(d)!).add(v.rule === "window" ? `window:${v.message.match(/≤(\d+) games in (\d+) days/)?.slice(1).join("/")}` : v.rule);
  }
  for (const [d, rules] of fails) {
    const div = raw.divisions.find((x: { id: string }) => x.id === d);
    if (!div) continue;
    const r: DivisionRules = (div.rules ??= {});
    for (const rule of rules) {
      if (rule === "homeAwayBalance") {
        const diffs = season.teams.filter((t) => t.divisionId === d).map((t) => Math.abs(report.homeAway[t.code]!.home - report.homeAway[t.code]!.away));
        r.homeAwayMaxDiff = Math.max(...diffs);
        notes.push(`${d}: home/away gap up to ${r.homeAwayMaxDiff}`);
      } else if (rule === "opponentBalance") {
        const teams = season.teams.filter((t) => t.divisionId === d).map((t) => t.code);
        const meet = new Map<string, number>();
        for (const g of games) if (g.divisionId === d) meet.set([g.home, g.away].sort().join("|"), (meet.get([g.home, g.away].sort().join("|")) ?? 0) + 1);
        const counts = teams.flatMap((a, i) => teams.slice(i + 1).map((b) => meet.get([a, b].sort().join("|")) ?? 0));
        r.opponentMin = Math.min(...counts);
        r.opponentMax = Math.max(...counts);
        notes.push(`${d}: opponents meet ${r.opponentMin}–${r.opponentMax} times`);
      } else if (rule.startsWith("window:")) {
        const [g, days] = rule.slice(7).split("/").map(Number);
        r.windows = (r.windows ?? []).filter((w) => !(w.games === g && w.days === days));
        notes.push(`${d}: dropped "≤${g} games in ${days} days"`);
      } else if (RULE_KEY[rule]) {
        delete r[RULE_KEY[rule]];
        notes.push(`${d}: dropped ${RULE_KEY[rule]}`);
      } else {
        notes.push(`${d}: ${rule} broken by the published schedule (kept; can't drop)`);
        continue;
      }
      changed = true;
    }
  }
  if (!changed) {
    console.error(notes.join("\n"));
    console.error(`published schedule now: ${report.violations.length} violations`);
    break;
  }
}
writeFileSync(seasonPath!, JSON.stringify(raw, null, 1));

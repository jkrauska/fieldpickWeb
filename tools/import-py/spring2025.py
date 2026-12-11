"""Build fixtures/spring-2025.json (+ spring-2025.published.json) from a published SportsConnect CSV.

Usage: python3 -I tools/import-py/spring2025.py <jkrauska-fieldpick>/sportsConnect.csv fixtures

There are no Spring 2025 solver inputs, only the published schedule (team codes only). So:
  - slots     = exactly the published games' (date, field, start), each reserved for its division
  - teams     = the codes in the CSV (AL/NL kept in the code, e.g. Majors_AL_01)
  - games     = each team's published count (a range when teams differ)
  - rules     = Spring 2026's rule set as *candidates*; tools/fit-rules.ts then drops every rule the
                published schedule itself breaks, so the fixture only asks for what 2025 achieved
  - reference = the published games, for scoring our solve against
"""
import collections
import csv
import json
import sys
from datetime import date
from pathlib import Path

src, out = Path(sys.argv[1]), Path(sys.argv[2])
rows = list(csv.DictReader(src.open(encoding="utf-8-sig")))

PREFIX_DIV = {"TB": "TB", "LF": "LF", "UF": "UF", "Rookie": "RK", "AA": "AA", "AAA": "AAA", "Majors": "MJ",
              "Juniors": "JR", "Challenger": "CH"}
DIV_NAME = {"TB": "Tee Ball", "LF": "Lower Farm", "UF": "Upper Farm", "RK": "Rookie", "AA": "Minors AA",
            "AAA": "Minors AAA", "MJ": "Majors", "JR": "Juniors", "CH": "Challenger"}
ORDER = ["TB", "LF", "UF", "RK", "AA", "AAA", "MJ", "JR", "CH"]
CODES = {
    "Aptos - Field 1": "APT", "Balboa - D2": "BBD2", "Crocker Amazon - D2": "CAD2", "Fort Scott - North Diamond": "FSN",
    "Fort Scott - South Diamond": "FSS", "Ketcham - Field 1": "KET", "Larsen - Field 1": "LAR",
    "McCoppin - Field 1": "MCC", "Moscone - D4": "MOD4", "Paul Goode - Main": "PGM", "Paul Goode - Practice": "PGP",
    "Riordan - Field 1": "RIO", "Rossi - Field 1": "RSD1", "South Sunset - Diamond 1": "SSD1",
    "South Sunset - Diamond 2": "SSD2", "Sunset Rec - Diamond": "SR", "Tepper - Field 1": "TEP",
    "West Sunset - Field 1": "WSD1", "West Sunset - Field 3": "WSD3",
}
REGION = {"TEP": "TI", "KET": "TI"}
GOOD = {"TEP", "WSD3"}
BAD = {"FSN", "FSS"}
WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def div_of(team):
    head = team.split("_")[0]
    if head not in PREFIX_DIV:
        raise SystemExit(f"unknown team prefix {team}")
    return PREFIX_DIV[head]


def mins(t):
    h, m = map(int, t.split(":"))
    return h * 60 + m


fields, avail, games = {}, {}, []
lengths = collections.defaultdict(collections.Counter)
for r in rows:
    full = f"{r['Location']} - {r['Field']}"
    fid = CODES.get(full) or full.replace(" ", "")[:6].upper()
    fields[full] = fid
    d = div_of(r["HomeTeam"])
    if div_of(r["AwayTeam"]) != d:
        raise SystemExit(f"cross-division game {r}")
    lengths[d][mins(r["EndTime"]) - mins(r["StartTime"])] += 1
    wd = WD[date.fromisoformat(r["MatchDate"]).weekday()]
    avail.setdefault((fid, d, r["StartTime"], wd), set()).add(r["MatchDate"])
    games.append({"slotId": f"{r['MatchDate']}|{fid}|{r['StartTime']}", "divisionId": d,
                  "home": r["HomeTeam"], "away": r["AwayTeam"]})

per_team = collections.Counter()
for g in games:
    per_team[g["home"]] += 1
    per_team[g["away"]] += 1
teams = sorted(per_team, key=lambda t: (ORDER.index(div_of(t)), t))

COMMON = {"noBackToBack": "on", "windows": [{"games": 2, "days": 5}, {"games": 2, "days": 6}],
          "maxWeeknightsPerWeek": 1, "playWeek1": True, "maxPerWeek": 2, "everyWeekend": True}
divisions = []
for d in ORDER:
    counts = [per_team[t] for t in teams if div_of(t) == d]
    if not counts:
        continue
    lo, hi = min(counts), max(counts)
    rules = {**COMMON, "gamesMin": lo, "gamesMax": hi}
    if d == "AAA":
        rules["noBackToBack"] = "weekend-ok"
    divisions.append({"id": d, "name": DIV_NAME[d], "gamesPerTeam": hi,
                      "gameMinutes": lengths[d].most_common(1)[0][0], "rules": rules})

season = {
    "id": "spring-2025",
    "leagueId": "sfll",
    "name": "Spring 2025",
    "blackouts": [],
    "weekStart": "2025-03-01",
    "fields": [{k: v for k, v in {"id": fid, "location": full.split(" - ")[0], "name": full.split(" - ", 1)[1],
                                  "region": REGION.get(fid, "SF"),
                                  "quality": "good" if fid in GOOD else "bad" if fid in BAD else "ok"}.items()}
               for full, fid in sorted(fields.items(), key=lambda x: x[1])],
    "availability": [{"fieldId": f, "weekdays": [wd], "dates": sorted(ds), "starts": [st], "divisions": [d]}
                     for (f, d, st, wd), ds in sorted(avail.items())],
    "divisions": divisions,
    "teams": [{"code": t, "divisionId": div_of(t)} for t in teams],
    "links": [],
    "pins": [],
    "solvePlan": [[d["id"]] for d in divisions],
    "source": "jkrauska/fieldpick sportsConnect.csv (published Spring 2025 schedule); rules fitted to it",
}
(out / "spring-2025.json").write_text(json.dumps(season, indent=1, ensure_ascii=False))
(out / "spring-2025.published.json").write_text(json.dumps(games, indent=0))
print(f"{len(games)} games, {len(teams)} teams, {len(fields)} fields, {len(season['availability'])} templates", file=sys.stderr)

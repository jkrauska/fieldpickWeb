"""Convert jamesmharvey/fieldpick Spring 2026 inputs into fixtures/spring-2026.json.

Usage: python3 -I tools/import-py/spring2026.py <path-to-jamesmharvey-fieldpick-checkout> > fixtures/spring-2026.json

Like fall2026.py this never imports or executes upstream code. It walks the syntax trees:
  - fieldpick/archive/spring_2026/inputs.py      literal data (divisions, fields, blackouts)
  - fieldpick/archive/spring_2026/create-calendar.py
        `cFrame = add_time_slots(...)` calls (literal kwargs), then the trailing
        `cFrame = cFrame[~(cond)]` drops and `cFrame.loc[cond, "Intended_Division"] = x` reassignments
  - fieldpick/pulp*.py                           `coach_conflicts = [...]` literals
Rules from the pulp*.py models are transcribed by hand below (see docs/findings.md).
Comments and team names are never read. Anything unexpected in the calendar script stops the import.
"""
import ast
import json
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

root = Path(sys.argv[1])
arch = root / "fieldpick" / "archive" / "spring_2026"


def literals(path):
    out = {}
    for node in ast.parse(path.read_text()).body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            try:
                out[node.targets[0].id] = ast.literal_eval(node.value)
            except ValueError:
                pass
    return out


inputs = literals(arch / "inputs.py")
division_info = inputs["division_info"]
field_info = inputs["field_info"]

DIV_ID = {"Tee Ball": "TB", "Lower Farm": "LF", "Upper Farm": "UF", "Rookie": "RK", "Minors AA": "AA",
          "Minors AAA": "AAA", "Majors": "MJ", "Juniors": "JR", "Challenger": "CH"}
TEAM_PREFIX = {"Tee Ball": "TeeBall", "Lower Farm": "LowerFarm", "Upper Farm": "UpperFarm", "Rookie": "Rookie",
               "Minors AA": "AA", "Minors AAA": "AAA", "Majors": "Majors", "Juniors": "Juniors", "Challenger": "Challenger"}
WEEKDAY = {"Monday": "Mon", "Tuesday": "Tue", "Wednesday": "Wed", "Thursday": "Thu", "Friday": "Fri",
           "Saturday": "Sat", "Sunday": "Sun"}


def mdy(s):
    return datetime.strptime(s, "%m/%d/%Y").date()


blackouts = {mdy(d) for d in inputs["blackout_dates"]}

# ---------------------------------------------------------------- calendar script
cal = ast.parse((arch / "create-calendar.py").read_text())
names = {}  # module-level string constants (regular_start, end_* …)
rows = []


def ev(node):
    if isinstance(node, ast.Name):
        if node.id not in names:
            raise SystemExit(f"unknown name {node.id} at line {node.lineno}")
        return names[node.id]
    if isinstance(node, (ast.List, ast.Tuple)):
        return [ev(e) for e in node.elts]
    return ast.literal_eval(node)


def add_time_slots(kw):
    locations, fields = kw["locations"], kw["fields"]
    fields = [fields] if isinstance(fields, str) else fields
    if kw.get("only_days"):
        dates = [mdy(d) for d in kw["only_days"]]
    else:
        a, b = mdy(kw["start_day"]), mdy(kw["end_day"])
        dates = [a + timedelta(n) for n in range((b - a).days + 1)]
    for d in dates:
        dow = d.strftime("%A")
        if dow not in kw["days_of_week"] or d in blackouts:
            continue
        for loc in locations:
            for f in fields:
                for start, end in kw["times"]:
                    sh, sm = map(int, start.split(":"))
                    eh, em = map(int, end.split(":"))
                    rows.append({"Date": d.isoformat(), "Day_of_Week": dow, "Start": start, "End": end,
                                 "Length": (eh * 60 + em) - (sh * 60 + sm), "Location": loc, "Field": f,
                                 "Full_Field": f"{loc} - {f}", "Intended_Division": kw["intended_division"]})


def is_frame_col(node):
    return (isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name) and node.value.id == "cFrame")


def cond(node):
    """Compile (cFrame["Col"] op value) & … into a predicate."""
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitAnd):
        l, r = cond(node.left), cond(node.right)
        return lambda row: l(row) and r(row)
    if isinstance(node, ast.Compare) and is_frame_col(node.left) and len(node.ops) == 1:
        col = ast.literal_eval(node.left.slice)
        val = ev(node.comparators[0])
        op = node.ops[0]
        if isinstance(op, ast.Eq):
            return lambda row: row[col] == val
        if isinstance(op, ast.Lt):
            return lambda row: row[col] < val
        if isinstance(op, ast.Gt):
            return lambda row: row[col] > val
    raise SystemExit(f"unsupported condition at line {node.lineno}: {ast.dump(node)[:120]}")


for node in cal.body:
    if isinstance(node, (ast.Import, ast.ImportFrom)):
        continue
    if isinstance(node, ast.Expr):  # logging.basicConfig, pd.set_option, save_frame, sort_values …
        continue
    if isinstance(node, ast.Assign) and len(node.targets) == 1:
        t, v = node.targets[0], node.value
        if isinstance(t, ast.Name) and t.id == "logger":
            continue
        if isinstance(t, ast.Name) and t.id != "cFrame":
            names[t.id] = ev(v)
            continue
        if isinstance(t, ast.Name) and isinstance(v, ast.Call) and getattr(v.func, "id", "") == "DataFrame" or (
                isinstance(v, ast.Call) and isinstance(v.func, ast.Attribute) and v.func.attr == "DataFrame"):
            continue
        if isinstance(t, ast.Name) and isinstance(v, ast.Call) and getattr(v.func, "id", "") == "add_time_slots":
            add_time_slots({k.arg: ev(k.value) for k in v.keywords if k.arg != "input"})
            continue
        if isinstance(t, ast.Name) and is_frame_col(v) and isinstance(v.slice, ast.UnaryOp) and isinstance(v.slice.op, ast.Invert):
            pred = cond(v.slice.operand)
            rows = [r for r in rows if not pred(r)]
            continue
        if (isinstance(t, ast.Subscript) and isinstance(t.value, ast.Attribute) and t.value.attr == "loc"
                and isinstance(t.slice, ast.Tuple)):
            pred = cond(t.slice.elts[0])
            col, val = ast.literal_eval(t.slice.elts[1]), ev(v)
            for r in rows:
                if pred(r):
                    r[col] = val
            continue
    raise SystemExit(f"unexpected statement at line {node.lineno}: {ast.dump(node)[:160]}")

# A division only uses slots of its own game length (pulp*.py filter on Time_Length).
dropped = [r for r in rows if r["Length"] != int(division_info[r["Intended_Division"]]["time_length"])]
for r in dropped:
    print(f"warning: dropping {r['Date']} {r['Start']} {r['Full_Field']} ({r['Intended_Division']}, {r['Length']} min)", file=sys.stderr)
rows = [r for r in rows if r not in dropped]

# ---------------------------------------------------------------- fields
GOOD = {"Tepper - Field 1", "West Sunset - Field 3", "Kimbell - Diamond 1", "Jackson Park - Diamond 2"}
BAD = {"Fort Scott - North Diamond", "Fort Scott - South Diamond"}
field_ids = {}


CODES = {  # Fall-style short codes; unknown fields fall back to initials
    "Aptos - Field 1": "APT", "Balboa - D2": "BBD2", "Big Rec - Graham": "BRG", "Big Rec - Nealon": "BRN",
    "Christopher - Field 1": "CHR", "Crocker Amazon - D2": "CAD2", "Fort Scott - North Diamond": "FSN",
    "Fort Scott - South Diamond": "FSS", "Holly Park - Field 1": "HP", "Jackson Park - Diamond 2": "JKD2",
    "Kimbell - Diamond 1": "KD1", "Kimbell - Diamond 2": "KD2", "Kimbell - Diamond 3": "KD3",
    "Larsen - Field 1": "LAR", "McCoppin - Field 1": "MCC", "Moscone - D2": "MOD2", "Moscone - D4": "MOD4",
    "Paul Goode - Main": "PGM", "Riordan - Field 1": "RIO", "Rossi - Field 1": "RSD1", "Rossi - Field 2": "RSD2",
    "South Sunset - Diamond 1": "SSD1", "Sunset Rec - Diamond": "SR", "TBD - Field 1": "TBD",
    "Tepper - Field 1": "TEP", "Upper Noe - Field 1": "UN", "West Sunset - D2": "WSD2",
    "West Sunset - Field 1": "WSD1", "West Sunset - Field 3": "WSD3",
}


def field_code(loc, f):
    if f"{loc} - {f}" in CODES:
        return CODES[f"{loc} - {f}"]
    base = "".join(w[0] for w in loc.replace(".", "").split()).upper()
    tail = f.replace("Field ", "").replace("Diamond ", "D").replace(" Diamond", "").replace(" ", "")
    tail = {"North": "N", "South": "S", "Main": "M", "Graham": "G", "Nealon": "N"}.get(tail, tail)
    code = base + tail
    while code in field_ids.values():
        code += "x"
    return code


fields = []
for full in sorted({r["Full_Field"] for r in rows}):
    loc, f = full.split(" - ", 1)
    code = field_ids[full] = field_code(loc, f)
    meta = field_info.get(full, {})
    fields.append({k: v for k, v in {
        "id": code, "location": loc, "name": f, "size": meta.get("Size"), "surface": meta.get("Type"),
        "infield": meta.get("Infield"), "region": meta.get("Region"),
        "quality": "good" if full in GOOD else "bad" if full in BAD else "ok"}.items() if v is not None})

# ---------------------------------------------------------------- availability (explicit dates)
avail = {}
for r in rows:
    key = (field_ids[r["Full_Field"]], DIV_ID[r["Intended_Division"]], r["Start"], WEEKDAY[r["Day_of_Week"]])
    avail.setdefault(key, set()).add(r["Date"])
availability = [{"fieldId": f, "weekdays": [wd], "dates": sorted(ds), "starts": [st], "divisions": [d]}
                for (f, d, st, wd), ds in sorted(avail.items())]

# ---------------------------------------------------------------- divisions, teams, rules
COMMON = {"noBackToBack": "on", "windows": [{"games": 2, "days": 5}, {"games": 2, "days": 6}],
          "maxWeeknightsPerWeek": 1, "playWeek1": True}
RULES = {
    "TB": {**COMMON, "opponentMax": 1, "maxPerWeek": 2, "everyWeekend": True, "homeAwayMaxDiff": 1},
    "LF": {**COMMON, "opponentMax": 1, "maxPerWeek": 2, "everyWeekend": True, "homeAwayMaxDiff": 2,
           "limits": [{"max": 3, "why": "≤3 games at any one field (applies per field)"}]},
    "UF": {"noBackToBack": "on", "windows": [{"games": 2, "days": 5}], "opponentMax": 1, "maxPerWeek": 2,
           "everyWeekend": True, "homeAwayMaxDiff": 1, "gamesMin": 10},
    "RK": {**COMMON, "opponentMax": 1, "maxPerWeek": 2, "everyWeekend": True, "homeAwayMaxDiff": 2,
           "gamesMin": 10, "gamesMax": 10,
           "limits": [{"weekdays": ["Fri"], "min": 1, "max": 1, "why": "exactly one Friday"},
                      {"weekdays": ["Wed"], "max": 3, "why": "≤3 Wednesdays"},
                      {"fieldMatch": "TEP", "min": 1, "why": "≥1 Tepper"},
                      {"fieldMatch": "Kimbell", "min": 2, "max": 3, "why": "Kimbell D2+D3 2–3"},
                      {"fieldMatch": "Rossi", "max": 3, "why": "≤3 Rossi"},
                      {"fieldMatch": "Aptos", "max": 4, "why": "≤4 Aptos"},
                      {"fieldMatch": "Balboa", "max": 1, "why": "≤1 Balboa"}]},
    "AA": {**COMMON, "opponentMin": 1, "opponentMax": 2, "maxPerWeek": 2, "everyWeekend": True, "homeAwayMaxDiff": 1,
           "gamesMin": 11, "gamesMax": 11,
           "limits": [{"weekdays": ["Sat"], "min": 1, "why": "≥1 Saturday"},
                      {"fieldMatch": "Aptos", "min": 1, "why": "≥1 Aptos"},
                      {"fieldMatch": "Christopher", "min": 1, "why": "≥1 Christopher"},
                      {"fieldMatch": "Sunset Rec", "min": 1, "why": "≥1 Sunset Rec"},
                      {"fieldMatch": "Upper Noe", "min": 1, "why": "≥1 Upper Noe"}]},
    "AAA": {"noBackToBack": "weekend-ok", "windows": [{"games": 2, "days": 4}], "maxWeeknightsPerWeek": 1,
            "playWeek1": True, "opponentMin": 1, "opponentMax": 2, "maxPerWeek": 2, "homeAwayMaxDiff": 1,
            "gamesMin": 12, "gamesMax": 12, "minWeekendGames": 7},
    "MJ": {**COMMON, "opponentMin": 1, "opponentMax": 2, "maxPerWeek": 2, "everyWeekend": True, "homeAwayMaxDiff": 1,
           "gamesMin": 15, "gamesMax": 15,
           "limits": [{"fieldMatch": "TI", "min": 2, "why": "≥2 Treasure Island games"},
                      {"fieldMatch": "TI", "weekdays": ["Tue", "Wed", "Thu", "Fri"], "max": 4, "why": "≤4 TI weeknights"},
                      {"weekdays": ["Sat"], "min": 2, "why": "≥2 Saturdays"},
                      {"weekdays": ["Sun"], "min": 2, "why": "≥2 Sundays"}]},
    "JR": {"noBackToBack": "on", "maxWeeknightsPerWeek": 2, "playWeek1": True, "opponentMin": 2, "opponentMax": 3,
           "maxPerWeek": 2, "homeAwayMaxDiff": 1, "gamesMin": 13, "gamesMax": 14,
           "limits": [{"fieldMatch": "WSD1", "min": 1, "why": "≥1 West Sunset Field 1"},
                      {"fieldMatch": "WSD2", "min": 1, "why": "≥1 West Sunset D2"},
                      {"fieldMatch": "Big Rec", "max": 1, "why": "≤1 Big Rec"},
                      {"fieldMatch": "Moscone", "max": 1, "why": "≤1 Moscone"},
                      {"fieldMatch": "Crocker", "max": 2, "why": "≤2 Crocker"}]},
    "CH": {"opponentMax": 3, "maxPerWeek": 1, "everyWeekend": True, "homeAwayMaxDiff": 1, "gamesMin": 8, "gamesMax": 8},
}
divisions, teams = [], []
for name, info in division_info.items():
    d = DIV_ID[name]
    divisions.append({"id": d, "name": name, "gamesPerTeam": info["games"], "gameMinutes": int(info["time_length"]),
                      "rules": RULES[d]})
    teams += [{"code": f"{TEAM_PREFIX[name]}_{i + 1:02d}", "divisionId": d} for i in range(info["teams"])]
team_codes = {t["code"] for t in teams}

# Per-field "≤3 at any field" for LF is one limit per field; expand it.
lf_fields = sorted({field_ids[r["Full_Field"]] for r in rows if r["Intended_Division"] == "Lower Farm"})
RULES["LF"]["limits"] = [{"fieldMatch": f, "max": 3, "why": "≤3 games at any one field"} for f in lf_fields]
# Field codes in hand-written limits must exist.
for d in divisions:
    for lim in d["rules"].get("limits", []):
        m = lim.get("fieldMatch")
        if m and not any(m == f["id"] or m in f["location"] or m == f.get("region") for f in fields):
            raise SystemExit(f"{d['id']} limit fieldMatch {m!r} matches no field")

# ---------------------------------------------------------------- coach links
links, seen = [], set()
for p in sorted((root / "fieldpick").glob("pulp*.py")):
    for a, b in literals(p).get("coach_conflicts", []):
        if a not in team_codes or b not in team_codes:
            continue  # e.g. the legacy bare "07" AAA code
        key = tuple(sorted((a, b)))
        if key not in seen:
            seen.add(key)
            links.append({"a": key[0], "b": key[1], "kind": "coach", "label": f"Shared coach {len(links) + 1:02d}"})

# ---------------------------------------------------------------- team-specific rules (pins)
pins = [
    {"team": "AA_07", "date": "2026-03-31", "dateTo": "2026-04-04", "op": "==", "n": 0, "why": "AA_07 away 3/31–4/4"},
    *[{"team": t, "weekdays": ["Thu"], "op": "==", "n": 0, "why": f"{t} no Thursdays"} for t in ("AAA_02", "AAA_07")],
    *[{"team": t, "date": "2026-03-13", "op": "==", "n": 0, "why": f"{t} out 3/13"} for t in ("AAA_02", "AAA_07")],
    *[{"team": t, "weekdays": ["Sun"], "startMax": "12:29", "op": "==", "n": 0, "why": f"{t} no Sunday before 12:30"}
      for t in ("AAA_02", "AAA_07")],
    *[{"team": t, "date": "2026-04-25", "op": "==", "n": 0, "why": f"{t} out 4/25"} for t in ("Juniors_05", "Juniors_06", "Juniors_07")],
    {"team": "Majors_07", "weekdays": ["Thu"], "op": "<=", "n": 3, "why": "Majors_07 ≤3 Thursdays (shared coach)"},
    *[{"team": f"AA_{i:02d}", "fieldMatch": "TEP", "op": "==", "n": 2 if i in (1, 5, 6, 10) else 1,
       "why": f"AA_{i:02d} Tepper ×{2 if i in (1, 5, 6, 10) else 1}"} for i in range(1, 11)],
]
for p in pins:
    p.setdefault("kind", "request")
    p.setdefault("enabled", True)

season = {
    "id": "sfll-spring-2026",
    "leagueId": "sfll",
    "name": "Spring 2026",
    "blackouts": sorted(d.isoformat() for d in blackouts),
    "weekStart": mdy("3/7/2026").isoformat(),
    "fields": fields,
    "availability": availability,
    "divisions": divisions,
    "teams": teams,
    "links": links,
    "pins": pins,
    "solvePlan": [["AAA"], ["JR"], ["TB"], ["LF"], ["UF"], ["RK"], ["AA"], ["MJ"], ["CH"]],
    "source": "jamesmharvey/fieldpick @ 1ce8d71 (archive/spring_2026 inputs + create-calendar, pulp*.py rules)",
}
print(f"{len(rows)} slots, {len(fields)} fields, {len(teams)} teams, {len(links)} links, {len(pins)} pins", file=sys.stderr)
json.dump(season, sys.stdout, indent=1, ensure_ascii=False)

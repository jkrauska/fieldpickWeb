"""Convert jamesmharvey/fieldpick Fall 2026 inputs into fixtures/fall-2026.json.

Usage: python3 -I tools/import-py/fall2026.py <path-to-jamesmharvey-fieldpick-checkout> > fixtures/fall-2026.json

Reads only literal data (ast.literal_eval) from fieldpick/inputs.py and the field matrix CSV;
it never imports or executes the upstream code. Comments (which can mention people) are dropped.
"""
import ast
import csv
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
src = (root / "fieldpick" / "inputs.py").read_text()
consts = {}
for node in ast.parse(src).body:
    if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
        try:
            consts[node.targets[0].id] = ast.literal_eval(node.value)
        except ValueError:
            pass

DIV = {"TB": "Tee Ball", "LF": "Lower Farm", "UF": "Upper Farm", "RK": "Rookie",
       "A2": "Minors AA", "A3": "Minors AAA", "MJ": "Majors"}
DIV_ID = {"Tee Ball": "TB", "Lower Farm": "LF", "Upper Farm": "UF", "Rookie": "RK",
          "Minors AA": "AA", "Minors AAA": "AAA", "Majors": "MJ", "Juniors": "JR", "Seniors": "SR"}
TEAM_PREFIX = {"Tee Ball": "TeeBall", "Lower Farm": "LowerFarm", "Upper Farm": "UpperFarm",
               "Rookie": "Rookie", "Minors AA": "AA", "Minors AAA": "AAA", "Majors": "Majors",
               "Juniors": "Juniors", "Seniors": "Seniors"}
FIELD = {
    "TEP": ("Tepper", "Field 1"), "APT": ("Aptos", "Field 1"), "BBD1": ("Balboa", "D1"),
    "BBD2": ("Balboa", "D2"), "FSN": ("Fort Scott", "North Diamond"), "FSS": ("Fort Scott", "South Diamond"),
    "JKD1": ("Jackson Park", "Diamond 1"), "JS": ("Junipero Serra", "Field 1"), "LAR": ("Larsen", "Field 1"),
    "LH": ("Laurel Hill", "Field 1"), "PRK": ("Parkside", "Field 1"), "PTD2": ("Potrero", "D2"),
    "RSD1": ("Rossi", "Field 1"), "RSD2": ("Rossi", "Field 2"), "SR": ("Sunset Rec", "Diamond"),
    "WSD1": ("West Sunset", "Field 1"), "WSD2": ("West Sunset", "D2"), "WSD3": ("West Sunset", "Field 3"),
}
GOOD = {"TEP", "WSD3"}
BAD = {"FSN", "FSS"}
SUNDAYS = ["2026-09-13", "2026-09-20", "2026-09-27", "2026-10-04", "2026-10-11",
           "2026-10-18", "2026-10-25", "2026-11-01", "2026-11-08"]
EXCEPTION_WEEKS = {"2026-09-20", "2026-11-08"}  # weeks 2 and 9 swap Larsen / Laurel Hill

fields = []
for code, (loc, name) in FIELD.items():
    meta = consts["field_info"].get(f"{loc} - {name}", {})
    fields.append({
        "id": code, "location": loc, "name": name,
        "size": meta.get("Size"), "surface": (meta.get("Type") or "grass"), "infield": meta.get("Infield"),
        "region": meta.get("Region"), "quality": "good" if code in GOOD else "bad" if code in BAD else "ok",
    })

# (division id, field, start) -> dates
avail = {}
def add(div, field, start, dates):
    avail.setdefault((div, field, start), set()).update(dates)

with open(root / "fall-2026-field-matrix.csv", encoding="utf-8-sig") as f:
    for row in csv.DictReader(f):
        h, m = row["Start Time"].split(":")
        start = f"{int(h):02d}:{m}"
        code = row["Field Code"]
        divs = ["JR", "SR"] if row["Division"] == "JR/SR" else [DIV_ID[DIV[row["Division"]]]]
        if code in ("LAR", "LH") and start in ("11:00", "14:00"):
            continue  # rebuilt below (the Laurel Hill arrangement)
        for d in divs:
            add(d, code, start, SUNDAYS)

# Laurel Hill arrangement (create-calendar.py): 11:00 UF at Laurel Hill / Rookie at Larsen,
# 14:00 LF at Larsen / Rookie at Laurel Hill; weeks 2 and 9 swap the venues.
for date in SUNDAYS:
    ex = date in EXCEPTION_WEEKS
    uf11 = "LAR" if ex else "LH"
    lf14 = "LH" if ex else "LAR"
    add("UF", uf11, "11:00", [date]); add("RK", "LH" if uf11 == "LAR" else "LAR", "11:00", [date])
    add("LF", lf14, "14:00", [date]); add("RK", "LAR" if lf14 == "LH" else "LH", "14:00", [date])

availability = []
for (div, field, start), dates in sorted(avail.items()):
    entry = {"fieldId": field, "weekdays": ["Sun"], "starts": [start], "divisions": [div]}
    if set(dates) == set(SUNDAYS):
        entry |= {"from": SUNDAYS[0], "to": SUNDAYS[-1]}
    else:
        entry |= {"dates": sorted(dates)}
    availability.append(entry)

divisions, teams = [], []
for name, info in consts["division_info"].items():
    did = DIV_ID[name]
    divisions.append({"id": did, "name": name, "gamesPerTeam": info["games"],
                      "gameMinutes": int(info["time_length"])})
    teams += [{"code": f"{TEAM_PREFIX[name]}_{i + 1:02d}", "divisionId": did} for i in range(info["teams"])]

relaxed = {tuple(sorted(p)) for p in consts["RELAX_CONFLICTS"]}
links = [{"a": a, "b": b, "kind": "coach", "label": f"Shared coach {i + 1:02d}",
          **({"relaxed": True} if tuple(sorted((a, b))) in relaxed else {})}
         for i, (a, b) in enumerate(consts["COACH_CONFLICTS"])]

REQUEST_PINS = ("early game", "keeps its Tepper", "off Tepper", "only Tepper", "morning game",
                "9:00 on 11/1", "latest afternoon")
pins = []
for p in consts["PINS"]:
    why = p["why"]
    kind = "request" if any(k in why for k in REQUEST_PINS) else "workaround"
    pin = {"team": p["team"], "op": p["op"], "n": p["n"], "why": why, "kind": kind, "enabled": kind == "request"}
    for k_src, k_dst in (("date", "date"), ("start", "start"), ("start_max", "startMax")):
        if k_src in p:
            pin[k_dst] = p[k_src]
    if "field" in p:
        pin["fieldMatch"] = p["field"]
    pins.append(pin)

season = {
    "id": "fall-2026", "leagueId": "sfll", "name": "Fall 2026",
    "source": "jamesmharvey/fieldpick @ 1ce8d71 (inputs.py, fall-2026-field-matrix.csv, create-calendar.py)",
    "blackouts": [], "fields": fields, "availability": availability,
    "divisions": divisions, "teams": teams, "links": links, "pins": pins,
    "solvePlan": [["JR", "SR"], ["TB"], ["LF"], ["UF", "AAA"], ["RK"], ["AA", "MJ"]],
}
json.dump(season, sys.stdout, indent=1)
print()

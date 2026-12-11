import { fromMinutes, toMinutes, type Game, type Season, type Slot } from "@fieldpick/core";
import { useMemo, useState } from "react";
import type { DivColors } from "./colors.ts";

interface Row {
  date: string;
  start: string;
  end: string;
  field: string;
  division: string;
  home: string;
  away: string;
  slotId: string;
}

type Key = keyof Row;
const COLS: [Key, string][] = [
  ["date", "Date"],
  ["start", "Start"],
  ["end", "End"],
  ["field", "Field"],
  ["division", "Division"],
  ["home", "Home"],
  ["away", "Away"],
];

export function ScheduleTable({ season, slots, games, colors, flagged }: { season: Season; slots: Slot[]; games: Game[]; colors: DivColors; flagged: Set<string> }) {
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "date", dir: 1 });
  const [div, setDiv] = useState("");
  const [q, setQ] = useState("");
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const field = new Map(season.fields.map((f) => [f.id, `${f.location} – ${f.name}`]));
  const mins = new Map(season.divisions.map((d) => [d.id, d.gameMinutes]));

  const rows = useMemo(() => {
    const out: Row[] = games.map((g) => {
      const s = slotById.get(g.slotId)!;
      return {
        date: s.date,
        start: s.start,
        end: fromMinutes(toMinutes(s.start) + (mins.get(g.divisionId) ?? 0)),
        field: field.get(s.fieldId) ?? s.fieldId,
        division: g.divisionId,
        home: g.home,
        away: g.away,
        slotId: g.slotId,
      };
    });
    const needle = q.trim().toLowerCase();
    return out
      .filter((r) => (!div || r.division === div) && (!needle || Object.values(r).some((v) => v.toLowerCase().includes(needle))))
      .sort((a, b) => sort.dir * (a[sort.key].localeCompare(b[sort.key]) || a.date.localeCompare(b.date) || a.start.localeCompare(b.start)));
  }, [games, div, q, sort]);

  const csv = () => {
    // SportsConnect-style upload columns (see jkrauska/fieldpick sportsConnect.csv)
    const lines = ["SortOrder,RoundNo,HomeTeam,AwayTeam,MatchDate,StartTime,EndTime,Location,Field"];
    const dates = [...new Set(rows.map((r) => r.date))].sort();
    rows.forEach((r, i) => {
      const s = slotById.get(r.slotId)!;
      const f = season.fields.find((x) => x.id === s.fieldId)!;
      lines.push([i, dates.indexOf(r.date) + 1, r.home, r.away, r.date, r.start, r.end, f.location, f.name].map((v) => `"${v}"`).join(","));
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `${season.id}${div ? `-${div}` : ""}.csv`;
    a.click();
  };

  return (
    <div>
      <div className="tools">
        <select value={div} onChange={(e) => setDiv(e.target.value)}>
          <option value="">All divisions</option>
          {season.divisions.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <input placeholder="Filter (team, field, date…)" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="hint">{rows.length} games</span>
        <button onClick={csv} disabled={!rows.length}>Download CSV</button>
      </div>
      <div className="tablewrap">
        <table className="sheet">
          <thead>
            <tr>
              <th>#</th>
              {COLS.map(([k, label]) => (
                <th key={k} onClick={() => setSort({ key: k, dir: sort.key === k ? (-sort.dir as 1 | -1) : 1 })}>
                  {label} {sort.key === k ? (sort.dir === 1 ? "▲" : "▼") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.slotId} className={flagged.has(r.slotId) ? "flag" : ""}>
                <td className="num">{i + 1}</td>
                <td>{r.date}</td>
                <td>{r.start}</td>
                <td>{r.end}</td>
                <td>{r.field}</td>
                <td><span className="chip" style={{ background: colors[r.division]?.solid, color: "#fff" }}>{r.division}</span></td>
                <td>{r.home}</td>
                <td>{r.away}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!games.length && <p className="hint pad">No schedule yet. Press Solve.</p>}
      </div>
    </div>
  );
}

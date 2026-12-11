import { fairShare, type ScheduleReport, type Season, type Slot } from "@fieldpick/core";
import { useState } from "react";

/** Team × field game counts for one division, with the fair-share band the solver aims for. */
export function Heatmap({ season, slots, report }: { season: Season; slots: Slot[]; report: ScheduleReport | null }) {
  const [div, setDiv] = useState(season.divisions[0]?.id ?? "");
  const d = season.divisions.find((x) => x.id === div)!;
  const dslots = slots.filter((s) => !s.divisions || s.divisions.includes(div));
  const fieldIds = [...new Set(dslots.map((s) => s.fieldId))];
  const teams = season.teams.filter((t) => t.divisionId === div).map((t) => t.code);
  const field = new Map(season.fields.map((f) => [f.id, f]));
  const ha = report?.homeAway ?? {};

  return (
    <div>
      <div className="tools">
        {season.divisions.map((x) => (
          <button key={x.id} className={x.id === div ? "on" : ""} onClick={() => setDiv(x.id)}>{x.name}</button>
        ))}
      </div>
      <table className="heat">
        <thead>
          <tr>
            <th>Team</th>
            {fieldIds.map((f) => {
              const n = dslots.filter((s) => s.fieldId === f).length;
              const [lo, hi] = fairShare(d.gamesPerTeam, n, dslots.length);
              return (
                <th key={f} title={`${field.get(f)?.location} ${field.get(f)?.name}: ${n} slots, fair share ${lo}–${hi}`}>
                  <div className="vert">{field.get(f)?.location} {field.get(f)?.name}</div>
                  <small>{lo === hi ? lo : `${lo}–${hi}`}</small>
                </th>
              );
            })}
            <th>H/A</th>
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => (
            <tr key={t}>
              <td>{t}</td>
              {fieldIds.map((f) => {
                const n = report?.teamField[t]?.[f] ?? 0;
                const [lo, hi] = fairShare(d.gamesPerTeam, dslots.filter((s) => s.fieldId === f).length, dslots.length);
                const off = report && (n < lo || n > hi);
                return (
                  <td key={f} className={`cell ${off ? "off" : ""}`} style={{ ["--a" as string]: Math.min(1, n / Math.max(1, hi + 1)) }}>
                    {report ? n : ""}
                  </td>
                );
              })}
              <td className="num">{ha[t] ? `${ha[t]!.home}/${ha[t]!.away}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Numbers are games at each field. Red cells fall outside the fair-share band shown under each field name.</p>
    </div>
  );
}

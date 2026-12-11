import { fairShare, type ScheduleReport, type Season, type Slot } from "@fieldpick/core";
import { Fragment, useMemo } from "react";
import { DivChip, useDivs } from "./Div.tsx";

/**
 * Team × field game counts for every shown division in one scrolling grid. Each division
 * has a header row with its fair-share band per field; blank cells are fields that
 * division can't use.
 */
export function Heatmap({ season, slots, report }: { season: Season; slots: Slot[]; report: ScheduleReport | null }) {
  const { shown } = useDivs();
  const divs = season.divisions.filter((d) => shown.has(d.id));
  const ha = report?.homeAway ?? {};

  const info = useMemo(
    () =>
      new Map(
        divs.map((d) => {
          const ds = slots.filter((s) => !s.divisions || s.divisions.includes(d.id));
          const perField = new Map<string, number>();
          for (const s of ds) perField.set(s.fieldId, (perField.get(s.fieldId) ?? 0) + 1);
          const band = new Map([...perField].map(([f, n]) => [f, fairShare(d.gamesPerTeam, n, ds.length)] as const));
          return [d.id, { band, teams: season.teams.filter((t) => t.divisionId === d.id).map((t) => t.code) }];
        }),
      ),
    [divs, slots, season.teams],
  );
  // only fields some shown division can use, in season order
  const fields = season.fields.filter((f) => divs.some((d) => info.get(d.id)!.band.has(f.id)));
  const offCount = report
    ? divs.reduce(
        (a, d) =>
          a +
          info.get(d.id)!.teams.reduce((b, t) => b + [...info.get(d.id)!.band].filter(([f, [lo, hi]]) => { const n = report.teamField[t]?.[f] ?? 0; return n < lo || n > hi; }).length, 0),
        0,
      )
    : 0;

  return (
    <div>
      <p className="hint">
        Games per team at each field. The grey row under each division is the fair-share band; red cells fall outside it.
        {report && ` ${offCount} cell${offCount === 1 ? "" : "s"} out of band.`} Use the division toggles to narrow it down.
      </p>
      <div className="tablewrap heatwrap">
        <table className="heat">
          <thead>
            <tr>
              <th className="corner">Team</th>
              {fields.map((f) => (
                <th key={f.id} title={`${f.location} ${f.name}`}>
                  <div className="vert">{f.location} {f.name}</div>
                </th>
              ))}
              <th title="home / away">H/A</th>
            </tr>
          </thead>
          <tbody>
            {divs.map((d) => {
              const { band, teams } = info.get(d.id)!;
              return (
                <Fragment key={d.id}>
                  <tr className="divrow">
                    <td><DivChip id={d.id} /> <small>{teams.length} × {d.gamesPerTeam}</small></td>
                    {fields.map((f) => {
                      const b = band.get(f.id);
                      return <td key={f.id} title={b ? `${d.id} fair share at ${f.location} ${f.name}: ${b[0]}–${b[1]}` : `${d.id} can't use this field`}>{b ? (b[0] === b[1] ? b[0] : `${b[0]}–${b[1]}`) : ""}</td>;
                    })}
                    <td />
                  </tr>
                  {teams.map((t) => (
                    <tr key={t}>
                      <td>{t}</td>
                      {fields.map((f) => {
                        const b = band.get(f.id);
                        if (!b) return <td key={f.id} className="na" />;
                        const n = report?.teamField[t]?.[f.id] ?? 0;
                        const off = report && (n < b[0] || n > b[1]);
                        return (
                          <td key={f.id} className={`cell ${off ? "off" : ""}`} style={{ ["--a" as string]: Math.min(1, n / Math.max(1, b[1] + 1)) }}>
                            {report ? (n || off ? n : "") : ""}
                          </td>
                        );
                      })}
                      <td className="num">{ha[t] ? `${ha[t]!.home}/${ha[t]!.away}` : ""}</td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

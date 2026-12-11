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
  // Fields grouped by who uses them (division order), so a division's fields sit together.
  const usedBy = (fid: string) => divs.filter((d) => info.get(d.id)!.band.has(fid)).map((d) => d.id);
  const divIndex = new Map(divs.map((d, i) => [d.id, i]));
  const fields = season.fields
    .filter((f) => usedBy(f.id).length)
    .map((f) => ({ f, users: usedBy(f.id) }))
    .sort((a, b) => {
      const ka = a.users.map((d) => String(divIndex.get(d)).padStart(2, "0")).join(",");
      const kb = b.users.map((d) => String(divIndex.get(d)).padStart(2, "0")).join(",");
      return ka.localeCompare(kb) || `${a.f.location} ${a.f.name}`.localeCompare(`${b.f.location} ${b.f.name}`);
    });
  // runs of adjacent fields with the same users → one header band each
  const bands: { users: string[]; span: number }[] = [];
  for (const x of fields) {
    const last = bands[bands.length - 1];
    if (last && last.users.join() === x.users.join()) last.span++;
    else bands.push({ users: x.users, span: 1 });
  }
  const bandStart = new Set<number>();
  bands.reduce((i, b) => (bandStart.add(i), i + b.span), 0);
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
            <tr className="bandrow">
              <th className="corner" rowSpan={2}>Team</th>
              {bands.map((b, i) => (
                <th key={i} colSpan={b.span} className="band" title={`Used by ${b.users.join(", ")}`}>
                  {b.users.map((d) => <DivChip key={d} id={d} />)}
                </th>
              ))}
              <th rowSpan={2} title="home / away">H/A</th>
            </tr>
            <tr className="namerow">
              {fields.map(({ f }, i) => (
                <th key={f.id} title={`${f.location} ${f.name}`} className={bandStart.has(i) ? "gstart" : ""}>
                  <div className="vert">{f.location} {f.name}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {divs.map((d) => {
              const { band, teams } = info.get(d.id)!;
              return (
                <Fragment key={d.id}>
                  <tr className="divrow">
                    <td><DivChip id={d.id} /> <small>{teams.length} × {d.gamesPerTeam}</small></td>
                    {fields.map(({ f }, i) => {
                      const b = band.get(f.id);
                      return <td key={f.id} className={bandStart.has(i) ? "gstart" : ""} title={b ? `${d.id} fair share at ${f.location} ${f.name}: ${b[0]}–${b[1]}` : `${d.id} can't use this field`}>{b ? (b[0] === b[1] ? b[0] : `${b[0]}–${b[1]}`) : ""}</td>;
                    })}
                    <td />
                  </tr>
                  {teams.map((t) => (
                    <tr key={t}>
                      <td>{t}</td>
                      {fields.map(({ f }, i) => {
                        const b = band.get(f.id);
                        const g = bandStart.has(i) ? " gstart" : "";
                        if (!b) return <td key={f.id} className={`na${g}`} />;
                        const n = report?.teamField[t]?.[f.id] ?? 0;
                        const off = report && (n < b[0] || n > b[1]);
                        return (
                          <td key={f.id} className={`cell ${off ? "off" : ""}${g}`} style={{ ["--a" as string]: Math.min(1, n / Math.max(1, b[1] + 1)) }}>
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

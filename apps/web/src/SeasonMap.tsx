import { slotsForDivision, type Season, type Slot } from "@fieldpick/core";
import type { Bent } from "@fieldpick/solver";
import { useMemo, useState } from "react";
import type { DivColors } from "./colors.ts";
import { DivChip, TeamChip, useDivs } from "./Div.tsx";

interface Props {
  season: Season;
  setSeason: (s: Season) => void;
  slots: Slot[];
  colors: DivColors;
  bent: Bent[];
  readOnly: boolean;
}

const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "numeric", day: "numeric", timeZone: "UTC" });

/** One page that draws every constraint where it applies: capacity, slots, coach links, pins. */
export function SeasonMap({ season, setSeason, slots, colors, bent, readOnly }: Props) {
  const { shown, names } = useDivs();
  const all = shown.size === season.divisions.length;
  const [showWorkarounds, setShowWorkarounds] = useState(false);
  const bentLinks = new Map(bent.filter((b) => b.kind === "link").map((b) => [b.index, b.amount]));
  const bentPins = new Map(bent.filter((b) => b.kind === "pin").map((b) => [b.index, b.amount]));
  const teamDiv = useMemo(() => new Map(season.teams.map((t) => [t.code, t.divisionId])), [season.teams]);
  const dates = useMemo(() => [...new Set([...slots.map((s) => s.date), ...season.blackouts])].sort(), [slots, season.blackouts]);
  const blackout = new Set(season.blackouts);
  const fieldLoc = new Map(season.fields.map((f) => [f.id, f.location]));

  // ---- 1. capacity: games each division needs vs slots it may use ----
  const capacity = useMemo(
    () =>
      season.divisions.filter((d) => shown.has(d.id)).map((d) => {
        const n = season.teams.filter((t) => t.divisionId === d.id).length;
        const need = Math.ceil((n * d.gamesPerTeam) / 2);
        const usable = slotsForDivision(slots, d.id);
        const exclusive = usable.filter((s) => s.divisions?.length === 1).length;
        // a team plays at most once a date, so a date holds at most n/2 of this division's games
        const perDate = new Map<string, number>();
        for (const s of usable) perDate.set(s.date, (perDate.get(s.date) ?? 0) + 1);
        const playable = [...perDate.values()].reduce((a, c) => a + Math.min(c, Math.floor(n / 2)), 0);
        return { d, n, need, usable: usable.length, exclusive, shared: usable.length - exclusive, playable };
      }),
    [season.divisions, season.teams, slots, shown],
  );
  const capMax = Math.max(1, ...capacity.map((c) => Math.max(c.usable, c.need)));

  // ---- 2. availability grid ----
  const cell = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const s of slots) {
      const k = `${s.fieldId}|${s.date}`;
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return m;
  }, [slots]);
  const slotBg = (s: Slot) => {
    const ds = s.divisions ?? [];
    if (!ds.length) return "repeating-linear-gradient(45deg,#c9cfc6 0 3px,#e4e8e1 3px 6px)";
    if (ds.length === 1) return colors[ds[0]!]?.solid ?? "#999";
    const step = 100 / ds.length;
    return `linear-gradient(90deg,${ds.map((d, i) => `${colors[d]?.solid} ${i * step}% ${(i + 1) * step}%`).join(",")})`;
  };
  const usableBy = (s: Slot) => all || !s.divisions || s.divisions.some((d) => shown.has(d));

  // ---- 3. coach-link graph: one column per division, in solve order ----
  const plan = season.solvePlan ?? season.divisions.map((d) => [d.id]);
  const order = [...plan.flat(), ...season.divisions.map((d) => d.id).filter((id) => !plan.flat().includes(id))].filter((d) => shown.has(d));
  const groupOf = new Map(plan.flatMap((g, i) => g.map((d) => [d, i] as const)));
  const linked = [...new Set(season.links.flatMap((l) => [l.a, l.b]))].filter((t) => shown.has(teamDiv.get(t) ?? ""));
  const colW = 128;
  const rowH = 24;
  const top = 46;
  const pos = new Map<string, { x: number; y: number }>();
  order.forEach((div, ci) => {
    linked
      .filter((t) => teamDiv.get(t) === div)
      .sort()
      .forEach((t, k) => pos.set(t, { x: 20 + ci * colW + colW / 2, y: top + k * rowH }));
  });
  const graphH = top + Math.max(1, ...order.map((div) => linked.filter((t) => teamDiv.get(t) === div).length)) * rowH + 10;
  const graphW = 40 + order.length * colW;
  const toggleLink = (i: number) =>
    !readOnly && setSeason({ ...season, links: season.links.map((l, j) => (j === i ? { ...l, relaxed: !l.relaxed } : l)) });

  // ---- 4. pins by date ----
  const pins = season.pins.map((p, i) => ({ p, i })).filter(({ p }) => (showWorkarounds || p.kind !== "workaround") && shown.has(teamDiv.get(p.team) ?? ""));
  const pinDates = [...new Set(pins.map(({ p }) => p.date ?? "any"))].sort((a, b) => (a === "any" ? 1 : b === "any" ? -1 : a.localeCompare(b)));
  const togglePin = (i: number) =>
    !readOnly && setSeason({ ...season, pins: season.pins.map((p, j) => (j === i ? { ...p, enabled: !p.enabled } : p)) });
  const chip = (team: string) => <TeamChip team={team} />;

  return (
    <div className="seasonmap">
      <section>
        <h3>Capacity <span className="hint">games each division needs against the slots it may use. Use the division toggles (top right) to focus on some.</span></h3>
        <div className="cap">
          {capacity.map((c) => {
            const short = c.playable < c.need;
            const spare = c.usable - c.need;
            const exact = !short && spare === 0;
            const tight = !short && spare > 0 && c.usable < c.need * 1.15;
            return (
              <div
                key={c.d.id}
                className="caprow"
                title={`${c.d.name}: ${c.n} teams × ${c.d.gamesPerTeam} games = ${c.need} games.\n${c.usable} usable slots (${c.exclusive} only theirs, ${c.shared} shared with other divisions).\nAt most ${c.playable} playable (a team plays once a date).`}
              >
                <DivChip id={c.d.id} title={`${c.d.name}: ${c.n} teams × ${c.d.gamesPerTeam} games`} />
                <span className="bar">
                  <span style={{ width: `${(c.exclusive / capMax) * 100}%`, background: colors[c.d.id]?.solid }} />
                  <span style={{ width: `${(c.shared / capMax) * 100}%`, background: colors[c.d.id]?.soft, borderRight: `2px solid ${colors[c.d.id]?.solid}` }} />
                  <i style={{ left: `${(c.need / capMax) * 100}%` }} title="games needed" />
                </span>
                <span className={`capnum ${short ? "bad" : tight ? "tight" : ""}`}>
                  {c.need} games / {c.usable} slots
                  {short ? " · short!" : exact ? " · exact fit" : tight ? ` · +${spare} tight` : ` · +${spare} spare`}
                </span>
              </div>
            );
          })}
          <p className="hint">Solid = slots only this division may use, light = shared with other divisions, black tick = games needed. “Exact fit” means every slot handed out must be used; “short!” means even a perfect schedule can't fit (a team plays at most once a date).</p>
        </div>
      </section>

      <section>
        <h3>
          Field availability <span className="hint">each block is one start time; colour = which divisions may use it, hatched = any.{!all && ` Showing ${[...shown].join(", ")}.`}</span>
        </h3>
        <div className="avail" style={{ gridTemplateColumns: `minmax(150px,auto) repeat(${dates.length}, minmax(44px,1fr))` }}>
          <div />
          {dates.map((d) => (
            <div key={d} className={`ah ${blackout.has(d) ? "off" : ""}`}>{shortDate(d)}</div>
          ))}
          {season.fields.map((f) => (
            <FieldRow key={f.id} label={`${f.location} ${f.name}`}>
              {dates.map((d) => (
                <div key={d} className={`ac ${blackout.has(d) ? "off" : ""}`}>
                  {(cell.get(`${f.id}|${d}`) ?? []).map((s) => (
                    <span
                      key={s.id}
                      className={`ablk ${usableBy(s) ? "" : "dim"}`}
                      style={{ background: slotBg(s) }}
                      title={`${f.location} ${f.name} · ${shortDate(d)} ${s.start} · ${s.divisions?.join(", ") ?? "any division"}`}
                    />
                  ))}
                </div>
              ))}
            </FieldRow>
          ))}
        </div>
      </section>

      <section>
        <h3>
          Shared coaches <span className="hint">columns in solve order, boxes = solve groups. Solid = enforced, dashed = relaxed, red = bent last solve, arrow = makes the later group wait. {readOnly ? "" : "Click a line to relax/enforce it."}</span>
        </h3>
        <div className="graphwrap">
          <svg width={graphW} height={graphH} className="linkgraph">
            {plan.map((g, gi) => {
              const cols = g.map((d) => order.indexOf(d)).filter((c) => c >= 0);
              if (!cols.length) return null;
              const x0 = 20 + Math.min(...cols) * colW + 4;
              return (
                <g key={gi}>
                  <rect x={x0} y={2} width={cols.length * colW - 8} height={graphH - 4} rx={8} className="sgroup" />
                  <text x={x0 + 8} y={16} className="glabel">group {gi + 1}</text>
                </g>
              );
            })}
            {order.map((div, ci) => (
              <text key={div} x={20 + ci * colW + colW / 2} y={32} textAnchor="middle" className="dlabel" fill={colors[div]?.solid}><title>{names[div] ?? div}</title>{div}</text>
            ))}
            {season.links.map((l, i) => {
              const a = pos.get(l.a);
              const b = pos.get(l.b);
              if (!a || !b) return null;
              const ga = groupOf.get(teamDiv.get(l.a) ?? "") ?? 0;
              const gb = groupOf.get(teamDiv.get(l.b) ?? "") ?? 0;
              const [p, q] = a.x <= b.x ? [a, b] : [b, a];
              const mid = (p.x + q.x) / 2;
              const d = p.x === q.x ? `M${p.x + 46} ${p.y} C${p.x + 96} ${p.y} ${q.x + 96} ${q.y} ${q.x + 46} ${q.y}` : `M${p.x + 46} ${p.y} C${mid} ${p.y} ${mid} ${q.y} ${q.x - 46} ${q.y}`;
              const isBent = bentLinks.has(i);
              const cls = `edge ${l.relaxed ? "relaxed" : ""} ${isBent ? "bent" : ""} ${readOnly ? "" : "click"}`;
              return (
                <g key={i} onClick={() => toggleLink(i)}>
                  <title>{`${l.label ?? "link"}: ${l.a} / ${l.b}\n${l.relaxed ? "relaxed (may overlap)" : "enforced"}${isBent ? ` · BENT ×${bentLinks.get(i)}` : ""}${ga !== gb && !l.relaxed ? `\ngroup ${Math.max(ga, gb) + 1} waits for group ${Math.min(ga, gb) + 1}` : ""}`}</title>
                  <path d={d} className="hit" />
                  <path d={d} className={cls} markerEnd={ga !== gb && !l.relaxed ? "url(#wait)" : undefined} />
                </g>
              );
            })}
            <defs>
              <marker id="wait" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill="#445" />
              </marker>
            </defs>
            {[...pos].map(([t, p]) => (
              <g key={t}>
                <rect x={p.x - 46} y={p.y - 9} width={92} height={18} rx={9} fill={colors[teamDiv.get(t) ?? ""]?.soft} stroke={colors[teamDiv.get(t) ?? ""]?.solid} />
                <text x={p.x} y={p.y + 4} textAnchor="middle" className="tlabel" fill={colors[teamDiv.get(t) ?? ""]?.solid}>{t.replace("_", " ")}</text>
              </g>
            ))}
          </svg>
        </div>
      </section>

      <section>
        <h3>
          Pins{" "}
          <span className="hint">
            {season.pins.filter((p) => p.enabled).length} of {season.pins.length} on. {readOnly ? "" : "Click a pin to switch it on/off."}
          </span>{" "}
          <label className="hint inline">
            <input type="checkbox" checked={showWorkarounds} onChange={(e) => setShowWorkarounds(e.target.checked)} /> show workaround pins
          </label>
        </h3>
        <div className="pincal">
          {pinDates.map((d) => (
            <div key={d} className="pcol">
              <div className="ah">{d === "any" ? "any date" : shortDate(d)}</div>
              {pins
                .filter(({ p }) => (p.date ?? "any") === d)
                .map(({ p, i }) => (
                  <button
                    key={i}
                    className={`pincard ${p.enabled ? "" : "off"} ${bentPins.has(i) ? "bent" : ""} ${p.kind}`}
                    onClick={() => togglePin(i)}
                    disabled={readOnly}
                    title={`${p.why}\n${p.kind}${p.enabled ? "" : " (off)"}${bentPins.has(i) ? ` · BENT ×${bentPins.get(i)}` : ""}`}
                  >
                    {chip(p.team)}
                    <span className="pwhat">
                      {p.op === "==" ? "" : p.op} {p.n === 0 ? "no game" : `${p.n} game${p.n > 1 ? "s" : ""}`}
                      {p.start && ` @ ${p.start}`}
                      {p.startMax && ` by ${p.startMax}`}
                      {p.fieldMatch && ` · ${fieldLoc.get(p.fieldMatch) ?? p.fieldMatch}`}
                    </span>
                  </button>
                ))}
            </div>
          ))}
          {!pinDates.length && <p className="hint">No pins.</p>}
        </div>
      </section>
    </div>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <div className="af">{label}</div>
      {children}
    </>
  );
}

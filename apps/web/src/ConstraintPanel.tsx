import type { Season } from "@fieldpick/core";
import type { Bent, ModelOptions } from "@fieldpick/solver";
import type { DivColors } from "./colors.ts";
import type { RunOptions } from "./orchestrate.ts";

interface Props {
  season: Season;
  setSeason: (s: Season) => void;
  run: RunOptions;
  setRun: (r: RunOptions) => void;
  bent: Bent[];
  colors: DivColors;
  /** Viewer role (or a solve in progress): everything is shown but disabled. */
  readOnly: boolean;
}

export function ConstraintPanel({ season, setSeason, run, setRun, bent, colors, readOnly }: Props) {
  const o = run.opts;
  const setOpt = <K extends keyof ModelOptions>(k: K, v: ModelOptions[K]) => setRun({ ...run, opts: { ...o, [k]: v } });
  const bentLinks = new Map(bent.filter((b) => b.kind === "link").map((b) => [b.index, b.amount]));
  const bentPins = new Map(bent.filter((b) => b.kind === "pin").map((b) => [b.index, b.amount]));
  const teamDiv = new Map(season.teams.map((t) => [t.code, t.divisionId]));
  const plan = season.solvePlan ?? season.divisions.map((d) => [d.id]);

  const toggle = (label: string, k: keyof ModelOptions, help: string) => (
    <label className="row" title={help}>
      <input type="checkbox" checked={o[k] as boolean} onChange={(e) => setOpt(k, e.target.checked as never)} /> {label}
    </label>
  );
  const slider = (label: string, k: keyof ModelOptions, max: number, help: string) => (
    <label className="slider" title={help}>
      <span>{label}</span>
      <input type="range" min={0} max={max} value={o[k] as number} onChange={(e) => setOpt(k, Number(e.target.value) as never)} />
      <b>{o[k] as number}</b>
    </label>
  );
  const chip = (team: string) => (
    <span className="chip" style={{ background: colors[teamDiv.get(team) ?? ""]?.soft, color: colors[teamDiv.get(team) ?? ""]?.solid }}>{team}</span>
  );

  // merge group i with the one after it / split it apart
  const merge = (i: number) => {
    const p = plan.map((g) => [...g]);
    p.splice(i, 2, [...p[i]!, ...p[i + 1]!]);
    setSeason({ ...season, solvePlan: p });
  };
  const split = (i: number) => {
    const p = plan.map((g) => [...g]);
    p.splice(i, 1, ...p[i]!.map((d) => [d]));
    setSeason({ ...season, solvePlan: p });
  };

  return (
    <aside className="panel">
      <fieldset disabled={readOnly}>
      <h3>Rules</h3>
      {toggle("Home/away within 1", "homeAwayBalance", "Each team's home and away counts differ by at most one")}
      {toggle("Opponent balance", "opponentBalance", "Each pair meets an even number of times (round robin)")}
      {toggle("Shared-coach links", "teamLinks", "Linked teams never play at overlapping times")}
      {toggle("Pins", "pins", "Enforce the enabled pins below")}
      {toggle("Elastic (show what bends)", "elastic", "Links and pins may bend at a high penalty instead of failing; bent ones are listed and flagged")}

      <h3>Preferences</h3>
      {slider("Field balance", "fieldBalanceWeight", 20, "Penalty per game a team is off its fair share at a field")}
      {slider("Early-start balance", "earlyStartWeight", 20, "Penalty per early game a team is off its fair share")}
      {slider("Good/bad fields", "fieldQualityWeight", 10, "Reward good fields, avoid bad ones (only matters when there are spare slots)")}

      <h3>Solver</h3>
      <label className="slider" title="Seconds per group before taking the best schedule found so far">
        <span>Time / group</span>
        <input type="range" min={5} max={120} step={5} value={run.timeLimitSeconds} onChange={(e) => setRun({ ...run, timeLimitSeconds: Number(e.target.value) })} />
        <b>{run.timeLimitSeconds}s</b>
      </label>
      <label className="slider" title="Parallel attempts per group with different random seeds; best wins. Auto uses the cores that groups waiting on shared coaches leave idle.">
        <span>Race width</span>
        <input type="range" min={0} max={4} value={run.raceWidth} onChange={(e) => setRun({ ...run, raceWidth: Number(e.target.value) })} />
        <b>{run.raceWidth === 0 ? "auto" : `×${run.raceWidth}`}</b>
      </label>
      <label className="slider" title="Web Workers running HiGHS at once">
        <span>Workers</span>
        <input type="range" min={1} max={Math.max(2, navigator.hardwareConcurrency || 4)} value={run.maxWorkers} onChange={(e) => setRun({ ...run, maxWorkers: Number(e.target.value) })} />
        <b>{run.maxWorkers}</b>
      </label>

      <h3>Solve plan</h3>
      <p className="hint">Groups solve jointly; later groups work around earlier ones. Merge tightly linked divisions.</p>
      <ol className="plan">
        {plan.map((g, i) => (
          <li key={g.join()}>
            {g.map((d) => (
              <span key={d} className="chip" style={{ background: colors[d]?.solid, color: "#fff" }}>{d}</span>
            ))}
            <span className="planbtns">
              {i < plan.length - 1 && <button className="mini" onClick={() => merge(i)} title="Solve together with the next group">⤓ merge</button>}
              {g.length > 1 && <button className="mini" onClick={() => split(i)}>split</button>}
            </span>
          </li>
        ))}
      </ol>

      <h3>Shared coaches ({season.links.length})</h3>
      <ul className="clist">
        {season.links.map((l, i) => (
          <li key={i} className={bentLinks.has(i) ? "bent" : ""}>
            <input
              type="checkbox"
              checked={!l.relaxed}
              title="Enforce (unchecked = accepted overlap)"
              onChange={(e) => setSeason({ ...season, links: season.links.map((x, j) => (j === i ? { ...x, relaxed: !e.target.checked } : x)) })}
            />
            {chip(l.a)}
            {chip(l.b)}
            {bentLinks.has(i) && <span className="badge">bent ×{bentLinks.get(i)}</span>}
          </li>
        ))}
      </ul>

      <h3>Pins ({season.pins.filter((p) => p.enabled).length}/{season.pins.length} on)</h3>
      <p className="hint">“workaround” pins were hand-added so CBC could find a schedule; try leaving them off.</p>
      <ul className="clist">
        {season.pins.map((p, i) => (
          <li key={i} className={bentPins.has(i) ? "bent" : p.enabled ? "" : "off"}>
            <input
              type="checkbox"
              checked={p.enabled}
              onChange={(e) => setSeason({ ...season, pins: season.pins.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)) })}
            />
            <span className={`kind ${p.kind}`}>{p.kind === "request" ? "req" : "wk"}</span>
            <span className="why" title={p.why}>{p.why}</span>
            {bentPins.has(i) && <span className="badge">bent</span>}
          </li>
        ))}
      </ul>
      </fieldset>
    </aside>
  );
}

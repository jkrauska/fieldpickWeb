import { generateSlots, parseSeason, validateSchedule, type Season } from "@fieldpick/core";
import { DEFAULT_OPTIONS } from "@fieldpick/solver";
import { useMemo, useRef, useState } from "react";
import fall2026 from "../../../fixtures/fall-2026.json";
import { divisionColors } from "./colors.ts";
import { ConstraintPanel } from "./ConstraintPanel.tsx";
import { FieldGrid } from "./FieldGrid.tsx";
import { Heatmap } from "./Heatmap.tsx";
import { allBent, runPlan, type GroupState, type RunOptions } from "./orchestrate.ts";
import { ScheduleTable } from "./ScheduleTable.tsx";

const TABS = ["Field grid", "Table", "Field balance", "Issues", "Fields"] as const;
type Tab = (typeof TABS)[number];

export function App() {
  const [season, setSeason] = useState<Season>(() => parseSeason(fall2026));
  const [run, setRun] = useState<RunOptions>({
    opts: DEFAULT_OPTIONS,
    timeLimitSeconds: 20,
    raceWidth: 1,
    maxWorkers: Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)),
  });
  const [groups, setGroups] = useState<GroupState[]>([]);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [tab, setTab] = useState<Tab>("Field grid");
  const [focusTeam, setFocusTeam] = useState<string | null>(null);
  const cancelRef = useRef<() => void>(undefined);

  const slots = useMemo(() => generateSlots(season), [season]);
  const colors = useMemo(() => divisionColors(season.divisions.map((d) => d.id)), [season.divisions]);
  const games = useMemo(() => groups.flatMap((g) => (g.state === "done" ? g.best!.games : [])), [groups]);
  const report = useMemo(() => (games.length ? validateSchedule(season, games, slots) : null), [season, games, slots]);
  const bent = allBent(groups);
  const flagged = new Set([...(report?.violations ?? []), ...(report?.notes ?? [])].flatMap((v) => v.slotIds ?? []));

  const solve = async () => {
    setBusy(true);
    const t0 = performance.now();
    const tick = setInterval(() => setElapsed(Math.round((performance.now() - t0) / 1000)), 250);
    const h = runPlan(season, run, setGroups);
    cancelRef.current = h.cancel;
    await h.done;
    clearInterval(tick);
    setElapsed(Math.round((performance.now() - t0) / 1000));
    setBusy(false);
  };

  return (
    <div className="app">
      <header className="top">
        <img src="/foam-finger.svg" alt="" className="logo" />
        <div className="brand">
          <h1>fieldpick</h1>
          <span>{season.name} · {season.teams.length} teams · {season.fields.length} fields · {slots.length} slots</span>
        </div>
        <div className="actions">
          {busy ? (
            <button className="stop" onClick={() => cancelRef.current?.()}>Stop</button>
          ) : (
            <button className="go" onClick={solve}>▶ Solve season</button>
          )}
          <a className="logout" href="/logout">Log out</a>
        </div>
      </header>

      {groups.length > 0 && (
        <div className="progress">
          {groups.map((g, i) => (
            <div key={i} className={`grp ${g.state} ${g.best?.mode === "elastic" ? "elastic" : ""}`} title={g.deps.length ? `waits for group ${g.deps.map((d) => d + 1).join(", ")}` : "no dependencies"}>
              <b>{g.divisions.join("+")}</b>
              <span>
                {g.state === "running" ? `solving… ${g.attempts.length}/${run.raceWidth}` : g.state}
                {g.best && ` · ${(g.best.ms / 1000).toFixed(1)}s · ${g.best.status}${g.best.mode === "elastic" ? ` · ${g.best.bent.length} bent` : ""}${g.best.objective !== undefined ? ` · obj ${Math.round(g.best.objective)}` : ""}`}
              </span>
            </div>
          ))}
          <div className="grp total">
            <b>{elapsed}s</b>
            <span>{games.length} games · {report?.violations.length ?? 0} issues · {bent.length} bent</span>
          </div>
        </div>
      )}

      <div className="body">
        <ConstraintPanel season={season} setSeason={setSeason} run={run} setRun={setRun} bent={bent} colors={colors} />
        <main>
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t} className={t === tab ? "on" : ""} onClick={() => setTab(t)}>
                {t}
                {t === "Issues" && report && report.violations.length > 0 && <span className="badge">{report.violations.length}</span>}
              </button>
            ))}
            <span className="legend">
              {season.divisions.map((d) => (
                <span key={d.id} className="chip" style={{ background: colors[d.id]?.solid, color: "#fff" }} title={d.name}>{d.id}</span>
              ))}
            </span>
          </nav>
          {tab === "Field grid" && <FieldGrid season={season} slots={slots} games={games} colors={colors} flagged={flagged} focusTeam={focusTeam} setFocusTeam={setFocusTeam} />}
          {tab === "Table" && <ScheduleTable season={season} slots={slots} games={games} colors={colors} flagged={flagged} />}
          {tab === "Field balance" && <Heatmap season={season} slots={slots} report={report} />}
          {tab === "Issues" && (
            <div className="issues">
              {!report && <p className="hint">Solve to see issues.</p>}
              {bent.length > 0 && (
                <>
                  <h3>Bent constraints</h3>
                  <p className="hint">Elastic mode let these bend so the rest of the schedule could be built. Merge their groups in the solve plan, relax a link, or turn off a pin.</p>
                  <ul>{bent.map((b, i) => <li key={i}><span className={`kind ${b.kind}`}>{b.kind}</span> {b.label} <b>×{b.amount}</b></li>)}</ul>
                </>
              )}
              {report && (
                <>
                  <h3>Rule check ({report.violations.length})</h3>
                  {report.violations.length === 0 ? <p className="ok">Every rule passes. ✔</p> : <ul>{report.violations.map((v, i) => <li key={i}><span className="kind">{v.rule}</span> {v.message}</li>)}</ul>}
                  {report.notes.length > 0 && (
                    <>
                      <h3>Accepted overlaps ({report.notes.length})</h3>
                      <ul>{report.notes.map((v, i) => <li key={i}>{v.message}</li>)}</ul>
                    </>
                  )}
                </>
              )}
            </div>
          )}
          {tab === "Fields" && (
            <div className="fields">
              {season.fields.map((f) => {
                const fs = slots.filter((s) => s.fieldId === f.id);
                const byDiv = new Map<string, number>();
                fs.forEach((s) => (s.divisions ?? ["any"]).forEach((d) => byDiv.set(d, (byDiv.get(d) ?? 0) + 1)));
                return (
                  <div key={f.id} className="fcard">
                    <h4>{f.location} <span>{f.name}</span></h4>
                    <dl>
                      <dt>Code</dt><dd>{f.id}</dd>
                      <dt>Size</dt><dd>{f.size ?? "—"}</dd>
                      <dt>Infield</dt><dd>{f.infield ?? "—"}</dd>
                      <dt>Quality</dt><dd><span className={`q ${f.quality}`} /> {f.quality}</dd>
                      <dt>Slots</dt><dd>{fs.length}</dd>
                    </dl>
                    <div>{[...byDiv].map(([d, n]) => <span key={d} className="chip" style={{ background: colors[d]?.soft, color: colors[d]?.solid }}>{d} {n}</span>)}</div>
                  </div>
                );
              })}
            </div>
          )}
          <footer>
            Source: {season.source} · solver: HiGHS (WebAssembly) in {run.maxWorkers} Web Workers ·{" "}
            <a href="https://github.com/jkrauska/fieldpickWeb">GitHub</a>
          </footer>
        </main>
      </div>
    </div>
  );
}

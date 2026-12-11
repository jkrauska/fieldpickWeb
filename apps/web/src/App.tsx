import { generateSlots, parseSeason, validateSchedule, type Season } from "@fieldpick/core";
import { DEFAULT_OPTIONS } from "@fieldpick/solver";
import { useEffect, useMemo, useRef, useState } from "react";
import { divisionColors } from "./colors.ts";
import { DivChip, DivContext, DivToggles, type DivInfo } from "./Div.tsx";
import { ConstraintPanel } from "./ConstraintPanel.tsx";
import { FieldGrid } from "./FieldGrid.tsx";
import { Heatmap } from "./Heatmap.tsx";
import { deleteRun, getRole, listRuns, loadRun, r2Cache, saveRun, type Role, type RunSummary } from "./api.ts";
import { allBent, runPlan, type GroupState, type RunOptions } from "./orchestrate.ts";
import { ScheduleTable } from "./ScheduleTable.tsx";
import { SeasonMap } from "./SeasonMap.tsx";
import { NewSeason } from "./NewSeason.tsx";
import { BUILTIN, DEFAULT_SEASON, allSeasons, initialSeasonId, rememberSeason, type SeasonEntry } from "./seasons.ts";

const EMPTY = parseSeason({ id: "", leagueId: "", name: "Loading…", fields: [], availability: [], divisions: [], teams: [] });

const TABS = ["Field grid", "Table", "Season map", "Field balance", "Issues", "Fields"] as const;
type Tab = (typeof TABS)[number];

export function App() {
  const [seasonId, setSeasonId] = useState(initialSeasonId);
  const [loaded, setSeason] = useState<Season | null>(null);
  const season = loaded ?? EMPTY;
  const [run, setRun] = useState<RunOptions>({
    opts: DEFAULT_OPTIONS,
    timeLimitSeconds: 20,
    raceWidth: 0, // auto
    maxWorkers: Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)),
  });
  const [groups, setGroups] = useState<GroupState[]>([]);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [tab, setTab] = useState<Tab>("Field grid");
  const [focusTeam, setFocusTeam] = useState<string | null>(null);
  const [shown, setShown] = useState<Set<string> | null>(null);
  // Phones: the grid views are far too dense below ~760px; say so once per session.
  const [phoneOk, setPhoneOk] = useState(() => sessionStorage.getItem("fp_phone_ok") === "1" || !matchMedia("(max-width: 760px)").matches);
  const cancelRef = useRef<() => void>(undefined);
  const [role, setRole] = useState<Role | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [runId, setRunId] = useState<string>("");
  const [saveNote, setSaveNote] = useState("");
  const readOnly = role !== "editor";

  const [seasons, setSeasons] = useState<SeasonEntry[]>(BUILTIN);
  const [newOpen, setNewOpen] = useState(false);
  const entry = seasons.find((x) => x.id === seasonId) ?? BUILTIN.find((x) => x.id === DEFAULT_SEASON)!;
  const PUBLISHED = "published";
  const openRun = async (id: string) => {
    if (id === PUBLISHED) {
      // The league's real schedule, as one pseudo-group, so every view and the validator score it.
      const games = (await entry.published?.()) ?? [];
      const base = await entry.load();
      setSeason(base);
      setGroups([{ divisions: base.divisions.map((d) => d.id), deps: [], state: "done", attempts: [],
        best: { divisions: base.divisions.map((d) => d.id), status: "published" as never, mode: "hard", rawStatus: "published", ms: 0, binaries: 0, rows: 0, games, bent: [] } }]);
      setElapsed(0);
      setRunId(PUBLISHED);
      return;
    }
    const saved = await loadRun(id);
    if (!saved) return;
    setSeason(parseSeason(saved.season));
    setRun((r) => ({ ...r, ...saved.run, maxWorkers: r.maxWorkers }));
    setGroups(saved.groups);
    setElapsed(Math.round(saved.summary.wallMs / 1000));
    setRunId(id);
  };

  useEffect(() => void getRole().then(setRole), []);
  const [seasonsReady, setSeasonsReady] = useState(false);
  const refreshSeasons = async () => {
    setSeasons(await allSeasons());
    setSeasonsReady(true);
  };
  useEffect(() => void refreshSeasons(), []);

  // On season change: load its config, then open its latest saved run so nobody waits for a solve.
  useEffect(() => {
    let live = true;
    void (async () => {
      if (!seasonsReady) return;
      const base = await entry.load().catch(() => null);
      if (!base) return setSeasonId(DEFAULT_SEASON);
      if (!live) return;
      rememberSeason(entry.id);
      setSeason(base);
      setGroups([]);
      setRunId("");
      setSaveNote("");
      setElapsed(0);
      setShown(null);
      setFocusTeam(null);
      setRun((r) => ({ ...r, opts: DEFAULT_OPTIONS, timeLimitSeconds: 20, raceWidth: 0 })); // a saved run below may override
      const list = await listRuns(base.id);
      if (!live) return;
      setRuns(list);
      if (list[0]?.id) await openRun(list[0].id);
      else if (entry.published) await openRun(PUBLISHED);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id, seasonsReady]);

  const slots = useMemo(() => generateSlots(season), [season]);
  const colors = useMemo(() => divisionColors(season.divisions.map((d) => d.id)), [season.divisions]);
  const divIds = useMemo(() => season.divisions.map((d) => d.id), [season.divisions]);
  const divInfo: DivInfo = useMemo(
    () => ({
      colors,
      names: Object.fromEntries(season.divisions.map((d) => [d.id, d.name])),
      teamDiv: new Map(season.teams.map((t) => [t.code, t.divisionId])),
      shown: shown ?? new Set(divIds),
    }),
    [colors, season.divisions, season.teams, shown, divIds],
  );
  const games = useMemo(() => groups.flatMap((g) => (g.state === "done" ? g.best!.games : [])), [groups]);
  const report = useMemo(() => (games.length ? validateSchedule(season, games, slots) : null), [season, games, slots]);
  const bent = allBent(groups);
  const flagged = new Set([...(report?.violations ?? []), ...(report?.notes ?? [])].flatMap((v) => v.slotIds ?? []));

  const solve = async () => {
    if (readOnly) return;
    setBusy(true);
    setRunId("");
    setSaveNote("");
    const t0 = performance.now();
    const tick = setInterval(() => setElapsed(Math.round((performance.now() - t0) / 1000)), 250);
    const h = runPlan(season, { ...run, cache: r2Cache }, setGroups);
    cancelRef.current = h.cancel;
    const final = await h.done;
    clearInterval(tick);
    const wallMs = Math.round(performance.now() - t0);
    setElapsed(Math.round(wallMs / 1000));
    setBusy(false);
    // Save every completed run so viewers (and the next page load) see it without solving.
    if (final.every((g) => g.state === "done")) {
      const finalGames = final.flatMap((g) => g.best!.games);
      const rep = validateSchedule(season, finalGames, slots);
      const summary: RunSummary = {
        seasonId: season.id,
        games: finalGames.length,
        violations: rep.violations.length,
        bent: final.flatMap((g) => g.best?.bent ?? []).length,
        optimalGroups: final.filter((g) => g.best?.status === "optimal").length,
        totalGroups: final.length,
        wallMs,
      };
      const { cache: _omit, ...runOpts } = { ...run, cache: undefined };
      const id = await saveRun({ summary, season, run: runOpts, groups: final.map((g) => ({ ...g, attempts: [] })) });
      if (id) {
        setRunId(id);
        setRuns(await listRuns(season.id));
        setSaveNote("saved");
      } else setSaveNote("not saved");
    }
  };

  const runLabel = (r: RunSummary) =>
    `${new Date(`${r.createdAt}Z`).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${r.violations} issues · ${r.optimalGroups}/${r.totalGroups} optimal`;

  return (
    <DivContext.Provider value={divInfo}>
    {!phoneOk && (
      <div className="phonegate" role="dialog" aria-modal="true" aria-labelledby="phonegate-title">
        <div>
          <img src="/logo-128.png" alt="" width={44} />
          <h2 id="phonegate-title">Too dense for a phone</h2>
          <p>This page is really too dense to view on a phone — please log in from a bigger screen.</p>
          <a className="go" href="/logout">Log out</a>
          <button className="mini" onClick={() => { sessionStorage.setItem("fp_phone_ok", "1"); setPhoneOk(true); }}>Continue anyway</button>
        </div>
      </div>
    )}
    {newOpen && (
      <NewSeason
        seasons={seasons}
        onClose={() => setNewOpen(false)}
        onCreated={async (id) => {
          setNewOpen(false);
          await refreshSeasons();
          setSeasonId(id);
        }}
      />
    )}
    <div className="app" hidden={!phoneOk}>
      <header className="top">
        <img src="/logo-128.png" alt="fieldpick" className="logo" />
        <div className="brand">
          <h1>fieldpick</h1>
          <span className="seasonline">
            <select className="seasonpick" value={seasonId} onChange={(e) => setSeasonId(e.target.value)} disabled={busy} title="Season">
              {seasons.map((x) => (
                <option key={x.id} value={x.id}>{x.label}{x.saved ? " ✎" : ""}</option>
              ))}
            </select>
            {!readOnly && <button className="mini newbtn" onClick={() => setNewOpen(true)} disabled={busy} title="Start a new season from a past one">＋ New season</button>}
            {season.teams.length} teams · {season.fields.length} fields · {slots.length} slots
          </span>
        </div>
        <div className="actions">
          {role === "viewer" && <span className="viewonly" title="Signed in with the viewer password: you can browse saved schedules but not solve or change anything">👁 View only</span>}
          {role === "editor" && <span className="editor">Editor</span>}
          <select className="runs" value={runId} onChange={(e) => e.target.value && void openRun(e.target.value)} disabled={busy} title="Saved runs">
            <option value="">{runs.length ? (runId ? "Saved runs" : "Unsaved run") : "No saved runs yet"}</option>
            {entry.published && <option value={PUBLISHED}>📋 Published schedule (what the league used)</option>}
            {runs.map((r) => (
              <option key={r.id} value={r.id}>{runLabel(r)}</option>
            ))}
          </select>
          {!readOnly && runId && runId !== PUBLISHED && (
            <button className="mini" title="Delete this saved run" onClick={async () => { if (confirm("Delete this saved run?") && (await deleteRun(runId))) { setRuns(await listRuns(season.id)); setRunId(""); } }}>🗑</button>
          )}
          {saveNote && <span className="hint">{saveNote}</span>}
          {!readOnly &&
            (busy ? (
              <button className="stop" onClick={() => cancelRef.current?.()}>Stop</button>
            ) : (
              <button className="go" onClick={solve}>▶ Solve season</button>
            ))}
          <a className="logout" href="/logout">Log out</a>
        </div>
      </header>

      {groups.length > 0 && (
        <div className="progress">
          {groups.map((g, i) => (
            <div key={i} className={`grp ${g.state} ${g.best?.mode === "elastic" ? "elastic" : ""} ${g.best?.cached ? "cached" : ""}`} title={`${g.best?.cached ? "Pulled from the result cache (R2): these exact inputs were already solved to proven optimal.\n" : ""}${g.deps.length ? `waits for group ${g.deps.map((d) => d + 1).join(", ")}` : "no dependencies"}`}>
              <b className="gdivs">{g.divisions.map((d) => <DivChip key={d} id={d} />)}</b>
              <span>
                {g.state === "running"
                  ? `solving… ${g.attempts.length}/${g.width ?? 1}${(g.width ?? 1) > 1 ? " seeds" : ""}`
                  : g.best?.cached
                    ? `⚡ cached · saved ${(g.best.ms / 1000).toFixed(1)}s`
                    : g.state}
                {g.best && `${g.best.cached ? "" : ` · ${(g.best.ms / 1000).toFixed(1)}s`} · ${g.best.status}${g.best.mode === "elastic" ? ` · ${g.best.bent.length} bent` : ""}${g.best.objective !== undefined ? ` · obj ${Math.round(g.best.objective)}` : ""}`}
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
        <ConstraintPanel season={season} setSeason={setSeason} run={run} setRun={setRun} bent={bent} colors={colors} readOnly={readOnly || busy} />
        <main>
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t} className={t === tab ? "on" : ""} onClick={() => setTab(t)}>
                {t}
                {t === "Issues" && report && report.violations.length > 0 && <span className="badge">{report.violations.length}</span>}
              </button>
            ))}
            <span className="legend">
              <DivToggles ids={divIds} setShown={setShown} />
            </span>
          </nav>
          {tab === "Field grid" && <FieldGrid season={season} slots={slots} games={games} colors={colors} flagged={flagged} focusTeam={focusTeam} setFocusTeam={setFocusTeam} />}
          {tab === "Table" && <ScheduleTable season={season} slots={slots} games={games} colors={colors} flagged={flagged} />}
          {tab === "Season map" && <SeasonMap season={season} setSeason={setSeason} slots={slots} colors={colors} bent={bent} readOnly={readOnly || busy} />}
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
                    <div>{[...byDiv].map(([d, n]) => (d === "any" ? <span key={d} className="chip">any {n}</span> : <DivChip key={d} id={d}> {n}</DivChip>))}</div>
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
    </DivContext.Provider>
  );
}

import { addDays, cloneSeason, generateSlots, seasonStart, slotsForDivision, weekShift, type Season } from "@fieldpick/core";
import { useEffect, useMemo, useState } from "react";
import { saveSeason } from "./api.ts";
import { DivChip } from "./Div.tsx";
import type { SeasonEntry } from "./seasons.ts";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

/** Guess next year's name: "Spring 2026" -> "Spring 2027". */
const nextName = (n: string) => n.replace(/(\d{4})/, (y) => String(Number(y) + 1));

/**
 * "New season": copy a past season (fields, availability pattern, division rules, solve plan),
 * move every date by whole weeks to a new opening day, set team counts, save it on the server.
 */
export function NewSeason({ seasons, onClose, onCreated }: { seasons: SeasonEntry[]; onClose: () => void; onCreated: (id: string) => void }) {
  const [templateId, setTemplateId] = useState(seasons.find((s) => !s.saved)?.id ?? seasons[0]?.id ?? "");
  const [tpl, setTpl] = useState<Season | null>(null);
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [blackouts, setBlackouts] = useState("");
  const [divs, setDivs] = useState<Record<string, { teams: number; gamesPerTeam: number; gameMinutes: number }>>({});
  const [keepLinks, setKeepLinks] = useState(false);
  const [keepPins, setKeepPins] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  // Load the template and prefill everything one year on (52 weeks keeps weekdays).
  useEffect(() => {
    const e = seasons.find((s) => s.id === templateId);
    if (!e) return;
    let live = true;
    void e.load().then((s) => {
      if (!live) return;
      setTpl(s);
      setName(nextName(s.name));
      const st = addDays(seasonStart(s), 364);
      setStart(st);
      setBlackouts(s.blackouts.map((b) => addDays(b, 364)).join(", "));
      setDivs(Object.fromEntries(s.divisions.map((d) => [d.id, { teams: s.teams.filter((t) => t.divisionId === d.id).length, gamesPerTeam: d.gamesPerTeam, gameMinutes: d.gameMinutes }])));
    });
    return () => {
      live = false;
    };
  }, [templateId, seasons]);

  const id = slug(name);
  const draft = useMemo(() => {
    if (!tpl || !start) return null;
    try {
      return cloneSeason(tpl, {
        id,
        name,
        start,
        blackouts: blackouts.split(/[\s,]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)),
        divisions: divs,
        keepLinks,
        keepPins,
        source: `cloned from ${tpl.name}`,
      });
    } catch {
      return null;
    }
  }, [tpl, start, id, name, blackouts, divs, keepLinks, keepPins]);
  const slots = useMemo(() => (draft ? generateSlots(draft) : []), [draft]);
  const shiftWeeks = tpl && start ? weekShift(seasonStart(tpl), start) / 7 : 0;
  const snapped = draft?.weekStart && draft.weekStart !== start ? draft.weekStart : null;
  const taken = seasons.some((s) => s.id === id);

  const create = async () => {
    if (!draft) return;
    setSaving(true);
    setErr("");
    const e = await saveSeason(draft, templateId);
    setSaving(false);
    if (e) setErr(e);
    else onCreated(id);
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ns-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="newseason">
        <h2 id="ns-title">New season</h2>
        <p className="hint">Copies a past season's fields, availability, division rules and solve plan, and moves every date by whole weeks. Coach links and team requests name this year's teams, so they start empty.</p>
        <div className="nsgrid">
          <label>Start from
            <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {seasons.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <label>Name
            <input value={name} onChange={(e) => setName(e.target.value)} />
            <small className={taken ? "bad" : ""}>id: {id || "—"}{taken ? " (already exists: saving replaces it)" : ""}</small>
          </label>
          <label>Week 1 starts
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            <small>{snapped ? `snapped to ${snapped} to keep weekdays · ` : ""}{shiftWeeks >= 0 ? "+" : ""}{shiftWeeks} weeks from {tpl?.name}</small>
          </label>
          <label className="wide">Blackout dates
            <input value={blackouts} onChange={(e) => setBlackouts(e.target.value)} placeholder="2027-03-27, 2027-03-28" />
            <small>Moved from the template; edit for this year's holidays.</small>
          </label>
        </div>
        <table className="nsdivs">
          <thead>
            <tr><th>Division</th><th>Teams</th><th>Games / team</th><th>Minutes</th><th>Capacity</th></tr>
          </thead>
          <tbody>
            {tpl?.divisions.map((d) => {
              const v = divs[d.id];
              if (!v) return null;
              const have = slotsForDivision(slots, d.id).length;
              const need = Math.ceil((v.teams * v.gamesPerTeam) / 2);
              const set = (k: keyof typeof v, n: number) => setDivs({ ...divs, [d.id]: { ...v, [k]: Math.max(0, n) } });
              return (
                <tr key={d.id}>
                  <td><DivChip id={d.id} /> {d.name}</td>
                  <td><input type="number" min={0} value={v.teams} onChange={(e) => set("teams", +e.target.value)} /></td>
                  <td><input type="number" min={1} value={v.gamesPerTeam} onChange={(e) => set("gamesPerTeam", +e.target.value)} /></td>
                  <td><input type="number" min={30} step={15} value={v.gameMinutes} onChange={(e) => set("gameMinutes", +e.target.value)} disabled title="Slots come from the template's start times; change minutes in the season file for now" /></td>
                  <td className={have < need ? "bad" : have === need ? "" : "ok"}>{need} games / {have} slots{have < need ? " — short!" : have === need ? " — exact" : ` — +${have - need}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="nsopts">
          <label><input type="checkbox" checked={keepLinks} onChange={(e) => setKeepLinks(e.target.checked)} /> Keep coach links ({tpl?.links.length ?? 0})</label>
          <label><input type="checkbox" checked={keepPins} onChange={(e) => setKeepPins(e.target.checked)} /> Keep team pins ({tpl?.pins.length ?? 0})</label>
          <span>{slots.length} slots · {draft?.teams.length ?? 0} teams</span>
        </div>
        {err && <p className="bad">Couldn't save: {err}</p>}
        <div className="nsbtns">
          <button className="mini" onClick={onClose}>Cancel</button>
          <button className="go" disabled={!draft || !id || saving} onClick={() => void create()}>{saving ? "Saving…" : "Create season"}</button>
        </div>
      </div>
    </div>
  );
}

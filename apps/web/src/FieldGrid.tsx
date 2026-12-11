import { toMinutes, weekIndex, type Game, type Season, type Slot } from "@fieldpick/core";
import { useMemo, useState } from "react";
import type { DivColors } from "./colors.ts";
import { useDivs } from "./Div.tsx";

interface Props {
  season: Season;
  slots: Slot[];
  games: Game[];
  colors: DivColors;
  /** slotIds involved in a violation / bent constraint */
  flagged: Set<string>;
  focusTeam: string | null;
  setFocusTeam: (t: string | null) => void;
}

const PX_PER_MIN = 1.6;

export function FieldGrid({ season, slots, games, colors, flagged, focusTeam, setFocusTeam }: Props) {
  const dates = useMemo(() => [...new Set(slots.map((s) => s.date))].sort(), [slots]);
  const [picked, setDate] = useState("");
  // a new season (or one still loading) may not have the picked date
  const date = dates.includes(picked) ? picked : (dates[0] ?? "");
  const weekStart = season.weekStart ?? dates[0] ?? "";
  const weeks = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const d of dates) {
      const w = weekIndex(d, weekStart);
      m.set(w, [...(m.get(w) ?? []), d]);
    }
    return [...m];
  }, [dates, weekStart]);
  const divMin = new Map(season.divisions.map((d) => [d.id, d.gameMinutes]));
  const gameBySlot = new Map(games.map((g) => [g.slotId, g]));
  const { shown } = useDivs();
  const visible = (s: Slot) => {
    const g = gameBySlot.get(s.id);
    return g ? shown.has(g.divisionId) : !s.divisions || s.divisions.some((d) => shown.has(d));
  };
  const daySlots = slots.filter((s) => s.date === date && visible(s));
  const fields = season.fields.filter((f) => daySlots.some((s) => s.fieldId === f.id));
  const t0 = Math.min(...daySlots.map((s) => toMinutes(s.start)), 8 * 60);
  const t1 = Math.max(...daySlots.map((s) => toMinutes(s.start) + Math.max(...(s.divisions ?? ["x"]).map((d) => divMin.get(d) ?? 180))), 18 * 60);
  const hours: number[] = [];
  for (let h = Math.ceil(t0 / 60); h * 60 <= t1; h++) hours.push(h);
  const teamGames = (team: string) => games.filter((g) => g.home === team || g.away === team).map((g) => g.slotId);
  const focusSlots = new Set(focusTeam ? teamGames(focusTeam) : []);

  return (
    <div>
      <div className="dates">
        {weeks.map(([w, ds]) => (
          <span key={w} className="wk">
            <b>Wk {w + 1}</b>
            {ds.map((d) => (
              <button key={d} className={d === date ? "on" : ""} onClick={() => setDate(d)} title={d}>
                {new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}
                <small>{new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "numeric", day: "numeric", timeZone: "UTC" })}</small>
              </button>
            ))}
          </span>
        ))}
        {focusTeam && (
          <button className="focus" onClick={() => setFocusTeam(null)} title="Clear team focus">
            ✕ {focusTeam}
          </button>
        )}
      </div>
      <div className="grid" style={{ ["--w" as string]: `${(t1 - t0) * PX_PER_MIN}px` }}>
        <div className="ghead">
          <div className="fname" />
          <div className="track">
            {hours.map((h) => (
              <span key={h} className="hour" style={{ left: (h * 60 - t0) * PX_PER_MIN }}>
                {h > 12 ? h - 12 : h}
                {h >= 12 ? "p" : "a"}
              </span>
            ))}
          </div>
        </div>
        {fields.map((f) => (
          <div key={f.id} className="grow">
            <div className="fname" title={`${f.location} ${f.name} · ${f.size ?? "?"} · ${f.infield ?? "?"} infield · ${f.quality}`}>
              <b>{f.location}</b> {f.name}
              <span className={`q ${f.quality}`} />
            </div>
            <div className="track">
              {hours.map((h) => (
                <span key={h} className="tick" style={{ left: (h * 60 - t0) * PX_PER_MIN }} />
              ))}
              {daySlots
                .filter((s) => s.fieldId === f.id)
                .map((s) => {
                  const g = gameBySlot.get(s.id);
                  const div = g?.divisionId ?? s.divisions?.[0] ?? "";
                  const c = colors[div];
                  const mins = divMin.get(div) ?? 180;
                  const dim = focusTeam && !focusSlots.has(s.id);
                  return (
                    <div
                      key={s.id}
                      className={`blk ${g ? "game" : "open"} ${flagged.has(s.id) ? "flag" : ""} ${dim ? "dim" : ""}`}
                      style={{
                        left: (toMinutes(s.start) - t0) * PX_PER_MIN,
                        width: mins * PX_PER_MIN - 3,
                        background: g ? c?.solid : c?.soft,
                        borderColor: c?.solid,
                      }}
                      title={`${s.start} ${f.location} ${f.name}\n${(s.divisions ?? ["any"]).join("/")}${g ? `\n${g.home} (home) vs ${g.away}` : "\nopen slot"}`}
                    >
                      <span className="t">{s.start}</span>
                      {g ? (
                        <span className="teams">
                          <a onClick={() => setFocusTeam(g.home)}>{g.home}</a>
                          <a onClick={() => setFocusTeam(g.away)}>{g.away}</a>
                        </span>
                      ) : (
                        <span className="teams">{(s.divisions ?? []).join("/")}</span>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

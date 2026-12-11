import { createContext, useContext, type ReactNode } from "react";
import type { DivColors } from "./colors.ts";

/** Everything a division chip needs, provided once by App. */
export interface DivInfo {
  colors: DivColors;
  /** division id → full name */
  names: Record<string, string>;
  /** team code → division id */
  teamDiv: Map<string, string>;
  /** divisions currently shown (the toggle bar), in season order */
  shown: Set<string>;
}

export const DivContext = createContext<DivInfo>({ colors: {}, names: {}, teamDiv: new Map(), shown: new Set() });
export const useDivs = () => useContext(DivContext);

/** The one way a division is drawn: its colour, its short code, full name on hover. */
export function DivChip({ id, children, off, onClick, title }: { id: string; children?: ReactNode; off?: boolean; onClick?: (e: React.MouseEvent) => void; title?: string }) {
  const { colors, names } = useDivs();
  const c = colors[id];
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      className={`chip div ${off ? "off" : ""} ${onClick ? "btn" : ""}`}
      style={off ? { color: c?.solid, borderColor: c?.solid } : { background: c?.solid, borderColor: c?.solid, color: "#fff" }}
      title={title ?? names[id] ?? id}
      onClick={onClick}
    >
      {id}
      {children}
    </Tag>
  );
}

/** A team, tinted with its division's colour; hover shows the division's full name. */
export function TeamChip({ team }: { team: string }) {
  const { colors, names, teamDiv } = useDivs();
  const d = teamDiv.get(team) ?? "";
  return (
    <span className="chip" style={{ background: colors[d]?.soft, color: colors[d]?.solid }} title={`${team} · ${names[d] ?? d}`}>
      {team}
    </span>
  );
}

/** Show/hide divisions across every view. Click toggles; ⌥/⇧-click or double-click shows only that one. */
export function DivToggles({ ids, setShown }: { ids: string[]; setShown: (s: Set<string>) => void }) {
  const { shown, names } = useDivs();
  const all = shown.size === ids.length;
  return (
    <span className="divtoggles">
      {ids.map((id) => (
        <DivChip
          key={id}
          id={id}
          off={!shown.has(id)}
          title={`${names[id] ?? id}: click to ${shown.has(id) ? "hide" : "show"}, ⌥-click or double-click to show only this`}
          onClick={(e) => {
            if (e.altKey || e.shiftKey || e.detail === 2) return setShown(new Set([id]));
            const next = new Set(shown);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            setShown(next.size ? next : new Set(ids));
          }}
        />
      ))}
      {!all && (
        <button className="mini" onClick={() => setShown(new Set(ids))} title="Show every division">
          all
        </button>
      )}
    </span>
  );
}

import { parseSeason, type Game, type Season } from "@fieldpick/core";
import { listSeasons, loadSeason } from "./api.ts";

export interface SeasonEntry {
  id: string;
  label: string;
  load: () => Promise<Season>;
  /** The schedule the league actually used, shown as a run to compare against. */
  published?: () => Promise<Game[]>;
  /** Built in the app and stored on the server (vs a fixture in the repo). */
  saved?: boolean;
}

/** Seasons that ship with the app. Fixtures load lazily so only the picked one is downloaded. */
export const BUILTIN: SeasonEntry[] = [
  { id: "spring-2026", label: "Spring 2026", load: async () => parseSeason((await import("../../../fixtures/spring-2026.json")).default) },
  { id: "fall-2026", label: "Fall 2026", load: async () => parseSeason((await import("../../../fixtures/fall-2026.json")).default) },
  {
    id: "spring-2025",
    label: "Spring 2025",
    load: async () => parseSeason((await import("../../../fixtures/spring-2025.json")).default),
    published: async () => (await import("../../../fixtures/spring-2025.published.json")).default as Game[],
  },
];

/** Built-in seasons plus the ones saved on the server ("New season"). */
export async function allSeasons(): Promise<SeasonEntry[]> {
  const saved = await listSeasons();
  const builtinIds = new Set(BUILTIN.map((b) => b.id));
  return [
    ...saved
      .filter((s) => !builtinIds.has(s.id))
      .map((s) => ({
        id: s.id,
        label: s.name,
        saved: true,
        load: async () => {
          const raw = await loadSeason(s.id);
          if (!raw) throw new Error(`season ${s.id} not found`);
          return parseSeason(raw);
        },
      })),
    ...BUILTIN,
  ];
}

const KEY = "fp_season";
export const DEFAULT_SEASON = "fall-2026";

/** ?season= in the URL wins, then the last one picked, then the default. Checked against the list once it loads. */
export function initialSeasonId(): string {
  return new URLSearchParams(location.search).get("season") || localStorage.getItem(KEY) || DEFAULT_SEASON;
}

export function rememberSeason(id: string) {
  localStorage.setItem(KEY, id);
  const u = new URL(location.href);
  u.searchParams.set("season", id);
  history.replaceState(null, "", u);
}

import { parseSeason, type Game, type Season } from "@fieldpick/core";

/**
 * Seasons the app can open. Fixtures load lazily so only the picked one is downloaded.
 * `published` = the schedule the league actually used, shown as a run to compare against.
 */
export const SEASONS: { id: string; label: string; load: () => Promise<Season>; published?: () => Promise<Game[]> }[] = [
  { id: "spring-2026", label: "Spring 2026", load: async () => parseSeason((await import("../../../fixtures/spring-2026.json")).default) },
  { id: "fall-2026", label: "Fall 2026", load: async () => parseSeason((await import("../../../fixtures/fall-2026.json")).default) },
  {
    id: "spring-2025",
    label: "Spring 2025",
    load: async () => parseSeason((await import("../../../fixtures/spring-2025.json")).default),
    published: async () => (await import("../../../fixtures/spring-2025.published.json")).default as Game[],
  },
];

const KEY = "fp_season";
export const DEFAULT_SEASON = "fall-2026";

/** ?season= in the URL wins, then the last one picked, then the default. */
export function initialSeasonId(): string {
  const q = new URLSearchParams(location.search).get("season");
  const ids = SEASONS.map((s) => s.id);
  for (const c of [q, localStorage.getItem(KEY)]) if (c && ids.includes(c)) return c;
  return DEFAULT_SEASON;
}

export function rememberSeason(id: string) {
  localStorage.setItem(KEY, id);
  const u = new URL(location.href);
  u.searchParams.set("season", id);
  history.replaceState(null, "", u);
}

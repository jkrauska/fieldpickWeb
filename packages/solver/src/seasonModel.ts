import {
  countRules,
  divisionBounds,
  fairShare,
  overlaps,
  pinMatches,
  toMinutes,
  type Game,
  type Season,
  type Slot,
} from "@fieldpick/core";
import { LpModel, type Term } from "./lp.ts";

export interface ModelOptions {
  homeAwayBalance: boolean;
  opponentBalance: boolean;
  teamLinks: boolean;
  pins: boolean;
  /** Penalty per game a team is outside its fair share at a field (0 = off). */
  fieldBalanceWeight: number;
  /** Penalty per early game a team is outside its fair share of early starts (0 = off). */
  earlyStartWeight: number;
  earlyBefore: string;
  /** Reward for good fields / penalty for bad ones, per game (0 = off). */
  fieldQualityWeight: number;
  /**
   * Elastic mode: team links and pins may bend at `elasticPenalty` per unit instead of
   * making the model infeasible. The result then lists exactly which ones bent.
   */
  elastic: boolean;
  elasticPenalty: number;
}

/** A soft-able constraint that had to bend in the solution. */
export interface Bent {
  kind: "link" | "pin";
  index: number; // into season.links / season.pins
  label: string;
  amount: number;
}

/** Objective reward per extra game when a division has a game range (games are worth more than balance). */
const GAME_REWARD = 100;

export const DEFAULT_OPTIONS: ModelOptions = {
  homeAwayBalance: true,
  opponentBalance: true,
  teamLinks: true,
  pins: true,
  fieldBalanceWeight: 10,
  earlyStartWeight: 2,
  earlyBefore: "10:00",
  fieldQualityWeight: 0,
  elastic: true, // "auto" in solveGroup: hard first, elastic only to diagnose a failure
  elasticPenalty: 100,
};

export interface GroupModel {
  model: LpModel;
  decode: (values: Record<string, number>) => Game[];
  bent: (values: Record<string, number>) => Bent[];
  stats: { divisions: string[]; teams: number; slots: number; binaries: number; rows: number };
}

interface Var {
  name: string;
  div: string;
  slot: Slot;
  /** Unordered pair; home/away is decided by the per-pair home counts k[p]. */
  a: string;
  b: string;
  pairKey: string;
}

interface PairInfo {
  div: string;
  a: string;
  b: string;
  vars: string[];
  /** Integer var: games in which `a` is home. */
  homeVar: string;
}

/**
 * Build one solve group: several divisions solved jointly, with games already fixed by
 * earlier groups as context (their slots are taken; linked teams must avoid their times).
 * Variables are y[slot, pair] for unordered pairs within a division, only on slots that
 * division may use, plus an integer k[pair] = games in which the pair's first team is home.
 * That halves the binaries of the x[slot, home, away] model and removes its home/away symmetry.
 */
export function buildGroupModel(
  season: Season,
  allSlots: Slot[],
  divisionIds: string[],
  fixed: Game[],
  opts: ModelOptions = DEFAULT_OPTIONS,
): GroupModel {
  const m = new LpModel();
  m.sense = "Minimize";
  const inGroup = new Set(divisionIds);
  const divById = new Map(season.divisions.map((d) => [d.id, d]));
  const teamDiv = new Map(season.teams.map((t) => [t.code, t.divisionId]));
  const fieldById = new Map(season.fields.map((f) => [f.id, f]));
  const slotById = new Map(allSlots.map((s) => [s.id, s]));
  const taken = new Set(fixed.map((g) => g.slotId));
  const minutes = (team: string) => divById.get(teamDiv.get(team)!)!.gameMinutes;

  const vars: Var[] = [];
  const pairs = new Map<string, PairInfo>();
  const plays = new Map<string, Map<string, string[]>>(); // team -> slotId -> var names
  const bySlot = new Map<string, string[]>();
  const slotsOf = new Map<string, Slot[]>(); // division -> eligible slots
  const teamsOf = new Map<string, string[]>();
  const addPlay = (team: string, slotId: string, v: string) => {
    const t = plays.get(team) ?? plays.set(team, new Map()).get(team)!;
    t.set(slotId, [...(t.get(slotId) ?? []), v]);
  };

  divisionIds.forEach((divId, di) => {
    const teams = season.teams.filter((t) => t.divisionId === divId).map((t) => t.code);
    const slots = allSlots.filter((s) => (!s.divisions || s.divisions.includes(divId)) && !taken.has(s.id));
    teamsOf.set(divId, teams);
    slotsOf.set(divId, slots);
    slots.forEach((slot) => {
      const si = allSlots.indexOf(slot);
      teams.forEach((a, ai) =>
        teams.forEach((b, bi) => {
          if (bi <= ai) return;
          const name = m.binary(`y_${di}_${si}_${ai}_${bi}`);
          const pairKey = `${a}|${b}`;
          const pair = pairs.get(pairKey) ?? pairs.set(pairKey, { div: divId, a, b, vars: [], homeVar: m.integer(`k_${di}_${ai}_${bi}`) }).get(pairKey)!;
          pair.vars.push(name);
          vars.push({ name, div: divId, slot, a, b, pairKey });
          addPlay(a, slot.id, name);
          addPlay(b, slot.id, name);
          bySlot.set(slot.id, [...(bySlot.get(slot.id) ?? []), name]);
        }),
      );
    });
  });

  const one = (names: string[]): Term[] => names.map((n) => [1, n]);
  const slacks: { name: string; kind: Bent["kind"]; index: number; label: string }[] = [];
  /** Add a row that becomes elastic in elastic mode: slack vars absorb violations at a penalty. */
  const soft = (name: string, terms: Term[], op: "<=" | ">=" | "=", rhs: number, kind: Bent["kind"], index: number, label: string) => {
    if (!opts.elastic) return m.add(name, terms, op, rhs);
    const extra: Term[] = [];
    for (const dir of op === "=" ? ["p", "n"] : [op === "<=" ? "p" : "n"]) {
      // A violation can't exceed the row's own size, so bound the slack: keeps the LP tight.
      const sv = m.continuous(`s${dir}_${name}`, Math.max(1, dir === "p" ? terms.length - rhs : rhs));
      extra.push([dir === "p" ? -1 : 1, sv]);
      m.objective.push([opts.elasticPenalty, sv]);
      slacks.push({ name: sv, kind, index, label });
    }
    m.add(name, [...terms, ...extra], op, rhs);
  };
  const playsIn = (team: string, pred: (s: Slot) => boolean): string[] =>
    [...(plays.get(team) ?? [])].flatMap(([sid, names]) => (pred(slotById.get(sid)!) ? names : []));

  // a pair's home count is at most its meetings
  for (const p of pairs.values()) m.add(`kle_${p.homeVar}`, [[1, p.homeVar], ...p.vars.map((v): Term => [-1, v])], "<=", 0);

  // one game per slot
  for (const [sid, names] of bySlot) m.add(`cap_${allSlots.findIndex((s) => s.id === sid)}`, one(names), "<=", 1);

  let teamIx = 0;
  for (const divId of divisionIds) {
    const div = divById.get(divId)!;
    const teams = teamsOf.get(divId)!;
    const slots = slotsOf.get(divId)!;
    const bounds = divisionBounds(div, teams.length, opts.opponentBalance);
    const rules = countRules(season, divId, allSlots).map((r) => ({ ...r, set: new Set(r.slotIds) }));
    const fieldCounts = new Map<string, number>();
    for (const s of slots) fieldCounts.set(s.fieldId, (fieldCounts.get(s.fieldId) ?? 0) + 1);
    const earlyCount = slots.filter((s) => toMinutes(s.start) < toMinutes(opts.earlyBefore)).length;

    for (const t of teams) {
      const ti = teamIx++;
      const all = one(playsIn(t, () => true));
      if (bounds.gamesLo === bounds.gamesHi) m.add(`games_${ti}`, all, "=", bounds.gamesLo);
      else {
        m.add(`gamesl_${ti}`, all, ">=", bounds.gamesLo);
        m.add(`gamesh_${ti}`, all, "<=", bounds.gamesHi);
        // a game range prefers more games (upstream maximises games played)
        for (const [, v] of all) m.objective.push([-GAME_REWARD / 2, v]);
      }
      rules.forEach((r, k) => {
        const names = playsIn(t, (s) => r.set.has(s.id));
        if (r.max !== undefined && names.length > r.max) m.add(`cr_${ti}_${k}`, one(names), "<=", r.max);
        if (r.min !== undefined && r.min > 0) m.add(`crl_${ti}_${k}`, one(names), ">=", r.min);
      });

      if (opts.homeAwayBalance) {
        // home - away = Σ_p (2·home_t(p) − meetings(p)), home_t(p) = k[p] if t is first else meetings − k[p]
        const homeAway: Term[] = [];
        for (const p of pairs.values()) {
          if (p.a === t) {
            homeAway.push([2, p.homeVar], ...p.vars.map((v): Term => [-1, v]));
          } else if (p.b === t) {
            homeAway.push([-2, p.homeVar], ...p.vars.map((v): Term => [1, v]));
          }
        }
        m.add(`ha_hi_${ti}`, homeAway, "<=", bounds.homeAwayMaxDiff);
        m.add(`ha_lo_${ti}`, homeAway, ">=", -bounds.homeAwayMaxDiff);
      }

      if (opts.fieldBalanceWeight > 0) {
        for (const [fieldId, count] of fieldCounts) {
          const [lo, hi] = fairShare(div.gamesPerTeam, count, slots.length);
          const fi = season.fields.findIndex((f) => f.id === fieldId);
          const over = m.continuous(`fo_${ti}_${fi}`);
          const under = m.continuous(`fu_${ti}_${fi}`);
          const at = one(playsIn(t, (s) => s.fieldId === fieldId));
          m.add(`fbh_${ti}_${fi}`, [...at, [-1, over]], "<=", hi);
          m.add(`fbl_${ti}_${fi}`, [...at, [1, under]], ">=", lo);
          m.objective.push([opts.fieldBalanceWeight, over], [opts.fieldBalanceWeight, under]);
        }
      }

      if (opts.earlyStartWeight > 0 && earlyCount > 0 && earlyCount < slots.length) {
        const [lo, hi] = fairShare(div.gamesPerTeam, earlyCount, slots.length);
        const over = m.continuous(`eo_${ti}`);
        const under = m.continuous(`eu_${ti}`);
        const early = one(playsIn(t, (s) => toMinutes(s.start) < toMinutes(opts.earlyBefore)));
        m.add(`esh_${ti}`, [...early, [-1, over]], "<=", hi);
        m.add(`esl_${ti}`, [...early, [1, under]], ">=", lo);
        m.objective.push([opts.earlyStartWeight, over], [opts.earlyStartWeight, under]);
      }
    }

    {
      const [lo, hi] = [bounds.oppLo, bounds.oppHi];
      teams.forEach((a, i) =>
        teams.forEach((b, j) => {
          if (j <= i) return;
          const terms = one(pairs.get(`${a}|${b}`)?.vars ?? []);
          const tag = `${divisionIds.indexOf(divId)}_${i}_${j}`;
          if (lo === hi) m.add(`opp_${tag}`, terms, "=", lo);
          else {
            if (hi < terms.length) m.add(`opph_${tag}`, terms, "<=", hi);
            if (lo > 0) m.add(`oppl_${tag}`, terms, ">=", lo);
          }
        }),
      );
    }
  }

  if (opts.fieldQualityWeight > 0)
    for (const v of vars) {
      const q = fieldById.get(v.slot.fieldId)?.quality;
      if (q === "good") m.objective.push([-opts.fieldQualityWeight, v.name]);
      if (q === "bad") m.objective.push([opts.fieldQualityWeight, v.name]);
    }

  const linkLabel = (li: number) => {
    const l = season.links[li]!;
    return `${l.label ?? l.kind}: ${l.a} / ${l.b}`;
  };

  if (opts.teamLinks) {
    const fixedByTeam = new Map<string, Slot[]>();
    for (const g of fixed)
      for (const t of [g.home, g.away]) fixedByTeam.set(t, [...(fixedByTeam.get(t) ?? []), slotById.get(g.slotId)!]);

    season.links.forEach((link, li) => {
      if (link.relaxed) return;
      const buf = link.bufferMinutes ?? 0;
      const aIn = inGroup.has(teamDiv.get(link.a) ?? "");
      const bIn = inGroup.has(teamDiv.get(link.b) ?? "");
      if (aIn && bIn) {
        // mutual: for each A slot, A there + B in any overlapping slot ≤ 1
        for (const [sid, aNames] of plays.get(link.a) ?? []) {
          const sa = slotById.get(sid)!;
          const bNames = playsIn(link.b, (sb) => sb.date === sa.date && overlaps(sa.start, minutes(link.a), sb.start, minutes(link.b), buf));
          if (bNames.length) soft(`link_${li}_${allSlots.indexOf(sa)}`, one([...aNames, ...bNames]), "<=", 1, "link", li, linkLabel(li));
        }
        return;
      }
      for (const [mine, other] of [[link.a, link.b], [link.b, link.a]] as const) {
        if (!inGroup.has(teamDiv.get(mine) ?? "")) continue;
        const otherGames = fixedByTeam.get(other) ?? [];
        if (!otherGames.length) continue;
        const blocked = playsIn(mine, (s) =>
          otherGames.some((o) => o.date === s.date && overlaps(s.start, minutes(mine), o.start, minutes(other), buf)),
        );
        if (blocked.length) soft(`linkfix_${li}`, one(blocked), "<=", 0, "link", li, linkLabel(li));
      }
    });
  }

  if (opts.pins) {
    season.pins.forEach((pin, pi) => {
      if (!pin.enabled || !inGroup.has(teamDiv.get(pin.team) ?? "")) return;
      const names = playsIn(pin.team, (s) => pinMatches(pin, s, (f) => fieldById.get(f)?.location ?? ""));
      const op = pin.op === "==" ? "=" : pin.op;
      soft(`pin_${pi}`, one(names), op, pin.n, "pin", pi, `${pin.team}: ${pin.why}`);
    });
  }

  const decode = (values: Record<string, number>): Game[] => {
    const chosen = vars.filter((v) => (values[v.name] ?? 0) > 0.5).sort((x, y) => x.slot.id.localeCompare(y.slot.id));
    const homesLeft = new Map<string, number>();
    for (const [key, p] of pairs) homesLeft.set(key, Math.round(values[p.homeVar] ?? 0));
    // Alternate within a pair: give `a` its k home games first-come, the rest to `b`.
    return chosen.map((v) => {
      const left = homesLeft.get(v.pairKey)!;
      homesLeft.set(v.pairKey, left - 1);
      const aHome = left > 0;
      return { slotId: v.slot.id, divisionId: v.div, home: aHome ? v.a : v.b, away: aHome ? v.b : v.a };
    });
  };

  const bent = (values: Record<string, number>): Bent[] => {
    const out = new Map<string, Bent>();
    for (const sl of slacks) {
      const v = values[sl.name] ?? 0;
      if (v < 0.5) continue;
      const key = `${sl.kind}:${sl.index}`;
      const b = out.get(key) ?? out.set(key, { kind: sl.kind, index: sl.index, label: sl.label, amount: 0 }).get(key)!;
      b.amount += Math.round(v);
    }
    return [...out.values()];
  };

  return {
    model: m,
    decode,
    bent,
    stats: {
      divisions: divisionIds,
      teams: [...teamsOf.values()].reduce((n, t) => n + t.length, 0),
      slots: new Set(vars.map((v) => v.slot.id)).size,
      ...m.size,
    },
  };
}

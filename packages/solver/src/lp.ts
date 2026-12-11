/** Minimal CPLEX-LP text writer: just enough for binary scheduling models. */
export type Term = [coef: number, varName: string];

export interface Row {
  name: string;
  terms: Term[];
  op: "<=" | ">=" | "=";
  rhs: number;
}

export class LpModel {
  readonly binaries = new Set<string>();
  readonly integers = new Set<string>();
  readonly upper = new Map<string, number>();
  readonly rows: Row[] = [];
  objective: Term[] = [];
  sense: "Maximize" | "Minimize" = "Maximize";

  binary(name: string): string {
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) throw new Error(`bad LP name: ${name}`);
    this.binaries.add(name);
    return name;
  }

  /** Non-negative integer variable. */
  integer(name: string): string {
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) throw new Error(`bad LP name: ${name}`);
    this.integers.add(name);
    return name;
  }

  /** Continuous variable in [0, ub] (ub defaults to +∞, the LP-format default). */
  continuous(name: string, ub?: number): string {
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) throw new Error(`bad LP name: ${name}`);
    if (ub !== undefined) this.upper.set(name, ub);
    return name;
  }

  get size() {
    return { binaries: this.binaries.size, rows: this.rows.length };
  }

  add(name: string, terms: Term[], op: Row["op"], rhs: number): void {
    if (terms.length === 0) {
      const ok = op === "<=" ? 0 <= rhs : op === ">=" ? 0 >= rhs : rhs === 0;
      if (!ok) throw new Error(`row ${name} is empty but unsatisfiable`);
      return;
    }
    this.rows.push({ name, terms, op, rhs });
  }

  /**
   * LP text. With `fix`, every binary/integer var is fixed to its (rounded) value and the
   * integrality sections are dropped: the "polish" LP that re-optimizes only the
   * continuous penalty/slack variables around an incumbent.
   */
  toLp(fix?: Record<string, number>): string {
    const expr = (ts: Term[]) =>
      ts.map(([c, v], i) => `${c < 0 ? "-" : i ? "+" : ""} ${Math.abs(c)} ${v}`).join(" ") || "0";
    const lines = [this.sense, ` obj: ${expr(this.objective)}`, "Subject To"];
    for (const r of this.rows) lines.push(` ${r.name}: ${expr(r.terms)} ${r.op} ${r.rhs}`);
    const bounds = [...this.upper].map(([v, ub]) => ` 0 <= ${v} <= ${ub}`);
    if (fix) {
      for (const v of [...this.binaries, ...this.integers]) bounds.push(` ${v} = ${Math.round(fix[v] ?? 0)}`);
      if (bounds.length) lines.push("Bounds", ...bounds);
      lines.push("End");
      return lines.join("\n");
    }
    if (bounds.length) lines.push("Bounds", ...bounds);
    if (this.integers.size) lines.push("General", ...[...this.integers].map((v) => ` ${v}`));
    lines.push("Binary", ...[...this.binaries].map((b) => ` ${b}`), "End");
    return lines.join("\n");
  }
}

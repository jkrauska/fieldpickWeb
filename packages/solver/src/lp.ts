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
  readonly rows: Row[] = [];
  objective: Term[] = [];
  sense: "Maximize" | "Minimize" = "Maximize";

  binary(name: string): string {
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) throw new Error(`bad LP name: ${name}`);
    this.binaries.add(name);
    return name;
  }

  add(name: string, terms: Term[], op: Row["op"], rhs: number): void {
    if (terms.length === 0) {
      const ok = op === "<=" ? 0 <= rhs : op === ">=" ? 0 >= rhs : rhs === 0;
      if (!ok) throw new Error(`row ${name} is empty but unsatisfiable`);
      return;
    }
    this.rows.push({ name, terms, op, rhs });
  }

  toLp(): string {
    const expr = (ts: Term[]) =>
      ts.map(([c, v], i) => `${c < 0 ? "-" : i ? "+" : ""} ${Math.abs(c)} ${v}`).join(" ") || "0";
    const lines = [this.sense, ` obj: ${expr(this.objective)}`, "Subject To"];
    for (const r of this.rows) lines.push(` ${r.name}: ${expr(r.terms)} ${r.op} ${r.rhs}`);
    lines.push("Binary", ...[...this.binaries].map((b) => ` ${b}`), "End");
    return lines.join("\n");
  }
}

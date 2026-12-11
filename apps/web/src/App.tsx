import { useState } from "react";
import type { DemoResponse } from "./solver.worker.ts";

export function App() {
  const [teams, setTeams] = useState(6);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DemoResponse | null>(null);

  const run = () => {
    setBusy(true);
    setResult(null);
    const w = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<DemoResponse>) => {
      setResult(e.data);
      setBusy(false);
      w.terminate();
    };
    w.postMessage({ teams });
  };

  return (
    <main>
      <header>
        <h1>fieldpick</h1>
        <p className="tag">Field and game scheduling for youth baseball leagues. Coming spring 2027.</p>
      </header>

      <section className="card">
        <h2>In-browser solver demo</h2>
        <p>
          Builds a round-robin model and solves it with <a href="https://highs.dev">HiGHS</a> compiled to
          WebAssembly, right here in your browser. Nothing is sent to a server.
        </p>
        <label>
          Teams{" "}
          <input type="number" min={4} max={12} value={teams} onChange={(e) => setTeams(Number(e.target.value))} />
        </label>{" "}
        <button onClick={run} disabled={busy}>
          {busy ? "Solving…" : "Solve"}
        </button>
        {result && !result.ok && <p className="err">{result.error}</p>}
        {result?.ok && (
          <>
            <p>
              <strong>{result.status}</strong> in {result.ms} ms · {result.games.length} games ·{" "}
              {result.violations === 0 ? "all checks pass" : `${result.violations} violations`}
            </p>
            <table>
              <thead>
                <tr><th>Date</th><th>Field</th><th>Start</th><th>Home</th><th>Away</th></tr>
              </thead>
              <tbody>
                {result.games.map((g) => {
                  const [date, field, start] = g.slotId.split("|");
                  return (
                    <tr key={g.slotId}>
                      <td>{date}</td><td>{field}</td><td>{start}</td><td>{g.home}</td><td>{g.away}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>

      <footer>
        <a href="https://github.com/jkrauska/fieldpickWeb">Source on GitHub</a> · Apache-2.0
      </footer>
    </main>
  );
}

import { Season } from "@fieldpick/core";
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  /**
   * Shared site password(s), comma-separated (e.g. "SFLL,sfll"); interim gate until per-user
   * sign-in. Set with `wrangler secret put SITE_PASSWORD`.
   */
  SITE_PASSWORD?: string;
  /** Read-only password(s), comma-separated. Viewers can look at saved runs but not solve or save. */
  VIEWER_PASSWORD?: string;
}

/** Interim site roles from the shared passwords (per-user league roles come later). */
export type GateRole = "editor" | "viewer";

const GATE_COOKIE = "fp_gate";
const PUBLIC_PATHS = new Set([
  "/api/health", "/logo.png", "/logo-128.png", "/favicon.ico", "/favicon-32.png",
  "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png", "/site.webmanifest",
]);

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The cookie holds a hash of role + that role's whole secret, so changing a secret logs that role out. */
const gateToken = (role: GateRole, secret: string) => sha256(`fieldpick-gate:${role}:${secret}`);
const passwords = (secret = "") => secret.split(",").map((p) => p.trim()).filter(Boolean);
const secretFor = (env: Env, role: GateRole) => (role === "editor" ? env.SITE_PASSWORD : env.VIEWER_PASSWORD);

async function roleFromCookie(env: Env, cookie: string | undefined): Promise<GateRole | null> {
  if (!cookie) return null;
  for (const role of ["editor", "viewer"] as const) {
    const secret = secretFor(env, role);
    if (secret && cookie === (await gateToken(role, secret))) return role;
  }
  return null;
}

const LOGIN_PAGE = (error = "", loggedOut = false) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>fieldpick</title>
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>body{font-family:system-ui,sans-serif;background:#f6f7f4;display:grid;place-items:center;min-height:100vh;margin:0;color:#1c2430}
form{background:#fff;border:1px solid #dde2da;border-radius:12px;padding:2rem;display:grid;gap:.75rem;min-width:280px;text-align:center}
h1{margin:0;color:#1f5f3a}input{padding:.6rem;border:1px solid #ccd;border-radius:6px;font-size:1rem}
button{padding:.6rem;border:0;border-radius:6px;background:#1f5f3a;color:#fff;font-size:1rem;cursor:pointer}.err{color:#a12;margin:0}.ok{color:#1f5f3a;margin:0}</style></head>
<body><form method="post" action="/login"><img src="/logo-128.png" alt="fieldpick" width="56" height="102" style="margin:auto">
<h1>fieldpick</h1>${loggedOut ? `<p class="ok">You're logged out.</p>` : ""}${error ? `<p class="err">${error}</p>` : ""}
<input type="password" name="password" placeholder="Password" autofocus required>
<button type="submit">Enter</button></form></body></html>`;

type Role = "owner" | "scheduler" | "viewer";
const RANK: Record<Role, number> = { viewer: 0, scheduler: 1, owner: 2 };

interface User {
  id: string;
  email: string;
}

type Vars = { user: User | null; role: GateRole };
const site = new Hono<{ Bindings: Env; Variables: { role: GateRole } }>();
const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// Password gate in front of everything (assets included) except the login form and logo.
site.post("/login", async (c) => {
  const form = await c.req.parseBody();
  const given = typeof form.password === "string" ? form.password : "";
  // editor wins if a password is listed for both roles
  const role = (["editor", "viewer"] as const).find((r) => passwords(secretFor(c.env, r)).includes(given));
  if (!role) return c.html(LOGIN_PAGE("Wrong password"), 401);
  setCookie(c, GATE_COOKIE, await gateToken(role, secretFor(c.env, role)!), { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return c.redirect("/");
});

site.get("/logout", (c) => {
  setCookie(c, GATE_COOKIE, "", { path: "/", maxAge: 0 });
  return c.html(LOGIN_PAGE("", true), 401);
});

site.use("*", async (c, next) => {
  if (PUBLIC_PATHS.has(c.req.path)) return next();
  if (!c.env.SITE_PASSWORD) return c.text("SITE_PASSWORD is not configured", 503);
  const role = await roleFromCookie(c.env, getCookie(c, GATE_COOKIE));
  if (!role) return c.req.path.startsWith("/api/") ? c.json({ error: "locked" }, 401) : c.html(LOGIN_PAGE(), 401);
  c.set("role", role);
  return next();
});

// Resolve the session cookie to a user. Sign-in (Google OAuth + magic link) is phase 0b;
// until it exists nobody has a session, so every league-scoped route answers 401.
app.use("*", async (c, next) => {
  const sid = getCookie(c, "fp_session");
  let user: User | null = null;
  if (sid) {
    user = await c.env.DB.prepare(
      "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > datetime('now')",
    )
      .bind(sid)
      .first<User>();
  }
  c.set("user", user);
  await next();
});

/** Tenant guard: the caller must hold at least `min` role in :league. */
async function requireRole(c: { env: Env; get: (k: "user") => User | null }, leagueId: string, min: Role) {
  const user = c.get("user");
  if (!user) return { error: 401 as const };
  const row = await c.env.DB.prepare("SELECT role FROM memberships WHERE league_id = ? AND user_id = ?")
    .bind(leagueId, user.id)
    .first<{ role: Role }>();
  if (!row || RANK[row.role] < RANK[min]) return { error: 403 as const };
  return { user, role: row.role };
}

app.get("/health", (c) => c.json({ ok: true, service: "fieldpick" }));

app.get("/me", (c) => {
  const user = c.get("user");
  return user ? c.json(user) : c.json({ error: "not signed in" }, 401);
});

app.get("/leagues/:league/seasons", async (c) => {
  const league = c.req.param("league");
  const auth = await requireRole(c, league, "viewer");
  if ("error" in auth) return c.json({ error: "forbidden" }, auth.error);
  const { results } = await c.env.DB.prepare("SELECT id, name FROM seasons WHERE league_id = ? ORDER BY id")
    .bind(league)
    .all();
  return c.json(results);
});

/** Writes need the editor password; viewers get 403. */
const editorOnly = async (c: { get: (k: "role") => GateRole; json: (b: unknown, s: 403) => Response }, next: () => Promise<void>) => {
  if (c.get("role") !== "editor") return c.json({ error: "read-only (viewer)" }, 403);
  await next();
};

app.get("/session", (c) => c.json({ role: c.get("role") }));

// ---- Group cache: proven-optimal group results, keyed by a hash of everything solved ----
const KEY = /^[0-9a-f]{64}$/;
const MAX_BODY = 5 * 1024 * 1024;

app.get("/cache/:key", async (c) => {
  const key = c.req.param("key");
  if (!KEY.test(key)) return c.json({ error: "bad key" }, 400);
  const obj = await c.env.FILES.get(`cache/groups/${key}.json`);
  if (!obj) return c.json({ error: "miss" }, 404);
  return new Response(obj.body, { headers: { "content-type": "application/json" } });
});

app.put("/cache/:key", editorOnly, async (c) => {
  const key = c.req.param("key");
  if (!KEY.test(key)) return c.json({ error: "bad key" }, 400);
  const body = await c.req.text();
  if (body.length > MAX_BODY) return c.json({ error: "too large" }, 413);
  const parsed = JSON.parse(body) as { status?: string };
  if (parsed.status !== "optimal") return c.json({ error: "only proven-optimal results are cached" }, 422);
  await c.env.FILES.put(`cache/groups/${key}.json`, body, { httpMetadata: { contentType: "application/json" } });
  return c.json({ ok: true });
});

// ---- Saved runs: full schedules (R2) + a summary row (D1) ----
interface RunSummary {
  seasonId: string;
  label?: string;
  games: number;
  violations: number;
  bent: number;
  optimalGroups: number;
  totalGroups: number;
  wallMs: number;
}

app.post("/runs", editorOnly, async (c) => {
  const body = await c.req.text();
  if (body.length > MAX_BODY) return c.json({ error: "too large" }, 413);
  const run = JSON.parse(body) as { summary: RunSummary };
  const s = run.summary;
  if (!s || typeof s.seasonId !== "string" || !/^[\w-]{1,64}$/.test(s.seasonId)) return c.json({ error: "bad summary" }, 400);
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
  const r2Key = `runs/${s.seasonId}/${id}.json`;
  await c.env.FILES.put(r2Key, body, { httpMetadata: { contentType: "application/json" } });
  await c.env.DB.prepare(
    "INSERT INTO runs (id, season_id, label, games, violations, bent, optimal_groups, total_groups, wall_ms, r2_key) VALUES (?,?,?,?,?,?,?,?,?,?)",
  )
    .bind(id, s.seasonId, (s.label ?? "").slice(0, 120), s.games, s.violations, s.bent, s.optimalGroups, s.totalGroups, s.wallMs, r2Key)
    .run();
  return c.json({ id });
});

app.get("/runs", async (c) => {
  const season = c.req.query("season") ?? "";
  const { results } = await c.env.DB.prepare(
    "SELECT id, season_id AS seasonId, label, games, violations, bent, optimal_groups AS optimalGroups, total_groups AS totalGroups, wall_ms AS wallMs, created_at AS createdAt FROM runs WHERE season_id = ? ORDER BY created_at DESC, id DESC LIMIT 25",
  )
    .bind(season)
    .all();
  return c.json(results);
});

app.get("/runs/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT r2_key FROM runs WHERE id = ?").bind(c.req.param("id")).first<{ r2_key: string }>();
  if (!row) return c.json({ error: "not found" }, 404);
  const obj = await c.env.FILES.get(row.r2_key);
  if (!obj) return c.json({ error: "missing payload" }, 404);
  return new Response(obj.body, { headers: { "content-type": "application/json" } });
});

app.delete("/runs/:id", editorOnly, async (c) => {
  const row = await c.env.DB.prepare("SELECT r2_key FROM runs WHERE id = ?").bind(c.req.param("id")).first<{ r2_key: string }>();
  if (!row) return c.json({ error: "not found" }, 404);
  await c.env.FILES.delete(row.r2_key);
  await c.env.DB.prepare("DELETE FROM runs WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// ---- Saved seasons: built with "New season" or edited and saved; JSON in R2, a row in D1 ----
const SEASON_ID = /^[a-z0-9][a-z0-9-]{1,62}$/;

app.get("/seasons", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, name, template, updated_at AS updatedAt FROM saved_seasons ORDER BY updated_at DESC").all();
  return c.json(results);
});

app.get("/seasons/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT r2_key FROM saved_seasons WHERE id = ?").bind(c.req.param("id")).first<{ r2_key: string }>();
  const obj = row && (await c.env.FILES.get(row.r2_key));
  if (!obj) return c.json({ error: "not found" }, 404);
  return new Response(obj.body, { headers: { "content-type": "application/json" } });
});

app.put("/seasons/:id", editorOnly, async (c) => {
  const id = c.req.param("id");
  if (!SEASON_ID.test(id)) return c.json({ error: "season id: lowercase letters, digits and dashes" }, 400);
  const body = await c.req.text();
  if (body.length > MAX_BODY) return c.json({ error: "too large" }, 413);
  const parsed = Season.safeParse(JSON.parse(body));
  if (!parsed.success) return c.json({ error: "invalid season", issues: parsed.error.issues.slice(0, 5) }, 422);
  if (parsed.data.id !== id) return c.json({ error: "id mismatch" }, 400);
  const template = c.req.query("template") ?? null;
  const key = `seasons/${id}.json`;
  await c.env.FILES.put(key, JSON.stringify(parsed.data), { httpMetadata: { contentType: "application/json" } });
  await c.env.DB.prepare(
    "INSERT INTO saved_seasons (id, name, template, r2_key) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = datetime('now')",
  )
    .bind(id, parsed.data.name.slice(0, 120), template, key)
    .run();
  return c.json({ ok: true, id });
});

app.delete("/seasons/:id", editorOnly, async (c) => {
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT r2_key FROM saved_seasons WHERE id = ?").bind(id).first<{ r2_key: string }>();
  if (!row) return c.json({ error: "not found" }, 404);
  await c.env.FILES.delete(row.r2_key);
  await c.env.DB.prepare("DELETE FROM saved_seasons WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

app.notFound((c) => c.json({ error: "not found" }, 404));

// The API sub-app shares the request context, so it sees the gate's `role`.
site.route("/api", app);
// Everything else is the SPA, served from static assets once the gate has passed.
site.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default site;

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
}

const GATE_COOKIE = "fp_gate";
const PUBLIC_PATHS = new Set([
  "/api/health", "/foam-finger.svg", "/favicon.svg", "/favicon.ico", "/favicon-32.png",
  "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png", "/site.webmanifest",
]);

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The cookie holds a hash of the whole secret, so changing it logs everyone out. */
const gateToken = (secret: string) => sha256(`fieldpick-gate:${secret}`);
const passwords = (secret: string) => secret.split(",").map((p) => p.trim()).filter(Boolean);

const LOGIN_PAGE = (error = "", loggedOut = false) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>fieldpick</title>
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>body{font-family:system-ui,sans-serif;background:#f6f7f4;display:grid;place-items:center;min-height:100vh;margin:0;color:#1c2430}
form{background:#fff;border:1px solid #dde2da;border-radius:12px;padding:2rem;display:grid;gap:.75rem;min-width:280px;text-align:center}
h1{margin:0;color:#1f5f3a}input{padding:.6rem;border:1px solid #ccd;border-radius:6px;font-size:1rem}
button{padding:.6rem;border:0;border-radius:6px;background:#1f5f3a;color:#fff;font-size:1rem;cursor:pointer}.err{color:#a12;margin:0}.ok{color:#1f5f3a;margin:0}</style></head>
<body><form method="post" action="/login"><img src="/foam-finger.svg" alt="" width="62" height="80" style="margin:auto">
<h1>fieldpick</h1>${loggedOut ? `<p class="ok">You're logged out.</p>` : ""}${error ? `<p class="err">${error}</p>` : ""}
<input type="password" name="password" placeholder="Password" autofocus required>
<button type="submit">Enter</button></form></body></html>`;

type Role = "owner" | "scheduler" | "viewer";
const RANK: Record<Role, number> = { viewer: 0, scheduler: 1, owner: 2 };

interface User {
  id: string;
  email: string;
}

type Vars = { user: User | null };
const site = new Hono<{ Bindings: Env }>();
const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// Password gate in front of everything (assets included) except the login form and logo.
site.post("/login", async (c) => {
  const pw = c.env.SITE_PASSWORD;
  const form = await c.req.parseBody();
  if (!pw || typeof form.password !== "string" || !passwords(pw).includes(form.password)) return c.html(LOGIN_PAGE("Wrong password"), 401);
  setCookie(c, GATE_COOKIE, await gateToken(pw), { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return c.redirect("/");
});

site.get("/logout", (c) => {
  setCookie(c, GATE_COOKIE, "", { path: "/", maxAge: 0 });
  return c.html(LOGIN_PAGE("", true), 401);
});

site.use("*", async (c, next) => {
  if (PUBLIC_PATHS.has(c.req.path)) return next();
  const pw = c.env.SITE_PASSWORD;
  if (!pw) return c.text("SITE_PASSWORD is not configured", 503);
  if (getCookie(c, GATE_COOKIE) !== (await gateToken(pw))) {
    return c.req.path.startsWith("/api/") ? c.json({ error: "locked" }, 401) : c.html(LOGIN_PAGE(), 401);
  }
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

app.notFound((c) => c.json({ error: "not found" }, 404));

site.route("/api", app);
// Everything else is the SPA, served from static assets once the gate has passed.
site.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default site;

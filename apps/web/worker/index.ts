import { Hono } from "hono";
import { getCookie } from "hono/cookie";

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
}

type Role = "owner" | "scheduler" | "viewer";
const RANK: Record<Role, number> = { viewer: 0, scheduler: 1, owner: 2 };

interface User {
  id: string;
  email: string;
}

type Vars = { user: User | null };
const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath("/api");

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

export default app;

-- Seasons built in the app (New season / Save season). Payload (the Season JSON) lives in R2.
CREATE TABLE saved_seasons (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  template    TEXT,
  r2_key      TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

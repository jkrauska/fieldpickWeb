-- Multi-tenant skeleton: every league-owned row carries league_id.
CREATE TABLE leagues (
  id          TEXT PRIMARY KEY,           -- slug, e.g. "sfll"
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE users (
  id          TEXT PRIMARY KEY,           -- uuid
  email       TEXT NOT NULL UNIQUE,
  name        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE memberships (
  league_id   TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'scheduler', 'viewer')),
  PRIMARY KEY (league_id, user_id)
);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,           -- random token hash
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL
);

CREATE TABLE seasons (
  id          TEXT NOT NULL,
  league_id   TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  PRIMARY KEY (league_id, id)
);

-- Immutable season versions: the Season JSON (packages/core schema) as of a save.
CREATE TABLE season_versions (
  league_id   TEXT NOT NULL,
  season_id   TEXT NOT NULL,
  version     INTEGER NOT NULL,
  body        TEXT NOT NULL,              -- JSON
  author_id   TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (league_id, season_id, version),
  FOREIGN KEY (league_id, season_id) REFERENCES seasons(league_id, id) ON DELETE CASCADE
);

CREATE TABLE schedules (
  id             TEXT PRIMARY KEY,
  league_id      TEXT NOT NULL,
  season_id      TEXT NOT NULL,
  season_version INTEGER NOT NULL,
  body           TEXT NOT NULL,           -- JSON games + edits
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (league_id, season_id, season_version) REFERENCES season_versions(league_id, season_id, version)
);

CREATE INDEX schedules_by_season ON schedules(league_id, season_id);

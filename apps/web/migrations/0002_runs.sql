-- Saved solver runs: summary here, full payload (season, options, games, groups) in R2.
CREATE TABLE runs (
  id              TEXT PRIMARY KEY,
  season_id       TEXT NOT NULL,
  label           TEXT,
  games           INTEGER NOT NULL,
  violations      INTEGER NOT NULL,
  bent            INTEGER NOT NULL,
  optimal_groups  INTEGER NOT NULL,
  total_groups    INTEGER NOT NULL,
  wall_ms         INTEGER NOT NULL,
  r2_key          TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX runs_by_season ON runs(season_id, created_at);

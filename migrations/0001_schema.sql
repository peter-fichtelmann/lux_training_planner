CREATE TABLE exercises (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  materials     TEXT NOT NULL DEFAULT '[]',
  intensity_min INTEGER NOT NULL,
  intensity_max INTEGER NOT NULL,
  complexity    INTEGER NOT NULL,
  players_min   INTEGER NOT NULL,
  players_max   INTEGER NOT NULL,
  minutes_min   INTEGER NOT NULL,
  minutes_max   INTEGER NOT NULL,
  tags          TEXT NOT NULL DEFAULT '[]',
  needs_review  INTEGER NOT NULL DEFAULT 0,
  version       INTEGER NOT NULL DEFAULT 1,
  updated_by    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE series (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  weekday        INTEGER NOT NULL, -- 1 = Monday … 7 = Sunday
  interval_weeks INTEGER NOT NULL DEFAULT 1,
  start_date     TEXT NOT NULL,    -- local date, YYYY-MM-DD
  end_date       TEXT,
  start_time     TEXT NOT NULL,    -- local time, HH:MM
  end_time       TEXT NOT NULL,
  version        INTEGER NOT NULL DEFAULT 1,
  updated_by     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

-- A row exists for every single training and for every date of a series that
-- was planned, moved or cancelled. Untouched series dates are calculated.
CREATE TABLE trainings (
  id          TEXT PRIMARY KEY,
  series_id   TEXT REFERENCES series(id),
  series_date TEXT, -- the date this training had within its series
  date        TEXT NOT NULL,
  start_time  TEXT NOT NULL,
  end_time    TEXT NOT NULL,
  title       TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'planned',
  note        TEXT NOT NULL DEFAULT '',
  plan        TEXT,
  version     INTEGER NOT NULL DEFAULT 1,
  updated_by  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE (series_id, series_date)
);
CREATE INDEX trainings_date ON trainings (date);
CREATE INDEX trainings_series_date ON trainings (series_date);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE login_attempts (
  ip_hash TEXT NOT NULL,
  at      INTEGER NOT NULL -- Unix time in seconds
);
CREATE INDEX login_attempts_ip ON login_attempts (ip_hash, at);

CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  started_at TEXT NOT NULL,
  sport TEXT NOT NULL,
  seconds INTEGER NOT NULL,
  distance REAL,
  source TEXT NOT NULL CHECK (source IN ('garmin', 'csv')),
  body TEXT NOT NULL
);
CREATE INDEX activity_date ON activities (date DESC, started_at DESC, id);
CREATE INDEX activity_sport_date ON activities (sport, date DESC);
CREATE TABLE activity_aliases (
  garmin_id TEXT PRIMARY KEY,
  local_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE
);

CREATE TABLE wellness (
  source TEXT NOT NULL,
  date TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (source, date)
);
CREATE INDEX wellness_date ON wellness (date DESC);

CREATE TABLE measurements (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  source TEXT NOT NULL,
  body TEXT NOT NULL,
  UNIQUE (source, date, time)
);
CREATE INDEX measurement_date ON measurements (date DESC, time DESC);

CREATE TABLE races (id TEXT PRIMARY KEY, date TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE workouts (
  id TEXT PRIMARY KEY,
  race_id TEXT NOT NULL REFERENCES races(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX workouts_race_date ON workouts (race_id, date);

CREATE TABLE preferences (key TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE weather_cache (key TEXT PRIMARY KEY, updated INTEGER NOT NULL, body TEXT NOT NULL);

CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  lock_id TEXT,
  lock_until INTEGER NOT NULL DEFAULT 0,
  last_attempt TEXT,
  last_success TEXT,
  state TEXT NOT NULL DEFAULT 'Aguardando primeira sincronização',
  blocked_until INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL DEFAULT '{}'
);
INSERT INTO sync_state (id) VALUES (1);

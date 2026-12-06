-- MasjiOmar persistent PostgreSQL schema. Applied by Netlify Database migrations.
-- This migration is intentionally idempotent to support a failed/retried deploy.
CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'super_admin' CHECK (role = 'super_admin'),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS admins_email_normalized ON admins (LOWER(email));

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  created_at BIGINT NOT NULL,
  last_seen_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_admin ON sessions(admin_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedule (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  title TEXT NOT NULL,
  speaker TEXT NOT NULL DEFAULT '',
  start TEXT NOT NULL,
  "end" TEXT NOT NULL,
  recurrence TEXT NOT NULL CHECK (recurrence IN ('daily','weekly','date')),
  weekdays JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(weekdays) = 'array'),
  date TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS schedule_start ON schedule(start,seq);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_status_created ON comments(status,created_at DESC,seq DESC);

CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_created ON audit(created_at DESC,seq DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_expiry ON rate_limits(expires_at);

-- The singleton row is locked during initial setup. Concurrent requests cannot
-- create two first administrators even on different serverless instances.
CREATE TABLE IF NOT EXISTS app_locks (
  id SMALLINT PRIMARY KEY CHECK (id = 1)
);
INSERT INTO app_locks (id) VALUES (1) ON CONFLICT DO NOTHING;

INSERT INTO settings (key,value,updated_at)
VALUES (
  'station',
  '{"name":"MasjiOmar","mosqueName":"Masjid Omar Bin Khatwaab","tagline":"Redio ya mtandaoni","timezone":"Africa/Dar_es_Salaam","streamUrl":"","streamEnabled":false,"commentsOpen":true,"announcement":"","program":{"category":"Darsa na mawaidha","title":"Karibu MasjiOmar","subtitle":"Masjid Omar Bin Khatwaab"}}'::jsonb,
  to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
) ON CONFLICT (key) DO NOTHING;

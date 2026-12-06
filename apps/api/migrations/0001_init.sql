-- Tangazo AI - D1 schema (SQLite)
-- All timestamps are ISO-8601 UTC strings written by the Worker.
-- Multi-tenancy is enforced in application code: every query is scoped by user_id.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL UNIQUE,
  password_hash     TEXT NOT NULL,
  name              TEXT,
  role              TEXT NOT NULL DEFAULT 'user',
  status            TEXT NOT NULL DEFAULT 'active',
  credits           INTEGER NOT NULL DEFAULT 0 CHECK (credits >= 0),
  signup_bonus_paid INTEGER NOT NULL DEFAULT 0,
  postpeer_profile_id TEXT,
  bundle_team_id    TEXT,
  metadata_json     TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  last_login_at     TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TEXT NOT NULL,
  user_agent  TEXT,
  ip          TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- Append-only ledger. Never update or delete a row in production.
CREATE TABLE IF NOT EXISTS credits_ledger (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta         INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  kind          TEXT NOT NULL,
  reference     TEXT,
  metadata_json TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON credits_ledger(user_id, created_at);
-- Idempotency: a second call with the same (user, kind, reference) is refused.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_ref
  ON credits_ledger(user_id, kind, reference)
  WHERE reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS videos (
  id                    TEXT PRIMARY KEY,
  user_id               TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_request_id     TEXT,
  mode                  TEXT NOT NULL,
  status                TEXT NOT NULL, -- queued|scripting|rendering|ready|failed|expired
  prompt                TEXT NOT NULL,
  voice                 TEXT NOT NULL,
  avatar_key            TEXT,
  avatar_url            TEXT,
  screen_key            TEXT,
  screen_url            TEXT,
  device_type           TEXT NOT NULL DEFAULT 'none',
  duration_seconds      INTEGER NOT NULL DEFAULT 60,
  credits_cost          INTEGER NOT NULL,
  script_json           TEXT,
  caption               TEXT,
  hashtags              TEXT,
  output_key            TEXT,
  output_url            TEXT,
  provider              TEXT NOT NULL DEFAULT 'runpod',
  runpod_job_id         TEXT,
  error                 TEXT,
  refunded              INTEGER NOT NULL DEFAULT 0,
  schedule_id           TEXT,
  moderation_verdict    TEXT NOT NULL DEFAULT 'allow',
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  ready_at              TEXT,
  expires_at            TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_videos_client_request
  ON videos(user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_videos_user ON videos(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_videos_status ON videos(status);
CREATE INDEX IF NOT EXISTS idx_videos_runpod ON videos(runpod_job_id);

CREATE TABLE IF NOT EXISTS uploads (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key          TEXT NOT NULL UNIQUE,
  kind         TEXT NOT NULL, -- avatar|screen|asset
  content_type TEXT NOT NULL,
  size_bytes   INTEGER,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_uploads_user ON uploads(user_id, created_at);

CREATE TABLE IF NOT EXISTS social_accounts (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider            TEXT NOT NULL, -- postpeer|bundle
  platform            TEXT NOT NULL, -- tiktok|instagram|facebook
  external_profile_id TEXT NOT NULL,
  external_username   TEXT,
  display_name        TEXT,
  avatar_url          TEXT,
  team_id             TEXT,
  status              TEXT NOT NULL DEFAULT 'active',
  metadata_json       TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_unique
  ON social_accounts(user_id, provider, platform, external_profile_id);
CREATE INDEX IF NOT EXISTS idx_social_user ON social_accounts(user_id);

CREATE TABLE IF NOT EXISTS schedules (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name                TEXT,
  mode                TEXT NOT NULL,
  prompt              TEXT NOT NULL,
  voice               TEXT NOT NULL,
  avatar_key          TEXT,
  avatar_url          TEXT,
  screen_key          TEXT,
  device_type         TEXT NOT NULL DEFAULT 'none',
  target_account_ids  TEXT NOT NULL, -- JSON array of social_accounts.id
  post_time           TEXT NOT NULL, -- HH:MM in the schedule timezone
  timezone            TEXT NOT NULL DEFAULT 'Africa/Dar_es_Salaam',
  active              INTEGER NOT NULL DEFAULT 1,
  next_run_at         TEXT,
  last_run_at         TEXT,
  last_video_id       TEXT,
  last_error          TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedules_due ON schedules(active, next_run_at);
CREATE INDEX IF NOT EXISTS idx_schedules_user ON schedules(user_id);

CREATE TABLE IF NOT EXISTS posts (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id          TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  schedule_id       TEXT,
  social_account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  provider          TEXT NOT NULL,
  platform          TEXT NOT NULL,
  status            TEXT NOT NULL, -- queued|posting|posted|failed|cancelled
  caption           TEXT NOT NULL,
  media_url         TEXT NOT NULL,
  idempotency_key   TEXT NOT NULL,
  scheduled_for     TEXT NOT NULL,
  next_attempt_at   TEXT NOT NULL,
  attempts          INTEGER NOT NULL DEFAULT 0,
  external_post_id  TEXT,
  external_url      TEXT,
  error             TEXT,
  credits_cost      INTEGER NOT NULL DEFAULT 0,
  refunded          INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  posted_at         TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_idempotency ON posts(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_posts_due ON posts(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_posts_video ON posts(video_id);

CREATE TABLE IF NOT EXISTS payments (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider       TEXT NOT NULL, -- flutterwave|selcom|mock
  provider_ref   TEXT NOT NULL,
  pack_id        TEXT NOT NULL,
  amount         INTEGER NOT NULL,
  currency       TEXT NOT NULL DEFAULT 'TZS',
  credits        INTEGER NOT NULL,
  status         TEXT NOT NULL, -- pending|paid|failed|refunded
  checkout_url   TEXT,
  raw_json       TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  paid_at        TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_ref ON payments(provider, provider_ref);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at);

CREATE TABLE IF NOT EXISTS moderation_logs (
  id            TEXT PRIMARY KEY,
  user_id       TEXT,
  video_id      TEXT,
  verdict       TEXT NOT NULL, -- allow|block|error
  reason        TEXT,
  categories    TEXT,
  model         TEXT,
  input_preview TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_moderation_user ON moderation_logs(user_id, created_at);

CREATE TABLE IF NOT EXISTS job_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id   TEXT NOT NULL,
  status     TEXT NOT NULL,
  message    TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_job_events_video ON job_events(video_id, id);

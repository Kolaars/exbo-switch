CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  device_hash TEXT NOT NULL UNIQUE,
  steam_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_tokens_user_id ON tokens(user_id);

CREATE TABLE IF NOT EXISTS claims (
  user_id TEXT NOT NULL,
  event_year INTEGER NOT NULL,
  day INTEGER NOT NULL,
  reward_id TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  UNIQUE (user_id, event_year, day),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_claims_user_year ON claims(user_id, event_year);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);

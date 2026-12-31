CREATE TABLE IF NOT EXISTS user_devices (
  device_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_user_devices_user_id ON user_devices(user_id);

INSERT OR IGNORE INTO user_devices (device_hash, user_id, created_at)
SELECT device_hash, id, created_at FROM users;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_steam_id ON users(steam_id) WHERE steam_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS steam_links (
  state_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  callback_url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  steam_id TEXT,
  linked_user_id TEXT,
  code_hash TEXT UNIQUE,
  code_expires_at TEXT,
  exchanged_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_steam_links_expires_at ON steam_links(expires_at);

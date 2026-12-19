-- GĐ0: người dùng, tài khoản OAuth, phiên, ván, xếp hạng.
-- Thời gian lưu dạng số nguyên: mili-giây kể từ epoch (Date.now()).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE oauth_accounts (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'github')),
  provider_user_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  created_at INTEGER NOT NULL,
  UNIQUE (provider, provider_user_id)
);
CREATE INDEX idx_oauth_accounts_user ON oauth_accounts(user_id);

-- id = SHA-256 (hex) của token trong cookie; token thô không bao giờ được lưu.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE games (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  spec_hash TEXT NOT NULL,
  seed TEXT NOT NULL,            -- u64 dạng chuỗi số thập phân (JS không biểu diễn đủ u64)
  players INTEGER NOT NULL CHECK (players BETWEEN 1 AND 4),
  moves TEXT NOT NULL,           -- JSON
  result TEXT NOT NULL,          -- JSON
  ranked INTEGER NOT NULL DEFAULT 0 CHECK (ranked IN (0, 1)),
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_games_game ON games(game_id, created_at);
CREATE INDEX idx_games_creator ON games(created_by, created_at);

-- Trường chung cho Elo (mu = rating, sigma bỏ qua) và Weng-Lin/OpenSkill (mu, sigma).
CREATE TABLE ratings (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  mu REAL NOT NULL,
  sigma REAL NOT NULL,
  games_played INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
CREATE INDEX idx_ratings_leaderboard ON ratings(game_id, mu DESC);

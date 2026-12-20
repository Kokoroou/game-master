-- Bảng của game-master trong database D1 dùng chung "entertainment". Mọi bảng và index mang tiền tố
-- game_master_ (các ứng dụng khác dùng chung database, và tên index là toàn cục).
-- Thay cho sáu migration của database "game-master" cũ: đây là lược đồ cuối cùng của chúng.

CREATE TABLE game_master_users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  created_at INTEGER NOT NULL
, handle TEXT);

CREATE TABLE game_master_oauth_accounts (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'github')),
  provider_user_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  created_at INTEGER NOT NULL,
  UNIQUE (provider, provider_user_id)
);

CREATE TABLE game_master_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE game_master_games (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  spec_hash TEXT NOT NULL,
  seed TEXT NOT NULL,            -- u64 dạng chuỗi số thập phân (JS không biểu diễn đủ u64)
  players INTEGER NOT NULL CHECK (players BETWEEN 1 AND 4),
  moves TEXT NOT NULL,           -- JSON
  result TEXT NOT NULL,          -- JSON
  ranked INTEGER NOT NULL DEFAULT 0 CHECK (ranked IN (0, 1)),
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  created_by TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
, seats TEXT, variant TEXT);

CREATE TABLE game_master_ratings (
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  mu REAL NOT NULL,
  sigma REAL NOT NULL,
  games_played INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, algorithm TEXT NOT NULL DEFAULT 'elo' CHECK (algorithm IN ('elo', 'weng_lin')),
  PRIMARY KEY (user_id, game_id)
);

CREATE TABLE game_master_rating_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_pk TEXT NOT NULL REFERENCES game_master_games(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  algorithm TEXT NOT NULL CHECK (algorithm IN ('elo', 'weng_lin')),
  seat INTEGER NOT NULL,
  place INTEGER NOT NULL,          -- hạng trong ván, 1 = tốt nhất; hoà chung hạng
  mu_before REAL NOT NULL,
  sigma_before REAL NOT NULL,
  mu_after REAL NOT NULL,
  sigma_after REAL NOT NULL,
  games_before INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (game_pk, user_id)
);

CREATE TABLE game_master_matches (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  variant TEXT NOT NULL,            -- JSON biến thể gửi cho engine: {"preset":..,"params":{..}} (có thể là {})
  spec_hash TEXT NOT NULL,
  players INTEGER NOT NULL CHECK (players BETWEEN 2 AND 4),
  seed TEXT NOT NULL,               -- u64 thập phân. BÍ MẬT cho tới khi ván kết thúc (quyết định xúc xắc)
  invite_code TEXT NOT NULL UNIQUE, -- mã mời để tham gia; chỉ người đã ngồi mới thấy
  status TEXT NOT NULL CHECK (status IN ('waiting', 'active', 'finished')),
  state TEXT NOT NULL,              -- State JSON của engine (có chứa seed); không bao giờ trả nguyên văn cho client
  moves TEXT NOT NULL,              -- JSON mảng Move, gồm cả kết quả may rủi do máy chủ gieo
  move_count INTEGER NOT NULL DEFAULT 0, -- = số phần tử của moves; phiên bản cho optimistic concurrency
  current_seat INTEGER,             -- ghế tới lượt theo engine; NULL khi đã kết thúc
  result TEXT,                      -- JSON {"winner", "returns"} khi kết thúc
  game_pk TEXT REFERENCES game_master_games(id) ON DELETE SET NULL, -- GameRecord đã ghi khi kết thúc
  created_by TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE TABLE game_master_match_seats (
  match_id TEXT NOT NULL REFERENCES game_master_matches(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL CHECK (seat BETWEEN 0 AND 3),
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, seat),
  UNIQUE (match_id, user_id)
);

CREATE TABLE game_master_pending_signups (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  next_path TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE game_master_user_bans (
  user_id TEXT PRIMARY KEY REFERENCES game_master_users(id) ON DELETE CASCADE,
  reason TEXT,
  banned_by TEXT,                 -- user_id của admin (không FK: admin có thể bị xoá sau này)
  created_at INTEGER NOT NULL
);

CREATE TABLE game_master_admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_user_id TEXT NOT NULL,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,           -- 'user.ban' | 'user.unban' | 'bots.update' | ...
  target_type TEXT,               -- 'user' | 'config'
  target_id TEXT,
  details TEXT,                   -- JSON
  created_at INTEGER NOT NULL
);

CREATE TABLE game_master_app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE game_master_archived_games (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  variant TEXT NOT NULL,            -- JSON {"preset": string|null, "params": {..}} (để hiển thị; GMN1 tự đủ)
  players INTEGER NOT NULL CHECK (players BETWEEN 1 AND 16),
  seats TEXT,                       -- JSON ghế như games.seats; NULL khi nhập từ tệp
  winner INTEGER,                   -- ghế thắng; NULL = hoà (ván lưu ở đây luôn đã kết thúc)
  move_count INTEGER NOT NULL,      -- số nước của GameRecord (kể cả kết quả may rủi)
  notation TEXT NOT NULL,           -- GMN1 dạng gọn, đã được engine kiểm khi ghi
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  source TEXT NOT NULL CHECK (source IN ('play', 'import')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_game_master_oauth_accounts_user ON game_master_oauth_accounts(user_id);

CREATE INDEX idx_game_master_sessions_user ON game_master_sessions(user_id);

CREATE INDEX idx_game_master_sessions_expires ON game_master_sessions(expires_at);

CREATE INDEX idx_game_master_games_game ON game_master_games(game_id, created_at);

CREATE INDEX idx_game_master_games_creator ON game_master_games(created_by, created_at);

CREATE INDEX idx_game_master_ratings_leaderboard ON game_master_ratings(game_id, mu DESC);

CREATE INDEX idx_game_master_ratings_conservative ON game_master_ratings(game_id, (mu - 3.0 * sigma) DESC, user_id);

CREATE INDEX idx_game_master_rating_events_user ON game_master_rating_events(game_id, user_id, id);

CREATE INDEX idx_game_master_rating_events_game ON game_master_rating_events(game_id, id);

CREATE INDEX idx_game_master_matches_status ON game_master_matches(status, updated_at);

CREATE INDEX idx_game_master_match_seats_user ON game_master_match_seats(user_id, match_id);

CREATE UNIQUE INDEX idx_game_master_users_handle ON game_master_users(handle) WHERE handle IS NOT NULL;

CREATE INDEX idx_game_master_pending_signups_expires ON game_master_pending_signups(expires_at);

CREATE INDEX idx_game_master_admin_audit_created ON game_master_admin_audit(created_at DESC, id DESC);

CREATE INDEX idx_game_master_admin_audit_target ON game_master_admin_audit(target_type, target_id, id DESC);

CREATE INDEX idx_game_master_archived_games_user ON game_master_archived_games(user_id, created_at DESC);

CREATE INDEX idx_game_master_archived_games_expires ON game_master_archived_games(expires_at);

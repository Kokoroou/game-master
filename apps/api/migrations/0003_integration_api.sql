-- API tích hợp (ADR 0013): khoá, phiên ván, hạn mức theo ngày. Chỉ thêm bảng mới.

CREATE TABLE game_master_api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL UNIQUE,  -- SHA-256 (hex) của khoá; khoá đầy đủ không bao giờ được lưu
  hint TEXT NOT NULL,             -- bốn ký tự cuối
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_game_master_api_keys_user ON game_master_api_keys(user_id);

-- Cập nhật ở mỗi nước đi nên chỉ có index theo user_id (cột không đổi): một lần ghi phiên = một dòng ghi.
CREATE TABLE game_master_api_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  variant TEXT NOT NULL,          -- JSON {"preset"?, "params"?}
  spec_hash TEXT NOT NULL,        -- ghim luật của ván
  players INTEGER NOT NULL,
  version INTEGER NOT NULL,       -- tăng ở mỗi lần ghi; điều kiện của ghi lạc quan
  revision INTEGER NOT NULL,      -- tăng khi rewind
  ply INTEGER NOT NULL,           -- số mục lịch sử
  terminal INTEGER NOT NULL CHECK (terminal IN (0, 1)),
  state TEXT NOT NULL,            -- State JSON của engine tại ply
  history TEXT NOT NULL,          -- JSON mảng [move, mã nước | null, 1 nếu bắt buộc | 0]
  prefix TEXT NOT NULL,           -- JSON {"ply", "text"}: phần movetext lấy từ transcript lúc tạo
  checkpoints TEXT NOT NULL,      -- JSON mảng [ply, State JSON]: bản chụp để lùi nhanh
  suggestion TEXT,                -- JSON gợi ý gần nhất, khoá (revision, ply, tier, top)
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_game_master_api_sessions_user ON game_master_api_sessions(user_id);

CREATE TABLE game_master_api_usage (
  user_id TEXT NOT NULL REFERENCES game_master_users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,           -- số ngày UTC kể từ 1970-01-01
  calls INTEGER NOT NULL,
  credits INTEGER NOT NULL,       -- credit đã dùng
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;

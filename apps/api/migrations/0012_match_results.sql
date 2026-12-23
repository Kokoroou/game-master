-- Sổ kết quả đấu của ván có người (ROADMAP "Sổ kết quả đấu"): mỗi ván đã xong một dòng, chỉ thêm, không sửa, không có nước
-- đi. Lịch sử ván (nước đi) chỉ giữ 7 ngày; sổ này giữ lâu dài. Sổ ván bot đấu bot vẫn là `game_master_bot_results`.
-- Chỉ thêm bảng mới.
CREATE TABLE game_master_match_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL CHECK (source IN ('match', 'record', 'archive')), -- /api/matches, /api/games, /api/archive
  source_id TEXT NOT NULL,        -- mã ván ở bảng nguồn (không khoá ngoại: bảng nguồn bị dọn)
  game_id TEXT NOT NULL,
  variant TEXT NOT NULL,          -- JSON {"preset"?, "params"?}
  spec_hash TEXT NOT NULL,        -- ván lưu cũ ghi bù chỉ có 8 ký tự đầu
  seed TEXT NOT NULL,
  players INTEGER NOT NULL,
  end_reason TEXT NOT NULL CHECK (end_reason IN ('rules', 'move_limit', 'resign')),
  move_count INTEGER NOT NULL,
  verified INTEGER NOT NULL CHECK (verified IN (0, 1)), -- 1: máy chủ chứng kiến từng nước; 0: trình duyệt tự gửi
  started_at INTEGER,             -- chỉ có ở trận trực tuyến
  ended_at INTEGER NOT NULL,
  recorded_at INTEGER NOT NULL,
  UNIQUE (source, source_id)
);

CREATE TABLE game_master_match_result_seats (
  result_id INTEGER NOT NULL REFERENCES game_master_match_results(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('user', 'bot', 'guest')), -- giữ 'user' sau khi ẩn danh
  user_id TEXT REFERENCES game_master_users(id) ON DELETE SET NULL, -- xoá tài khoản thì ẩn danh, không xoá dòng
  bot_level INTEGER,
  bot_version TEXT,
  place INTEGER NOT NULL,         -- hạng trong ván, 1 = tốt nhất; hoà chung hạng
  think_ms INTEGER,               -- do trình duyệt khai
  PRIMARY KEY (result_id, seat)
) WITHOUT ROWID;

CREATE INDEX idx_game_master_match_result_seats_user ON game_master_match_result_seats(user_id, result_id);
CREATE INDEX idx_game_master_match_results_started ON game_master_match_results(source, started_at);

-- GĐ1: chơi người với người không đồng bộ (mỗi nước một request). Không sửa 0001/0002; chỉ thêm cột/bảng.

-- Biến thể của ván đã ghi: JSON `{"preset": string|null, "params": {..}}`; NULL = mặc định của spec (ván cũ).
ALTER TABLE games ADD COLUMN variant TEXT;

CREATE TABLE matches (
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
  game_pk TEXT REFERENCES games(id) ON DELETE SET NULL, -- GameRecord đã ghi khi kết thúc
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX idx_matches_status ON matches(status, updated_at);

-- Ghế i của ván = người chơi i của engine. PK (match_id, seat) chặn hai người cùng chiếm một ghế khi tham gia đồng
-- thời; UNIQUE (match_id, user_id) chặn một người chiếm hai ghế.
CREATE TABLE match_seats (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL CHECK (seat BETWEEN 0 AND 3),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, seat),
  UNIQUE (match_id, user_id)
);
CREATE INDEX idx_match_seats_user ON match_seats(user_id, match_id);

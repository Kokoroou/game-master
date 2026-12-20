-- GĐ1: lưu ván có hạn bằng ký hiệu GMN1 (ADR 0005). Không sửa migration cũ; chỉ thêm bảng.
-- Mỗi dòng hết hạn sau 7 ngày (`expires_at`); Cron Trigger của Worker xoá dòng quá hạn, các truy vấn đọc cũng lọc theo
-- `expires_at`. `favorite` chỉ là dấu để người chơi lọc và tải về, KHÔNG kéo dài thời hạn.

CREATE TABLE archived_games (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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
CREATE INDEX idx_archived_games_user ON archived_games(user_id, created_at DESC);
CREATE INDEX idx_archived_games_expires ON archived_games(expires_at);

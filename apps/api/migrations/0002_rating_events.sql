-- GĐ1: xếp hạng. Không sửa 0001; chỉ thêm cột/bảng tương thích ngược.

-- Ghế của ván: JSON mảng `[{ "userId": string|null, "botLevel": number|null }, ...]`, phần tử i là người chơi i.
-- NULL = ván cũ chưa có thông tin ghế (không tính hạng).
ALTER TABLE games ADD COLUMN seats TEXT;

-- Thuật toán tạo ra dòng xếp hạng: 'elo' (2 người; mu = điểm Elo, sigma = 0) hoặc 'weng_lin' (từ 3 người; mu/sigma).
ALTER TABLE ratings ADD COLUMN algorithm TEXT NOT NULL DEFAULT 'elo' CHECK (algorithm IN ('elo', 'weng_lin'));

-- Điểm hiển thị bảo thủ mu - 3*sigma (Elo có sigma = 0 nên bằng mu).
CREATE INDEX idx_ratings_conservative ON ratings(game_id, (mu - 3.0 * sigma) DESC, user_id);

-- Lịch sử thay đổi xếp hạng theo ván, đủ để tính lại. UNIQUE (game_pk, user_id) làm khoá idempotent:
-- một ván chỉ cập nhật hạng đúng một lần.
CREATE TABLE rating_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_pk TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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
CREATE INDEX idx_rating_events_user ON rating_events(game_id, user_id, id);
CREATE INDEX idx_rating_events_game ON rating_events(game_id, id);

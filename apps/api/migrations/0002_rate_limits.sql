-- Bộ đếm giới hạn tần suất ghi (cửa sổ cố định), xem src/rate-limit.ts. Cron dọn xoá dòng đã hết cửa sổ.
CREATE TABLE game_master_rate_limits (
  key TEXT NOT NULL,              -- "<nhóm route>:user:<id>" hoặc "<nhóm route>:ip:<SHA-256 của IP>"
  window_start INTEGER NOT NULL,  -- mốc đầu cửa sổ (ms)
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,    -- mốc cuối cửa sổ (ms)
  PRIMARY KEY (key, window_start)
);

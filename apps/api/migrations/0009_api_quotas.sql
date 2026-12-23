-- Hạn mức ngày riêng của từng tài khoản cho /api/v1, do admin đặt. NULL = dùng hằng số chung. Chỉ thêm bảng.
CREATE TABLE game_master_api_quotas (
  user_id TEXT PRIMARY KEY REFERENCES game_master_users(id) ON DELETE CASCADE,
  daily_calls INTEGER CHECK (daily_calls >= 0),
  daily_credits INTEGER CHECK (daily_credits >= 0),
  updated_by TEXT NOT NULL,       -- id admin đặt lần gần nhất
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;

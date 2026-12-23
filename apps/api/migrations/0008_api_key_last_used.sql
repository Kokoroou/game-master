-- Lần dùng gần nhất của khoá API (mốc ms, NULL nếu chưa dùng). Chỉ thêm cột.
ALTER TABLE game_master_api_keys ADD COLUMN last_used_at INTEGER;

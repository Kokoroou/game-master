-- Bản build riêng cho từng thang: thêm hay sửa một game không chặn job của game khác. Máy chạy bản cũ (một mã chung cho
-- cả kế hoạch) vẫn dùng game_master_bot_campaigns.
CREATE TABLE game_master_bot_scale_builds (
  seed INTEGER NOT NULL,
  scale TEXT NOT NULL,
  build TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (seed, scale)
);

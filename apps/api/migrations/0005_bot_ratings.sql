-- Kết quả đấu bot với bot do admin tải lên. Chỉ thêm bảng mới; bản mới nhất được dùng, bản cũ giữ lại để đối chiếu.

CREATE TABLE game_master_bot_ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uploaded_by TEXT NOT NULL,      -- id admin; không khoá ngoại để giữ dữ liệu khi tài khoản bị xoá
  created_at INTEGER NOT NULL,
  data TEXT NOT NULL              -- JSON đã kiểm (src/admin/botRatings.ts)
);

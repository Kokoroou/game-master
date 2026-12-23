-- Lỗi máy chủ, chỉ lưu số đếm theo ngày UTC: không có nội dung lỗi, body, khoá, đường dẫn thật hay định danh người dùng.
-- `route` là mẫu đường dẫn đã khai trong mã (vd "GET /api/archive/:id") hoặc tên việc cron; số dòng và số đếm có trần
-- (src/admin/errorLog.ts) nên lượng ghi mỗi ngày bị chặn. Cron xoá dòng quá hạn giữ.
CREATE TABLE game_master_error_counts (
  day     INTEGER NOT NULL,
  source  TEXT NOT NULL CHECK (source IN ('http', 'cron')),
  route   TEXT NOT NULL,
  code    TEXT NOT NULL,
  status  INTEGER NOT NULL,
  count   INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (day, source, route, code)
) WITHOUT ROWID;

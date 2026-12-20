-- Trang quản trị: khoá tài khoản, nhật ký hành động admin, cấu hình chạy (bot). Không sửa bảng cũ; chỉ thêm bảng.
-- Quyền admin không lưu trong D1: theo biến ADMIN_EMAILS của Worker so với email đã xác minh trong oauth_accounts.

-- Một dòng = tài khoản đang bị khoá. Mở khoá = xoá dòng (lịch sử nằm trong admin_audit).
CREATE TABLE user_bans (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT,
  banned_by TEXT,                 -- user_id của admin (không FK: admin có thể bị xoá sau này)
  created_at INTEGER NOT NULL
);

-- Nhật ký chỉ ghi thêm. admin_email chụp lại lúc hành động vì ADMIN_EMAILS có thể đổi.
CREATE TABLE admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_user_id TEXT NOT NULL,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,           -- 'user.ban' | 'user.unban' | 'bots.update' | ...
  target_type TEXT,               -- 'user' | 'config'
  target_id TEXT,
  details TEXT,                   -- JSON
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_admin_audit_created ON admin_audit(created_at DESC, id DESC);
CREATE INDEX idx_admin_audit_target ON admin_audit(target_type, target_id, id DESC);

-- Cấu hình chạy dạng khoá → JSON (đã kiểm bằng zod ở Worker). Khoá 'bots': mức bot bật/tắt, số mô phỏng, mức mặc định.
CREATE TABLE app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);

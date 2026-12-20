-- Tài khoản người chơi: đăng nhập lần đầu không tự tạo người dùng nữa mà qua bước "tạo tài khoản"
-- (chọn tên hiển thị, handle tuỳ chọn). Không sửa 0001–0003; chỉ thêm cột/bảng.

-- Handle duy nhất, lưu chữ thường đã chuẩn hoá ([a-z0-9_], 3–20 ký tự); NULL = chưa đặt.
ALTER TABLE users ADD COLUMN handle TEXT;
CREATE UNIQUE INDEX idx_users_handle ON users(handle) WHERE handle IS NOT NULL;

-- Hồ sơ đã xác thực với nhà cung cấp nhưng chưa thành tài khoản. id = SHA-256 (hex) của token trong cookie
-- `gm_signup` (token thô không lưu). Hết hạn sau 30 phút. Không có CHECK trên `provider` để sau này dùng chung
-- cho đăng nhập bằng email (Resend) mà không phải dựng lại bảng.
CREATE TABLE pending_signups (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  next_path TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_pending_signups_expires ON pending_signups(expires_at);

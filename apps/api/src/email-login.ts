import type { ProviderProfile } from "./oauth/types";

/**
 * Đăng nhập bằng email — CHƯA CÀI, chỉ để sẵn interface (dự kiến gửi thư qua Resend).
 *
 * Luồng dự kiến (mọi bước đều qua `requireSameOrigin`, có giới hạn tần suất theo email và IP):
 * 1. `POST /api/auth/email/start { email, next }` → tạo token ngẫu nhiên 32 byte + mã 6 số, lưu SHA-256 của cả hai
 *    (bảng mới `email_login_tokens`: email, token_hash, code_hash, attempts, expires_at ~15 phút), gửi thư bằng
 *    `EmailSender` gồm magic link `/api/auth/email/callback?token=…` và mã số. Luôn trả 200 để không lộ email nào đã có
 *    tài khoản.
 * 2. Mở magic link, hoặc `POST /api/auth/email/verify { email, code }` (tối đa 5 lần thử) → `ProviderProfile` với
 *    `providerUserId` = email đã chuẩn hoá, `emailVerified = true`.
 * 3. Từ đây dùng chung luồng của OAuth trong `routes/auth.ts` (`completeSignIn`): tài khoản đã có → tạo phiên;
 *    chưa có → `pending_signups` (provider = "email") rồi sang bước tạo tài khoản ở `/login?step=signup`.
 *    Liên kết danh tính email vào người dùng cần bảng `email_identities` (hoặc dựng lại `oauth_accounts` để bỏ CHECK
 *    provider); không tự gộp với tài khoản Google có cùng email.
 *
 * Bí mật: `RESEND_API_KEY` đặt bằng `wrangler secret put`, địa chỉ gửi `EMAIL_FROM` là biến thường.
 */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Bộ gửi thư; bản thật gọi Resend (`POST https://api.resend.com/emails`), test dùng bản giả ghi lại thư. */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export interface EmailLoginProvider {
  /** Tạo và gửi magic link + mã xác thực. Không ném lỗi khi email chưa có tài khoản. */
  start(p: { email: string; magicLinkBase: string }): Promise<void>;
  /** Kiểm token từ magic link hoặc cặp email + mã; trả hồ sơ đã xác thực hoặc ném lỗi. */
  verify(p: { token: string } | { email: string; code: string }): Promise<ProviderProfile>;
}

/** Cách đăng nhập web hiển thị trên `/login`. Thêm `{ id: "email", kind: "email" }` khi cài xong luồng trên. */
export interface AuthMethod {
  id: string;
  kind: "oauth" | "email";
  label: string;
}

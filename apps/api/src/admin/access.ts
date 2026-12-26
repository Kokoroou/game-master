import type { MiddlewareHandler } from "hono";
import { ApiError } from "../errors";
import type { AppEnv } from "../types";

export interface AdminIdentity {
  userId: string;
  email: string;
}

export type AdminEnv = { Bindings: AppEnv["Bindings"]; Variables: AppEnv["Variables"] & { admin: AdminIdentity } };

/** `ADMIN_EMAILS` = danh sách email phân tách bằng dấu phẩy; cắt khoảng trắng, so khớp không phân biệt hoa thường. */
export function parseAdminEmails(raw: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const part of (raw ?? "").split(",")) {
    const email = part.trim().toLowerCase();
    if (email) out.add(email);
  }
  return out;
}

/**
 * Email admin của người dùng, hoặc null. Chỉ tính email nhà cung cấp OAuth đã xác minh (`email_verified = 1`):
 * email chưa xác minh có thể do người khác khai.
 */
export async function adminEmailOf(db: D1Database, userId: string, allow: Set<string>): Promise<string | null> {
  if (allow.size === 0) return null;
  const { results } = await db
    .prepare("SELECT email FROM game_master_oauth_accounts WHERE user_id = ? AND email_verified = 1 AND email IS NOT NULL ORDER BY provider")
    .bind(userId)
    .all<{ email: string }>();
  for (const r of results) {
    const email = r.email.trim().toLowerCase();
    if (allow.has(email)) return email;
  }
  return null;
}

/** Người dùng có email đã xác minh thuộc ADMIN_EMAILS không (dùng để chặn khoá tài khoản admin). */
export async function isAdminUser(env: AppEnv["Bindings"], userId: string): Promise<boolean> {
  return (await adminEmailOf(env.DB, userId, parseAdminEmails(env.ADMIN_EMAILS))) !== null;
}

/** Những ai trong `userIds` là admin (cùng quy tắc với `isAdminUser`), trong một truy vấn. */
export async function adminUserIds(env: AppEnv["Bindings"], userIds: string[]): Promise<Set<string>> {
  const allow = parseAdminEmails(env.ADMIN_EMAILS);
  if (allow.size === 0) return new Set();
  const { results } = await env.DB.prepare(
    `SELECT user_id, email FROM game_master_oauth_accounts
     WHERE user_id IN (SELECT value FROM json_each(?)) AND email_verified = 1 AND email IS NOT NULL`,
  )
    .bind(JSON.stringify(userIds))
    .all<{ user_id: string; email: string }>();
  return new Set(results.filter((r) => allow.has(r.email.trim().toLowerCase())).map((r) => r.user_id));
}

/** Nhà cung cấp đã liên kết và quyền admin trong một truy vấn (cho `GET /api/me`, gọi ở mọi lần mở trang). */
export async function accountSummary(env: AppEnv["Bindings"], userId: string): Promise<{ providers: string[]; isAdmin: boolean }> {
  const { results } = await env.DB.prepare(
    "SELECT provider, email, email_verified FROM game_master_oauth_accounts WHERE user_id = ? ORDER BY provider",
  )
    .bind(userId)
    .all<{ provider: string; email: string | null; email_verified: number }>();
  const allow = parseAdminEmails(env.ADMIN_EMAILS);
  return {
    providers: results.map((r) => r.provider),
    isAdmin: results.some((r) => r.email_verified === 1 && r.email !== null && allow.has(r.email.trim().toLowerCase())),
  };
}

/** Chặn mọi request không phải admin: chưa đăng nhập → 401, đăng nhập nhưng không phải admin → 403. */
export const requireAdmin: MiddlewareHandler<AdminEnv> = async (c, next) => {
  const user = c.get("auth");
  if (!user) throw new ApiError(401, "unauthorized", "Cần đăng nhập.");
  const email = await adminEmailOf(c.env.DB, user.id, parseAdminEmails(c.env.ADMIN_EMAILS));
  if (!email) throw new ApiError(403, "forbidden", "Bạn không có quyền truy cập trang quản trị.");
  c.set("admin", { userId: user.id, email });
  await next();
};

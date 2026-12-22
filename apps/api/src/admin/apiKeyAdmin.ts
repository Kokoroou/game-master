import type { MiddlewareHandler } from "hono";
import { sha256Hex } from "../crypto";
import { ApiError } from "../errors";
import { d1KeyStore } from "../v1/adapters/cloudflare/stores";
import { adminEmailOf, parseAdminEmails, type AdminEnv } from "./access";

const KEY = /^Bearer +(gmk_[A-Za-z0-9_-]{43})$/i;

/**
 * Cho máy chạy đấu (script, notebook): chỉ nhận khoá API của admin qua `Authorization`. Route dùng nó phải gắn trước
 * middleware kiểm Origin và đọc phiên, nên cookie không có tác dụng và không có rủi ro CSRF.
 */
export const requireAdminKey: MiddlewareHandler<AdminEnv> = async (c, next) => {
  const key = KEY.exec(c.req.header("Authorization") ?? "")?.[1];
  const owner = key ? await d1KeyStore(c.env.DB).findOwner(await sha256Hex(key)) : null;
  if (!owner) throw new ApiError(401, "invalid_api_key", "Thiếu khoá API hoặc khoá không hợp lệ.");
  if (owner.locked) throw new ApiError(403, "account_locked", "Tài khoản đã bị khoá.");
  const email = await adminEmailOf(c.env.DB, owner.userId, parseAdminEmails(c.env.ADMIN_EMAILS));
  if (!email) throw new ApiError(403, "forbidden", "Chỉ khoá API của admin được dùng đường dẫn này.");
  c.set("admin", { userId: owner.userId, email });
  await next();
};

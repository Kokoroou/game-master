import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { isBanned } from "./admin/bans";
import { randomToken, sha256Hex } from "./crypto";
import { ApiError } from "./errors";
import type { AppEnv, SessionUser } from "./types";

export const SESSION_COOKIE = "gm_session";
const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * DAY_MS;
// Gia hạn trượt: chỉ ghi lại D1 khi phiên đã dùng hơn 5 ngày kể từ lần gia hạn trước.
const REFRESH_AFTER_MS = 5 * DAY_MS;

function cookieOptions(appOrigin: string) {
  return {
    httpOnly: true,
    secure: !appOrigin.startsWith("http://localhost"),
    sameSite: "Lax" as const,
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  };
}

export async function createSession(c: Context<AppEnv>, userId: string): Promise<void> {
  if (await isBanned(c.env.DB, userId)) throw new ApiError(403, "account_locked", "Tài khoản đã bị khoá.");
  const token = randomToken(32);
  const now = Date.now();
  await c.env.DB.prepare("INSERT INTO game_master_sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(token), userId, now + SESSION_TTL_MS, now)
    .run();
  setCookie(c, SESSION_COOKIE, token, cookieOptions(c.env.APP_ORIGIN));
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    await c.env.DB.prepare("DELETE FROM game_master_sessions WHERE id = ?").bind(await sha256Hex(token)).run();
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: !c.env.APP_ORIGIN.startsWith("http://localhost") });
}

interface SessionRow {
  session_id: string;
  expires_at: number;
  user_id: string;
  display_name: string;
  handle: string | null;
  avatar_url: string | null;
}

/** Đọc cookie phiên, nạp người dùng vào `c.var.auth` (null nếu chưa đăng nhập hoặc phiên hết hạn). */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("auth", null);
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const id = await sha256Hex(token);
    const row = await c.env.DB.prepare(
      `SELECT s.id AS session_id, s.expires_at, u.id AS user_id, u.display_name, u.handle, u.avatar_url
       FROM game_master_sessions s JOIN game_master_users u ON u.id = s.user_id
       WHERE s.id = ? AND NOT EXISTS (SELECT 1 FROM game_master_user_bans b WHERE b.user_id = u.id)`,
    )
      .bind(id)
      .first<SessionRow>();
    const now = Date.now();
    if (row && row.expires_at > now) {
      const user: SessionUser = {
        id: row.user_id,
        displayName: row.display_name,
        handle: row.handle,
        avatarUrl: row.avatar_url,
        sessionId: row.session_id,
      };
      c.set("auth", user);
      if (row.expires_at - now < SESSION_TTL_MS - REFRESH_AFTER_MS) {
        await c.env.DB.prepare("UPDATE game_master_sessions SET expires_at = ? WHERE id = ?")
          .bind(now + SESSION_TTL_MS, id)
          .run();
        setCookie(c, SESSION_COOKIE, token, cookieOptions(c.env.APP_ORIGIN));
      }
    } else if (row) {
      await c.env.DB.prepare("DELETE FROM game_master_sessions WHERE id = ?").bind(id).run();
      deleteCookie(c, SESSION_COOKIE, { path: "/" });
    }
  }
  await next();
};

export function requireUser(c: Context<AppEnv>): SessionUser {
  const auth = c.get("auth");
  if (!auth) throw new ApiError(401, "unauthorized", "Cần đăng nhập.");
  return auth;
}

/** CSRF: mọi request ghi (không phải GET/HEAD/OPTIONS) phải có Origin trùng APP_ORIGIN. */
export const requireSameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const method = c.req.method;
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    if (c.req.header("Origin") !== c.env.APP_ORIGIN) {
      throw new ApiError(403, "bad_origin", "Origin không hợp lệ.");
    }
  }
  await next();
};

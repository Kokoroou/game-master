import type { MiddlewareHandler } from "hono";
import { sha256Hex } from "./crypto";
import { ApiError } from "./errors";
import type { AppEnv } from "./types";

export type RateLimitGroup = "moves" | "matches" | "games" | "archive" | "auth" | "studio" | "default";

export interface RateLimitRule {
  /** Số request ghi tối đa trong một cửa sổ. */
  limit: number;
  windowSeconds: number;
}

export type RateLimits = Record<RateLimitGroup, RateLimitRule>;

/** Ngưỡng mặc định theo nhóm route; mỗi người dùng (hoặc IP) có bộ đếm riêng cho từng nhóm. */
export const DEFAULT_RATE_LIMITS: RateLimits = {
  moves: { limit: 120, windowSeconds: 60 }, // POST /api/matches/:id/moves
  matches: { limit: 20, windowSeconds: 60 }, // tạo, tham gia ván
  games: { limit: 20, windowSeconds: 60 }, // ghi ván (phát lại bằng engine)
  archive: { limit: 30, windowSeconds: 60 }, // lưu, nhập, sửa, xoá ván đã lưu
  auth: { limit: 20, windowSeconds: 60 }, // tạo tài khoản, đăng xuất
  studio: { limit: 10, windowSeconds: 60 }, // chuyển luật, kiểm spec, xếp hàng đánh giá
  default: { limit: 60, windowSeconds: 60 }, // còn lại (hồ sơ, quản trị)
};

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function rateLimitGroup(path: string): RateLimitGroup {
  if (/^\/api\/matches\/[^/]+\/moves$/.test(path)) return "moves";
  const segment = path.split("/")[2];
  return segment === "matches" || segment === "games" || segment === "archive" || segment === "auth" || segment === "studio" ? segment : "default";
}

/**
 * Giới hạn request ghi dưới /api/* bằng cửa sổ cố định trong D1. Đếm theo user id, chưa đăng nhập thì theo
 * `CF-Connecting-IP` (thiếu header, ví dụ chạy cục bộ, thì dùng chung một bộ đếm). Phải đặt sau `loadSession`.
 */
export function rateLimit(limits: RateLimits, now: () => number = Date.now): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!WRITE_METHODS.has(c.req.method)) return next();

    const group = rateLimitGroup(c.req.path);
    const { limit, windowSeconds } = limits[group];
    const auth = c.get("auth");
    const subject = auth ? `user:${auth.id}` : `ip:${await sha256Hex(c.req.header("CF-Connecting-IP") ?? "unknown")}`;
    const time = now();
    const windowMs = windowSeconds * 1000;
    const windowStart = time - (time % windowMs);
    const windowEnd = windowStart + windowMs;

    // Một câu lệnh nguyên tử. Khi bộ đếm đã đủ ngưỡng, WHERE chặn UPDATE: không ghi thêm và không trả dòng nào.
    const row = await c.env.DB.prepare(
      `INSERT INTO game_master_rate_limits (key, window_start, count, expires_at) VALUES (?, ?, 1, ?)
       ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1 WHERE count < ?
       RETURNING count`,
    )
      .bind(`${group}:${subject}`, windowStart, windowEnd, limit)
      .first<{ count: number }>();

    if (!row) {
      const retryAfter = Math.max(1, Math.ceil((windowEnd - time) / 1000));
      c.header("Retry-After", String(retryAfter));
      throw new ApiError(429, "rate_limited", `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${retryAfter} giây.`);
    }
    await next();
  };
}

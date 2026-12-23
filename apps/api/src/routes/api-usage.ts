/**
 * Mức dùng API tích hợp và phiên ván của người đăng nhập (ADR 0013), cho trang khoá API. Chỉ đọc bộ đếm và phiên có sẵn;
 * không tính vào hạn mức lần gọi của `/api/v1`.
 */
import { Hono } from "hono";
import { ApiError } from "../errors";
import { loadQuota } from "../admin/apiQuota";
import { loadUsageDays } from "../admin/apiUsage";
import { requireUser } from "../session";
import type { AppEnv } from "../types";
import { d1SessionStore } from "../v1/adapters/cloudflare/stores";
import { dailyLimits, DAY_MS, MAX_SESSIONS, USAGE_KEEP_DAYS } from "../v1/core/limits";

/** Gắn dưới `/api/me/api-usage`. */
export const apiUsageRoutes = new Hono<AppEnv>();

apiUsageRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const today = Math.floor(Date.now() / DAY_MS);
  const days = await loadUsageDays(c.env.DB, user.id, today);
  const limits = dailyLimits(await loadQuota(c.env.DB, user.id));
  return c.json({ limits, resetsAt: (today + 1) * DAY_MS, days });
});

/** Gắn dưới `/api/me/api-sessions`. */
export const apiSessionRoutes = new Hono<AppEnv>();

apiSessionRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const sessions = await d1SessionStore(c.env.DB).list(user.id, Date.now());
  return c.json({ sessions, maxSessions: MAX_SESSIONS });
});

apiSessionRoutes.delete("/:id", async (c) => {
  const user = requireUser(c);
  if (!(await d1SessionStore(c.env.DB).delete(c.req.param("id"), user.id, Date.now()))) {
    throw new ApiError(404, "session_not_found", "Không tìm thấy phiên.");
  }
  return c.body(null, 204);
});

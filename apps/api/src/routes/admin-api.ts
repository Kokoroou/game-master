/**
 * Quản lý API tích hợp từ trang quản trị: mức dùng toàn hệ thống và từng tài khoản, khoá (chỉ thông tin mô tả) và phiên
 * ván của một người, hạn mức riêng. Được gắn vào `adminRoutes` sau `requireAdmin`; mọi thay đổi ghi nhật ký.
 */
import { Hono } from "hono";
import { z } from "zod";
import { adminEmailOf, parseAdminEmails, type AdminEnv } from "../admin/access";
import { loadQuota, saveQuotaStmt } from "../admin/apiQuota";
import { loadUsageDays } from "../admin/apiUsage";
import { auditStmt } from "../admin/audit";
import { likePattern, parseBody, parseQuery, userIdParam } from "../admin/parse";
import { ApiError } from "../errors";
import { d1SessionStore } from "../v1/adapters/cloudflare/stores";
import { DAILY_CALLS, DAILY_CREDITS, dailyLimits, DAY_MS } from "../v1/core/limits";

/** Trần của hạn mức riêng, để một lần gõ nhầm không mở toang API. */
export const MAX_QUOTA = 1_000_000;

const UsageQuery = z.object({
  q: z.string().trim().max(100).default(""),
  sort: z.enum(["calls", "credits", "sessions"]).default("calls"),
  order: z.enum(["desc", "asc"]).default("desc"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const Limit = z.number().int().min(0).max(MAX_QUOTA).nullable();
const QuotaBody = z.strictObject({ dailyCalls: Limit, dailyCredits: Limit });

/** Tên cột sắp xếp chỉ lấy từ đây, không ghép chuỗi người gọi gửi lên. */
const SORT_COLUMN = { calls: "calls", credits: "credits", sessions: "open_sessions" } as const;

interface UsageRow {
  id: string;
  display_name: string;
  calls: number;
  credits: number;
  open_sessions: number;
  keys: number;
  daily_calls: number | null;
  daily_credits: number | null;
}

async function requireAccount(db: D1Database, id: string): Promise<void> {
  if (!(await db.prepare("SELECT 1 FROM game_master_users WHERE id = ?").bind(id).first())) {
    throw new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  }
}

export const adminApiRoutes = new Hono<AdminEnv>();

adminApiRoutes.get("/api-usage", async (c) => {
  const { q, sort, order, page, pageSize } = parseQuery(UsageQuery, c.req.query());
  const db = c.env.DB;
  const now = Date.now();
  const today = Math.floor(now / DAY_MS);
  // Chỉ tài khoản có dính tới API: có khoá, có phiên còn hạn, đã dùng hôm nay hoặc có hạn mức riêng.
  const baseSql = `SELECT * FROM (
      SELECT u.id, u.display_name, COALESCE(d.calls, 0) AS calls, COALESCE(d.credits, 0) AS credits,
        (SELECT COUNT(*) FROM game_master_api_sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS open_sessions,
        (SELECT COUNT(*) FROM game_master_api_keys k WHERE k.user_id = u.id) AS keys,
        o.daily_calls, o.daily_credits
      FROM game_master_users u
      LEFT JOIN game_master_api_usage d ON d.user_id = u.id AND d.day = ?
      LEFT JOIN game_master_api_quotas o ON o.user_id = u.id
      ${q ? `WHERE u.display_name LIKE ? ESCAPE '\\' OR u.id = ? OR EXISTS (SELECT 1 FROM game_master_oauth_accounts a WHERE a.user_id = u.id AND a.email LIKE ? ESCAPE '\\')` : ""}
    ) WHERE calls > 0 OR credits > 0 OR open_sessions > 0 OR keys > 0 OR daily_calls IS NOT NULL OR daily_credits IS NOT NULL`;
  const binds: unknown[] = [now, today, ...(q ? [likePattern(q), q, likePattern(q)] : [])];
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM (${baseSql})`).bind(...binds).first<{ n: number }>();
  const dir = order === "asc" ? "ASC" : "DESC";
  const { results } = await db
    .prepare(`${baseSql} ORDER BY ${SORT_COLUMN[sort]} ${dir}, id LIMIT ? OFFSET ?`)
    .bind(...binds, pageSize, (page - 1) * pageSize)
    .all<UsageRow>();

  const emails = new Map<string, { email: string; verified: boolean }[]>();
  if (results.length) {
    const rows = await db
      .prepare(
        `SELECT user_id, email, email_verified FROM game_master_oauth_accounts
         WHERE email IS NOT NULL AND user_id IN (${results.map(() => "?").join(",")}) ORDER BY provider`,
      )
      .bind(...results.map((r) => r.id))
      .all<{ user_id: string; email: string; email_verified: number }>();
    for (const r of rows.results) {
      const list = emails.get(r.user_id) ?? [];
      list.push({ email: r.email, verified: r.email_verified === 1 });
      emails.set(r.user_id, list);
    }
  }
  const admins = parseAdminEmails(c.env.ADMIN_EMAILS);
  const openSessions = await db
    .prepare("SELECT COUNT(*) AS n FROM game_master_api_sessions WHERE expires_at > ?")
    .bind(now)
    .first<{ n: number }>();

  return c.json({
    resetsAt: (today + 1) * DAY_MS,
    defaults: { calls: DAILY_CALLS, credits: DAILY_CREDITS },
    system: { openSessions: openSessions?.n ?? 0, days: await loadUsageDays(db, null, today) },
    items: results.map((r) => {
      const limits = dailyLimits({ calls: r.daily_calls, credits: r.daily_credits });
      const own = emails.get(r.id) ?? [];
      return {
        id: r.id,
        displayName: r.display_name,
        emails: own.map((e) => e.email),
        // Cùng quy tắc với `adminEmailOf`: chỉ email đã xác minh.
        isAdmin: own.some((e) => e.verified && admins.has(e.email.trim().toLowerCase())),
        keys: r.keys,
        openSessions: r.open_sessions,
        calls: r.calls,
        credits: r.credits,
        limits,
        left: { calls: Math.max(0, limits.calls - r.calls), credits: Math.max(0, limits.credits - r.credits) },
        custom: r.daily_calls !== null || r.daily_credits !== null,
      };
    }),
    page,
    pageSize,
    total: total?.n ?? 0,
  });
});

adminApiRoutes.get("/users/:id/api", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const db = c.env.DB;
  const user = await db.prepare("SELECT display_name FROM game_master_users WHERE id = ?").bind(id).first<{ display_name: string }>();
  if (!user) throw new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  const now = Date.now();
  const today = Math.floor(now / DAY_MS);
  // Chỉ chọn cột mô tả: `key_hash` không bao giờ rời D1.
  const { results } = await db
    .prepare("SELECT id, name, hint, created_at, last_used_at FROM game_master_api_keys WHERE user_id = ? ORDER BY created_at DESC, id")
    .bind(id)
    .all<{ id: string; name: string; hint: string; created_at: number; last_used_at: number | null }>();
  const override = await loadQuota(db, id);
  return c.json({
    user: {
      id,
      displayName: user.display_name,
      isAdmin: (await adminEmailOf(db, id, parseAdminEmails(c.env.ADMIN_EMAILS))) !== null,
    },
    resetsAt: (today + 1) * DAY_MS,
    defaults: { calls: DAILY_CALLS, credits: DAILY_CREDITS },
    override,
    limits: dailyLimits(override),
    days: await loadUsageDays(db, id, today),
    keys: results.map((k) => ({ id: k.id, name: k.name, hint: k.hint, createdAt: k.created_at, lastUsedAt: k.last_used_at })),
    sessions: await d1SessionStore(db).list(id, now),
  });
});

adminApiRoutes.delete("/users/:id/api-keys/:keyId", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const keyId = c.req.param("keyId");
  const db = c.env.DB;
  const key = await db
    .prepare("SELECT name, hint FROM game_master_api_keys WHERE id = ? AND user_id = ?")
    .bind(keyId, id)
    .first<{ name: string; hint: string }>();
  if (!key) throw new ApiError(404, "not_found", "Không tìm thấy khoá.");
  await db.batch([
    auditStmt(db, c.var.admin, "api-key.revoke", { type: "user", id }, { keyId, name: key.name, hint: key.hint }, Date.now()),
    db.prepare("DELETE FROM game_master_api_keys WHERE id = ? AND user_id = ?").bind(keyId, id),
  ]);
  return c.json({ ok: true });
});

adminApiRoutes.delete("/users/:id/api-sessions/:sessionId", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const sessionId = c.req.param("sessionId");
  const db = c.env.DB;
  const session = await db
    .prepare("SELECT game_id, ply FROM game_master_api_sessions WHERE id = ? AND user_id = ? AND expires_at > ?")
    .bind(sessionId, id, Date.now())
    .first<{ game_id: string; ply: number }>();
  if (!session) throw new ApiError(404, "session_not_found", "Không tìm thấy phiên.");
  await db.batch([
    auditStmt(db, c.var.admin, "api-session.delete", { type: "user", id }, { sessionId, gameId: session.game_id, ply: session.ply }, Date.now()),
    db.prepare("DELETE FROM game_master_api_sessions WHERE id = ? AND user_id = ?").bind(sessionId, id),
  ]);
  return c.json({ ok: true });
});

adminApiRoutes.put("/users/:id/api-quota", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const body = await parseBody(c.req.raw, QuotaBody);
  const db = c.env.DB;
  await requireAccount(db, id);
  const admin = c.var.admin;
  const now = Date.now();
  const before = await loadQuota(db, id);
  const after = { calls: body.dailyCalls, credits: body.dailyCredits };
  await db.batch([
    saveQuotaStmt(db, id, after, admin.userId, now),
    auditStmt(db, admin, "api-quota.set", { type: "user", id }, { before, after }, now),
  ]);
  return c.json({ override: after, limits: dailyLimits(after) });
});

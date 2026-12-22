import { Hono } from "hono";
import { z } from "zod";
import { isAdminUser, requireAdmin, type AdminEnv } from "../admin/access";
import { auditStmt } from "../admin/audit";
import { BotConfigSchema, defaultBotConfig, loadBotConfig, saveBotConfigStmt } from "../admin/botConfig";
import { cancelLotsStmt, loadLotBoard, resetBuildStmt } from "../admin/botLots";
import { loadBotRatings } from "../admin/botRatings";
import { loadBotStats } from "../admin/botStats";
import { ApiError } from "../errors";
import { SESSION_TTL_MS } from "../session";

const MAX_BODY_BYTES = 16 * 1024;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const PageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const UsersQuery = PageQuery.extend({
  q: z.string().trim().max(100).default(""),
  status: z.enum(["all", "active", "banned"]).default("all"),
});
const AuditQuery = PageQuery.extend({
  targetId: z.string().regex(USER_ID_RE).optional(),
});
const BanBody = z.object({ reason: z.string().trim().max(500).optional() });

function parseQuery<T extends z.ZodType>(schema: T, query: Record<string, string | undefined>): z.infer<T> {
  const parsed = schema.safeParse(query);
  if (!parsed.success) throw new ApiError(400, "invalid_query", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return parsed.data;
}

async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "too_large", "Dữ liệu quá lớn.");
  let json: unknown = {};
  if (text.trim() !== "") {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
    }
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ApiError(400, "invalid_body", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return parsed.data;
}

function userIdParam(raw: string): string {
  if (!USER_ID_RE.test(raw)) throw new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  return raw;
}

/** `%` và `_` trong từ khoá là ký tự thường, không phải ký tự đại diện của LIKE. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

interface UserListRow {
  id: string;
  display_name: string;
  avatar_url: string | null;
  created_at: number;
  emails: string | null;
  games_count: number;
  last_game_at: number | null;
  last_login_at: number | null;
  last_refresh_exp: number | null;
  last_match_at: number | null;
  ban_reason: string | null;
  banned_at: number | null;
}

interface RatingRow {
  user_id: string;
  game_id: string;
  mu: number;
  sigma: number;
  games_played: number;
  algorithm: string;
}

/**
 * Lần hoạt động gần nhất ước lượng từ dữ liệu có sẵn (không ghi thêm mỗi request): lần đăng nhập, lần gia hạn phiên
 * (`expires_at - TTL`), ván ghi gần nhất, nước đi gần nhất trong ván với người.
 */
function lastActiveAt(r: Pick<UserListRow, "last_game_at" | "last_login_at" | "last_refresh_exp" | "last_match_at">): number | null {
  const candidates = [r.last_game_at, r.last_login_at, r.last_match_at, r.last_refresh_exp === null ? null : r.last_refresh_exp - SESSION_TTL_MS];
  const vals = candidates.filter((v): v is number => typeof v === "number");
  return vals.length ? Math.max(...vals) : null;
}

const USER_STATS_SQL = `
  (SELECT group_concat(o.email, ', ') FROM game_master_oauth_accounts o WHERE o.user_id = u.id AND o.email IS NOT NULL) AS emails,
  (SELECT COUNT(*) FROM game_master_games g WHERE g.created_by = u.id OR (g.seats IS NOT NULL AND instr(g.seats, '"' || u.id || '"') > 0)) AS games_count,
  (SELECT MAX(g.created_at) FROM game_master_games g WHERE g.created_by = u.id) AS last_game_at,
  (SELECT MAX(s.created_at) FROM game_master_sessions s WHERE s.user_id = u.id) AS last_login_at,
  (SELECT MAX(s.expires_at) FROM game_master_sessions s WHERE s.user_id = u.id) AS last_refresh_exp,
  (SELECT MAX(m.updated_at) FROM game_master_match_seats ms JOIN game_master_matches m ON m.id = ms.match_id WHERE ms.user_id = u.id) AS last_match_at,
  b.reason AS ban_reason, b.created_at AS banned_at`;

function ratingDto(r: RatingRow) {
  return {
    gameId: r.game_id,
    algorithm: r.algorithm,
    mu: r.mu,
    sigma: r.sigma,
    // Điểm hiển thị bảo thủ, giống bảng xếp hạng.
    score: Math.round(r.mu - 3 * r.sigma),
    gamesPlayed: r.games_played,
  };
}

function userDto(r: UserListRow, ratings: RatingRow[]) {
  return {
    id: r.id,
    displayName: r.display_name,
    avatarUrl: r.avatar_url,
    emails: r.emails ? r.emails.split(", ") : [],
    createdAt: r.created_at,
    lastActiveAt: lastActiveAt(r),
    gamesCount: r.games_count,
    ratings: ratings.map(ratingDto),
    ban: r.banned_at === null ? null : { reason: r.ban_reason, at: r.banned_at },
  };
}

export const adminRoutes = new Hono<AdminEnv>();

adminRoutes.use("*", requireAdmin);

adminRoutes.get("/me", (c) => c.json({ admin: { userId: c.var.admin.userId, email: c.var.admin.email } }));

adminRoutes.get("/users", async (c) => {
  const { q, status, page, pageSize } = parseQuery(UsersQuery, c.req.query());
  const where: string[] = [];
  const binds: unknown[] = [];
  if (q) {
    const pat = likePattern(q);
    where.push(
      `(u.display_name LIKE ? ESCAPE '\\' OR u.id = ? OR EXISTS (SELECT 1 FROM game_master_oauth_accounts o WHERE o.user_id = u.id AND o.email LIKE ? ESCAPE '\\'))`,
    );
    binds.push(pat, q, pat);
  }
  if (status === "banned") where.push("b.user_id IS NOT NULL");
  if (status === "active") where.push("b.user_id IS NULL");
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const db = c.env.DB;
  const total = await db
    .prepare(`SELECT COUNT(*) AS n FROM game_master_users u LEFT JOIN game_master_user_bans b ON b.user_id = u.id ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const { results } = await db
    .prepare(
      `SELECT u.id, u.display_name, u.avatar_url, u.created_at, ${USER_STATS_SQL}
       FROM game_master_users u LEFT JOIN game_master_user_bans b ON b.user_id = u.id ${whereSql}
       ORDER BY u.created_at DESC, u.id LIMIT ? OFFSET ?`,
    )
    .bind(...binds, pageSize, (page - 1) * pageSize)
    .all<UserListRow>();
  let ratings: RatingRow[] = [];
  if (results.length) {
    ratings = (
      await db
        .prepare(
          `SELECT user_id, game_id, mu, sigma, games_played, algorithm FROM game_master_ratings
           WHERE user_id IN (${results.map(() => "?").join(",")}) ORDER BY game_id`,
        )
        .bind(...results.map((r) => r.id))
        .all<RatingRow>()
    ).results;
  }
  return c.json({
    items: results.map((r) => userDto(r, ratings.filter((x) => x.user_id === r.id))),
    page,
    pageSize,
    total: total?.n ?? 0,
  });
});

adminRoutes.get("/users/:id", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const db = c.env.DB;
  const row = await db
    .prepare(`SELECT u.id, u.display_name, u.avatar_url, u.created_at, ${USER_STATS_SQL}
              FROM game_master_users u LEFT JOIN game_master_user_bans b ON b.user_id = u.id WHERE u.id = ?`)
    .bind(id)
    .first<UserListRow>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  const [ratings, accounts, games, matches, sessions, audit] = await db.batch([
    db.prepare("SELECT user_id, game_id, mu, sigma, games_played, algorithm FROM game_master_ratings WHERE user_id = ? ORDER BY game_id").bind(id),
    db.prepare("SELECT provider, email, email_verified, created_at FROM game_master_oauth_accounts WHERE user_id = ? ORDER BY provider").bind(id),
    db
      .prepare(
        `SELECT id, game_id, players, seats, result, verified, created_at FROM game_master_games
         WHERE created_by = ? OR (seats IS NOT NULL AND instr(seats, '"' || ? || '"') > 0)
         ORDER BY created_at DESC LIMIT 20`,
      )
      .bind(id, id),
    db
      .prepare(
        `SELECT m.id, m.game_id, m.status, m.players, m.updated_at, ms.seat FROM game_master_match_seats ms JOIN game_master_matches m ON m.id = ms.match_id
         WHERE ms.user_id = ? ORDER BY m.updated_at DESC LIMIT 10`,
      )
      .bind(id),
    db.prepare("SELECT COUNT(*) AS n FROM game_master_sessions WHERE user_id = ? AND expires_at > ?").bind(id, Date.now()),
    db
      .prepare(
        `SELECT id, admin_email, action, details, created_at FROM game_master_admin_audit
         WHERE target_type = 'user' AND target_id = ? ORDER BY id DESC LIMIT 20`,
      )
      .bind(id),
  ]);
  const safeJson = (s: string | null): unknown => {
    if (s === null) return null;
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };
  return c.json({
    user: {
      ...userDto(row, (ratings!.results as RatingRow[])),
      isAdmin: await isAdminUser(c.env, id),
      activeSessions: (sessions!.results[0] as { n: number }).n,
      accounts: (accounts!.results as { provider: string; email: string | null; email_verified: number; created_at: number }[]).map((a) => ({
        provider: a.provider,
        email: a.email,
        emailVerified: a.email_verified === 1,
        createdAt: a.created_at,
      })),
    },
    recentGames: (games!.results as { id: string; game_id: string; players: number; seats: string | null; result: string; verified: number; created_at: number }[]).map(
      (g) => ({
        id: g.id,
        gameId: g.game_id,
        players: g.players,
        seats: safeJson(g.seats),
        result: safeJson(g.result),
        verified: g.verified === 1,
        createdAt: g.created_at,
      }),
    ),
    recentMatches: (matches!.results as { id: string; game_id: string; status: string; players: number; updated_at: number; seat: number }[]).map((m) => ({
      id: m.id,
      gameId: m.game_id,
      status: m.status,
      players: m.players,
      seat: m.seat,
      updatedAt: m.updated_at,
    })),
    audit: (audit!.results as { id: number; admin_email: string; action: string; details: string | null; created_at: number }[]).map((a) => ({
      id: a.id,
      adminEmail: a.admin_email,
      action: a.action,
      details: safeJson(a.details),
      createdAt: a.created_at,
    })),
  });
});

adminRoutes.post("/users/:id/ban", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const { reason } = await parseBody(c.req.raw, BanBody);
  const admin = c.var.admin;
  const db = c.env.DB;
  const user = await db.prepare("SELECT id FROM game_master_users WHERE id = ?").bind(id).first<{ id: string }>();
  if (!user) throw new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  if (id === admin.userId) throw new ApiError(409, "cannot_ban_self", "Không thể tự khoá tài khoản của mình.");
  if (await isAdminUser(c.env, id)) throw new ApiError(409, "cannot_ban_admin", "Không thể khoá tài khoản admin; bỏ email khỏi ADMIN_EMAILS trước.");
  const now = Date.now();
  // INSERT OR IGNORE + kiểm tra số dòng: hai admin khoá cùng lúc thì chỉ một lần ghi nhật ký.
  const ins = await db
    .prepare("INSERT OR IGNORE INTO game_master_user_bans (user_id, reason, banned_by, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, reason || null, admin.userId, now)
    .run();
  if (!ins.meta.changes) throw new ApiError(409, "already_banned", "Tài khoản đã bị khoá.");
  const [, del] = await db.batch([
    auditStmt(db, admin, "user.ban", { type: "user", id }, { reason: reason || null }, now),
    db.prepare("DELETE FROM game_master_sessions WHERE user_id = ?").bind(id),
  ]);
  return c.json({ ok: true, revokedSessions: del!.meta.changes ?? 0 });
});

adminRoutes.post("/users/:id/unban", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const admin = c.var.admin;
  const db = c.env.DB;
  const del = await db.prepare("DELETE FROM game_master_user_bans WHERE user_id = ?").bind(id).run();
  if (!del.meta.changes) throw new ApiError(409, "not_banned", "Tài khoản không bị khoá.");
  await auditStmt(db, admin, "user.unban", { type: "user", id }, undefined, Date.now()).run();
  return c.json({ ok: true });
});

adminRoutes.get("/audit", async (c) => {
  const { page, pageSize, targetId } = parseQuery(AuditQuery, c.req.query());
  const db = c.env.DB;
  const where = targetId ? "WHERE target_id = ?" : "";
  const binds = targetId ? [targetId] : [];
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM game_master_admin_audit ${where}`).bind(...binds).first<{ n: number }>();
  const { results } = await db
    .prepare(
      `SELECT a.id, a.admin_email, a.action, a.target_type, a.target_id, a.details, a.created_at, u.display_name AS target_name
       FROM game_master_admin_audit a LEFT JOIN game_master_users u ON a.target_type = 'user' AND u.id = a.target_id
       ${where.replace("target_id", "a.target_id")} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...binds, pageSize, (page - 1) * pageSize)
    .all<{ id: number; admin_email: string; action: string; target_type: string | null; target_id: string | null; details: string | null; created_at: number; target_name: string | null }>();
  return c.json({
    items: results.map((a) => {
      let details: unknown = null;
      try {
        details = a.details === null ? null : JSON.parse(a.details);
      } catch {
        details = null;
      }
      return {
        id: a.id,
        adminEmail: a.admin_email,
        action: a.action,
        targetType: a.target_type,
        targetId: a.target_id,
        targetName: a.target_name,
        details,
        createdAt: a.created_at,
      };
    }),
    page,
    pageSize,
    total: total?.n ?? 0,
  });
});

adminRoutes.get("/bots", async (c) => {
  const db = c.env.DB;
  const [{ config, updatedAt }, { stats, sampled }, ratings] = await Promise.all([loadBotConfig(db), loadBotStats(db), loadBotRatings(db)]);
  return c.json({ config, updatedAt, defaults: defaultBotConfig(), stats, sampledGames: sampled, ratings });
});

adminRoutes.put("/bots", async (c) => {
  const config = await parseBody(c.req.raw, BotConfigSchema);
  const admin = c.var.admin;
  const db = c.env.DB;
  const now = Date.now();
  await db.batch([saveBotConfigStmt(db, config, admin.userId, now), auditStmt(db, admin, "bots.update", { type: "config", id: "bots" }, config, now)]);
  return c.json({ config, updatedAt: now });
});

const CancelBody = z.object({ id: z.number().int().min(1).optional() });

adminRoutes.get("/lots", async (c) => c.json(await loadLotBoard(c.env.DB, Date.now())));

/** Huỷ khoá một lô (`id`), hoặc mọi lô đang giữ khi không có `id`: các ván trở về hàng đợi, máy đang giữ không nộp được nữa. */
adminRoutes.post("/lots/cancel", async (c) => {
  const { id } = await parseBody(c.req.raw, CancelBody);
  const db = c.env.DB;
  const now = Date.now();
  const [cancel] = await db.batch([
    cancelLotsStmt(db, id === undefined ? {} : { id }),
    auditStmt(db, c.var.admin, "bots.lots.cancel", { type: "config", id: "bot-lots" }, { id: id ?? "all" }, now),
  ]);
  return c.json({ cancelled: cancel!.meta.changes });
});

/** Đổi bản build: bỏ bản đang giao và huỷ mọi lô đang giữ; máy xin việc đầu tiên sau đó chốt bản mới. Kết quả đã nộp giữ nguyên. */
adminRoutes.post("/lots/reset-build", async (c) => {
  const db = c.env.DB;
  const now = Date.now();
  const [cancel] = await db.batch([
    cancelLotsStmt(db, {}),
    resetBuildStmt(db),
    auditStmt(db, c.var.admin, "bots.lots.reset-build", { type: "config", id: "bot-lots" }, {}, now),
  ]);
  return c.json({ cancelled: cancel!.meta.changes });
});

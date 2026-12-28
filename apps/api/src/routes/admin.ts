import { Hono } from "hono";
import { z } from "zod";
import { confirmsName, deleteAccount, deleteAccounts } from "../account-delete";
import { adminUserIds, isAdminUser, requireAdmin, type AdminEnv, type AdminIdentity } from "../admin/access";
import { auditStmt } from "../admin/audit";
import { BAN_DELETE_WAIT_MS } from "../admin/bans";
import { loadObservability } from "../admin/errorLog";
import { ApiBotConfigSchema, API_BOT_CPU_MS, API_BOT_GAME_IDS, apiBots, defaultApiBotConfig, loadApiBotConfig, saveApiBotConfigStmt } from "../admin/apiBotConfig";
import { BotConfigSchema, defaultBotConfig, loadBotConfig, saveBotConfigStmt } from "../admin/botConfig";
import { loadBotDetail } from "../admin/botDetail";
import { cancelLotsStmt, loadLotBoard, resetBuildStmts } from "../admin/botLots";
import { Bot, Id, loadBotRatings } from "../admin/botRatings";
import { loadBotStats } from "../admin/botStats";
import { loadOverview } from "../admin/overview";
import { likePattern, parseBody, parseQuery, USER_ID_RE, userIdParam } from "../admin/parse";
import { ApiError } from "../errors";
import type { AppEnv } from "../types";
import { savedResult } from "../notation";
import { SESSION_TTL_MS } from "../session";
import { adminApiRoutes } from "./admin-api";
import { adminGameRoutes } from "./admin-games";

const PageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
/** Mốc thời gian lọc: epoch mili giây, tính cả hai đầu. */
const Time = z.coerce.number().int().min(0).max(8_640_000_000_000_000).optional();
const UsersQuery = PageQuery.extend({
  q: z.string().trim().max(100).default(""),
  status: z.enum(["all", "active", "banned"]).default("all"),
  sort: z.enum(["created", "active"]).default("created"),
  order: z.enum(["desc", "asc"]).default("desc"),
  createdFrom: Time,
  createdTo: Time,
  activeFrom: Time,
  activeTo: Time,
});
const AuditQuery = PageQuery.extend({
  targetId: z.string().regex(USER_ID_RE).optional(),
  actor: z.string().trim().max(320).optional(),
  action: z.string().regex(/^[a-z0-9._-]{1,40}$/).optional(),
  from: Time,
  to: Time,
});
const BanBody = z.object({ reason: z.string().trim().max(500).optional() });
const DeleteBody = z.strictObject({ confirm: z.string().max(200) });
/** Tối đa 10 tài khoản mỗi request. Id trùng bị từ chối để `confirm` luôn đúng bằng số tài khoản. */
const BulkIds = z
  .array(z.string().min(1).max(64))
  .min(1)
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length, "id bị trùng");
const BulkBanBody = BanBody.extend({ ids: BulkIds });
const BulkDeleteBody = z.strictObject({ ids: BulkIds, confirm: z.number().int() });

interface UserListRow {
  id: string;
  display_name: string;
  avatar_url: string | null;
  created_at: number;
  emails: string | null;
  games_count: number;
  verified_games_count: number;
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

/** Lần cuối của một ván người dùng `u` đã chơi: trận còn giữ, hoặc ván còn trong sổ kết quả. 0 nếu chưa có. */
const lastMatchSql = `max(
  COALESCE((SELECT MAX(m.updated_at) FROM game_master_match_seats ms JOIN game_master_matches m ON m.id = ms.match_id WHERE ms.user_id = u.id), 0),
  COALESCE((SELECT MAX(r.ended_at) FROM game_master_match_result_seats rs JOIN game_master_match_results r ON r.id = rs.result_id
            WHERE rs.user_id = u.id), 0)
)`;

/**
 * Lần hoạt động gần nhất ước lượng từ dữ liệu có sẵn (không ghi thêm mỗi request): lần đăng nhập, lần gia hạn phiên
 * (`expires_at - TTL`), ván ghi gần nhất, nước đi gần nhất trong ván với người.
 */
function lastActiveAt(r: Pick<UserListRow, "last_game_at" | "last_login_at" | "last_refresh_exp" | "last_match_at">): number | null {
  const candidates = [r.last_game_at, r.last_login_at, r.last_match_at, r.last_refresh_exp === null ? null : r.last_refresh_exp - SESSION_TTL_MS];
  const vals = candidates.filter((v): v is number => typeof v === "number");
  return vals.length ? Math.max(...vals) : null;
}

/**
 * Ván web tự lưu của người dùng `u` còn hạn (không tính tệp nhập). `now` là số nguyên do máy chủ lấy, ghép thẳng vào câu
 * SQL để không lệch thứ tự tham số `?`.
 */
const savedByUser = (now: number) => `game_master_archived_games a WHERE a.user_id = u.id AND a.source = 'play' AND a.expires_at > ${now}`;

/**
 * Cùng ước lượng như `lastActiveAt`, viết bằng SQL để lọc và sắp xếp trước khi phân trang; một tham số `?` là
 * SESSION_TTL_MS. `max` của SQLite trả NULL nếu có đối số NULL nên quy về 0 rồi đổi lại thành NULL.
 */
const lastActiveSql = (now: number) => `NULLIF(max(
  COALESCE((SELECT MAX(g.created_at) FROM game_master_games g WHERE g.created_by = u.id), 0),
  COALESCE((SELECT MAX(a.created_at) FROM ${savedByUser(now)}), 0),
  COALESCE((SELECT MAX(s.created_at) FROM game_master_sessions s WHERE s.user_id = u.id), 0),
  COALESCE((SELECT MAX(s.expires_at) FROM game_master_sessions s WHERE s.user_id = u.id) - ?, 0),
  ${lastMatchSql}
), 0)`;

/**
 * Số ván của người dùng `u`: ván trong sổ kết quả (giữ lâu dài) cộng ván còn trong lịch sử mà chưa có ở sổ (ván dở, ván
 * không khai ghế của mình), mỗi ván một lần theo (nguồn, mã). Dòng `games` đã bỏ nước đi của trận đã dọn thì sổ đã đếm.
 */
const gamesCountSql = (now: number) => `(SELECT COUNT(*) FROM (
  SELECT r.source, r.source_id FROM game_master_match_result_seats rs JOIN game_master_match_results r ON r.id = rs.result_id
    WHERE rs.user_id = u.id
  UNION SELECT CASE WHEN m.id IS NULL THEN 'record' ELSE 'match' END, COALESCE(m.id, g.id)
    FROM game_master_games g LEFT JOIN game_master_matches m ON m.game_pk = g.id
    WHERE (g.created_by = u.id OR (g.seats IS NOT NULL AND instr(g.seats, '"' || u.id || '"') > 0))
      AND NOT (g.moves = '[]' AND m.id IS NULL AND EXISTS (SELECT 1 FROM game_master_rating_events e WHERE e.game_pk = g.id))
  UNION SELECT 'archive', a.id FROM ${savedByUser(now)}
))`;

/** Trong đó số ván máy chủ chứng kiến từng nước; còn lại là ván trình duyệt tự gửi. */
const verifiedCountSql = `(SELECT COUNT(*) FROM game_master_match_result_seats rs JOIN game_master_match_results r
  ON r.id = rs.result_id WHERE rs.user_id = u.id AND r.verified = 1)`;
const userStatsSql = (now: number) => `
  (SELECT group_concat(o.email, ', ') FROM game_master_oauth_accounts o WHERE o.user_id = u.id AND o.email IS NOT NULL) AS emails,
  ${gamesCountSql(now)} AS games_count,
  ${verifiedCountSql} AS verified_games_count,
  NULLIF(max(
    COALESCE((SELECT MAX(g.created_at) FROM game_master_games g WHERE g.created_by = u.id), 0),
    COALESCE((SELECT MAX(a.created_at) FROM ${savedByUser(now)}), 0)
  ), 0) AS last_game_at,
  (SELECT MAX(s.created_at) FROM game_master_sessions s WHERE s.user_id = u.id) AS last_login_at,
  (SELECT MAX(s.expires_at) FROM game_master_sessions s WHERE s.user_id = u.id) AS last_refresh_exp,
  NULLIF(${lastMatchSql}, 0) AS last_match_at,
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
    verifiedGamesCount: r.verified_games_count,
    ratings: ratings.map(ratingDto),
    ban: r.banned_at === null ? null : { reason: r.ban_reason, at: r.banned_at, deletableAt: r.banned_at + BAN_DELETE_WAIT_MS },
  };
}

export const adminRoutes = new Hono<AdminEnv>();

adminRoutes.use("*", requireAdmin);
adminRoutes.route("/", adminApiRoutes);
adminRoutes.route("/", adminGameRoutes);

adminRoutes.get("/me", (c) => c.json({ admin: { userId: c.var.admin.userId, email: c.var.admin.email } }));

/** Hàng đợi đánh giá của Studio (mới nhất trước). Không kèm luật hay spec của người dùng. */
adminRoutes.get("/studio/jobs", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT j.id, j.title, j.status, j.error, j.attempts, j.worker, j.cells, j.created_at AS createdAt, j.finished_at AS finishedAt,
       j.user_id AS userId, u.display_name AS displayName
     FROM game_master_studio_jobs j JOIN game_master_users u ON u.id = j.user_id
     ORDER BY j.created_at DESC, j.id LIMIT 100`,
  ).all();
  return c.json({ jobs: results });
});

adminRoutes.get("/overview", async (c) => c.json(await loadOverview(c.env.DB, Date.now())));

adminRoutes.get("/observability", async (c) => c.json(await loadObservability(c.env.DB, Date.now())));

adminRoutes.get("/users", async (c) => {
  const { q, status, sort, order, createdFrom, createdTo, activeFrom, activeTo, page, pageSize } = parseQuery(UsersQuery, c.req.query());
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
  if (createdFrom !== undefined) {
    where.push("u.created_at >= ?");
    binds.push(createdFrom);
  }
  if (createdTo !== undefined) {
    where.push("u.created_at <= ?");
    binds.push(createdTo);
  }
  // Chỉ tính lần hoạt động cho mọi người dùng khi cần lọc hoặc sắp theo nó (mỗi người vài truy vấn con).
  const now = Date.now();
  const needActive = sort === "active" || activeFrom !== undefined || activeTo !== undefined;
  const baseSql = `SELECT u.id, u.created_at${needActive ? `, ${lastActiveSql(now)} AS last_active` : ""}
    FROM game_master_users u LEFT JOIN game_master_user_bans b ON b.user_id = u.id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
  const baseBinds: unknown[] = needActive ? [SESSION_TTL_MS, ...binds] : binds;
  // Người chưa có dấu hiệu hoạt động (NULL) không lọt vào khoảng lọc nào.
  const activeWhere: string[] = [];
  if (activeFrom !== undefined) {
    activeWhere.push("last_active >= ?");
    baseBinds.push(activeFrom);
  }
  if (activeTo !== undefined) {
    activeWhere.push("last_active <= ?");
    baseBinds.push(activeTo);
  }
  const filteredSql = `SELECT * FROM (${baseSql}) ${activeWhere.length ? `WHERE ${activeWhere.join(" AND ")}` : ""}`;
  // Tên cột và chiều sắp chỉ lấy từ hằng số ở đây, không ghép chuỗi người gọi gửi lên.
  const dir = order === "asc" ? "ASC" : "DESC";
  const orderSql = `${sort === "active" ? "last_active" : "created_at"} ${dir} NULLS LAST, id`;
  const db = c.env.DB;
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM (${filteredSql})`).bind(...baseBinds).first<{ n: number }>();
  const { results } = await db
    .prepare(
      `SELECT u.id, u.display_name, u.avatar_url, u.created_at, ${userStatsSql(now)}
       FROM (${filteredSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?) p
       JOIN game_master_users u ON u.id = p.id LEFT JOIN game_master_user_bans b ON b.user_id = u.id
       ORDER BY ${sort === "active" ? "p.last_active" : "p.created_at"} ${dir} NULLS LAST, p.id`,
    )
    .bind(...baseBinds, pageSize, (page - 1) * pageSize)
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
  const now = Date.now();
  const row = await db
    .prepare(`SELECT u.id, u.display_name, u.avatar_url, u.created_at, ${userStatsSql(now)}
              FROM game_master_users u LEFT JOIN game_master_user_bans b ON b.user_id = u.id WHERE u.id = ?`)
    .bind(id)
    .first<UserListRow>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  const [ratings, accounts, games, saved, matches, sessions, audit] = await db.batch([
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
        `SELECT id, game_id, players, seats, notation, created_at FROM game_master_archived_games
         WHERE user_id = ? AND source = 'play' AND expires_at > ? ORDER BY created_at DESC LIMIT 20`,
      )
      .bind(id, now),
    db
      .prepare(
        `SELECT m.id, m.game_id, m.status, m.players, m.updated_at, ms.seat FROM game_master_match_seats ms JOIN game_master_matches m ON m.id = ms.match_id
         WHERE ms.user_id = ? ORDER BY m.updated_at DESC LIMIT 10`,
      )
      .bind(id),
    db.prepare("SELECT COUNT(*) AS n FROM game_master_sessions WHERE user_id = ? AND expires_at > ?").bind(id, now),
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
  // Hai nguồn (không trùng ván): gộp rồi lấy 20 ván mới nhất. Ván lưu đã được engine phát lại khi ghi; đang dở thì
  // `result` là null.
  const recentGames = [
    ...(games!.results as { id: string; game_id: string; players: number; seats: string | null; result: string; verified: number; created_at: number }[]).map(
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
    ...(saved!.results as { id: string; game_id: string; players: number; seats: string | null; notation: string; created_at: number }[]).map((g) => ({
      id: g.id,
      gameId: g.game_id,
      players: g.players,
      seats: safeJson(g.seats),
      result: savedResult(g.notation, g.players),
      verified: true,
      createdAt: g.created_at,
    })),
  ]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 20);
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
    recentGames,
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

interface BanTarget {
  displayName: string;
  bannedAt: number | null;
  isAdmin: boolean;
}

/** Dữ liệu để kiểm trước khi khoá hoặc xoá; người không tồn tại thì không có trong Map. Hai truy vấn, bất kể số id. */
async function loadBanTargets(env: AppEnv["Bindings"], ids: string[]): Promise<Map<string, BanTarget>> {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.display_name, b.created_at AS banned_at FROM game_master_users u
     LEFT JOIN game_master_user_bans b ON b.user_id = u.id WHERE u.id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; display_name: string; banned_at: number | null }>();
  const admins = await adminUserIds(env, ids);
  return new Map(results.map((r) => [r.id, { displayName: r.display_name, bannedAt: r.banned_at, isAdmin: admins.has(r.id) }]));
}

const alreadyBanned = () => new ApiError(409, "already_banned", "Tài khoản đã bị khoá.");

/** Lý do không khoá được `id`, hoặc null. */
function banError(id: string, target: BanTarget | undefined, admin: AdminIdentity): ApiError | null {
  if (!target) return new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  if (id === admin.userId) return new ApiError(409, "cannot_ban_self", "Không thể tự khoá tài khoản của mình.");
  if (target.isAdmin) return new ApiError(409, "cannot_ban_admin", "Không thể khoá tài khoản admin; bỏ email khỏi ADMIN_EMAILS trước.");
  if (target.bannedAt !== null) return alreadyBanned();
  return null;
}

/** Lý do admin không xoá được `id`, hoặc null. */
function deleteError(id: string, target: BanTarget | undefined, admin: AdminIdentity, now: number): ApiError | null {
  if (!target) return new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  if (id === admin.userId) return new ApiError(409, "cannot_delete_self", "Không thể tự xoá tài khoản của mình.");
  if (target.isAdmin) return new ApiError(409, "cannot_delete_admin", "Không thể xoá tài khoản admin; bỏ email khỏi ADMIN_EMAILS trước.");
  if (target.bannedAt === null) return new ApiError(409, "not_banned", "Chỉ xoá được tài khoản đang bị khoá.");
  if (now < target.bannedAt + BAN_DELETE_WAIT_MS) return new ApiError(409, "ban_too_recent", "Chỉ xoá được tài khoản đã bị khoá đủ 30 ngày.");
  return null;
}

/** Khoá và huỷ mọi phiên của các tài khoản đã qua `banError`; trả về id vừa khoá (hai admin khoá cùng lúc thì chỉ một bên có). */
async function banUsers(db: D1Database, admin: AdminIdentity, ids: string[], reason: string | null) {
  const now = Date.now();
  const { results } = await db
    .prepare(
      `INSERT OR IGNORE INTO game_master_user_bans (user_id, reason, banned_by, created_at)
       SELECT u.id, ?2, ?3, ?4 FROM json_each(?1) v JOIN game_master_users u ON u.id = v.value RETURNING user_id`,
    )
    .bind(JSON.stringify(ids), reason, admin.userId, now)
    .all<{ user_id: string }>();
  const banned = new Set(results.map((r) => r.user_id));
  if (!banned.size) return { banned, revokedSessions: 0 };
  const bannedIds = JSON.stringify([...banned]);
  const [, del] = await db.batch([
    db
      .prepare(
        `INSERT INTO game_master_admin_audit (admin_user_id, admin_email, action, target_type, target_id, details, created_at)
         SELECT ?2, ?3, 'user.ban', 'user', value, ?4, ?5 FROM json_each(?1)`,
      )
      .bind(bannedIds, admin.userId, admin.email, JSON.stringify({ reason }), now),
    db.prepare("DELETE FROM game_master_sessions WHERE user_id IN (SELECT value FROM json_each(?))").bind(bannedIds),
  ]);
  return { banned, revokedSessions: del!.meta.changes ?? 0 };
}

/**
 * Chạy một thao tác hàng loạt: `check` từng tài khoản như thao tác đơn, `apply` những tài khoản hợp lệ một lượt và trả về
 * id đã xong; tài khoản đổi trạng thái giữa chừng nhận mã `lost`. Lỗi của một tài khoản không chặn tài khoản khác.
 */
async function runBulk(ids: string[], check: (id: string) => ApiError | null, apply: (ids: string[]) => Promise<Set<string>>, lost: string) {
  const errors = new Map(ids.map((id) => [id, check(id)?.code]));
  const valid = ids.filter((id) => errors.get(id) === undefined);
  const done = valid.length ? await apply(valid) : new Set<string>();
  return ids.map((id) => (done.has(id) ? { id, ok: true } : { id, ok: false, error: errors.get(id) ?? lost }));
}

adminRoutes.post("/users/bulk-ban", async (c) => {
  const { ids, reason } = await parseBody(c.req.raw, BulkBanBody);
  const admin = c.var.admin;
  const targets = await loadBanTargets(c.env, ids);
  const results = await runBulk(
    ids,
    (id) => banError(id, targets.get(id), admin),
    async (valid) => (await banUsers(c.env.DB, admin, valid, reason || null)).banned,
    "already_banned",
  );
  return c.json({ results });
});

/** `confirm` là số tài khoản sẽ xoá, phải bằng `ids.length`. */
adminRoutes.post("/users/bulk-delete", async (c) => {
  const { ids, confirm } = await parseBody(c.req.raw, BulkDeleteBody);
  if (confirm !== ids.length) throw new ApiError(422, "confirm_mismatch", "Số tài khoản xác nhận không khớp.");
  const admin = c.var.admin;
  const targets = await loadBanTargets(c.env, ids);
  const now = Date.now();
  const results = await runBulk(
    ids,
    (id) => deleteError(id, targets.get(id), admin, now),
    (valid) => deleteAccounts(c.env.DB, valid, admin),
    "account_changed",
  );
  return c.json({ results });
});

adminRoutes.post("/users/:id/ban", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const { reason } = await parseBody(c.req.raw, BanBody);
  const admin = c.var.admin;
  const error = banError(id, (await loadBanTargets(c.env, [id])).get(id), admin);
  if (error) throw error;
  const { banned, revokedSessions } = await banUsers(c.env.DB, admin, [id], reason || null);
  if (!banned.has(id)) throw alreadyBanned();
  return c.json({ ok: true, revokedSessions });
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

/**
 * Xoá hẳn một tài khoản: chỉ khi đã bị khoá đủ 30 ngày, không phải admin hay chính mình; `confirm` là tên hiển thị của
 * người đó.
 */
adminRoutes.delete("/users/:id", async (c) => {
  const id = userIdParam(c.req.param("id"));
  const { confirm } = await parseBody(c.req.raw, DeleteBody);
  const admin = c.var.admin;
  const target = (await loadBanTargets(c.env, [id])).get(id);
  const error = deleteError(id, target, admin, Date.now());
  if (error) throw error;
  if (!confirmsName(confirm, target!.displayName)) throw new ApiError(422, "confirm_mismatch", "Tên xác nhận không khớp.");
  await deleteAccount(c.env.DB, id, admin);
  return c.json({ ok: true });
});

adminRoutes.get("/audit", async (c) => {
  const { page, pageSize, targetId, actor, action, from, to } = parseQuery(AuditQuery, c.req.query());
  const db = c.env.DB;
  const conds: [string, string | number | undefined][] = [
    ["a.target_id = ?", targetId],
    ["a.admin_email = ?", actor?.toLowerCase() || undefined],
    ["a.action = ?", action],
    ["a.created_at >= ?", from],
    ["a.created_at <= ?", to],
  ];
  const used = conds.filter(([, value]) => value !== undefined);
  const where = used.length ? `WHERE ${used.map(([sql]) => sql).join(" AND ")}` : "";
  const binds = used.map(([, value]) => value);
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM game_master_admin_audit a ${where}`).bind(...binds).first<{ n: number }>();
  const { results } = await db
    .prepare(
      `SELECT a.id, a.admin_email, a.action, a.target_type, a.target_id, a.details, a.created_at, u.display_name AS target_name
       FROM game_master_admin_audit a LEFT JOIN game_master_users u ON a.target_type = 'user' AND u.id = a.target_id
       ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...binds, pageSize, (page - 1) * pageSize)
    .all<{ id: number; admin_email: string; action: string; target_type: string | null; target_id: string | null; details: string | null; created_at: number; target_name: string | null }>();
  // Giá trị có trong nhật ký (không phụ thuộc bộ lọc đang chọn), để trang quản trị dựng danh sách chọn.
  const [actors, actions] = await db.batch<{ v: string }>([
    db.prepare("SELECT DISTINCT admin_email AS v FROM game_master_admin_audit ORDER BY v"),
    db.prepare("SELECT DISTINCT action AS v FROM game_master_admin_audit ORDER BY v"),
  ]);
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
    actors: actors!.results.map((r) => r.v),
    actions: actions!.results.map((r) => r.v),
  });
});

adminRoutes.get("/bots", async (c) => {
  const db = c.env.DB;
  const [{ config, updatedAt }, { stats, sampled, unverified }, ratings, api] = await Promise.all([loadBotConfig(db), loadBotStats(db), loadBotRatings(db, c.env.BOT_DATA), loadApiBotConfig(db)]);
  const bots = Object.fromEntries(API_BOT_GAME_IDS.map((id) => [id, apiBots(id)]));
  return c.json({ config, updatedAt, defaults: defaultBotConfig(), stats, sampledGames: sampled, unverifiedGames: unverified, ratings, api: { ...api, defaults: defaultApiBotConfig(), bots, maxCpuMs: API_BOT_CPU_MS } });
});

adminRoutes.put("/bots/api", async (c) => {
  const config = await parseBody(c.req.raw, ApiBotConfigSchema);
  const admin = c.var.admin;
  const db = c.env.DB;
  const now = Date.now();
  await db.batch([saveApiBotConfigStmt(db, config, admin.userId, now), auditStmt(db, admin, "bots.api.update", { type: "config", id: "api-bots" }, config, now)]);
  return c.json({ config, updatedAt: now });
});

adminRoutes.put("/bots", async (c) => {
  const config = await parseBody(c.req.raw, BotConfigSchema);
  const admin = c.var.admin;
  const db = c.env.DB;
  const now = Date.now();
  await db.batch([saveBotConfigStmt(db, config, admin.userId, now), auditStmt(db, admin, "bots.update", { type: "config", id: "bots" }, config, now)]);
  return c.json({ config, updatedAt: now });
});

const BotDetailQuery = z.object({ scale: Id, bot: Bot });

adminRoutes.get("/bot-detail", async (c) => {
  const { scale, bot } = parseQuery(BotDetailQuery, c.req.query());
  return c.json(await loadBotDetail(c.env.DB, scale, bot));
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
    ...resetBuildStmts(db),
    auditStmt(db, c.var.admin, "bots.lots.reset-build", { type: "config", id: "bot-lots" }, {}, now),
  ]);
  return c.json({ cancelled: cancel!.meta.changes });
});

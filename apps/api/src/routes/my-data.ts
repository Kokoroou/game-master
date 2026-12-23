/**
 * Phiên đăng nhập và dữ liệu của người đang đăng nhập; gắn dưới `/api/me` qua `accountRoutes`.
 *
 * - `GET    /api/me/stats`         thống kê của tôi, đọc từ sổ kết quả đấu
 * - `GET    /api/me/sessions`      phiên còn hạn của tôi: `{ id, createdAt, expiresAt, current }`
 * - `DELETE /api/me/sessions/:id`  đăng xuất một phiên khác
 * - `DELETE /api/me/sessions`      đăng xuất mọi phiên khác
 * - `POST   /api/me/export`        tải dữ liệu của tôi (tệp JSON). POST để qua kiểm Origin và giới hạn tần suất.
 *
 * `id` của phiên là mã ngẫu nhiên riêng (`public_id`); token và mã băm của nó (khoá chính) không bao giờ rời máy chủ.
 * Mọi câu lệnh lọc theo `user_id` của người gọi.
 */
import { Hono } from "hono";
import { ApiError } from "../errors";
import { RETENTION_MS } from "../results";
import { requireUser } from "../session";
import type { AppEnv } from "../types";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Trần số ván tự ghi và ván người với người trong một tệp (mới nhất trước), để Worker không quá tải. */
export const EXPORT_MAX_ITEMS = 500;

export const myDataRoutes = new Hono<AppEnv>();

myDataRoutes.get("/sessions", async (c) => {
  const user = requireUser(c);
  const db = c.env.DB;
  const [, read] = await db.batch<{ id: string; created_at: number; expires_at: number; current: number }>([
    db.prepare("UPDATE game_master_sessions SET public_id = lower(hex(randomblob(16))) WHERE user_id = ? AND public_id IS NULL").bind(user.id),
    db
      .prepare(
        `SELECT public_id AS id, created_at, expires_at, id = ?1 AS current FROM game_master_sessions
         WHERE user_id = ?2 AND expires_at > ?3 ORDER BY current DESC, created_at DESC, public_id`,
      )
      .bind(user.sessionId, user.id, Date.now()),
  ]);
  return c.json({
    sessions: (read?.results ?? []).map((s) => ({ id: s.id, createdAt: s.created_at, expiresAt: s.expires_at, current: s.current === 1 })),
  });
});

myDataRoutes.delete("/sessions", async (c) => {
  const user = requireUser(c);
  const { meta } = await c.env.DB.prepare("DELETE FROM game_master_sessions WHERE user_id = ? AND id <> ?")
    .bind(user.id, user.sessionId)
    .run();
  return c.json({ signedOut: meta.changes });
});

myDataRoutes.delete("/sessions/:id", async (c) => {
  const user = requireUser(c);
  const row = await c.env.DB.prepare("SELECT id FROM game_master_sessions WHERE public_id = ? AND user_id = ?")
    .bind(c.req.param("id"), user.id)
    .first<{ id: string }>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy phiên đăng nhập.");
  if (row.id === user.sessionId) throw new ApiError(409, "current_session", "Đây là phiên đang dùng; hãy dùng nút Đăng xuất.");
  await c.env.DB.prepare("DELETE FROM game_master_sessions WHERE id = ? AND user_id = ?").bind(row.id, user.id).run();
  return c.body(null, 204);
});

/**
 * Thống kê của tôi, đọc từ sổ kết quả nên không mất khi lịch sử ván hết hạn. Chỉ ván đã xong có ghế của tôi. Với bot: mọi
 * ghế khác là bot; thắng = đứng hạng cao hơn hẳn mọi bot, hoà = đồng hạng nhất, thua = có bot xếp trên.
 */
myDataRoutes.get("/stats", async (c) => {
  const user = requireUser(c);
  const other = "SELECT 1 FROM game_master_match_result_seats o WHERE o.result_id = s.result_id AND o.seat <> s.seat";
  const { results } = await c.env.DB.prepare(
    `SELECT game_id, COUNT(*) AS games, SUM(verified) AS verified,
       COALESCE(SUM(bots AND NOT behind AND NOT tied), 0) AS wins, COALESCE(SUM(bots AND behind), 0) AS losses,
       COALESCE(SUM(bots AND NOT behind AND tied), 0) AS draws
     FROM (
       SELECT r.game_id, r.verified,
         EXISTS (${other}) AND NOT EXISTS (${other} AND o.kind <> 'bot') AS bots,
         EXISTS (${other} AND o.place < s.place) AS behind,
         EXISTS (${other} AND o.place = s.place) AS tied
       FROM game_master_match_result_seats s JOIN game_master_match_results r ON r.id = s.result_id
       WHERE s.user_id = ?
     ) GROUP BY game_id ORDER BY games DESC, game_id`,
  )
    .bind(user.id)
    .all<{ game_id: string; games: number; verified: number; wins: number; losses: number; draws: number }>();
  const total = (key: "games" | "verified" | "wins" | "losses" | "draws") => results.reduce((sum, r) => sum + r[key], 0);
  return c.json({
    games: total("games"),
    verifiedGames: total("verified"),
    vsBot: { wins: total("wins"), losses: total("losses"), draws: total("draws") },
    byGame: results.map((r) => ({ gameId: r.game_id, games: r.games, wins: r.wins, losses: r.losses, draws: r.draws })),
  });
});

type Row = Record<string, string | number | null>;
type Seat = { userId: string | null; botLevel: number | null };

const json = (raw: string | number | null | undefined): unknown => (typeof raw === "string" ? (JSON.parse(raw) as unknown) : null);

/** Ghế không kèm id người dùng: chỉ cho biết ghế nào là của người tải. */
function seats(raw: string | number | null | undefined, userId: string) {
  const list = json(raw) as Seat[] | null;
  return list?.map((s) => ({ you: s.userId === userId, botLevel: s.botLevel })) ?? null;
}

myDataRoutes.post("/export", async (c) => {
  const user = requireUser(c);
  const me = user.id;
  const db = c.env.DB;
  const now = Date.now();
  // Liệt kê từng cột: không dùng `SELECT *` để cột bí mật (mã băm, seed, mã mời, state) không lọt ra tệp.
  const results = await db.batch<Row>([
    db.prepare("SELECT created_at FROM game_master_users WHERE id = ?").bind(me),
    db.prepare("SELECT provider, provider_user_id, email, email_verified, created_at FROM game_master_oauth_accounts WHERE user_id = ? ORDER BY provider").bind(me),
    db
      .prepare("SELECT created_at, expires_at, id = ?1 AS current FROM game_master_sessions WHERE user_id = ?2 AND expires_at > ?3 ORDER BY created_at DESC")
      .bind(user.sessionId, me, now),
    db.prepare("SELECT game_id, mu, sigma, games_played, algorithm, updated_at FROM game_master_ratings WHERE user_id = ? ORDER BY game_id").bind(me),
    db
      .prepare(
        `SELECT id, game_id, variant, players, seats, winner, move_count, notation, favorite, source, created_at, expires_at
         FROM game_master_archived_games WHERE user_id = ? ORDER BY created_at DESC, id`,
      )
      .bind(me),
    // Ván tự ghi của tôi; ván sinh từ trận người với người đã nằm ở `matches`.
    db
      .prepare(
        `SELECT id, game_id, spec_hash, seed, players, moves, result, ranked, verified, seats, variant, created_at FROM game_master_games
         WHERE created_by = ?1 AND id NOT IN (SELECT game_pk FROM game_master_matches WHERE game_pk IS NOT NULL)
           AND created_at > ?3
         ORDER BY created_at DESC, id LIMIT ?2`,
      )
      .bind(me, EXPORT_MAX_ITEMS + 1, now - RETENTION_MS),
    db
      .prepare(
        `SELECT m.id, m.game_id, m.variant, m.players, m.status, m.moves, m.move_count, m.result, m.created_by, m.created_at,
           m.updated_at, m.finished_at, m.move_times, s.seat, s.joined_at
         FROM game_master_match_seats s JOIN game_master_matches m ON m.id = s.match_id
         WHERE s.user_id = ?1 ORDER BY m.updated_at DESC, m.id LIMIT ?2`,
      )
      .bind(me, EXPORT_MAX_ITEMS + 1),
    db.prepare("SELECT id, name, hint, created_at FROM game_master_api_keys WHERE user_id = ? ORDER BY created_at DESC, id").bind(me),
    db.prepare("SELECT day, calls, credits FROM game_master_api_usage WHERE user_id = ? ORDER BY day DESC").bind(me),
    // Sổ kết quả (giữ lâu dài): chỉ ghế của chính người tải.
    db
      .prepare(
        `SELECT r.game_id, r.variant, r.players, r.verified, r.move_count, r.ended_at, s.seat, s.place,
           s.move_count AS seat_moves, s.think_ms
         FROM game_master_match_result_seats s JOIN game_master_match_results r ON r.id = s.result_id
         WHERE s.user_id = ?1 ORDER BY r.ended_at DESC, r.id DESC LIMIT ?2`,
      )
      .bind(me, EXPORT_MAX_ITEMS + 1),
    db
      .prepare(
        `SELECT id, title, rules, mode, base_game, status, spec, created_at, updated_at, expires_at
         FROM game_master_studio_drafts WHERE user_id = ? ORDER BY created_at DESC, id`,
      )
      .bind(me),
    db
      .prepare(
        `SELECT id, title, status, spec, report, error, created_at, finished_at, expires_at
         FROM game_master_studio_jobs WHERE user_id = ? ORDER BY created_at DESC, id LIMIT ?`,
      )
      .bind(me, EXPORT_MAX_ITEMS),
    db.prepare("SELECT day, used FROM game_master_studio_credits WHERE user_id = ? ORDER BY day DESC").bind(me),
  ]);
  const [account = [], providers = [], sessions = [], ratings = [], saved = [], games = [], matches = [], keys = [], usage = [], history = [], drafts = [], jobs = [], credits = []] =
    results.map((r) => r.results);
  const truncated = [
    ...(games.length > EXPORT_MAX_ITEMS ? ["recordedGames"] : []),
    ...(matches.length > EXPORT_MAX_ITEMS ? ["matches"] : []),
    ...(history.length > EXPORT_MAX_ITEMS ? ["results"] : []),
  ];
  const date = new Date(now).toISOString().slice(0, 10);
  c.header("Content-Disposition", `attachment; filename="game-master-data-${date}.json"`);
  return c.json({
    exportedAt: now,
    profile: { id: me, displayName: user.displayName, handle: user.handle, avatarUrl: user.avatarUrl, createdAt: account[0]?.["created_at"] ?? null },
    linkedProviders: providers.map((p) => ({
      provider: p["provider"],
      providerUserId: p["provider_user_id"],
      email: p["email"],
      emailVerified: p["email_verified"] === 1,
      createdAt: p["created_at"],
    })),
    sessions: sessions.map((s) => ({ createdAt: s["created_at"], expiresAt: s["expires_at"], current: s["current"] === 1 })),
    ratings: ratings.map((r) => ({
      gameId: r["game_id"],
      mu: r["mu"],
      sigma: r["sigma"],
      gamesPlayed: r["games_played"],
      algorithm: r["algorithm"],
      updatedAt: r["updated_at"],
    })),
    savedGames: saved.map((g) => ({
      id: g["id"],
      gameId: g["game_id"],
      variant: json(g["variant"]),
      players: g["players"],
      seats: seats(g["seats"], me),
      winner: g["winner"],
      moveCount: g["move_count"],
      notation: g["notation"],
      favorite: g["favorite"] === 1,
      source: g["source"],
      createdAt: g["created_at"],
      expiresAt: g["expires_at"],
    })),
    recordedGames: games.slice(0, EXPORT_MAX_ITEMS).map((g) => ({
      id: g["id"],
      gameId: g["game_id"],
      specHash: g["spec_hash"],
      seed: g["seed"],
      players: g["players"],
      variant: json(g["variant"]),
      moves: json(g["moves"]),
      result: json(g["result"]),
      ranked: g["ranked"] === 1,
      verified: g["verified"] === 1,
      seats: seats(g["seats"], me),
      createdAt: g["created_at"],
    })),
    matches: matches.slice(0, EXPORT_MAX_ITEMS).map((m) => ({
      id: m["id"],
      gameId: m["game_id"],
      variant: json(m["variant"]),
      players: m["players"],
      status: m["status"],
      yourSeat: m["seat"],
      createdByYou: m["created_by"] === me,
      moves: json(m["moves"]),
      moveCount: m["move_count"],
      // Thời điểm từng nước, song song với `moves`; null với trận đi trước khi máy chủ ghi.
      moveTimes: (json(m["move_times"]) as [number, ...unknown[]][] | null)?.map(([at]) => at) ?? null,
      result: json(m["result"]),
      joinedAt: m["joined_at"],
      createdAt: m["created_at"],
      updatedAt: m["updated_at"],
      finishedAt: m["finished_at"],
    })),
    results: history.slice(0, EXPORT_MAX_ITEMS).map((r) => ({
      gameId: r["game_id"],
      variant: json(r["variant"]),
      players: r["players"],
      verified: r["verified"] === 1,
      moveCount: r["move_count"],
      endedAt: r["ended_at"],
      yourSeat: r["seat"],
      yourPlace: r["place"],
      yourMoveCount: r["seat_moves"],
      yourThinkMs: r["think_ms"],
    })),
    apiKeys: keys.map((k) => ({ id: k["id"], name: k["name"], hint: k["hint"], createdAt: k["created_at"] })),
    apiUsage: usage.map((u) => ({ date: new Date(Number(u["day"]) * DAY_MS).toISOString().slice(0, 10), calls: u["calls"], credits: u["credits"] })),
    studioDrafts: drafts.map((d) => ({
      id: d["id"],
      title: d["title"],
      rules: d["rules"],
      mode: d["mode"],
      baseGame: d["base_game"],
      status: d["status"],
      spec: d["spec"],
      createdAt: d["created_at"],
      updatedAt: d["updated_at"],
      expiresAt: d["expires_at"],
    })),
    studioJobs: jobs.map((j) => ({
      id: j["id"],
      title: j["title"],
      status: j["status"],
      spec: json(j["spec"]),
      report: json(j["report"]),
      error: j["error"],
      createdAt: j["created_at"],
      finishedAt: j["finished_at"],
      expiresAt: j["expires_at"],
    })),
    studioCredits: credits.map((r) => ({ date: new Date(Number(r["day"]) * DAY_MS).toISOString().slice(0, 10), used: r["used"] })),
    truncated,
  });
});

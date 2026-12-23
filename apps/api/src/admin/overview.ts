/**
 * Số liệu tổng quan của trang quản trị, chỉ đọc từ dữ liệu đã có (không ghi thêm gì cho mỗi request). Mọi mốc tính theo
 * ngày UTC như bộ đếm API; "7 ngày" là hôm nay và 6 ngày trước.
 *
 * Giới hạn của dữ liệu:
 * - Người đang hoạt động là cận dưới: phiên chỉ gia hạn mỗi 5 ngày và mất khi đăng xuất, ván lưu chỉ còn 7 ngày. Nước đi
 *   trong ván trực tuyến không ghi người đi, nên chỉ tính lúc ngồi vào ghế.
 * - Số ván đọc từ sổ kết quả nên không giảm khi lịch sử ván hết hạn hay bị xoá; ván web dở dang không được đếm, và trận
 *   trực tuyến bỏ dở đã dọn cũng vậy.
 */
import { SESSION_TTL_MS } from "../session";
import { DAILY_CALLS, DAILY_CREDITS, DAY_MS } from "../v1/core/limits";
import { loadUsageDays } from "./apiUsage";

/** Trần số dòng theo game trả về; nhiều hơn số game máy chủ nhận. */
const MAX_GAMES = 200;

export interface GameCounts {
  gameId: string;
  /** Ván đã xong do trình duyệt tự gửi (chưa xác thực), đếm theo sổ kết quả. */
  saved: { today: number; week: number; month: number };
  online: { week: number; month: number };
}

async function userCounts(db: D1Database, since: { today: number; week: number; month: number }, now: number) {
  const created = await db
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(created_at >= ?1), 0) AS today, COALESCE(SUM(created_at >= ?2), 0) AS week,
         COALESCE(SUM(created_at >= ?3), 0) AS month
       FROM game_master_users`,
    )
    .bind(since.today, since.week, since.month)
    .first<{ total: number; today: number; week: number; month: number }>();
  // ?1 đầu cửa sổ 7 ngày, ?2 đầu hôm nay, ?3 hạn phiên, ?4 bây giờ, ?5 số ms một ngày.
  const active = await db
    .prepare(
      `SELECT COUNT(DISTINCT uid) AS week, COUNT(DISTINCT CASE WHEN at >= ?2 THEN uid END) AS today FROM (
         SELECT * FROM (
           SELECT user_id AS uid, created_at AS at FROM game_master_sessions WHERE created_at >= ?1
           UNION ALL SELECT user_id, expires_at - ?3 FROM game_master_sessions WHERE expires_at >= ?1 + ?3
           UNION ALL SELECT user_id, day * ?5 FROM game_master_api_usage WHERE day * ?5 >= ?1
         )
         UNION ALL SELECT * FROM (
           SELECT user_id AS uid, created_at AS at FROM game_master_archived_games WHERE created_at >= ?1 AND expires_at > ?4
           UNION ALL SELECT created_by, created_at FROM game_master_games g WHERE created_at >= ?1
             AND NOT EXISTS (SELECT 1 FROM game_master_matches m WHERE m.game_pk = g.id)
           UNION ALL SELECT user_id, joined_at FROM game_master_match_seats WHERE joined_at >= ?1
         )
       )`,
    )
    .bind(since.week, since.today, SESSION_TTL_MS, now, DAY_MS)
    .first<{ week: number; today: number }>();
  return {
    total: created?.total ?? 0,
    new: { today: created?.today ?? 0, week: created?.week ?? 0, month: created?.month ?? 0 },
    active: { today: active?.today ?? 0, week: active?.week ?? 0 },
  };
}

/** Ván web đã xong (chưa xác thực) và trận trực tuyến đã bắt đầu, xếp theo số ván web 7 ngày. */
async function gameCounts(db: D1Database, since: { today: number; week: number; month: number }): Promise<GameCounts[]> {
  const saved = await db
    .prepare(
      `SELECT game_id, SUM(ended_at >= ?1) AS today, SUM(ended_at >= ?2) AS week, COUNT(*) AS month FROM game_master_match_results
       WHERE source IN ('archive', 'record') AND ended_at >= ?3 GROUP BY game_id LIMIT ?4`,
    )
    .bind(since.today, since.week, since.month, MAX_GAMES)
    .all<{ game_id: string; today: number; week: number; month: number }>();
  const online = await db
    .prepare(
      // Trận đã dọn (quá 7 ngày) đếm theo sổ kết quả; trận bỏ dở đã dọn không còn được đếm.
      `SELECT game_id, SUM(at >= ?1) AS week, COUNT(*) AS month FROM (
         SELECT game_id, created_at AS at FROM game_master_matches WHERE status <> 'waiting' AND created_at >= ?2
         UNION ALL SELECT game_id, started_at FROM game_master_match_results r WHERE source = 'match' AND started_at >= ?2
           AND NOT EXISTS (SELECT 1 FROM game_master_matches m WHERE m.id = r.source_id)
       ) GROUP BY game_id LIMIT ?3`,
    )
    .bind(since.week, since.month, MAX_GAMES)
    .all<{ game_id: string; week: number; month: number }>();
  const byGame = new Map<string, GameCounts>();
  const row = (gameId: string) => {
    let found = byGame.get(gameId);
    if (!found) byGame.set(gameId, (found = { gameId, saved: { today: 0, week: 0, month: 0 }, online: { week: 0, month: 0 } }));
    return found;
  };
  for (const r of saved.results) row(r.game_id).saved = { today: r.today, week: r.week, month: r.month };
  for (const r of online.results) row(r.game_id).online = { week: r.week, month: r.month };
  return [...byGame.values()].sort(
    (a, b) => b.saved.week - a.saved.week || b.saved.month - a.saved.month || b.online.month - a.online.month || a.gameId.localeCompare(b.gameId),
  );
}

/** Tài khoản đã dùng API hôm nay, đã tới 80% một hạn mức mà chưa hết, và đã hết ít nhất một hạn mức. */
async function quotaCounts(db: D1Database, today: number) {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS used,
         COALESCE(SUM(calls >= max_calls OR credits >= max_credits), 0) AS exhausted,
         COALESCE(SUM(calls < max_calls AND credits < max_credits AND (calls * 5 >= max_calls * 4 OR credits * 5 >= max_credits * 4)), 0) AS near
       FROM (
         SELECT d.calls, d.credits, COALESCE(q.daily_calls, ?1) AS max_calls, COALESCE(q.daily_credits, ?2) AS max_credits
         FROM game_master_api_usage d LEFT JOIN game_master_api_quotas q ON q.user_id = d.user_id
         WHERE d.day = ?3
       )`,
    )
    .bind(DAILY_CALLS, DAILY_CREDITS, today)
    .first<{ used: number; near: number; exhausted: number }>();
  return { used: row?.used ?? 0, near: row?.near ?? 0, exhausted: row?.exhausted ?? 0 };
}

export async function loadOverview(db: D1Database, now: number) {
  const today = Math.floor(now / DAY_MS);
  const since = { today: today * DAY_MS, week: (today - 6) * DAY_MS, month: (today - 29) * DAY_MS };
  const openSessions = await db
    .prepare("SELECT COUNT(*) AS n FROM game_master_api_sessions WHERE expires_at > ?")
    .bind(now)
    .first<{ n: number }>();
  return {
    since,
    users: await userCounts(db, since, now),
    games: await gameCounts(db, since),
    api: { days: await loadUsageDays(db, null, today), openSessions: openSessions?.n ?? 0 },
    quota: await quotaCounts(db, today),
  };
}

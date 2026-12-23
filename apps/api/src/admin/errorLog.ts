/**
 * Sổ đếm lỗi máy chủ trong D1 và số liệu quan sát của trang quản trị.
 *
 * Chỉ ghi: ngày UTC, nguồn, mẫu đường dẫn khai trong mã, mã lỗi, mã HTTP, số lần, lần cuối. Không ghi thông báo lỗi,
 * stack, body, header, query hay đường dẫn thật. Một ngày tối đa `MAX_KEYS_PER_DAY` dòng và mỗi dòng đếm tới `MAX_COUNT`
 * (quá trần thì lệnh ghi không đổi dòng nào), nên tối đa 10.000 lần ghi mỗi ngày.
 *
 * Giới hạn: khi chính D1 không ghi được thì lỗi không vào sổ (chỉ còn trong log Worker), và các lỗi Cloudflare trả ra
 * trước khi mã chạy xong (vượt CPU, bộ nhớ) không đi qua đây.
 */
import { DAY_MS } from "../v1/core/limits";

export const ERROR_KEEP_DAYS = 30;
export const MAX_KEYS_PER_DAY = 100;
export const MAX_COUNT = 100;
const MAX_ROWS = 50;

export interface ServerError {
  source: "http" | "cron";
  route: string;
  code: string;
  /** 0 khi không có phản hồi HTTP (cron). */
  status: number;
}

/** Nhóm lỗi không mang dữ liệu: `d1_error` hoặc tên lớp lỗi. */
export function errorCode(error: unknown): string {
  if (!(error instanceof Error)) return "Error";
  if (error.message.startsWith("D1_")) return "d1_error";
  return /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name) ? error.name : "Error";
}

/** Không bao giờ ném: việc ghi sổ không được làm hỏng phản hồi lỗi hay cron. */
export async function recordError(db: D1Database, e: ServerError, now = Date.now()): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO game_master_error_counts (day, source, route, code, status, count, last_at)
         SELECT ?1, ?2, ?3, ?4, ?5, 1, ?6
         WHERE EXISTS (SELECT 1 FROM game_master_error_counts WHERE day = ?1 AND source = ?2 AND route = ?3 AND code = ?4)
           OR (SELECT COUNT(*) FROM game_master_error_counts WHERE day = ?1) < ?7
         ON CONFLICT (day, source, route, code) DO UPDATE SET count = count + 1, status = excluded.status, last_at = excluded.last_at
         WHERE count < ?8`,
      )
      .bind(Math.floor(now / DAY_MS), e.source, e.route, e.code, e.status, now, MAX_KEYS_PER_DAY, MAX_COUNT)
      .run();
  } catch (err) {
    console.error("recordError failed", err);
  }
}

export async function purgeErrors(db: D1Database, now = Date.now()): Promise<number> {
  const res = await db
    .prepare("DELETE FROM game_master_error_counts WHERE day <= ?")
    .bind(Math.floor(now / DAY_MS) - ERROR_KEEP_DAYS)
    .run();
  return res.meta.changes;
}

export async function loadObservability(db: D1Database, now: number) {
  const today = Math.floor(now / DAY_MS);
  const oldest = today - ERROR_KEEP_DAYS + 1;
  const totals = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN day = ?1 THEN count END), 0) AS today,
         COALESCE(SUM(CASE WHEN day > ?1 - 7 THEN count END), 0) AS week, COALESCE(SUM(count), 0) AS month,
         COALESCE(MAX(count >= ?3), 0) AS capped, COUNT(*) AS n
       FROM game_master_error_counts WHERE day >= ?2`,
    )
    .bind(today, oldest, MAX_COUNT)
    .all<{ today: number; week: number; month: number; capped: number; n: number }>();
  const full = await db
    .prepare("SELECT 1 FROM game_master_error_counts WHERE day >= ? GROUP BY day HAVING COUNT(*) >= ? LIMIT 1")
    .bind(oldest, MAX_KEYS_PER_DAY)
    .first();
  const { results } = await db
    .prepare(
      `SELECT day, source, route, code, status, count, last_at FROM game_master_error_counts
       WHERE day >= ? ORDER BY day DESC, count DESC, last_at DESC LIMIT ?`,
    )
    .bind(oldest, MAX_ROWS)
    .all<{ day: number; source: ServerError["source"]; route: string; code: string; status: number; count: number; last_at: number }>();
  const sum = totals.results[0]!;
  return {
    keepDays: ERROR_KEEP_DAYS,
    errors: {
      today: sum.today,
      week: sum.week,
      month: sum.month,
      /** Có dòng hoặc ngày chạm trần: các tổng chỉ là số tối thiểu. */
      atLeast: sum.capped === 1 || full !== null,
      rows: results.map((r) => ({
        date: new Date(r.day * DAY_MS).toISOString().slice(0, 10),
        source: r.source,
        route: r.route,
        code: r.code,
        status: r.status,
        count: r.count,
        capped: r.count >= MAX_COUNT,
        lastAt: r.last_at,
      })),
      totalRows: sum.n,
    },
    /** Dung lượng cả database D1 đang gắn, do D1 báo kèm truy vấn; `null` khi D1 không báo. */
    databaseBytes: totals.meta.size_after || null,
  };
}

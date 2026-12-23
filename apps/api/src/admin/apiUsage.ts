/** Mức dùng theo ngày UTC từ bộ đếm `api_usage`. */
import { DAY_MS, USAGE_KEEP_DAYS } from "../v1/core/limits";

export interface UsageDay {
  date: string;
  calls: number;
  credits: number;
}

/** Vài ngày gần nhất của một tài khoản, hoặc cả hệ thống khi `userId` là `null`. Hôm nay đứng đầu. */
export async function loadUsageDays(db: D1Database, userId: string | null, today: number): Promise<UsageDay[]> {
  const since = today - USAGE_KEEP_DAYS;
  const stmt =
    userId === null
      ? db.prepare("SELECT day, SUM(calls) AS calls, SUM(credits) AS credits FROM game_master_api_usage WHERE day > ? GROUP BY day").bind(since)
      : db.prepare("SELECT day, calls, credits FROM game_master_api_usage WHERE user_id = ? AND day > ?").bind(userId, since);
  const { results } = await stmt.all<{ day: number; calls: number; credits: number }>();
  const byDay = new Map(results.map((r) => [r.day, r]));
  // Ngày không có dòng nào là ngày không dùng.
  return Array.from({ length: USAGE_KEEP_DAYS }, (_, ago) => {
    const row = byDay.get(today - ago);
    return {
      date: new Date((today - ago) * DAY_MS).toISOString().slice(0, 10),
      calls: row?.calls ?? 0,
      credits: row?.credits ?? 0,
    };
  });
}

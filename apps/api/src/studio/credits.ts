import { ApiError } from "../errors";
import { DAILY_CREDITS, DAY_MS, dayOf } from "./limits";

/** Trừ credit bằng một lệnh ghi có điều kiện: hai request cùng lúc không thể vượt hạn mức. */
export async function charge(db: D1Database, userId: string, cost: number, now: number): Promise<number> {
  const day = dayOf(now);
  const row = await db
    .prepare(
      `INSERT INTO game_master_studio_credits (user_id, day, used) SELECT ?1, ?2, ?3 WHERE ?3 <= ?4
       ON CONFLICT (user_id, day) DO UPDATE SET used = used + ?3 WHERE used + ?3 <= ?4
       RETURNING used`,
    )
    .bind(userId, day, cost, DAILY_CREDITS)
    .first<{ used: number }>();
  if (!row) throw new ApiError(429, "no_credits", `Hết credit hôm nay (${DAILY_CREDITS}/ngày, làm mới lúc 00:00 UTC).`);
  return day;
}

/** Câu lệnh hoàn credit. Đặt trong cùng batch với việc đổi trạng thái (và có điều kiện `where`) để không hoàn hai lần. */
export function refundStmt(db: D1Database, userId: string, day: number, cost: number, where = "1", ...binds: unknown[]) {
  return db
    .prepare(`UPDATE game_master_studio_credits SET used = MAX(0, used - ?) WHERE user_id = ? AND day = ? AND (${where})`)
    .bind(cost, userId, day, ...binds);
}

export async function creditsOf(db: D1Database, userId: string, now: number) {
  const day = dayOf(now);
  const row = await db
    .prepare("SELECT used FROM game_master_studio_credits WHERE user_id = ? AND day = ?")
    .bind(userId, day)
    .first<{ used: number }>();
  return { limit: DAILY_CREDITS, used: row?.used ?? 0, resetsAt: (day + 1) * DAY_MS };
}

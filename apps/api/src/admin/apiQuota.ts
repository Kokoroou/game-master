/** Hạn mức riêng của tài khoản (bảng `api_quotas`, migration `0009`). */
import type { QuotaOverride } from "../v1/core/limits";

export async function loadQuota(db: D1Database, userId: string): Promise<{ calls: number | null; credits: number | null }> {
  const row = await db
    .prepare("SELECT daily_calls AS calls, daily_credits AS credits FROM game_master_api_quotas WHERE user_id = ?")
    .bind(userId)
    .first<{ calls: number | null; credits: number | null }>();
  return row ?? { calls: null, credits: null };
}

/** Ghi hạn mức riêng; cả hai `null` thì bỏ dòng (trở về mặc định). */
export function saveQuotaStmt(db: D1Database, userId: string, quota: Required<QuotaOverride>, adminId: string, now: number) {
  if (quota.calls === null && quota.credits === null) {
    return db.prepare("DELETE FROM game_master_api_quotas WHERE user_id = ?").bind(userId);
  }
  return db
    .prepare(
      `INSERT INTO game_master_api_quotas (user_id, daily_calls, daily_credits, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (user_id) DO UPDATE SET daily_calls = ?2, daily_credits = ?3, updated_by = ?4, updated_at = ?5`,
    )
    .bind(userId, quota.calls, quota.credits, adminId, now);
}

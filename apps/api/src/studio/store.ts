/** Đổi trạng thái kèm hoàn credit và dọn dữ liệu hết hạn. */
import { refundStmt } from "./credits";
import { CONVERT_COST, DAY_MS, dayOf, KEEP_MS, MAX_JOB_ATTEMPTS, STUCK_CONVERT_MS } from "./limits";

/** Việc đang chạy mà lượt giữ đã hết và đã thử đủ số lần: đánh hỏng và hoàn credit (lỗi phía máy chạy). */
export async function failExhaustedJobs(db: D1Database, now: number): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT id, user_id, credits, credit_day FROM game_master_studio_jobs
       WHERE status = 'running' AND lease_until < ? AND attempts >= ? LIMIT 50`,
    )
    .bind(now, MAX_JOB_ATTEMPTS)
    .all<{ id: string; user_id: string; credits: number; credit_day: number }>();
  for (const job of results) {
    const still = "EXISTS (SELECT 1 FROM game_master_studio_jobs WHERE id = ? AND status = 'running' AND lease_until < ?)";
    await db.batch([
      refundStmt(db, job.user_id, job.credit_day, job.credits, still, job.id, now),
      db
        .prepare(
          `UPDATE game_master_studio_jobs SET status = 'failed', error = 'runner', lease = NULL, updated_at = ?1, finished_at = ?1
           WHERE id = ?2 AND status = 'running' AND lease_until < ?1`,
        )
        .bind(now, job.id),
    ]);
  }
  return results.length;
}

export async function purgeStudio(db: D1Database, now = Date.now()) {
  const stuck = await db
    .prepare("SELECT id, user_id, credit_day FROM game_master_studio_drafts WHERE status = 'converting' AND updated_at < ? LIMIT 50")
    .bind(now - STUCK_CONVERT_MS)
    .all<{ id: string; user_id: string; credit_day: number }>();
  for (const d of stuck.results) {
    const still = "EXISTS (SELECT 1 FROM game_master_studio_drafts WHERE id = ? AND status = 'converting')";
    await db.batch([
      refundStmt(db, d.user_id, d.credit_day, CONVERT_COST, still, d.id),
      db.prepare("UPDATE game_master_studio_drafts SET status = 'failed' WHERE id = ? AND status = 'converting'").bind(d.id),
    ]);
  }
  const exhausted = await failExhaustedJobs(db, now);
  const [drafts, jobs] = await db.batch([
    db.prepare("DELETE FROM game_master_studio_drafts WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM game_master_studio_jobs WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM game_master_studio_credits WHERE day < ?").bind(dayOf(now - 7 * DAY_MS)),
    db.prepare("DELETE FROM game_master_studio_ai_days WHERE day < ?").bind(dayOf(now - KEEP_MS)),
  ]);
  return { drafts: drafts!.meta.changes, jobs: jobs!.meta.changes, stuck: stuck.results.length, exhausted };
}

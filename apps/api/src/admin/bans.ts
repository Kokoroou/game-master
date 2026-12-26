/** Admin chỉ xoá được tài khoản đã bị khoá liên tục chừng này (tính từ lần khoá hiện tại; mở rồi khoá lại thì tính lại). */
export const BAN_DELETE_WAIT_MS = 30 * 24 * 60 * 60 * 1000;

/** Tài khoản bị khoá không đăng nhập được, không ghi ván được; phiên hiện có bị huỷ lúc khoá. */
export async function isBanned(db: D1Database, userId: string): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS x FROM game_master_user_bans WHERE user_id = ?").bind(userId).first<{ x: number }>();
  return row !== null;
}

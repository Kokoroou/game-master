/** Tài khoản bị khoá không đăng nhập được, không ghi ván được; phiên hiện có bị huỷ lúc khoá. */
export async function isBanned(db: D1Database, userId: string): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS x FROM game_master_user_bans WHERE user_id = ?").bind(userId).first<{ x: number }>();
  return row !== null;
}

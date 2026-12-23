/**
 * Xoá hẳn một tài khoản (admin xoá tài khoản đã khoá, hoặc người dùng tự xoá). Mọi câu lệnh chạy trong một batch D1
 * (một giao dịch): hoặc xoá hết, hoặc không đổi gì.
 *
 * Nguyên tắc: dòng chỉ thuộc về người đó thì xoá; dòng người khác còn dùng (ván trực tuyến và GameRecord của ván đó)
 * thì giữ lại, bỏ danh tính người bị xoá. Thêm cột mới trỏ tới người dùng thì phải xử lý ở đây và ghi vào
 * `USER_COLUMNS`; `test/account-delete.test.ts` đối chiếu với lược đồ. Khoá ngoại `ON DELETE SET NULL` do D1 tự lo.
 */
import type { AdminIdentity } from "./admin/access";
import { auditStmt } from "./admin/audit";
import { ApiError } from "./errors";

/**
 * Mọi cột `bảng.cột` (bỏ tiền tố `game_master_`) chứa danh tính người dùng, và cách xử lý:
 * `delete` = xoá cả dòng; `anonymise` = giữ dòng, bỏ giá trị; `keep` = chỉ còn id ngẫu nhiên trong nhật ký quản trị.
 */
export const USER_COLUMNS: Readonly<Record<string, "delete" | "anonymise" | "keep">> = {
  "users.id": "delete",
  "oauth_accounts.user_id": "delete",
  "oauth_accounts.provider_user_id": "delete",
  "oauth_accounts.email": "delete",
  "pending_signups.provider_user_id": "delete",
  "pending_signups.email": "delete",
  "sessions.user_id": "delete",
  "games.created_by": "anonymise", // ván chung chuyển cho người chơi còn lại; ván riêng bị xoá
  "games.seats": "anonymise",
  "ratings.user_id": "delete",
  "rating_events.user_id": "delete",
  "matches.created_by": "anonymise", // chuyển cho người còn ngồi; ván không còn ai bị xoá
  "match_seats.user_id": "delete",
  "archived_games.user_id": "delete",
  "archived_games.seats": "anonymise",
  "api_keys.user_id": "delete",
  "api_sessions.user_id": "delete",
  "api_usage.user_id": "delete",
  "api_quotas.user_id": "delete",
  "api_quotas.updated_by": "anonymise",
  "rate_limits.key": "delete",
  "user_bans.user_id": "delete",
  "user_bans.banned_by": "anonymise",
  "app_config.updated_by": "anonymise",
  "bot_ratings.uploaded_by": "anonymise",
  "studio_drafts.user_id": "delete",
  "studio_jobs.user_id": "delete",
  "studio_credits.user_id": "delete",
  "bot_uploads.uploaded_by": "anonymise",
  "admin_audit.admin_email": "anonymise",
  "admin_audit.details": "anonymise",
  "admin_audit.admin_user_id": "keep",
  "admin_audit.target_id": "keep",
};

/** Thay email của một admin cũ đã bị xoá trong nhật ký. */
export const DELETED_EMAIL = "(đã xoá)";

/** Ghế của người bị xoá thành ghế khách trong cột `seats` (JSON) của `table`. */
const anonymiseSeats = (table: string) => `UPDATE ${table} SET seats = (
    SELECT json_group_array(json(CASE WHEN json_extract(value, '$.userId') = ?1 THEN json_set(value, '$.userId', NULL) ELSE value END))
    FROM json_each(${table}.seats))
  WHERE seats IS NOT NULL AND instr(seats, '"' || ?1 || '"') > 0`;

/** Người chơi khác (còn tài khoản) ngồi ghế thấp nhất trong ván đã ghi. */
const OTHER_PLAYER = `SELECT u.id FROM json_each(game_master_games.seats) je
  JOIN game_master_users u ON u.id = json_extract(je.value, '$.userId') WHERE u.id <> ?1 ORDER BY je.key LIMIT 1`;

/** `admin` = admin xoá người khác (yêu cầu đang bị khoá); không có = người dùng tự xoá (yêu cầu không bị khoá). */
export async function deleteAccount(db: D1Database, userId: string, admin?: AdminIdentity): Promise<void> {
  const now = Date.now();
  const stmt = (sql: string, ...extra: unknown[]) => db.prepare(sql).bind(userId, ...extra);
  const stillAllowed = `EXISTS (SELECT 1 FROM game_master_users WHERE id = ?1) AND ${admin ? "" : "NOT "}EXISTS
    (SELECT 1 FROM game_master_user_bans WHERE user_id = ?1)`;

  const statements: D1PreparedStatement[] = [
    // Chốt chặn trong giao dịch (khoá/mở khoá chen giữa): vi phạm NOT NULL làm cả batch bị huỷ.
    stmt(`INSERT INTO game_master_admin_audit (admin_user_id, admin_email, action, created_at)
          SELECT NULL, '', 'user.delete', 0 WHERE NOT (${stillAllowed})`),
    stmt(`DELETE FROM game_master_pending_signups
          WHERE (provider, provider_user_id) IN (SELECT provider, provider_user_id FROM game_master_oauth_accounts WHERE user_id = ?1)
             OR lower(email) IN (SELECT lower(email) FROM game_master_oauth_accounts WHERE user_id = ?1 AND email IS NOT NULL)`),

    // Ván đã ghi của trận người với người còn người khác: giữ, chuyển cho họ. Phải chạy trước khi đụng matches và rating_events.
    stmt(`UPDATE game_master_games SET created_by = (${OTHER_PLAYER})
          WHERE created_by = ?1 AND seats IS NOT NULL AND EXISTS (${OTHER_PLAYER})
            AND (id IN (SELECT game_pk FROM game_master_matches WHERE game_pk IS NOT NULL)
              OR id IN (SELECT game_pk FROM game_master_rating_events))`),
    stmt("DELETE FROM game_master_games WHERE created_by = ?1"),
    stmt(anonymiseSeats("game_master_games")),

    // Trận đang đấu không thể tiếp tục khi mất một người: kết thúc không tính kết quả (`abandoned`).
    stmt(
      `UPDATE game_master_matches SET status = 'finished', current_seat = NULL, updated_at = ?2, finished_at = ?2,
         result = json_object('winner', NULL, 'abandoned', json('true'), 'returns',
           json((SELECT json_group_array(0) FROM game_master_match_seats x WHERE x.match_id = game_master_matches.id)))
       WHERE status = 'active' AND id IN (SELECT match_id FROM game_master_match_seats WHERE user_id = ?1)`,
      now,
    ),
    stmt(`UPDATE game_master_matches SET created_by =
            (SELECT user_id FROM game_master_match_seats s WHERE s.match_id = game_master_matches.id AND s.user_id <> ?1 ORDER BY seat LIMIT 1)
          WHERE created_by = ?1 AND EXISTS
            (SELECT 1 FROM game_master_match_seats s WHERE s.match_id = game_master_matches.id AND s.user_id <> ?1)`),
    stmt("DELETE FROM game_master_match_seats WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_matches WHERE created_by = ?1"),

    stmt("DELETE FROM game_master_archived_games WHERE user_id = ?1"),
    stmt(anonymiseSeats("game_master_archived_games")),
    stmt("DELETE FROM game_master_rating_events WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_ratings WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_sessions WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_studio_drafts WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_studio_jobs WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_studio_credits WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_api_keys WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_api_sessions WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_api_usage WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_api_quotas WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_rate_limits WHERE instr(key, ':user:') > 0 AND substr(key, instr(key, ':user:') + 6) = ?1"),
    stmt("DELETE FROM game_master_user_bans WHERE user_id = ?1"),
    stmt("DELETE FROM game_master_oauth_accounts WHERE user_id = ?1"),

    // Người bị xoá từng là admin: bỏ id/email ở các cột "ai làm".
    stmt("UPDATE game_master_user_bans SET banned_by = NULL WHERE banned_by = ?1"),
    stmt("UPDATE game_master_api_quotas SET updated_by = '' WHERE updated_by = ?1"),
    stmt("UPDATE game_master_app_config SET updated_by = NULL WHERE updated_by = ?1"),
    stmt("UPDATE game_master_bot_ratings SET uploaded_by = '' WHERE uploaded_by = ?1"),
    stmt("UPDATE game_master_bot_uploads SET uploaded_by = '' WHERE uploaded_by = ?1"),
    stmt("UPDATE game_master_admin_audit SET admin_email = ?2 WHERE admin_user_id = ?1", DELETED_EMAIL),
    // Nhật ký về người này: `details` có thể chứa lý do khoá, tên khoá API… nên bỏ hết; giữ admin, thao tác, id, giờ.
    stmt("UPDATE game_master_admin_audit SET details = NULL WHERE target_type = 'user' AND target_id = ?1"),
    ...(admin ? [auditStmt(db, admin, "user.delete", { type: "user", id: userId }, undefined, now)] : []),
    stmt("DELETE FROM game_master_users WHERE id = ?1"),
  ];

  try {
    await db.batch(statements);
  } catch (e) {
    if (e instanceof Error && e.message.includes("admin_audit.admin_user_id")) {
      throw new ApiError(409, "account_changed", "Trạng thái tài khoản vừa thay đổi; tải lại rồi thử lại.");
    }
    throw e;
  }
}

/** So tên gõ lại để xác nhận xoá: bỏ qua khác biệt chuẩn hoá Unicode và khoảng trắng thừa. */
export function confirmsName(typed: unknown, displayName: string): boolean {
  const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
  return typeof typed === "string" && norm(typed) === norm(displayName);
}

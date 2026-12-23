/**
 * Lịch sử ván 7 ngày (`archived_games`) của một người chơi, cho trang quản trị: liệt kê, mở để xem lại, xoá. Được gắn vào
 * `adminRoutes` sau `requireAdmin`. Chỉ trả những gì cần để xem lại bàn cờ: không trả ký hiệu GMN1 (tệp nhập có thể ghi tên
 * người khác trong header), seed (các nước may rủi đã ghi sẵn kết quả), thời gian nghĩ hay dấu yêu thích.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AdminEnv } from "../admin/access";
import { auditIfStmt } from "../admin/audit";
import { parseQuery, USER_ID_RE, userIdParam } from "../admin/parse";
import { ApiError } from "../errors";
import { decodeNotation, headerResult } from "../notation";

const PageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

interface Row {
  id: string;
  game_id: string;
  variant: string;
  players: number;
  seats: string | null;
  winner: number | null;
  move_count: number;
  notation: string;
  source: "play" | "import";
  created_at: number;
  expires_at: number;
}

const COLUMNS = "id, game_id, variant, players, seats, winner, move_count, notation, source, created_at, expires_at";

function summary(row: Row, userId: string) {
  const seats = row.seats ? (JSON.parse(row.seats) as { userId: string | null; botLevel: number | null; botVersion?: string }[]) : null;
  return {
    id: row.id,
    gameId: row.game_id,
    variant: JSON.parse(row.variant) as { preset: string | null; params: Record<string, number> },
    players: row.players,
    // `player`: ghế của chính người đang xem; không trả id người dùng.
    seats: seats?.map((s) => ({ player: s.userId === userId, botLevel: s.botLevel, ...(s.botVersion && { botVersion: s.botVersion }) })) ?? null,
    finished: headerResult(row.notation).finished,
    winner: row.winner,
    moveCount: row.move_count,
    source: row.source,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

function recordIdParam(raw: string): string {
  if (!USER_ID_RE.test(raw)) throw new ApiError(404, "not_found", "Không tìm thấy ván.");
  return raw;
}

/** Ván còn hạn của đúng người đó; hết hạn coi như không còn, giống phía người chơi. */
async function loadGame(db: D1Database, userId: string, id: string): Promise<Row> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM game_master_archived_games WHERE id = ? AND user_id = ? AND expires_at > ?`)
    .bind(id, userId, Date.now())
    .first<Row>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy ván (có thể đã xoá hoặc quá hạn 7 ngày).");
  return row;
}

export const adminGameRoutes = new Hono<AdminEnv>();

adminGameRoutes.get("/users/:id/games", async (c) => {
  const userId = userIdParam(c.req.param("id"));
  const { page, pageSize } = parseQuery(PageQuery, c.req.query());
  const db = c.env.DB;
  const now = Date.now();
  if (!(await db.prepare("SELECT 1 FROM game_master_users WHERE id = ?").bind(userId).first())) {
    throw new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  }
  const where = "FROM game_master_archived_games WHERE user_id = ? AND expires_at > ?";
  const total = await db.prepare(`SELECT COUNT(*) AS n ${where}`).bind(userId, now).first<{ n: number }>();
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} ${where} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
    .bind(userId, now, pageSize, (page - 1) * pageSize)
    .all<Row>();
  return c.json({ items: results.map((r) => summary(r, userId)), page, pageSize, total: total?.n ?? 0 });
});

adminGameRoutes.get("/users/:id/games/:recordId", async (c) => {
  const userId = userIdParam(c.req.param("id"));
  const row = await loadGame(c.env.DB, userId, recordIdParam(c.req.param("recordId")));
  // Engine phát lại và kiểm từng nước; ván không còn đọc được (đổi luật) trả 422.
  const { specHash, moves, result } = decodeNotation(row.notation).record;
  return c.json({ ...summary(row, userId), record: { specHash, moves, result } });
});

adminGameRoutes.delete("/users/:id/games/:recordId", async (c) => {
  const userId = userIdParam(c.req.param("id"));
  const db = c.env.DB;
  const row = await loadGame(db, userId, recordIdParam(c.req.param("recordId")));
  // Một giao dịch: ghi nhật ký chỉ khi dòng còn đó (hai admin xoá cùng lúc thì chỉ một lần ghi) rồi xoá.
  const [, del] = await db.batch([
    auditIfStmt(
      db,
      c.var.admin,
      "game.delete",
      { type: "user", id: userId },
      { recordId: row.id, gameId: row.game_id, moveCount: row.move_count, createdAt: row.created_at },
      Date.now(),
      { sql: "SELECT 1 FROM game_master_archived_games WHERE id = ? AND user_id = ?", binds: [row.id, userId] },
    ),
    db.prepare("DELETE FROM game_master_archived_games WHERE id = ? AND user_id = ?").bind(row.id, userId),
  ]);
  if (!del!.meta.changes) throw new ApiError(404, "not_found", "Không tìm thấy ván.");
  return c.json({ ok: true });
});

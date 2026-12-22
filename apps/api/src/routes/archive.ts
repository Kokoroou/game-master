/**
 * Lưu ván có hạn (ADR 0005): ván của người chơi (thường là với bot) lưu dạng GMN1 gọn, hết hạn sau 7 ngày, kể cả ván
 * yêu thích. Người chơi tải tệp `.gmn` về để giữ lâu và nhập lại để xem.
 *
 * "Ván của tôi" là các dòng do chính người dùng gửi lên (`user_id` = người gửi đã đăng nhập), không dựa vào
 * `seats[].userId` tự khai.
 *
 * - `GET    /api/archive`              ván của tôi còn hạn (mới nhất trước)
 * - `POST   /api/archive`              lưu ván vừa chơi (body: GameRecord như `POST /api/games`)
 * - `POST   /api/archive/import`       nhập tệp GMN1 (body text, tối đa 64 KB); `?save=0` chỉ kiểm, không lưu
 * - `GET    /api/archive/:id`          chi tiết + ký hiệu + GameRecord để xem lại
 * - `GET    /api/archive/:id/export`   tải tệp `.gmn` (dạng dễ đọc: ghi xúc xắc, xuống dòng)
 * - `PATCH  /api/archive/:id`          `{ favorite: boolean }`
 * - `DELETE /api/archive/:id`
 */
import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../errors";
import { decodeNotation, encodeRecord, type EncodeOptions } from "../notation";
import { requireUser } from "../session";
import type { AppEnv } from "../types";
import { GameRecordSchema, type Seat } from "./games";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Thời hạn lưu của mọi ván ở đây (kể cả yêu thích và ván nhập lại). */
export const ARCHIVE_TTL_MS = 7 * DAY_MS;
/**
 * Số ván còn hạn tối đa mỗi người. Vì mỗi ván hết hạn sau 7 ngày, đây cũng là hạn mức ván lưu mỗi tuần
 * (giữ D1 trong gói miễn phí).
 */
export const ARCHIVE_MAX_ITEMS = 200;
const MAX_BODY_BYTES = 256 * 1024;
export const MAX_IMPORT_BYTES = 64 * 1024;

interface ArchiveRow {
  id: string;
  user_id: string;
  game_id: string;
  variant: string;
  players: number;
  seats: string | null;
  winner: number | null;
  move_count: number;
  notation: string;
  favorite: number;
  source: "play" | "import";
  created_at: number;
  expires_at: number;
}

function summary(row: ArchiveRow) {
  return {
    id: row.id,
    gameId: row.game_id,
    variant: JSON.parse(row.variant) as { preset: string | null; params: Record<string, number> },
    players: row.players,
    seats: row.seats ? (JSON.parse(row.seats) as Seat[]) : null,
    winner: row.winner,
    moveCount: row.move_count,
    favorite: row.favorite === 1,
    source: row.source,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

/**
 * Dọn định kỳ (Cron Trigger): ván lưu quá hạn, ván có bot tự khai qua `POST /api/games` cũ hơn 7 ngày (không tính
 * hạng, không gắn match/xếp hạng), phiên đăng nhập và đăng ký dở dang đã hết hạn, bộ đếm giới hạn tần suất của cửa sổ đã qua.
 */
export async function purgeExpired(
  db: D1Database,
  now = Date.now(),
): Promise<{ archived: number; games: number; sessions: number; signups: number; rateLimits: number }> {
  const [a, g, s, p, r] = await db.batch([
    db.prepare("DELETE FROM game_master_archived_games WHERE expires_at <= ?").bind(now),
    db
      .prepare(
        `DELETE FROM game_master_games
         WHERE created_at <= ? AND ranked = 0 AND seats IS NOT NULL
           AND EXISTS (SELECT 1 FROM json_each(game_master_games.seats) WHERE json_extract(value, '$.botLevel') IS NOT NULL)
           AND id NOT IN (SELECT game_pk FROM game_master_matches WHERE game_pk IS NOT NULL)
           AND id NOT IN (SELECT game_pk FROM game_master_rating_events)`,
      )
      .bind(now - ARCHIVE_TTL_MS),
    db.prepare("DELETE FROM game_master_sessions WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM game_master_pending_signups WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM game_master_rate_limits WHERE expires_at <= ?").bind(now),
  ]);
  return {
    archived: a?.meta.changes ?? 0,
    games: g?.meta.changes ?? 0,
    sessions: s?.meta.changes ?? 0,
    signups: p?.meta.changes ?? 0,
    rateLimits: r?.meta.changes ?? 0,
  };
}

async function loadOwn(db: D1Database, id: string, userId: string): Promise<ArchiveRow> {
  const row = await db
    .prepare("SELECT * FROM game_master_archived_games WHERE id = ? AND user_id = ? AND expires_at > ?")
    .bind(id, userId, Date.now())
    .first<ArchiveRow>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy ván (có thể đã hết hạn 7 ngày).");
  return row;
}

async function insert(
  db: D1Database,
  userId: string,
  fields: Pick<ArchiveRow, "game_id" | "variant" | "players" | "seats" | "winner" | "move_count" | "notation" | "source">,
): Promise<{ id: string; createdAt: number; expiresAt: number }> {
  const now = Date.now();
  const count = await db
    .prepare("SELECT COUNT(*) AS n FROM game_master_archived_games WHERE user_id = ? AND expires_at > ?")
    .bind(userId, now)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= ARCHIVE_MAX_ITEMS) {
    throw new ApiError(409, "archive_full", `Đã lưu tối đa ${ARCHIVE_MAX_ITEMS} ván trong 7 ngày; xoá bớt hoặc đợi ván cũ hết hạn.`);
  }
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO game_master_archived_games (id, user_id, game_id, variant, players, seats, winner, move_count, notation, favorite, source, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    )
    .bind(
      id,
      userId,
      fields.game_id,
      fields.variant,
      fields.players,
      fields.seats,
      fields.winner,
      fields.move_count,
      fields.notation,
      fields.source,
      now,
      now + ARCHIVE_TTL_MS,
    )
    .run();
  return { id, createdAt: now, expiresAt: now + ARCHIVE_TTL_MS };
}

const BOT_LABEL = ["ngẫu nhiên", "dễ", "vừa", "khó"];

/** Tên ghế cho tệp tải về: chính người tải → tên hiển thị; bot → "Bot <mức>"; ghế khác để trống. */
function seatNames(seats: Seat[] | null, me: { id: string; displayName: string }): Record<string, string> {
  const names: Record<string, string> = {};
  for (const [i, s] of (seats ?? []).entries()) {
    if (s.botLevel !== null) names[String(i)] = `Bot ${BOT_LABEL[s.botLevel] ?? s.botLevel}`;
    else if (s.userId === me.id) names[String(i)] = me.displayName.slice(0, 64);
  }
  return names;
}

const PatchSchema = z.object({ favorite: z.boolean() });

export const archiveRoutes = new Hono<AppEnv>();

archiveRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM game_master_archived_games WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC, id LIMIT ?",
  )
    .bind(user.id, Date.now(), ARCHIVE_MAX_ITEMS)
    .all<ArchiveRow>();
  return c.json({ ttlDays: ARCHIVE_TTL_MS / DAY_MS, maxItems: ARCHIVE_MAX_ITEMS, games: results.map(summary) });
});

archiveRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const text = await c.req.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "too_large", "Dữ liệu ván quá lớn.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
  }
  const parsed = GameRecordSchema.safeParse(json);
  if (!parsed.success) {
    throw new ApiError(400, "invalid_record", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  const record = parsed.data;
  const userIds = (record.seats ?? []).flatMap((s) => (s.userId === null ? [] : [s.userId]));
  // Không cho khai người dùng khác vào ghế: ghế người dùng (nếu có) chỉ được là chính người gửi.
  if (userIds.some((id) => id !== user.id)) {
    throw new ApiError(403, "forbidden_seat", "Chỉ được khai chính mình vào ghế người chơi.");
  }
  // Engine phát lại từng nước và đối chiếu kết quả trong lúc ghi ký hiệu; ván sai luật bị từ chối 422.
  const notation = encodeRecord(record);
  if (!/\sW(\d+|-)(\s|$)/.test(notation.split("\n", 1)[0]!)) {
    throw new ApiError(422, "not_terminal", "Ván chưa kết thúc.");
  }
  const result = record.result as { winner?: number | null } | null;
  const saved = await insert(c.env.DB, user.id, {
    game_id: record.gameId,
    variant: JSON.stringify({ preset: record.preset ?? null, params: record.params ?? {} }),
    players: record.players,
    seats: record.seats ? JSON.stringify(record.seats) : null,
    winner: typeof result?.winner === "number" ? result.winner : null,
    move_count: record.moves.length,
    notation,
    source: "play",
  });
  return c.json({ ...saved, notation }, 201);
});

archiveRoutes.post("/import", async (c) => {
  const user = requireUser(c);
  const text = await c.req.text();
  if (text.length > MAX_IMPORT_BYTES) throw new ApiError(413, "too_large", "Tệp ván quá lớn (tối đa 64 KB).");
  const decoded = decodeNotation(text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
  const body = { gameId: decoded.record.gameId, variant: decoded.variant, record: decoded.record, header: decoded.header };
  if (c.req.query("save") === "0") return c.json(body);
  // Lưu lại dạng gọn chuẩn hoá (không giữ chú thích hay định dạng của tệp gốc).
  const notation = encodeRecord(decoded.record);
  const saved = await insert(c.env.DB, user.id, {
    game_id: decoded.record.gameId,
    variant: JSON.stringify(decoded.variant),
    players: decoded.record.players,
    seats: null,
    winner: decoded.winner,
    move_count: decoded.moveCount,
    notation,
    source: "import",
  });
  return c.json({ ...body, ...saved, notation }, 201);
});

archiveRoutes.get("/:id", async (c) => {
  const user = requireUser(c);
  const row = await loadOwn(c.env.DB, c.req.param("id"), user.id);
  const decoded = decodeNotation(row.notation);
  return c.json({ ...summary(row), notation: row.notation, record: decoded.record });
});

archiveRoutes.get("/:id/export", async (c) => {
  const user = requireUser(c);
  const row = await loadOwn(c.env.DB, c.req.param("id"), user.id);
  const decoded = decodeNotation(row.notation);
  const seats = row.seats ? (JSON.parse(row.seats) as Seat[]) : null;
  const date = new Date(row.created_at).toISOString().slice(0, 10);
  const options: EncodeOptions = {
    chance: "explicit",
    pretty: true,
    names: { ...(decoded.header.names ?? {}), ...seatNames(seats, user) },
    tags: { ...(decoded.header.tags ?? {}), D: date },
  };
  const text = encodeRecord(decoded.record, options);
  return c.body(text, 200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Disposition": `attachment; filename="${row.game_id}-${date}-${row.id.slice(0, 8)}.gmn"`,
  });
});

archiveRoutes.patch("/:id", async (c) => {
  const user = requireUser(c);
  const parsed = PatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, "invalid_body", "Cần { favorite: boolean }.");
  const row = await loadOwn(c.env.DB, c.req.param("id"), user.id);
  const favorite = parsed.data.favorite ? 1 : 0;
  await c.env.DB.prepare("UPDATE game_master_archived_games SET favorite = ? WHERE id = ? AND user_id = ?").bind(favorite, row.id, user.id).run();
  return c.json(summary({ ...row, favorite }));
});

archiveRoutes.delete("/:id", async (c) => {
  const user = requireUser(c);
  const row = await loadOwn(c.env.DB, c.req.param("id"), user.id);
  await c.env.DB.prepare("DELETE FROM game_master_archived_games WHERE id = ? AND user_id = ?").bind(row.id, user.id).run();
  return c.body(null, 204);
});

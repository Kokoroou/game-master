/**
 * Lưu ván có hạn (ADR 0005): ván của người chơi (thường là với bot) được web tự ghi dạng GMN1 gọn, hết hạn sau 7 ngày,
 * kể cả ván yêu thích. Người chơi tải tệp `.gmn` về để giữ lâu và nhập lại để xem.
 *
 * "Ván của tôi" là các dòng do chính người dùng gửi lên (`user_id` = người gửi đã đăng nhập), không dựa vào
 * `seats[].userId` tự khai.
 *
 * - `GET    /api/archive`              ván của tôi còn hạn (mới nhất trước)
 * - `POST   /api/archive`              lưu ván, kể cả đang dở (body: `ArchiveRecordSchema`); gửi lại cùng `id` thì cập nhật
 * - `POST   /api/archive/import`       nhập tệp GMN1 (body text, tối đa 64 KB); `?save=0` chỉ kiểm, không lưu
 * - `GET    /api/archive/:id`          chi tiết + ký hiệu + GameRecord để xem lại
 * - `GET    /api/archive/:id/export`   tải tệp `.gmn` (dạng dễ đọc: ghi xúc xắc, xuống dòng)
 * - `PATCH  /api/archive/:id`          `{ favorite: boolean }`
 * - `DELETE /api/archive/:id`
 */
import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../errors";
import { botName, botVersion } from "../bots";
import { decodeNotation, encodeRecord, headerResult, type EncodeOptions } from "../notation";
import {
  archiveResultStmts,
  purgeGameHistory,
  RETENTION_MS,
  savedResultOfRow,
  type ExpiredArchiveRow,
  type SavedResult,
} from "../results";
import { requireUser } from "../session";
import type { AppEnv } from "../types";
import { GameRecordSchema, plausibleMoveCounts, SEAT_STATS } from "./games";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Thời hạn lưu của mọi ván ở đây (kể cả yêu thích và ván nhập lại). */
export const ARCHIVE_TTL_MS = RETENTION_MS;
/** Số ván lưu quá hạn dọn mỗi lần chạy; còn lại để lần sau. */
const PURGE_BATCH = 500;
/**
 * Số ván còn hạn tối đa mỗi người (giữ D1 trong gói miễn phí). Đủ trần thì ván cũ nhất chưa yêu thích nhường chỗ; chỉ báo
 * lỗi khi mọi ván đều là yêu thích.
 */
export const ARCHIVE_MAX_ITEMS = 200;
const MAX_BODY_BYTES = 256 * 1024;
export const MAX_IMPORT_BYTES = 64 * 1024;

/** Ghế của ván lưu: thêm phiên bản bot, số nước và tổng thời gian nghĩ (ms) do web tự khai. */
const ArchiveSeatSchema = z
  .object({
    userId: z.string().min(1).max(64).nullable(),
    botLevel: z.number().int().min(0).max(100).nullable(),
    botVersion: z.string().regex(/^\d{1,3}\.\d{1,3}$/, "botVersion không hợp lệ").optional(),
    ...SEAT_STATS,
  })
  .refine((s) => s.userId === null || s.botLevel === null, "ghế không thể vừa là người dùng vừa là bot");
type ArchiveSeat = z.infer<typeof ArchiveSeatSchema>;

/** Như body của `POST /api/games`; `result: null` = ván chưa xong. `id`: UUID của ván do web sinh, để ghi lại không trùng. */
const ArchiveRecordSchema = GameRecordSchema.safeExtend({
  id: z.uuid().optional(),
  seats: z.array(ArchiveSeatSchema).max(4).optional(),
}).transform(({ seats, ...record }) => ({
  ...record,
  // Ghế bot luôn có phiên bản; ghế người không mang theo.
  ...(seats && {
    seats: plausibleMoveCounts(seats, record.moves.length).map(({ botVersion: version, ...s }): ArchiveSeat => {
      const known = s.botLevel === null ? undefined : (version ?? botVersion(record.gameId, s.botLevel));
      return known === undefined ? s : { ...s, botVersion: known };
    }),
  }),
}));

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
    seats: row.seats ? (JSON.parse(row.seats) as ArchiveSeat[]) : null,
    finished: headerResult(row.notation).finished,
    winner: row.winner,
    moveCount: row.move_count,
    favorite: row.favorite === 1,
    source: row.source,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

/**
 * Dọn ván lưu quá hạn: ván đã chơi xong chưa có trong sổ kết quả được ghi bù trong cùng giao dịch với lệnh xoá.
 */
async function purgeArchive(db: D1Database, now: number): Promise<number> {
  const { results } = await db
    .prepare("SELECT * FROM game_master_archived_games WHERE expires_at <= ? ORDER BY expires_at, id LIMIT ?")
    .bind(now, PURGE_BATCH)
    .all<ExpiredArchiveRow>();
  if (results.length === 0) return 0;
  const rows = results.flatMap((row) => savedResultOfRow(row) ?? []);
  const out = await db.batch([
    ...archiveResultStmts(db, now, rows),
    db
      .prepare("DELETE FROM game_master_archived_games WHERE expires_at <= ? AND id IN (SELECT value FROM json_each(?))")
      .bind(now, JSON.stringify(results.map((r) => r.id))),
  ]);
  return out.at(-1)?.meta.changes ?? 0;
}

/**
 * Dọn định kỳ (Cron Trigger): lịch sử ván quá 7 ngày (ván lưu, trận trực tuyến, `games`; xem `results.ts`), phiên đăng
 * nhập và đăng ký dở dang đã hết hạn, bộ đếm giới hạn tần suất của cửa sổ đã qua. Một phần lỗi không chặn phần khác.
 */
export async function purgeExpired(
  db: D1Database,
  now = Date.now(),
): Promise<{ archived: number; matches: number; games: number; sessions: number; signups: number; rateLimits: number }> {
  const [housekeeping, history, archive] = await Promise.allSettled([
    db.batch([
      db.prepare("DELETE FROM game_master_sessions WHERE expires_at <= ?").bind(now),
      db.prepare("DELETE FROM game_master_pending_signups WHERE expires_at <= ?").bind(now),
      db.prepare("DELETE FROM game_master_rate_limits WHERE expires_at <= ?").bind(now),
    ]),
    purgeGameHistory(db, now),
    purgeArchive(db, now),
  ]);
  if (housekeeping.status === "rejected") throw housekeeping.reason;
  if (history.status === "rejected") throw history.reason;
  if (archive.status === "rejected") throw archive.reason;
  const [s, p, r] = housekeeping.value;
  return {
    archived: archive.value,
    ...history.value,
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

/**
 * Ghi một ván trong một giao dịch: nhường chỗ nếu đủ trần, thêm hoặc cập nhật, rồi đọc lại. Ván chỉ dài thêm: bản gửi lại
 * hay đến muộn (ít hoặc bằng số nước) không đè bản đã có. Cập nhật giữ dấu yêu thích và tính lại hạn từ lần ghi này.
 */
async function save(
  db: D1Database,
  userId: string,
  id: string,
  fields: Pick<ArchiveRow, "game_id" | "variant" | "players" | "seats" | "winner" | "move_count" | "notation" | "source">,
  result: Omit<SavedResult, "id" | "userId" | "endedAt"> | null = null,
): Promise<{ id: string; createdAt: number; expiresAt: number; notation: string }> {
  const now = Date.now();
  const others = "FROM game_master_archived_games WHERE user_id = ?1 AND expires_at > ?2 AND id <> ?3";
  const [, , read] = await db.batch<Pick<ArchiveRow, "notation" | "created_at" | "expires_at">>([
    db
      .prepare(
        `DELETE FROM game_master_archived_games WHERE id IN (
           SELECT id ${others} AND favorite = 0 ORDER BY created_at, id LIMIT max(0, (SELECT COUNT(*) ${others}) - ?4))`,
      )
      .bind(userId, now, id, ARCHIVE_MAX_ITEMS - 1),
    db
      .prepare(
        `INSERT INTO game_master_archived_games (user_id, created_at, id, game_id, variant, players, seats, winner, move_count, notation, favorite, source, expires_at)
         SELECT ?1, ?2, ?3, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12, ?13 WHERE (SELECT COUNT(*) ${others}) < ?4
         ON CONFLICT (id) DO UPDATE SET seats = excluded.seats, winner = excluded.winner, move_count = excluded.move_count,
           notation = excluded.notation, created_at = excluded.created_at, expires_at = excluded.expires_at
         WHERE user_id = excluded.user_id AND game_id = excluded.game_id AND move_count < excluded.move_count`,
      )
      .bind(
        userId,
        now,
        id,
        ARCHIVE_MAX_ITEMS,
        fields.game_id,
        fields.variant,
        fields.players,
        fields.seats,
        fields.winner,
        fields.move_count,
        fields.notation,
        fields.source,
        now + ARCHIVE_TTL_MS,
      ),
    db.prepare("SELECT notation, created_at, expires_at FROM game_master_archived_games WHERE id = ? AND user_id = ?").bind(id, userId),
    // Ván đã xong vào sổ ngay; xoá khỏi lịch sử sau đó không làm mất kết quả.
    ...(result ? archiveResultStmts(db, now, [{ ...result, id, userId, endedAt: now, notation: fields.notation }]) : []),
  ]);
  const row = read?.results[0];
  if (!row) {
    throw new ApiError(409, "archive_full", `Đã đủ ${ARCHIVE_MAX_ITEMS} ván yêu thích; bỏ yêu thích hoặc xoá bớt để lưu ván mới.`);
  }
  return { id, createdAt: row.created_at, expiresAt: row.expires_at, notation: row.notation };
}

/** Tên ghế cho tệp tải về: chính người tải → tên hiển thị; bot → `botName`; ghế khác để trống. */
function seatNames(row: ArchiveRow, me: { id: string; displayName: string }): Record<string, string> {
  const { seats, variant } = summary(row);
  const names: Record<string, string> = {};
  for (const [i, s] of (seats ?? []).entries()) {
    if (s.botLevel !== null) names[String(i)] = botName(row.game_id, variant, s.botLevel, s.botVersion);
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
  const parsed = ArchiveRecordSchema.safeParse(json);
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
  const { finished, winner } = headerResult(notation);
  if (!finished && record.result !== null) throw new ApiError(422, "not_terminal", "Ván chưa kết thúc.");
  const variant = JSON.stringify({ preset: record.preset ?? null, params: record.params ?? {} });
  // Engine đã đối chiếu `result` khi ghi ký hiệu.
  const returns = (record.result as { returns?: number[] } | null)?.returns;
  const saved = await save(
    c.env.DB,
    user.id,
    record.id ?? crypto.randomUUID(),
    {
      game_id: record.gameId,
      variant,
      players: record.players,
      seats: record.seats ? JSON.stringify(record.seats) : null,
      winner,
      move_count: record.moves.length,
      notation,
      source: "play",
    },
    finished && returns
      ? {
          gameId: record.gameId,
          variant,
          specHash: record.specHash,
          seed: record.seed,
          players: record.players,
          moveCount: record.moves.length,
          seats: returns.map((value, i) => {
            const s = record.seats?.[i];
            return {
              kind: s?.botLevel != null ? "bot" : s?.userId != null ? "user" : "guest",
              userId: s?.userId ?? null,
              botLevel: s?.botLevel ?? null,
              botVersion: s?.botVersion ?? null,
              place: 1 + returns.filter((o) => o > value).length,
              thinkMs: s?.thinkMs ?? null,
              moveCount: s?.moveCount ?? null,
            };
          }),
        }
      : null,
  );
  return c.json(saved, 201);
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
  const saved = await save(c.env.DB, user.id, crypto.randomUUID(), {
    game_id: decoded.record.gameId,
    variant: JSON.stringify(decoded.variant),
    players: decoded.record.players,
    seats: null,
    winner: decoded.winner,
    move_count: decoded.moveCount,
    notation,
    source: "import",
  });
  return c.json({ ...body, ...saved }, 201);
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
  const date = new Date(row.created_at).toISOString().slice(0, 10);
  const options: EncodeOptions = {
    chance: "explicit",
    pretty: true,
    names: { ...(decoded.header.names ?? {}), ...seatNames(row, user) },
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

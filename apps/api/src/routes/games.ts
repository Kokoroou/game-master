import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../errors";
import { recordResultStmts, RETENTION_MS } from "../results";
import { requireUser } from "../session";
import type { AppEnv } from "../types";
import { verifyRecord } from "../verify";

// Cá ngựa 4 người chơi ngẫu nhiên có thể gần 2.000 nước (kể cả nước may rủi); giữ dư.
const MAX_MOVES = 5000;
const MAX_BODY_BYTES = 256 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Số ván tự khai tối đa mỗi người trong 24 giờ gần nhất. */
export const MAX_GAMES_PER_DAY = 200;
const U64_MAX = 18446744073709551615n;

/** Số nước và tổng thời gian nghĩ (ms) của ghế, do trình duyệt khai; chỉ vào sổ kết quả của ván chưa xác thực. */
export const SEAT_STATS = {
  moveCount: z.number().int().min(0).max(MAX_MOVES).optional(),
  thinkMs: z.number().int().min(0).max(RETENTION_MS).optional(),
};

/** Khai nhiều nước hơn ván có thì bỏ số nước của mọi ghế (vẫn nhận ván). */
export function plausibleMoveCounts<S extends { moveCount?: number | undefined }>(seats: S[], moves: number): S[] {
  if (seats.reduce((sum, s) => sum + (s.moveCount ?? 0), 0) <= moves) return seats;
  return seats.map(({ moveCount: _, ...s }) => s as S);
}

/** Ghế i = người chơi i. `userId` là người dùng thật; `botLevel` là bot; cả hai null = ghế khách. */
export const SeatSchema = z
  .object({
    userId: z.string().min(1).max(64).nullable(),
    botLevel: z.number().int().min(0).max(100).nullable(),
    ...SEAT_STATS,
  })
  .refine((s) => s.userId === null || s.botLevel === null, "ghế không thể vừa là người dùng vừa là bot");
export type Seat = z.infer<typeof SeatSchema>;

export const PresetSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "preset không hợp lệ");
export const ParamsSchema = z
  .record(z.string().regex(/^[a-z0-9_]{1,64}$/, "tên tham số không hợp lệ"), z.number().int().min(-1_000_000).max(1_000_000))
  .refine((p) => Object.keys(p).length <= 32, "quá nhiều tham số");

export const GameRecordSchema = z.object({
  gameId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "gameId không hợp lệ"),
  specHash: z.string().regex(/^[0-9a-f]{64}$/, "specHash phải là 64 ký tự hex thường"),
  seed: z
    .string()
    .refine((s) => /^\d{1,20}$/.test(s) && BigInt(s) <= U64_MAX, "seed phải là chuỗi chữ số trong khoảng u64"),
  players: z.number().int().min(1).max(4),
  moves: z
    .array(z.object({ action: z.string().min(1).max(64), args: z.record(z.string(), z.json()) }))
    .max(MAX_MOVES),
  result: z.json(),
  /** Biến thể: preset (tuỳ chọn) rồi ghi đè tham số; phải khớp `specHash`. Thiếu cả hai = mặc định của spec. */
  preset: PresetSchema.optional(),
  params: ParamsSchema.optional(),
  /** Tuỳ chọn, tương thích ngược. Thiếu = không tính hạng. */
  seats: z.array(SeatSchema).max(4).optional(),
}).superRefine((rec, ctx) => {
  if (!rec.seats) return;
  if (rec.seats.length !== rec.players) {
    ctx.addIssue({ code: "custom", path: ["seats"], message: "seats phải có đúng `players` phần tử" });
  }
  const ids = rec.seats.flatMap((s) => (s.userId === null ? [] : [s.userId]));
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: "custom", path: ["seats"], message: "một người dùng không được chiếm hai ghế" });
  }
});
export type GameRecord = z.infer<typeof GameRecordSchema>;

interface GameRow {
  id: string;
  game_id: string;
  spec_hash: string;
  seed: string;
  players: number;
  moves: string;
  result: string;
  ranked: number;
  verified: number;
  created_by: string;
  created_at: number;
  seats: string | null;
  variant: string | null;
}

function variantDto(raw: string | null): { preset: string | null; params: Record<string, number> } {
  if (!raw) return { preset: null, params: {} };
  const v = JSON.parse(raw) as { preset?: string | null; params?: Record<string, number> };
  return { preset: v.preset ?? null, params: v.params ?? {} };
}

export function gameRoutes(verify: typeof verifyRecord = verifyRecord): Hono<AppEnv> {
const routes = new Hono<AppEnv>();

routes.post("/", async (c) => {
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
  if (record.seats) record.seats = plausibleMoveCounts(record.seats, record.moves.length);
  const seatUserIds = (record.seats ?? []).flatMap((s) => (s.userId === null ? [] : [s.userId]));
  // Người gửi ván phải là một trong các người chơi được khai; không ai được ghi ván thay tên người khác.
  if (seatUserIds.length > 0 && !seatUserIds.includes(user.id)) {
    throw new ApiError(403, "forbidden_seat", "Người gửi ván phải chiếm một trong các ghế.");
  }
  const recent = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_games WHERE created_by = ? AND created_at > ?")
    .bind(user.id, Date.now() - DAY_MS)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_GAMES_PER_DAY) {
    throw new ApiError(409, "too_many_games", `Đã ghi tối đa ${MAX_GAMES_PER_DAY} ván trong 24 giờ; hãy thử lại sau.`);
  }
  // Phát lại bằng engine; ván sai bị từ chối (422) trước khi ghi.
  const { verified } = await verify(record);
  const id = crypto.randomUUID();
  const variant = record.preset !== undefined || record.params !== undefined
    ? JSON.stringify({ preset: record.preset ?? null, params: record.params ?? {} })
    : null;
  const now = Date.now();
  const insert = c.env.DB.prepare(
    `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, ranked, verified, created_by, created_at, seats, variant)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
  ).bind(
    id,
    record.gameId,
    record.specHash,
    record.seed,
    record.players,
    JSON.stringify(record.moves),
    JSON.stringify(record.result),
    verified ? 1 : 0,
    user.id,
    now,
    record.seats ? JSON.stringify(record.seats) : null,
    variant,
  );
  // Kết quả vào sổ (chưa xác thực) cùng giao dịch với ván.
  await c.env.DB.batch([insert, ...recordResultStmts(c.env.DB, now, "g.id = ?2", id)]);
  // Ván tự khai qua POST /api/games KHÔNG tính hạng, kể cả khi mọi ghế là người dùng thật: engine chỉ chứng minh
  // ván đúng luật, không chứng minh người ở các ghế khác đã thực sự chơi (người gửi có thể tự đi thay họ để hạ hạng
  // bất kỳ ai). Ván người-người tính hạng chỉ qua /api/matches, nơi máy chủ chứng kiến từng nước.
  const ranked = false;
  return c.json({ id, verified, ranked }, 201);
});

routes.get("/:id", async (c) => {
  // Quá hạn giữ lịch sử thì không còn xem được, kể cả khi cron chưa chạy.
  const row = await c.env.DB.prepare("SELECT * FROM game_master_games WHERE id = ? AND created_at > ?")
    .bind(c.req.param("id"), Date.now() - RETENTION_MS)
    .first<GameRow>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy ván.");
  return c.json({
    id: row.id,
    gameId: row.game_id,
    specHash: row.spec_hash,
    seed: row.seed,
    players: row.players,
    moves: JSON.parse(row.moves) as unknown,
    result: JSON.parse(row.result) as unknown,
    ranked: row.ranked === 1,
    verified: row.verified === 1,
    createdBy: row.created_by,
    createdAt: row.created_at,
    seats: row.seats ? (JSON.parse(row.seats) as unknown) : null,
    ...variantDto(row.variant),
  });
});

return routes;
}

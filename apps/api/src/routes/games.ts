import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../errors";
import { requireUser } from "../session";
import type { AppEnv } from "../types";
import { applyRatingsForGame } from "../ratings/apply";
import { verifyRecord } from "../verify";

const MAX_MOVES = 2000;
const MAX_BODY_BYTES = 256 * 1024;
const U64_MAX = 18446744073709551615n;

/** Ghế i = người chơi i. `userId` là người dùng thật; `botLevel` là bot; cả hai null = ghế khách. */
export const SeatSchema = z
  .object({
    userId: z.string().min(1).max(64).nullable(),
    botLevel: z.number().int().min(0).max(100).nullable(),
  })
  .refine((s) => s.userId === null || s.botLevel === null, "ghế không thể vừa là người dùng vừa là bot");
export type Seat = z.infer<typeof SeatSchema>;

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
  const seatUserIds = (record.seats ?? []).flatMap((s) => (s.userId === null ? [] : [s.userId]));
  // Người gửi ván phải là một trong các người chơi được khai; không ai được ghi ván thay tên người khác.
  if (seatUserIds.length > 0 && !seatUserIds.includes(user.id)) {
    throw new ApiError(403, "forbidden_seat", "Người gửi ván phải chiếm một trong các ghế.");
  }
  const { verified } = await verify(record);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO games (id, game_id, spec_hash, seed, players, moves, result, ranked, verified, created_by, created_at, seats)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      record.gameId,
      record.specHash,
      record.seed,
      record.players,
      JSON.stringify(record.moves),
      JSON.stringify(record.result),
      verified ? 1 : 0,
      user.id,
      Date.now(),
      record.seats ? JSON.stringify(record.seats) : null,
    )
    .run();
  // Chỉ chạy khi verified (hiện luôn false vì Worker chưa phát lại ván bằng WASM).
  let ranked = false;
  if (verified) {
    const applied = await applyRatingsForGame(c.env.DB, {
      id,
      game_id: record.gameId,
      players: record.players,
      result: JSON.stringify(record.result),
      verified: 1,
      created_by: user.id,
      seats: record.seats ? JSON.stringify(record.seats) : null,
    });
    ranked = applied.status === "applied";
  }
  return c.json({ id, verified, ranked }, 201);
});

routes.get("/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM games WHERE id = ?").bind(c.req.param("id")).first<GameRow>();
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
  });
});

return routes;
}

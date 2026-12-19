import { Hono } from "hono";
import { z } from "zod";
import { ApiError } from "../errors";
import { requireUser } from "../session";
import type { AppEnv } from "../types";
import { verifyRecord } from "../verify";

const MAX_MOVES = 2000;
const MAX_BODY_BYTES = 256 * 1024;
const U64_MAX = 18446744073709551615n;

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
}

export const gameRoutes = new Hono<AppEnv>();

gameRoutes.post("/", async (c) => {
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
  const { verified } = await verifyRecord(record);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO games (id, game_id, spec_hash, seed, players, moves, result, ranked, verified, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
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
    )
    .run();
  return c.json({ id, verified, ranked: false }, 201);
});

gameRoutes.get("/:id", async (c) => {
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
  });
});

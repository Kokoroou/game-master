import { Hono, type Context } from "hono";
import { z } from "zod";
import { randomToken, sha256Hex } from "../crypto";
import { ApiError } from "../errors";
import { requireUser } from "../session";
import type { AppEnv } from "../types";

/** Quản lý khoá API bằng phiên đăng nhập (ADR 0013, mục 11); gắn dưới `/api/me/api-keys`. */
export const apiKeyRoutes = new Hono<AppEnv>();

export const MAX_API_KEYS = 5;

const CreateSchema = z.strictObject({
  name: z
    .string()
    .transform((s) => s.trim())
    .refine((s) => s.length > 0 && [...s].length <= 40 && !/\p{Cc}/u.test(s)),
});

interface KeyRow {
  id: string;
  name: string;
  hint: string;
  created_at: number;
  last_used_at: number | null;
}

const summary = (r: KeyRow) => ({ id: r.id, name: r.name, hint: r.hint, createdAt: r.created_at, lastUsedAt: r.last_used_at });

/** Tên khoá trong body `{ name }` của request tạo và đổi tên. */
async function readName(c: Context<AppEnv>): Promise<string> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
  }
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "invalid_request", "Cần đúng một trường name, từ 1 tới 40 ký tự.");
  return parsed.data.name;
}

const notFound = () => new ApiError(404, "not_found", "Không tìm thấy khoá.");

apiKeyRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const { results } = await c.env.DB.prepare(
    "SELECT id, name, hint, created_at, last_used_at FROM game_master_api_keys WHERE user_id = ? ORDER BY created_at DESC, id",
  )
    .bind(user.id)
    .all<KeyRow>();
  return c.json({ apiKeys: results.map(summary) });
});

apiKeyRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const name = await readName(c);
  const key = `gmk_${randomToken(32)}`;
  const row: KeyRow = { id: crypto.randomUUID(), name, hint: key.slice(-4), created_at: Date.now(), last_used_at: null };
  // Đếm và ghi trong một câu lệnh để hai request đồng thời không vượt trần.
  const { meta } = await c.env.DB.prepare(
    `INSERT INTO game_master_api_keys (id, user_id, key_hash, hint, name, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM game_master_api_keys WHERE user_id = ?2) < ?7`,
  )
    .bind(row.id, user.id, await sha256Hex(key), row.hint, row.name, row.created_at, MAX_API_KEYS)
    .run();
  if (meta.changes === 0) {
    throw new ApiError(409, "too_many_api_keys", `Mỗi tài khoản có tối đa ${MAX_API_KEYS} khoá. Hãy thu hồi bớt khoá cũ.`);
  }
  return c.json({ apiKey: summary(row), key }, 201);
});

apiKeyRoutes.patch("/:id", async (c) => {
  const user = requireUser(c);
  const name = await readName(c);
  const row = await c.env.DB.prepare(
    "UPDATE game_master_api_keys SET name = ? WHERE id = ? AND user_id = ? RETURNING id, name, hint, created_at, last_used_at",
  )
    .bind(name, c.req.param("id"), user.id)
    .first<KeyRow>();
  if (!row) throw notFound();
  return c.json({ apiKey: summary(row) });
});

apiKeyRoutes.delete("/:id", async (c) => {
  const user = requireUser(c);
  const { meta } = await c.env.DB.prepare("DELETE FROM game_master_api_keys WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), user.id)
    .run();
  if (meta.changes === 0) throw notFound();
  return c.body(null, 204);
});

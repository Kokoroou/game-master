import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AdminEnv } from "../admin/access";
import { requireAdminKey } from "../admin/apiKeyAdmin";
import { auditStmt } from "../admin/audit";
import { INSERT_SCORES, INSERT_UPLOAD, sha256Text, summariseUpload, uploadPath } from "../admin/botData";
import { MAX_RATINGS_BYTES, RatingsSchema } from "../admin/botRatings";
import { ledgerStmt } from "../admin/botResults";
import { bucketForWrite, commit, putObject } from "../admin/botStore";
import { ApiError } from "../errors";

/**
 * `POST /api/admin/bot-ratings`: tải lên kết quả đấu bot từ máy khác (script, notebook). Chỉ nhận khoá API của admin qua
 * `Authorization`; gắn trước middleware kiểm Origin và đọc phiên, nên cookie không có tác dụng và không có rủi ro CSRF.
 */
export const botRatingsRoutes = new Hono<AdminEnv>();

botRatingsRoutes.post(
  "/",
  requireAdminKey,
  bodyLimit({
    maxSize: MAX_RATINGS_BYTES,
    onError: () => {
      throw new ApiError(413, "too_large", "Dữ liệu gửi lên quá lớn.");
    },
  }),
  async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
    }
    const parsed = RatingsSchema.safeParse(body);
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`);
      throw new ApiError(400, "invalid_body", issues.join("; "));
    }
    const admin = c.get("admin");
    const db = c.env.DB;
    const bucket = await bucketForWrite(c.env);
    const now = Date.now();
    const games = parsed.data.scales.flatMap((s) => s.pairs).reduce((n, p) => n + p.a_wins + p.draws + p.b_wins, 0);
    const summary = { scales: parsed.data.scales.length, games };
    const data = JSON.stringify(parsed.data);
    const audit = auditStmt(db, admin, "bots.ratings", { type: "config", id: "bot-ratings" }, summary, now);
    let recorded: number;
    if (!bucket) {
      const [, ledger] = await db.batch([
        db.prepare("INSERT INTO game_master_bot_ratings (uploaded_by, created_at, data) VALUES (?, ?, ?)").bind(admin.userId, now, data),
        ledgerStmt(db, parsed.data, now),
        audit,
      ]);
      recorded = ledger!.meta.changes;
    } else {
      const sha = await sha256Text(data);
      const key = uploadPath(sha);
      await putObject(bucket, key, data, sha);
      const ref = `up:${crypto.randomUUID()}`;
      const { seed } = parsed.data;
      const statements = [
        db.prepare(INSERT_UPLOAD).bind(ref, admin.userId, now, seed, key, sha, new TextEncoder().encode(data).length, games),
        db.prepare(INSERT_SCORES).bind(JSON.stringify(summariseUpload(parsed.data, ref).scores)),
        audit,
      ];
      ({ added: recorded } = await commit(db, bucket, now, async () => ({
        ledgers: parsed.data.scales.map((s) => ({
          seed,
          scale: s.id,
          spec_hash: s.spec_hash,
          game: s.game,
          preset: s.preset,
          pairs: s.pairs.map((p) => ({ bot_a: p.a_bot, bot_b: p.b_bot, results: p.results })),
        })),
        timings: parsed.data.scales.filter((s) => s.timing?.length).map((s) => ({ seed, scale: s.id, runs: s.timing! })),
        statements,
      })));
    }
    return c.json({ ...summary, recorded, uploadedAt: now }, 201);
  },
);

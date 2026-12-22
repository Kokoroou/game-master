import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { adminEmailOf, parseAdminEmails, type AdminEnv } from "../admin/access";
import { auditStmt } from "../admin/audit";
import { MAX_RATINGS_BYTES, RatingsSchema } from "../admin/botRatings";
import { ledgerStmt } from "../admin/botResults";
import { sha256Hex } from "../crypto";
import { ApiError } from "../errors";
import { d1KeyStore } from "../v1/adapters/cloudflare/stores";

const KEY = /^Bearer +(gmk_[A-Za-z0-9_-]{43})$/i;

/**
 * `POST /api/admin/bot-ratings`: tải lên kết quả đấu bot từ máy khác (script, notebook). Chỉ nhận khoá API của admin qua
 * `Authorization`; gắn trước middleware kiểm Origin và đọc phiên, nên cookie không có tác dụng và không có rủi ro CSRF.
 */
export const botRatingsRoutes = new Hono<AdminEnv>();

botRatingsRoutes.post(
  "/",
  async (c, next) => {
    const key = KEY.exec(c.req.header("Authorization") ?? "")?.[1];
    const owner = key ? await d1KeyStore(c.env.DB).findOwner(await sha256Hex(key)) : null;
    if (!owner) throw new ApiError(401, "invalid_api_key", "Thiếu khoá API hoặc khoá không hợp lệ.");
    if (owner.locked) throw new ApiError(403, "account_locked", "Tài khoản đã bị khoá.");
    const email = await adminEmailOf(c.env.DB, owner.userId, parseAdminEmails(c.env.ADMIN_EMAILS));
    if (!email) throw new ApiError(403, "forbidden", "Chỉ khoá API của admin được tải kết quả lên.");
    c.set("admin", { userId: owner.userId, email });
    await next();
  },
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
    const now = Date.now();
    const games = parsed.data.scales.flatMap((s) => s.pairs).reduce((n, p) => n + p.a_wins + p.draws + p.b_wins, 0);
    const summary = { scales: parsed.data.scales.length, games };
    const [, ledger] = await db.batch([
      db
        .prepare("INSERT INTO game_master_bot_ratings (uploaded_by, created_at, data) VALUES (?, ?, ?)")
        .bind(admin.userId, now, JSON.stringify(parsed.data)),
      ledgerStmt(db, parsed.data, now),
      auditStmt(db, admin, "bots.ratings", { type: "config", id: "bot-ratings" }, summary, now),
    ]);
    return c.json({ ...summary, recorded: ledger!.meta.changes, uploadedAt: now }, 201);
  },
);

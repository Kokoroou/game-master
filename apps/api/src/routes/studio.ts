/**
 * Studio của người đăng nhập: luật bằng lời → Rule Spec (AI đề xuất, engine kiểm) và xếp hàng đánh giá cân bằng. Bot
 * không chạy trong Worker: máy chạy đấu nhận việc qua `/api/admin/studio-runner/*`. Mọi câu lệnh lọc theo `user_id`.
 *
 * - `GET    /api/studio`                    credit, bản nháp, việc, game gốc
 * - `POST   /api/studio/drafts`             `{title, rules, mode, base?}`; chạy AI ngay (tốn credit)
 * - `GET    /api/studio/drafts/:id`
 * - `PUT    /api/studio/drafts/:id/spec`    `{spec}`: lưu bản sửa tay và kiểm lại (không tốn credit)
 * - `DELETE /api/studio/drafts/:id`
 * - `POST   /api/studio/jobs`               `{draftId}`: xếp hàng đánh giá (tốn credit)
 * - `GET    /api/studio/jobs/:id`           kèm báo cáo
 * - `DELETE /api/studio/jobs/:id`           huỷ việc đang chờ (hoàn credit) hoặc xoá việc đã xong
 */
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { ApiError } from "../errors";
import { requireUser } from "../session";
import { AiError, aiProvider, type AiFactory } from "../studio/ai";
import { BASES } from "../studio/bases";
import { convertRules, type Conversion } from "../studio/convert";
import { charge, creditsOf, refundStmt } from "../studio/credits";
import { checkSpec, type Check } from "../studio/engine";
import {
  CONVERT_COST,
  DEFAULT_AI_DAILY_LIMIT,
  EVALUATE_COST,
  KEEP_MS,
  MAX_DRAFTS,
  MAX_OPEN_JOBS,
  MAX_QUEUED_JOBS,
  MAX_RULES_CHARS,
  MAX_SPEC_CHARS,
  MAX_TITLE,
} from "../studio/limits";
import type { AppEnv } from "../types";

const DraftBody = z.strictObject({
  title: z.string().trim().min(1).max(MAX_TITLE),
  rules: z.string().trim().min(10).max(MAX_RULES_CHARS),
  mode: z.enum(["variant", "new"]),
  base: z.string().max(64).nullish(),
});
const SpecBody = z.strictObject({ spec: z.string().min(2).max(MAX_SPEC_CHARS) });
const JobBody = z.strictObject({ draftId: z.string().min(1).max(64) });

async function body<T extends z.ZodType>(c: Context<AppEnv>, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(422, "invalid_body", `${issue?.path.join(".")}: ${issue?.message}`);
  }
  return parsed.data;
}

interface DraftRow {
  id: string;
  title: string;
  rules: string;
  mode: "variant" | "new";
  base_game: string | null;
  status: string;
  spec: string | null;
  check_json: string | null;
  model: string | null;
  attempts: number;
  created_at: number;
  updated_at: number;
  expires_at: number;
}
interface JobRow {
  id: string;
  draft_id: string | null;
  title: string;
  status: string;
  credits: number;
  report: string | null;
  error: string | null;
  created_at: number;
  finished_at: number | null;
}

const summary = (d: DraftRow) => ({
  id: d.id,
  title: d.title,
  mode: d.mode,
  base: d.base_game,
  status: d.status,
  updatedAt: d.updated_at,
  expiresAt: d.expires_at,
});
const draftView = (d: DraftRow) => ({
  ...summary(d),
  rules: d.rules,
  spec: d.spec,
  check: d.check_json ? (JSON.parse(d.check_json) as Check & { notes: string[] }) : null,
  model: d.model,
  attempts: d.attempts,
});
const jobView = (j: JobRow) => ({
  id: j.id,
  draftId: j.draft_id,
  title: j.title,
  status: j.status,
  error: j.error,
  createdAt: j.created_at,
  finishedAt: j.finished_at,
});

const newId = () => crypto.randomUUID().replaceAll("-", "");

async function loadDraft(db: D1Database, id: string, userId: string): Promise<DraftRow> {
  const row = await db
    .prepare("SELECT * FROM game_master_studio_drafts WHERE id = ? AND user_id = ? AND expires_at > ?")
    .bind(id, userId, Date.now())
    .first<DraftRow>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy bản nháp.");
  return row;
}

async function loadJob(db: D1Database, id: string, userId: string) {
  const row = await db
    .prepare("SELECT * FROM game_master_studio_jobs WHERE id = ? AND user_id = ? AND expires_at > ?")
    .bind(id, userId, Date.now())
    .first<JobRow & { credit_day: number }>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy việc đánh giá.");
  return row;
}

export function studioRoutes(ai: AiFactory = aiProvider) {
  const routes = new Hono<AppEnv>();
  routes.use(
    "*",
    bodyLimit({
      maxSize: 160 * 1024,
      onError: () => {
        throw new ApiError(413, "too_large", "Dữ liệu gửi lên quá lớn.");
      },
    }),
  );

  routes.get("/", async (c) => {
    const user = requireUser(c);
    const db = c.env.DB;
    const now = Date.now();
    const [drafts, jobs] = await db.batch([
      db.prepare("SELECT * FROM game_master_studio_drafts WHERE user_id = ? AND expires_at > ? ORDER BY updated_at DESC, id").bind(user.id, now),
      db
        .prepare(
          `SELECT id, draft_id, title, status, credits, error, created_at, finished_at FROM game_master_studio_jobs
           WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC, id LIMIT 50`,
        )
        .bind(user.id, now),
    ]);
    return c.json({
      credits: { ...(await creditsOf(db, user.id, now)), convertCost: CONVERT_COST, evaluateCost: EVALUATE_COST },
      limits: { rulesChars: MAX_RULES_CHARS, drafts: MAX_DRAFTS, openJobs: MAX_OPEN_JOBS },
      aiAvailable: ai(c.env) !== null,
      bases: [...BASES.values()].map(({ id, name }) => ({ id, name })),
      drafts: (drafts!.results as unknown as DraftRow[]).map(summary),
      jobs: (jobs!.results as unknown as JobRow[]).map(jobView),
    });
  });

  routes.post("/drafts", async (c) => {
    const user = requireUser(c);
    const { title, rules, mode, base } = await body(c, DraftBody);
    const baseId = mode === "variant" ? (base ?? "") : null;
    if (baseId !== null && !BASES.has(baseId)) throw new ApiError(422, "bad_base", "Không có game gốc này.");
    const provider = ai(c.env);
    if (!provider) throw new ApiError(503, "ai_unavailable", "Máy chủ chưa bật AI.");
    const db = c.env.DB;
    const now = Date.now();
    const count = await db
      .prepare("SELECT COUNT(*) AS n FROM game_master_studio_drafts WHERE user_id = ? AND expires_at > ?")
      .bind(user.id, now)
      .first<{ n: number }>();
    if (count!.n >= MAX_DRAFTS) throw new ApiError(409, "too_many_drafts", `Tối đa ${MAX_DRAFTS} bản nháp; hãy xoá bớt.`);
    const day = await charge(db, user.id, CONVERT_COST, now);
    const aiLimit = Number(c.env.STUDIO_AI_DAILY_LIMIT) || DEFAULT_AI_DAILY_LIMIT;
    const allowed = await db
      .prepare(
        `INSERT INTO game_master_studio_ai_days (day, calls) VALUES (?1, 1)
         ON CONFLICT (day) DO UPDATE SET calls = calls + 1 WHERE calls < ?2 RETURNING calls`,
      )
      .bind(day, aiLimit)
      .first();
    if (!allowed) {
      await refundStmt(db, user.id, day, CONVERT_COST).run();
      throw new ApiError(503, "ai_busy", "Hôm nay hệ thống đã hết lượt chuyển đổi bằng AI; hãy thử lại ngày mai.");
    }

    const id = newId();
    await db
      .prepare(
        `INSERT INTO game_master_studio_drafts (id, user_id, title, rules, mode, base_game, status, model, credit_day, created_at, updated_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'converting', ?7, ?8, ?9, ?9, ?10)`,
      )
      .bind(id, user.id, title, rules, mode, baseId, provider.model, day, now, now + KEEP_MS)
      .run();

    let result: Conversion;
    try {
      result = await convertRules(provider, { mode, base: baseId, rules, id: `u-${id.slice(0, 12)}` });
    } catch (e) {
      // Lỗi phía ta: hoàn credit và không để lại bản nháp.
      await db.batch([
        refundStmt(db, user.id, day, CONVERT_COST),
        db.prepare("DELETE FROM game_master_studio_drafts WHERE id = ?").bind(id),
      ]);
      if (!(e instanceof AiError)) throw e;
      console.error("studio ai", e.message);
      throw new ApiError(503, "ai_failed", "Không gọi được AI lúc này; credit đã được hoàn. Hãy thử lại sau.");
    }
    const check = { ...(result.check ?? { ok: false, errors: [], warnings: [], info: null }), notes: result.notes };
    await db
      .prepare("UPDATE game_master_studio_drafts SET status = ?, spec = ?, check_json = ?, attempts = ?, updated_at = ? WHERE id = ? AND user_id = ?")
      .bind(check.ok ? "valid" : "invalid", result.spec, JSON.stringify(check), result.attempts, Date.now(), id, user.id)
      .run();
    return c.json({ draft: draftView(await loadDraft(db, id, user.id)) }, 201);
  });

  routes.get("/drafts/:id", async (c) => {
    const user = requireUser(c);
    return c.json({ draft: draftView(await loadDraft(c.env.DB, c.req.param("id"), user.id)) });
  });

  routes.put("/drafts/:id/spec", async (c) => {
    const user = requireUser(c);
    const { spec } = await body(c, SpecBody);
    const db = c.env.DB;
    const draft = await loadDraft(db, c.req.param("id"), user.id);
    if (draft.status === "converting") throw new ApiError(409, "converting", "Bản nháp đang được chuyển đổi.");
    const check = { ...checkSpec(spec, draft.base_game), notes: [] };
    const now = Date.now();
    await db
      .prepare("UPDATE game_master_studio_drafts SET status = ?, spec = ?, check_json = ?, updated_at = ?, expires_at = ? WHERE id = ? AND user_id = ?")
      .bind(check.ok ? "valid" : "invalid", spec, JSON.stringify(check), now, now + KEEP_MS, draft.id, user.id)
      .run();
    return c.json({ draft: draftView(await loadDraft(db, draft.id, user.id)) });
  });

  routes.delete("/drafts/:id", async (c) => {
    const user = requireUser(c);
    const { meta } = await c.env.DB.prepare("DELETE FROM game_master_studio_drafts WHERE id = ? AND user_id = ? AND status <> 'converting'")
      .bind(c.req.param("id"), user.id)
      .run();
    if (!meta.changes) throw new ApiError(404, "not_found", "Không tìm thấy bản nháp.");
    return c.body(null, 204);
  });

  routes.post("/jobs", async (c) => {
    const user = requireUser(c);
    const { draftId } = await body(c, JobBody);
    const db = c.env.DB;
    const draft = await loadDraft(db, draftId, user.id);
    // Kiểm lại bằng engine hiện tại: chỉ spec hợp lệ mới vào hàng đợi.
    const check = draft.spec ? checkSpec(draft.spec, draft.base_game) : null;
    if (!check?.ok || !check.info) throw new ApiError(422, "invalid_spec", "Spec chưa hợp lệ; sửa và kiểm lại trước khi đánh giá.");
    const now = Date.now();
    const day = await charge(db, user.id, EVALUATE_COST, now);
    const id = newId();
    const { meta } = await db
      .prepare(
        `INSERT INTO game_master_studio_jobs (id, user_id, draft_id, title, spec, spec_hash, cells, players, status, credits, credit_day, created_at, updated_at, expires_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'queued', ?9, ?10, ?11, ?11, ?12
         WHERE (SELECT COUNT(*) FROM game_master_studio_jobs WHERE user_id = ?2 AND status IN ('queued', 'running')) < ?13
           AND (SELECT COUNT(*) FROM game_master_studio_jobs WHERE status = 'queued') < ?14`,
      )
      .bind(id, user.id, draft.id, draft.title, draft.spec, check.info.spec_hash, check.info.cells, check.info.players.min,
        EVALUATE_COST, day, now, now + KEEP_MS, MAX_OPEN_JOBS, MAX_QUEUED_JOBS)
      .run();
    if (!meta.changes) {
      await refundStmt(db, user.id, day, EVALUATE_COST).run();
      throw new ApiError(409, "too_many_jobs", `Bạn có tối đa ${MAX_OPEN_JOBS} việc đang mở, hoặc hàng đợi đang đầy.`);
    }
    return c.json({ job: jobView(await loadJob(db, id, user.id)) }, 201);
  });

  routes.get("/jobs/:id", async (c) => {
    const user = requireUser(c);
    const job = await loadJob(c.env.DB, c.req.param("id"), user.id);
    return c.json({ job: { ...jobView(job), report: job.report ? (JSON.parse(job.report) as unknown) : null } });
  });

  routes.delete("/jobs/:id", async (c) => {
    const user = requireUser(c);
    const db = c.env.DB;
    const job = await loadJob(db, c.req.param("id"), user.id);
    if (job.status === "running") throw new ApiError(409, "running", "Việc đang chạy, chưa huỷ được.");
    if (job.status === "queued") {
      const queued = "EXISTS (SELECT 1 FROM game_master_studio_jobs WHERE id = ? AND status = 'queued')";
      const [, update] = await db.batch([
        refundStmt(db, user.id, job.credit_day, job.credits, queued, job.id),
        db
          .prepare("UPDATE game_master_studio_jobs SET status = 'cancelled', updated_at = ?1, finished_at = ?1 WHERE id = ?2 AND status = 'queued'")
          .bind(Date.now(), job.id),
      ]);
      if (!update!.meta.changes) throw new ApiError(409, "running", "Việc vừa được máy chạy nhận.");
    } else {
      await db.prepare("DELETE FROM game_master_studio_jobs WHERE id = ? AND user_id = ?").bind(job.id, user.id).run();
    }
    return c.body(null, 204);
  });

  return routes;
}


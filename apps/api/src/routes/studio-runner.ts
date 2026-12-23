/**
 * `/api/admin/studio-runner/*`: máy chạy đấu (research/studio-eval/run.py) nhận việc, gia hạn lượt giữ và nộp báo cáo.
 * Chỉ nhận khoá API của admin. Máy chạy không biết người gửi việc là ai.
 */
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { AdminEnv } from "../admin/access";
import { requireAdminKey } from "../admin/apiKeyAdmin";
import { ApiError } from "../errors";
import { refundStmt } from "../studio/credits";
import { KEEP_MS, LEASE_MS, MAX_JOB_ATTEMPTS, MAX_REPORT_CHARS } from "../studio/limits";
import { failExhaustedJobs } from "../studio/store";

const Worker = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);
const Held = { job: z.string().min(1).max(64), lease: z.string().min(1).max(64) };

const Rate = z.object({ rate: z.number().min(0).max(1), ci95: z.tuple([z.number(), z.number()]) });
const Count = z.number().int().min(0).max(10_000_000);
const Length = z.object({ mean: z.number(), median: z.number(), p95: z.number(), min: z.number(), max: z.number() });
const Play = z.object({
  bot: z.string().max(32),
  games: Count,
  seats: z.array(Rate).min(2).max(4),
  draws: Rate,
  truncated: Rate,
  length: Length,
});
/** Chỉ các số mà trang hiển thị; trường lạ bị bỏ. */
export const Report = z.object({
  players: z.number().int().min(2).max(4),
  cells: Count,
  random: Play,
  strong: Play.nullable(),
  skill: z.object({ bot: z.string().max(32), games: Count, wins: Rate, draws: Rate, fairShare: z.number().min(0).max(1) }),
});

const ClaimBody = z.strictObject({ worker: Worker });
const RenewBody = z.strictObject(Held);
const ResultBody = z.union([
  z.strictObject({ ...Held, report: Report }),
  // `timeout` và `engine` do spec; `runner` do máy chạy (hoàn credit).
  z.strictObject({ ...Held, error: z.enum(["timeout", "engine", "runner"]) }),
]);

async function body<T extends z.ZodType>(c: Context<AdminEnv>, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, "invalid_body", "Body không hợp lệ.");
  return parsed.data;
}

export const studioRunnerRoutes = new Hono<AdminEnv>();

studioRunnerRoutes.use(
  "*",
  requireAdminKey,
  bodyLimit({
    maxSize: 64 * 1024,
    onError: () => {
      throw new ApiError(413, "too_large", "Dữ liệu gửi lên quá lớn.");
    },
  }),
);

studioRunnerRoutes.post("/claim", async (c) => {
  const { worker } = await body(c, ClaimBody);
  const db = c.env.DB;
  const now = Date.now();
  await failExhaustedJobs(db, now);
  const lease = crypto.randomUUID();
  // Một lệnh ghi: hai máy không thể nhận cùng một việc. Việc của tài khoản bị khoá không được chạy.
  const job = await db
    .prepare(
      `UPDATE game_master_studio_jobs SET status = 'running', lease = ?1, worker = ?2, lease_until = ?3, attempts = attempts + 1, updated_at = ?4
       WHERE id = (SELECT j.id FROM game_master_studio_jobs j
         WHERE (j.status = 'queued' OR (j.status = 'running' AND j.lease_until < ?4)) AND j.attempts < ?5 AND j.expires_at > ?4
           AND NOT EXISTS (SELECT 1 FROM game_master_user_bans b WHERE b.user_id = j.user_id)
         ORDER BY j.created_at, j.id LIMIT 1)
       RETURNING id, spec, cells, players`,
    )
    .bind(lease, worker, now + LEASE_MS, now, MAX_JOB_ATTEMPTS)
    .first<{ id: string; spec: string; cells: number; players: number }>();
  return c.json({ job: job ? { ...job, lease } : null, leaseMs: LEASE_MS });
});

studioRunnerRoutes.post("/renew", async (c) => {
  const { job, lease } = await body(c, RenewBody);
  const now = Date.now();
  const { meta } = await c.env.DB.prepare(
    "UPDATE game_master_studio_jobs SET lease_until = ?, updated_at = ? WHERE id = ? AND lease = ? AND status = 'running'",
  )
    .bind(now + LEASE_MS, now, job, lease)
    .run();
  if (!meta.changes) throw new ApiError(409, "lease_lost", "Việc này không còn do máy này giữ.");
  return c.json({ ok: true });
});

studioRunnerRoutes.post("/result", async (c) => {
  const input = await body(c, ResultBody);
  const db = c.env.DB;
  const now = Date.now();
  const report = "report" in input ? JSON.stringify(input.report) : null;
  if (report && report.length > MAX_REPORT_CHARS) throw new ApiError(413, "too_large", "Báo cáo quá lớn.");
  const error = "error" in input ? input.error : null;
  const held = "EXISTS (SELECT 1 FROM game_master_studio_jobs WHERE id = ? AND lease = ? AND status = 'running')";
  const row = await db
    .prepare("SELECT user_id, credits, credit_day FROM game_master_studio_jobs WHERE id = ? AND lease = ? AND status = 'running'")
    .bind(input.job, input.lease)
    .first<{ user_id: string; credits: number; credit_day: number }>();
  if (!row) throw new ApiError(409, "lease_lost", "Việc này không còn do máy này giữ.");
  const finish = db
    .prepare(
      `UPDATE game_master_studio_jobs SET status = ?, report = ?, error = ?, lease = NULL, updated_at = ?, finished_at = ?, expires_at = ?
       WHERE id = ? AND lease = ? AND status = 'running'`,
    )
    .bind(report ? "done" : "failed", report, error, now, now, now + KEEP_MS, input.job, input.lease);
  const results = await db.batch(
    error === "runner" ? [refundStmt(db, row.user_id, row.credit_day, row.credits, held, input.job, input.lease), finish] : [finish],
  );
  if (!results.at(-1)!.meta.changes) throw new ApiError(409, "lease_lost", "Việc này không còn do máy này giữ.");
  return c.json({ ok: true });
});

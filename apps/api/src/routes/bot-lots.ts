import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { AdminEnv } from "../admin/access";
import { requireAdminKey } from "../admin/apiKeyAdmin";
import { cancelLotsStmt, claimLot, heldLots, LEASE_MS, loadPairs, MAX_LOT_GAMES, planLots, type PairRow } from "../admin/botLots";
import { LEGACY_TIMING, mergeResults, type LegacyTimingRow, type Timing, type TimingEntry } from "../admin/botData";
import { Bot, Id, TimingRun } from "../admin/botRatings";
import { bucketForWrite, commit, readObject, recordedPairs, unavailable } from "../admin/botStore";
import { ApiError } from "../errors";
import type { Bindings } from "../types";

const MAX_BYTES = 512 * 1024;

const Seed = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const Worker = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);
const Build = z.string().regex(/^[0-9a-f]{8,64}$/);
const LotId = z.number().int().min(1);

/** Máy bản mới khai `builds` (một mã cho mỗi thang); máy bản cũ khai `build` chung. Đúng một trong hai. */
const BUILD_FIELDS = { build: Build.optional(), builds: z.record(Id, Build).optional() };
const oneBuild = (b: { build?: string; builds?: Record<string, string> }) => (b.build === undefined) !== (b.builds === undefined);
const ONE_BUILD = { message: "cần đúng một trong build, builds" };

const PlanBody = z.strictObject({
  seed: Seed,
  ...BUILD_FIELDS,
  pairs: z
    .array(
      z.strictObject({
        scale: Id,
        game: Id,
        preset: Id.nullable(),
        spec_hash: z.string().regex(/^[0-9a-f]{64}$/),
        bot_a: Bot,
        bot_b: Bot,
        results: z.string().min(1).max(20_000).regex(/^[abdt-]+$/),
      }),
    )
    .min(1)
    .max(3000),
}).refine(oneBuild, ONE_BUILD);
const ClaimBody = z.strictObject({
  seed: Seed,
  ...BUILD_FIELDS,
  worker: Worker,
  threads: z.number().int().min(1).max(256),
  seconds: z.number().int().min(10).max(600),
  scales: z.array(Id).min(1).max(100),
}).refine(oneBuild, ONE_BUILD);
const RenewBody = z.strictObject({ lot: LotId, worker: Worker });
const SubmitBody = z.strictObject({
  lot: LotId,
  worker: Worker,
  results: z.string().min(1).max(MAX_LOT_GAMES).regex(/^[abdt]+$/),
  seconds: z.number().min(0).max(1_000_000),
  threads: z.number().int().min(1).max(256),
  timing: z.array(TimingRun).max(2).default([]),
});
const ReleaseBody = z.strictObject({ seed: Seed, worker: Worker.optional() });
const ResultsBody = z.strictObject({ seed: Seed, scales: z.array(Id).min(1).max(100) });

async function body<T extends z.ZodType>(c: Context<AdminEnv>, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new ApiError(400, "invalid_body", issues.join("; "));
  }
  return parsed.data;
}

const otherBuild = (scale: string | null, build: string) =>
  new ApiError(
    409,
    "other_build",
    `Máy chủ đang giao bản build ${build.slice(0, 12)}${scale ? ` cho ${scale}` : ""}. Chạy đúng bản đó, hoặc đổi bản build ở trang quản trị.`,
  );

/**
 * Máy chạy đúng bản build máy chủ đang giao cho các thang nó hỏi. Bản mới chốt mã theo từng thang; bản cũ chốt một mã
 * chung. Hai kiểu không so được với nhau nên một thang chỉ theo một kiểu: máy bản mới phải chờ khi máy bản cũ còn giữ
 * hay vừa nộp lô của thang đó (trong hạn khoá).
 */
async function requireBuild(db: D1Database, seed: number, build: string | undefined, builds: Record<string, string> | undefined, scales: string[], now: number) {
  const list = JSON.stringify(scales);
  const fixedRows = async () => {
    const { results } = await db
      .prepare("SELECT scale, build FROM game_master_bot_scale_builds WHERE seed = ? AND scale IN (SELECT value FROM json_each(?))")
      .bind(seed, list)
      .all<{ scale: string; build: string }>();
    return new Map(results.map((r) => [r.scale, r.build]));
  };
  const fixed = await fixedRows();
  if (builds === undefined) {
    for (const [scale, theirs] of fixed) throw otherBuild(scale, theirs);
    await db.prepare("INSERT OR IGNORE INTO game_master_bot_campaigns (seed, build, created_at) VALUES (?, ?, ?)").bind(seed, build, now).run();
    const row = await db.prepare("SELECT build FROM game_master_bot_campaigns WHERE seed = ?").bind(seed).first<{ build: string }>();
    if (row && row.build !== build) throw otherBuild(null, row.build);
    return;
  }
  const missing = scales.filter((s) => builds[s] === undefined);
  if (missing.length) throw new ApiError(400, "invalid_body", `builds: thiếu ${missing.join(", ")}`);
  const fresh = scales.filter((s) => !fixed.has(s));
  if (fresh.length) {
    const old = await db
      .prepare(
        `SELECT scale FROM game_master_bot_lots
         WHERE seed = ?1 AND state <> 'cancelled' AND expires_at > ?2 AND scale IN (SELECT value FROM json_each(?3))
           AND EXISTS (SELECT 1 FROM game_master_bot_campaigns WHERE seed = ?1) LIMIT 1`,
      )
      .bind(seed, now, JSON.stringify(fresh))
      .first<{ scale: string }>();
    if (old) throw new ApiError(409, "other_build", `Máy chạy bản cũ đang đấu ${old.scale}. Chờ máy đó xong, hoặc đổi bản build ở trang quản trị.`);
    await db
      .prepare(
        `INSERT OR IGNORE INTO game_master_bot_scale_builds (seed, scale, build, created_at)
         SELECT ?1, value ->> 0, value ->> 1, ?2 FROM json_each(?3) WHERE true`,
      )
      .bind(seed, now, JSON.stringify(fresh.map((s) => [s, builds[s]])))
      .run();
  }
  for (const [scale, theirs] of await fixedRows()) if (theirs !== builds[scale]) throw otherBuild(scale, theirs);
}

/** `/api/admin/bot-lots/*`: máy chạy đấu xin việc, gia hạn, nộp và trả lô. Chỉ nhận khoá API của admin. */
export const botLotsRoutes = new Hono<AdminEnv>();

botLotsRoutes.use(
  "*",
  requireAdminKey,
  bodyLimit({
    maxSize: MAX_BYTES,
    onError: () => {
      throw new ApiError(413, "too_large", "Dữ liệu gửi lên quá lớn.");
    },
  }),
);

/**
 * Khai các cặp của kế hoạch kèm ván máy này đã có: cặp mới được thêm, ván máy chủ chưa biết được điền vào. Bộ luật của một
 * cặp đổi thì kết quả cũ của cặp đó trên bảng chia việc bị bỏ.
 */
botLotsRoutes.post("/plan", async (c) => {
  const { seed, build, builds, pairs } = await body(c, PlanBody);
  const db = c.env.DB;
  const now = Date.now();
  await requireBuild(db, seed, build, builds, [...new Set(pairs.map((p) => p.scale))], now);

  const stored = new Map((await loadPairs(db, seed, [...new Set(pairs.map((p) => p.scale))])).map((p) => [`${p.scale}|${p.bot_a}|${p.bot_b}`, p]));
  // Ván đã có trong sổ (ví dụ từ bản tải lên không qua chia việc) được điền sẵn để không giao đấu lại.
  const scales = new Map(pairs.map((p) => [`${p.scale}|${p.spec_hash}`, [p.scale, p.spec_hash] as [string, string]]));
  const recorded = new Map<string, string>();
  for (const r of await recordedPairs(db, await bucketForWrite(c.env), seed, [...scales.values()])) {
    // Sổ có thể ghi cặp theo chiều ngược lại: đổi chỗ thắng của hai bên.
    const swapped = r.results.replace(/[ab]/g, (ch) => (ch === "a" ? "b" : "a"));
    for (const [a, b, results] of [[r.bot_a, r.bot_b, r.results], [r.bot_b, r.bot_a, swapped]] as const) {
      const id = `${r.scale}|${r.spec_hash}|${a}|${b}`;
      recorded.set(id, mergeResults(recorded.get(id) ?? "", results));
    }
  }
  const rows = pairs.map((p, position) => {
    const old = stored.get(`${p.scale}|${p.bot_a}|${p.bot_b}`);
    const kept = old && old.spec_hash === p.spec_hash ? old.results : "";
    const own = mergeResults(kept, p.results);
    const known = recorded.get(`${p.scale}|${p.spec_hash}|${p.bot_a}|${p.bot_b}`) ?? "";
    // Sổ không làm cặp dài quá kế hoạch.
    const results = mergeResults(own, known.slice(0, own.length));
    return [p.scale, p.bot_a, p.bot_b, p.game, p.preset, p.spec_hash, results, position, old?.results ?? null];
  });
  // Dòng đổi giữa lúc đọc và ghi (một lô vừa nộp) được giữ nguyên.
  await db
    .prepare(
      `INSERT INTO game_master_bot_pairs (seed, scale, bot_a, bot_b, game, preset, spec_hash, results, position)
       SELECT ?1, value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5, value ->> 6, value ->> 7
       FROM json_each(?2) WHERE true
       ON CONFLICT (seed, scale, bot_a, bot_b) DO UPDATE SET
         game = excluded.game, preset = excluded.preset, spec_hash = excluded.spec_hash, results = excluded.results, position = excluded.position
       WHERE game_master_bot_pairs.results IS (SELECT value ->> 8 FROM json_each(?2) WHERE key = excluded.position)`,
    )
    .bind(seed, JSON.stringify(rows))
    .run();
  return c.json({ pairs: rows.length });
});

botLotsRoutes.post("/claim", async (c) => {
  const { seed, build, builds, worker, threads, seconds, scales } = await body(c, ClaimBody);
  const db = c.env.DB;
  const now = Date.now();
  // Chưa khai kế hoạch (hoặc vừa đổi bản build) thì không được tự chốt bản build bằng một lần xin việc.
  const planned = builds
    ? await db
        .prepare("SELECT COUNT(*) AS n FROM game_master_bot_scale_builds WHERE seed = ? AND scale IN (SELECT value FROM json_each(?))")
        .bind(seed, JSON.stringify(scales))
        .first<{ n: number }>()
        .then((r) => r!.n === new Set(scales).size)
    : (await db.prepare("SELECT 1 FROM game_master_bot_campaigns WHERE seed = ?").bind(seed).first()) !== null;
  if (!planned) throw new ApiError(409, "no_plan", "Chưa khai kế hoạch đấu (hoặc vừa đổi bản build): gọi /plan trước.");
  await requireBuild(db, seed, build, builds, scales, now);

  const pairs = await loadPairs(db, seed, scales);
  const candidates = planLots(pairs, await heldLots(db, seed, now), seconds, threads);
  for (const lot of candidates.slice(0, 5)) {
    const id = await claimLot(db, seed, lot, worker, now);
    if (id === null) continue;
    const { scale, bot_a, bot_b } = lot.pair;
    return c.json({ lot: { id, scale, bot_a, bot_b, from: lot.from, count: lot.count }, leaseMs: LEASE_MS });
  }
  // Còn ván chưa đấu nhưng máy khác đang giữ: chờ, không phải đã xong.
  return c.json({ lot: null, pending: pairs.reduce((n, p) => n + (p.results.split("-").length - 1), 0) });
});

botLotsRoutes.post("/renew", async (c) => {
  const { lot, worker } = await body(c, RenewBody);
  const now = Date.now();
  const res = await c.env.DB.prepare("UPDATE game_master_bot_lots SET renewed_at = ?, expires_at = ? WHERE id = ? AND worker = ? AND state = 'claimed'")
    .bind(now, now + LEASE_MS, lot, worker)
    .run();
  if (res.meta.changes === 0) throw new ApiError(409, "lot_gone", "Lô đã bị huỷ hoặc đã nộp.");
  return c.json({ expiresAt: now + LEASE_MS });
});

interface Claimed extends PairRow {
  seed: number;
  from_index: number;
  count: number;
  state: string;
}

/** Nộp kết quả một lô: mỗi lô nhận một lần, nộp muộn vẫn nhận nếu lô chưa bị huỷ. */
botLotsRoutes.post("/submit", async (c) => {
  const { lot, worker, results, seconds, threads, timing } = await body(c, SubmitBody);
  const db = c.env.DB;
  const bucket = await bucketForWrite(c.env);
  const now = Date.now();
  const claimed = async () => {
    const row = await db
      .prepare(
        `SELECT l.seed, l.scale, l.bot_a, l.bot_b, l.from_index, l.count, l.state, p.spec_hash, p.game, p.preset, p.results, p.ms
         FROM game_master_bot_lots l
         JOIN game_master_bot_pairs p ON p.seed = l.seed AND p.scale = l.scale AND p.bot_a = l.bot_a AND p.bot_b = l.bot_b AND p.spec_hash = l.spec_hash
         WHERE l.id = ? AND l.worker = ?`,
      )
      .bind(lot, worker)
      .first<Claimed>();
    if (!row || row.state !== "claimed") throw new ApiError(409, "lot_gone", "Lô đã bị huỷ hoặc đã nộp.");
    if (results.length !== row.count) throw new ApiError(400, "invalid_body", `Lô có ${row.count} ván.`);
    return row;
  };

  // Mọi lệnh ghi cùng một điều kiện và chạy trong một giao dịch, nên nộp hai lần không cộng hai lần.
  const open = "EXISTS (SELECT 1 FROM game_master_bot_lots WHERE id = ?1 AND state = 'claimed')";
  const pairStmt = (row: Claimed) =>
    db
      .prepare(
        `UPDATE game_master_bot_pairs SET results = substr(results, 1, ?6) || ?7 || substr(results, ?6 + length(?7) + 1), ms = ?8
         WHERE seed = ?2 AND scale = ?3 AND bot_a = ?4 AND bot_b = ?5 AND ${open}`,
      )
      .bind(lot, row.seed, row.scale, row.bot_a, row.bot_b, row.from_index, results, Math.max((seconds * 1000 * Math.min(threads, row.count)) / row.count, 0.001));
  const doneStmt = db.prepare("UPDATE game_master_bot_lots SET state = 'done', done_at = ?2 WHERE id = ?1 AND state = 'claimed'").bind(lot, now);

  if (bucket) {
    await commit(db, bucket, now, async () => {
      const row = await claimed();
      return {
        ledgers: [
          {
            seed: row.seed,
            scale: row.scale,
            spec_hash: row.spec_hash,
            game: row.game,
            preset: row.preset,
            pairs: [{ bot_a: row.bot_a, bot_b: row.bot_b, results: "-".repeat(row.from_index) + results }],
          },
        ],
        timings: timing.length ? [{ seed: row.seed, scale: row.scale, runs: timing }] : [],
        statements: [pairStmt(row), doneStmt],
        guard: { sql: "EXISTS (SELECT 1 FROM game_master_bot_lots WHERE id = ?1 AND state = 'claimed')", binds: [lot] },
      };
    });
    return c.json({ accepted: results.length });
  }

  const row = await claimed();
  await db.batch([
    pairStmt(row),
    db
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < length(?10))
         INSERT OR IGNORE INTO game_master_bot_results
           (scale, game, preset, spec_hash, seed, bot_a, bot_b, game_index, first_seat, result, recorded_at)
         SELECT ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 + i, CASE (?9 + i) % 2 WHEN 0 THEN 'a' ELSE 'b' END, substr(?10, i + 1, 1), ?11
         FROM n WHERE ${open} ORDER BY i`,
      )
      .bind(lot, row.scale, row.game, row.preset, row.spec_hash, row.seed, row.bot_a, row.bot_b, row.from_index, results, now),
    ...timing.map((t) =>
      db
        .prepare(
          `INSERT INTO game_master_bot_timing (seed, scale, run, bot, speed, moves, bins)
           SELECT ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE ${open}
           ON CONFLICT (seed, scale, run, bot) DO UPDATE SET speed = excluded.speed, moves = excluded.moves, bins = excluded.bins
           WHERE excluded.moves > game_master_bot_timing.moves`,
        )
        .bind(lot, row.seed, row.scale, t.run, t.bot, t.speed, t.bins.reduce((n, x) => n + x, 0), JSON.stringify(t.bins)),
    ),
    doneStmt,
  ]);
  return c.json({ accepted: results.length });
});

/** Trả lô (của một máy, hoặc mọi lô của kế hoạch): dùng khi dừng script hay sau khi mất phiên. */
botLotsRoutes.post("/release", async (c) => {
  const { seed, worker } = await body(c, ReleaseBody);
  const res = await cancelLotsStmt(c.env.DB, { seed, worker }).run();
  return c.json({ cancelled: res.meta.changes });
});

/** Lượt đo của một kế hoạch: từ R2 với thang đã có object, còn lại từ bảng cũ. */
async function loadTiming(env: Bindings, seed: number, scales: string[]) {
  const { results: pointers } = await env.DB.prepare(
    "SELECT scale, r2_key, sha256 FROM game_master_bot_objects WHERE kind = 'timing' AND seed = ? AND scale IN (SELECT value FROM json_each(?))",
  )
    .bind(seed, JSON.stringify(scales))
    .all<{ scale: string; r2_key: string; sha256: string }>();
  const out: (TimingEntry & { scale: string })[] = [];
  for (const p of pointers) {
    const text = env.BOT_DATA ? await readObject(env.BOT_DATA, p.r2_key, p.sha256) : null;
    if (text === null) throw unavailable();
    out.push(...(JSON.parse(text) as Timing).runs.map((r) => ({ scale: p.scale, ...r })));
  }
  const legacy = scales.filter((s) => !pointers.some((p) => p.scale === s)).map((s) => [seed, s]);
  const { results: rows } = await env.DB.prepare(LEGACY_TIMING).bind(JSON.stringify(legacy)).all<LegacyTimingRow>();
  out.push(...rows.map((t) => ({ scale: t.scale, run: t.run, bot: t.bot, speed: t.speed, bins: JSON.parse(t.bins) as number[] })));
  const order = (t: (typeof out)[number]) => `${t.scale}|${t.run}|${t.bot}`;
  return out.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));
}

/** Ván của mọi máy, để máy đang chạy gộp lại và tính điểm. */
botLotsRoutes.post("/results", async (c) => {
  const { seed, scales } = await body(c, ResultsBody);
  const db = c.env.DB;
  const pairs = await loadPairs(db, seed, scales);
  const times = await loadTiming(c.env, seed, scales);
  return c.json({
    pairs: pairs.map(({ scale, bot_a, bot_b, spec_hash, results }) => ({ scale, bot_a, bot_b, spec_hash, results })),
    timing: times,
  });
});

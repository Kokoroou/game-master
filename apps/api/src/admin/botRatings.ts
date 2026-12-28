/**
 * Elo và OpenSkill của bot do `gm ratings` sinh ra (crates/gm-bot/src/ratings.rs, file `<out>.json`). Máy chủ không tính
 * lại điểm, chỉ kiểm hình dạng và số ván khớp với kết quả từng ván. Điểm chỉ trả cho admin.
 */
import { z } from "zod";
import { readObject } from "./botStore";
import { recordError } from "./errorLog";

export const RATINGS_SCHEMA = 1;
/** File đầy đủ, kể cả kết quả từng ván, khoảng vài trăm KB. */
export const MAX_RATINGS_BYTES = 1024 * 1024;

export const Id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
const Version = z.string().regex(/^\d{1,3}\.\d{1,3}$/);
export const Bot = z.string().regex(/^(random|theory|greedy|(alphabeta|retro|expectiminimax):\d{1,7}|(mcts|guided):\d{1,7}(:\d{1,3}(\.\d{1,6})?)?)$/);
const Entry = z.union([Version, Bot]);
const Count = z.number().int().min(0).max(1_000_000);
const Elo = z.number().min(-10_000).max(10_000);

/** Số ô của biểu đồ thời gian mỗi nước (crates/gm-bot/src/timing.rs). */
const TIMING_BINS = 48;
const Share = z.number().min(0).max(1);

const OpenSkill = z.strictObject({
  mu: z.number().min(-1000).max(1000),
  sigma: z.number().min(0).max(100),
  ordinal: z.number().min(-1000).max(1000),
  status: z.enum(["unranked", "provisional", "ranked", "established"]),
  wins: Count,
  draws: Count,
  losses: Count,
  opponents: Count,
  first_games: Count,
});

const Balance = z.strictObject({
  games: Count,
  first_score: Share,
  draw_rate: Share,
  advantage: z.enum(["balanced", "slight", "large", "decisive"]).nullable(),
});

/** Thời gian mỗi nước của một bot trong một lần chạy. */
export const TimingRun = z.strictObject({
  run: z.string().regex(/^[0-9a-f-]{1,64}$/),
  bot: Bot,
  speed: z.number().positive().max(10_000),
  bins: z.array(z.number().int().min(0).max(1_000_000_000)).length(TIMING_BINS),
});

const BotRating = z
  .strictObject({
    version: Version,
    bot: Bot,
    bound: z.enum(["anchor", "estimate", "at_least", "unmeasured"]),
    elo: Elo.nullable(),
    ci95: z.tuple([Elo.nullable(), Elo.nullable()]),
    games: Count,
    openskill: OpenSkill.optional(),
  })
  .refine((b) => !b.openskill || b.openskill.wins + b.openskill.draws + b.openskill.losses === b.games, "thắng, hoà, thua không khớp số ván")
  .refine((b) => (b.bound === "unmeasured") === (b.elo === null), "elo phải trống đúng khi chưa đo")
  .refine((b) => b.bound !== "estimate" || (b.ci95[0] !== null && b.ci95[1] !== null), "thiếu khoảng tin cậy");

const letters = (s: string, set: string) => [...s].filter((ch) => set.includes(ch)).length;

const Pair = z
  .strictObject({
    a: Entry,
    b: Entry,
    a_bot: Bot,
    b_bot: Bot,
    a_wins: Count,
    draws: Count,
    b_wins: Count,
    truncated: Count,
    results: z.string().max(20_000).regex(/^[abdt-]*$/),
  })
  .refine(
    (p) =>
      p.a_wins === letters(p.results, "a") &&
      p.b_wins === letters(p.results, "b") &&
      p.draws === letters(p.results, "dt") &&
      p.truncated === letters(p.results, "t"),
    "số ván không khớp results",
  );

const Scale = z
  .strictObject({
    id: Id,
    name: z.string().min(1).max(40).regex(/^[A-Za-z0-9' -]+$/),
    game: Id,
    preset: Id.nullable(),
    spec_hash: z.string().regex(/^[0-9a-f]{64}$/),
    bots: z.array(BotRating).min(1).max(50),
    pairs: z.array(Pair).max(200),
    balance: Balance.optional(),
    timing: z.array(TimingRun).max(2000).optional(),
  })
  .refine((s) => new Set(s.bots.map((b) => b.version)).size === s.bots.length, "phiên bản bị lặp")
  .refine(
    (s) =>
      s.bots.every(
        (b) => b.games === s.pairs.filter((p) => p.a === b.version || p.b === b.version).reduce((n, p) => n + p.a_wins + p.draws + p.b_wins, 0),
      ),
    "số ván của bot không khớp các cặp",
  );

export const RatingsSchema = z.strictObject({
  schema: z.literal(RATINGS_SCHEMA),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  anchor_elo: z.literal(1000),
  scales: z
    .array(Scale)
    .min(1)
    .max(100)
    .refine((s) => new Set(s.map((x) => x.id)).size === s.length, "thang bị lặp"),
});
export type Ratings = z.infer<typeof RatingsSchema>;

export interface StoredRatings {
  data: Ratings;
  uploadedAt: number;
}

/** Một thang có ván nào chưa, tính trong SQL trên JSON của bảng cũ. */
const LEGACY_SCALES = `SELECT 'legacy:' || r.id AS ref, r.created_at, s.value ->> 'id' AS scale,
    EXISTS (SELECT 1 FROM json_each(s.value, '$.pairs') p WHERE p.value ->> 'results' GLOB '*[abdt]*') AS played
  FROM game_master_bot_ratings r, json_each(r.data, '$.scales') s
  WHERE r.data <> '' AND NOT EXISTS (SELECT 1 FROM game_master_bot_uploads u WHERE u.ref = 'legacy:' || r.id)`;

const UPLOAD_SCALES = `SELECT u.ref, u.created_at, s.scale, MAX(s.games) > 0 AS played
  FROM game_master_bot_scores s JOIN game_master_bot_uploads u ON u.ref = s.ref
  GROUP BY u.ref, s.scale`;

interface ScaleSource {
  ref: string;
  created_at: number;
  scale: string;
  played: number;
}

/**
 * JSON của các bản tải lên: ở R2, hoặc còn trong bảng cũ. Hai truy vấn cho mọi bản: gói Workers miễn phí chỉ cho 50 truy
 * vấn D1 mỗi request, mà mỗi game có thể lấy từ một bản khác nhau.
 */
async function uploadTexts(db: D1Database, bucket: R2Bucket | undefined, refs: string[]): Promise<Map<string, string>> {
  const legacyIds = refs.filter((r) => r.startsWith("legacy:")).map((r) => Number(r.slice(7)));
  const [moved, rows] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT ref, r2_key, sha256 FROM game_master_bot_uploads WHERE ref IN (SELECT value FROM json_each(?))").bind(JSON.stringify(refs)),
    db.prepare("SELECT 'legacy:' || id AS ref, data FROM game_master_bot_ratings WHERE data <> '' AND id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(legacyIds)),
  ]);
  const out = new Map((rows!.results as { ref: string; data: string }[]).map((r) => [r.ref, r.data]));
  if (bucket) {
    await Promise.all(
      (moved!.results as { ref: string; r2_key: string; sha256: string }[]).map(async (m) => {
        const text = await readObject(bucket, m.r2_key, m.sha256);
        if (text !== null) out.set(m.ref, text);
      }),
    );
  }
  return out;
}

/**
 * Xếp hạng đang hiện: mỗi thang lấy từ bản tải lên mới nhất có ván của thang đó, nên máy đấu một game không làm mất số
 * của game khác. Chưa có bản nào → null. JSON đầy đủ nằm ở R2; bản chưa chuyển còn trong `game_master_bot_ratings`.
 */
export async function loadBotRatings(db: D1Database, bucket?: R2Bucket): Promise<StoredRatings | null> {
  const [legacy, uploads] = await db.batch<ScaleSource>([db.prepare(LEGACY_SCALES), db.prepare(UPLOAD_SCALES)]);
  const best = new Map<string, ScaleSource>();
  const newer = (a: ScaleSource, b: ScaleSource) => a.played - b.played || a.created_at - b.created_at || a.ref.localeCompare(b.ref, "en", { numeric: true });
  for (const s of [...legacy!.results, ...uploads!.results]) {
    const old = best.get(s.scale);
    if (!old || newer(s, old) > 0) best.set(s.scale, s);
  }
  if (best.size === 0) return null;

  const scales: Ratings["scales"] = [];
  let newest: { seed: number; uploadedAt: number } | null = null;
  const sources = [...new Map([...best.values()].map((s) => [s.ref, s.created_at]))].sort((a, b) => b[1] - a[1]);
  const texts = await uploadTexts(db, bucket, sources.map(([ref]) => ref));
  for (const [ref, createdAt] of sources) {
    const text = texts.get(ref);
    if (text === undefined) {
      await recordError(db, { source: "http", route: "bot-ratings", code: "r2_unavailable", status: 503 });
      continue;
    }
    const parsed = RatingsSchema.safeParse(JSON.parse(text));
    if (!parsed.success) continue;
    newest ??= { seed: parsed.data.seed, uploadedAt: createdAt };
    scales.push(...parsed.data.scales.filter((s) => best.get(s.id)?.ref === ref));
  }
  if (!newest) return null;
  return { data: { schema: RATINGS_SCHEMA, seed: newest.seed, anchor_elo: 1000, scales }, uploadedAt: newest.uploadedAt };
}

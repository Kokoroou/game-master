/**
 * Elo và OpenSkill của bot do `gm ratings` sinh ra (crates/gm-bot/src/ratings.rs, cùng định dạng với
 * docs/research/bot-ratings/ratings.json). Máy chủ không tính lại điểm, chỉ kiểm hình dạng và số ván khớp với kết quả từng ván.
 */
import { z } from "zod";

export const RATINGS_SCHEMA = 1;
/** File đầy đủ, kể cả kết quả từng ván, khoảng vài trăm KB. */
export const MAX_RATINGS_BYTES = 1024 * 1024;

export const Id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
const Version = z.string().regex(/^\d{1,3}\.\d{1,3}$/);
export const Bot = z.string().regex(/^(random|(mcts|guided):\d{1,7}(:\d{1,3}(\.\d{1,6})?)?)$/);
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

/** Bản tải lên mới nhất; chưa có, hoặc không còn đúng định dạng → null (web dùng file trong repo). */
export async function loadBotRatings(db: D1Database): Promise<StoredRatings | null> {
  const row = await db
    .prepare("SELECT data, created_at FROM game_master_bot_ratings ORDER BY id DESC LIMIT 1")
    .first<{ data: string; created_at: number }>();
  if (!row) return null;
  const parsed = RatingsSchema.safeParse(JSON.parse(row.data));
  return parsed.success ? { data: parsed.data, uploadedAt: row.created_at } : null;
}

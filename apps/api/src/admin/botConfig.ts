/**
 * Cấu hình bot phía server. Bot chạy trong trình duyệt (WASM), nên đây chỉ là cấu hình web đọc qua
 * `GET /api/config/bots`: mức nào bật, số mô phỏng MCTS mỗi mức, mức mặc định theo game.
 */
import { z } from "zod";

export const BOT_LEVELS = ["random", "easy", "medium", "hard"] as const;
export type BotLevelName = (typeof BOT_LEVELS)[number];
/** Mã số mức trong `games.seats[].botLevel` (khớp `LEVEL_NUMBER` của web). */
export const LEVEL_NUMBER: Record<BotLevelName, number> = { random: 0, easy: 1, medium: 2, hard: 3 };
/** Khớp `gm_bot::Level::iterations`. */
export const DEFAULT_ITERATIONS: Record<BotLevelName, number> = { random: 0, easy: 100, medium: 1000, hard: 5000 };
/** Game có bot trên web. Thêm game mới vào đây khi web có bot cho game đó. */
export const BOT_GAME_IDS = [
  "mnk",
  "ludo",
  "mnk-gravity",
  "harvest",
  "kalah",
  "o-an-quan",
  "dots-and-boxes",
  "nine-mens-morris",
  "reversi",
  "draughts",
  "co-ganh",
  "oware",
  "breakthrough",
  "fox-and-hounds",
  "chess",
  "xiangqi",
] as const;
type BotGameId = (typeof BOT_GAME_IDS)[number];
export const MAX_ITERATIONS = 20_000;

const LevelSchema = z.object({
  enabled: z.boolean(),
  iterations: z.number().int().min(0).max(MAX_ITERATIONS),
});

const GameBotSchema = z
  .object({
    defaultLevel: z.enum(BOT_LEVELS),
    levels: z.object({ random: LevelSchema, easy: LevelSchema, medium: LevelSchema, hard: LevelSchema }),
  })
  .superRefine((g, ctx) => {
    if (g.levels.random.iterations !== 0) {
      ctx.addIssue({ code: "custom", path: ["levels", "random", "iterations"], message: "bot ngẫu nhiên không mô phỏng (phải là 0)" });
    }
    for (const l of BOT_LEVELS) {
      if (l !== "random" && g.levels[l].iterations < 10) {
        ctx.addIssue({ code: "custom", path: ["levels", l, "iterations"], message: "tối thiểu 10 mô phỏng" });
      }
    }
    if (!g.levels[g.defaultLevel].enabled) {
      ctx.addIssue({ code: "custom", path: ["defaultLevel"], message: "mức mặc định phải đang bật" });
    }
  });

function defaultGameBot(): z.infer<typeof GameBotSchema> {
  return {
    defaultLevel: "medium",
    levels: {
      random: { enabled: true, iterations: DEFAULT_ITERATIONS.random },
      easy: { enabled: true, iterations: DEFAULT_ITERATIONS.easy },
      medium: { enabled: true, iterations: DEFAULT_ITERATIONS.medium },
      hard: { enabled: true, iterations: DEFAULT_ITERATIONS.hard },
    },
  };
}

// Game thêm sau `mnk`, `ludo` có mặc định để cấu hình đã lưu trước đó không bị coi là hỏng.
type LaterGameId = Exclude<BotGameId, "mnk" | "ludo">;
const withDefault = GameBotSchema.default(defaultGameBot);
const laterGames = Object.fromEntries(
  BOT_GAME_IDS.filter((id): id is LaterGameId => id !== "mnk" && id !== "ludo").map((id) => [id, withDefault]),
) as Record<LaterGameId, typeof withDefault>;

export const BotConfigSchema = z.object({
  games: z.object({ mnk: GameBotSchema, ludo: GameBotSchema, ...laterGames }),
});
export type BotConfig = z.infer<typeof BotConfigSchema>;

export function defaultBotConfig(): BotConfig {
  return { games: Object.fromEntries(BOT_GAME_IDS.map((id) => [id, defaultGameBot()])) as BotConfig["games"] };
}

export const BOTS_KEY = "bots";

export interface StoredBotConfig {
  config: BotConfig;
  updatedAt: number | null;
}

/** Đọc cấu hình; dòng thiếu hoặc hỏng (ví dụ schema đổi) → mặc định. */
export async function loadBotConfig(db: D1Database): Promise<StoredBotConfig> {
  const row = await db
    .prepare("SELECT value, updated_at FROM game_master_app_config WHERE key = ?")
    .bind(BOTS_KEY)
    .first<{ value: string; updated_at: number }>();
  if (!row) return { config: defaultBotConfig(), updatedAt: null };
  try {
    const parsed = BotConfigSchema.safeParse(JSON.parse(row.value));
    if (parsed.success) return { config: parsed.data, updatedAt: row.updated_at };
  } catch {
    // rơi xuống mặc định
  }
  return { config: defaultBotConfig(), updatedAt: null };
}

export function saveBotConfigStmt(db: D1Database, config: BotConfig, adminUserId: string, now: number): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO game_master_app_config (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    )
    .bind(BOTS_KEY, JSON.stringify(config), adminUserId, now);
}

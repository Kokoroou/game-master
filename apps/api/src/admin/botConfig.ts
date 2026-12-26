/**
 * Cấu hình bot phía server. Bot chạy trong trình duyệt (WASM), nên đây chỉ là cấu hình web đọc qua
 * `GET /api/config/bots`: mức nào bật, số mô phỏng MCTS mỗi mức, mức mặc định theo game.
 */
import { z } from "zod";
import { botsOf, CONFIG_LEVELS, defaultVersion, type ConfigLevel } from "../botRegistry";

export const BOT_LEVELS = ["random", "easy", "medium", "hard"] as const;
export type BotLevelName = (typeof BOT_LEVELS)[number];
/** Mã số mức trong `games.seats[].botLevel` (khớp `LEVEL_NUMBER` của web). */
export const LEVEL_NUMBER: Record<BotLevelName, number> = { random: 0, easy: 1, medium: 2, hard: 3 };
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
  "alquerque",
  "fanorona",
  "fox-and-geese",
  "bagh-chal",
  "tafl",
  "chess",
  "xiangqi",
  "shatranj",
  "makruk",
  "nim",
  "congkak",
  "snakes-and-ladders",
  "royal-game-of-ur",
  "game-of-the-goose",
] as const;
type BotGameId = (typeof BOT_GAME_IDS)[number];
const LevelSchema = z.object({
  enabled: z.boolean(),
  version: z.string().max(8),
});

function gameBotSchema(gameId: string) {
  return z
    .object({
      defaultLevel: z.enum(CONFIG_LEVELS),
      levels: z.object({ easy: LevelSchema, medium: LevelSchema, hard: LevelSchema }),
    })
    .superRefine((g, ctx) => {
      for (const l of CONFIG_LEVELS) {
        if (!botsOf(gameId).some((b) => b.version === g.levels[l].version)) {
          ctx.addIssue({ code: "custom", path: ["levels", l, "version"], message: "game này không có phiên bản bot đó" });
        }
      }
      if (!g.levels[g.defaultLevel].enabled) {
        ctx.addIssue({ code: "custom", path: ["defaultLevel"], message: "mức mặc định phải đang bật" });
      }
    });
}
type GameBot = z.infer<ReturnType<typeof gameBotSchema>>;

function defaultGameBot(gameId: string): GameBot {
  const level = (l: ConfigLevel) => ({ enabled: true, version: defaultVersion(gameId, l)! });
  return { defaultLevel: "medium", levels: { easy: level("easy"), medium: level("medium"), hard: level("hard") } };
}

// Game thêm sau `mnk`, `ludo` có mặc định để cấu hình đã lưu trước đó không bị coi là hỏng.
const games = Object.fromEntries(
  BOT_GAME_IDS.map((id) => {
    const schema = gameBotSchema(id);
    return [id, id === "mnk" || id === "ludo" ? schema : schema.default(() => defaultGameBot(id))];
  }),
) as unknown as Record<BotGameId, z.ZodType<GameBot>>;

export const BotConfigSchema = z.object({ games: z.object(games) });
export type BotConfig = z.infer<typeof BotConfigSchema>;

export function defaultBotConfig(): BotConfig {
  return { games: Object.fromEntries(BOT_GAME_IDS.map((id) => [id, defaultGameBot(id)])) as BotConfig["games"] };
}

interface SavedGame {
  defaultLevel?: string;
  levels?: Partial<Record<string, { enabled?: boolean; version?: string; iterations?: number }>>;
}

/**
 * Cấu hình lưu trước khi chọn theo phiên bản ghi số mô phỏng: đổi sang phiên bản cùng số vòng, không có thì lấy mặc định
 * của mức. Mức "random" không còn trong cấu hình.
 */
function upgradeSaved(raw: unknown): unknown {
  const saved = (raw as { games?: Record<string, SavedGame> } | null)?.games;
  if (!saved) return raw;
  for (const [gameId, g] of Object.entries(saved)) {
    for (const l of CONFIG_LEVELS) {
      const lv = g.levels?.[l];
      if (!lv || lv.version !== undefined) continue;
      const same = botsOf(gameId).find((b) => Number(b.bot.split(":")[1]) === lv.iterations);
      lv.version = same?.version ?? defaultVersion(gameId, l);
    }
    if (g.defaultLevel === "random") g.defaultLevel = CONFIG_LEVELS.find((l) => g.levels?.[l]?.enabled) ?? "easy";
  }
  return raw;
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
    const parsed = BotConfigSchema.safeParse(upgradeSaved(JSON.parse(row.value)));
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

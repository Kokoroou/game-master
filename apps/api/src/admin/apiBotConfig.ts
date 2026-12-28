/**
 * Bot mà API v1 chạy ở mỗi tier (ADR 0020). Worker gói miễn phí chỉ có 10 ms CPU mỗi request, nên chỉ bot đủ nhẹ theo
 * số đo ở `games/api-bots.json` (`scripts/measure-api-bots.mjs`) mới chọn được, và chỉ tier `realtime`: chưa bot nào ở
 * đây có thời gian nghĩ của `standard` hay `deep`.
 */
import { z } from "zod";
import measured from "../../../../games/api-bots.json";
import { botsOf } from "../botRegistry";

/** Phần CPU dành cho bot; phần còn lại của 10 ms cho xác thực, đọc ván, sinh nước hợp lệ và ghi phiên. */
export const API_BOT_CPU_MS = 5;
export const API_BOTS_KEY = "api-bots";

const MEASURED = measured as Record<string, { cells: number; bots: Record<string, number> }>;
export const API_BOT_GAME_IDS = Object.keys(MEASURED);

export interface ApiBot {
  version: string;
  /** Chuỗi bot của engine, ví dụ `guided:100`. */
  bot: string;
  /** p90 CPU mỗi nước đo được (ms); `null` = chưa đo. Bot ngẫu nhiên là 0. */
  cpuMs: number | null;
  runs: boolean;
}

/** Mọi bản đã đăng ký của một game API, kèm số đo. Game API không chạy bot (có may rủi) trả mảng rỗng. */
export function apiBots(gameId: string): ApiBot[] {
  const game = MEASURED[gameId];
  if (!game) return [];
  return botsOf(gameId).map(({ version, bot }) => {
    const cpuMs = bot === "random" ? 0 : (game.bots[bot] ?? null);
    return { version, bot, cpuMs, runs: cpuMs !== null && cpuMs <= API_BOT_CPU_MS };
  });
}

/** Bản chạy được trên bàn `cells` ô; bàn lớn hơn bàn đã đo thì chỉ còn bot ngẫu nhiên. */
export function runnableBot(gameId: string, version: string, cells: number): ApiBot | null {
  const found = apiBots(gameId).find((b) => b.version === version);
  if (!found?.runs) return null;
  return found.bot === "random" || cells <= MEASURED[gameId]!.cells ? found : null;
}

const GameApiBot = z.strictObject({ realtime: z.string().max(8).nullable() });

export const ApiBotConfigSchema = z
  .strictObject({ games: z.record(z.string(), GameApiBot) })
  .superRefine(({ games }, ctx) => {
    for (const [gameId, g] of Object.entries(games)) {
      if (g.realtime !== null && !apiBots(gameId).some((b) => b.version === g.realtime && b.runs)) {
        ctx.addIssue({ code: "custom", path: ["games", gameId, "realtime"], message: "game này không chạy được bản bot đó trên API" });
      }
    }
  });
export type ApiBotConfig = z.infer<typeof ApiBotConfigSchema>;

/** Mặc định tắt mọi tier: admin chọn thì API mới chạy bot và trừ credit. */
export const defaultApiBotConfig = (): ApiBotConfig => ({
  games: Object.fromEntries(API_BOT_GAME_IDS.map((id) => [id, { realtime: null }])),
});

/** Đọc cấu hình; thiếu hoặc hỏng → mặc định. Game thêm sau khi lưu lấy mặc định. */
export async function loadApiBotConfig(db: D1Database): Promise<{ config: ApiBotConfig; updatedAt: number | null }> {
  const row = await db
    .prepare("SELECT value, updated_at FROM game_master_app_config WHERE key = ?")
    .bind(API_BOTS_KEY)
    .first<{ value: string; updated_at: number }>();
  const config = defaultApiBotConfig();
  if (!row) return { config, updatedAt: null };
  try {
    const saved = (JSON.parse(row.value) as { games?: Record<string, unknown> }).games ?? {};
    for (const id of API_BOT_GAME_IDS) {
      // Kiểm từng game: một bản không còn chạy được chỉ tắt game đó.
      const parsed = ApiBotConfigSchema.safeParse({ games: { [id]: saved[id] ?? { realtime: null } } });
      if (parsed.success) config.games[id] = parsed.data.games[id]!;
    }
    return { config, updatedAt: row.updated_at };
  } catch {
    return { config, updatedAt: null };
  }
}

export function saveApiBotConfigStmt(db: D1Database, config: ApiBotConfig, adminUserId: string, now: number): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO game_master_app_config (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    )
    .bind(API_BOTS_KEY, JSON.stringify(config), adminUserId, now);
}

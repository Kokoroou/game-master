import { BOT_LEVELS, type BotLevelName } from "./botConfig";

export interface BotLevelStats {
  games: number;
  /** Người thắng bot (người tốt nhất có điểm cao hơn bot tốt nhất của mức này). */
  humanWins: number;
  botWins: number;
  draws: number;
}

export type BotStats = Record<string, Record<BotLevelName, BotLevelStats>>;

interface Row {
  game_id: string;
  seats: string;
  result: string;
}

const STATS_WINDOW = 5000;

function emptyLevels(): Record<BotLevelName, BotLevelStats> {
  const out = {} as Record<BotLevelName, BotLevelStats>;
  for (const l of BOT_LEVELS) out[l] = { games: 0, humanWins: 0, botWins: 0, draws: 0 };
  return out;
}

/** Gộp kết quả ván người–bot theo game và mức bot, trên `STATS_WINDOW` ván gần nhất có bot. */
export function aggregateBotStats(rows: readonly Row[]): BotStats {
  const stats: BotStats = {};
  for (const row of rows) {
    let seats: { userId?: string | null; botLevel?: number | null }[];
    let returns: unknown;
    try {
      seats = JSON.parse(row.seats) as typeof seats;
      returns = (JSON.parse(row.result) as { returns?: unknown } | null)?.returns;
    } catch {
      continue;
    }
    if (!Array.isArray(seats) || !Array.isArray(returns) || returns.length !== seats.length) continue;
    if (!returns.every((r) => typeof r === "number")) continue;
    const ret = returns as number[];
    let humanBest = -Infinity;
    const botBest = new Map<number, number>();
    seats.forEach((s, i) => {
      if (typeof s?.botLevel === "number") botBest.set(s.botLevel, Math.max(botBest.get(s.botLevel) ?? -Infinity, ret[i]!));
      else humanBest = Math.max(humanBest, ret[i]!);
    });
    if (humanBest === -Infinity) continue;
    for (const [num, best] of botBest) {
      const level = BOT_LEVELS[num];
      if (!level) continue;
      const s = ((stats[row.game_id] ??= emptyLevels())[level]);
      s.games++;
      if (humanBest > best) s.humanWins++;
      else if (humanBest < best) s.botWins++;
      else s.draws++;
    }
  }
  return stats;
}

export async function loadBotStats(db: D1Database): Promise<{ stats: BotStats; sampled: number }> {
  const { results } = await db
    .prepare(
      `SELECT game_id, seats, result FROM game_master_games
       WHERE seats IS NOT NULL
         AND EXISTS (SELECT 1 FROM json_each(game_master_games.seats) WHERE json_extract(value, '$.botLevel') IS NOT NULL)
       ORDER BY created_at DESC LIMIT ?`,
    )
    .bind(STATS_WINDOW)
    .all<Row>();
  return { stats: aggregateBotStats(results), sampled: results.length };
}

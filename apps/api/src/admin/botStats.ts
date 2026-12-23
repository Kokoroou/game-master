import { savedResult } from "../notation";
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

/** Gộp kết quả ván người–bot theo game và mức bot, trên `STATS_WINDOW` ván người–bot gần nhất. */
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

/**
 * Điều kiện SQL trên cột `seats`: khai đủ mọi ghế, đúng một ghế người và mọi ghế còn lại là bot. `CASE` để `json_each`
 * không chạy trên `seats` NULL.
 */
const ONE_HUMAN_VS_BOTS = `seats IS NOT NULL AND players > 1 AND json_array_length(seats) = players
  AND (SELECT COUNT(*) FROM json_each(seats) WHERE json_extract(value, '$.botLevel') IS NULL) = 1`;

/**
 * Lấy từ hai nguồn không trùng nhau: ván web tự lưu (`/api/archive`, chỉ còn 7 ngày; không tính tệp nhập) và ván cũ ghi
 * qua `POST /api/games`. Ở ván lưu, ghế người phải là chính người lưu.
 */
export async function loadBotStats(db: D1Database, now: number = Date.now()): Promise<{ stats: BotStats; sampled: number }> {
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT game_id, players, seats, result, NULL AS notation, created_at FROM game_master_games
         WHERE ${ONE_HUMAN_VS_BOTS}
         UNION ALL
         SELECT game_id, players, seats, NULL, notation, created_at FROM game_master_archived_games a
         WHERE source = 'play' AND expires_at > ?1 AND ${ONE_HUMAN_VS_BOTS}
           AND instr(substr(notation, 1, instr(notation, char(10))), ' W') > 0
           AND EXISTS (SELECT 1 FROM json_each(a.seats) WHERE json_extract(value, '$.userId') = a.user_id)
       ) ORDER BY created_at DESC LIMIT ?2`,
    )
    .bind(now, STATS_WINDOW)
    .all<Omit<Row, "result"> & { players: number; result: string | null; notation: string | null }>();
  const rows = results.map((r) => ({
    game_id: r.game_id,
    seats: r.seats,
    result: r.result ?? JSON.stringify(savedResult(r.notation!, r.players)),
  }));
  return { stats: aggregateBotStats(rows), sampled: rows.length };
}

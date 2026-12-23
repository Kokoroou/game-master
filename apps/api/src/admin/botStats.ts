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
 * Đọc từ sổ kết quả (ván đã xong, giữ lâu dài): đúng một ghế người dùng, mọi ghế còn lại là bot. Ván có bot chạy trong
 * trình duyệt nên đều chưa xác thực; `unverified` để trang quản trị ghi rõ. `returns` chỉ cần giữ thứ tự: âm của hạng.
 */
export async function loadBotStats(db: D1Database): Promise<{ stats: BotStats; sampled: number; unverified: number }> {
  const { results } = await db
    .prepare(
      `SELECT r.game_id, r.verified, json_group_array(json_object('botLevel', s.bot_level)) AS seats,
         json_object('returns', json_group_array(-s.place)) AS result
       FROM game_master_match_results r JOIN game_master_match_result_seats s ON s.result_id = r.id
       GROUP BY r.id
       HAVING SUM(s.kind = 'bot') > 0 AND SUM(s.kind = 'user') = 1 AND SUM(s.kind <> 'bot') = 1
       ORDER BY r.ended_at DESC, r.id DESC LIMIT ?`,
    )
    .bind(STATS_WINDOW)
    .all<Row & { verified: number }>();
  return { stats: aggregateBotStats(results), sampled: results.length, unverified: results.filter((r) => !r.verified).length };
}

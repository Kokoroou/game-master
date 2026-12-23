/**
 * Thống kê của người đang đăng nhập, tính từ ván web tự lưu (`GET /api/archive`): chỉ ván của mình và còn hạn lưu.
 * Ván nhập từ tệp không phải ván đã chơi nên bỏ qua.
 */
import type { ArchivedGame } from './archive';

export interface Tally {
  wins: number;
  losses: number;
  draws: number;
}

export interface MyStats {
  games: number;
  vsBot: Tally;
  /** Nhiều ván nhất trước. */
  byGame: ({ gameId: string; games: number } & Tally)[];
  /** Mới nhất trước. */
  recent: ArchivedGame[];
}

const RECENT = 5;

/** Kết quả với bot, chỉ khi ván đã xong và mọi ghế ngoài ghế của mình đều là bot; còn lại là null. */
function outcome(g: ArchivedGame, userId: string): keyof Tally | null {
  const seats = g.seats ?? [];
  const mine = seats.findIndex((s) => s.userId === userId);
  if (!g.finished || mine < 0 || seats.length < 2 || !seats.every((s, i) => i === mine || s.botLevel !== null)) return null;
  if (g.winner === null) return 'draws';
  return g.winner === mine ? 'wins' : 'losses';
}

export function myStats(games: readonly ArchivedGame[], userId: string): MyStats {
  const played = games.filter((g) => g.source === 'play');
  const vsBot: Tally = { wins: 0, losses: 0, draws: 0 };
  const byGame = new Map<string, MyStats['byGame'][number]>();
  for (const g of played) {
    let row = byGame.get(g.gameId);
    if (!row) byGame.set(g.gameId, (row = { gameId: g.gameId, games: 0, wins: 0, losses: 0, draws: 0 }));
    row.games++;
    const result = outcome(g, userId);
    if (result) {
      vsBot[result]++;
      row[result]++;
    }
  }
  return {
    games: played.length,
    vsBot,
    byGame: [...byGame.values()].sort((a, b) => b.games - a.games),
    recent: [...played].sort((a, b) => b.createdAt - a.createdAt).slice(0, RECENT),
  };
}

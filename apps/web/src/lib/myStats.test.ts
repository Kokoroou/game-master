import { describe, expect, it } from 'vitest';
import type { ArchivedGame } from './archive';
import { myStats } from './myStats';

const me = { userId: 'u1', botLevel: null };
const bot = { userId: null, botLevel: 2 };
const guest = { userId: null, botLevel: null };
let n = 0;

function game(over: Partial<ArchivedGame> = {}): ArchivedGame {
  n++;
  return {
    id: `g${n}`,
    gameId: 'mnk',
    variant: { preset: 'tictactoe', params: {} },
    players: 2,
    seats: [me, bot],
    finished: true,
    winner: 0,
    moveCount: 5,
    favorite: false,
    source: 'play',
    createdAt: n,
    expiresAt: n + 1,
    ...over,
  };
}

describe('lib/myStats', () => {
  it('đếm thắng, thua, hoà với bot theo tổng và theo game', () => {
    const s = myStats(
      [game(), game({ winner: 1 }), game({ winner: null }), game({ gameId: 'ludo', seats: [bot, me, bot], players: 3, winner: 2 })],
      'u1',
    );
    expect(s.games).toBe(4);
    expect(s.vsBot).toEqual({ wins: 1, losses: 2, draws: 1 });
    expect(s.byGame).toEqual([
      { gameId: 'mnk', games: 3, wins: 1, losses: 1, draws: 1 },
      { gameId: 'ludo', games: 1, wins: 0, losses: 1, draws: 0 },
    ]);
  });

  it('ván dở, chơi chung máy, bot đấu bot hay ghế người khác không tính thắng thua', () => {
    const s = myStats(
      [
        game({ finished: false, winner: null }),
        game({ seats: [me, guest] }),
        game({ seats: [me, guest, bot], players: 3 }),
        game({ seats: [bot, bot] }),
        game({ seats: [{ userId: 'u2', botLevel: null }, bot] }),
        game({ seats: null }),
      ],
      'u1',
    );
    expect(s.games).toBe(6);
    expect(s.vsBot).toEqual({ wins: 0, losses: 0, draws: 0 });
  });

  it('bỏ ván nhập từ tệp; ván gần đây mới nhất trước, tối đa 5', () => {
    const list = Array.from({ length: 7 }, () => game());
    const imported = game({ source: 'import', seats: null });
    const s = myStats([...list, imported], 'u1');
    expect(s.games).toBe(7);
    expect(s.recent.map((g) => g.id)).toEqual(list.slice(2).reverse().map((g) => g.id));
  });
});

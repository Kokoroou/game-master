import { describe, expect, it } from 'vitest';
import type { ArchivedGame } from './archive';
import { recentGames } from './myStats';

let n = 0;

function game(over: Partial<ArchivedGame> = {}): ArchivedGame {
  n++;
  return {
    id: `g${n}`,
    gameId: 'mnk',
    variant: { preset: 'tictactoe', params: {} },
    players: 2,
    seats: [{ userId: 'u1', botLevel: null }, { userId: null, botLevel: 2 }],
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
  it('bỏ ván nhập từ tệp; ván gần đây mới nhất trước, tối đa 5', () => {
    const list = Array.from({ length: 7 }, () => game());
    const imported = game({ source: 'import', seats: null });
    expect(recentGames([...list, imported]).map((g) => g.id)).toEqual(list.slice(2).reverse().map((g) => g.id));
  });
});

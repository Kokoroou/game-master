import { describe, expect, it } from 'vitest';
import { IllegalMoveError, type GameState } from './EngineClient';
import { MockMnkEngine, dataOf, placeMove } from './MockMnkEngine';
import { randomBotMove } from './randomBot';

const engine = new MockMnkEngine();

async function play(rows: number, cols: number, k: number, cells: number[], seed = 1): Promise<GameState> {
  let s = await engine.newGame('mnk', { rows, cols, k }, seed, 2);
  for (const c of cells) s = await engine.apply(s, placeMove(c));
  return s;
}

describe('MockMnkEngine thắng', () => {
  it('hàng ngang', async () => {
    // X: 0,1,2  O: 3,4
    const s = await play(3, 3, 3, [0, 3, 1, 4, 2]);
    expect(dataOf(s).winner).toBe(0);
    expect(dataOf(s).winLine).toEqual([0, 1, 2]);
    expect(await engine.isTerminal(s)).toBe(true);
    expect(await engine.returns(s)).toEqual([1, -1]);
  });

  it('cột dọc', async () => {
    const s = await play(3, 3, 3, [1, 0, 2, 3, 4, 6]);
    expect(dataOf(s).winner).toBe(1);
    expect(dataOf(s).winLine).toEqual([0, 3, 6]);
    expect(await engine.returns(s)).toEqual([-1, 1]);
  });

  it('đường chéo chính và phụ', async () => {
    const a = await play(3, 3, 3, [0, 1, 4, 2, 8]);
    expect(dataOf(a).winLine).toEqual([0, 4, 8]);
    const b = await play(3, 3, 3, [2, 0, 4, 1, 6]);
    expect(dataOf(b).winLine).toEqual([2, 4, 6]);
  });

  it('thắng ở mép bàn lớn (k=5 trên 15x15, cột cuối)', async () => {
    const cols = 15;
    const col = cols - 1;
    const x = [0, 1, 2, 3, 4].map((r) => r * cols + col);
    const o = [0, 1, 2, 3].map((c) => 10 * cols + c);
    const cells: number[] = [];
    for (let i = 0; i < 5; i++) {
      cells.push(x[i]!);
      if (i < 4) cells.push(o[i]!);
    }
    const s = await play(15, 15, 5, cells);
    expect(dataOf(s).winner).toBe(0);
    expect(dataOf(s).winLine).toEqual(x);
  });

  it('không thắng khi chỉ có k-1 quân liên tiếp', async () => {
    const s = await play(15, 15, 5, [0, 100, 1, 101, 2, 102, 3]);
    expect(dataOf(s).winner).toBeNull();
    expect(await engine.isTerminal(s)).toBe(false);
  });

  it('không nối vòng qua mép (hàng cuối sang hàng đầu)', async () => {
    // 3x3: X ở ô 2, 3, 4 không phải hàng vì 2 thuộc hàng 0, 3-4 thuộc hàng 1.
    const s = await play(3, 3, 3, [2, 0, 3, 8, 4]);
    expect(dataOf(s).winner).toBeNull();
  });
});

describe('MockMnkEngine hoà, nước sai, tất định', () => {
  it('hoà khi đầy bàn 3x3', async () => {
    // X O X / X O O / O X X  -> không ai thắng
    const s = await play(3, 3, 3, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
    expect(dataOf(s).winner).toBeNull();
    expect(await engine.isTerminal(s)).toBe(true);
    expect(await engine.returns(s)).toEqual([0, 0]);
    expect(await engine.legalMoves(s)).toEqual([]);
  });

  it('từ chối nước sai', async () => {
    const s = await play(3, 3, 3, [4]);
    await expect(engine.apply(s, placeMove(4))).rejects.toBeInstanceOf(IllegalMoveError);
    await expect(engine.apply(s, placeMove(9))).rejects.toBeInstanceOf(IllegalMoveError);
    await expect(engine.apply(s, placeMove(-1))).rejects.toBeInstanceOf(IllegalMoveError);
    await expect(engine.apply(s, { action: 'jump', args: {} })).rejects.toBeInstanceOf(IllegalMoveError);
  });

  it('từ chối đi tiếp khi ván đã kết thúc', async () => {
    const s = await play(3, 3, 3, [0, 3, 1, 4, 2]);
    await expect(engine.apply(s, placeMove(8))).rejects.toBeInstanceOf(IllegalMoveError);
  });

  it('không đổi trạng thái cũ (bất biến)', async () => {
    const s0 = await engine.newGame('mnk', { rows: 3, cols: 3, k: 3 }, 1, 2);
    await engine.apply(s0, placeMove(0));
    expect(dataOf(s0).board.every((v) => v === -1)).toBe(true);
    expect(s0.moves).toHaveLength(0);
  });

  it('từ chối tham số sai', async () => {
    await expect(engine.newGame('mnk', { rows: 0, cols: 3, k: 3 }, 1, 2)).rejects.toThrow();
    await expect(engine.newGame('mnk', { rows: 3, cols: 3, k: 5 }, 1, 2)).rejects.toThrow();
    await expect(engine.newGame('mnk', { rows: 3, cols: 3, k: 3 }, 1, 3)).rejects.toThrow();
    await expect(engine.newGame('ca-ngua', {}, 1, 4)).rejects.toThrow();
  });

  it('bot ngẫu nhiên tất định theo seed, và ván tự chơi luôn kết thúc hợp lệ', async () => {
    async function selfPlay(seed: number): Promise<number[]> {
      let s = await engine.newGame('mnk', { rows: 5, cols: 5, k: 4 }, seed, 2);
      while (!(await engine.isTerminal(s))) {
        s = await engine.apply(s, await randomBotMove(engine, s));
      }
      return s.moves.map((m) => m.args['cell'] as number);
    }
    const a = await selfPlay(42);
    const b = await selfPlay(42);
    const c = await selfPlay(43);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
});

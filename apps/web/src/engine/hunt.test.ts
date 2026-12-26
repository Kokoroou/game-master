/** Bàn của Alquerque, Fanorona, Cáo và ngỗng, Cờ hổ và dê, Tafl: đổi hướng thành điểm đến, quân bị ăn, câu mô tả. */
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import { compactMove } from './compactNotation';
import type { GameState, Move } from './EngineClient';
import { HUNT_GAME_IDS, HUNT_SIZE, huntCells, huntDoomed, huntLanding, huntLinks, huntNext, huntPath, huntTaken, huntTargets, huntView, type HuntGameId } from './hunt';
import { SPECS, specStrings } from './specs';
import { buildTurns } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

const go = (action: string, from: number, dir: number): Move => ({ action, args: { from, dir } });
const slide = (from: number, to: number): Move => ({ action: 'move', args: { from, to } });
const place = (cell: number): Move => ({ action: 'place', args: { cell } });
const stop: Move = { action: 'stop', args: {} };

async function run(game: HuntGameId, moves: Move[]): Promise<GameState[]> {
  const states = [await engine.newGame(game, {}, 1, 2)];
  for (const m of moves) states.push(await engine.apply(states.at(-1)!, m));
  return states;
}
const texts = (game: HuntGameId, states: GameState[], locale: 'vi' | 'en' = 'vi') => buildTurns(game, states, [], locale).map((t) => t.text);

describe('hình bàn khớp spec', () => {
  it('đường kẻ và số điểm giống `links` của spec', () => {
    const want = { alquerque: 25, fanorona: 45, 'fox-and-geese': 33, 'bagh-chal': 25, tafl: 121 };
    for (const g of HUNT_GAME_IDS) {
      expect(huntCells(g), g).toHaveLength(want[g]);
      const board = (SPECS[g] as unknown as { components: { board: { graph?: { cells: number; directions: { links: [number, number][] }[] } } } }).components.board;
      if (!board.graph) continue;
      expect(board.graph.cells).toBe(HUNT_SIZE[g].rows * HUNT_SIZE[g].cols);
      const key = (l: readonly (readonly [number, number])[]) => l.map(([a, b]) => `${a}-${b}`).sort();
      expect(key(huntLinks(g)), g).toEqual(key(board.graph.directions.flatMap((d) => d.links)));
    }
  });

  it('mũi tên không ra khỏi bàn chữ thập', () => {
    expect(huntNext('fox-and-geese', 2, 0, -1)).toBeNull();
    expect(huntNext('fox-and-geese', 14, -1, 0)).toBeNull();
    expect(huntNext('fox-and-geese', 9, 1, 0)).toBe(16);
    expect(huntNext('fanorona', 8, 0, 1)).toBeNull();
  });
});

describe('khớp với engine trong ván ngẫu nhiên', () => {
  it.each(HUNT_GAME_IDS)('%s: điểm đến, quân bị ăn và nước hợp lệ', async (g) => {
    for (const seed of [1, 2, 3]) {
      let s = await engine.newGame(g, {}, seed, 2);
      for (let k = 0; k < 150 && !(await engine.isTerminal(s)); k++) {
        const before = snapshotOf(s);
        const legal = await engine.legalMoves(s);
        const t = huntTargets(g, legal);
        expect([...t.moves.values()].flatMap((d) => [...d.values()].flat()).length + t.places.size + (t.stop ? 1 : 0)).toBe(legal.length);
        const m = await engine.botMove(s, 'random');
        s = await engine.apply(s, m);
        const after = snapshotOf(s);
        const p = huntPath(g, m);
        const mover = p ? before.board.cells[p.from] : null;
        if (p) {
          expect(before.board.cells[p.to]).toBeNull();
          expect(after.board.cells[p.from]).toBeNull();
          expect(after.board.cells[p.to]).toEqual(mover);
        }
        if (g !== 'tafl') expect(huntDoomed(g, before, m).sort()).toEqual(huntTaken(before, after).sort());
        expect(m.action === 'stop' ? huntLanding(g, m) : after.board.cells[huntLanding(g, m)!]?.owner).toBe(m.action === 'stop' ? null : before.current_player);
      }
    }
  });
});

describe('câu mô tả và ký hiệu', () => {
  it('Alquerque: chuỗi nhảy gom thành một lượt', async () => {
    const states = await run('alquerque', [go('step', 6, 2), go('jump', 18, 6), go('jump', 8, 1)]);
    expect(texts('alquerque', states)[1]).toBe('nhảy từ hàng 4, cột 4 tới hàng 2, cột 2, ăn 1 quân');
    expect(buildTurns('alquerque', states).map((t) => t.short)).toEqual(['b2-c3', 'd4xb2', 'd2xd4']);
    expect(huntTargets('alquerque', await engine.legalMoves(states[1]!)).mustCapture).toBe(true);
  });

  it('Fanorona: một điểm đến có hai cách ăn, ăn tiến và ăn lùi', async () => {
    const [s0] = await run('fanorona', []);
    const legal = await engine.legalMoves(s0!);
    const both = huntTargets('fanorona', legal).moves.get(21)!.get(22)!;
    expect(both.map((m) => m.action)).toEqual(['approach', 'withdraw']);
    expect(both.map((m) => huntDoomed('fanorona', snapshotOf(s0!), m))).toEqual([[23], [20]]);
    const up = await run('fanorona', [go('approach', 31, 5)]);
    expect(texts('fanorona', up)[0]).toBe('đi từ hàng 4, cột 5 tới hàng 3, cột 5, ăn tiến 2 quân');
    expect(texts('fanorona', up, 'en')[0]).toBe('moved from row 4, column 5 to row 3, column 5, capturing 2 pieces by approach');
    expect(compactMove('fanorona', snapshotOf(up[0]!), go('approach', 31, 5), snapshotOf(up[1]!))).toBe('e4-e3A2');
  });

  it('Cáo và ngỗng: nhảy, rồi dừng giữa chuỗi', async () => {
    const states = await run('fox-and-geese', [go('step', 16, 1), go('jump', 24, 2), go('step', 17, 1), go('step', 22, 2), go('step', 15, 1), go('jump', 21, 0), stop]);
    expect(huntView(snapshotOf(states[6]!)).chain).toBe(23);
    expect(huntTargets('fox-and-geese', await engine.legalMoves(states[6]!)).stop).toEqual(stop);
    expect(texts('fox-and-geese', states).at(-1)).toBe('nhảy từ hàng 4, cột 1 tới hàng 4, cột 3, ăn 1 quân, dừng ăn');
    expect(buildTurns('fox-and-geese', states).at(-1)!.short).toBe('a4xc4');
  });

  it('Cờ hổ và dê: đặt dê, đếm dê chờ đặt và dê đã bị ăn', async () => {
    const states = await run('bagh-chal', [place(6), go('jump', 0, 2)]);
    expect(texts('bagh-chal', states)).toEqual(['đặt dê ở hàng 2, cột 2', 'nhảy từ hàng 1, cột 1 tới hàng 3, cột 3, ăn 1 quân']);
    expect(huntView(snapshotOf(states[2]!))).toMatchObject({ hand: 19, eaten: 1, count: [0, 4] });
    expect(huntTargets('bagh-chal', await engine.legalMoves(states[2]!)).places.size).toBe(21);
  });

  it('Tafl: kẹp quân', async () => {
    const states = await run('tafl', [slide(33, 37), slide(82, 93), slide(43, 39)]);
    expect(texts('tafl', states).at(-1)).toBe('đi từ hàng 4, cột 11 tới hàng 4, cột 7, ăn 1 quân');
    expect(buildTurns('tafl', states).at(-1)!.short).toBe('k4-g4x1');
  });
});
